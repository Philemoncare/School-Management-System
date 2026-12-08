import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  NotFoundException,
  Logger,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { SessionService } from "../security/services/session.service";
import { SecurityRiskService } from "../security/services/security-risk.service";
import { SecurityEventService } from "../security/services/security-event.service";
import * as argon2 from "argon2";
import { createHash } from "node:crypto";
import { EmailProvider } from "../communication/providers/email.provider";
import {
  EmailOtpService,
  LOGIN_OTP_TOKEN_TTL,
  OTP_CODE_LENGTH,
  OTP_TTL_MS,
  OtpChannel,
  OtpDelivery,
} from "./email-otp.service";
import {
  Prisma,
  SecurityEventType,
  SecuritySeverity,
  AccountState,
  InvitationStatus,
  NotificationPriority,
} from "@prisma/client";
import {
  expandRoleAliases,
  platformPermissionsFor,
  schoolPermissionsFor,
} from "./platform-roles";
import { provisionPlatformSuperAdmin } from "./platform-role-provisioning";
import { CommunicationService } from "../communication/communication.service";
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly audit: AuditService,
    private readonly sessionService: SessionService,
    private readonly riskService: SecurityRiskService,
    private readonly securityEventService: SecurityEventService,
    private readonly emailProvider: EmailProvider,
    private readonly emailOtp: EmailOtpService,
    private readonly communicationService: CommunicationService,
  ) {}

  async validateUser(email: string, pass: string, context?: any): Promise<any> {
    const normalizedEmail = email?.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
      },
    });

    // To prevent timing attacks/enumeration, we always perform the hash verification.
    // If user is not found, we verify against a dummy hash.
    const DUMMY_HASH = "$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ$Rdesc8r6hJ5dRQo6S9y/G7a5t41P9Xm+kX5Z+z4I6X4";

    const targetHash = user ? user.passwordHash : DUMMY_HASH;
    const passwordMatches = await argon2.verify(targetHash, pass).catch(() => false);

    if (!user || !passwordMatches) {
      // Local diagnostics: the most common cause of "login keeps failing" is a
      // typo in the email address, which produces no security event at all.
      // Never log credentials or email addresses in production.
      if (process.env.NODE_ENV !== "production") {
        this.logger.warn(
          `Login rejected for "${normalizedEmail || "(empty email)"}": ${
            user ? "wrong password" : "no account with this email"
          }`,
        );
      }

      if (user) {
        await this.securityEventService.logEvent({
          userId: user.id,
          eventType: "LOGIN_FAILURE" as any,
          severity: SecuritySeverity.LOW,
          metadata: { reason: "Invalid credentials" },
          ipAddress: context?.ip,
          userAgent: context?.userAgent,
        });

        // Check for brute force and lock account if necessary
        await this.checkAndLockAccount(user.id, context);
      }
      return null;
    }

    const blockedStates: AccountState[] = [
      AccountState.DISABLED,
      AccountState.SUSPENDED,
      AccountState.LOCKED,
      AccountState.COMPROMISED,
    ];

    const isVerificationRequired = process.env.SKIP_EMAIL_VERIFICATION !== 'true';
    if (isVerificationRequired && user.accountState === AccountState.PENDING_VERIFICATION) {
      blockedStates.push(AccountState.PENDING_VERIFICATION);
    }

    if (!user.isActive) {
      throw new ForbiddenException(
        "Your account is unavailable. Please contact your administrator.",
      );
    }

    if (blockedStates.includes(user.accountState)) {
      await this.securityEventService.logEvent({
        userId: user.id,
        eventType: "LOGIN_FAILURE" as any,
        severity: SecuritySeverity.MEDIUM,
        metadata: { reason: `Account state: ${user.accountState}` },
        ipAddress: context?.ip,
        userAgent: context?.userAgent,
      });
      throw new ForbiddenException({
        message:
          user.accountState === AccountState.PENDING_VERIFICATION
            ? "Verify your email with the 5-digit code before signing in."
            : "Your account is unavailable. Please contact your administrator.",
        code:
          user.accountState === AccountState.PENDING_VERIFICATION
            ? "EMAIL_VERIFICATION_REQUIRED"
            : "ACCOUNT_UNAVAILABLE",
      });
    }

    const { passwordHash, ...result } = user;
    return result;
  }

  private async checkAndLockAccount(userId: string, context?: any) {
    const lockoutThreshold = 5; // Should ideally come from SecurityPolicy
    const recentFailures = await this.prisma.securityEvent.count({
      where: {
        userId,
        eventType: 'LOGIN_FAILURE' as any,
        createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) } // Last 15 mins
      }
    });

    if (recentFailures >= lockoutThreshold) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { accountState: AccountState.LOCKED }
      });

      await this.securityEventService.logEvent({
        userId,
        eventType: SecurityEventType.ACCOUNT_LOCKED as any,
        severity: SecuritySeverity.HIGH,
        metadata: { reason: "Maximum login attempts exceeded" },
        ipAddress: context?.ip,
        userAgent: context?.userAgent,
      });

      // Send security alert email & SMS
      const user = await this.prisma.user.findUnique({ where: { id: userId } });
      if (user) {
          await this.emailProvider.send({
              to: user.email,
              subject: "SchooMA Security Alert: Account Locked",
              body: "Your account has been locked due to multiple failed login attempts. Please reset your password or contact support to regain access."
          });
          if (user.phone) {
            await this.sendSecurityAlertSms(user.id, "Your account has been locked due to repeated failed login attempts.", context?.ip);
          }
      }
    }
  }

  async login(user: any, context?: any) {
    return this.issueLoginOtp(user, context);
  }

  async resendLoginOtp(otpToken: string, context?: any, channel?: OtpChannel) {
    const user = await this.resolveLoginOtpToken(otpToken);
    return this.issueLoginOtp(user, context, channel);
  }

  async verifyLoginOtp(otpToken: string, code: string, context?: any) {
    const user = await this.resolveLoginOtpToken(otpToken);
    const verification = await this.emailOtp.verifyCode(
      user.id,
      'LOGIN',
      code,
      context,
    );

    if (!verification.valid) {
      if (verification.locked) {
        throw new UnauthorizedException(
          "Too many incorrect codes. Request a new sign-in code.",
        );
      }
      if (verification.expired) {
        throw new UnauthorizedException(
          "That code has expired. Request a new sign-in code.",
        );
      }
      throw new UnauthorizedException(
        "That code is incorrect. Check the code we sent you and try again.",
      );
    }

    // Log successful OTP verification (regardless of channel). The enum has no
    // dedicated MFA-success value; a verified second factor completes the login.
    await this.securityEventService.logEvent({
      userId: user.id,
      eventType: SecurityEventType.LOGIN_SUCCESS,
      severity: SecuritySeverity.LOW,
      metadata: { purpose: "LOGIN_OTP", channel: "sms", mfa: true },
      ipAddress: context?.ip,
      userAgent: context?.userAgent,
    });

    return this.createAuthenticatedSession(user, context);
  }

  /**
   * Starts a sign-in challenge.
   *
   * `channel` selects the transport only - the code itself, its hashed storage,
   * its expiry and its attempt lockout are identical either way, so a user who
   * asks for a text message cannot bypass the email-side protections.
   */
  private async issueLoginOtp(
    user: any,
    context?: any,
    channel: OtpChannel = "email",
  ) {
    if (channel === "sms" && !this.emailOtp.canDeliverViaSms(user)) {
      throw new BadRequestException(
        "This account has no phone number on file, so the sign-in code can only be sent by email.",
      );
    }

    const challenge = await this.emailOtp.issueChallenge(user.id, "LOGIN");

    // Only one transport is used per challenge. The other is reported as
    // 'skipped', not 'failed': no email was ever attempted when the code went by
    // text, and recording a failure would invent one that never happened.
    let emailDelivery: OtpDelivery | "skipped" = "skipped";
    let smsDelivery: OtpDelivery | "skipped" = "skipped";
    let maskedTarget = "";

    if (channel === "sms") {
      // The OTP SMS path lives in EmailOtpService so the per-number, per-IP and
      // hourly ceilings are reserved before the gateway is called. Sending
      // through CommunicationService here would bypass that throttle entirely.
      const sent = await this.emailOtp.sendLoginCodeViaSms(user, challenge.code, {
        ip: context?.ip,
      });
      smsDelivery = sent.smsDelivery;
      maskedTarget = sent.maskedTarget;
    } else {
      const sent = await this.emailOtp.sendLoginCode(user, challenge.code);
      emailDelivery = sent.emailDelivery;
    }

    return {
      otpRequired: true,
      otp_token: this.jwtService.sign(
        { sub: user.id, otp: true, purpose: "LOGIN_OTP" },
        { expiresIn: LOGIN_OTP_TOKEN_TTL },
      ),
      channel,
      email: user.email,
      emailSent: emailDelivery === "sent",
      emailDelivery,
      smsSent: smsDelivery === "sent",
      smsDelivery,
      maskedTarget,
      // The other transport stays reachable: a fresh challenge deletes the
      // previous code, so switching channels never leaves two live codes.
      canSwitchChannel: this.emailOtp.canDeliverViaSms(user),
      codeLength: OTP_CODE_LENGTH,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    };
  }

  private async resolveLoginOtpToken(otpToken: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(otpToken);
    } catch {
      throw new UnauthorizedException(
        "Your sign-in session expired. Enter your password again.",
      );
    }

    if (!payload?.otp || payload.purpose !== "LOGIN_OTP" || !payload.sub) {
      throw new UnauthorizedException("Invalid sign-in challenge.");
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user) {
      throw new UnauthorizedException("Invalid sign-in challenge.");
    }

    const blockedStates: AccountState[] = [
      AccountState.DISABLED,
      AccountState.SUSPENDED,
      AccountState.LOCKED,
      AccountState.COMPROMISED,
      AccountState.PENDING_VERIFICATION,
    ];
    if (!user.isActive || blockedStates.includes(user.accountState)) {
      throw new ForbiddenException(
        "Your account is unavailable. Please contact your administrator.",
      );
    }

    return user;
  }

  async createAuthenticatedSession(user: any, context?: any) {
    const { score, severity } = await this.riskService.evaluateLoginRisk(
      user.id,
      context,
    );

    const { token, session } = await this.sessionService.createSession({
      userId: user.id,
      ipAddress: context?.ip,
      userAgent: context?.userAgent,
      deviceId: context?.deviceId,
    });

    const userWithDetails = await this.prisma.user.findUnique({
      where: { id: user.id },
      include: {
        memberships: { include: { school: true } },
        userRoles: { include: { role: true } },
      },
    });

    const persistedRoles =
      userWithDetails?.userRoles.map((ur: any) => ur.role.name) || [];
    const resolvedRoles = expandRoleAliases(persistedRoles);

    const payload = {
      email: user.email,
      sub: user.id,
      sid: session.id,
      roles: resolvedRoles,
    };

    // Send SMS alert for new login (security alert)
    if (user.phone) {
      try {
        const schoolId = user.memberships?.[0]?.school?.id || '';
        await this.communicationService.sendSystemNotification({
          schoolId,
          userId: user.id,
          type: 'ACCOUNT_ALERT',
          data: {
            messageType: 'New Login',
            detail: `User signed in from ${context?.ip || 'unknown IP'}`,
            status: 'ACTIVE',
          },
          priority: NotificationPriority.HIGH,
        });
      } catch (error) {
        this.logger.warn(
          `Failed to send Arkesel SMS new login alert for user ${user.id}: ${(error as Error).message}`,
        );
      }
    }

    await this.securityEventService.logEvent({
      userId: user.id,
      sessionId: session.id,
      eventType: "LOGIN_SUCCESS",
      riskScore: score,
      severity,
      ipAddress: context?.ip,
      userAgent: context?.userAgent,
    });

    return {
      access_token: this.jwtService.sign(payload),
      session_token: token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        memberships: userWithDetails?.memberships || [],
        userRoles: userWithDetails?.userRoles || [],
        roles: resolvedRoles,
        platformPermissions: platformPermissionsFor(resolvedRoles),
        schoolPermissions: schoolPermissionsFor(persistedRoles),
      },
    };
  }

  async verifyEmail(
    email: string,
    code: string,
    context?: { ip?: string; userAgent?: string },
  ) {
    const normalizedEmail = email?.trim().toLowerCase();
    if (!normalizedEmail || !code) {
      throw new BadRequestException(
        "Enter the email address and 5-digit code we sent you.",
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { memberships: { include: { school: true }, take: 1 } },
    });

    if (!user || user.accountState !== AccountState.PENDING_VERIFICATION) {
      throw new BadRequestException("That code is invalid or has expired.");
    }

    const verification = await this.emailOtp.verifyCode(
      user.id,
      "EMAIL_VERIFICATION",
      code,
      context,
    );

    if (!verification.valid) {
      if (verification.locked) {
        throw new BadRequestException(
          "Too many incorrect codes. Request a new verification code.",
        );
      }
      if (verification.expired) {
        throw new BadRequestException(
          "That code has expired. Request a new verification code.",
        );
      }
      throw new BadRequestException(
        "That code is incorrect. Check your email and try again.",
      );
    }

    // Update account state to ACTIVE
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: new Date(),
        accountState: AccountState.ACTIVE,
      },
    });

    // Send SMS alert for account activation
    if (user.phone) {
      try {
        const schoolId = user.memberships?.[0]?.school?.id || '';
        await this.communicationService.sendSystemNotification({
          schoolId,
          userId: user.id,
          type: 'ACCOUNT_ALERT',
          data: {
            messageType: 'Account Activated',
            detail: 'Your SchooMA account has been verified and activated.',
            status: 'ACTIVE',
          },
          priority: NotificationPriority.NORMAL,
        });
      } catch (error) {
        this.logger.warn(
          `Failed to send Arkesel SMS account activation alert for user ${user.id}: ${(error as Error).message}`,
        );
      }
    }

    await this.securityEventService.logEvent({
      userId: user.id,
      eventType: "LOGIN_SUCCESS" as any,
      severity: SecuritySeverity.LOW,
      metadata: { action: "EMAIL_VERIFIED" },
      ipAddress: context?.ip,
      userAgent: context?.userAgent,
    });

    return {
      success: true,
      message: "Email verified successfully. You can now sign in.",
    };
  }

  async resendVerificationEmail(email: string) {
    const normalizedEmail = email?.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new BadRequestException("Email address is required");
    }

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        memberships: {
          include: { school: { select: { name: true } } },
          take: 1,
        },
      },
    });

    if (user && user.accountState === AccountState.PENDING_VERIFICATION) {
      const challenge = await this.emailOtp.issueChallenge(
        user.id,
        "EMAIL_VERIFICATION",
      );
      await this.emailOtp.sendVerificationCode(
        user,
        user.memberships[0]?.school?.name || "your school",
        challenge.code,
      );
    }

    return {
      message:
        "If an unverified account exists for this email, a new 5-digit code has been sent.",
      codeLength: OTP_CODE_LENGTH,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    };
  }

  /**
   * Starts a school-account password reset.
   *
   * The account mailbox receives a 5-digit code, never a link: a link can be
   * replayed from a forwarded message or a mail archive, while a code only
   * works inside a session that is actively being completed. The password is
   * still untouched at this point - `resetPasswordOtp` only writes it after the
   * code has been verified and a new password has been supplied.
   *
   * An address that belongs to no account is reported as such so the form can
   * forward the person to registration. That trade-off is deliberate: it makes
   * account existence readable from this endpoint, which is acceptable for a
   * product that advertises open school sign-up.
   */
  async forgotPassword(
    email: string,
    context?: { ip?: string; userAgent?: string },
  ) {
    const normalizedEmail = email?.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new BadRequestException("Email address is required");
    }

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    const generic = {
      success: true,
      accountFound: true,
      message:
        "If an account exists for this email, a 5-digit password reset code is on its way.",
      channel: "email" as OtpChannel,
      codeLength: OTP_CODE_LENGTH,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      // Masked from the submitted address, not from the account row, so the
      // shape of this response is the same whether or not a user was found.
      maskedEmail: this.maskEmail(normalizedEmail),
    };

    if (!user) {
      // This product deliberately tells the caller that the address is unknown
      // and points them at registration. It costs the enumeration resistance
      // this endpoint used to have, so it must not be used for an account that
      // is meant to stay undiscoverable.
      return {
        success: false,
        accountFound: false,
        message:
          "No SchooMA account uses this email address. Create a school workspace to get started.",
        channel: "email" as OtpChannel,
      };
    }

    const challenge = await this.emailOtp.issueChallenge(
      user.id,
      "PASSWORD_RESET",
    );
    const delivery = await this.emailOtp.sendPasswordResetCode(
      user,
      challenge.code,
    );

    await this.securityEventService.logEvent({
      userId: user.id,
      eventType: SecurityEventType.PASSWORD_RESET_REQUESTED,
      severity: SecuritySeverity.LOW,
      ipAddress: context?.ip,
      userAgent: context?.userAgent,
      metadata: { action: "PASSWORD_RESET_OTP_SENT", channel: "email" },
    });

    return {
      ...generic,
      otp_token: this.jwtService.sign(
        { sub: user.id, purpose: "PASSWORD_RESET_OTP" },
        { expiresIn: "10m" },
      ),
      emailSent: delivery.emailSent,
      emailDelivery: delivery.emailDelivery,
    };
  }

  async resetPassword(token: string, newPass: string) {
    if (!token || !newPass) {
      throw new BadRequestException("Token and new password are required");
    }

    if (newPass.length < 12 || !/(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^a-zA-Z0-9])/.test(newPass)) {
      throw new BadRequestException("Password must be at least 12 characters and contain uppercase, lowercase, number, and special character.");
    }

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const resetRecord = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (!resetRecord || resetRecord.expiresAt < new Date()) {
      throw new BadRequestException("Invalid or expired reset token");
    }

    const passwordHash = await argon2.hash(newPass, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: resetRecord.userId },
        data: { passwordHash },
      });

      await tx.passwordResetToken.delete({ where: { id: resetRecord.id } });

      await this.securityEventService.logEvent({
        userId: resetRecord.userId,
        eventType: SecurityEventType.PASSWORD_CHANGED,
        severity: SecuritySeverity.MEDIUM,
        metadata: { action: "PASSWORD_RESET_COMPLETED" },
      });
    });

    return { success: true, message: "Password updated successfully." };
  }

  async getInvitationDetails(token: string) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const invite = await this.prisma.invitation.findUnique({
      where: { tokenHash },
      include: { school: true, role: true },
    });

    if (
      !invite ||
      invite.status !== InvitationStatus.PENDING ||
      invite.expiresAt < new Date()
    ) {
      throw new BadRequestException(
        "Invitation link is invalid or has expired",
      );
    }

    return invite;
  }

  async acceptInvitation(
    token: string,
    password: string,
    profile?: { firstName?: string; lastName?: string },
  ) {
    const invite = await this.getInvitationDetails(token);

    // Enforce strong password rules
    if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^a-zA-Z0-9])/.test(password) || password.length < 12) {
      throw new BadRequestException("Password must be at least 12 characters and contain uppercase, lowercase, numbers and symbols.");
    }

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    return this.prisma.$transaction(async (tx) => {
      // 1. Create or update user
      let user = await tx.user.findUnique({ where: { email: invite.email } });

      if (!user) {
        user = await tx.user.create({
          data: {
            email: invite.email,
            passwordHash,
            firstName: profile?.firstName?.trim() || invite.email.split('@')[0],
            lastName: profile?.lastName?.trim() || '',
            accountState: AccountState.ACTIVE,
            emailVerified: new Date(),
          },
        });
      } else {
        user = await tx.user.update({
          where: { id: user.id },
          data: {
            passwordHash,
            firstName: user.firstName || profile?.firstName?.trim() || undefined,
            lastName: user.lastName || profile?.lastName?.trim() || undefined,
            accountState: AccountState.ACTIVE,
            emailVerified: user.emailVerified || new Date(),
            isActive: true,
          },
        });
      }

      // 2. Link Membership
      await tx.schoolMembership.upsert({
        where: {
          schoolId_userId: { schoolId: invite.schoolId, userId: user.id },
        },
        update: { status: "ACTIVE" },
        create: {
          schoolId: invite.schoolId,
          userId: user.id,
          status: "ACTIVE",
        },
      });

      // 3. Assign Role
      await tx.userRole.upsert({
        where: {
          userId_roleId_schoolId: {
            userId: user.id,
            roleId: invite.roleId,
            schoolId: invite.schoolId,
          },
        },
        update: {},
        create: {
          userId: user.id,
          roleId: invite.roleId,
          schoolId: invite.schoolId,
        },
      });

      // 4. Mark invite accepted
      await tx.invitation.update({
        where: { id: invite.id },
        data: { status: InvitationStatus.ACCEPTED },
      });

      // 5. Link the user to a pending Teacher record if one exists for this email
      const pendingTeacher = await tx.teacher.findFirst({
        where: {
          email: invite.email,
          schoolId: invite.schoolId,
          userId: null,
        },
      });
      if (pendingTeacher) {
        await tx.teacher.update({
          where: { id: pendingTeacher.id },
          data: { userId: user.id },
        });
      }

      await this.securityEventService.logEvent(
        {
          userId: user.id,
          schoolId: invite.schoolId,
          eventType: 'LOGIN_SUCCESS',
          severity: SecuritySeverity.LOW,
          metadata: { action: 'INVITE_ACCEPTED', schoolId: invite.schoolId },
        },
        tx,
      );

      return { success: true };
    });
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          include: {
            school: true,
          },
        },
        userRoles: {
          include: {
            role: {
              include: {
                permissions: {
                  include: {
                    permission: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user) throw new UnauthorizedException();

    if (user.accountState === AccountState.DISABLED || user.accountState === AccountState.SUSPENDED) {
      throw new ForbiddenException('Account is disabled');
    }

    const { passwordHash, ...result } = user;
    const persistedRoles = result.userRoles.map((userRole: any) => userRole.role.name);
    const resolvedRoles = expandRoleAliases(persistedRoles);

    return {
      ...result,
      roles: resolvedRoles,
      platformPermissions: platformPermissionsFor(resolvedRoles),
      schoolPermissions: schoolPermissionsFor(persistedRoles),
    };
  }

  async bootstrapSuperAdmin(data: { email: string; password: string; firstName: string; lastName: string }) {
    const email = data.email?.trim().toLowerCase();
    if (!email) {
      throw new BadRequestException('Super admin email is required');
    }
    if (
      !data.password ||
      data.password.length < 12 ||
      !/(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^a-zA-Z0-9])/.test(data.password)
    ) {
      throw new BadRequestException(
        'Password must be at least 12 characters and contain uppercase, lowercase, number, and special character.',
      );
    }

    const passwordHash = await argon2.hash(data.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email } });
      const user = existing
        ? await tx.user.update({
            where: { id: existing.id },
            data: {
              passwordHash,
              firstName: data.firstName || existing.firstName,
              lastName: data.lastName || existing.lastName,
              accountState: AccountState.ACTIVE,
              emailVerified: existing.emailVerified || new Date(),
              isActive: true,
            },
          })
        : await tx.user.create({
            data: {
              email,
              passwordHash,
              firstName: data.firstName,
              lastName: data.lastName,
              accountState: AccountState.ACTIVE,
              emailVerified: new Date(),
              isActive: true,
            },
          });

      const platformRoles = await provisionPlatformSuperAdmin(tx, user.id);

      // Preserve the legacy role for existing deployments and endpoints that
      // have not yet moved to the canonical platform role.
      const legacyRole = await tx.role.findFirst({
        where: { name: 'SUPER_ADMIN', schoolId: null },
      }) || await tx.role.create({
        data: {
          name: 'SUPER_ADMIN',
          description: 'Legacy platform super administrator alias',
          isSystem: true,
          schoolId: null,
        },
      });

      const legacyAssignment = await tx.userRole.findFirst({
        where: { userId: user.id, roleId: legacyRole.id, schoolId: null },
      });

      if (!legacyAssignment) {
        await tx.userRole.create({
          data: { userId: user.id, roleId: legacyRole.id, schoolId: null },
        });
      }

      return {
        ...user,
        platformRoleId: platformRoles.PLATFORM_SUPER_ADMIN.id,
      };
    });
  }

  async sendPhoneVerificationOtp(userId: string, requestedPhone?: string, context?: any) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const phone = (requestedPhone || user.phone || '').trim();
    if (!phone) {
      throw new BadRequestException('A phone number is required to receive the verification OTP.');
    }

    const challenge = await this.emailOtp.issueChallenge(user.id, 'PHONE_VERIFICATION');
    const sent = await this.emailOtp.sendPhoneVerificationCodeViaSms(user, phone, challenge.code, {
      ip: context?.ip,
    });

    if (!sent.smsSent && sent.smsDelivery === 'failed') {
      throw new BadRequestException('Failed to send SMS verification code. Please check the phone number and try again.');
    }

    return {
      success: true,
      otpRequired: true,
      otp_token: this.jwtService.sign(
        { sub: user.id, phone, purpose: 'PHONE_VERIFICATION_OTP' },
        { expiresIn: '10m' },
      ),
      channel: 'sms',
      smsSent: sent.smsSent,
      smsDelivery: sent.smsDelivery,
      maskedTarget: sent.maskedTarget,
      codeLength: OTP_CODE_LENGTH,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    };
  }

  async verifyPhoneOtp(userId: string, requestedPhone: string | undefined, code: string, context?: any) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const verification = await this.emailOtp.verifyCode(user.id, 'PHONE_VERIFICATION', code, context);
    if (!verification.valid) {
      if (verification.locked) {
        throw new BadRequestException('Too many incorrect attempts. Request a new verification code.');
      }
      if (verification.expired) {
        throw new BadRequestException('The verification code has expired. Request a new code.');
      }
      throw new BadRequestException('The verification code is incorrect. Try again.');
    }

    const phoneToSet = (requestedPhone || user.phone || '').trim();
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        ...(phoneToSet ? { phone: phoneToSet } : {}),
        phoneVerified: new Date(),
      },
    });

    await this.securityEventService.logEvent({
      userId: user.id,
      eventType: SecurityEventType.SECURITY_POLICY_CHANGED,
      severity: SecuritySeverity.LOW,
      metadata: { action: 'PHONE_VERIFIED', phone: phoneToSet },
      ipAddress: context?.ip,
      userAgent: context?.userAgent,
    });

    return { success: true, message: 'Phone number verified successfully.' };
  }

  async forgotPasswordSms(identifier: string, context?: any) {
    const raw = (identifier || '').trim();
    if (!raw) throw new BadRequestException('Phone number or email is required');

    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: raw.toLowerCase() },
          { phone: raw },
          { phone: `+${raw.replace(/\D/g, '')}` },
        ],
      },
    });

    if (!user || !user.phone) {
      return {
        success: true,
        message: 'If an account exists with this phone number, an OTP reset code has been sent via SMS.',
        channel: 'sms',
        codeLength: OTP_CODE_LENGTH,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      };
    }

    const challenge = await this.emailOtp.issueChallenge(user.id, 'PASSWORD_RESET');
    const sent = await this.emailOtp.sendPasswordResetCodeViaSms(user, user.phone, challenge.code, {
      ip: context?.ip,
    });

    return {
      success: true,
      message: 'Password reset code sent via SMS.',
      otp_token: this.jwtService.sign(
        { sub: user.id, purpose: 'PASSWORD_RESET_OTP' },
        { expiresIn: '10m' },
      ),
      channel: 'sms',
      smsSent: sent.smsSent,
      smsDelivery: sent.smsDelivery,
      maskedTarget: sent.maskedTarget,
      codeLength: OTP_CODE_LENGTH,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    };
  }

  async resetPasswordOtp(otpToken: string, code: string, newPass: string, context?: any) {
    let payload: any;
    try {
      payload = this.jwtService.verify(otpToken);
    } catch {
      throw new BadRequestException('Your reset session has expired. Please request a new code.');
    }

    if (payload?.purpose !== 'PASSWORD_RESET_OTP' || !payload?.sub) {
      throw new BadRequestException('Invalid reset token.');
    }

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) {
      // The account was removed after the code was issued. Answer like a wrong
      // code rather than leaking that the row used to exist.
      throw new BadRequestException('The verification code is incorrect.');
    }

    if (newPass.length < 12 || !/(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^a-zA-Z0-9])/.test(newPass)) {
      throw new BadRequestException('Password must be at least 12 characters and contain uppercase, lowercase, number, and special character.');
    }

    const verification = await this.emailOtp.verifyCode(user.id, 'PASSWORD_RESET', code, context);
    if (!verification.valid) {
      if (verification.locked) {
        throw new BadRequestException('Too many incorrect attempts. Request a new password reset code.');
      }
      if (verification.expired) {
        throw new BadRequestException('The reset code has expired. Request a new code.');
      }
      throw new BadRequestException('The verification code is incorrect.');
    }

    const passwordHash = await argon2.hash(newPass, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    await this.securityEventService.logEvent({
      userId: user.id,
      eventType: SecurityEventType.PASSWORD_CHANGED,
      severity: SecuritySeverity.MEDIUM,
      metadata: { action: 'PASSWORD_RESET_OTP_COMPLETED' },
      ipAddress: context?.ip,
      userAgent: context?.userAgent,
    });

    return { success: true, message: 'Password reset successfully.' };
  }

  /**
   * Shows which mailbox a reset code went to without echoing the full address
   * into a response body, a browser state or an access log.
   */
  private maskEmail(email: string): string {
    const [local, domain] = (email || '').split('@');
    if (!domain || !local) return '';
    const visible = local.slice(0, Math.min(2, local.length));
    const hidden = '•'.repeat(Math.max(1, local.length - visible.length));
    return `${visible}${hidden}@${domain}`;
  }

  async sendAccountStateAlertSms(userId: string, newState: AccountState, schoolName?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.phone) return;

    const message = `SchooMA Alert: Your account at ${schoolName || 'SchooMA'} status is now ${newState}. Contact administrator if unexpected.`;
    try {
      const smsProvider = (this.emailOtp as any).smsProvider;
      if (smsProvider && typeof smsProvider.send === 'function') {
        await smsProvider.send({ to: user.phone, message });
      }
    } catch (err) {
      this.logger.warn(`Failed to send account alert SMS to user ${userId}: ${(err as Error).message}`);
    }
  }

  async sendSecurityAlertSms(userId: string, messageText: string, ip?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { memberships: { include: { school: true }, take: 1 } },
    });
    if (!user || !user.phone) return;

    const body = `SchooMA Security Alert: ${messageText} ${ip ? `(IP: ${ip})` : ''}`;
    try {
      const result = await this.communicationService.sendArkeselSms(
        user.memberships?.[0]?.school?.id || '',
        user.phone,
        body,
      );
      if (!result.success) {
        this.logger.warn(
          `Security alert SMS for user ${userId} was not accepted: ${result.code || result.error || 'unknown error'}`,
        );
      }
    } catch (err) {
      this.logger.warn(`Failed to send security alert SMS to user ${userId}: ${(err as Error).message}`);
    }
  }
}
