import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TemplateService } from './template.service';
import { CommunicationGateway } from './gateways/communication.gateway';
import { AudienceConfig } from './audience-resolver.service';
import { AudienceDirectoryService } from './audience-directory.service';
import { GuardianMessagingService } from './guardian-messaging.service';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
  isQueueReady,
  isRedisUnavailableError,
  queueUnavailableError,
} from '../redis/redis-connection';
import { EmailProvider } from './providers/email.provider';
import { SmsProvider } from './providers/sms.provider';
import { SmsService } from '../sms/sms.service';
import { SchoolSmsIdentityService } from '../sms/school-sms-identity.service';
import { smsSegmentCount } from '../common/utils/sms-segments';
import {
  CommunicationChannel,
  NotificationPriority,
  NotificationStatus,
  CommunicationStatus,
  AudienceType,
  AnnouncementStatus,
  DeliveryStatus,
  Prisma,
} from '@prisma/client';

/**
 * Notification types that the Arkesel SMS provider is allowed to send.
 * Kept in sync with the SMS templates seeded in `prisma/seed.ts`.
 */
export type ArkeselTemplate =
  | 'PHONE_VERIFICATION'
  | 'REGISTRATION_OTP'
  | 'LOGIN_OTP'
  | 'PASSWORD_RESET'
  | 'ACCOUNT_ALERT'
  | 'PAYMENT_NOTIFICATION'
  | 'SCHOOL_ANNOUNCEMENT';

import { NotificationProcessor } from './processors/notification.processor';
import { SettingsService } from '../settings/settings.service';
import {
  messageDateTimeVariables,
  autoRegionalSettings,
  startOfDayInTimeZone,
} from '../common/utils/localization';

const ADMIN_ROLES = [
  'SCHOOL_ADMIN',
  'ADMIN',
  'PRINCIPAL',
  'SUPER_ADMIN',
  'PLATFORM_SUPER_ADMIN',
];
const HR_ROLES = ['HR', 'HR_OFFICER'];
// Channels the provider/processor layer can actually deliver. PUSH and
// INTERNAL_MESSAGE exist in the database enum but no sender handles them, so
// accepting them would create deliveries that can only ever fail.
const SUPPORTED_COMMUNICATION_CHANNELS: CommunicationChannel[] = [
  CommunicationChannel.SMS,
  CommunicationChannel.EMAIL,
  CommunicationChannel.IN_APP,
  CommunicationChannel.WEBSOCKET,
];

@Injectable()
export class CommunicationService {
  private readonly logger = new Logger(CommunicationService.name);

  constructor(
    private prisma: PrismaService,
    private templateService: TemplateService,
    private audienceDirectory: AudienceDirectoryService,
    private guardianMessaging: GuardianMessagingService,
    private gateway: CommunicationGateway,
    @InjectQueue('notifications') private notificationQueue: Queue,
    private emailProvider: EmailProvider,
    private smsProvider: SmsProvider,
    private smsService: SmsService,
    private schoolSmsIdentity: SchoolSmsIdentityService,
    private notificationProcessor: NotificationProcessor,
    private settingsService: SettingsService,
  ) {}

  async getDashboardStats(schoolId: string) {
    const localization = await this.settingsService.getLocalization(schoolId);
    const startOfToday = startOfDayInTimeZone(new Date(), localization.timezone);
    const [sentToday, failedToday, scheduledCount, activeAnnouncements] = await Promise.all([
      this.prisma.notification.count({
        where: { schoolId, createdAt: { gte: startOfToday }, status: { in: ['SENT', 'DELIVERED'] } }
      }),
      this.prisma.notificationDelivery.count({
        where: { notification: { schoolId }, failedAt: { gte: startOfToday }, status: 'FAILED' }
      }),
      this.prisma.scheduledCommunication.count({
        where: { communication: { schoolId }, status: 'PENDING' }
      }),
      this.prisma.announcement.count({
        where: { schoolId, status: 'PUBLISHED' }
      })
    ]);

    const usage = await this.prisma.communicationUsage.findMany({
      where: { schoolId }
    });

    return {
      sentToday,
      failedToday,
      scheduledCount,
      activeAnnouncements,
      usage,
      timezone: localization.timezone,
      dayStartedAt: startOfToday.toISOString(),
    };
  }

  /**
   * School administrators and HR may address the whole school. Teachers are
   * limited to the classes/sections they are actually assigned to, and every
   * group endpoint re-checks that scope server-side instead of trusting the
   * options the UI happened to display.
   */
  private async resolveMessagingScope(
    schoolId: string,
    user?: { id: string; roles?: string[] },
  ) {
    if (!user) {
      return {
        privileged: true,
        teacher: false,
        classIds: new Set<string>(),
        sectionIds: new Set<string>(),
      };
    }

    const roles = new Set(
      (user.roles ?? []).map((role) => String(role).toUpperCase()),
    );
    const privileged = [...ADMIN_ROLES, ...HR_ROLES].some((role) =>
      roles.has(role),
    );
    if (privileged) {
      return {
        privileged: true,
        teacher: false,
        classIds: new Set<string>(),
        sectionIds: new Set<string>(),
      };
    }

    const teacher = await this.prisma.teacher.findFirst({
      where: { schoolId, userId: user.id },
      select: {
        assignments: {
          where: { status: 'ACTIVE' },
          select: { sectionId: true, section: { select: { classId: true } } },
        },
      },
    });

    return {
      privileged: false,
      teacher: Boolean(teacher),
      classIds: new Set(
        (teacher?.assignments ?? []).map(
          (assignment) => assignment.section.classId,
        ),
      ),
      sectionIds: new Set(
        (teacher?.assignments ?? []).map((assignment) => assignment.sectionId),
      ),
    };
  }

  private async assertAudienceAllowed(
    schoolId: string,
    user: { id: string; roles?: string[] } | undefined,
    audience: {
      type: string;
      classIds: string[];
      sectionId?: string;
      departmentId?: string;
      roleId?: string;
    },
  ) {
    const scope = await this.resolveMessagingScope(schoolId, user);
    if (scope.privileged) return scope;

    if (!scope.teacher) {
      throw new ForbiddenException(
        'You do not have permission to send group messages. Ask a school administrator.',
      );
    }

    if (!['CLASS', 'STUDENTS'].includes(audience.type)) {
      throw new ForbiddenException(
        'Teachers can message students in the classes they teach. Use Guardian Messages for parents.',
      );
    }
    if (audience.classIds.length === 0) {
      throw new BadRequestException(
        'Select one of the classes you teach before sending.',
      );
    }
    if (audience.classIds.some((classId) => !scope.classIds.has(classId))) {
      throw new ForbiddenException(
        'You can only message classes you are assigned to teach.',
      );
    }
    if (
      audience.sectionId &&
      !scope.sectionIds.has(audience.sectionId)
    ) {
      throw new ForbiddenException(
        'You can only message sections you are assigned to teach.',
      );
    }

    return scope;
  }

  /**
   * Teachers may only send a direct SMS/email to a contact of a student in a
   * class they teach (or to that student's saved contact details). Office and
   * administrative roles keep school-wide reach. Internal callers without a
   * user context (automations) are not restricted here.
   */
  private async assertDirectTargetAllowed(
    schoolId: string,
    user: { id: string; roles?: string[] } | undefined,
    channel: 'SMS' | 'EMAIL',
    target: string,
  ) {
    if (!user?.id) return;
    const roles = new Set(
      (user.roles ?? []).map((role) => String(role).toUpperCase()),
    );
    const schoolWide = [
      ...ADMIN_ROLES,
      'RECEPTIONIST',
      'ACCOUNTANT',
      'HR',
      'HR_OFFICER',
    ].some((role) => roles.has(role));
    if (schoolWide) return;

    const teacher = await this.prisma.teacher.findFirst({
      where: { schoolId, userId: user.id },
      select: {
        assignments: {
          where: { status: 'ACTIVE' },
          select: { sectionId: true, section: { select: { classId: true } } },
        },
      },
    });
    if (!teacher) {
      throw new ForbiddenException(
        'You do not have permission to send direct messages.',
      );
    }
    const classIds = Array.from(
      new Set(
        teacher.assignments
          .map((assignment) => assignment.section?.classId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    if (classIds.length === 0) {
      throw new ForbiddenException(
        'You can only message contacts of students in classes you teach.',
      );
    }

    const links = await this.prisma.studentGuardian.findMany({
      where: {
        student: {
          schoolId,
          status: 'ACTIVE',
          enrollments: {
            some: {
              status: 'ACTIVE',
              classId: { in: classIds },
            },
          },
        },
      },
      select: {
        guardian: { select: { phone: true, email: true } },
        student: { select: { contactPhone: true, contactEmail: true } },
      },
    });

    const normalizePhone = (value?: string | null) =>
      (value || '').replace(/\D/g, '').replace(/^0+/, '').slice(-9);
    const wantedPhone = normalizePhone(target);
    const wantedEmail = target.trim().toLowerCase();
    const allowed = links.some((link) => {
      if (channel === 'SMS') {
        return (
          (wantedPhone.length >= 7 &&
            (normalizePhone(link.guardian?.phone) === wantedPhone ||
              normalizePhone(link.student?.contactPhone) === wantedPhone))
        );
      }
      return (
        (link.guardian?.email || '').trim().toLowerCase() === wantedEmail ||
        (link.student?.contactEmail || '').trim().toLowerCase() === wantedEmail
      );
    });
    if (!allowed) {
      throw new ForbiddenException(
        'You can only message contacts of students in classes you teach.',
      );
    }
  }

  private audienceClassIds(config: any): string[] {
    return Array.from(
      new Set(
        [
          ...(Array.isArray(config?.classIds) ? config.classIds : []),
          config?.classId,
        ].filter((value): value is string => Boolean(value)),
      ),
    );
  }

  async previewAudience(
    schoolId: string,
    input: {
      type?: string;
      classId?: string;
      classIds?: string[];
      sectionId?: string;
      departmentId?: string;
      roleId?: string;
      channels?: string[];
    },
    user?: { id: string; roles?: string[] },
  ) {
    const allowed = [
      'ALL',
      'STUDENTS',
      'PARENTS',
      'TEACHERS',
      'STAFF',
      'CLASS',
      'DEPARTMENT',
      'ROLE',
    ];
    const type = String(input.type ?? '').toUpperCase();
    if (!allowed.includes(type)) {
      throw new BadRequestException('Select a supported audience type.');
    }
    const classIds = Array.from(
      new Set(
        [...(input.classIds ?? []), input.classId].filter(
          (value): value is string => Boolean(value),
        ),
      ),
    );
    if (classIds.length > 0) {
      const found = await this.prisma.class.findMany({
        where: { id: { in: classIds }, schoolId },
        select: { id: true },
      });
      if (found.length !== classIds.length) {
        throw new BadRequestException('Select classes from this school.');
      }
      if (input.sectionId) {
        if (classIds.length !== 1) {
          throw new BadRequestException('Choose one class before selecting a section.');
        }
        const section = await this.prisma.section.findFirst({
          where: { id: input.sectionId, classId: classIds[0] },
          select: { id: true },
        });
        if (!section) throw new BadRequestException('Select a section that belongs to the class.');
      }
    }
    if (type === 'CLASS' && classIds.length === 0) {
      throw new BadRequestException('Select at least one class to preview the audience.');
    }
    if (type === 'DEPARTMENT' && !input.departmentId) {
      throw new BadRequestException('Select a department to preview the audience.');
    }

    await this.assertAudienceAllowed(schoolId, user, {
      type,
      classIds,
      sectionId: input.sectionId,
      departmentId: input.departmentId,
      roleId: input.roleId,
    });

    const config: AudienceConfig = {
      type: type as AudienceType,
      ...(classIds.length > 0 ? { classIds, classId: classIds[0] } : {}),
      ...(input.sectionId ? { sectionId: input.sectionId } : {}),
      ...(input.departmentId ? { departmentId: input.departmentId } : {}),
      ...(input.roleId ? { roleId: input.roleId } : {}),
    } as AudienceConfig;

    const channels = Array.isArray(input.channels)
      ? input.channels
          .map((channel) => String(channel).trim().toUpperCase())
          .filter(Boolean)
      : [];

    const directory = await this.audienceDirectory.resolve(schoolId, config, {
      channels: channels.length ? channels : undefined,
    });

    return {
      // `count` is the number of real people in the audience (portal accounts
      // plus contact-only staff/guardians/students with saved contact details).
      count: directory.count,
      recipients: directory.count,
      portalUsers: directory.portalUsers,
      contactOnly: directory.contactOnly,
      byChannel: directory.byChannel,
      deliverable: directory.deliverable,
      notes: directory.notes,
      channels: directory.requestedChannels,
    };
  }

  async createCommunication(
    schoolId: string,
    authorId: string,
    dto: any,
    user?: { id: string; roles?: string[] },
  ) {
    const title = typeof dto?.title === 'string' ? dto.title.trim() : '';
    const content = typeof dto?.content === 'string' ? dto.content.trim() : '';
    if (!title) throw new BadRequestException('A communication title is required.');
    if (!content) throw new BadRequestException('Message content is required.');

    if (!Array.isArray(dto?.channels) || dto.channels.length === 0) {
      throw new BadRequestException('Select at least one delivery channel.');
    }
    const channels = Array.from(
      new Set(
        dto.channels.map((channel: any) => String(channel).trim().toUpperCase()),
      ),
    ) as CommunicationChannel[];
    if (channels.length === 0) {
      throw new BadRequestException('Select at least one delivery channel.');
    }
    const unsupported = channels.filter(
      (channel) => !SUPPORTED_COMMUNICATION_CHANNELS.includes(channel),
    );
    if (unsupported.length > 0) {
      throw new BadRequestException(
        `Unsupported delivery channel(s): ${unsupported.join(', ')}. Choose SMS, Email, In-app or WebSocket.`,
      );
    }

    const audienceType = String(dto?.audienceConfig?.type ?? '').toUpperCase();
    const validAudiences = [
      'ALL',
      'STUDENTS',
      'PARENTS',
      'TEACHERS',
      'STAFF',
      'CLASS',
      'DEPARTMENT',
      'ROLE',
    ];
    if (!validAudiences.includes(audienceType)) {
      throw new BadRequestException('Select a valid audience.');
    }

    const classIds = Array.from(
      new Set(
        [
          ...(Array.isArray(dto?.audienceConfig?.classIds)
            ? dto.audienceConfig.classIds
            : []),
          dto?.audienceConfig?.classId,
        ].filter((value): value is string => Boolean(value)),
      ),
    );
    if (audienceType === 'CLASS' && classIds.length === 0) {
      throw new BadRequestException('Select at least one class to receive this message.');
    }
    if (classIds.length > 0) {
      const found = await this.prisma.class.findMany({
        where: { id: { in: classIds }, schoolId },
        select: { id: true },
      });
      if (found.length !== classIds.length) {
        throw new BadRequestException('Select classes from this school.');
      }
      if (dto.audienceConfig.sectionId) {
        if (classIds.length !== 1) {
          throw new BadRequestException('Choose one class before selecting a section.');
        }
        const section = await this.prisma.section.findFirst({
          where: { id: dto.audienceConfig.sectionId, classId: classIds[0] },
          select: { id: true },
        });
        if (!section) throw new BadRequestException('Select a section that belongs to the class.');
      }
    }
    if (audienceType === 'DEPARTMENT' && !dto?.audienceConfig?.departmentId) {
      throw new BadRequestException('Select the department that should receive this message.');
    }
    if (audienceType === 'ROLE' && !dto?.audienceConfig?.roleId) {
      throw new BadRequestException('Select the role that should receive this message.');
    }

    const scope = await this.assertAudienceAllowed(schoolId, user, {
      type: audienceType,
      classIds,
      sectionId: dto?.audienceConfig?.sectionId,
      departmentId: dto?.audienceConfig?.departmentId,
      roleId: dto?.audienceConfig?.roleId,
    });
    if (
      !scope.privileged &&
      channels.some((channel) => channel === CommunicationChannel.SMS)
    ) {
      throw new ForbiddenException(
        'Teachers can send class announcements in-app or by email. Use Guardian Messages to reach parents by SMS.',
      );
    }

    let scheduledFor: Date | null = null;
    if (dto?.scheduledFor) {
      const parsed = new Date(dto.scheduledFor);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('Enter a valid schedule date.');
      }
      if (parsed.getTime() <= Date.now()) {
        throw new BadRequestException('The schedule date must be in the future.');
      }
      scheduledFor = parsed;
    }

    return this.prisma.$transaction(async (tx) => {
      const communication = await tx.communication.create({
        data: {
          schoolId,
          authorId,
          title,
          subject:
            typeof dto?.subject === 'string' && dto.subject.trim()
              ? dto.subject.trim()
              : null,
          content,
          priority: dto?.priority || NotificationPriority.NORMAL,
          channels: channels as CommunicationChannel[],
          audienceConfig: {
            ...dto.audienceConfig,
            type: audienceType,
            ...(classIds.length > 0 ? { classIds, classId: classIds[0] } : {}),
          },
          templateId: dto?.templateId,
          templateVersionId: dto?.templateVersionId,
          scheduledFor,
          status: scheduledFor ? CommunicationStatus.SCHEDULED : CommunicationStatus.DRAFT,
        },
      });

      if (scheduledFor) {
        await tx.scheduledCommunication.create({
          data: {
            communicationId: communication.id,
            scheduledAt: scheduledFor,
          },
        });
      }

      return communication;
    });
  }

  async triggerSend(
    schoolId: string,
    communicationId: string,
    user?: { id: string; roles?: string[] },
  ) {
    const comm = await this.prisma.communication.findUnique({
      where: { id: communicationId },
    });

    if (!comm || comm.schoolId !== schoolId) {
      throw new NotFoundException('Communication not found');
    }

    const scope = await this.assertAudienceAllowed(schoolId, user, {
      type: String((comm.audienceConfig as any)?.type ?? '').toUpperCase(),
      classIds: this.audienceClassIds(comm.audienceConfig),
      sectionId: (comm.audienceConfig as any)?.sectionId,
      departmentId: (comm.audienceConfig as any)?.departmentId,
      roleId: (comm.audienceConfig as any)?.roleId,
    });
    if (!scope.privileged && comm.authorId !== user?.id) {
      throw new ForbiddenException(
        'You can only send group messages that you created.',
      );
    }

    if (comm.status === CommunicationStatus.SENDING || comm.status === CommunicationStatus.SENT) {
      throw new BadRequestException('Communication already processed or in progress');
    }
    if (
      comm.status !== CommunicationStatus.DRAFT &&
      comm.status !== CommunicationStatus.SCHEDULED &&
      comm.status !== CommunicationStatus.APPROVED
    ) {
      throw new BadRequestException(
        `Communication in status ${comm.status} cannot be sent.`,
      );
    }

    // 1. Resolve audience into portal accounts and contact-only records.
    // Imported staff, students and guardians often have no login yet; they are
    // still real recipients and are reached through their saved email/phone.
    const directory = await this.audienceDirectory.resolve(
      schoolId,
      comm.audienceConfig as any,
      { channels: comm.channels },
    );
    const userIds = directory.userIds;
    const contactRows = this.audienceDirectory.contactRows(
      directory,
      comm.channels,
    );

    if (userIds.length === 0 && contactRows.length === 0) {
      throw new BadRequestException(
        directory.count === 0
          ? 'No people match this audience yet. Add students, staff or guardians first.'
          : 'No one in this audience can be reached on the selected channels. Choose Email or SMS, or add contact details / portal accounts.',
      );
    }

    const totalJobs = userIds.length * comm.channels.length;
    const previousStatus = comm.status;

    // Claim the campaign atomically before dispatching anything. Two workers,
    // a scheduler tick and a manual click, or two API instances can all race
    // here; only the one whose conditional update matches moves it to SENDING.
    const claim = await this.prisma.communication.updateMany({
      where: {
        id: communicationId,
        schoolId,
        status: { in: [CommunicationStatus.DRAFT, CommunicationStatus.SCHEDULED, CommunicationStatus.APPROVED] },
      },
      data: { status: CommunicationStatus.SENDING, totalJobs },
    });
    if (claim.count === 0) {
      throw new BadRequestException('Communication already processed or in progress');
    }

    // Send contact-only recipients through the guardian/contact rail. This
    // happens after the claim so a second request cannot fan out twice; if a
    // validation failure occurs (for example insufficient SMS credits) the
    // claim is released back to its previous state so the draft stays usable.
    let contactResult: { id: string; recipients: number } | null = null;
    if (contactRows.length > 0) {
      try {
        contactResult = await this.guardianMessaging.sendContactCampaign(
          schoolId,
          comm.authorId,
          {
            subject: comm.subject || comm.title,
            content: comm.content,
            audienceType: String(
              (comm.audienceConfig as any)?.type ?? 'ALL',
            ).toUpperCase(),
            audienceMeta: {
              ...(comm.audienceConfig as any),
              communicationId,
              title: comm.title,
            },
            rows: contactRows,
          },
        );
      } catch (contactError) {
        await this.prisma.communication.updateMany({
          where: { id: communicationId, status: CommunicationStatus.SENDING },
          data: { status: previousStatus, totalJobs: 0 },
        });
        throw contactError;
      }
      if (contactResult?.id) {
        await this.prisma.communication.update({
          where: { id: communicationId },
          data: {
            audienceConfig: {
              ...(comm.audienceConfig as any),
              contactMessageId: contactResult.id,
            },
          },
        });
      }
    }

    // 2. Create recipient records for portal users
    await this.prisma.communicationRecipient.createMany({
      data: userIds.map(userId => ({
        communicationId,
        userId,
        status: 'PENDING'
      })),
      skipDuplicates: true,
    });

    // 3. Queue jobs for each recipient and channel.
    // The communication must NOT be reported as SENT here: at this point the
    // messages are only enqueued. We publish the total job count and move to
    // SENDING; the NotificationProcessor advances it to SENT / PARTIALLY_SENT /
    // FAILED once every job has actually settled with a provider.
    const deliverInline = async () => {
      for (const userId of userIds) {
        for (const channel of comm.channels) {
          try {
            await this.notificationProcessor.handleProcessCommunication({
              communicationId,
              userId,
              channel,
              data: {
                title: comm.title,
                subject: comm.subject,
                content: comm.content,
              },
            });
          } catch (inlineErr: any) {
            this.logger.error(
              `Inline broadcast delivery failed for user ${userId} channel ${channel}: ${inlineErr?.message}`,
            );
          }
        }
      }
    };

    try {
      if (!(await isQueueReady(this.notificationQueue))) {
        throw queueUnavailableError();
      }

      for (const userId of userIds) {
        for (const channel of comm.channels) {
          await this.notificationQueue.add('process-communication', {
            communicationId,
            userId,
            channel,
            data: {
              title: comm.title,
              subject: comm.subject,
              content: comm.content
            }
          });
        }
      }
    } catch (error) {
      if (!isRedisUnavailableError(error)) {
        await this.prisma.communication.update({
          where: { id: communicationId },
          data: { status: CommunicationStatus.FAILED },
        });
        throw error;
      }

      this.logger.warn(
        `Messaging queue unavailable; delivering broadcast ${communicationId} inline to ${userIds.length} recipient(s).`,
      );

      await deliverInline();
    }

    // Edge case: no portal jobs (contact-only audience). The contact campaign
    // has already been dispatched, so finalize the communication as SENT.
    if (totalJobs === 0) {
      await this.prisma.communication.update({
        where: { id: communicationId },
        data: { status: CommunicationStatus.SENT, sentAt: new Date() },
      });
    }

    return {
      recipientCount: userIds.length,
      contactRecipients: contactResult?.recipients ?? 0,
      totalJobs,
      contactMessageId: contactResult?.id ?? null,
    };
  }

  async getCommunications(
    schoolId: string,
    options: any,
    user?: { id: string; roles?: string[] },
  ) {
    const { status } = options;
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 10));
    const skip = (page - 1) * limit;

    const scope = await this.resolveMessagingScope(schoolId, user);
    const where: any = { schoolId };
    if (status) where.status = status;
    if (!scope.privileged) {
      // Teachers see the history of the messages they sent, not the entire
      // school's private communication log.
      where.authorId = user?.id;
    }

    const [items, total] = await Promise.all([
      this.prisma.communication.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          author: { select: { firstName: true, lastName: true } },
          _count: { select: { recipients: true } },
        }
      }),
      this.prisma.communication.count({ where })
    ]);

    const contactMessageIds = items
      .map((item) => (item.audienceConfig as any)?.contactMessageId)
      .filter((value): value is string => typeof value === 'string' && value.length > 0);
    const contactCounts = new Map<string, number>();
    if (contactMessageIds.length > 0) {
      const campaigns = await this.prisma.guardianMessage.findMany({
        where: { id: { in: contactMessageIds }, schoolId },
        select: { id: true, _count: { select: { recipients: true } } },
      });
      for (const campaign of campaigns) {
        contactCounts.set(campaign.id, campaign._count.recipients);
      }
    }
    const enriched = items.map((item) => ({
      ...item,
      contactRecipientCount:
        contactCounts.get((item.audienceConfig as any)?.contactMessageId) ?? 0,
    }));

    return { items: enriched, total, page, limit };
  }

  async getCommunication(
    schoolId: string,
    id: string,
    user?: { id: string; roles?: string[] },
  ) {
    const item = await this.prisma.communication.findUnique({
      where: { id },
      include: {
        author: { select: { firstName: true, lastName: true } },
        recipients: { take: 10, include: { user: { select: { firstName: true, lastName: true, email: true } } } },
        _count: { select: { recipients: true, notifications: true } }
      }
    });

    if (!item || item.schoolId !== schoolId) throw new NotFoundException();
    const scope = await this.resolveMessagingScope(schoolId, user);
    if (!scope.privileged && item.authorId !== user?.id) {
      throw new NotFoundException();
    }

    const contactMessageId = (item.audienceConfig as any)?.contactMessageId;
    const contactRecipientCount =
      typeof contactMessageId === 'string'
        ? await this.prisma.guardianMessageRecipient.count({
            where: { messageId: contactMessageId },
          })
        : 0;

    return { ...item, contactRecipientCount };
  }

  async createAnnouncement(schoolId: string, authorId: string, dto: any) {
    const title = typeof dto?.title === 'string' ? dto.title.trim() : '';
    const content = typeof dto?.content === 'string' ? dto.content.trim() : '';
    if (!title) throw new BadRequestException('Announcement title is required.');
    if (!content) throw new BadRequestException('Announcement content is required.');
    if (title.length > 200) {
      throw new BadRequestException('Keep the announcement title under 200 characters.');
    }

    if (!Array.isArray(dto?.audiences) || dto.audiences.length === 0) {
      throw new BadRequestException('Select at least one announcement audience.');
    }
    const validAudienceTypes = Object.values(AudienceType) as string[];
    const audiences = dto.audiences.map((aud: any) => {
      const audienceType = String(aud?.type ?? aud?.audienceType ?? '').trim().toUpperCase();
      if (!validAudienceTypes.includes(audienceType)) {
        throw new BadRequestException('Select a valid announcement audience type.');
      }
      return {
        audienceType: audienceType as AudienceType,
        classId: aud?.classId || null,
        sectionId: aud?.sectionId || null,
        roleId: aud?.roleId || null,
      };
    });

    const now = new Date();
    let publishAt: Date | null = dto?.publishAt ? new Date(dto.publishAt) : null;
    if (publishAt && Number.isNaN(publishAt.getTime())) {
      throw new BadRequestException('Enter a valid publish date.');
    }
    let expiresAt: Date | null = dto?.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      throw new BadRequestException('Enter a valid expiry date.');
    }

    let status: AnnouncementStatus = AnnouncementStatus.DRAFT;
    if (dto?.publishImmediately) {
      status = AnnouncementStatus.PUBLISHED;
      publishAt = now;
    } else if (publishAt && publishAt.getTime() > now.getTime()) {
      // A future publish date is a schedule, not a draft nobody will pick up.
      status = AnnouncementStatus.SCHEDULED;
    } else if (publishAt) {
      status = AnnouncementStatus.PUBLISHED;
      publishAt = now;
    }
    if (expiresAt && publishAt && expiresAt <= publishAt) {
      throw new BadRequestException('Expiry must be after the publish date.');
    }
    if (expiresAt && expiresAt <= now && status !== AnnouncementStatus.DRAFT) {
      throw new BadRequestException('Expiry must be in the future.');
    }

    const announcement = await this.prisma.announcement.create({
      data: {
        schoolId,
        authorId,
        title,
        content,
        priority: dto.priority || NotificationPriority.NORMAL,
        status,
        publishAt,
        expiresAt,
        audiences: { create: audiences },
      },
    });

    if (status === AnnouncementStatus.PUBLISHED) {
      this.gateway.broadcastToSchool(schoolId, 'announcement', {
        id: announcement.id,
        title: announcement.title,
        priority: announcement.priority,
        createdAt: announcement.createdAt
      });
    }

    return announcement;
  }

  async getAnnouncements(schoolId: string, user: any, category?: string) {
    const isAdmin = user.roles?.some((r: string) => ['ADMIN', 'SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN'].includes(r));

    const now = new Date();
    const where: any = {
      schoolId,
      status: AnnouncementStatus.PUBLISHED,
      publishAt: { lte: now },
      OR: [
        { expiresAt: null },
        { expiresAt: { gte: now } }
      ]
    };

    if (!isAdmin) {
      const userRoles: string[] = (Array.isArray(user?.roles) ? user.roles : []).map((r: string) => String(r).toUpperCase());
      const audienceTypes: AudienceType[] = [AudienceType.ALL];

      if (userRoles.some((r: string) => ['TEACHER', 'ACADEMIC_COORDINATOR', 'INSTRUCTOR'].includes(r))) {
        audienceTypes.push(AudienceType.TEACHERS, AudienceType.STAFF);
      }
      if (userRoles.some((r: string) => ['STAFF', 'HR', 'HR_OFFICER', 'ACCOUNTANT', 'RECEPTIONIST', 'LIBRARIAN', 'FINANCE'].includes(r))) {
        audienceTypes.push(AudienceType.STAFF);
      }
      if (userRoles.some((r: string) => ['PARENT', 'GUARDIAN'].includes(r))) {
        audienceTypes.push(AudienceType.PARENTS);
      }
      if (userRoles.some((r: string) => ['STUDENT'].includes(r))) {
        audienceTypes.push(AudienceType.STUDENTS);
      }

      const classIds = new Set<string>();
      const sectionIds = new Set<string>();
      const studentIds = new Set<string>();

      if (userRoles.includes('STUDENT') && user?.id) {
        const student = await this.prisma.student.findFirst({
          where: { userId: user.id, schoolId },
          select: {
            id: true,
            enrollments: {
              where: { schoolId, status: 'ACTIVE' },
              select: { classId: true, sectionId: true },
              take: 1,
              orderBy: { createdAt: 'desc' },
            },
          },
        });
        if (student) {
          studentIds.add(student.id);
          student.enrollments.forEach((enrollment) => {
            if (enrollment.classId) classIds.add(enrollment.classId);
            if (enrollment.sectionId) sectionIds.add(enrollment.sectionId);
          });
        }
      }

      if (userRoles.some((r: string) => ['PARENT', 'GUARDIAN'].includes(r)) && user?.id) {
        const guardianLinks = await this.prisma.studentGuardian.findMany({
          where: {
            guardian: { userId: user.id },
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
          for (const enrollment of link.student?.enrollments ?? []) {
            if (enrollment.classId) classIds.add(enrollment.classId);
            if (enrollment.sectionId) sectionIds.add(enrollment.sectionId);
          }
        }
      }

      if (userRoles.some((r: string) => ['TEACHER', 'ACADEMIC_COORDINATOR', 'INSTRUCTOR'].includes(r)) && user?.id) {
        const teacher = await this.prisma.teacher.findFirst({
          where: { schoolId, userId: user.id },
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

      where.audiences = {
        some: {
          OR: [
            { audienceType: { in: audienceTypes } },
            { userId: user?.id },
            { role: { name: { in: userRoles } } },
            ...(studentIds.size ? [{ studentId: { in: Array.from(studentIds) } }] : []),
            ...(classIds.size ? [{ classId: { in: Array.from(classIds) } }] : []),
            ...(sectionIds.size ? [{ sectionId: { in: Array.from(sectionIds) } }] : []),
          ]
        }
      };
    }

    return this.prisma.announcement.findMany({
      where,
      orderBy: { publishAt: 'desc' },
      include: {
        author: { select: { firstName: true, lastName: true } },
        audiences: true
      }
    });
  }

  async getDeliveryLogs(schoolId: string, options: any) {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 20));
    const skip = (page - 1) * limit;
    // Only real DeliveryStatus values are accepted. Anything else (including a
    // status this deployment does not have) would make Prisma throw at runtime.
    const allowedStatuses = Object.values(DeliveryStatus) as string[];
    const requestedStatus = String(options.status ?? '').trim().toUpperCase();
    const status = allowedStatuses.includes(requestedStatus)
      ? (requestedStatus as DeliveryStatus)
      : undefined;
    const search = typeof options.search === 'string' ? options.search.trim() : '';

    const where: Prisma.NotificationDeliveryWhereInput = {
      notification: {
        schoolId,
        ...(search
          ? {
              OR: [
                { title: { contains: search, mode: 'insensitive' } },
                { user: { firstName: { contains: search, mode: 'insensitive' } } },
                { user: { lastName: { contains: search, mode: 'insensitive' } } },
                { user: { email: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      ...(status ? { status } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.notificationDelivery.findMany({
        where,
        include: {
          notification: {
            select: {
              id: true,
              title: true,
              content: true,
              userId: true,
              notificationType: true,
              createdAt: true,
              user: {
                select: {
                  firstName: true,
                  lastName: true,
                  email: true,
                  phone: true,
                },
              },
            },
          },
        },
        // Rows that were never attempted have no lastAttemptAt; keep them at the
        // bottom instead of letting Postgres sort NULLs first on DESC.
        orderBy: [
          { lastAttemptAt: { sort: 'desc', nulls: 'last' } },
          { notification: { createdAt: 'desc' } },
        ],
        skip,
        take: limit,
      }),
      this.prisma.notificationDelivery.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async retryDelivery(schoolId: string, deliveryId: string) {
    const delivery = await this.prisma.notificationDelivery.findUnique({
      where: { id: deliveryId },
      include: { notification: true }
    });

    if (!delivery || delivery.notification.schoolId !== schoolId) {
      throw new NotFoundException();
    }

    if (delivery.status !== DeliveryStatus.FAILED) {
      throw new BadRequestException(
        'Only failed deliveries can be retried. This one has already been handed to its provider.',
      );
    }

    // A direct message is addressed to a phone number / email address typed by
    // the sender and stored only on the queue job, never on the delivery row.
    // Re-queuing it would deliver the message to the *sender* instead, so it is
    // refused rather than silently mis-sent.
    if (delivery.notification.notificationType === 'DIRECT_MESSAGE') {
      throw new BadRequestException(
        'This message was sent to an external address that is not stored, so it cannot be retried automatically. Send a new message to that recipient instead.',
      );
    }

    const body = delivery.notification.content ?? '';
    if (!body.trim()) {
      throw new BadRequestException(
        'The original message body is no longer available, so this delivery cannot be retried.',
      );
    }

    // Never let a retry send SMS the school cannot pay for: the ledger refuses
    // the charge after the fact, which would hand out a free message.
    if (delivery.channel === CommunicationChannel.SMS) {
      const required = smsSegmentCount(body).segments;
      const school = await this.prisma.school.findUnique({
        where: { id: schoolId },
        select: { smsCreditBalance: true },
      });
      const balance = Number(school?.smsCreditBalance ?? 0);
      if (balance < required) {
        throw new BadRequestException(
          `This message needs ${required} SMS credit${required === 1 ? '' : 's'}, but the school balance is ${balance}. Purchase SMS credits before retrying.`,
        );
      }
    }

    // Reset status to PENDING atomically so two concurrent retry clicks cannot
    // both enqueue the same delivery.
    const claimed = await this.prisma.notificationDelivery.updateMany({
      where: { id: deliveryId, status: DeliveryStatus.FAILED },
      data: { status: 'PENDING', errorMessage: null, errorCode: null, failedAt: null },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('This delivery is already being retried or has already been processed.');
    }

    await this.prisma.notification.updateMany({
      where: { id: delivery.notificationId, status: { in: ['FAILED', 'PENDING', 'QUEUED'] } },
      data: { status: 'PENDING' },
    });

    try {
      if (!(await isQueueReady(this.notificationQueue))) {
        throw queueUnavailableError();
      }
      await this.notificationQueue.add('send-delivery', {
        deliveryId: delivery.id,
        channel: delivery.channel,
        recipientId: delivery.notification.userId,
        templateVersionId: delivery.notification.templateVersionId,
        data: {},
        // The notification row already stores the rendered title/body, so the
        // retry resends exactly what was originally addressed to this user
        // instead of re-rendering a template against an empty variable set.
        manualContent: {
          subject: delivery.notification.title,
          body,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Unable to queue delivery retry ${deliveryId}: ${(error as Error).message}`,
      );
      await this.prisma.notificationDelivery.updateMany({
        where: { id: deliveryId, status: 'PENDING' },
        data: {
          status: 'FAILED',
          errorMessage: 'Background queue unavailable; retry was not queued.',
          failedAt: new Date(),
        },
      });
      if (isRedisUnavailableError(error)) {
        throw new ServiceUnavailableException(
          'Notification delivery is temporarily unavailable because the background queue is offline.',
        );
      }
      throw error;
    }

    return { status: 'retry_queued' };
  }

  /**
   * Reuses the single notification logic for general system triggers.
   */
  async sendNotification(params: {
    schoolId: string;
    userId: string;
    type: string;
    data: Record<string, any>;
    priority?: NotificationPriority;
    channels?: CommunicationChannel[];
  }) {
    const { schoolId, userId, type, data, priority = NotificationPriority.NORMAL } = params;

    const preferences = await this.prisma.notificationPreference.findMany({
      where: { userId, notificationType: type, isEnabled: true },
    });

    const requested = params.channels?.length ? Array.from(new Set(params.channels)) : null;
    const preferenceChannels = preferences.map(p => p.channel);
    const channels = requested
      ? preferenceChannels.length
        ? preferenceChannels.filter(channel => requested.includes(channel))
        : requested
      : preferenceChannels.length > 0
        ? preferenceChannels
        : [CommunicationChannel.IN_APP, CommunicationChannel.WEBSOCKET];

    if (channels.length === 0) {
      return;
    }

    const templates = await this.prisma.notificationTemplate.findMany({
      where: {
        schoolId: { in: [schoolId, null] },
        notificationType: type,
        channel: { in: channels },
        isActive: true,
      },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
        },
      },
      orderBy: { schoolId: 'desc' },
    });

    const uniqueTemplates = new Map<CommunicationChannel, any>();
    for (const t of templates) {
      if (!uniqueTemplates.has(t.channel) && t.versions.length > 0) {
        uniqueTemplates.set(t.channel, t);
      }
    }

    if (uniqueTemplates.size === 0) {
      this.logger.warn(`No active templates found for: ${type}`);
      return;
    }

    const baseTemplate = uniqueTemplates.get(CommunicationChannel.IN_APP) || Array.from(uniqueTemplates.values())[0];
    const latestVersion = baseTemplate.versions[0];

    const sendData = {
      ...data,
      ...(await this.settingsService.getMessageDateTimeVariables(schoolId)),
    };
    const title = this.templateService.render(latestVersion.subject || 'Notification', sendData);
    const content = this.templateService.render(latestVersion.body, sendData);

    const notification = await this.prisma.notification.create({
      data: {
        schoolId,
        userId,
        notificationType: type,
        templateId: baseTemplate.id,
        templateVersionId: latestVersion.id,
        title,
        content,
        priority,
        status: NotificationStatus.PENDING,
      },
    });

    if (channels.includes(CommunicationChannel.WEBSOCKET)) {
      this.gateway.sendToUser(userId, 'notification', {
        id: notification.id,
        title,
        content,
        type,
        createdAt: notification.createdAt,
      });
    }

    for (const [channel, template] of uniqueTemplates.entries()) {
      const version = template.versions[0];
      const delivery = await this.prisma.notificationDelivery.create({
        data: {
          notificationId: notification.id,
          channel,
          status: 'PENDING',
        },
      });

      try {
        if (!(await isQueueReady(this.notificationQueue))) {
          throw queueUnavailableError();
        }
        await this.notificationQueue.add('send-delivery', {
          deliveryId: delivery.id,
          channel,
          recipientId: userId,
          templateVersionId: version.id,
          data: sendData,
        }, {
          priority: this.getQueuePriority(priority),
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
        });
      } catch (error) {
        // The in-app notification is already persisted, so the caller still
        // succeeds; the outbound delivery is recorded as failed for retry.
        this.logger.warn(
          `Unable to queue delivery ${delivery.id}: ${(error as Error).message}`,
        );
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'FAILED',
            errorMessage: 'Background queue unavailable; delivery was not queued.',
            failedAt: new Date(),
          },
        });
      }
    }

    return { notification };
  }

  /**
   * Sends a direct SMS or Email message to a specific phone number or email
   * address (e.g. from a student's guardian contact). Records the delivery
   * attempt and routes through the configured provider.
   */
  async sendDirectMessage(
    schoolId: string,
    authorId: string,
    dto: any,
    user?: { id: string; roles?: string[] },
  ) {
    const { to, channel, subject, recipientName, studentId } = dto;
    const cleanTo = typeof to === 'string' ? to.trim() : '';
    const dateVars = await this.settingsService.getMessageDateTimeVariables(schoolId);
    const content = this.templateService.render(String(dto.content ?? ''), dateVars);

    const validChannels = ['SMS', 'EMAIL'] as const;
    const ch = String(channel ?? '').toUpperCase();
    if (!validChannels.includes(ch as any)) {
      throw new BadRequestException('Channel must be SMS or EMAIL.');
    }
    if (!cleanTo) {
      throw new BadRequestException('A recipient address is required.');
    }
    if (!content || !content.trim()) {
      throw new BadRequestException('Message content is required.');
    }
    if (content.length > 4000) {
      throw new BadRequestException('Keep the message under 4000 characters.');
    }

    // Basic recipient validation
    if (ch === 'SMS') {
      const phoneRegex = /^\+?[\d\s\-()]{7,}$/;
      if (!phoneRegex.test(cleanTo)) {
        throw new BadRequestException('Enter a valid phone number.');
      }

      // Check SMS credit balance before sending. The cost is per segment, so a
      // long message must be able to pay for every segment it will use; the
      // ledger would otherwise refuse the charge after the message went out.
      const requiredCredits = smsSegmentCount(content.trim()).segments;
      const school = await this.prisma.school.findUnique({
        where: { id: schoolId },
        select: { smsCreditBalance: true },
      });
      if (!school) {
        throw new NotFoundException('School not found');
      }
      const currentBalance = Number(school.smsCreditBalance);
      if (currentBalance < requiredCredits) {
        throw new BadRequestException(
          `This message needs ${requiredCredits} SMS credit${requiredCredits === 1 ? '' : 's'}, but the school balance is ${currentBalance}. Purchase SMS credits before sending.`,
        );
      }
    } else {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(cleanTo)) {
        throw new BadRequestException('Enter a valid email address.');
      }
    }

    await this.assertDirectTargetAllowed(
      schoolId,
      user,
      ch as 'SMS' | 'EMAIL',
      cleanTo,
    );

    // Optional caller-supplied idempotency key prevents duplicate clicks or
    // client retries from sending the same direct message twice.
    let idempotencyKey: string | null = null;
    if (typeof dto?.idempotencyKey === 'string' && dto.idempotencyKey.trim()) {
      const rawKey = dto.idempotencyKey.trim();
      if (rawKey.length > 128) {
        throw new BadRequestException('Idempotency key is too long.');
      }
      idempotencyKey = `direct:${schoolId}:${authorId}:${rawKey}`;
      try {
        await this.prisma.communicationIdempotencyRecord.create({
          data: { key: idempotencyKey },
        });
      } catch (idemError: any) {
        if (idemError?.code === 'P2002') {
          throw new BadRequestException(
            'This message was already submitted. Check Message History before sending it again.',
          );
        }
        throw idemError;
      }
    }

    // Create a notification record for the direct message
    const notification = await this.prisma.notification.create({
      data: {
        schoolId,
        userId: authorId,
        notificationType: 'DIRECT_MESSAGE',
        title: ch === 'EMAIL' ? (subject?.trim() || 'Message from SchooMA') : 'SMS Message',
        content: content.trim(),
        priority: NotificationPriority.NORMAL,
        status: NotificationStatus.PENDING,
      },
    });

    // Create the delivery record
    const delivery = await this.prisma.notificationDelivery.create({
      data: {
        notificationId: notification.id,
        channel: ch === 'SMS' ? CommunicationChannel.SMS : CommunicationChannel.EMAIL,
        status: 'PENDING',
      },
    });

    // Queue the delivery job for the notification processor to send
    // If the queue (Redis) is unavailable, send directly via the provider
    try {
      if (!(await isQueueReady(this.notificationQueue))) {
        throw queueUnavailableError();
      }
      await this.notificationQueue.add('send-delivery', {
        deliveryId: delivery.id,
        channel: ch,
        recipientId: authorId, // The sender is recorded as the "recipient" for tracking; actual delivery target is `to`
        templateVersionId: null,
        data: {},
        manualContent: {
          subject: ch === 'EMAIL' ? (subject?.trim() || 'Message from SchooMA') : undefined,
          body: content.trim(),
        },
        // Store the actual target address for direct sends
        directTarget: cleanTo,
        directRecipientName: recipientName?.trim() || undefined,
        directStudentId: studentId?.trim() || undefined,
      }, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      });

      // The notification stays PENDING until the processor records the real
      // provider outcome; queuing is not a delivery confirmation.
      return { notificationId: notification.id, deliveryId: delivery.id, status: 'queued' };
    } catch (queueError) {
      this.logger.warn(`Unable to queue direct message ${delivery.id}: ${(queueError as Error).message}`);

      // Fallback: send directly without the queue when Redis is unavailable
      if (isRedisUnavailableError(queueError)) {
        this.logger.log(`Falling back to direct send for delivery ${delivery.id} (Redis unavailable)`);

        let result: {
          success: boolean;
          reference?: string;
          error?: string;
          code?: string;
          senderId?: string;
          providerStatus?: number;
          providerResponse?: string;
        } = {
          success: false,
          reference: '',
          error: '',
        };
        let smsSegments = 0;

        if (ch === CommunicationChannel.EMAIL) {
          result = await this.emailProvider.send({
            to: cleanTo,
            subject: subject?.trim() || 'Message from your school',
            body: content.trim(),
            schoolId,
          });
        } else if (ch === CommunicationChannel.SMS) {
          smsSegments = smsSegmentCount(content.trim()).segments;
          result = await this.smsProvider.send({
            to: cleanTo,
            message: content.trim(),
            schoolId,
          });
        }

        // Provider success is acceptance, not confirmed delivery. SMS/EMAIL are
        // recorded as SENT; DELIVERED is reserved for a provider receipt.
        const finalStatus = !result.success
          ? 'FAILED'
          : 'SENT';

        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: finalStatus as any,
            providerRef: result.reference,
            errorCode: result.code ?? null,
            errorMessage: result.error,
            providerStatus: result.providerStatus ?? null,
            providerResponse: result.providerResponse ?? null,
            sentAt: result.success ? new Date() : null,
            failedAt: !result.success ? new Date() : null,
            ...(ch === CommunicationChannel.SMS
              ? {
                  smsSegments,
                  smsSenderId: result.senderId ?? null,
                }
              : {}),
          },
        });

        // Charge segment credits only for a provider-accepted SMS, through the
        // audited, idempotent ledger.
        if (ch === CommunicationChannel.SMS && result.success) {
          await this.smsService.chargeSmsDelivery({
            schoolId,
            credits: smsSegments,
            deliveryId: delivery.id,
            segments: smsSegments,
          });
        }

        await this.prisma.notification.update({
          where: { id: notification.id },
          data: { status: result.success ? NotificationStatus.SENT : NotificationStatus.FAILED },
        });

        return {
          notificationId: notification.id,
          deliveryId: delivery.id,
          status: result.success ? 'sent' : 'failed',
          warning: result.success
            ? 'Message sent directly (background queue was unavailable).'
            : result.error ||
              'Message failed to send. Background queue is unavailable.',
        };
      }

      // Non-Redis queue error - update delivery and rethrow
      await this.prisma.notificationDelivery.update({
        where: { id: delivery.id },
        data: {
          status: 'FAILED',
          errorMessage: 'Background queue unavailable; message was not queued.',
          failedAt: new Date(),
        },
      });
      await this.prisma.notification.update({
        where: { id: notification.id },
        data: { status: NotificationStatus.FAILED },
      });
      if (idempotencyKey) {
        await this.prisma.communicationIdempotencyRecord
          .deleteMany({ where: { key: idempotencyKey } })
          .catch(() => undefined);
      }
      throw new ServiceUnavailableException('Messaging queue is temporarily unavailable. Your message was not sent.');
    }
  }

  /**
   * Sends an SMS message using the configured Arkesel provider.
   * This is a reusable method for all SMS event types:
   * - Phone verification OTP
   * - Registration OTP
   * - Login/security OTP
   * - Password reset OTP
   * - Account activation/deactivation alerts
   * - New login/security alerts
   * - Payment/fee notifications
   * - Important school announcements
   * - System and emergency notifications
   */
  async sendArkeselSms(schoolId: string, phone: string, message: string, context?: {
    countryCode?: string;
    senderIdOverride?: string;
  }): Promise<{ success: boolean; reference?: string; error?: string; code?: string }> {
    // The provider normalizes the destination to MSISDN and reports an
    // INVALID_PHONE_NUMBER reason itself, so there is exactly one place that
    // decides what a valid number looks like.
    return await this.smsProvider.send({
      to: phone,
      message,
      // School-scoped events (fee notices, results, security alerts that belong
      // to a school) present that school's approved identity. Platform-level
      // sign-in codes pass no schoolId and keep the central SchoolMA sender.
      ...(schoolId ? { schoolId } : {}),
      ...(context?.senderIdOverride
        ? { senderId: context.senderIdOverride }
        : {}),
    });
  }

  /**
   * Sends a system notification via the appropriate channel(s).
   * For SMS events, routes through the Arkesel provider.
   */
  async sendSystemNotification(params: {
    schoolId: string;
    userId: string;
    type: ArkeselTemplate;
    data: Record<string, any>;
    priority?: NotificationPriority;
  }): Promise<{ notificationId: string; deliveryIds: string[] }> {
    const { schoolId, userId, type, data, priority = NotificationPriority.NORMAL } = params;

    // Notifications are tenant-scoped: Notification.schoolId is a required FK.
    // A user without an active school membership has nowhere to record the
    // alert, so skip it instead of writing an invalid row (which would surface
    // as a noisy foreign-key failure in the auth flow).
    if (!schoolId || !userId) {
      this.logger.warn(
        `Skipping SMS system notification ${type}: missing school or user context.`,
      );
      return { notificationId: '', deliveryIds: [] };
    }

    // Get the template for this event type
    const templates = await this.prisma.notificationTemplate.findMany({
      where: {
        schoolId: { in: [schoolId, null] },
        notificationType: type,
        channel: CommunicationChannel.SMS,
        isActive: true,
      },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
        },
      },
      orderBy: { schoolId: 'desc' },
    });

    if (templates.length === 0) {
      this.logger.warn(`No active SMS templates found for type: ${type}`);
      return { notificationId: '', deliveryIds: [] };
    }

    // Find the best template (prefer school-specific, then platform-wide)
    const template = templates.find(t => t.schoolId === schoolId) || templates[0];
    const version = template.versions[0];

    if (!version) {
      this.logger.warn(`No active template versions found for type: ${type}`);
      return { notificationId: '', deliveryIds: [] };
    }

    // Render the message using the template and data
    const sendData = {
      ...data,
      ...(await this.settingsService.getMessageDateTimeVariables(schoolId)),
    };
    const title = this.templateService.render(version.subject || '', sendData);
    const content = this.templateService.render(version.body, sendData);

    // Create a notification record
    const notification = await this.prisma.notification.create({
      data: {
        schoolId,
        userId,
        notificationType: type,
        templateId: template.id,
        templateVersionId: version.id,
        title: typeof title === 'string' ? title : '',
        content: typeof content === 'string' ? content : '',
        priority,
        status: NotificationStatus.PENDING,
      },
    });

    // Create delivery record for SMS
    const delivery = await this.prisma.notificationDelivery.create({
      data: {
        notificationId: notification.id,
        channel: CommunicationChannel.SMS,
        status: 'PENDING',
      },
    });

    // Queue the delivery job
    try {
      if (!(await isQueueReady(this.notificationQueue))) {
        throw queueUnavailableError();
      }
      await this.notificationQueue.add('send-delivery', {
        deliveryId: delivery.id,
        channel: CommunicationChannel.SMS,
        recipientId: userId,
        templateVersionId: version.id,
        data: sendData,
      }, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      });

      return { notificationId: notification.id, deliveryIds: [delivery.id] };
    } catch (error) {
      this.logger.warn(`Unable to queue system notification delivery ${delivery.id}: ${(error as Error).message}`);

      // Fallback: send directly
      let result: {
        success: boolean;
        reference?: string;
        error?: string;
        code?: string;
        senderId?: string;
        providerStatus?: number;
        providerResponse?: string;
      } = {
        success: false,
        reference: '',
        error: '',
      };

      const phone = data?.phone || (await this.prisma.user.findUnique({ where: { id: userId } })).phone;
      if (phone) {
        const smsSegments = smsSegmentCount(content).segments;
        const school = await this.prisma.school.findUnique({
          where: { id: schoolId },
          select: { smsCreditBalance: true },
        });
        const available = Number(school?.smsCreditBalance ?? 0);
        if (available < smsSegments) {
          result = {
            success: false,
            reference: '',
            error: `This message needs ${smsSegments} SMS credit${smsSegments === 1 ? '' : 's'}, but the school balance is ${available}.`,
            code: 'INSUFFICIENT_SMS_CREDITS',
          };
        } else {
          result = await this.smsProvider.send({
            to: phone,
            message: content,
            schoolId,
          });
        }

        const finalStatus = !result.success
          ? 'FAILED'
          : 'SENT';

        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: finalStatus as any,
            providerRef: result.reference,
            errorCode: result.code ?? null,
            errorMessage: result.error,
            providerStatus: result.providerStatus ?? null,
            providerResponse: result.providerResponse ?? null,
            smsSegments,
            smsSenderId: result.senderId ?? null,
            sentAt: result.success ? new Date() : null,
            failedAt: !result.success ? new Date() : null,
          },
        });

        if (result.success && result.code !== 'INSUFFICIENT_SMS_CREDITS') {
          await this.smsService.chargeSmsDelivery({
            schoolId,
            credits: smsSegments,
            deliveryId: delivery.id,
            segments: smsSegments,
          }).catch((chargeError: any) => {
            this.logger.error(
              `Failed to record SMS charge for system notification ${delivery.id}: ${chargeError?.message}`,
            );
          });
        }
        await this.prisma.notification.update({
          where: { id: notification.id },
          data: { status: result.success ? NotificationStatus.SENT : NotificationStatus.FAILED },
        });
      } else {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'FAILED',
            errorCode: 'MISSING_PHONE',
            errorMessage: 'Recipient has no phone number on record.',
            failedAt: new Date(),
          },
        });
        await this.prisma.notification.update({
          where: { id: notification.id },
          data: { status: NotificationStatus.FAILED },
        });
      }

      return { notificationId: notification.id, deliveryIds: [delivery.id] };
    }
  }

  private getQueuePriority(priority: NotificationPriority): number {
    switch (priority) {
      case NotificationPriority.CRITICAL: return 1;
      case NotificationPriority.HIGH: return 2;
      case NotificationPriority.NORMAL: return 3;
      case NotificationPriority.LOW: return 4;
      default: return 3;
    }
  }
}
