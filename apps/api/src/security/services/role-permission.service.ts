import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import {
  GRANTABLE_SCHOOL_PERMISSIONS,
  isGrantableSchoolPermission,
  schoolPermissionsFor,
} from '../../auth/platform-roles';

/**
 * Manages the explicit, additive permissions a school can grant on top of a
 * role's baseline matrix. Only school-scoped Role rows (Role.schoolId set to
 * this school) are ever touched, so a grant here can never leak into another
 * tenant's copy of the same role name.
 */
@Injectable()
export class RolePermissionService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async listRoles(schoolId: string) {
    const roles = await this.prisma.role.findMany({
      where: { schoolId },
      include: { permissions: { include: { permission: true } } },
      orderBy: { name: 'asc' },
    });

    return roles.map((role) => {
      const defaultPermissions = schoolPermissionsFor([role.name]);
      const grantedNames = new Set(
        role.permissions.map((rolePermission) => rolePermission.permission.name),
      );
      const grantable = GRANTABLE_SCHOOL_PERMISSIONS.filter((permission) =>
        permission.roles.includes(role.name),
      ).map((permission) => ({
        name: permission.name,
        label: permission.label,
        description: permission.description,
        granted: grantedNames.has(permission.name),
      }));

      return {
        id: role.id,
        name: role.name,
        description: role.description,
        isSystem: role.isSystem,
        defaultPermissionCount: defaultPermissions.length,
        grantable,
      };
    });
  }

  async setRolePermissions(
    schoolId: string,
    roleId: string,
    permissionNames: string[],
    actorId?: string,
  ) {
    const role = await this.prisma.role.findFirst({ where: { id: roleId, schoolId } });
    if (!role) throw new NotFoundException('Role not found for this school.');

    const requested = Array.from(new Set(permissionNames ?? []));
    for (const name of requested) {
      if (!isGrantableSchoolPermission(name)) {
        throw new BadRequestException(`"${name}" is not a permission this school can grant.`);
      }
      const definition = GRANTABLE_SCHOOL_PERMISSIONS.find((permission) => permission.name === name);
      if (definition && !definition.roles.includes(role.name)) {
        throw new BadRequestException(`"${name}" cannot be granted to the ${role.name} role.`);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const permissionIds: string[] = [];
      for (const name of requested) {
        const permission = await tx.permission.upsert({
          where: { name },
          update: {},
          create: { name },
        });
        permissionIds.push(permission.id);
      }

      await tx.rolePermission.deleteMany({ where: { roleId } });
      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionIds.map((permissionId) => ({ roleId, permissionId })),
        });
      }
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ROLE_PERMISSIONS_UPDATED',
      module: 'SECURITY',
      resourceId: roleId,
      metadata: { roleName: role.name, permissions: requested },
    });

    return this.listRoles(schoolId);
  }
}
