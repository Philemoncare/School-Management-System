import { Injectable, Logger } from '@nestjs/common';

export interface SmsOptions {
  to: string;
  message: string;
  /**
   * School that initiated the message. When set, the provider resolves the
   * school's approved sender ID under the central Arkesel account and refuses
   * to send if there is none. Omit only for platform-level messages (sign-in
   * codes) that are not attributed to a school.
   */
  schoolId?: string;
  /**
   * Explicit sender override, checked against the school's approved identity
   * when `schoolId` is present. Never take this from a request body without
   * comparing it to the authenticated school's configuration.
   */
  senderId?: string;
}

/**
 * Result from a provider SMS send.
 * `accepted` means the provider accepted the message for delivery.
 * The final DELIVERED status is tracked separately via provider receipts.
 */
export interface SmsSendResult {
  success: boolean;
  reference?: string;
  error?: string;
  code?: string;
  /**
   * True only when a real provider has handed the message to the carrier.
   * Even then this is provider *acceptance*, not a confirmed delivery - the
   * final DELIVERED status must come from a provider delivery receipt.
   */
  accepted?: boolean;
  /** Identity presented to the carrier, for the delivery audit trail. */
  senderId?: string;
  /**
   * HTTP status the provider answered with, when a request was actually made.
   * Undefined for local rejections (unapproved sender, disabled gateway, an
   * invalid phone number) and for transport failures where no response arrived.
   */
  providerStatus?: number;
  /**
   * The provider's raw response body, bounded and with the credential redacted
   * by the adapter. Stored on the delivery row so the Super Admin can see what
   * Arkesel actually said, not only a summarised error.
   */
  providerResponse?: string;
  /**
   * True only when a failed send is safe for the queue to retry: the provider
   * definitely refused it (rate limit / server error) rather than the outcome
   * being ambiguous (timeout / dropped connection).
   */
  retryable?: boolean;
}

/**
 * Platform-level view of the SMS provider's own wallet. This is NOT a school's
 * credit balance: schools are billed from `School.smsCreditBalance` through the
 * audited ledger in SmsService, while this is the pool of credits SchooMA bought
 * from the gateway operator.
 */
export interface SmsBalanceResult {
  configured: boolean;
  balance?: number;
  accountName?: string;
  country?: string;
  keySource?: string;
  error?: string;
}

export abstract class SmsProvider {
  abstract send(options: SmsOptions): Promise<SmsSendResult>;
  /** `timeoutMs` lets the dashboard bound a balance check it is waiting on. */
  abstract getBalance(timeoutMs?: number): Promise<SmsBalanceResult>;
}

export type SmsProviderKind = 'arkesel' | 'console';

/**
 * Selects the SMS transport explicitly.
 *
 * Production and normal development use the live Arkesel gateway. Setting
 * `SMS_PROVIDER=console` is a local-only escape hatch for environments without
 * a registered Arkesel sender ID: messages are previewed in the API log and
 * never reported as delivered or charged.
 */
export function resolveSmsProviderKind(
  env: NodeJS.ProcessEnv = process.env,
): SmsProviderKind {
  const value = (env.SMS_PROVIDER || '').trim().toLowerCase();
  return ['console', 'preview', 'dev', 'none'].includes(value) ? 'console' : 'arkesel';
}

/**
 * Fallback transport used when no real gateway is configured.
 *
 * It NEVER reports a successful send. Treating a "successful" console log as a
 * real delivery was previously fabricating DELIVERED statuses and silently
 * deducting SMS credits for messages that were never handed to any carrier.
 *
 * The live implementation is ArkeselSmsProvider, selected by
 * CommunicationModule when an Arkesel API key is present.
 */
@Injectable()
export class ConsoleSmsProvider extends SmsProvider {
  private readonly logger = new Logger('ConsoleSmsProvider');

  async send(options: SmsOptions): Promise<SmsSendResult> {
    const failureMessage =
      'No SMS provider is configured yet. Messages are previewed only and were not delivered.';
    if (
      process.env.NODE_ENV !== 'production' ||
      process.env.DEV_MODE === 'true' ||
      process.env.ALLOW_DEV_SIMULATION === 'true'
    ) {
      this.logger.warn(
        `[SMS DEV PREVIEW - SIMULATED, NOT SENT] To: ${options.to} | Message: ${options.message}`,
      );
      return {
        success: false,
        accepted: false,
        code: 'SERVICE_UNCONFIGURED',
        error: failureMessage,
      };
    }

    this.logger.warn(
      `[SMS NOT SENT] No SMS provider is configured for production sends to ${options.to}.`,
    );

    return {
      success: false,
      accepted: false,
      code: 'SERVICE_UNCONFIGURED',
      error: failureMessage,
    };
  }

  async getBalance(timeoutMs?: number): Promise<SmsBalanceResult> {
    void timeoutMs;
    return {
      configured: false,
      error: 'No SMS provider is configured for this deployment.',
    };
  }
}
