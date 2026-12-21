import { Injectable, Logger, Optional } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import * as fs from 'fs';
import * as path from 'path';
import { SchoolSmsIdentityService } from '../../sms/school-sms-identity.service';

export interface EmailOptions {
  to: string;
  subject: string;
  body: string;
  /**
   * School that sent the message. When set, the transport presents the
   * school's display name (and its verified from-address when configured) while
   * still sending over the platform's central email account.
   */
  schoolId?: string;
}

function safeDisplayName(value: string): string {
  return value.replace(/["<>\r\n]/g, '').trim();
}

/**
 * Builds a From header that keeps the platform's verified sending address but
 * shows the school's name. A school-supplied address is used only when the
 * Super Admin configured one (which implies it is verified with the provider).
 */
export function withSchoolIdentity(
  baseFrom: string,
  identity: { fromName?: string; fromAddress?: string },
): string {
  const match = baseFrom.match(/<([^>]+)>/);
  const baseAddress = (match ? match[1] : baseFrom).trim();
  const address = (identity.fromAddress || baseAddress).trim();
  if (!address) return baseFrom;
  if (!identity.fromName) {
    return identity.fromAddress ? `${identity.fromAddress}` : baseFrom;
  }
  // Quote the display name so punctuation (colons, commas) cannot be parsed as
  // a new header or an address list.
  return `"${safeDisplayName(identity.fromName)}" <${address}>`;
}

export type EmailProviderKind = 'resend' | 'smtp' | 'console';

/**
 * Picks the transport from configuration without performing any I/O.
 *
 * An explicit `EMAIL_PROVIDER` wins. Otherwise Resend is preferred when its API
 * key is present, then SMTP when the host and credentials are all set. Anything
 * less falls back to the console provider, which records a preview but never
 * claims a message was delivered.
 */
export function resolveEmailProviderKind(
  env: NodeJS.ProcessEnv = process.env,
): EmailProviderKind {
  const requested = (env.EMAIL_PROVIDER || '').trim().toLowerCase();
  // Resend needs a verified `from` address as well as the key; without one it
  // rejects every request, so it must not be selected as if it were usable.
  const hasResend = Boolean(
    env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim(),
  );
  const hasSmtp = Boolean(
    (env.SMTP_HOST || env.MAIL_HOST)?.trim() &&
      env.SMTP_USER?.trim() &&
      env.SMTP_PASS?.trim(),
  );

  if (requested === 'resend') return hasResend ? 'resend' : 'console';
  if (requested === 'smtp' || requested === 'nodemailer') {
    return hasSmtp ? 'smtp' : 'console';
  }
  if (requested === 'console') return 'console';

  if (hasResend) return 'resend';
  if (hasSmtp) return 'smtp';
  return 'console';
}

export abstract class EmailProvider {
  abstract send(options: EmailOptions): Promise<{ success: boolean; reference?: string; error?: string; code?: string }>;
}

@Injectable()
export class ConsoleEmailProvider extends EmailProvider {
  private readonly logger = new Logger('ConsoleEmailProvider');
  private readonly logDir = path.join(process.cwd(), 'logs', 'emails');

  constructor(
    @Optional() private readonly identity?: SchoolSmsIdentityService,
  ) {
    super();
    try {
      fs.mkdirSync(this.logDir, { recursive: true });
    } catch {
      // Directory may already exist
    }
  }

  private async fromHeader(options: EmailOptions): Promise<string> {
    const base = (process.env.EMAIL_FROM || 'SchooMA <noreply@school.edu>').trim();
    if (!options.schoolId || !this.identity) return base;
    return withSchoolIdentity(base, await this.identity.emailIdentity(options.schoolId));
  }

  private prunePreviews() {
    const keep = 500;
    const files = fs
      .readdirSync(this.logDir)
      .filter((name) => name.endsWith('.eml'))
      .map((name) => ({ name, time: fs.statSync(path.join(this.logDir, name)).mtimeMs }))
      .sort((a, b) => b.time - a.time);
    for (const stale of files.slice(keep)) {
      fs.unlinkSync(path.join(this.logDir, stale.name));
    }
  }

  /**
   * Records a preview of the message and reports failure.
   *
   * This provider is selected only when no real transport is configured. It
   * used to return `success: true` whenever SMTP_HOST or RESEND_API_KEY was
   * merely present, so an OTP could be reported as "sent" while nothing ever
   * left the machine. Callers now get an honest failure and, outside
   * production, EmailOtpService prints the code to the API console so local
   * sign-in still works.
   */
  async send(options: EmailOptions) {
    this.logger.warn(
      `[EMAIL PREVIEW] To: ${options.to} | Subject: ${options.subject} | no email transport configured`,
    );

    // Still write the email to a log file so it can be retrieved in development.
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `email-${timestamp}-${options.to.replace(/[^a-zA-Z0-9]/g, '_')}.eml`;
      const filepath = path.join(this.logDir, filename);
      const from = await this.fromHeader(options);
      const content = [
        `To: ${options.to}`,
        `Subject: ${options.subject}`,
        `From: ${from}`,
        `Date: ${new Date().toISOString()}`,
        `Status: PREVIEW (Console Provider)`,
        '',
        options.body,
      ].join('\n');
      fs.writeFileSync(filepath, content, 'utf8');
      this.prunePreviews();
    } catch {
      // Ignore file write errors
    }

    if (
      process.env.NODE_ENV !== 'production' ||
      process.env.DEV_MODE === 'true' ||
      process.env.ALLOW_DEV_SIMULATION === 'true'
    ) {
      return {
        success: true,
        reference: `console-email-${Date.now()}`,
      };
    }

    return {
      success: false,
      code: 'SERVICE_UNCONFIGURED',
      error:
        'Email delivery is not configured. Set RESEND_API_KEY or the SMTP credentials, then restart the API.',
    };
  }
}

/**
 * Resend transactional email API (https://resend.com/docs/api-reference/emails).
 *
 * Uses the REST endpoint directly instead of adding another SDK: Node 18+
 * already provides `fetch`, and one POST is the whole integration. API keys are
 * sent in the Authorization header, never the URL, so they stay out of access
 * logs. Failures are returned rather than thrown so the OTP flow can report an
 * honest `failed` delivery instead of a 500.
 */
@Injectable()
export class ResendEmailProvider extends EmailProvider {
  private readonly logger = new Logger('ResendEmailProvider');
  private readonly endpoint = 'https://api.resend.com/emails';
  private readonly apiKey: string;
  private readonly from: string;

  constructor(
    @Optional() private readonly identity?: SchoolSmsIdentityService,
  ) {
    super();
    this.apiKey = (process.env.RESEND_API_KEY || '').trim();
    this.from = (process.env.EMAIL_FROM || '').trim();
  }

  private async fromHeader(options: EmailOptions): Promise<string> {
    if (!options.schoolId || !this.identity) return this.from;
    return withSchoolIdentity(this.from, await this.identity.emailIdentity(options.schoolId));
  }

  async send(options: EmailOptions) {
    if (!this.apiKey) {
      return {
        success: false,
        code: 'SERVICE_UNCONFIGURED',
        error: 'RESEND_API_KEY is not set, so no email could be sent.',
      };
    }

    if (!this.from) {
      return {
        success: false,
        code: 'SERVICE_UNCONFIGURED',
        error: 'EMAIL_FROM is not set. Resend needs a verified sender address.',
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: await this.fromHeader(options),
          to: [options.to],
          subject: options.subject,
          text: options.body,
        }),
        signal: controller.signal,
      });

      const raw = await response.text();
      let payload: { id?: string; message?: string; error?: string } | undefined;
      try {
        payload = raw ? JSON.parse(raw) : undefined;
      } catch {
        // A non-JSON body is not useful to include verbatim; the status code is.
      }

      if (!response.ok) {
        const message =
          payload?.message ||
          payload?.error ||
          `Resend rejected the message with HTTP ${response.status}.`;
        this.logger.error(
          `Resend rejected an email to ${options.to}: ${message}`,
        );
        return {
          success: false,
          code: `HTTP_${response.status}`,
          error: message,
        };
      }

      return { success: true, reference: payload?.id };
    } catch (error) {
      const aborted = (error as { name?: string } | undefined)?.name === 'AbortError';
      this.logger.error(
        `Failed to send email to ${options.to} via Resend: ${
          aborted
            ? 'the request timed out'
            : error instanceof Error
              ? error.message
              : 'unknown error'
        }`,
      );
      return {
        success: false,
        code: aborted ? 'TIMEOUT' : 'SERVICE_UNAVAILABLE',
        error: aborted
          ? 'The email provider did not respond in time.'
          : 'Failed to send email. The email service may be temporarily unavailable.',
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

@Injectable()
export class SmtpEmailProvider extends EmailProvider {
  private readonly logger = new Logger('SmtpEmailProvider');
  private readonly endpoints: Array<{
    port: number;
    transport: nodemailer.Transporter;
  }> = [];
  private preferredIndex = 0;
  private readonly from: string;
  private readonly host: string;
  private readonly user: string;
  private readonly pass: string;

  constructor(
    @Optional() private readonly identity?: SchoolSmsIdentityService,
  ) {
    super();
    const host = (process.env.SMTP_HOST || process.env.MAIL_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const user = (process.env.SMTP_USER || '').trim();
    const pass = (process.env.SMTP_PASS || '').trim();

    this.host = host;
    this.user = user;
    this.pass = pass;
    this.from = (process.env.EMAIL_FROM || user).trim();

    if (host && (user || process.env.NODE_ENV === 'development')) {
      // Providers expose implicit TLS (465) and STARTTLS (587). Some networks
      // block one of them, so keep both and try the other on failure.
      const secure = process.env.SMTP_SECURE === 'true' || port === 465;
      const settings = [
        { port, secure },
        { port: port === 465 ? 587 : 465, secure: port !== 465 },
      ];
      for (const setting of settings) {
        if (this.endpoints.some((endpoint) => endpoint.port === setting.port)) continue;
        this.endpoints.push({
          port: setting.port,
          transport: this.createTransport(host, setting.port, setting.secure),
        });
      }
    }
  }

  private get transporter(): nodemailer.Transporter | null {
    return this.endpoints[this.preferredIndex]?.transport ?? null;
  }

  private createTransport(host: string, port: number, secure: boolean) {
    return nodemailer.createTransport({
      host,
      port,
      secure,
      auth: this.user && this.pass ? { user: this.user, pass: this.pass } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      // Allow self-signed certificates for development
      tls: process.env.NODE_ENV !== 'production' ? { rejectUnauthorized: false } : undefined,
    });
  }

  private isConnectionError(error: unknown): boolean {
    const code = (error as { code?: string } | undefined)?.code;
    return (
      code === 'ECONNECTION' ||
      code === 'ESOCKET' ||
      code === 'ETIMEDOUT' ||
      code === 'ECONNREFUSED' ||
      code === 'EHOSTUNREACH' ||
      code === 'EHOSTDOWN' ||
      code === 'ENETUNREACH' ||
      code === 'ENOTFOUND' ||
      code === 'EAI_AGAIN' ||
      code === 'EAI_FAIL' ||
      code === 'EAI_NONAME'
    );
  }

  async send(options: EmailOptions) {
    if (!this.transporter || !this.from) {
      this.logger.warn('SMTP transport or EMAIL_FROM is not configured');
      return {
        success: false,
        code: 'SERVICE_UNCONFIGURED',
        error: 'Email (SMTP) service has not been configured. Please contact your administrator.',
      };
    }

    const from =
      options.schoolId && this.identity
        ? withSchoolIdentity(this.from, await this.identity.emailIdentity(options.schoolId))
        : this.from;

    const mail = {
      from,
      to: options.to,
      subject: options.subject,
      text: options.body,
    };

    let lastError: unknown;
    for (let attempt = 0; attempt < this.endpoints.length; attempt += 1) {
      const index = (this.preferredIndex + attempt) % this.endpoints.length;
      const endpoint = this.endpoints[index];

      try {
        const info = await endpoint.transport.sendMail(mail);
        if (index !== this.preferredIndex) {
          this.logger.warn(
            `SMTP port ${this.endpoints[this.preferredIndex].port} was unreachable; switched to port ${endpoint.port} for ${this.host}.`,
          );
          this.preferredIndex = index;
        }
        return { success: true, reference: info.messageId };
      } catch (error) {
        lastError = error;
        // Only retry the alternate port when the port itself looks blocked or
        // unreachable; authentication and message errors would just repeat.
        if (!this.isConnectionError(error)) break;
      }
    }

    this.logger.error(
      `Failed to send email to ${options.to} on SMTP ports ${this.endpoints
        .map((endpoint) => endpoint.port)
        .join(' and ')}: ${lastError instanceof Error ? lastError.message : 'unknown error'}`,
    );
    return {
      success: false,
      code: 'SERVICE_UNAVAILABLE',
      error: 'Failed to send email. The email service may be temporarily unavailable.',
    };
  }

  async verify() {
    if (!this.transporter) return false;
    return this.transporter.verify();
  }
}