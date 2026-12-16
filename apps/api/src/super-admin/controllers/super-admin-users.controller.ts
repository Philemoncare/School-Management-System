import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { AuthService } from '../../auth/auth.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import {
  PLATFORM_OPERATOR_ROLES,
  PLATFORM_READ_ROLES,
  PLATFORM_SUPER_ROLES,
  isPlatformRole,
} from '../../auth/platform-roles';
import { Prisma, SessionStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { ResetUserPasswordDto, UpdateUserStatusDto } from '../dto/super-admin.dto';
import { AssignPlatformRoleDto } from '../dto/super-admin.dto';
import { ensurePlatformRoles, assignPlatformRole } from '../../auth/platform-role-provisioning';

const ACCOUNT_STATE_FILTERS = [
  'PENDING_VERIFICATION',
  'ACTIVE',
  'LOCKED',
  'SUSPENDED',
  'DISABLED',
  'COMPROMISED',
];

function isPlatformSuperRoleName(name: string | undefined) {
  return name === 'PLATFORM_SUPER_ADMIN' || name === 'SUPER_ADMIN';
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('super-admin/users')
export class SuperAdminUsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authService: AuthService,
  ) {}

  @Get()
  async getUsers(
    @Query('skip') skip?: string,
    @Query('take') take?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('role') role?: string,
    @Query('schoolId') schoolId?: string,
  ) {
    const normalizedStatus = status?.trim();
    const accountStateFilter = normalizedStatus
      ? normalizedStatus.toUpperCase()
      : undefined;
    if (
      accountStateFilter &&
      !['ACTIVE', 'DISABLED', 'PENDING', 'LOCKED'].includes(normalizedStatus!.toLowerCase()) &&
      !ACCOUNT_STATE_FILTERS.includes(accountStateFilter)
    ) {
      throw new BadRequestException('Unknown user status filter');
    }
    const where: Prisma.UserWhereInput = {
      ...(normalizedStatus === 'active'
        ? { isActive: true }
        : normalizedStatus === 'disabled'
          ? { isActive: false }
          : normalizedStatus === 'pending'
            ? { emailVerified: null }
            : normalizedStatus === 'locked'
              ? { accountState: 'LOCKED' }
              : accountStateFilter && ACCOUNT_STATE_FILTERS.includes(accountStateFilter)
                ? { accountState: accountStateFilter as any }
                : {}),
      ...(schoolId ? { memberships: { some: { schoolId } } } : {}),
      ...(role ? { userRoles: { some: { role: { name: role } } } } : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const page = Math.max(0, skip ? parseInt(skip, 10) : 0);
    const limit = Math.min(100, Math.max(1, take ? parseInt(take, 10) : 20));

    const [items, total, roles] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: page,
        take: limit,
        select: {
          id: true,
          email: true,
          phone: true,
          firstName: true,
          lastName: true,
          isActive: true,
          emailVerified: true,
          phoneVerified: true,
          accountState: true,
          createdAt: true,
          updatedAt: true,
          memberships: {
            include: { school: { select: { id: true, name: true, code: true, status: true } } },
          },
          userRoles: {
            include: {
              role: true,
              school: { select: { id: true, name: true, code: true } },
            },
          },
          MfaMethod: { select: { id: true, type: true, status: true, verifiedAt: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.count({ where }),
      this.prisma.role.findMany({
        select: { name: true },
        distinct: ['name'],
        orderBy: { name: 'asc' },
      }),
    ]);

    return { items, total, skip: page, take: limit, roles: roles.map((item) => item.name) };
  }

  @Patch(':id/status')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  async toggleStatus(
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
    @CurrentUser() admin: any,
  ) {
    if (id === admin.id) throw new BadRequestException('You cannot disable your own Super Admin account');
    const target = await this.prisma.user.findUnique({
      where: { id },
      include: { userRoles: { include: { role: true } } },
    });
    if (!target) throw new NotFoundException('User not found');
    if (
      target.isActive &&
      !dto.isActive &&
      target.userRoles.some((item) => isPlatformSuperRoleName(item.role.name))
    ) {
      throw new BadRequestException('Platform Super Admin accounts cannot be disabled from this screen');
    }
    if (!dto.isActive && (!dto.reason || dto.reason.trim().length < 3)) {
      throw new BadRequestException('Provide a reason when disabling an account');
    }
    const reason = dto.reason?.trim();

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          isActive: dto.isActive,
          accountState: dto.isActive ? 'ACTIVE' : 'SUSPENDED',
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          isActive: true,
          accountState: true,
        },
      });
      if (!dto.isActive) {
        await tx.userSession.updateMany({
          where: { userId: id, status: SessionStatus.ACTIVE },
          data: {
            status: SessionStatus.REVOKED,
            revokedAt: new Date(),
            revokeReason: reason || 'Account disabled by Super Admin',
          },
        });
      }
      await this.audit.log(
        {
          userId: admin.id,
          action: dto.isActive ? 'USER_ENABLED' : 'USER_DISABLED',
          module: 'USERS',
          resourceId: id,
          metadata: { targetEmail: user.email, reason: reason || null },
        },
        tx,
      );
      return user;
    });

    return updated;
  }

  @Post(':id/reset-password')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  async resetPassword(
    @Param('id') id: string,
    @Body() dto: ResetUserPasswordDto,
    @CurrentUser() admin: any,
  ) {
    const target = await this.prisma.user.findUnique({
      where: { id },
      include: { userRoles: { include: { role: true } } },
    });
    if (!target) throw new NotFoundException('User not found');
    if (
      target.userRoles.some((item) => isPlatformSuperRoleName(item.role.name)) &&
      target.id !== admin.id
    ) {
      throw new BadRequestException('Use the secure reset flow for Super Admin accounts');
    }

    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { passwordHash } });
      await tx.userSession.updateMany({
        where: { userId: id, status: SessionStatus.ACTIVE },
        data: {
          status: SessionStatus.REVOKED,
          revokedAt: new Date(),
          revokeReason: 'Password reset by Super Admin',
        },
      });
      await this.audit.log(
        {
          userId: admin.id,
          action: 'USER_PASSWORD_RESET',
          module: 'USERS',
          resourceId: id,
          metadata: { targetEmail: target.email, sessionsRevoked: true },
        },
        tx,
      );
    });

    return { message: `Password reset successfully for ${target.email}` };
  }

  @Post(':id/send-password-reset')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  async sendPasswordReset(@Param('id') id: string, @CurrentUser() admin: any) {
    const target = await this.prisma.user.findUnique({
      where: { id },
      include: { userRoles: { include: { role: true } } },
    });
    if (!target) throw new NotFoundException('User not found');
    if (
      target.userRoles.some((item) => isPlatformSuperRoleName(item.role.name)) &&
      target.id !== admin.id
    ) {
      throw new BadRequestException('Secure reset emails for other Super Admin accounts must be initiated by that account');
    }

    const result = await this.authService.forgotPassword(target.email);
    await this.audit.log({
      userId: admin.id,
      action: 'USER_PASSWORD_RESET_EMAIL_SENT',
      module: 'USERS',
      resourceId: id,
      metadata: { targetEmail: target.email },
    });

    return {
      ...result,
      message: `Password reset instructions were queued for ${target.email}.`,
    };
  }

  @Patch(':id/platform-role')
  @Roles(...PLATFORM_SUPER_ROLES)
  async assignPlatformRole(
    @Param('id') id: string,
    @Body() dto: AssignPlatformRoleDto,
    @CurrentUser() admin: any,
  ) {
    if (id === admin.id) {
      throw new BadRequestException('You cannot change your own platform role');
    }

    const validRoles = Object.values({
      SUPER_ADMIN: 'PLATFORM_SUPER_ADMIN',
      OPERATIONS_ADMIN: 'PLATFORM_OPERATIONS_ADMIN',
      SUPPORT_ADMIN: 'PLATFORM_SUPPORT_ADMIN',
    });
    if (!validRoles.includes(dto.role)) {
      throw new BadRequestException(
        `Invalid platform role. Allowed: ${validRoles.join(', ')}`,
      );
    }
    if (!dto.reason || dto.reason.trim().length < 3) {
      throw new BadRequestException('Provide a reason for changing a platform role');
    }

    const target = await this.prisma.user.findUnique({
      where: { id },
      include: { userRoles: { include: { role: true } } },
    });
    if (!target) throw new NotFoundException('User not found');

    const isCurrentlyPlatform = target.userRoles.some(
      (ur) =>
        ur.role.schoolId === null &&
        (ur.role.name === 'PLATFORM_SUPER_ADMIN' ||
          ur.role.name === 'PLATFORM_OPERATIONS_ADMIN' ||
          ur.role.name === 'PLATFORM_SUPPORT_ADMIN' ||
          ur.role.name === 'SUPER_ADMIN'),
    );

    // Removing the last super admin is not permitted.
    if (
      isCurrentlyPlatform &&
      dto.role !== 'PLATFORM_SUPER_ADMIN' &&
      target.userRoles.some(
        (ur) => ur.role.schoolId === null && isPlatformSuperRoleName(ur.role.name),
      )
    ) {
      const superAdminCount = await this.prisma.userRole.count({
        where: {
          role: { name: { in: ['PLATFORM_SUPER_ADMIN', 'SUPER_ADMIN'] } },
          schoolId: null,
        },
      });
      if (superAdminCount <= 1) {
        throw new BadRequestException(
          'At least one Platform Super Admin account must remain.',
        );
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const platformRoles = await ensurePlatformRoles(tx);
      const roleId = platformRoles[dto.role as keyof typeof platformRoles].id;

      await tx.userRole.deleteMany({
        where: {
          userId: id,
          schoolId: null,
          roleId: { not: roleId },
          role: {
            name: {
              in: [
                'PLATFORM_SUPER_ADMIN',
                'PLATFORM_OPERATIONS_ADMIN',
                'PLATFORM_SUPPORT_ADMIN',
                'SUPER_ADMIN',
              ],
            },
          },
        },
      });

      const existing = await tx.userRole.findFirst({
        where: { userId: id, roleId, schoolId: null },
      });
      if (!existing) {
        await tx.userRole.create({
          data: { userId: id, roleId, schoolId: null },
        });
      }

      await this.audit.log(
        {
          userId: admin.id,
          action: 'PLATFORM_ROLE_ASSIGNED',
          module: 'USERS',
          resourceId: id,
          metadata: {
            targetEmail: target.email,
            platformRole: dto.role,
            reason: dto.reason.trim(),
          },
        },
        tx,
      );

      return tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          isActive: true,
          userRoles: {
            where: { schoolId: null },
            include: { role: true },
          },
        },
      });
    });

    return result;
  }
}
