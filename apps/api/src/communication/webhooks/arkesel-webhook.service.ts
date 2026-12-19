import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { CommunicationChannel, DeliveryStatus } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Arkesel SMS delivery callbacks (DLRs).
 *
 * Arkesel POSTs/GETs delivery data in the request query string and, when a
 * shared secret is configured on the account, signs the request with:
 *   X-Arkesel-Webhook-Id, X-Arkesel-Webhook-Timestamp, X-Arkesel-Webhook-Signature
 *
 * The exact canonical string Arkesel signs is not published, so this verifier
 * accepts the documented header set over the most common HMAC-SHA256 layouts
 * (raw payload, `timestamp.payload`, `id.timestamp.payload`, hex or base64).
 * Verification still requires the shared secret; the multiple layouts only
 * prevent us from silently dropping genuine callbacks during the first live
 * integration. Once a real callback is observed, the accepted layout and
 * timestamp tolerance are pinned here.
 */

const DEFAULT_TOLERANCE_SECONDS = 300;
const PHONE_FALLBACK_WINDOW_MS = 48 * 60 * 60 * 1000;
const PHONE_FALLBACK_LIMIT = 100;

export type ArkeselDeliveryOutcome = 'delivered' | 'failed' | 'unknown';

export interface ArkeselWebhookHeaders {
  id?: string;
  timestamp?: string;
  signature?: string;
}

export interface ArkeselWebhookRequest {
  headers: ArkeselWebhookHeaders;
  /** Query string values (Arkesel sends delivery data here). */
  query: Record<string, unknown>;
  /** Parsed body, for callbacks that send JSON instead. */
  body: Record<string, unknown>;
  /** Raw query string exactly as received, used for signature checks. */
  rawQuery: string;
  /** Raw request body exactly as received, used for signature checks. */
  rawBody?: string;
}

export interface ArkeselWebhookResult {
  received: true;
  outcome: ArkeselDeliveryOutcome;
  matched: boolean;
  deliveryId?: string;
}

export interface ArkeselSignatureInput {
  secret: string;
  signature: string;
  id?: string;
  timestamp?: string;
  /** Candidate payloads in priority order. */
  payloads: string[];
  toleranceSeconds?: number;
  nowMs?: number;
}

function decodeSignatureToken(token: string): Buffer | null {
  const cleaned = token.replace(/^(sha256=|sha256,|v1,|v1=|v1a,)/i, '').trim();
  if (!cleaned) return null;
  if (/^[0-9a-f]+$/i.test(cleaned) && cleaned.length % 2 === 0) {
    return Buffer.from(cleaned, 'hex');
  }
  try {
    const buffer = Buffer.from(cleaned, 'base64');
    return buffer.length ? buffer : null;
  } catch {
    return null;
  }
}

function signatureTokens(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^(v1|v1a|sha256)$/i.test(part));
}

function digestMatches(expected: Buffer, token: string): boolean {
  const provided = decodeSignatureToken(token);
  if (!provided || provided.length !== expected.length) return false;
  // Wrap in plain Uint8Array: Node's Buffer typings are not assignable to the
  // ArrayBufferView parameter under the project's lib settings.
  return timingSafeEqual(new Uint8Array(provided), new Uint8Array(expected));
}

function timestampToMillis(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  // Some gateways send milliseconds, others seconds.
  return numeric > 1e12 ? numeric : numeric * 1000;
}

export function verifyArkeselWebhookSignature(input: ArkeselSignatureInput): boolean {
  const tokens = signatureTokens(input.signature || '');
  if (tokens.length === 0) return false;

  const tolerance = input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  if (tolerance > 0) {
    if (!input.timestamp) return false;
    const sentAt = timestampToMillis(input.timestamp);
    if (sentAt === null) return false;
    if (Math.abs((input.nowMs ?? Date.now()) - sentAt) > tolerance * 1000) return false;
  }

  const payloads = [...new Set(input.payloads.filter((payload) => payload.length > 0))];
  const messages = new Set<string>();
  for (const payload of payloads) {
    messages.add(payload);
    if (input.timestamp) {
      messages.add(`${input.timestamp}.${payload}`);
      if (input.id) messages.add(`${input.id}.${input.timestamp}.${payload}`);
    }
  }

  const expected = [...messages].map((message) =>
    createHmac('sha256', input.secret).update(message).digest(),
  );

  return expected.some((digest) => tokens.some((token) => digestMatches(digest, token)));
}

function firstValue(source: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = source[key];
    if (value === undefined || value === null) continue;
    const text = `${value}`.trim();
    if (text) return text;
  }
  return undefined;
}

function normalizeOutcome(status: string | undefined): ArkeselDeliveryOutcome {
  const value = (status || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (!value) return 'unknown';
  if (
    value === 'delivered' ||
    value === 'delivery_success' ||
    value === 'success' ||
    value === 'successful' ||
    value === 'completed'
  ) {
    return 'delivered';
  }
  if (
    value === 'failed' ||
    value === 'failure' ||
    value === 'undelivered' ||
    value === 'not_delivered' ||
    value === 'undeliverable' ||
    value === 'rejected' ||
    value === 'expired' ||
    value === 'error'
  ) {
    return 'failed';
  }
  return 'unknown';
}

/** Compare MSISDNs without assuming the stored country-code formatting. */
function sameNumber(a: string | null | undefined, b: string | null | undefined): boolean {
  // National format carries a trunk zero (0599811870) while the MSISDN carries
  // the country code (233599811870). Strip trunk zeros, then compare the
  // trailing digits that actually identify the line.
  const clean = (value: string | null | undefined) =>
    (value || '').replace(/\D/g, '').replace(/^0+/, '');
  const left = clean(a);
  const right = clean(b);
  if (left.length < 8 || right.length < 8) return false;
  const span = Math.min(left.length, right.length, 9);
  return left.slice(-span) === right.slice(-span);
}

function maskPhone(value: string | undefined): string {
  const raw = (value || '').trim();
  if (raw.length <= 4) return raw || 'unknown';
  return `${raw.slice(0, 4)}…${raw.slice(-2)}`;
}

@Injectable()
export class ArkeselWebhookService {
  private readonly logger = new Logger('ArkeselWebhook');
  private warnedMissingSecret = false;

  constructor(private readonly prisma: PrismaService) {}

  async handle(request: ArkeselWebhookRequest): Promise<ArkeselWebhookResult> {
    this.assertSignature(request);

    const source: Record<string, unknown> = { ...request.body, ...request.query };
    const messageId = firstValue(source, [
      'message_id',
      'messageId',
      'sms_id',
      'smsId',
      'request_id',
      'requestId',
      'batch_id',
      'batchId',
      'id',
    ]);
    const recipient = firstValue(source, [
      'recipient',
      'to',
      'phone',
      'msisdn',
      'mobile',
      'number',
    ]);
    const status = firstValue(source, [
      'status',
      'delivery_status',
      'deliveryStatus',
      'dlr_status',
      'dlrStatus',
      'report',
      'event',
    ]);
    const reason = firstValue(source, ['reason', 'error', 'description', 'detail', 'message']);

    const outcome = normalizeOutcome(status);
    if (outcome === 'unknown') {
      this.logger.warn(
        `Unrecognised Arkesel delivery status "${status || '(none)'}" for ref ${messageId || '(none)'} to ${maskPhone(recipient)}; nothing was updated.`,
      );
      return { received: true, outcome, matched: false };
    }

    const delivery = await this.findDelivery(messageId, recipient);
    if (!delivery) {
      const guardianRecipient = await this.findGuardianRecipient(messageId, recipient);
      if (guardianRecipient) {
        const matched = await this.applyGuardianOutcome(guardianRecipient, outcome, reason);
        return { received: true, outcome, matched, deliveryId: guardianRecipient.id };
      }
    }
    if (!delivery) {
      this.logger.warn(
        `Arkesel reported "${outcome}" for ref ${messageId || '(none)'} to ${maskPhone(recipient)}, but no matching SMS delivery was found.`,
      );
      return { received: true, outcome, matched: false };
    }

    const matched = await this.applyOutcome(delivery, outcome, reason);
    return { received: true, outcome, matched, deliveryId: delivery.id };
  }

  private assertSignature(request: ArkeselWebhookRequest): void {
    const secret = (process.env.ARKESEL_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      if (process.env.NODE_ENV === 'production') {
        throw new UnauthorizedException(
          'Arkesel webhook secret is not configured; delivery callbacks are rejected.',
        );
      }
      if (!this.warnedMissingSecret) {
        this.warnedMissingSecret = true;
        this.logger.warn(
          'ARKESEL_WEBHOOK_SECRET is not set: non-production callbacks are accepted without signature verification.',
        );
      }
      return;
    }

    const { id, timestamp, signature } = request.headers;
    if (!signature || !timestamp) {
      throw new UnauthorizedException('Missing Arkesel webhook signature headers.');
    }

    const toleranceSeconds = Number(process.env.ARKESEL_WEBHOOK_TOLERANCE_SECONDS);
    const verified = verifyArkeselWebhookSignature({
      secret,
      signature,
      id,
      timestamp,
      payloads: [request.rawQuery, request.rawBody || ''],
      toleranceSeconds: Number.isFinite(toleranceSeconds)
        ? Math.max(0, toleranceSeconds)
        : undefined,
    });

    if (!verified) {
      this.logger.warn(
        `Rejected Arkesel delivery callback with an invalid signature (ref ${id || 'none'}).`,
      );
      throw new UnauthorizedException('Invalid Arkesel webhook signature.');
    }
  }

  private async findDelivery(messageId: string | undefined, recipient: string | undefined) {
    if (messageId) {
      const byReference = await this.prisma.notificationDelivery.findFirst({
        where: { channel: CommunicationChannel.SMS, providerRef: messageId },
      });
      if (byReference) return byReference;
    }

    if (!recipient) return null;

    // A callback can arrive without a reference we stored (Arkesel sometimes
    // reports a batch id). Fall back to the most recent accepted SMS to the
    // same number so a delivery receipt still lands on the right record.
    const candidates = await this.prisma.notificationDelivery.findMany({
      where: {
        channel: CommunicationChannel.SMS,
        status: DeliveryStatus.SENT,
        sentAt: { gte: new Date(Date.now() - PHONE_FALLBACK_WINDOW_MS) },
        // Direct messages have their external address on the queue job, not
        // the Notification user, so a phone fallback would compare against the
        // sender's own number. Only providerRef can identify those safely.
        notification: {
          notificationType: { not: 'DIRECT_MESSAGE' },
          user: { phone: { not: null } },
        },
      },
      orderBy: { sentAt: 'desc' },
      take: PHONE_FALLBACK_LIMIT,
      include: { notification: { select: { user: { select: { phone: true } } } } },
    });

    return (
      candidates.find((candidate) =>
        sameNumber(candidate.notification?.user?.phone, recipient),
      ) ?? null
    );
  }

  private async findGuardianRecipient(
    messageId: string | undefined,
    recipient: string | undefined,
  ) {
    if (messageId) {
      const byReference = await this.prisma.guardianMessageRecipient.findFirst({
        where: { channel: CommunicationChannel.SMS, providerRef: messageId },
      });
      if (byReference) return byReference;
    }
    if (!recipient) return null;

    const candidates = await this.prisma.guardianMessageRecipient.findMany({
      where: {
        channel: CommunicationChannel.SMS,
        status: DeliveryStatus.SENT,
        sentAt: { gte: new Date(Date.now() - PHONE_FALLBACK_WINDOW_MS) },
        phone: { not: null },
      },
      orderBy: { sentAt: 'desc' },
      take: PHONE_FALLBACK_LIMIT,
    });

    return candidates.find((candidate) => sameNumber(candidate.phone, recipient)) ?? null;
  }

  private async applyGuardianOutcome(
    recipient: { id: string; status: DeliveryStatus; deliveredAt: Date | null; failedAt: Date | null },
    outcome: Exclude<ArkeselDeliveryOutcome, 'unknown'>,
    reason?: string,
  ): Promise<boolean> {
    if (outcome === 'delivered') {
      if (recipient.status === DeliveryStatus.DELIVERED) return true;
      await this.prisma.guardianMessageRecipient.update({
        where: { id: recipient.id },
        data: {
          status: DeliveryStatus.DELIVERED,
          deliveredAt: recipient.deliveredAt ?? new Date(),
          errorCode: null,
          errorMessage: null,
        },
      });
      return true;
    }

    if (recipient.status === DeliveryStatus.DELIVERED) {
      this.logger.warn(
        `Ignoring failed receipt for guardian message ${recipient.id}: the delivery is already confirmed delivered.`,
      );
      return true;
    }

    await this.prisma.guardianMessageRecipient.update({
      where: { id: recipient.id },
      data: {
        status: DeliveryStatus.FAILED,
        failedAt: recipient.failedAt ?? new Date(),
        errorCode: 'PROVIDER_UNDELIVERED',
        errorMessage: reason?.slice(0, 500) || 'Arkesel reported the message as undelivered.',
      },
    });
    return true;
  }

  private async applyOutcome(
    delivery: { id: string; status: DeliveryStatus; deliveredAt: Date | null; failedAt: Date | null },
    outcome: Exclude<ArkeselDeliveryOutcome, 'unknown'>,
    reason?: string,
  ): Promise<boolean> {
    if (outcome === 'delivered') {
      if (delivery.status === DeliveryStatus.DELIVERED) return true;
      await this.prisma.notificationDelivery.update({
        where: { id: delivery.id },
        data: {
          status: DeliveryStatus.DELIVERED,
          deliveredAt: delivery.deliveredAt ?? new Date(),
          errorCode: null,
          errorMessage: null,
        },
      });
      return true;
    }

    // A late "failed" receipt must never undo a confirmed delivery.
    if (delivery.status === DeliveryStatus.DELIVERED) {
      this.logger.warn(
        `Ignoring failed receipt for delivery ${delivery.id}: the delivery is already confirmed delivered.`,
      );
      return true;
    }

    await this.prisma.notificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: DeliveryStatus.FAILED,
        failedAt: delivery.failedAt ?? new Date(),
        errorCode: 'PROVIDER_UNDELIVERED',
        errorMessage: reason?.slice(0, 500) || 'Arkesel reported the message as undelivered.',
      },
    });
    return true;
  }
}
