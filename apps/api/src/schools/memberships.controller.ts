import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsIn, IsUUID } from 'class-validator';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

class UpdateMembershipStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED'])
  status: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE';
}

class UpdateMembershipRolesDto {
  /** Role ids that belong to this school. At least one role must remain. */
  @IsArray()
  @ArrayNotEmpty({ message: 'Select at least one role for this member.' })
  @ArrayUnique()
  @IsUUID('4', { each: true, message: 'Every role id must be a valid identifier.' })
  roleIds: string[] = [];
}

/**
 * The member projection the directory and the role editor both read.
 *
 * Role rows are filtered to this school so a school administrator never sees
 * (nor could infer) role assignments the member holds in another tenant.
 */
const memberUserSelect = (schoolId: string) =>
  ({
    id: true,
    email: true,
    phone: true,
    firstName: true,
    lastName: true,
    isActive: true,
    emailVerified: true,
    accountState: true,
    createdAt: true,
    updatedAt: true,
    userRoles: {
      where: { schoolId },
      include: { role: true },
    },
  }) satisfies Prisma.UserSelect;

/**
 * School membership directory and access management.
 *
 * Every query and mutation is filtered by the active school id, so a school
 * administrator can only ever see or change memberships and role rows that
 * belong to their own tenant. Platform-level roles (`Role.schoolId` null) are
 * never readable or assignable from here.
 */
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('memberships')
export class MembershipsController {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Get()
  async getMembers(@ActiveSchool() schoolId: string) {
    return this.prisma.schoolMembership.findMany({
      where: { schoolId },
      include: { user: { select: memberUserSelect(schoolId) } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles('SCHOOL_ADMIN')
  @Patch(':membershipId/status')
  async updateStatus(
    @ActiveSchool() schoolId: string,
    @Param('membershipId') id: string,
    @Body() dto: UpdateMembershipStatusDto,
  ) {
    const result = await this.prisma.schoolMembership.updateMany({
      where: { id, schoolId },
      data: { status: dto.status },
    });

    if (result.count === 0) {
      throw new NotFoundException('Membership not found');
    }

    return this.prisma.schoolMembership.findUnique({
      where: { id },
      include: { user: { select: memberUserSelect(schoolId) } },
    });
  }

  /**
   * Replace the set of school roles a member holds in this school.
   *
   * Safety rails: only roles owned by this school may be assigned, a member
   * must keep at least one role, an administrator cannot strip their own
   * SCHOOL_ADMIN role, and the school can never be left without an active
   * school administrator.
   */
  @Roles('SCHOOL_ADMIN')
  @Patch(':membershipId/roles')
  async updateRoles(
    @ActiveSchool() schoolId: string,
    @Param('membershipId') id: string,
    @Body() dto: UpdateMembershipRolesDto,
    @CurrentUser() actor: any,
  ) {
    const membership = await this.prisma.schoolMembership.findFirst({
      where: { id, schoolId },
      select: { id: true, userId: true, user: { select: { email: true } } },
    });
    if (!membership) throw new NotFoundException('Membership not found');

    const requested = Array.from(new Set(dto.roleIds));
    const roles = await this.prisma.role.findMany({
      where: { id: { in: requested }, schoolId },
      select: { id: true, name: true },
    });
    if (roles.length !== requested.length) {
      throw new BadRequestException('One or more selected roles do not belong to this school.');
    }

    const current = await this.prisma.userRole.findMany({
      where: { userId: membership.userId, schoolId },
      select: { roleId: true, role: { select: { name: true } } },
    });

    const nextNames = new Set(roles.map((role) => role.name));
    const hadAdmin = current.some((row) => row.role.name === 'SCHOOL_ADMIN');
    const keepsAdmin = nextNames.has('SCHOOL_ADMIN');

    if (hadAdmin && !keepsAdmin) {
      if (membership.userId === actor?.id) {
        throw new BadRequestException(
          'You cannot remove your own School Administrator role. Ask another administrator to do it.',
        );
      }

      const otherAdmins = await this.prisma.userRole.count({
        where: {
          schoolId,
          role: { name: 'SCHOOL_ADMIN', schoolId },
          NOT: { userId: membership.userId },
          user: { memberships: { some: { schoolId, status: 'ACTIVE' } } },
        },
      });
      if (otherAdmins === 0) {
        throw new BadRequestException(
          'This school must keep at least one active School Administrator.',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: membership.userId, schoolId } });
      await tx.userRole.createMany({
        data: roles.map((role) => ({
          userId: membership.userId,
          roleId: role.id,
          schoolId,
        })),
      });
    });

    await this.audit.log({
      userId: actor?.id,
      schoolId,
      action: 'MEMBER_ROLES_UPDATED',
      module: 'SCHOOLS',
      resourceId: membership.id,
      metadata: {
        email: membership.user.email,
        previousRoles: current.map((row) => row.role.name),
        roles: roles.map((role) => role.name),
      },
    });

    return this.prisma.schoolMembership.findUnique({
      where: { id: membership.id },
      include: { user: { select: memberUserSelect(schoolId) } },
    });
  }
}
