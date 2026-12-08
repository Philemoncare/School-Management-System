import * as fs from 'fs';
import { AccountState } from '@prisma/client';
import { AuthService } from '../src/auth/auth.service';
import { EmailOtpService } from '../src/auth/email-otp.service';
import { SchoolRegistrationService } from '../src/auth/school-registration.service';
import {
  ConsoleEmailProvider,
  ResendEmailProvider,
  resolveEmailProviderKind,
} from '../src/communication/providers/email.provider';

/**
 * Email OTP delivery for password reset and sign-up.
 *
 * These tests fake the transport, so no message is ever sent and no provider
 * credential is needed. The point is the contract the reset and registration
 * screens rely on: the code reaches the configured provider, and a delivery is
 * only reported as `sent` when the provider actually accepted it.
 */
const EMAIL_ENV_KEYS = [
  'NODE_ENV',
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'EMAIL_PROVIDER',
  'SMTP_HOST',
  'MAIL_HOST',
  'SMTP_USER',
  'SMTP_PASS',
  'SKIP_EMAIL_VERIFICATION',
];

function withCleanEnv(overrides: Record<string, string> = {}) {
  const saved: Record<string, string | undefined> = {};
  for (const key of EMAIL_ENV_KEYS) saved[key] = process.env[key];
  for (const key of EMAIL_ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
  return saved;
}

function restoreEnv(saved: Record<string, string | undefined>) {
  for (const key of EMAIL_ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
}

const USER = {
  id: 'user-1',
  email: 'admin@greenwood.edu.gh',
  firstName: 'Ama',
  phone: null,
};

describe('resolveEmailProviderKind', () => {
  it('prefers Resend when an API key is present', () => {
    expect(
      resolveEmailProviderKind({
        RESEND_API_KEY: 're_test',
        EMAIL_FROM: 'SchooMA <noreply@schoo.ma>',
        SMTP_HOST: 'smtp.example.com',
        SMTP_USER: 'user',
        SMTP_PASS: 'pass',
      } as NodeJS.ProcessEnv),
    ).toBe('resend');
  });

  it('uses SMTP only when host, user and password are all set', () => {
    expect(
      resolveEmailProviderKind({
        SMTP_HOST: 'smtp.example.com',
        SMTP_USER: 'user',
        SMTP_PASS: 'pass',
      } as NodeJS.ProcessEnv),
    ).toBe('smtp');

    expect(
      resolveEmailProviderKind({
        SMTP_HOST: 'smtp.example.com',
        SMTP_USER: 'user',
      } as NodeJS.ProcessEnv),
    ).toBe('console');
  });

  it('honours an explicit provider choice', () => {
    expect(
      resolveEmailProviderKind({
        EMAIL_PROVIDER: 'smtp',
        RESEND_API_KEY: 're_test',
        EMAIL_FROM: 'SchooMA <noreply@schoo.ma>',
        SMTP_HOST: 'smtp.example.com',
        SMTP_USER: 'user',
        SMTP_PASS: 'pass',
      } as NodeJS.ProcessEnv),
    ).toBe('smtp');

    expect(
      resolveEmailProviderKind({
        EMAIL_PROVIDER: 'resend',
      } as NodeJS.ProcessEnv),
    ).toBe('console');
  });

  it('does not select Resend without a sender address', () => {
    expect(
      resolveEmailProviderKind({
        RESEND_API_KEY: 're_test',
      } as NodeJS.ProcessEnv),
    ).toBe('console');
  });

  it('selects the console preview when nothing is configured', () => {
    expect(resolveEmailProviderKind({} as NodeJS.ProcessEnv)).toBe('console');
  });
});

describe('ResendEmailProvider', () => {
  let saved: Record<string, string | undefined>;
  let originalFetch: typeof fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    saved = withCleanEnv({
      NODE_ENV: 'production',
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'SchooMA <noreply@schoo.ma>',
    });
    originalFetch = global.fetch;
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    restoreEnv(saved);
    jest.restoreAllMocks();
  });

  it('POSTs the OTP to the Resend API and returns its message id', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: 're_message_123' }),
    });

    const provider = new ResendEmailProvider();
    const result = await provider.send({
      to: USER.email,
      subject: 'Your SchooMA password reset code',
      body: 'Your code is 12345',
    });

    expect(result).toEqual({ success: true, reference: 're_message_123' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer re_test_key');
    expect(JSON.parse(init.body)).toEqual({
      from: 'SchooMA <noreply@schoo.ma>',
      to: [USER.email],
      subject: 'Your SchooMA password reset code',
      text: 'Your code is 12345',
    });
  });

  it('reports a provider rejection instead of claiming success', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 422,
      text: async () =>
        JSON.stringify({ message: 'The from address is not verified.' }),
    });

    const provider = new ResendEmailProvider();
    const result = await provider.send({
      to: USER.email,
      subject: 'Verify your SchooMA account',
      body: 'Your code is 12345',
    });

    expect(result.success).toBe(false);
    expect(result.code).toBe('HTTP_422');
    expect(result.error).toMatch(/not verified/i);
  });

  it('reports a network failure instead of throwing', async () => {
    fetchMock.mockRejectedValue(new Error('socket hang up'));

    const provider = new ResendEmailProvider();
    const result = await provider.send({
      to: USER.email,
      subject: 'Verify your SchooMA account',
      body: 'Your code is 12345',
    });

    expect(result.success).toBe(false);
    expect(result.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('never calls Resend without an API key', async () => {
    restoreEnv(saved);
    saved = withCleanEnv({
      NODE_ENV: 'production',
      EMAIL_FROM: 'SchooMA <noreply@schoo.ma>',
    });

    const provider = new ResendEmailProvider();
    const result = await provider.send({
      to: USER.email,
      subject: 'Verify your SchooMA account',
      body: 'Your code is 12345',
    });

    expect(result.success).toBe(false);
    expect(result.code).toBe('SERVICE_UNCONFIGURED');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('ConsoleEmailProvider', () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = withCleanEnv({ NODE_ENV: 'production' });
  });

  afterEach(() => {
    restoreEnv(saved);
    jest.restoreAllMocks();
  });

  it('records a preview but never reports the message as delivered', async () => {
    jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined as any);
    jest.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);

    const provider = new ConsoleEmailProvider();
    const result = await provider.send({
      to: USER.email,
      subject: 'Verify your SchooMA account',
      body: 'Your code is 12345',
    });

    expect(result.success).toBe(false);
    expect(result.code).toBe('SERVICE_UNCONFIGURED');
  });
});

describe('EmailOtpService email templates', () => {
  let saved: Record<string, string | undefined>;
  let emailProvider: { send: jest.Mock };
  let service: EmailOtpService;

  beforeEach(() => {
    saved = withCleanEnv({ NODE_ENV: 'production' });
    emailProvider = {
      send: jest.fn().mockResolvedValue({ success: true, reference: 'email-1' }),
    };
    service = new EmailOtpService(
      {} as any,
      emailProvider as any,
      {} as any,
      {} as any,
      {} as any,
    );
  });

  afterEach(() => {
    restoreEnv(saved);
    jest.restoreAllMocks();
  });

  it('sends the sign-up verification code with the school name', async () => {
    const result = await service.sendVerificationCode(
      USER,
      'Greenwood High',
      '42424',
    );

    expect(result).toEqual({ emailSent: true, emailDelivery: 'sent' });
    const sent = emailProvider.send.mock.calls[0][0];
    expect(sent.to).toBe(USER.email);
    expect(sent.subject).toBe('Verify your SchooMA account');
    expect(sent.body).toContain('42424');
    expect(sent.body).toContain('Greenwood High');
  });

  it('sends the password reset code without a clickable link', async () => {
    const result = await service.sendPasswordResetCode(USER, '98765');

    expect(result).toEqual({ emailSent: true, emailDelivery: 'sent' });
    const sent = emailProvider.send.mock.calls[0][0];
    expect(sent.subject).toBe('Your SchooMA password reset code');
    expect(sent.body).toContain('98765');
    // A link in an archived or forwarded message would be replayable.
    expect(sent.body).not.toMatch(/https?:\/\//i);
  });

  it('reports failed when the provider rejects the message', async () => {
    emailProvider.send.mockResolvedValue({
      success: false,
      code: 'HTTP_422',
    });

    const result = await service.sendPasswordResetCode(USER, '98765');

    expect(result).toEqual({ emailSent: false, emailDelivery: 'failed' });
  });

  it('reports failed when the provider throws', async () => {
    emailProvider.send.mockRejectedValue(new Error('boom'));

    const result = await service.sendVerificationCode(USER, 'Greenwood', '42424');

    expect(result).toEqual({ emailSent: false, emailDelivery: 'failed' });
  });
});

describe('AuthService password reset email', () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = withCleanEnv({ NODE_ENV: 'production' });
  });

  afterEach(() => {
    restoreEnv(saved);
    jest.restoreAllMocks();
  });

  function build(user: any) {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(user) },
    };
    const jwt = { sign: jest.fn(() => 'reset-otp-token') };
    const securityEvents = { logEvent: jest.fn() };
    const emailOtp = {
      issueChallenge: jest.fn().mockResolvedValue({
        code: '13579',
        tokenHash: 'hash',
        expiresAt: new Date(Date.now() + 60_000),
      }),
      sendPasswordResetCode: jest
        .fn()
        .mockResolvedValue({ emailSent: true, emailDelivery: 'sent' }),
      sendVerificationCode: jest
        .fn()
        .mockResolvedValue({ emailSent: true, emailDelivery: 'sent' }),
    };

    const service = new AuthService(
      prisma as any,
      jwt as any,
      {} as any,
      {} as any,
      {} as any,
      securityEvents as any,
      {} as any,
      emailOtp as any,
      {} as any,
    );

    return { service, prisma, jwt, securityEvents, emailOtp };
  }

  it('issues and emails a reset code for a known account', async () => {
    const { service, emailOtp, jwt, securityEvents } = build(USER);

    const result: any = await service.forgotPassword('Admin@Greenwood.edu.gh', {
      ip: '203.0.113.8',
    });

    expect(emailOtp.issueChallenge).toHaveBeenCalledWith(
      USER.id,
      'PASSWORD_RESET',
    );
    expect(emailOtp.sendPasswordResetCode).toHaveBeenCalledWith(USER, '13579');
    expect(result.accountFound).toBe(true);
    expect(result.otp_token).toBe('reset-otp-token');
    expect(result.emailSent).toBe(true);
    expect(result.emailDelivery).toBe('sent');
    expect(jwt.sign).toHaveBeenCalled();
    expect(securityEvents.logEvent).toHaveBeenCalled();

    // The code is submitted separately; the response only carries a token.
    expect(JSON.stringify(result)).not.toContain('13579');
  });

  it('does not send anything for an unknown address', async () => {
    const { service, emailOtp } = build(null);

    const result: any = await service.forgotPassword('nobody@example.com');

    expect(result.accountFound).toBe(false);
    expect(emailOtp.issueChallenge).not.toHaveBeenCalled();
    expect(emailOtp.sendPasswordResetCode).not.toHaveBeenCalled();
  });

  it('re-sends the sign-up verification code for a pending account', async () => {
    const pending = {
      ...USER,
      accountState: AccountState.PENDING_VERIFICATION,
      memberships: [{ school: { name: 'Greenwood High' } }],
    };
    const { service, emailOtp } = build(pending);

    const result: any = await service.resendVerificationEmail(
      'admin@greenwood.edu.gh',
    );

    expect(emailOtp.issueChallenge).toHaveBeenCalledWith(
      USER.id,
      'EMAIL_VERIFICATION',
    );
    expect(emailOtp.sendVerificationCode).toHaveBeenCalledWith(
      pending,
      'Greenwood High',
      '13579',
    );
    expect(result.codeLength).toBe(5);
  });

  it('stays generic and silent for an already active account', async () => {
    const active = {
      ...USER,
      accountState: AccountState.ACTIVE,
      memberships: [{ school: { name: 'Greenwood High' } }],
    };
    const { service, emailOtp } = build(active);

    const result: any = await service.resendVerificationEmail(
      'admin@greenwood.edu.gh',
    );

    expect(result.message).toMatch(/if an unverified account exists/i);
    expect(emailOtp.sendVerificationCode).not.toHaveBeenCalled();
  });
});

describe('SchoolRegistrationService sign-up email', () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = withCleanEnv({
      NODE_ENV: 'production',
      SKIP_EMAIL_VERIFICATION: 'false',
    });
  });

  afterEach(() => {
    restoreEnv(saved);
    jest.restoreAllMocks();
  });

  it('emails the verification code after the workspace is committed', async () => {
    const tx = {
      school: {
        create: jest.fn(async ({ data }: any) => ({ id: 'school-1', ...data })),
      },
      schoolSetting: { createMany: jest.fn() },
      user: {
        create: jest.fn(async ({ data }: any) => ({ id: 'user-1', ...data })),
      },
      role: {
        create: jest.fn(async ({ data }: any) => ({ id: 'role-1', ...data })),
        createMany: jest.fn(),
      },
      schoolMembership: { create: jest.fn() },
      userRole: { create: jest.fn() },
      academicYear: { create: jest.fn(async () => ({ id: 'ay-1' })) },
      term: { create: jest.fn() },
      class: {
        create: jest.fn(async ({ data }: any) => ({ id: 'class-1', ...data })),
      },
      section: { create: jest.fn() },
      emailVerificationToken: {
        deleteMany: jest.fn(),
        create: jest.fn(),
      },
    };

    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      school: { findUnique: jest.fn().mockResolvedValue(null) },
      userRole: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };

    const emailOtp = {
      createChallenge: jest.fn(() => ({
        code: '42424',
        tokenHash: 'hash',
        expiresAt: new Date(Date.now() + 60_000),
      })),
      sendVerificationCode: jest
        .fn()
        .mockResolvedValue({ emailSent: true, emailDelivery: 'sent' }),
      sendPhoneVerificationCodeViaSms: jest.fn(),
    };

    const service = new SchoolRegistrationService(
      prisma as any,
      { log: jest.fn() } as any,
      emailOtp as any,
      { send: jest.fn() } as any,
    );

    const result = await service.register({
      school: {
        name: 'Greenwood High',
        type: 'Senior High School (SHS)',
        country: 'Ghana',
        region: 'Greater Accra',
        city: 'Accra',
      },
      admin: {
        fullName: 'Ama Mensah',
        email: 'ama@greenwood.edu.gh',
        password: 'StrongPass1!x',
      },
      consentToTerms: true,
    });

    expect(result.requiresVerification).toBe(true);
    expect(result.emailSent).toBe(true);
    expect(result.emailDelivery).toBe('sent');
    expect(emailOtp.sendVerificationCode).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'user-1',
        email: 'ama@greenwood.edu.gh',
        firstName: 'Ama',
      }),
      'Greenwood High',
      '42424',
    );
    // Email is sent after commit, so a delivery failure never rolls back the
    // school or the administrator account.
    const transactionOrder =
      prisma.$transaction.mock.invocationCallOrder[0];
    const sendOrder =
      emailOtp.sendVerificationCode.mock.invocationCallOrder[0];
    expect(sendOrder).toBeGreaterThan(transactionOrder);
  });
});
