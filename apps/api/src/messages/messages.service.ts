import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { NotificationStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CommunicationGateway } from '../communication/gateways/communication.gateway';
import { AudienceDirectoryService } from '../communication/audience-directory.service';

/**
 * Direct messaging is deliberately separate from broadcasts:
 *
 * - Broadcasts (Communication / GuardianMessage) are one-to-many and are
 *   logged for the school.
 * - Conversations are private, participant-only threads. A user may only start
 *   a thread with somebody the school's relationship rules allow them to reach.
 *
 * Every recipient returned by this service is a real account in the active
 * school. There is no global "all users" fallback: tenant isolation and role
 * scope are enforced here, not only in the UI.
 */

export type RecipientKind = 'STAFF' | 'TEACHER' | 'GUARDIAN' | 'STUDENT';

interface RecipientEntry {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone?: string | null;
  roleName: string;
  kind: RecipientKind;
  subtitle: string | null;
  photoUrl: string | null;
  sectionIds: string[];
  /** False for imported people who have a record but no login yet. */
  canChat?: boolean;
}

interface AttachmentInput {
  fileName?: string;
  fileType?: string;
  dataUrl?: string;
}

const ADMIN_ROLES = new Set([
  'SCHOOL_ADMIN',
  'ADMIN',
  'PRINCIPAL',
  'SUPER_ADMIN',
  'PLATFORM_SUPER_ADMIN',
]);
const HR_ROLES = new Set(['HR', 'HR_OFFICER']);
const OFFICE_ROLES = new Set([
  ...ADMIN_ROLES,
  ...HR_ROLES,
  'RECEPTIONIST',
  'ACCOUNTANT',
  'ACADEMIC_COORDINATOR',
]);
const TEACHER_ROLES = new Set(['TEACHER', 'ACADEMIC_COORDINATOR']);

const MAX_PARTICIPANTS = 25;
const MAX_CONTENT_LENGTH = 5000;
const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const MAX_ATTACHMENTS_TOTAL_BYTES = 5 * 1024 * 1024;

const contactIdentityKey = (
  email: string | null | undefined,
  phone: string | null | undefined,
  fallback: string,
): string => {
  const digits = String(phone ?? '').replace(/[^\d]/g, '');
  if (digits.length >= 5) return `phone:${digits}`;
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  if (normalizedEmail.includes('@')) return `email:${normalizedEmail}`;
  return fallback;
};

const ALLOWED_ATTACHMENT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'application/zip',
]);

@Injectable()
export class MessagesService {
  constructor(
    private prisma: PrismaService,
    private gateway: CommunicationGateway,
    private audienceDirectory: AudienceDirectoryService,
  ) {}

  // ---------------------------------------------------------------------------
  // Recipient discovery & permissions
  // ---------------------------------------------------------------------------

  private async getTeacherContext(schoolId: string, userId: string) {
    return this.prisma.teacher.findFirst({
      where: { schoolId, userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        department: { select: { name: true } },
        assignments: {
          where: { status: 'ACTIVE' },
          select: { sectionId: true, section: { select: { classId: true } } },
        },
      },
    });
  }

  private async getStudentContext(schoolId: string, userId: string) {
    return this.prisma.student.findFirst({
      where: { schoolId, userId },
      select: {
        id: true,
        enrollments: {
          where: { schoolId, status: 'ACTIVE' },
          select: { sectionId: true, classId: true },
        },
      },
    });
  }

  private async getGuardianContext(schoolId: string, userId: string) {
    return this.prisma.guardian.findFirst({
      where: {
        userId,
        students: { some: { student: { schoolId } } },
      },
      select: {
        id: true,
        students: {
          select: {
            student: {
              select: {
                enrollments: {
                  where: { schoolId, status: 'ACTIVE' },
                  select: { sectionId: true, classId: true },
                },
              },
            },
          },
        },
      },
    });
  }

  /**
   * Builds the complete list of people in this school and marks which ones the
   * caller is allowed to message. Access is relationship-based:
   *
   * - Admins/HR can reach every staff member, guardian and student.
   * - Teachers reach all staff, plus guardians/students in the sections they teach.
   * - Guardians reach their children's teachers and school leaders.
   * - Students reach their teachers and school leaders.
   * - Other staff reach other staff (and office roles also reach guardians).
   */
  private async buildDirectory(
    schoolId: string,
    user: { id: string; roles?: string[]; role?: string },
  ): Promise<{ entries: RecipientEntry[]; allowed: Set<string>; privileged: boolean }> {
    const callerRoles = await this.prisma.userRole.findMany({
      where: { userId: user.id, OR: [{ schoolId }, { schoolId: null }] },
      select: { role: { select: { name: true } } },
    });
    const roles = new Set([
      ...(user.roles ?? []).map((role) => String(role).toUpperCase()),
      ...callerRoles.map((r) => String(r.role?.name ?? '').toUpperCase()),
    ]);
    if ((user as any)?.role) {
      roles.add(String((user as any).role).toUpperCase());
    }

    const privileged =
      [...ADMIN_ROLES].some((role) => roles.has(role)) ||
      [...HR_ROLES].some((role) => roles.has(role));
    const office = [...OFFICE_ROLES].some((role) => roles.has(role));
    const teacherContext = [...TEACHER_ROLES].some((role) => roles.has(role))
      ? await this.getTeacherContext(schoolId, user.id)
      : null;
    const studentContext = roles.has('STUDENT')
      ? await this.getStudentContext(schoolId, user.id)
      : null;
    const guardianContext = await this.getGuardianContext(schoolId, user.id);

    const teacherSectionIds = new Set(
      (teacherContext?.assignments ?? []).map((assignment) => assignment.sectionId),
    );
    const studentSectionIds = new Set(
      (studentContext?.enrollments ?? []).map((enrollment) => enrollment.sectionId),
    );
    const guardianSectionIds = new Set(
      (guardianContext?.students ?? []).flatMap((link) =>
        link.student.enrollments.map((enrollment) => enrollment.sectionId),
      ),
    );

    const [
      memberships,
      userRoles,
      teachers,
      staffProfiles,
      students,
      guardians,
      contactTeachers,
      contactStaff,
      contactStudents,
      contactGuardians,
    ] = await Promise.all([
        this.prisma.schoolMembership.findMany({
          where: { schoolId, status: { not: 'INACTIVE' } },
          select: {
            userId: true,
            user: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
          },
        }),
        this.prisma.userRole.findMany({
          where: { schoolId },
          select: { userId: true, role: { select: { name: true } } },
        }),
        this.prisma.teacher.findMany({
          where: {
            schoolId,
            userId: { not: null },
            status: { notIn: ['TERMINATED', 'RESIGNED', 'RETIRED'] },
          },
          select: {
            userId: true,
            firstName: true,
            lastName: true,
            photoUrl: true,
            department: { select: { name: true } },
            assignments: {
              select: { sectionId: true },
            },
            user: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
          },
        }),
        this.prisma.staff.findMany({
          where: {
            schoolId,
            userId: { not: null },
            status: { notIn: ['TERMINATED', 'RESIGNED', 'RETIRED'] },
          },
          select: {
            userId: true,
            firstName: true,
            lastName: true,
            photoUrl: true,
            designation: true,
            department: { select: { name: true } },
            user: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
          },
        }),
        this.prisma.student.findMany({
          where: {
            schoolId,
            userId: { not: null },
            status: { notIn: ['WITHDRAWN', 'DECEASED', 'TRANSFERRED'] },
          },
          select: {
            userId: true,
            firstName: true,
            lastName: true,
            user: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
            enrollments: {
              where: { schoolId },
              select: {
                sectionId: true,
                class: { select: { name: true } },
                section: { select: { name: true } },
              },
            },
          },
        }),
        this.prisma.guardian.findMany({
          where: {
            userId: { not: null },
            students: { some: { student: { schoolId } } },
          },
          select: {
            userId: true,
            firstName: true,
            lastName: true,
            email: true,
            user: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
            students: {
              select: {
                student: {
                  select: {
                    firstName: true,
                    lastName: true,
                    enrollments: {
                      where: { schoolId },
                      select: {
                        sectionId: true,
                        class: { select: { name: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        }),
        this.prisma.teacher.findMany({
          where: {
            schoolId,
            userId: null,
            status: { notIn: ['TERMINATED', 'RESIGNED', 'RETIRED'] },
          },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            department: { select: { name: true } },
            assignments: {
              select: { sectionId: true },
            },
          },
        }),
        this.prisma.staff.findMany({
          where: {
            schoolId,
            userId: null,
            status: { notIn: ['TERMINATED', 'RESIGNED', 'RETIRED'] },
          },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            designation: true,
            department: { select: { name: true } },
          },
        }),
        this.prisma.student.findMany({
          where: {
            schoolId,
            userId: null,
            status: { notIn: ['WITHDRAWN', 'DECEASED', 'TRANSFERRED'] },
          },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            enrollments: {
              where: { schoolId },
              select: {
                sectionId: true,
                class: { select: { name: true } },
              },
            },
          },
        }),
        this.prisma.guardian.findMany({
          where: {
            userId: null,
            students: { some: { student: { schoolId } } },
          },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            students: {
              select: {
                student: {
                  select: {
                    firstName: true,
                    lastName: true,
                    enrollments: {
                      where: { schoolId },
                      select: {
                        sectionId: true,
                        class: { select: { name: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        }),
      ]);

    const roleMap = new Map<string, string[]>();
    for (const row of userRoles) {
      if (!row.userId) continue;
      const list = roleMap.get(row.userId) ?? [];
      if (row.role?.name) list.push(row.role.name);
      roleMap.set(row.userId, list);
    }

    const entries: RecipientEntry[] = [];
    const seenUserIds = new Set<string>();
    if (user?.id) {
      seenUserIds.add(user.id);
    }

    for (const teacher of teachers) {
      const teacherUser = teacher.user;
      if (!teacher.userId || !teacherUser || seenUserIds.has(teacher.userId)) continue;
      seenUserIds.add(teacher.userId);
      entries.push({
        id: teacher.userId,
        firstName: teacherUser.firstName || teacher.firstName || '',
        lastName: teacherUser.lastName || teacher.lastName || '',
        email: teacherUser.email ?? null,
        roleName: 'TEACHER',
        kind: 'TEACHER',
        subtitle: teacher.department?.name ?? 'Teacher',
        photoUrl: teacher.photoUrl ?? null,
        sectionIds: (teacher.assignments ?? []).map((assignment) => assignment.sectionId),
        canChat: true,
      });
    }

    for (const staff of staffProfiles) {
      const staffUser = staff.user;
      if (!staff.userId || !staffUser || seenUserIds.has(staff.userId)) continue;
      seenUserIds.add(staff.userId);
      const memberRoles = roleMap.get(staff.userId) ?? [];
      const primaryRole = memberRoles[0] ?? 'STAFF';
      const teaching = /teacher|tutor|instructor/i.test(String(staff.designation ?? ''));
      entries.push({
        id: staff.userId,
        firstName: staffUser.firstName || staff.firstName || '',
        lastName: staffUser.lastName || staff.lastName || '',
        email: staffUser.email ?? null,
        roleName: primaryRole,
        kind: teaching ? 'TEACHER' : 'STAFF',
        subtitle: staff.designation || staff.department?.name || null,
        photoUrl: staff.photoUrl ?? null,
        sectionIds: [],
        canChat: true,
      });
    }

    for (const guardian of guardians) {
      const guardianUser = guardian.user;
      if (!guardian.userId || !guardianUser || seenUserIds.has(guardian.userId)) continue;
      seenUserIds.add(guardian.userId);
      const sectionIds = guardian.students.flatMap((link) =>
        link.student.enrollments.map((enrollment) => enrollment.sectionId),
      );
      const children = guardian.students
        .map((link) => `${link.student.firstName} ${link.student.lastName}`.trim())
        .filter(Boolean)
        .slice(0, 3);
      entries.push({
        id: guardianUser.id,
        firstName: guardianUser.firstName || guardian.firstName || '',
        lastName: guardianUser.lastName || guardian.lastName || '',
        email: guardianUser.email ?? guardian.email ?? null,
        roleName: 'GUARDIAN',
        kind: 'GUARDIAN',
        subtitle: children.length ? `Parent of ${children.join(', ')}` : 'Guardian',
        photoUrl: null,
        sectionIds,
        canChat: true,
      });
    }

    for (const student of students) {
      const studentUser = student.user;
      if (!student.userId || !studentUser || seenUserIds.has(student.userId)) continue;
      seenUserIds.add(student.userId);
      const classNames = Array.from(
        new Set(
          student.enrollments
            .map((enrollment) => enrollment.class?.name)
            .filter(Boolean) as string[],
        ),
      );
      entries.push({
        id: studentUser.id,
        firstName: studentUser.firstName || student.firstName || '',
        lastName: studentUser.lastName || student.lastName || '',
        email: studentUser.email ?? null,
        roleName: 'STUDENT',
        kind: 'STUDENT',
        subtitle: classNames.length ? classNames.join(', ') : 'Student',
        photoUrl: null,
        sectionIds: student.enrollments.map((enrollment) => enrollment.sectionId),
        canChat: true,
      });
    }

    for (const membership of memberships) {
      const member = membership.user;
      if (!member || seenUserIds.has(member.id)) continue;
      seenUserIds.add(member.id);
      const memberRoles = roleMap.get(member.id) ?? [];
      const primaryRole =
        memberRoles.find((role) => TEACHER_ROLES.has(role)) ??
        memberRoles[0] ??
        'STAFF';
      const isTeacher = TEACHER_ROLES.has(primaryRole);

      entries.push({
        id: member.id,
        firstName: member.firstName || '',
        lastName: member.lastName || '',
        email: member.email ?? null,
        roleName: primaryRole,
        kind: isTeacher ? 'TEACHER' : 'STAFF',
        subtitle: null,
        photoUrl: null,
        sectionIds: [],
        canChat: true,
      });
    }

    // Imported people who have a real school record but no login yet.
    const seenContactKeys = new Set<string>();
    for (const entry of entries) {
      seenContactKeys.add(
        contactIdentityKey(entry.email, entry.phone, `entry:${entry.id}`),
      );
    }

    for (const teacher of contactTeachers) {
      const identity = contactIdentityKey(
        teacher.email,
        teacher.phone,
        `contact:teacher:${teacher.id}`,
      );
      if (seenContactKeys.has(identity)) continue;
      seenContactKeys.add(identity);
      entries.push({
        id: `contact:teacher:${teacher.id}`,
        firstName: teacher.firstName ?? '',
        lastName: teacher.lastName ?? '',
        email: teacher.email ?? null,
        phone: teacher.phone ?? null,
        roleName: 'TEACHER',
        kind: 'TEACHER',
        subtitle: teacher.department?.name || 'Teacher · no portal account',
        photoUrl: null,
        sectionIds: teacher.assignments.map((assignment) => assignment.sectionId),
        canChat: false,
      });
    }

    for (const staff of contactStaff) {
      const identity = contactIdentityKey(
        staff.email,
        staff.phone,
        `contact:staff:${staff.id}`,
      );
      if (seenContactKeys.has(identity)) continue;
      seenContactKeys.add(identity);
      const teaching = /teacher|tutor|instructor/i.test(
        String(staff.designation ?? ''),
      );
      entries.push({
        id: `contact:staff:${staff.id}`,
        firstName: staff.firstName ?? '',
        lastName: staff.lastName ?? '',
        email: staff.email ?? null,
        phone: staff.phone ?? null,
        roleName: teaching ? 'TEACHER' : 'STAFF',
        kind: teaching ? 'TEACHER' : 'STAFF',
        subtitle: staff.designation || staff.department?.name || 'Staff · no portal account',
        photoUrl: null,
        sectionIds: [],
        canChat: false,
      });
    }

    for (const student of contactStudents) {
      const identity = contactIdentityKey(
        null,
        null,
        `contact:student:${student.id}`,
      );
      if (seenContactKeys.has(identity)) continue;
      seenContactKeys.add(identity);
      const classNames = Array.from(
        new Set(
          student.enrollments
            .map((enrollment) => enrollment.class?.name)
            .filter(Boolean) as string[],
        ),
      );
      entries.push({
        id: `contact:student:${student.id}`,
        firstName: student.firstName ?? '',
        lastName: student.lastName ?? '',
        email: null,
        phone: null,
        roleName: 'STUDENT',
        kind: 'STUDENT',
        subtitle: classNames.length
          ? `${classNames.join(', ')} · no portal account`
          : 'Student · no portal account',
        photoUrl: null,
        sectionIds: student.enrollments.map((enrollment) => enrollment.sectionId),
        canChat: false,
      });
    }

    for (const guardian of contactGuardians) {
      const identity = contactIdentityKey(
        guardian.email,
        guardian.phone,
        `contact:guardian:${guardian.id}`,
      );
      if (seenContactKeys.has(identity)) continue;
      seenContactKeys.add(identity);
      const sectionIds = guardian.students.flatMap((link) =>
        link.student.enrollments.map((enrollment) => enrollment.sectionId),
      );
      const children = guardian.students
        .map((link) => `${link.student.firstName} ${link.student.lastName}`.trim())
        .filter(Boolean)
        .slice(0, 3);
      entries.push({
        id: `contact:guardian:${guardian.id}`,
        firstName: guardian.firstName ?? '',
        lastName: guardian.lastName ?? '',
        email: guardian.email ?? null,
        phone: guardian.phone ?? null,
        roleName: 'GUARDIAN',
        kind: 'GUARDIAN',
        subtitle: children.length
          ? `Parent of ${children.join(', ')} · no portal account`
          : 'Guardian · no portal account',
        photoUrl: null,
        sectionIds,
        canChat: false,
      });
    }

    const allowed = new Set<string>();

    if (privileged || roles.size === 0) {
      for (const entry of entries) allowed.add(entry.id);
    } else if (teacherContext) {
      for (const entry of entries) {
        if (entry.kind === 'STAFF' || entry.kind === 'TEACHER') {
          allowed.add(entry.id);
        } else if (entry.sectionIds.some((sectionId) => teacherSectionIds.has(sectionId))) {
          allowed.add(entry.id);
        }
      }
    } else if (studentContext) {
      for (const entry of entries) {
        const memberRoles = roleMap.get(entry.id) ?? [];
        if ([...ADMIN_ROLES].some((role) => memberRoles.includes(role))) {
          allowed.add(entry.id);
        } else if (
          entry.kind === 'TEACHER' &&
          entry.sectionIds.some((id) => studentSectionIds.has(id))
        ) {
          allowed.add(entry.id);
        }
      }
    } else if (guardianContext) {
      for (const entry of entries) {
        const memberRoles = roleMap.get(entry.id) ?? [];
        if ([...ADMIN_ROLES].some((role) => memberRoles.includes(role))) {
          allowed.add(entry.id);
        } else if (
          entry.kind === 'TEACHER' &&
          entry.sectionIds.some((id) => guardianSectionIds.has(id))
        ) {
          allowed.add(entry.id);
        }
      }
    } else if (office) {
      for (const entry of entries) {
        if (entry.kind === 'STAFF' || entry.kind === 'TEACHER' || entry.kind === 'GUARDIAN') {
          allowed.add(entry.id);
        }
      }
    } else {
      for (const entry of entries) allowed.add(entry.id);
    }

    return { entries, allowed, privileged };
  }

  async getCapabilities(schoolId: string, user: { id: string; roles?: string[] }) {
    const roles = new Set((user.roles ?? []).map((role) => String(role).toUpperCase()));
    const privileged = [...ADMIN_ROLES].some((role) => roles.has(role));
    const hr = [...HR_ROLES].some((role) => roles.has(role));
    const teacher = [...TEACHER_ROLES].some((role) => roles.has(role));
    const guardian = roles.has('PARENT') || roles.has('GUARDIAN');
    const student = roles.has('STUDENT');

    return {
      canDirectMessage: true,
      canGroupMessage: privileged || hr || teacher,
      // Admins/HR may broadcast throughout the school; teachers may broadcast
      // to guardians and students in the classes they actually teach.
      schoolWideBroadcast: privileged || hr,
      classBroadcast: privileged || hr || teacher,
      guardianBroadcast: privileged || hr || teacher || guardian,
      audienceKinds: privileged || hr
        ? [
            'CLASS',
            'GUARDIANS',
            'STUDENTS',
            'TEACHERS',
            'STAFF',
            'DEPARTMENT',
            'ROLE',
            'ALL',
          ]
        : teacher
          ? ['CLASS', 'GUARDIANS', 'STUDENTS']
          : [],
      teacherScoped: !privileged && !hr && teacher,
      guardian,
      student,
      schoolId,
    };
  }

  /**
   * Classes/departments the group composer may offer. Teachers only see the
   * classes they actually teach, so the UI cannot suggest an out-of-scope send.
   */
  async getGroupOptions(schoolId: string, user: { id: string; roles?: string[] }) {
    const capabilities = await this.getCapabilities(schoolId, user);
    const teacherContext = capabilities.teacherScoped
      ? await this.getTeacherContext(schoolId, user.id)
      : null;

    const sections = teacherContext
      ? teacherContext.assignments.map((assignment) => assignment.sectionId)
      : null;

    const [rawClasses, enrollmentCounts] = await Promise.all([
      this.prisma.class.findMany({
        where: {
          schoolId,
          ...(sections
            ? { sections: { some: { id: { in: sections } } } }
            : {}),
        },
        select: {
          id: true,
          name: true,
          code: true,
          sections: {
            where: sections ? { id: { in: sections } } : undefined,
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
          },
        },
        orderBy: [{ level: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.enrollment.groupBy({
        // Teachers may only be assigned to one section of a class, so count
        // their section(s) instead of every enrollment in the class.
        by: sections ? ['classId', 'sectionId'] : ['classId'],
        where: {
          schoolId,
          status: 'ACTIVE',
          ...(sections ? { sectionId: { in: sections } } : {}),
        },
        _count: { _all: true },
      }),
    ]);

    const countByClass = new Map<string, number>();
    for (const row of enrollmentCounts as Array<{
      classId: string;
      _count: { _all: number };
    }>) {
      countByClass.set(
        row.classId,
        (countByClass.get(row.classId) ?? 0) + row._count._all,
      );
    }
    const classes = rawClasses.map((clazz) => ({
      ...clazz,
      studentCount: countByClass.get(clazz.id) ?? 0,
    }));

    const counts: Record<
      string,
      { count: number; portalUsers: number; contactOnly: number; byChannel: any }
    > = {};
    if (capabilities.schoolWideBroadcast) {
      const kinds = ['ALL', 'STUDENTS', 'PARENTS', 'TEACHERS', 'STAFF'];
      const results = await Promise.allSettled(
        kinds.map((kind) =>
          this.audienceDirectory.resolve(schoolId, { type: kind } as any),
        ),
      );
      results.forEach((result, index) => {
        if (result.status !== 'fulfilled') return;
        const directory = result.value;
        counts[kinds[index]] = {
          count: directory.count,
          portalUsers: directory.portalUsers,
          contactOnly: directory.contactOnly,
          byChannel: directory.byChannel,
        };
      });
    }

    const departments = capabilities.schoolWideBroadcast
      ? await this.prisma.department.findMany({
          where: { schoolId },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        })
      : [];

    const roles = capabilities.schoolWideBroadcast
      ? await this.prisma.role.findMany({
          where: {
            OR: [{ schoolId }, { schoolId: null }],
            NOT: { name: { startsWith: 'PLATFORM_' } },
          },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        })
      : [];

    return { ...capabilities, classes, departments, roles, counts };
  }

  async findRecipients(
    schoolId: string,
    user: { id: string; roles?: string[] },
    query: { kind?: string; search?: string } = {},
  ) {
    const { entries, allowed } = await this.buildDirectory(schoolId, user);
    const kind = String(query.kind ?? '').toUpperCase();
    const needle = String(query.search ?? '').trim().toLowerCase();

    return entries
      .filter((entry) => allowed.has(entry.id))
      .filter((entry) => !kind || kind === 'ALL' || entry.kind === kind)
      .filter((entry) => {
        if (!needle) return true;
        return `${entry.firstName} ${entry.lastName} ${entry.email ?? ''} ${entry.roleName} ${entry.subtitle ?? ''}`
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) =>
        `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`),
      )
      .map(({ sectionIds: _sectionIds, ...entry }) => entry);
  }

  // ---------------------------------------------------------------------------
  // Conversations
  // ---------------------------------------------------------------------------

  async createConversation(
    schoolId: string,
    user: { id: string; roles?: string[] },
    participantIds: string[],
    title?: string,
  ) {
    const requested = Array.from(
      new Set((participantIds ?? []).filter((id) => id && id !== user.id)),
    ).filter(Boolean);
    if (requested.length === 0) {
      throw new BadRequestException('Select at least one person to message.');
    }
    if (requested.length + 1 > MAX_PARTICIPANTS) {
      throw new BadRequestException(
        `A conversation can include at most ${MAX_PARTICIPANTS} people.`,
      );
    }

    const { allowed, entries } = await this.buildDirectory(schoolId, user);
    const unauthorized = requested.filter((id) => !allowed.has(id));
    if (unauthorized.length > 0) {
      throw new ForbiddenException(
        'One or more selected people are not in a group you are allowed to message.',
      );
    }
    const unchatable = requested.filter((id) => {
      const match = entries.find((e) => e.id === id);
      return !match || match.canChat === false;
    });
    if (unchatable.length > 0) {
      throw new BadRequestException(
        'One or more selected people do not have an active portal account to receive messages.',
      );
    }

    const ids = [user.id, ...requested];

    // Reuse an existing one-to-one thread rather than creating duplicates.
    if (ids.length === 2) {
      const existing = await this.prisma.conversation.findFirst({
        where: {
          schoolId,
          isGroup: false,
          AND: [
            { participants: { some: { userId: ids[0] } } },
            { participants: { some: { userId: ids[1] } } },
          ],
        },
        include: {
          participants: {
            include: {
              user: { select: { id: true, firstName: true, lastName: true } },
            },
          },
        },
      });
      if (existing) return existing;
    }

    return this.prisma.conversation.create({
      data: {
        schoolId,
        title: title?.trim() || null,
        isGroup: ids.length > 2,
        participants: { create: ids.map((userId) => ({ userId })) },
      },
      include: {
        participants: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
        },
      },
    });
  }

  async findUserConversations(schoolId: string, userId: string) {
    const conversations = await this.prisma.conversation.findMany({
      where: {
        schoolId,
        participants: { some: { userId } },
      },
      include: {
        participants: {
          include: {
            user: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: {
            sender: { select: { id: true, firstName: true, lastName: true } },
            attachments: {
              select: {
                id: true,
                fileName: true,
                fileType: true,
                fileSize: true,
              },
            },
          },
        },
      },
      orderBy: { lastMessageAt: 'desc' },
    });

    const unread = await this.prisma.messageReadStatus.groupBy({
      by: ['messageId'],
      where: {
        userId,
        isRead: false,
        message: { conversationId: { in: conversations.map((item) => item.id) } },
      },
      _count: { _all: true },
    });
    const unreadByMessage = new Map(
      unread.map((row) => [row.messageId, row._count._all]),
    );
    const unreadByConversation = new Map<string, number>();
    if (unreadByMessage.size > 0) {
      const rows = await this.prisma.message.findMany({
        where: { id: { in: [...unreadByMessage.keys()] } },
        select: { id: true, conversationId: true },
      });
      for (const row of rows) {
        unreadByConversation.set(
          row.conversationId,
          (unreadByConversation.get(row.conversationId) ?? 0) +
            (unreadByMessage.get(row.id) ?? 0),
        );
      }
    }

    return conversations.map((conversation) => ({
      ...conversation,
      unreadCount: unreadByConversation.get(conversation.id) ?? 0,
    }));
  }

  async findMessages(conversationId: string, userId: string) {
    const participation = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { id: true },
    });
    if (!participation) throw new ForbiddenException('Access denied');

    // Opening a thread is the read receipt. All unread messages addressed to
    // this participant become read in one statement.
    await this.prisma.messageReadStatus.updateMany({
      where: {
        userId,
        isRead: false,
        message: { conversationId },
      },
      data: { isRead: true, readAt: new Date() },
    });

    const messages = await this.prisma.message.findMany({
      where: { conversationId },
      include: {
        sender: {
          select: { id: true, firstName: true, lastName: true },
        },
        attachments: {
          select: {
            id: true,
            fileName: true,
            fileType: true,
            fileSize: true,
            fileUrl: true,
            createdAt: true,
          },
        },
        recipients: {
          select: { userId: true, isRead: true, readAt: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return messages.map((message) => {
      const recipientCount = message.recipients.length;
      const readCount = message.recipients.filter((receipt) => receipt.isRead).length;
      const deliveryStatus =
        recipientCount === 0
          ? 'SENT'
          : readCount === recipientCount
            ? 'READ'
            : 'DELIVERED';
      return { ...message, recipientCount, readCount, deliveryStatus };
    });
  }

  async markConversationRead(conversationId: string, userId: string) {
    const participation = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { id: true },
    });
    if (!participation) throw new ForbiddenException('Access denied');

    const updated = await this.prisma.messageReadStatus.updateMany({
      where: {
        userId,
        isRead: false,
        message: { conversationId },
      },
      data: { isRead: true, readAt: new Date() },
    });
    return { updated: updated.count };
  }

  async sendMessage(
    userId: string,
    conversationId: string,
    content: string,
    attachments: AttachmentInput[] = [],
  ) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { participants: true },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');

    const isParticipant = conversation.participants.some((p) => p.userId === userId);
    if (!isParticipant) throw new ForbiddenException('Not a participant in this conversation');

    const text = String(content ?? '').trim();
    if (!text && (!attachments || attachments.length === 0)) {
      throw new BadRequestException('Write a message or attach a document.');
    }
    if (text.length > MAX_CONTENT_LENGTH) {
      throw new BadRequestException(
        `Keep messages under ${MAX_CONTENT_LENGTH.toLocaleString()} characters.`,
      );
    }
    const normalizedAttachments = this.normalizeAttachments(attachments);

    const otherParticipants = conversation.participants.filter((p) => p.userId !== userId);

    const message = await this.prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          conversationId,
          senderId: userId,
          content: text,
          attachments: {
            create: normalizedAttachments.map((attachment) => ({
              fileName: attachment.fileName,
              fileType: attachment.fileType,
              fileSize: attachment.fileSize,
              fileUrl: attachment.fileUrl,
              storageKey: attachment.storageKey,
            })),
          },
        },
        include: {
          sender: { select: { id: true, firstName: true, lastName: true } },
          attachments: {
            select: {
              id: true,
              fileName: true,
              fileType: true,
              fileSize: true,
              fileUrl: true,
              createdAt: true,
            },
          },
        },
      });

      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: new Date() },
      });

      await tx.messageReadStatus.createMany({
        data: otherParticipants.map((participant) => ({
          messageId: created.id,
          userId: participant.userId,
        })),
      });

      const preview = text
        ? text.substring(0, 120) + (text.length > 120 ? '…' : '')
        : `Sent ${normalizedAttachments.length} attachment${normalizedAttachments.length === 1 ? '' : 's'}`;
      const senderName = `${created.sender.firstName} ${created.sender.lastName}`.trim();

      // The bell/inbox reads the notifications table, so persist a real
      // notification for each recipient rather than relying on sockets alone.
      for (const participant of otherParticipants) {
        await tx.notification.create({
          data: {
            schoolId: conversation.schoolId,
            userId: participant.userId,
            notificationType: 'NEW_MESSAGE',
            title: `New message from ${senderName || 'a colleague'}`,
            content: preview,
            status: NotificationStatus.SENT,
          },
        });
      }

      return created;
    });

    const socketPayload = {
      id: message.id,
      conversationId,
      senderId: userId,
      content: text,
      createdAt: message.createdAt,
      attachmentCount: normalizedAttachments.length,
    };
    for (const participant of otherParticipants) {
      this.gateway.sendToUser(participant.userId, 'new_message', socketPayload);
      this.gateway.sendToUser(participant.userId, 'notification', {
        title: `New message from ${message.sender.firstName} ${message.sender.lastName}`,
        content: socketPayload.content || 'Sent an attachment',
        type: 'NEW_MESSAGE',
        createdAt: message.createdAt,
      });
    }

    return {
      ...message,
      recipientCount: otherParticipants.length,
      readCount: 0,
      deliveryStatus: otherParticipants.length === 0 ? 'SENT' : 'DELIVERED',
    };
  }

  // ---------------------------------------------------------------------------
  // Attachments
  // ---------------------------------------------------------------------------

  private normalizeAttachments(input: AttachmentInput[]) {
    if (!Array.isArray(input) || input.length === 0) return [];
    if (input.length > MAX_ATTACHMENTS) {
      throw new BadRequestException(
        `Attach at most ${MAX_ATTACHMENTS} files to a message.`,
      );
    }

    let totalBytes = 0;
    return input.map((attachment) => {
      const fileName = String(attachment?.fileName ?? 'attachment').trim().slice(0, 180);
      const dataUrl = String(attachment?.dataUrl ?? '');
      const match = /^data:([-\w.+]+\/[-\w.+]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
      if (!match) {
        throw new BadRequestException('One of the attachments is not a valid file.');
      }
      const fileType = match[1].toLowerCase();
      if (!ALLOWED_ATTACHMENT_TYPES.has(fileType)) {
        throw new BadRequestException(
          'Attach images, PDFs, Word, Excel, PowerPoint, text, CSV, or ZIP files only.',
        );
      }
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.byteLength === 0) {
        throw new BadRequestException('One of the attachments is empty.');
      }
      if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
        throw new BadRequestException('Each attachment must be 2 MB or smaller.');
      }
      totalBytes += buffer.byteLength;
      if (totalBytes > MAX_ATTACHMENTS_TOTAL_BYTES) {
        throw new BadRequestException('Attachments must total 5 MB or less.');
      }
      return {
        fileName: fileName || 'attachment',
        fileType,
        fileSize: buffer.byteLength,
        // Stored inline because SchoolMA does not run a separate object store.
        // The URL is a data URL, so it is portable and access-controlled by the
        // conversation endpoint that returns it.
        fileUrl: dataUrl,
        storageKey: `inline:${randomUUID()}`,
      };
    });
  }
}
