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
  roleName: string;
  kind: RecipientKind;
  subtitle: string | null;
  photoUrl: string | null;
  sectionIds: string[];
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
    user: { id: string; roles?: string[] },
  ): Promise<{ entries: RecipientEntry[]; allowed: Set<string>; privileged: boolean }> {
    const roles = new Set(
      (user.roles ?? []).map((role) => String(role).toUpperCase()),
    );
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

    const [memberships, userRoles, teachers, staffProfiles, students, guardians] =
      await Promise.all([
        this.prisma.schoolMembership.findMany({
          where: { schoolId, status: 'ACTIVE' },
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
          where: { schoolId, userId: { not: null }, status: 'ACTIVE' },
          select: {
            userId: true,
            firstName: true,
            lastName: true,
            photoUrl: true,
            department: { select: { name: true } },
            assignments: {
              where: { status: 'ACTIVE' },
              select: { sectionId: true },
            },
          },
        }),
        this.prisma.staff.findMany({
          where: { schoolId, userId: { not: null }, status: 'ACTIVE' },
          select: {
            userId: true,
            firstName: true,
            lastName: true,
            photoUrl: true,
            designation: true,
            department: { select: { name: true } },
          },
        }),
        this.prisma.student.findMany({
          where: { schoolId, userId: { not: null }, status: 'ACTIVE' },
          select: {
            userId: true,
            firstName: true,
            lastName: true,
            user: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
            enrollments: {
              where: { schoolId, status: 'ACTIVE' },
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
                      where: { schoolId, status: 'ACTIVE' },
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

    const teacherMap = new Map(
      teachers.filter((teacher) => teacher.userId).map((teacher) => [teacher.userId!, teacher]),
    );
    const staffMap = new Map(
      staffProfiles.filter((staff) => staff.userId).map((staff) => [staff.userId!, staff]),
    );
    const studentMap = new Map(
      students.filter((student) => student.userId).map((student) => [student.userId!, student]),
    );
    const guardianMap = new Map(
      guardians.filter((guardian) => guardian.userId).map((guardian) => [guardian.userId!, guardian]),
    );

    const entries: RecipientEntry[] = [];

    for (const membership of memberships) {
      const member = membership.user;
      if (!member || member.id === user.id) continue;
      if (studentMap.has(member.id) || guardianMap.has(member.id)) continue;

      const teacher = teacherMap.get(member.id);
      const staff = staffMap.get(member.id);
      const memberRoles = roleMap.get(member.id) ?? [];
      const primaryRole =
        memberRoles.find((role) => TEACHER_ROLES.has(role)) ??
        memberRoles[0] ??
        (teacher ? 'TEACHER' : 'STAFF');

      entries.push({
        id: member.id,
        firstName: member.firstName || teacher?.firstName || staff?.firstName || '',
        lastName: member.lastName || teacher?.lastName || staff?.lastName || '',
        email: member.email ?? null,
        roleName: primaryRole,
        kind: teacher || TEACHER_ROLES.has(primaryRole) ? 'TEACHER' : 'STAFF',
        subtitle:
          teacher?.department?.name ??
          staff?.department?.name ??
          staff?.designation ??
          null,
        photoUrl: teacher?.photoUrl ?? staff?.photoUrl ?? null,
        sectionIds: (teacher?.assignments ?? []).map((assignment) => assignment.sectionId),
      });
    }

    for (const guardian of guardians) {
      const guardianUser = guardian.user;
      if (!guardianUser || guardianUser.id === user.id) continue;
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
      });
    }

    for (const student of students) {
      const studentUser = student.user;
      if (!studentUser || studentUser.id === user.id) continue;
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
      });
    }

    const allowed = new Set<string>();

    if (privileged) {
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
      for (const entry of entries) {
        if (entry.kind === 'STAFF' || entry.kind === 'TEACHER') allowed.add(entry.id);
      }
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

    const classes = await this.prisma.class.findMany({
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
    });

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

    return { ...capabilities, classes, departments, roles };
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

    const { allowed } = await this.buildDirectory(schoolId, user);
    const unauthorized = requested.filter((id) => !allowed.has(id));
    if (unauthorized.length > 0) {
      throw new ForbiddenException(
        'One or more selected people are not in a group you are allowed to message.',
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
