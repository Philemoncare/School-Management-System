import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { RolePermissionService } from '../src/security/services/role-permission.service';
import { TeacherAccessService } from '../src/common/access/teacher-access.service';

describe('Role Permission Management (Integration)', () => {
  let prisma: PrismaService;
  let service: RolePermissionService;
  let accessService: TeacherAccessService;
  let auditCalls: any[];

  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let schoolId: string;
  let adminUserId: string;
  let teacherUserId: string;
  let teacherRoleId: string;
  let principalRoleId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();

    auditCalls = [];
    const auditMock = {
      log: jest.fn(async (entry: any) => {
        auditCalls.push(entry);
        return undefined as any;
      }),
    };

    service = new RolePermissionService(prisma, auditMock as any);
    accessService = new TeacherAccessService(prisma);

    const school = await prisma.school.create({
      data: {
        name: `Permission Academy ${unique}`,
        code: `RPM-${unique}`,
        slug: `rpm-${unique}`,
        address: '2 Test Road',
        phone: '+233300000003',
        email: `info.${unique}@permission.test`,
        currency: 'GHS',
        status: 'ACTIVE',
      },
    });
    schoolId = school.id;

    const adminRole = await prisma.role.create({ data: { name: 'SCHOOL_ADMIN', schoolId } });
    const teacherRole = await prisma.role.create({ data: { name: 'TEACHER', schoolId } });
    const principalRole = await prisma.role.create({ data: { name: 'PRINCIPAL', schoolId } });
    teacherRoleId = teacherRole.id;
    principalRoleId = principalRole.id;

    const adminUser = await prisma.user.create({
      data: {
        email: `admin-${unique}@permission.test`,
        passwordHash: 'not-a-real-hash',
        firstName: 'School',
        lastName: 'Admin',
      },
    });
    adminUserId = adminUser.id;
    await prisma.userRole.create({ data: { userId: adminUserId, roleId: adminRole.id, schoolId } });

    const teacherUser = await prisma.user.create({
      data: {
        email: `teacher-${unique}@permission.test`,
        passwordHash: 'not-a-real-hash',
        firstName: 'Grace',
        lastName: 'Teacher',
      },
    });
    teacherUserId = teacherUser.id;
    await prisma.userRole.create({ data: { userId: teacherUserId, roleId: teacherRole.id, schoolId } });
  });

  afterAll(async () => {
    if (teacherRoleId) {
      await prisma.rolePermission.deleteMany({ where: { roleId: teacherRoleId } }).catch(() => undefined);
    }
    if (principalRoleId) {
      await prisma.rolePermission.deleteMany({ where: { roleId: principalRoleId } }).catch(() => undefined);
    }
    if (schoolId) {
      await prisma.userRole.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.role.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.school.deleteMany({ where: { id: schoolId } }).catch(() => undefined);
    }
    if (adminUserId) {
      await prisma.user.deleteMany({ where: { id: adminUserId } }).catch(() => undefined);
    }
    if (teacherUserId) {
      await prisma.user.deleteMany({ where: { id: teacherUserId } }).catch(() => undefined);
    }
    await prisma?.$disconnect();
  });

  it('lists school roles with grantable permissions, none granted by default', async () => {
    const roles = await service.listRoles(schoolId);
    const teacherRole = roles.find((role) => role.name === 'TEACHER');
    expect(teacherRole).toBeTruthy();
    expect(teacherRole!.grantable).toEqual([
      expect.objectContaining({ name: 'school.results.read.all', granted: false }),
    ]);

    const adminRole = roles.find((role) => role.name === 'SCHOOL_ADMIN');
    expect(adminRole).toBeTruthy();
    expect(adminRole!.grantable).toEqual([]);
  });

  it('restricts a teacher to their own assignments before any grant', async () => {
    const scope = await accessService.resolve(schoolId, { id: teacherUserId, roles: ['TEACHER'] });
    expect(scope.isTeacher).toBe(true);
    expect(scope.isManager).toBe(false);
    expect(scope.unrestricted).toBe(false);
  });

  it('grants whole-school performance access to the teacher role and logs the change', async () => {
    const updated = await service.setRolePermissions(
      schoolId,
      teacherRoleId,
      ['school.results.read.all'],
      adminUserId,
    );
    const teacherRole = updated.find((role) => role.name === 'TEACHER');
    expect(teacherRole!.grantable[0].granted).toBe(true);

    const auditEntry = auditCalls.find((entry) => entry.action === 'ROLE_PERMISSIONS_UPDATED');
    expect(auditEntry).toBeTruthy();
    expect(auditEntry.userId).toBe(adminUserId);
    expect(auditEntry.resourceId).toBe(teacherRoleId);
    expect(auditEntry.metadata.permissions).toEqual(['school.results.read.all']);
  });

  it('gives the teacher unrestricted access once the permission is granted', async () => {
    const scope = await accessService.resolve(schoolId, { id: teacherUserId, roles: ['TEACHER'] });
    expect(scope.unrestricted).toBe(true);
  });

  it('rejects permissions that are not part of the grantable catalog', async () => {
    await expect(
      service.setRolePermissions(schoolId, teacherRoleId, ['school.results.manage'], adminUserId),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects granting a teacher-only permission to a different role', async () => {
    await expect(
      service.setRolePermissions(schoolId, principalRoleId, ['school.results.read.all'], adminUserId),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('revokes access again when the permission is removed', async () => {
    const updated = await service.setRolePermissions(schoolId, teacherRoleId, [], adminUserId);
    const teacherRole = updated.find((role) => role.name === 'TEACHER');
    expect(teacherRole!.grantable[0].granted).toBe(false);

    const scope = await accessService.resolve(schoolId, { id: teacherUserId, roles: ['TEACHER'] });
    expect(scope.unrestricted).toBe(false);
  });
});
