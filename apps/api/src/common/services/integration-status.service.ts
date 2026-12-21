import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ServiceUnconfiguredException } from '../exceptions/unsupported-feature.exception';
import {
  arkeselConfigGaps,
  resolveArkeselConfig,
} from '../utils/sms-gateway';
import { resolveEmailProviderKind } from '../../communication/providers/email.provider';
import { resolveSmsProviderKind } from '../../communication/providers/sms.provider';
import { resolvePaystackConfig } from '../../payments/paystack.client';
import { SmsGatewaySettingsService } from '../../sms/sms-gateway-settings.service';

export type IntegrationName = 'SMS' | 'EMAIL' | 'PAYMENTS' | 'STORAGE' | 'REDIS' | 'WHATSAPP' | 'AI';

export interface IntegrationCheckResult {
  service: IntegrationName;
  configured: boolean;
  provider: string;
  missingConfig: string[];
  message: string;
}

@Injectable()
export class IntegrationStatusService {
  private readonly logger = new Logger(IntegrationStatusService.name);

  constructor(
    // Optional: the dashboard-managed credential is only known after a send or
    // a gateway read has warmed the settings cache.
    @Optional() private readonly smsGateway?: SmsGatewaySettingsService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  checkSms(): IntegrationCheckResult {
    const providerKind = resolveSmsProviderKind();
    if (providerKind === 'console') {
      return {
        service: 'SMS',
        configured: false,
        provider: 'Console preview (no carrier delivery)',
        missingConfig: ['A registered Arkesel sender ID and SMS_PROVIDER=arkesel'],
        message:
          'SMS preview mode is active. Messages are logged to the API console and are not sent to a carrier.',
      };
    }

    const runtime = this.smsGateway?.peek();
    const config = runtime?.config ?? resolveArkeselConfig();
    const provider = 'Arkesel';
    const missing = arkeselConfigGaps(config);

    // A gateway is only "configured" when the provider that CommunicationModule
    // actually selected would accept a send. Key alone is not enough: without a
    // registered sender ID Arkesel rejects every message.
    const disabled = runtime ? !runtime.enabled : false;
    const configured = missing.length === 0 && !disabled;

    return {
      service: 'SMS',
      configured,
      provider,
      missingConfig: missing,
      message: disabled
        ? 'SMS sending is disabled for every school by the platform administrator.'
        : configured
          ? `SMS gateway is active via ${provider}${config.keySource === 'sandbox' ? ' (sandbox credentials - development sends only)' : ''}.`
          : `SMS sending is not available: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not configured, so messages will not be delivered.`,
    };
  }

  checkEmail(): IntegrationCheckResult {
    const kind = resolveEmailProviderKind();
    const provider =
      kind === 'resend'
        ? 'Resend'
        : kind === 'smtp'
          ? 'SMTP (Nodemailer)'
          : 'Not configured';
    const missing = kind === 'console' ? ['RESEND_API_KEY or SMTP credentials'] : [];
    const configured = kind !== 'console';

    return {
      service: 'EMAIL',
      configured,
      provider,
      missingConfig: missing,
      message: configured
        ? `Email service is configured via ${provider}.`
        : 'Email delivery is not configured. Set RESEND_API_KEY or SMTP credentials so OTP and notification emails can be sent.',
    };
  }

  checkPayments(): IntegrationCheckResult {
    const config = resolvePaystackConfig();
    const mode = config.mode.toUpperCase();
    const provider = `Paystack (${config.mode} mode)`;
    const missing: string[] = [];

    if (!config.secretKey) {
      missing.push(`PAYSTACK_${mode}_SECRET_KEY`);
    }
    if (!config.webhookSecret) {
      missing.push(`PAYSTACK_${mode}_WEBHOOK_SECRET`);
    }

    // The local simulator is a development-only transport. It is reported as
    // configured so the billing UI can exercise the full workflow, but the
    // message makes it obvious that no real money moves.
    const configured = Boolean(config.secretKey || config.simulator);

    return {
      service: 'PAYMENTS',
      configured,
      provider: config.simulator ? 'Paystack simulator (development only)' : provider,
      missingConfig: config.simulator ? [] : missing,
      message: config.simulator
        ? 'Paystack is not configured, so the development simulator is active. No real money moves and simulated payments cannot activate production subscriptions.'
        : configured && missing.length === 0
          ? `Paystack ${config.mode} mode is configured with webhook verification.`
          : configured
            ? `Paystack ${config.mode} keys are present, but the webhook signing secret is missing. Payments cannot be verified until it is set.`
            : `Paystack ${config.mode} credentials are not configured. Add the backend secret key and webhook secret to enable Mobile Money payments.`,
    };
  }

  checkStorage(): IntegrationCheckResult {
    const provider = process.env.STORAGE_PROVIDER || 'Local Disk / S3';
    const missing: string[] = [];

    const isCloud = process.env.STORAGE_TYPE === 's3' || process.env.STORAGE_TYPE === 'cloudinary';
    if (isCloud) {
      if (!process.env.AWS_S3_BUCKET && !process.env.CLOUDINARY_URL) {
        missing.push('AWS_S3_BUCKET or CLOUDINARY_URL');
      }
    }

    const configured = missing.length === 0;

    return {
      service: 'STORAGE',
      configured,
      provider,
      missingConfig: missing,
      message: configured
        ? 'File storage is configured.'
        : 'Cloud file storage is not configured. Falling back to local storage.',
    };
  }

  checkRedis(): IntegrationCheckResult {
    const provider = 'Redis / BullMQ';
    const missing: string[] = [];

    const hasRedis = Boolean(process.env.REDIS_HOST || process.env.REDIS_URL);
    if (!hasRedis) {
      missing.push('REDIS_HOST');
    }

    const configured = missing.length === 0;

    return {
      service: 'REDIS',
      configured,
      provider,
      missingConfig: missing,
      message: configured
        ? 'Redis message queue is active.'
        : 'Redis queue is not configured. Background jobs will run synchronously.',
    };
  }

  checkWhatsApp(): IntegrationCheckResult {
    const provider = 'WhatsApp Business API';
    const missing: string[] = [];

    const hasToken = Boolean(process.env.WHATSAPP_API_TOKEN || process.env.META_WA_TOKEN);
    if (!hasToken) {
      missing.push('WHATSAPP_API_TOKEN');
    }

    const configured = missing.length === 0;

    return {
      service: 'WHATSAPP',
      configured,
      provider,
      missingConfig: missing,
      message: configured
        ? 'WhatsApp messaging service is active.'
        : 'WhatsApp integration is not configured.',
    };
  }

  /**
   * AI readiness lives in the database (Super Admin-managed providers, models
   * and task routes), not in env vars, so this check queries the ai_* tables.
   * A MOCK provider keeps the pipeline testable but is never reported as a
   * production-ready provider.
   */
  async checkAi(): Promise<IntegrationCheckResult> {
    if (!this.prisma) {
      return {
        service: 'AI',
        configured: false,
        provider: 'Unavailable',
        missingConfig: ['database access for AI configuration tables'],
        message: 'AI integration status cannot be read because the database is unavailable.',
      };
    }
    let settings: any = null;
    let providers: Array<{ kind: string; label: string }> = [];
    let readyRoutes = 0;
    try {
      [settings, providers, readyRoutes] = await Promise.all([
        this.prisma.aiPlatformSettings.findUnique({ where: { id: 'platform' } }),
        this.prisma.aiProviderConfig.findMany({ where: { enabled: true }, select: { kind: true, label: true } }),
        this.prisma.aiTaskRoute.count({ where: { enabled: true, primaryModelId: { not: null } } }),
      ]);
    } catch {
      return {
        service: 'AI',
        configured: false,
        provider: 'Not migrated',
        missingConfig: ['AI foundation migration'],
        message: 'The central AI gateway tables are not present on this database yet.',
      };
    }
    const real = providers.filter((p) => p.kind !== 'MOCK');
    const missing: string[] = [];
    if (!settings?.platformEnabled) missing.push('the platform AI switch (Super Admin → AI settings)');
    if (real.length === 0) missing.push('at least one enabled real provider with sealed credentials');
    if (readyRoutes === 0) missing.push('at least one enabled task route with a primary model');
    const configured = missing.length === 0;
    return {
      service: 'AI',
      configured,
      provider: real.length
        ? [...new Set(real.map((p) => p.kind))].join(', ')
        : providers.length
          ? 'MOCK only (pipeline testing, no real AI calls)'
          : 'No providers configured',
      missingConfig: missing,
      message: configured
        ? `Central AI gateway is active: ${real.length} real provider(s) and ${readyRoutes} ready task route(s).`
        : `AI is not usable yet. Missing: ${missing.join(', ')}.`,
    };
  }

  async getStatus(service: IntegrationName): Promise<IntegrationCheckResult> {
    switch (service) {
      case 'SMS':
        return this.checkSms();
      case 'EMAIL':
        return this.checkEmail();
      case 'PAYMENTS':
        return this.checkPayments();
      case 'STORAGE':
        return this.checkStorage();
      case 'REDIS':
        return this.checkRedis();
      case 'WHATSAPP':
        return this.checkWhatsApp();
      case 'AI':
        return this.checkAi();
      default:
        return {
          service,
          configured: false,
          provider: 'Unknown',
          missingConfig: ['CONFIGURATION'],
          message: `Unknown service ${service}`,
        };
    }
  }

  async getAllStatuses(): Promise<Record<IntegrationName, IntegrationCheckResult>> {
    const [sms, email, payments, storage, redis, whatsapp, ai] = await Promise.all([
      Promise.resolve(this.checkSms()),
      Promise.resolve(this.checkEmail()),
      Promise.resolve(this.checkPayments()),
      Promise.resolve(this.checkStorage()),
      Promise.resolve(this.checkRedis()),
      Promise.resolve(this.checkWhatsApp()),
      this.checkAi(),
    ]);
    return { SMS: sms, EMAIL: email, PAYMENTS: payments, STORAGE: storage, REDIS: redis, WHATSAPP: whatsapp, AI: ai };
  }

  async assertConfigured(service: IntegrationName, featureName?: string): Promise<void> {
    const status = await this.getStatus(service);
    if (!status.configured) {
      this.logger.warn(
        `Attempted to use unconfigured integration '${service}' for feature '${featureName || 'unspecified'}'`,
      );
      throw new ServiceUnconfiguredException(
        service,
        status.message,
        status.missingConfig,
      );
    }
  }
}
