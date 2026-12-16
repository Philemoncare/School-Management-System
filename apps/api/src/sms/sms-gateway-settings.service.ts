import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  ArkeselConfig,
  arkeselConfigGaps,
  resolveArkeselConfig,
} from '../common/utils/sms-gateway';
import type { SmsBalanceResult } from '../communication/providers/sms.provider';
import { last4Of, maskSecret, openSecret, sealSecret } from './credential-vault';

const SETTINGS_ID = 'central';
const CACHE_TTL_MS = 10_000;
const SENDER_ID_PATTERN = /^[A-Za-z0-9]{3,11}$/;

export interface GatewayRuntime {
  enabled: boolean;
  config: ArkeselConfig;
  /** True when the key in use came from the database, not the environment. */
  keyFromDatabase: boolean;
  /** Set when a stored key exists but cannot be decrypted (rotation/mismatch). */
  keyError?: string;
}

export interface SmsGatewayView {
  provider: 'arkesel';
  enabled: boolean;
  configured: boolean;
  missingConfiguration: string[];
  apiKey: {
    configured: boolean;
    source: 'database' | 'environment' | 'none';
    masked: string | null;
    last4: string | null;
    error: string | null;
  };
  senderId: string | null;
  senderIdSource: 'database' | 'environment' | 'none';
  baseUrl: string;
  countryCode: string;
  lowBalanceThreshold: number;
  balance: {
    /** The provider's own wallet balance. Never derived from SchoolMA usage. */
    value: number | null;
    checkedAt: string | null;
    accountName: string | null;
    error: string | null;
    low: boolean;
    threshold: number;
  };
  updatedAt: string | null;
  updatedById: string | null;
}

export interface UpdateGatewayInput {
  apiKey?: string;
  senderId?: string;
  baseUrl?: string;
  lowBalanceThreshold?: number;
}

/**
 * Owns the single Arkesel account the platform sends through.
 *
 * Credentials live in the database (encrypted) with the environment as the
 * bootstrap fallback, so a deployment works before the Super Admin has opened
 * the dashboard. Nothing here is ever returned in clear text: the API exposes a
 * masked key, its last four characters, and which source is active.
 */
@Injectable()
export class SmsGatewaySettingsService {
  private readonly logger = new Logger('SmsGatewaySettings');
  private cache: { at: number; value: GatewayRuntime } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private row() {
    return this.prisma.smsGatewaySettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID },
      update: {},
    });
  }

  invalidate(): void {
    this.cache = null;
  }

  /**
   * Last resolved runtime, if a send or dashboard read has already warmed it.
   * Used by synchronous health checks that cannot await the database; callers
   * must fall back to the environment when this is null.
   */
  peek(): GatewayRuntime | null {
    return this.cache?.value ?? null;
  }

  /**
   * The configuration a send or balance check must use. Cached briefly because
   * every outbound message reads it, and invalidated on every dashboard change.
   */
  async runtime(): Promise<GatewayRuntime> {
    if (this.cache && Date.now() - this.cache.at < CACHE_TTL_MS) {
      return this.cache.value;
    }

    const [row, env] = await Promise.all([this.row(), Promise.resolve(resolveArkeselConfig())]);
    const config: ArkeselConfig = { ...env };
    let keyFromDatabase = false;
    let keyError: string | undefined;

    if (row.apiKeyCiphertext) {
      try {
        config.apiKey = openSecret(row.apiKeyCiphertext);
        config.keySource = 'database';
        keyFromDatabase = true;
      } catch {
        keyError =
          'The stored Arkesel API key cannot be decrypted (the encryption key changed). The environment key is used instead until it is replaced.';
        this.logger.warn(keyError);
      }
    }

    if (row.senderId) config.senderId = row.senderId;
    if (row.baseUrl) config.baseUrl = row.baseUrl.replace(/\/+$/, '');

    const value: GatewayRuntime = {
      enabled: row.enabled,
      config,
      keyFromDatabase,
      keyError,
    };
    this.cache = { at: Date.now(), value };
    return value;
  }

  async view(): Promise<SmsGatewayView> {
    const [row, runtime] = await Promise.all([this.row(), this.runtime()]);
    const env = resolveArkeselConfig();
    const missing = arkeselConfigGaps(runtime.config);
    const source = runtime.keyFromDatabase
      ? 'database'
      : runtime.config.apiKey
        ? 'environment'
        : 'none';

    return {
      provider: 'arkesel',
      enabled: row.enabled,
      // A platform sender is only needed for platform messages; a key is what
      // makes the gateway reachable at all.
      configured: Boolean(runtime.config.apiKey),
      missingConfiguration: missing,
      apiKey: {
        configured: Boolean(runtime.config.apiKey),
        source,
        masked: maskSecret(row.apiKeyLast4 || (env.apiKey ? last4Of(env.apiKey) : null)),
        last4: row.apiKeyLast4 || (env.apiKey ? last4Of(env.apiKey) : null),
        error: runtime.keyError ?? null,
      },
      senderId: runtime.config.senderId || null,
      senderIdSource: row.senderId ? 'database' : env.senderId ? 'environment' : 'none',
      baseUrl: runtime.config.baseUrl,
      countryCode: runtime.config.countryCode,
      lowBalanceThreshold: row.lowBalanceThreshold,
      balance: {
        value: row.lastBalance,
        checkedAt: row.lastBalanceAt ? row.lastBalanceAt.toISOString() : null,
        accountName: row.lastBalanceAccount,
        error: row.lastBalanceError,
        low:
          row.lastBalance !== null &&
          row.lastBalance !== undefined &&
          row.lastBalance <= row.lowBalanceThreshold,
        threshold: row.lowBalanceThreshold,
      },
      updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
      updatedById: row.updatedById,
    };
  }

  async update(input: UpdateGatewayInput, actorId: string): Promise<SmsGatewayView> {
    const data: Record<string, unknown> = { updatedById: actorId };
    const changed: string[] = [];

    if (input.apiKey !== undefined) {
      const apiKey = input.apiKey.trim();
      if (!apiKey) {
        data.apiKeyCiphertext = null;
        data.apiKeyLast4 = null;
      } else {
        if (apiKey.length < 8) {
          throw new BadRequestException('An Arkesel API key is at least 8 characters.');
        }
        data.apiKeyCiphertext = sealSecret(apiKey);
        data.apiKeyLast4 = last4Of(apiKey);
        data.lastBalanceError = null;
      }
      changed.push('apiKey');
    }

    if (input.senderId !== undefined) {
      const senderId = input.senderId.trim().toUpperCase();
      if (senderId && !SENDER_ID_PATTERN.test(senderId)) {
        throw new BadRequestException(
          'A sender ID must be 3-11 letters or digits and contain no spaces or symbols.',
        );
      }
      data.senderId = senderId || null;
      changed.push('senderId');
    }

    if (input.baseUrl !== undefined) {
      const baseUrl = input.baseUrl.trim().replace(/\/+$/, '');
      if (baseUrl) {
        let parsed: URL;
        try {
          parsed = new URL(baseUrl);
        } catch {
          throw new BadRequestException('The base URL must be a valid http(s) URL.');
        }
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          throw new BadRequestException('The base URL must start with http:// or https://.');
        }
        if (parsed.username || parsed.password) {
          throw new BadRequestException('The base URL must not contain credentials.');
        }
        const host = parsed.hostname.toLowerCase();
        const blocked =
          host === 'localhost' ||
          host === '::1' ||
          host === '[::1]' ||
          host.endsWith('.local') ||
          /^127\./.test(host) ||
          /^10\./.test(host) ||
          /^192\.168\./.test(host) ||
          /^169\.254\./.test(host) ||
          /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
          /^0\./.test(host);
        if (blocked) {
          throw new BadRequestException('The base URL must point to a public SMS gateway host.');
        }
        if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
          throw new BadRequestException('The production SMS gateway base URL must use HTTPS.');
        }
      }
      data.baseUrl = baseUrl || null;
      changed.push('baseUrl');
    }

    if (input.lowBalanceThreshold !== undefined) {
      const threshold = Number(input.lowBalanceThreshold);
      if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1_000_000) {
        throw new BadRequestException('The low-balance threshold must be between 0 and 1,000,000.');
      }
      data.lowBalanceThreshold = Math.round(threshold);
      changed.push('lowBalanceThreshold');
    }

    if (!changed.length) return this.view();

    await this.prisma.smsGatewaySettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, ...data },
      update: data,
    });
    this.invalidate();

    await this.audit.log({
      userId: actorId,
      action: 'SMS_GATEWAY_UPDATED',
      module: 'SMS',
      resourceId: SETTINGS_ID,
      // The key itself is never written to the audit log, only that it changed.
      metadata: {
        changed,
        senderId: data.senderId ?? undefined,
        baseUrl: data.baseUrl ?? undefined,
        lowBalanceThreshold: data.lowBalanceThreshold ?? undefined,
      },
    });

    return this.view();
  }

  async setEnabled(enabled: boolean, actorId: string, confirmDisable = false): Promise<SmsGatewayView> {
    if (!enabled && !confirmDisable) {
      throw new BadRequestException(
        'Disabling the central SMS gateway stops SMS for every school. Send confirmDisable: true to proceed.',
      );
    }
    const current = await this.row();
    if (current.enabled !== enabled) {
      await this.prisma.smsGatewaySettings.update({
        where: { id: SETTINGS_ID },
        data: { enabled, updatedById: actorId },
      });
      this.invalidate();
      await this.audit.log({
        userId: actorId,
        action: enabled ? 'SMS_GATEWAY_ENABLED' : 'SMS_GATEWAY_DISABLED',
        module: 'SMS',
        resourceId: SETTINGS_ID,
        metadata: { enabled },
      });
    }
    return this.view();
  }

  /**
   * Stores the outcome of a real balance call. A failed check never overwrites
   * the last known balance, so the dashboard can distinguish "last known 614 at
   * 09:12" from "the provider is unreachable now".
   */
  async recordBalance(result: SmsBalanceResult): Promise<SmsGatewayView> {
    const success =
      typeof result.balance === 'number' && Number.isFinite(result.balance);
    const data = success
      ? {
          lastBalance: Math.round(result.balance as number),
          lastBalanceAt: new Date(),
          lastBalanceAccount: result.accountName || null,
          lastBalanceError: null,
        }
      : { lastBalanceError: result.error || 'The provider returned no balance.' };

    await this.prisma.smsGatewaySettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, ...data },
      update: data,
    });
    this.invalidate();
    return this.view();
  }
}
