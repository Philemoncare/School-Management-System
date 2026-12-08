import { BadRequestException } from '@nestjs/common';
import { AuthService } from '../src/auth/auth.service';
import { EmailOtpService, OTP_CODE_LENGTH } from '../src/auth/email-otp.service';

/**
 * A school password reset must never put a clickable link in an inbox and must
 * never let the request form reveal which addresses are registered. These tests
 * pin both properties, plus the fact that the password only changes after the
 * code has been checked.
 */
function buildAuthService() {
  const prisma = {
    user: { findUnique: jest.fn(), update: jest.fn() },
  };
  const jwt = { sign: jest.fn(() => 'signed-reset-token'), verify: jest.fn() };
  const securityEvents = { logEvent: jest.fn() };
  const emailOtp = {
    issueChallenge: jest.fn(),
    sendPasswordResetCode: jest.fn(),
    verifyCode: jest.fn(),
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

  return { service, prisma, jwt, emailOtp, securityEvents };
}

describe('AuthService.forgotPassword (email code, no link)', () => {
  it('emails a single-use code to an existing account and returns a reset token', async () => {
    const { service, prisma, jwt, emailOtp, securityEvents } = buildAuthService();
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'admin@greenwood.edu.gh',
      firstName: 'Ama',
    });
    emailOtp.issueChallenge.mockResolvedValue({
      code: '12345',
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 300000),
    });
    emailOtp.sendPasswordResetCode.mockResolvedValue({
      emailSent: true,
      emailDelivery: 'sent',
    });

    const result = await service.forgotPassword('Admin@Greenwood.edu.gh ');

    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { email: 'admin@greenwood.edu.gh' },
    });
    expect(emailOtp.issueChallenge).toHaveBeenCalledWith('user-1', 'PASSWORD_RESET');
    expect(emailOtp.sendPasswordResetCode).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-1' }),
      '12345',
    );
    expect(jwt.sign).toHaveBeenCalledWith(
      { sub: 'user-1', purpose: 'PASSWORD_RESET_OTP' },
      { expiresIn: '10m' },
    );
    expect(result).toMatchObject({
      otp_token: 'signed-reset-token',
      channel: 'email',
      codeLength: OTP_CODE_LENGTH,
      emailDelivery: 'sent',
      maskedEmail: 'ad•••@greenwood.edu.gh',
    });
    expect(securityEvents.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1' }),
    );
  });

  it('answers unknown addresses in the same shape without sending anything', async () => {
    const { service, prisma, jwt, emailOtp } = buildAuthService();
    prisma.user.findUnique.mockResolvedValue(null);

    const result: any = await service.forgotPassword('nobody@example.com');

    expect(emailOtp.issueChallenge).not.toHaveBeenCalled();
    expect(emailOtp.sendPasswordResetCode).not.toHaveBeenCalled();
    // A token is still returned so the two branches cannot be told apart.
    expect(result.otp_token).toBe('signed-reset-token');
    expect(result).toMatchObject({ emailSent: false, emailDelivery: 'skipped' });
  });

  it('rejects a blank address instead of starting a reset', async () => {
    const { service, prisma, emailOtp } = buildAuthService();

    await expect(service.forgotPassword('   ')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(emailOtp.sendPasswordResetCode).not.toHaveBeenCalled();
  });
});

describe('AuthService.resetPasswordOtp', () => {
  it('changes the password only after the code verifies', async () => {
    const { service, prisma, jwt, emailOtp } = buildAuthService();
    jwt.verify.mockReturnValue({ sub: 'user-1', purpose: 'PASSWORD_RESET_OTP' });
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'admin@greenwood.edu.gh',
    });
    emailOtp.verifyCode.mockResolvedValue({ valid: true });
    prisma.user.update.mockResolvedValue({});

    const result = await service.resetPasswordOtp(
      'signed-reset-token',
      '12345',
      'Str0ng!Passphrase',
      { ip: '127.0.0.1' },
    );

    expect(emailOtp.verifyCode).toHaveBeenCalledWith('user-1', 'PASSWORD_RESET', '12345', {
      ip: '127.0.0.1',
    });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { passwordHash: expect.any(String) },
    });
    expect(result.success).toBe(true);
  });

  it('leaves the password untouched when the code is wrong', async () => {
    const { service, prisma, jwt, emailOtp } = buildAuthService();
    jwt.verify.mockReturnValue({ sub: 'user-1', purpose: 'PASSWORD_RESET_OTP' });
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });
    emailOtp.verifyCode.mockResolvedValue({ valid: false });

    await expect(
      service.resetPasswordOtp('signed-reset-token', '00000', 'Str0ng!Passphrase'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('hides account existence when the token points at no user', async () => {
    const { service, prisma, jwt } = buildAuthService();
    jwt.verify.mockReturnValue({ sub: 'unknown:abc', purpose: 'PASSWORD_RESET_OTP' });
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(
      service.resetPasswordOtp('signed-reset-token', '00000', 'Str0ng!Passphrase'),
    ).rejects.toThrow('The verification code is incorrect.');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe('EmailOtpService.sendPasswordResetCode', () => {
  it('emails the code and never a clickable link', async () => {
    const send = jest.fn().mockResolvedValue({ success: true, reference: 'msg-1' });
    const service = new EmailOtpService(
      {} as any,
      { send } as any,
      {} as any,
      {} as any,
      { logEvent: jest.fn() } as any,
    );

    const result = await service.sendPasswordResetCode(
      { id: 'user-1', email: 'admin@greenwood.edu.gh', firstName: 'Ama' },
      '12345',
    );

    expect(result).toEqual({ emailSent: true, emailDelivery: 'sent' });
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('admin@greenwood.edu.gh');
    expect(message.body).toContain('12345');
    expect(message.body).not.toMatch(/https?:\/\//i);
    expect(message.body).not.toMatch(/click/i);
    expect(message.body.toLowerCase()).toContain('5 minutes');
  });
});
