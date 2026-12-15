import { Injectable, Logger, Optional } from '@nestjs/common';
import { SmsProvider, SmsOptions, SmsSendResult, SmsBalanceResult } from './sms.provider';
import {
  arkeselConfigError,
  resolveArkeselConfig,
  toMsisdn as normalizeMsisdn,
} from '../../common/utils/sms-gateway';
import { SchoolSmsIdentityService } from '../../sms/school-sms-identity.service';
import {
  GatewayRuntime,
  SmsGatewaySettingsService,
} from '../../sms/sms-gateway-settings.service';

/**
 * Arkesel SMS gateway (https://sms.arkesel.com).
 *
 * Sends use the v2 REST endpoint, which authenticates through an `api-key`
 * header and takes a JSON body. The legacy `sms/api?action=send-sms` GET form
 * is deliberately not used: it puts the credential and the message text in the
 * URL, where proxy and web-server access logs would retain both.
 *
 * Balance reads use the legacy `action=check-balance` endpoint because Arkesel
 * currently answers no v2 balance route (both /api/v2/wallet/balance and
 * /api/v2/sms/balance return 404), and that endpoint has no header-auth variant.
 *
 * Failures are returned, never thrown. A POST that times out is ambiguous —
 * Arkesel may already have queued the message — and BullMQ would retry it,
 * which would send the parent a second SMS and charge the school twice. Leaving
 * the delivery FAILED lets an operator resend deliberately instead.
 */
@Injectable()
export class ArkeselSmsProvider extends SmsProvider {
  private readonly logger = new Logger('ArkeselSmsProvider');

  constructor(
    // Optional so the provider can be unit-tested without a database. Nest
    // supplies it at runtime; when present it is the authority on which sender
    // identity a school is allowed to use.
    @Optional() private readonly identity?: SchoolSmsIdentityService,
    // Optional for the same reason: when present, it owns the platform
    // credential and the on/off switch the Super Admin controls.
    @Optional() private readonly settings?: SmsGatewaySettingsService,
  ) {
    super();
  }

  /**
   * The credential and switch currently in force. Falls back to the environment
   * so the integration works before the platform settings row exists, and so
   * unit tests can drive it with env vars only.
   */
  private async runtime(): Promise<GatewayRuntime> {
    if (this.settings) return this.settings.runtime();
    return {
      enabled: true,
      config: resolveArkeselConfig(),
      keyFromDatabase: false,
    };
  }

  /**
   * Resolves the sender for this send.
   *
   * School messages never fall back to the platform sender: an unapproved
   * school must fail loudly rather than let recipients see SchooMA or, worse,
   * another school's identity.
   */
  private async resolveSender(
    options: SmsOptions,
  ): Promise<{ senderId?: string; error?: SmsSendResult }> {
    if (options.schoolId) {
      if (!this.identity) {
        return {
          error: {
            success: false,
            accepted: false,
            code: 'SENDER_NOT_APPROVED',
            error:
              'No school identity configuration is available, so the message was not sent.',
          },
        };
      }
      const resolution = await this.identity.resolveSender(options.schoolId);
      if (!resolution.ok || !resolution.senderId) {
        return {
          error: {
            success: false,
            accepted: false,
            code: resolution.code || 'SENDER_NOT_APPROVED',
            error: resolution.error || 'The school has no approved SMS sender ID.',
          },
        };
      }
      if (
        options.senderId &&
        options.senderId.trim().toUpperCase() !== resolution.senderId.toUpperCase()
      ) {
        return {
          error: {
            success: false,
            accepted: false,
            code: 'SENDER_NOT_APPROVED',
            error:
              'The requested sender ID is not the identity approved for this school. No message was sent.',
          },
        };
      }
      return { senderId: resolution.senderId };
    }

    return {
      senderId: options.senderId?.trim().toUpperCase() || undefined,
    };
  }

  /**
   * Converts a stored phone number to the MSISDN Arkesel expects. The
   * implementation lives in `common/utils/sms-gateway` because the sign-in code
   * limiter must key its counters on the exact same canonical destination.
   */
  static toMsisdn(input: string, countryCode: string): string | null {
    return normalizeMsisdn(input, countryCode);
  }

  async send(options: SmsOptions): Promise<SmsSendResult> {
    const runtime = await this.runtime();
    if (!runtime.enabled) {
      return {
        success: false,
        accepted: false,
        code: 'SMS_GATEWAY_DISABLED',
        error:
          'The central SMS gateway is disabled by the platform administrator. No message was sent for any school.',
      };
    }
    const config = runtime.config;

    // The API key is the only strictly global requirement: the sender can come
    // from the school's approved identity rather than the platform default.
    if (!config.apiKey) {
      return {
        success: false,
        accepted: false,
        code: 'SERVICE_UNCONFIGURED',
        error:
          (runtime.keyError ? `${runtime.keyError} ` : '') +
          (arkeselConfigError(config) ||
            'The central Arkesel API key is not configured. No message was sent.'),
      };
    }

    const senderResolution = await this.resolveSender(options);
    if (senderResolution.error) return senderResolution.error;

    const senderId = senderResolution.senderId || config.senderId;
    if (!senderId) {
      return {
        success: false,
        accepted: false,
        code: 'SERVICE_UNCONFIGURED',
        error:
          'No sender identity is available for this message (missing ARKESEL_SENDER_ID for platform messages, or no approved school identity). No message was sent.',
      };
    }

    const message = (options.message || '').trim();
    if (!message) {
      return {
        success: false,
        accepted: false,
        code: 'INVALID_REQUEST',
        error: 'The message body is empty. Nothing was sent.',
      };
    }

    const recipient = ArkeselSmsProvider.toMsisdn(options.to, config.countryCode);
    if (!recipient) {
      return {
        success: false,
        accepted: false,
        code: 'INVALID_PHONE_NUMBER',
        error: config.countryCode
          ? `${options.to} is not a valid phone number for the configured country code ${config.countryCode}. Store it in international format, e.g. +${config.countryCode}XXXXXXXXX.`
          : `${options.to} has no country code. Store it in international format (e.g. +233201234567) or set ARKESEL_DEFAULT_COUNTRY_CODE.`,
      };
    }

    let response: Response;
    let rawBody = '';
    try {
      response = await fetch(`${config.baseUrl}/api/v2/sms/send`, {
        method: 'POST',
        headers: {
          'api-key': config.apiKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({ sender: senderId, message, recipients: [recipient] }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      rawBody = await response.text();
    } catch (error: any) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      this.logger.error(
        `Arkesel request failed for ${recipient}: ${error?.message || 'unknown error'} (key from ${config.keySource})`,
      );
      return {
        success: false,
        accepted: false,
        code: 'SERVICE_UNAVAILABLE',
        senderId,
        // A timeout may already have queued the SMS, so never auto-retry it.
        retryable: !timedOut,
        error: timedOut
          ? 'The Arkesel gateway did not respond in time. The message may or may not have been queued; verify the recipient before resending.'
          : 'The Arkesel SMS gateway could not be reached. No delivery confirmation was received.',
      };
    }

    const payload = this.parseJson(rawBody);
    // Arkesel answers HTTP 200 with a JSON envelope, so the body status is the
    // authority; some error responses arrive 4xx with status "error".
    const bodyStatus = payload?.status ? String(payload.status).toLowerCase() : '';
    const rejectedByBody = bodyStatus && bodyStatus !== 'success';

    if (response.ok && !rejectedByBody) {
      const reference = ArkeselSmsProvider.referenceFrom(payload);
      const credits = ArkeselSmsProvider.creditsFrom(payload) || 1;
      this.logger.log(
        `Arkesel accepted SMS to ${recipient} (${credits} credit${credits === 1 ? '' : 's'}, ref ${reference || 'none'})`,
      );
      return {
        success: true,
        // Provider acceptance only. The processor records SENT, never DELIVERED.
        accepted: true,
        reference: reference || undefined,
        senderId,
        providerStatus: response.status,
        providerResponse: ArkeselSmsProvider.auditBody(rawBody, config.apiKey),
      };
    }

    const code = ArkeselSmsProvider.errorCodeFor(response.status, payload);
    const rawDetail = ArkeselSmsProvider.detailFrom(payload) || rawBody.slice(0, 200);
    const detail = config.apiKey
      ? rawDetail.split(config.apiKey).join('[redacted]')
      : rawDetail;
    this.logger.error(
      `Arkesel rejected SMS to ${recipient}: HTTP ${response.status} ${code} ${detail}`,
    );
    return {
      success: false,
      accepted: false,
      code,
      error: `Arkesel did not accept the message (HTTP ${response.status}): ${detail || code}. No delivery was made.`,
      senderId,
      providerStatus: response.status,
      providerResponse: ArkeselSmsProvider.auditBody(rawBody, config.apiKey),
      retryable: response.status === 429 || response.status >= 500,
    };
  }

  /**
   * Platform-level Arkesel wallet balance. This is the credits SchooMA itself
   * bought from Arkesel, not any individual school's credit balance; it is only
   * ever exposed to platform staff.
   */
  async getBalance(timeoutMs?: number): Promise<SmsBalanceResult> {
    const runtime = await this.runtime();
    const config = runtime.config;
    if (!config.apiKey) {
      return {
        configured: false,
        error:
          (runtime.keyError ? `${runtime.keyError} ` : '') +
          'No Arkesel API key is configured for this deployment.',
      };
    }

    try {
      const response = await fetch(
        `${config.baseUrl}/sms/api?action=check-balance&api_key=${encodeURIComponent(config.apiKey)}&response=json`,
        {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs ?? config.timeoutMs),
        },
      );
      const raw = await response.text();
      if (!response.ok) {
        return {
          configured: true,
          error: `Arkesel balance request failed (HTTP ${response.status}).`,
        };
      }
      const payload = this.parseJson(raw);
      if (!payload || typeof payload.balance === 'undefined') {
        return { configured: true, error: 'Arkesel returned no balance in its response.' };
      }
      return {
        configured: true,
        balance: Number(payload.balance),
        accountName: payload.user || undefined,
        country: payload.country || undefined,
        keySource: config.keySource,
      };
    } catch (error: any) {
      return {
        configured: true,
        error: `Arkesel balance is unreachable: ${error?.message || 'unknown error'}`,
      };
    }
  }

  private parseJson(raw: string): any | null {
    try {
      return JSON.parse(raw);
    } catch {
      // Arkesel has been observed returning an empty body with an HTTP error.
      return null;
    }
  }

  /**
   * The response body as it may be stored: bounded, and with the API key
   * scrubbed even though Arkesel should never echo it.
   */
  private static auditBody(raw: string, apiKey: string): string | undefined {
    const trimmed = (raw || '').trim();
    if (!trimmed) return undefined;
    const redacted = apiKey ? trimmed.split(apiKey).join('[redacted]') : trimmed;
    return redacted.length > 1_000 ? `${redacted.slice(0, 1_000)}…` : redacted;
  }

  /** Field naming differs across Arkesel API versions, so accept the known set. */
  private static referenceFrom(payload: any): string {
    const data = payload?.data ?? {};
    const candidates = [
      data?.messageId,
      data?.message_id,
      data?.requestId,
      data?.requestIdHash,
      payload?.messageId,
      payload?.id,
    ];
    const found = candidates.find((value) => value !== undefined && value !== null && `${value}`.trim() !== '');
    return found === undefined ? '' : `${found}`;
  }

  private static creditsFrom(payload: any): number {
    const data = payload?.data ?? {};
    const value = data?.totalCreditCost ?? data?.credits ?? payload?.credits ?? payload?.cost;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  private static detailFrom(payload: any): string {
    const value = payload?.message ?? payload?.error ?? payload?.msg;
    if (typeof value === 'string') return value.trim();
    // Validation errors may arrive as { errors: { recipients: ["..."] } }.
    const errors = payload?.errors;
    if (errors && typeof errors === 'object') {
      return Object.values(errors)
        .flat()
        .map((entry) => `${entry}`)
        .join('; ')
        .slice(0, 200);
    }
    return '';
  }

  private static errorCodeFor(status: number, payload: any): string {
    if (status === 401 || status === 403) {
      // 403 is Arkesel's answer for an unapproved/unknown sender ID, which is a
      // configuration fault rather than a bad message.
      return status === 401 ? 'PROVIDER_UNAUTHORIZED' : 'SENDER_NOT_APPROVED';
    }
    if (status === 422 || status === 400) return 'INVALID_REQUEST';
    if (status === 429) return 'RATE_LIMITED';
    if (status >= 500) return 'SERVICE_UNAVAILABLE';
    if (payload?.status && String(payload.status).toLowerCase() !== 'success') return 'PROVIDER_REJECTED';
    return 'PROVIDER_ERROR';
  }
}