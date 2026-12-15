import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { SecurityPolicy, MfaEnforcement } from '@prisma/client';
import { UpdateSecurityPolicyDto } from '../dto/security-policy.dto';

export type EffectiveSecurityPolicy = Omit<Partial<SecurityPolicy>, 'id' | 'schoolId' | 'createdAt' | 'updatedAt'> & {
  passwordMinLength: number;
  passwordRequireUpper: boolean;
  passwordRequireNumber: boolean;
  passwordRequireSymbol: boolean;
  mfaEnforcement: MfaEnforcement;
  sessionTimeoutMinutes: number;
  idleTimeoutMinutes: number;
  maxConcurrentSessions: number;
  lockoutThreshold: number;
  lockoutDurationMinutes: number;
  updatedAt?: Date;
  hasSchoolOverride: boolean;
};

@Injectable()
export class SecurityPolicyService {
  private readonly platformDefaults: EffectiveSecurityPolicy = {
    passwordMinLength: 12,
    passwordRequireUpper: true,
    passwordRequireNumber: true,
    passwordRequireSymbol: true,
    mfaEnforcement: MfaEnforcement.OPTIONAL,
    sessionTimeoutMinutes: 120,
    idleTimeoutMinutes: 30,
    maxConcurrentSessions: 5,
    lockoutThreshold: 5,
    lockoutDurationMinutes: 30,
    hasSchoolOverride: false,
  };

  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async getPlatformPolicy(): Promise<EffectiveSecurityPolicy> {
    const platform = await this.prisma.securityPolicy.findFirst({
      where: { schoolId: null },
    });
    if (!platform) return { ...this.platformDefaults };
    return {
      passwordMinLength: Math.max(this.platformDefaults.passwordMinLength, platform.passwordMinLength),
      passwordRequireUpper: this.platformDefaults.passwordRequireUpper || platform.passwordRequireUpper,
      passwordRequireNumber: this.platformDefaults.passwordRequireNumber || platform.passwordRequireNumber,
      passwordRequireSymbol: this.platformDefaults.passwordRequireSymbol || platform.passwordRequireSymbol,
      mfaEnforcement: platform.mfaEnforcement,
      sessionTimeoutMinutes: platform.sessionTimeoutMinutes || this.platformDefaults.sessionTimeoutMinutes,
      idleTimeoutMinutes: platform.idleTimeoutMinutes || this.platformDefaults.idleTimeoutMinutes,
      maxConcurrentSessions: platform.maxConcurrentSessions || this.platformDefaults.maxConcurrentSessions,
      lockoutThreshold: platform.lockoutThreshold || this.platformDefaults.lockoutThreshold,
      lockoutDurationMinutes: platform.lockoutDurationMinutes || this.platformDefaults.lockoutDurationMinutes,
      updatedAt: platform.updatedAt,
      hasSchoolOverride: false,
    };
  }

  async getEffectivePolicy(schoolId?: string): Promise<EffectiveSecurityPolicy> {
    const platform = await this.getPlatformPolicy();
    if (!schoolId) return platform;

    const schoolPolicy = await this.prisma.securityPolicy.findUnique({
      where: { schoolId },
    });
    if (!schoolPolicy) return { ...platform, hasSchoolOverride: false };

    return {
      passwordMinLength: Math.max(platform.passwordMinLength, schoolPolicy.passwordMinLength),
      passwordRequireUpper: platform.passwordRequireUpper || schoolPolicy.passwordRequireUpper,
      passwordRequireNumber: platform.passwordRequireNumber || schoolPolicy.passwordRequireNumber,
      passwordRequireSymbol: platform.passwordRequireSymbol || schoolPolicy.passwordRequireSymbol,
      mfaEnforcement: this.resolveMfaEnforcement(platform.mfaEnforcement, schoolPolicy.mfaEnforcement),
      sessionTimeoutMinutes: Math.min(platform.sessionTimeoutMinutes, schoolPolicy.sessionTimeoutMinutes),
      idleTimeoutMinutes: Math.min(platform.idleTimeoutMinutes, schoolPolicy.idleTimeoutMinutes),
      maxConcurrentSessions: Math.min(platform.maxConcurrentSessions, schoolPolicy.maxConcurrentSessions),
      lockoutThreshold: Math.min(platform.lockoutThreshold, schoolPolicy.lockoutThreshold),
      lockoutDurationMinutes: Math.max(platform.lockoutDurationMinutes, schoolPolicy.lockoutDurationMinutes),
      updatedAt: schoolPolicy.updatedAt,
      hasSchoolOverride: true,
    };
  }

  async getSchoolPolicyRaw(schoolId: string) {
    return this.prisma.securityPolicy.findUnique({ where: { schoolId } });
  }

  async updateSchoolPolicy(
    schoolId: string,
    dto: UpdateSecurityPolicyDto,
    actorId: string,
  ): Promise<EffectiveSecurityPolicy> {
    const platform = await this.getPlatformPolicy();
    const existing = await this.prisma.securityPolicy.findUnique({ where: { schoolId } });

    if (dto.passwordMinLength !== undefined && dto.passwordMinLength < platform.passwordMinLength) {
      throw new BadRequestException(
        `Password length cannot be lower than the platform minimum (${platform.passwordMinLength}).`,
      );
    }
    if (dto.sessionTimeoutMinutes !== undefined && dto.sessionTimeoutMinutes > platform.sessionTimeoutMinutes) {
      throw new BadRequestException(
        `Session timeout cannot exceed the platform maximum (${platform.sessionTimeoutMinutes} minutes).`,
      );
    }
    if (dto.maxConcurrentSessions !== undefined && dto.maxConcurrentSessions > platform.maxConcurrentSessions) {
      throw new BadRequestException(
        `Concurrent sessions cannot exceed the platform maximum (${platform.maxConcurrentSessions}).`,
      );
    }
    if (dto.lockoutThreshold !== undefined && dto.lockoutThreshold > platform.lockoutThreshold) {
      throw new BadRequestException(
        `Lockout threshold cannot exceed the platform maximum (${platform.lockoutThreshold}).`,
      );
    }
    if (dto.lockoutDurationMinutes !== undefined && dto.lockoutDurationMinutes < platform.lockoutDurationMinutes) {
      throw new BadRequestException(
        `Lockout duration cannot be shorter than the platform minimum (${platform.lockoutDurationMinutes} minutes).`,
      );
    }
    if (
      dto.idleTimeoutMinutes !== undefined &&
      dto.sessionTimeoutMinutes !== undefined &&
      dto.idleTimeoutMinutes > dto.sessionTimeoutMinutes
    ) {
      throw new BadRequestException('Idle timeout cannot exceed the maximum session length.');
    }

    const data = {
      ...(dto.passwordMinLength !== undefined ? { passwordMinLength: dto.passwordMinLength } : {}),
      ...(dto.passwordRequireUpper !== undefined ? { passwordRequireUpper: dto.passwordRequireUpper } : {}),
      ...(dto.passwordRequireNumber !== undefined ? { passwordRequireNumber: dto.passwordRequireNumber } : {}),
      ...(dto.passwordRequireSymbol !== undefined ? { passwordRequireSymbol: dto.passwordRequireSymbol } : {}),
      ...(dto.mfaEnforcement !== undefined ? { mfaEnforcement: dto.mfaEnforcement } : {}),
      ...(dto.sessionTimeoutMinutes !== undefined ? { sessionTimeoutMinutes: dto.sessionTimeoutMinutes } : {}),
      ...(dto.idleTimeoutMinutes !== undefined ? { idleTimeoutMinutes: dto.idleTimeoutMinutes } : {}),
      ...(dto.maxConcurrentSessions !== undefined ? { maxConcurrentSessions: dto.maxConcurrentSessions } : {}),
      ...(dto.lockoutThreshold !== undefined ? { lockoutThreshold: dto.lockoutThreshold } : {}),
      ...(dto.lockoutDurationMinutes !== undefined ? { lockoutDurationMinutes: dto.lockoutDurationMinutes } : {}),
    };

    const policy = await this.prisma.$transaction(async (tx) => {
      const saved = existing
        ? await tx.securityPolicy.update({ where: { id: existing.id }, data })
        : await tx.securityPolicy.create({ data: { ...data, schoolId } });
      await this.audit.log(
        {
          userId: actorId,
          schoolId,
          action: 'SECURITY_POLICY_UPDATED',
          module: 'SECURITY',
          resourceId: saved.id,
          metadata: data,
        },
        tx,
      );
      return saved;
    });

    return this.getEffectivePolicy(schoolId);
  }

  validatePassword(password: string, policy: Pick<EffectiveSecurityPolicy, 'passwordMinLength' | 'passwordRequireUpper' | 'passwordRequireNumber' | 'passwordRequireSymbol'>): string | null {
    if (!password || password.length < policy.passwordMinLength) {
      return `Password must be at least ${policy.passwordMinLength} characters.`;
    }
    if (policy.passwordRequireUpper && !/[A-Z]/.test(password)) {
      return 'Password must include an uppercase letter.';
    }
    if (policy.passwordRequireNumber && !/[0-9]/.test(password)) {
      return 'Password must include a number.';
    }
    if (policy.passwordRequireSymbol && !/[^a-zA-Z0-9]/.test(password)) {
      return 'Password must include a symbol.';
    }
    return null;
  }

  private resolveMfaEnforcement(platform: MfaEnforcement, school: MfaEnforcement): MfaEnforcement {
    const levels = { [MfaEnforcement.OPTIONAL]: 0, [MfaEnforcement.REQUIRED_FOR_ADMINS]: 1, [MfaEnforcement.REQUIRED_FOR_ALL]: 2 };
    return levels[school] > levels[platform] ? school : platform;
  }
}
