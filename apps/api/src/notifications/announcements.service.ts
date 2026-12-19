import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  AnnouncementStatus,
  AudienceType,
  NotificationPriority,
  NotificationStatus,
  CommunicationChannel,
} from '@prisma/client';
import { EmailProvider } from '../communication/providers/email.provider';
import { SmsProvider } from '../communication/providers/sms.provider';
import { randomUUID } from 'crypto';
import { SmsService } from '../sms/sms.service';
import { smsSegmentCount } from '../common/utils/sms-segments';

interface AnnouncementInput {
  title?: string;
  content?: string;
  priority?: NotificationPriority;
  status?: AnnouncementStatus;
  publishAt?: string | Date | null;
  expiresAt?: string | Date | null;
  audienceType?: AudienceType;
  audienceTypes?: AudienceType[];
  classId?: string | null;
  sectionId?: string | null;
  roleId?: string | null;
  studentId?: string | null;
}

@Injectable()
export class AnnouncementsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnnouncementsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private prisma: PrismaService,
    private emailProvider: EmailProvider,
    private smsProvider: SmsProvider,
    private smsService: SmsService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      this.processDueAnnouncements().catch((error) =>
        this.logger.warn(`Announcement scheduler failed: ${error?.message || error}`),
      );
    }, 60_000);
    this.timer.unref?.();
    this.processDueAnnouncements().catch(() => undefined);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async processDueAnnouncements() {
    const now = new Date();

    const due = await this.prisma.announcement.findMany({
      where: { status: AnnouncementStatus.SCHEDULED, publishAt: { lte: now } },
      take: 50,
    });

    for (const scheduled of due) {
      const claimed = await this.prisma.announcement.updateMany({
        where: { id: scheduled.id, status: AnnouncementStatus.SCHEDULED },
        data: { status: AnnouncementStatus.PUBLISHED },
      });
      if (claimed.count === 0) continue;

      const announcement = await this.prisma.announcement.findUnique({
        where: { id: scheduled.id },
        include: { audiences: true },
      });
      if (announcement) await this.triggerNotifications(announcement);
    }

    await this.prisma.announcement.updateMany({
      where: { status: AnnouncementStatus.PUBLISHED, expiresAt: { lte: now } },
      data: { status: AnnouncementStatus.EXPIRED },
    });
  }

  async create(schoolId: string, authorId: string, dto: AnnouncementInput) {
    const title = String(dto?.title || '').trim();
    const content = String(dto?.content || '').trim();
    if (!title) throw new BadRequestException('Announcement title is required.');
    if (!content) throw new BadRequestException('Announcement content is required.');

    const publishAt = this.toDate(dto.publishAt);
    const expiresAt = this.toDate(dto.expiresAt);
    if (publishAt && expiresAt && expiresAt <= publishAt) {
      throw new BadRequestException('Expiry must be after the publish date.');
    }

    let status = dto.status || AnnouncementStatus.DRAFT;
    if (status === AnnouncementStatus.SCHEDULED) {
      if (!publishAt) {
        throw new BadRequestException('Choose a publish date for a scheduled announcement.');
      }
      if (publishAt <= new Date()) {
        status = AnnouncementStatus.PUBLISHED;
      }
    } else if (status === AnnouncementStatus.PUBLISHED && publishAt && publishAt > new Date()) {
      status = AnnouncementStatus.SCHEDULED;
    }
    if (expiresAt && expiresAt <= new Date() && status !== AnnouncementStatus.DRAFT) {
      throw new BadRequestException('Expiry must be in the future.');
    }

    const audienceTypes = this.resolveAudienceTypes(dto);
    if (audienceTypes.length === 0) {
      throw new BadRequestException('Select at least one audience.');
    }
    await this.assertAudienceTargets(schoolId, audienceTypes, dto);

    const announcement = await this.prisma.announcement.create({
      data: {
        schoolId,
        authorId,
        title,
        content,
        priority: dto.priority || NotificationPriority.NORMAL,
        status,
        publishAt: status === AnnouncementStatus.PUBLISHED ? new Date() : publishAt,
        expiresAt,
        audiences: {
          create: audienceTypes.map((audienceType) => ({
            audienceType,
            classId: audienceType === AudienceType.CLASS ? dto.classId || null : null,
            sectionId: audienceType === AudienceType.SECTION ? dto.sectionId || null : null,
            roleId: audienceType === AudienceType.ROLE ? dto.roleId || null : null,
            studentId: audienceType === AudienceType.SECTION ? dto.studentId || null : null,
          })),
        },
      },
      include: { author: { select: { id: true, firstName: true, lastName: true, email: true } }, audiences: true },
    });

    if (announcement.status === AnnouncementStatus.PUBLISHED) {
      await this.triggerNotifications(announcement);
    }

    return announcement;
  }

  async findAll(
    schoolId: string,
    audienceType?: AudienceType,
    status?: AnnouncementStatus,
    viewer?: { userId: string; roles: string[] },
  ) {
    const where: any = {
      schoolId,
      ...(status ? { status } : {}),
      ...(audienceType ? { audiences: { some: { audienceType } } } : {}),
    };

    if (viewer) {
      // Non-managers must only receive announcements addressed to them. Without
      // this, any authenticated school member (a student included) could read
      // staff-, parent- and other-class-targeted announcements.
      const roles = viewer.roles;
      const audienceTypes: AudienceType[] = [AudienceType.ALL];
      if (roles.some((r) => ['TEACHER', 'ACADEMIC_COORDINATOR', 'INSTRUCTOR'].includes(r))) {
        audienceTypes.push(AudienceType.TEACHERS, AudienceType.STAFF);
      }
      if (roles.some((r) => ['STAFF', 'HR', 'HR_OFFICER', 'ACCOUNTANT', 'RECEPTIONIST', 'LIBRARIAN', 'FINANCE'].includes(r))) {
        audienceTypes.push(AudienceType.STAFF);
      }
      if (roles.some((r) => ['PARENT', 'GUARDIAN'].includes(r))) {
        audienceTypes.push(AudienceType.PARENTS);
      }
      if (roles.includes('STUDENT')) {
        audienceTypes.push(AudienceType.STUDENTS);
      }

      const student = roles.includes('STUDENT')
        ? await this.prisma.student.findFirst({
            where: { userId: viewer.userId, schoolId },
            select: {
              id: true,
              enrollments: {
                where: { status: 'ACTIVE', schoolId },
                select: { classId: true, sectionId: true },
                take: 1,
                orderBy: { createdAt: 'desc' },
              },
            },
          })
        : null;
      const enrollment = student?.enrollments?.[0];

      const studentIds = new Set<string>();
      const classIds = new Set<string>();
      const sectionIds = new Set<string>();
      if (student) {
        studentIds.add(student.id);
        if (enrollment?.classId) classIds.add(enrollment.classId);
        if (enrollment?.sectionId) sectionIds.add(enrollment.sectionId);
      }

      if (roles.some((r) => ['PARENT', 'GUARDIAN'].includes(r))) {
        const guardianLinks = await this.prisma.studentGuardian.findMany({
          where: {
            guardian: { userId: viewer.userId },
            student: { schoolId, status: 'ACTIVE' },
          },
          select: {
            studentId: true,
            student: {
              select: {
                enrollments: {
                  where: { schoolId, status: 'ACTIVE' },
                  select: { classId: true, sectionId: true },
                },
              },
            },
          },
        });
        for (const link of guardianLinks) {
          studentIds.add(link.studentId);
          for (const e of link.student?.enrollments ?? []) {
            if (e.classId) classIds.add(e.classId);
            if (e.sectionId) sectionIds.add(e.sectionId);
          }
        }
      }

      if (roles.some((r) => ['TEACHER', 'ACADEMIC_COORDINATOR', 'INSTRUCTOR'].includes(r))) {
        const teacher = await this.prisma.teacher.findFirst({
          where: { schoolId, userId: viewer.userId },
          select: {
            assignments: {
              where: { status: 'ACTIVE' },
              select: { sectionId: true, section: { select: { classId: true } } },
            },
          },
        });
        for (const assignment of teacher?.assignments ?? []) {
          if (assignment.section?.classId) classIds.add(assignment.section.classId);
          if (assignment.sectionId) sectionIds.add(assignment.sectionId);
        }
      }

      const now = new Date();
      // Non-managers can only ever see published announcements, even if a
      // caller passes a different status filter.
      where.status = AnnouncementStatus.PUBLISHED;
      where.AND = [
        { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
        { OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] },
        ...(audienceType ? [{ audiences: { some: { audienceType } } }] : []),
      ];
      where.audiences = {
        some: {
          OR: [
            { audienceType: { in: audienceTypes } },
            { userId: viewer.userId },
            { role: { name: { in: roles } } },
            ...(studentIds.size ? [{ studentId: { in: Array.from(studentIds) } }] : []),
            ...(classIds.size ? [{ classId: { in: Array.from(classIds) } }] : []),
            ...(sectionIds.size ? [{ sectionId: { in: Array.from(sectionIds) } }] : []),
          ],
        },
      };
    }

    return this.prisma.announcement.findMany({
      where,
      include: {
        author: { select: { id: true, firstName: true, lastName: true, email: true } },
        audiences: true,
        _count: { select: { notifications: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async update(schoolId: string, id: string, dto: AnnouncementInput) {
    const existing = await this.prisma.announcement.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Announcement not found');
    if (existing.status === AnnouncementStatus.PUBLISHED) {
      throw new BadRequestException('Published announcements cannot be edited. Cancel and create a new announcement instead.');
    }

    const data: any = {};
    if (dto.title !== undefined) {
      const title = String(dto.title).trim();
      if (!title) throw new BadRequestException('Announcement title is required.');
      data.title = title;
    }
    if (dto.content !== undefined) {
      const content = String(dto.content).trim();
      if (!content) throw new BadRequestException('Announcement content is required.');
      data.content = content;
    }
    if (dto.priority !== undefined) data.priority = dto.priority;
    if (dto.publishAt !== undefined) data.publishAt = this.toDate(dto.publishAt);
    if (dto.expiresAt !== undefined) data.expiresAt = this.toDate(dto.expiresAt);

    if (dto.audienceTypes || dto.audienceType) {
      const audienceTypes = this.resolveAudienceTypes(dto);
      if (audienceTypes.length === 0) {
        throw new BadRequestException('Select at least one audience.');
      }
      await this.assertAudienceTargets(schoolId, audienceTypes, dto);
      await this.prisma.announcementAudience.deleteMany({ where: { announcementId: id } });
      data.audiences = {
        create: audienceTypes.map((audienceType) => ({
          audienceType,
          classId: audienceType === AudienceType.CLASS ? dto.classId || null : null,
          sectionId: audienceType === AudienceType.SECTION ? dto.sectionId || null : null,
          roleId: audienceType === AudienceType.ROLE ? dto.roleId || null : null,
          studentId: audienceType === AudienceType.SECTION ? dto.studentId || null : null,
        })),
      };
    }

    return this.prisma.announcement.update({
      where: { id },
      data,
      include: { author: { select: { id: true, firstName: true, lastName: true, email: true } }, audiences: true },
    });
  }

  async publish(schoolId: string, id: string) {
    const existing = await this.prisma.announcement.findFirst({
      where: { id, schoolId },
      include: { audiences: true },
    });
    if (!existing) throw new NotFoundException('Announcement not found');
    if (existing.status === AnnouncementStatus.PUBLISHED) {
      throw new BadRequestException('This announcement is already published.');
    }
    if (existing.status === AnnouncementStatus.CANCELLED || existing.status === AnnouncementStatus.EXPIRED) {
      throw new BadRequestException('Cancelled or expired announcements cannot be published.');
    }

    // Conditional transition prevents a manual publish and the scheduled
    // sweeper (or two admins) from both publishing and notifying recipients.
    const claimed = await this.prisma.announcement.updateMany({
      where: {
        id,
        schoolId,
        status: { in: [AnnouncementStatus.DRAFT, AnnouncementStatus.SCHEDULED] },
      },
      data: { status: AnnouncementStatus.PUBLISHED, publishAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('This announcement has already been published or cancelled.');
    }

    const announcement = await this.prisma.announcement.findFirst({
      where: { id, schoolId },
      include: { audiences: true, author: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });
    if (!announcement) throw new NotFoundException('Announcement not found');

    const delivered = await this.triggerNotifications(announcement);
    return { ...announcement, deliveredCount: delivered };
  }

  async resend(schoolId: string, id: string) {
    const announcement = await this.prisma.announcement.findFirst({
      where: { id, schoolId },
      include: { audiences: true, author: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });
    if (!announcement) throw new NotFoundException('Announcement not found');
    if (announcement.status !== AnnouncementStatus.PUBLISHED) {
      throw new BadRequestException('Only published announcements can be resent.');
    }

    const delivered = await this.triggerNotifications(announcement);
    return { ...announcement, deliveredCount: delivered, statusMessage: `Resent to ${delivered} recipient(s).` };
  }

  async cancel(schoolId: string, id: string) {
    const existing = await this.prisma.announcement.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Announcement not found');
    if (existing.status === AnnouncementStatus.CANCELLED) {
      throw new BadRequestException('This announcement is already cancelled.');
    }
    return this.prisma.announcement.update({
      where: { id },
      data: { status: AnnouncementStatus.CANCELLED },
    });
  }

  async remove(schoolId: string, id: string) {
    const existing = await this.prisma.announcement.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Announcement not found');
    if (existing.status === AnnouncementStatus.PUBLISHED) {
      throw new BadRequestException('Published announcements cannot be deleted. Cancel it instead.');
    }
    await this.prisma.notification.deleteMany({ where: { announcementId: id } });
    await this.prisma.announcementAudience.deleteMany({ where: { announcementId: id } });
    await this.prisma.announcement.delete({ where: { id } });
    return { deleted: true };
  }

  /**
   * Validates that class/section/role targets exist and belong to the school
   * before writing an audience row. Without this an admin could post an
   * announcement addressed to another school's class id.
   */
  private async assertAudienceTargets(
    schoolId: string,
    audienceTypes: AudienceType[],
    dto: AnnouncementInput,
  ) {
    if (audienceTypes.includes(AudienceType.CLASS)) {
      if (!dto.classId) {
        throw new BadRequestException('Select the class that should receive this announcement.');
      }
      const clazz = await this.prisma.class.findFirst({
        where: { id: dto.classId, schoolId },
        select: { id: true },
      });
      if (!clazz) throw new BadRequestException('Select a class from this school.');
    }
    if (audienceTypes.includes(AudienceType.SECTION)) {
      if (!dto.sectionId) {
        throw new BadRequestException('Select the section that should receive this announcement.');
      }
      const section = await this.prisma.section.findFirst({
        where: { id: dto.sectionId, class: { schoolId } },
        select: { id: true },
      });
      if (!section) throw new BadRequestException('Select a section from this school.');
    }
    if (audienceTypes.includes(AudienceType.ROLE)) {
      if (!dto.roleId) {
        throw new BadRequestException('Select the role that should receive this announcement.');
      }
      const role = await this.prisma.role.findFirst({
        where: { id: dto.roleId, OR: [{ schoolId }, { schoolId: null }] },
        select: { id: true },
      });
      if (!role) throw new BadRequestException('Select a role from this school.');
    }
  }

  private resolveAudienceTypes(dto: AnnouncementInput): AudienceType[] {
    const raw =
      dto.audienceTypes && Array.isArray(dto.audienceTypes) && dto.audienceTypes.length > 0
        ? dto.audienceTypes
        : dto.audienceType
          ? [dto.audienceType]
          : [];
    const allowed = new Set(Object.values(AudienceType) as string[]);
    return Array.from(new Set(raw.filter((value): value is AudienceType => allowed.has(String(value)))));
  }

  private toDate(value?: string | Date | null): Date | null {
    if (value === undefined || value === null || value === '') return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Invalid date supplied.');
    return date;
  }

  /**
   * Resolve the audience rows to real user ids and guardian contact details,
   * creating in-app notifications and dispatching Email and SMS dispatches.
   * Returns the number of users/contacts notified.
   */
  private async triggerNotifications(announcement: any): Promise<number> {
    const audiences: any[] = Array.isArray(announcement.audiences) ? announcement.audiences : [];
    const userIds = new Set<string>();
    const guardianContacts = new Map<string, { name: string; phone?: string | null; email?: string | null }>();

    const add = (id?: string | null) => {
      if (id) userIds.add(id);
    };

    for (const audience of audiences) {
      switch (audience.audienceType) {
        case AudienceType.ALL: {
          const members = await this.prisma.schoolMembership.findMany({
            where: { schoolId: announcement.schoolId, status: 'ACTIVE' },
            select: { userId: true },
          });
          members.forEach((member) => add(member.userId));

          const allGuardians = await this.prisma.studentGuardian.findMany({
            where: { student: { schoolId: announcement.schoolId, status: 'ACTIVE' } },
            select: { guardian: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } } },
          });
          allGuardians.forEach((link) => {
            if (link.guardian) {
              const g = link.guardian;
              guardianContacts.set(g.id, {
                name: `${g.firstName ?? ''} ${g.lastName ?? ''}`.trim() || 'Guardian',
                phone: g.phone,
                email: g.email,
              });
            }
          });
          break;
        }
        case AudienceType.TEACHERS:
        case AudienceType.STAFF:
        case AudienceType.ROLE: {
          if (audience.audienceType === AudienceType.ROLE && !audience.roleId) {
            // Missing role id used to fall through to an unfiltered query and
            // notify the whole school; skip instead.
            break;
          }
          const roleNames =
            audience.audienceType === AudienceType.TEACHERS
              ? ['TEACHER']
              : audience.audienceType === AudienceType.STAFF
                ? ['SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER', 'ACCOUNTANT', 'LIBRARIAN', 'STAFF', 'HR_MANAGER', 'NURSE', 'RECEPTIONIST']
                : [];
          const assignments = await this.prisma.userRole.findMany({
            where: {
              user: { memberships: { some: { schoolId: announcement.schoolId, status: 'ACTIVE' } } },
              ...(audience.audienceType === AudienceType.ROLE
                ? { roleId: audience.roleId }
                : {
                    role: {
                      name: { in: roleNames },
                      OR: [{ schoolId: announcement.schoolId }, { schoolId: null }],
                    },
                  }),
            },
            select: { userId: true },
          });
          assignments.forEach((assignment) => add(assignment.userId));
          break;
        }
        case AudienceType.STUDENTS: {
          const students = await this.prisma.student.findMany({
            where: { schoolId: announcement.schoolId, status: 'ACTIVE', userId: { not: null } },
            select: { userId: true },
          });
          students.forEach((student) => add(student.userId));
          break;
        }
        case AudienceType.PARENTS: {
          const links = await this.prisma.studentGuardian.findMany({
            where: { student: { schoolId: announcement.schoolId, status: 'ACTIVE' } },
            select: { guardian: { select: { id: true, userId: true, firstName: true, lastName: true, phone: true, email: true } } },
          });
          links.forEach((link) => {
            if (link.guardian) {
              add(link.guardian.userId);
              guardianContacts.set(link.guardian.id, {
                name: `${link.guardian.firstName ?? ''} ${link.guardian.lastName ?? ''}`.trim() || 'Guardian',
                phone: link.guardian.phone,
                email: link.guardian.email,
              });
            }
          });
          break;
        }
        case AudienceType.CLASS:
        case AudienceType.SECTION: {
          if (!audience.classId && !audience.sectionId) break;
          const enrollments = await this.prisma.enrollment.findMany({
            where: {
              schoolId: announcement.schoolId,
              status: 'ACTIVE',
              ...(audience.classId ? { classId: audience.classId } : {}),
              ...(audience.sectionId ? { sectionId: audience.sectionId } : {}),
            },
            select: {
              student: {
                select: {
                  userId: true,
                  guardians: {
                    select: {
                      guardian: { select: { id: true, userId: true, firstName: true, lastName: true, phone: true, email: true } },
                    },
                  },
                },
              },
            },
          });
          for (const enrollment of enrollments) {
            add(enrollment.student?.userId);
            (enrollment.student?.guardians || []).forEach((link) => {
              if (link.guardian) {
                add(link.guardian.userId);
                guardianContacts.set(link.guardian.id, {
                  name: `${link.guardian.firstName ?? ''} ${link.guardian.lastName ?? ''}`.trim() || 'Guardian',
                  phone: link.guardian.phone,
                  email: link.guardian.email,
                });
              }
            });
          }
          break;
        }
        case AudienceType.TRANSPORT_GROUP: {
          const assignments = await this.prisma.transportAssignment.findMany({
            where: { student: { schoolId: announcement.schoolId }, status: 'ACTIVE' },
            select: { student: { select: { userId: true } } },
          });
          assignments.forEach((assignment) => add(assignment.student?.userId));
          break;
        }
        case AudienceType.LIBRARY_MEMBERS: {
          const memberships = await this.prisma.libraryMembership.findMany({
            where: { schoolId: announcement.schoolId, status: 'ACTIVE' },
            select: { userId: true },
          });
          memberships.forEach((membership) => add(membership.userId));
          break;
        }
        default:
          break;
      }
    }

    add(announcement.authorId);

    const activeUsers =
      userIds.size > 0
        ? await this.prisma.user.findMany({
            where: { id: { in: Array.from(userIds) }, isActive: true },
            select: { id: true, email: true, phone: true, firstName: true, lastName: true },
          })
        : [];

    let notifiedCount = 0;

    // 1. In-app notifications & email/SMS for registered users
    for (const user of activeUsers) {
      try {
        const notification = await this.prisma.notification.create({
          data: {
            schoolId: announcement.schoolId,
            userId: user.id,
            notificationType: 'ANNOUNCEMENT',
            announcementId: announcement.id,
            title: announcement.title,
            content: announcement.content,
            priority: announcement.priority || NotificationPriority.NORMAL,
            status: NotificationStatus.SENT,
          },
        });
        notifiedCount += 1;

        // Deliver Email to user if email is present
        if (user.email) {
          try {
            const emailResult = await this.emailProvider.send({
              to: user.email,
              subject: `[Announcement] ${announcement.title}`,
              body: announcement.content,
              schoolId: announcement.schoolId,
            });
            await this.prisma.notificationDelivery.create({
              data: {
                notificationId: notification.id,
                channel: CommunicationChannel.EMAIL,
                status: emailResult.success ? 'SENT' : 'FAILED',
                providerRef: emailResult.reference,
                errorMessage: emailResult.error,
                sentAt: emailResult.success ? new Date() : null,
                failedAt: !emailResult.success ? new Date() : null,
              },
            });
          } catch (e: any) {
            this.logger.error(`Failed email announcement to user ${user.id}: ${e?.message}`);
          }
        }

        // Deliver SMS to user if phone is present (or found on profile)
        const userPhone =
          user.phone ||
          (await (async () => {
            const [st, gu, sf] = await Promise.all([
              this.prisma.student.findFirst({
                where: { userId: user.id },
                select: {
                  guardians: { select: { guardian: { select: { phone: true } } } },
                },
              }),
              this.prisma.guardian.findFirst({ where: { userId: user.id }, select: { phone: true } }),
              this.prisma.staff.findFirst({ where: { userId: user.id }, select: { phone: true } }),
            ]);
            return (
              st?.guardians?.[0]?.guardian?.phone || gu?.phone || sf?.phone || null
            );
          })());

        if (userPhone) {
          try {
            const smsBody = `[Announcement] ${announcement.title}\n${announcement.content}`;
            const smsSegments = smsSegmentCount(smsBody).segments;
            const school = await this.prisma.school.findUnique({
              where: { id: announcement.schoolId },
              select: { smsCreditBalance: true },
            });
            const availableCredits = Number(school?.smsCreditBalance ?? 0);

            if (availableCredits < smsSegments) {
              // Announcements keep publishing; only the SMS leg is refused, and
              // the reason is recorded on the delivery row like every other
              // channel failure.
              await this.prisma.notificationDelivery.create({
                data: {
                  notificationId: notification.id,
                  channel: CommunicationChannel.SMS,
                  status: 'FAILED',
                  errorCode: 'INSUFFICIENT_SMS_CREDITS',
                  errorMessage: `This message needs ${smsSegments} SMS credit${smsSegments === 1 ? '' : 's'}, but the school balance is ${availableCredits}. Purchase SMS credits before sending.`,
                  smsSegments,
                  failedAt: new Date(),
                  attemptCount: 1,
                  lastAttemptAt: new Date(),
                },
              });
            } else {
              const smsResult = await this.smsProvider.send({
                to: userPhone,
                message: smsBody,
                schoolId: announcement.schoolId,
              });
              const delivery = await this.prisma.notificationDelivery.create({
                data: {
                  notificationId: notification.id,
                  channel: CommunicationChannel.SMS,
                  status: smsResult.success ? 'SENT' : 'FAILED',
                  providerRef: smsResult.reference,
                  errorCode: smsResult.code ?? null,
                  errorMessage: smsResult.error,
                  smsSenderId: smsResult.senderId ?? null,
                  smsSegments,
                  sentAt: smsResult.success ? new Date() : null,
                  failedAt: !smsResult.success ? new Date() : null,
                  attemptCount: 1,
                  lastAttemptAt: new Date(),
                },
              });

              // Announcements must not be a way around the SMS credit ledger:
              // a provider-accepted SMS is charged exactly like every other send.
              if (smsResult.success) {
                const charge = await this.smsService.chargeSmsDelivery({
                  schoolId: announcement.schoolId,
                  credits: smsSegments,
                  deliveryId: delivery.id,
                  segments: smsSegments,
                });
                if (!charge.charged) {
                  this.logger.warn(
                    `Announcement SMS ${delivery.id} was accepted by the provider but could not be charged: ${charge.reason}`,
                  );
                }
              }
            }
          } catch (e: any) {
            this.logger.error(`Failed SMS announcement to user ${user.id}: ${e?.message}`);
          }
        }
      } catch (err: any) {
        this.logger.error(`Error notifying user ${user.id} for announcement ${announcement.id}: ${err?.message}`);
      }
    }

    // 2. Deliver Email & SMS for guardian contacts without user accounts
    for (const [guardianId, contact] of guardianContacts.entries()) {
      if (contact.email) {
        try {
          await this.emailProvider.send({
            to: contact.email,
            subject: `[Announcement] ${announcement.title}`,
            body: announcement.content,
            schoolId: announcement.schoolId,
          });
        } catch (e: any) {
          this.logger.error(`Failed email announcement to guardian ${guardianId}: ${e?.message}`);
        }
      }
      if (contact.phone) {
        try {
          const smsBody = `[Announcement] ${announcement.title}\n${announcement.content}`;
          const smsSegments = smsSegmentCount(smsBody).segments;
          const school = await this.prisma.school.findUnique({
            where: { id: announcement.schoolId },
            select: { smsCreditBalance: true },
          });
          const availableCredits = Number(school?.smsCreditBalance ?? 0);
          if (availableCredits < smsSegments) {
            this.logger.warn(
              `Skipped guardian SMS for announcement ${announcement.id}: needs ${smsSegments} credit(s), balance ${availableCredits}.`,
            );
            continue;
          }
          const smsResult = await this.smsProvider.send({
            to: contact.phone,
            message: smsBody,
            schoolId: announcement.schoolId,
          });
          if (smsResult.success) {
            const charge = await this.smsService.chargeSmsCredits({
              schoolId: announcement.schoolId,
              credits: smsSegments,
              resourceId: `announcement:${announcement.id}:guardian:${guardianId}:${randomUUID()}`,
              resourceType: 'ANNOUNCEMENT_GUARDIAN_SMS',
              segments: smsSegments,
            });
            if (!charge.charged) {
              this.logger.warn(
                `Guardian announcement SMS to ${guardianId} was accepted by the provider but could not be charged: ${charge.reason}`,
              );
            }
          }
        } catch (e: any) {
          this.logger.error(`Failed SMS announcement to guardian ${guardianId}: ${e?.message}`);
        }
      }
    }

    return notifiedCount;
  }
}
