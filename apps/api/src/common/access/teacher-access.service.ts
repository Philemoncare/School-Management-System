import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

const MANAGER_ROLES = new Set([
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'ACADEMIC_COORDINATOR',
  'SUPER_ADMIN',
  'PLATFORM_SUPER_ADMIN',
]);

const WHOLE_SCHOOL_PERFORMANCE_PERMISSION = 'school.results.read.all';

export interface ScopeAssignment {
  id: string;
  subjectId: string;
  sectionId: string;
  classId: string;
  academicYearId: string;
  termId: string | null;
}

export interface TeacherScope {
  actorId: string;
  roleNames: string[];
  isTeacher: boolean;
  isManager: boolean;
  unrestricted: boolean;
  teacherId: string | null;
  assignments: ScopeAssignment[];
  sectionIds: string[];
  classIds: string[];
  subjectIds: string[];
}

export interface AssignmentTarget {
  classId?: string | null;
  sectionId?: string | null;
  subjectId?: string | null;
  academicYearId?: string | null;
  termId?: string | null;
}

/**
 * Resolves the classes/sections/subjects a signed-in user may work with.
 * Managers (school admin, principal, academic coordinator) are unrestricted
 * within their tenant; teachers are limited to their active teaching
 * assignments; any other staff role keeps the endpoint-level role guard as its
 * boundary.
 */
@Injectable()
export class TeacherAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(schoolId: string, actor: { id: string; roles?: string[] }): Promise<TeacherScope> {
    const actorId = actor?.id;
    const user = actorId
      ? await this.prisma.user.findUnique({
          where: { id: actorId },
          include: { userRoles: { include: { role: true } } },
        })
      : null;

    const roleNames = new Set<string>(actor?.roles ?? []);
    for (const userRole of user?.userRoles ?? []) {
      roleNames.add(userRole.role.name);
    }
    if (roleNames.has('SUPER_ADMIN')) roleNames.add('PLATFORM_SUPER_ADMIN');
    if (roleNames.has('ADMIN')) roleNames.add('SCHOOL_ADMIN');
    if (roleNames.has('PARENT')) roleNames.add('GUARDIAN');

    const names = [...roleNames];
    const isManager = names.some((name) => MANAGER_ROLES.has(name));
    const isTeacher = names.includes('TEACHER');

    // A school admin can explicitly grant a teacher whole-school performance
    // access without promoting them to a manager role (see spec 2.D). This is
    // checked against the school-scoped Role/RolePermission rows only - never
    // inferred from the role name alone.
    let hasWholeSchoolPerformanceGrant = false;
    if (isTeacher && !isManager && actorId) {
      hasWholeSchoolPerformanceGrant = await this.hasPermission(
        schoolId,
        actorId,
        WHOLE_SCHOOL_PERFORMANCE_PERMISSION,
      );
    }

    const base: TeacherScope = {
      actorId,
      roleNames: names,
      isTeacher,
      isManager,
      unrestricted: !isTeacher || isManager || hasWholeSchoolPerformanceGrant,
      teacherId: null,
      assignments: [],
      sectionIds: [],
      classIds: [],
      subjectIds: [],
    };

    if (base.unrestricted || !actorId) return base;

    const teacher = await this.prisma.teacher.findFirst({
      where: { userId: actorId, schoolId },
      select: { id: true },
    });
    if (!teacher) return base;

    const assignments = await this.prisma.teacherAssignment.findMany({
      where: {
        teacherId: teacher.id,
        status: 'ACTIVE',
        academicYear: { schoolId },
      },
      include: { section: { select: { classId: true } } },
    });

    const mapped: ScopeAssignment[] = assignments.map((a) => ({
      id: a.id,
      subjectId: a.subjectId,
      sectionId: a.sectionId,
      classId: a.section.classId,
      academicYearId: a.academicYearId,
      termId: a.termId,
    }));

    return {
      ...base,
      teacherId: teacher.id,
      assignments: mapped,
      sectionIds: [...new Set(mapped.map((a) => a.sectionId))],
      classIds: [...new Set(mapped.map((a) => a.classId))],
      subjectIds: [...new Set(mapped.map((a) => a.subjectId))],
    };
  }

  isRestricted(scope: TeacherScope) {
    return !scope.unrestricted;
  }

  /**
   * True when at least one active teaching assignment covers the target.
   * A section-targeted item requires the exact assigned section; a class-wide
   * item (no section) is allowed for a teacher assigned to that class+subject,
   * with student visibility still narrowed to their own sections by callers.
   */
  covers(scope: TeacherScope, target: AssignmentTarget): boolean {
    if (scope.unrestricted) return true;
    return scope.assignments.some(
      (a) =>
        (!target.classId || a.classId === target.classId) &&
        (!target.subjectId || a.subjectId === target.subjectId) &&
        (!target.sectionId || a.sectionId === target.sectionId) &&
        (!target.academicYearId || a.academicYearId === target.academicYearId) &&
        (!target.termId || a.termId === null || a.termId === target.termId),
    );
  }

  assertCovers(
    scope: TeacherScope,
    target: AssignmentTarget,
    message = 'You can only manage classes and subjects assigned to you.',
  ) {
    if (!this.covers(scope, target)) {
      throw new ForbiddenException(message);
    }
  }

  async assertStudentAccess(
    schoolId: string,
    scope: TeacherScope,
    studentId: string,
    message = 'You can only access students in classes assigned to you.',
    options?: { academicYearId?: string | null; termId?: string | null },
  ) {
    if (scope.unrestricted) return;
    if (scope.sectionIds.length === 0) throw new ForbiddenException(message);
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        schoolId,
        studentId,
        sectionId: { in: scope.sectionIds },
        ...(options?.academicYearId ? { academicYearId: options.academicYearId } : {}),
      },
      select: { id: true, sectionId: true, classId: true, academicYearId: true },
    });
    if (!enrollment) throw new ForbiddenException(message);
    // Confirm the enrollment is covered by an assignment for the same year
    // (and term when the calling context is term-scoped), not merely a section
    // id that happens to be reused by an assignment from another period.
    const yearMatches = !options?.academicYearId || enrollment.academicYearId === options.academicYearId;
    const assignmentMatches = scope.assignments.some(
      (a) =>
        a.sectionId === enrollment.sectionId &&
        a.classId === enrollment.classId &&
        (!options?.academicYearId || a.academicYearId === options.academicYearId) &&
        (!options?.termId || a.termId === null || a.termId === options.termId),
    );
    if (!yearMatches || !assignmentMatches) throw new ForbiddenException(message);
  }

  private async hasPermission(schoolId: string, userId: string, permissionName: string): Promise<boolean> {
    const userRoles = await this.prisma.userRole.findMany({
      where: { userId, schoolId },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    });
    return userRoles.some((userRole) =>
      userRole.role.permissions.some((rolePermission) => rolePermission.permission.name === permissionName),
    );
  }
}
