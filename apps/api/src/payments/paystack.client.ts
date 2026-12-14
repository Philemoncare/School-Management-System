import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

export type PaystackMode = 'test' | 'live';
export type MomoProviderCode = 'MTN' | 'TELECEL' | 'AT';

export const MOMO_PROVIDERS: Record<
  MomoProviderCode,
  { code: string; label: string; paystack: string }
> = {
  MTN: { code: 'MTN', label: 'MTN Mobile Money', paystack: 'mtn' },
  TELECEL: { code: 'TELECEL', label: 'Telecel Cash', paystack: 'vod' },
  AT: { code: 'AT', label: 'AT Money (AirtelTigo)', paystack: 'atl' },
};

export interface PaystackConfig {
  mode: PaystackMode;
  configured: boolean;
  simulator: boolean;
  secretKey: string;
  publicKey: string;
  webhookSecret: string;
}

export interface MobileMoneyChargeInput {
  email: string;
  amountPesewas: number;
  reference: string;
  phone: string;
  provider: MomoProviderCode;
  metadata?: Record<string, unknown>;
}

export interface NormalizedTransaction {
  success: boolean;
  status: string;
  amountPesewas: number;
  currency: string;
  channel: string | null;
  reference: string;
  gatewayResponse: string | null;
  gatewayMessage: string | null;
  paidAt: Date | null;
  transactionId: string | null;
  authorizationCode: string | null;
  authorization: Record<string, unknown> | null;
}

function readEnv(name: string): string {
  return String(process.env[name] || '').trim();
}

/**
 * Paystack credentials are resolved exclusively from backend environment
 * variables. The frontend never receives a key, and there is no runtime
 * test/live toggle: the deployment chooses one mode with PAYSTACK_MODE.
 */
export function resolvePaystackConfig(): PaystackConfig {
  const requested = readEnv('PAYSTACK_MODE').toLowerCase();
  const mode: PaystackMode = requested === 'live' ? 'live' : 'test';
  const prefix = mode === 'live' ? 'PAYSTACK_LIVE' : 'PAYSTACK_TEST';

  const secretKey =
    readEnv(`${prefix}_SECRET_KEY`) ||
    readEnv('PAYSTACK_SECRET_KEY') ||
    (mode === 'test' ? readEnv('PAYSTACK_TEST_SECRET_KEY') : '');
  const publicKey =
    readEnv(`${prefix}_PUBLIC_KEY`) || readEnv('PAYSTACK_PUBLIC_KEY');
  const webhookSecret =
    readEnv(`${prefix}_WEBHOOK_SECRET`) || readEnv('PAYSTACK_WEBHOOK_SECRET') || secretKey;

  // A local simulator is only ever available in a non-production test
  // deployment without a Paystack key. It can never be selected in production.
  const simulator =
    mode === 'test' &&
    !secretKey &&
    readEnv('PAYSTACK_SIMULATOR').toLowerCase() !== 'false' &&
    readEnv('NODE_ENV').toLowerCase() !== 'production';

  return {
    mode,
    configured: Boolean(secretKey) || simulator,
    simulator,
    secretKey,
    publicKey,
    webhookSecret,
  };
}

@Injectable()
export class PaystackClient {
  private readonly logger = new Logger(PaystackClient.name);
  private readonly baseUrl =
    readEnv('PAYSTACK_BASE_URL') || 'https://api.paystack.co';

  getConfig(): PaystackConfig {
    return resolvePaystackConfig();
  }

  /** Safe, secret-free view for status screens. */
  getPublicStatus() {
    const config = this.getConfig();
    return {
      provider: 'Paystack',
      currency: 'GHS',
      mode: config.mode,
      configured: config.configured,
      simulator: config.simulator,
      webhookConfigured: Boolean(config.webhookSecret),
      hasPublicKey: Boolean(config.publicKey),
      supportedMomoProviders: Object.values(MOMO_PROVIDERS).map((provider) => ({
        code: provider.code,
        label: provider.label,
      })),
    };
  }

  async chargeMobileMoney(input: MobileMoneyChargeInput) {
    const config = this.getConfig();

    if (config.simulator) {
      return {
        simulated: true,
        reference: input.reference,
        status: 'pending',
        displayText:
          'Simulated Mobile Money request. Complete it from Developer Mode; no real money moves.',
        authorizationUrl: null as string | null,
        raw: null as Record<string, unknown> | null,
      };
    }

    if (!config.secretKey) {
      throw new ServiceUnavailableException(
        'Paystack is not configured. Add the backend Paystack secret key for the active mode.',
      );
    }

    const provider = MOMO_PROVIDERS[input.provider];
    if (!provider) {
      throw new ServiceUnavailableException('Unsupported Mobile Money provider.');
    }

    const data = await this.request('/charge', {
      method: 'POST',
      body: {
        email: input.email,
        amount: input.amountPesewas,
        currency: 'GHS',
        reference: input.reference,
        channels: ['mobile_money'],
        mobile_money: {
          phone: input.phone,
          provider: provider.paystack,
        },
        metadata: {
          ...(input.metadata || {}),
          momo_provider: provider.code,
          momo_number: input.phone,
        },
      },
    });

    return {
      simulated: false,
      reference: String(data?.reference || input.reference),
      status: String(data?.status || 'pending'),
      displayText:
        data?.display_text ||
        'Approve the payment request on your phone, then verify the transaction.',
      authorizationUrl: (data?.authorization_url as string | undefined) || null,
      raw: data as Record<string, unknown>,
    };
  }

  async verifyTransaction(reference: string): Promise<NormalizedTransaction> {
    const config = this.getConfig();
    if (config.simulator) {
      throw new ServiceUnavailableException(
        'Paystack is running in local simulation mode. Complete the payment from Developer Mode.',
      );
    }
    if (!config.secretKey) {
      throw new ServiceUnavailableException('Paystack is not configured.');
    }

    const data = await this.request(
      `/transaction/verify/${encodeURIComponent(reference)}`,
      { method: 'GET' },
    );

    return {
      success: String(data?.status).toLowerCase() === 'success',
      status: String(data?.status || 'unknown').toLowerCase(),
      amountPesewas: Math.round(Number(data?.amount ?? 0)),
      currency: String(data?.currency || '').toUpperCase(),
      channel: data?.channel ? String(data.channel) : null,
      reference: String(data?.reference || reference),
      gatewayResponse: data?.gateway_response ? String(data.gateway_response) : null,
      gatewayMessage: data?.message ? String(data.message) : null,
      paidAt: data?.paid_at ? new Date(String(data.paid_at)) : null,
      transactionId: data?.id != null ? String(data.id) : null,
      authorizationCode:
        data?.authorization?.authorization_code != null
          ? String(data.authorization.authorization_code)
          : null,
      authorization:
        data?.authorization && typeof data.authorization === 'object'
          ? (data.authorization as Record<string, unknown>)
          : null,
    };
  }

  /**
   * Paystack signs webhook payloads with HMAC-SHA512 using the webhook secret
   * (the account secret key unless a dedicated signing secret is configured).
   */
  verifyWebhookSignature(
    rawBody: Buffer | string | undefined,
    signature: string | undefined,
  ): boolean {
    const config = this.getConfig();
    if (!config.webhookSecret || !rawBody || !signature) return false;

    const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
    const expected = createHmac('sha512', config.webhookSecret)
      // The runtime Buffer is correct; this cast only bridges a
      // @types/node/Buffer generic mismatch in the type checker.
      .update(payload as unknown as string)
      .digest('hex');
    const provided = signature.trim().toLowerCase();

    if (expected.length !== provided.length) return false;
    try {
      return timingSafeEqual(
        Buffer.from(expected, 'hex') as unknown as Uint8Array,
        Buffer.from(provided, 'hex') as unknown as Uint8Array,
      );
    } catch {
      return false;
    }
  }

  assertWebhookConfigured(): void {
    const config = this.getConfig();
    if (!config.webhookSecret) {
      throw new UnauthorizedException('Paystack webhook secret is not configured.');
    }
  }

  private async request(
    path: string,
    options: { method: 'GET' | 'POST'; body?: Record<string, unknown> },
  ): Promise<any> {
    const config = this.getConfig();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method: options.method,
        headers: {
          Authorization: `Bearer ${config.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const payload: any = await response.json().catch(() => null);

      if (!response.ok || payload?.status === false) {
        const message =
          payload?.message ||
          `Paystack request failed with HTTP ${response.status}.`;
        this.logger.warn(`Paystack ${options.method} ${path} failed: ${message}`);
        throw new ServiceUnavailableException(message);
      }

      return payload?.data;
    } catch (error: any) {
      if (error?.name === 'AbortError') {
        throw new ServiceUnavailableException(
          'Paystack did not respond in time. Please try again.',
        );
      }
      if (error?.status) throw error;
      this.logger.warn(`Paystack ${options.method} ${path} error: ${error?.message}`);
      throw new ServiceUnavailableException(
        'Could not reach Paystack. Check the connection and try again.',
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
