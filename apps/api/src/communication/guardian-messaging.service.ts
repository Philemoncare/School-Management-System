import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
  CommunicationChannel,
  DeliveryStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SmsService } from '../sms/sms.service';
import { smsSegmentCount } from '../common/utils/sms-segments';
import {
  isQueueReady,
  isRedisUnavailableError,
  queueUnavailableError,
} from '../redis/redis-connection';
import {
  GuardianAudienceFilter,
  resolveGuardianAudience,
} from '../common/utils/guardian-audience';
import { GuardianDeliveryService } from './guardian-delivery.service';
import { SettingsService } from '../settings/settings.service';
import { TemplateService } from './template.service';

export const GUARDIAN_MESSAGE_CHANNELS = [
  CommunicationChannel.SMS,
  CommunicationChannel.EMAIL,
  CommunicationChannel.IN_APP,
] as const;

export type GuardianMessageChannel = (typeof GUARDIAN_MESSAGE_CHANNELS)[number];

export interface GuardianMessageInput {
  subject?: string;
  content?: string;
  channels?: string[];
  audience?: GuardianAudienceFilter;
}

export interface GuardianMessageStatus {
  status: 'SENDING' | 'SENT' | 'PARTIALLY_SENT' | 'FAILED';
}

@Injectable()
export class GuardianMessagingService {
  private readonly logger = new Logger(GuardianMessagingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly smsService: SmsService,
    private readonly delivery: GuardianDeliveryService,
    @InjectQueue('notifications') private readonly notificationQueue: Queue,
    private readonly settingsService?: SettingsService,
    private readonly templateService?: TemplateService,
  ) {}

  private async currentDateVars(schoolId: string) {
    if (this.settingsService) {
      return this.settingsService.getMessageDateTimeVariables(schoolId);
    }
    const { messageDateTimeVariables, autoRegionalSettings } = await import('../common/utils/localization');
    return messageDateTimeVariables(autoRegionalSettings('UTC'));
  }

  private renderMessage(template: string, variables: Record<string, any>) {
    if (this.templateService) return this.templateService.render(template, variables);
    return String(template || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key) =>
      variables[key] !== undefined ? String(variables[key]) : match,
    );
  }

  /**
   * Shows exactly how many guardians a send would reach and how much SMS the
   * campaign would cost before the school commits credits.
   */
  async preview(
    schoolId: string,
    input: GuardianMessageInput,
    user?: { id: string; roles?: string[] },
  ) {
    await this.assertCanTargetAudience(schoolId, user, input.audience);
    const audience = await resolveGuardianAudience(this.prisma, schoolId, input.audience);
    const channels = this.normalizeChannels(input.channels);
    const content = typeof input.content === 'string' ? input.content.trim() : '';
    const segments = content ? smsSegmentCount(content).segments : 0;

    const smsRecipients = channels.includes(CommunicationChannel.SMS)
      ? audience.withPhone
      : 0;

    return {
      audience: input.audience?.type?.toUpperCase() || 'ALL',
      guardians: audience.total,
      withPhone: audience.withPhone,
      withEmail: audience.withEmail,
      withPortalAccount: audience.withPortalAccount,
      channels,
      smsSegments: segments,
      smsCreditsRequired: smsRecipients * segments,
      recipients: {
        sms: smsRecipients,
        email: channels.includes(CommunicationChannel.EMAIL) ? audience.withEmail : 0,
        inApp: channels.includes(CommunicationChannel.IN_APP) ? audience.withPortalAccount : 0,
      },
    };
  }

  async send(
    schoolId: string,
    authorId: string,
    input: GuardianMessageInput,
    user?: { id: string; roles?: string[] },
  ) {
    await this.assertCanTargetAudience(schoolId, user, input.audience);
    const dateVars = await this.currentDateVars(schoolId);
    const content = this.renderMessage(
      typeof input.content === 'string' ? input.content.trim() : '',
      dateVars,
    );
    if (!content) throw new BadRequestException('Write the message guardians should receive.');
    if (content.length > 2000) {
      throw new BadRequestException('Keep the message under 2000 characters.');
    }
    const subject = typeof input.subject === 'string'
      ? this.renderMessage(input.subject.trim(), await this.currentDateVars(schoolId))
      : '';
    if (subject.length > 200) {
      throw new BadRequestException('Keep the subject under 200 characters.');
    }

    const channels = this.normalizeChannels(input.channels);
    if (channels.length === 0) {
      throw new BadRequestException('Select at least one delivery channel.');
    }

    const audience = await resolveGuardianAudience(this.prisma, schoolId, input.audience);
    if (audience.total === 0) {
      throw new BadRequestException('No guardians match this audience. Add guardians to students first.');
    }

    const segments = smsSegmentCount(content).segments;
    const rows: Array<{
      guardianId: string;
      userId: string | null;
      recipientName: string;
      phone: string | null;
      email: string | null;
      channel: CommunicationChannel;
    }> = [];
    const skipped = { sms: 0, email: 0, inApp: 0 };

    for (const guardian of audience.guardians) {
      for (const channel of channels) {
        if (channel === CommunicationChannel.SMS) {
          if (!guardian.phone) {
            skipped.sms += 1;
            continue;
          }
          rows.push({
            guardianId: guardian.guardianId,
            userId: guardian.userId,
            recipientName: guardian.name,
            phone: guardian.phone,
            email: null,
            channel,
          });
        } else if (channel === CommunicationChannel.EMAIL) {
          if (!guardian.email) {
            skipped.email += 1;
            continue;
          }
          rows.push({
            guardianId: guardian.guardianId,
            userId: guardian.userId,
            recipientName: guardian.name,
            phone: null,
            email: guardian.email,
            channel,
          });
        } else {
          if (!guardian.userId) {
            skipped.inApp += 1;
            continue;
          }
          rows.push({
            guardianId: guardian.guardianId,
            userId: guardian.userId,
            recipientName: guardian.name,
            phone: null,
            email: null,
            channel,
          });
        }
      }
    }

    if (rows.length === 0) {
      throw new BadRequestException(
        'None of the selected guardians have the contact details this channel needs. Add phone numbers or email addresses, or choose another channel.',
      );
    }

    const smsRows = rows.filter((row) => row.channel === CommunicationChannel.SMS).length;
    const smsCreditsRequired = smsRows * segments;
    if (smsCreditsRequired > 0) {
      await this.assertSmsCredits(schoolId, smsCreditsRequired);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const message = await tx.guardianMessage.create({
        data: {
          schoolId,
          authorId,
          subject: subject || null,
          content,
          audienceType: String(input.audience?.type || 'ALL').toUpperCase(),
          audienceMeta: this.audienceMeta(input.audience),
          totalJobs: rows.length,
        },
      });

      const recipients = await tx.guardianMessageRecipient.createManyAndReturn({
        data: rows.map((row) => ({
          messageId: message.id,
          guardianId: row.guardianId,
          userId: row.userId,
          recipientName: row.recipientName,
          phone: row.phone,
          email: row.email,
          channel: row.channel,
          status: DeliveryStatus.PENDING,
        })),
        select: { id: true },
      });

      return { message, recipientIds: recipients.map((row) => row.id) };
    });

    try {
      if (!(await isQueueReady(this.notificationQueue))) {
        throw queueUnavailableError();
      }
      for (const recipientId of created.recipientIds) {
        await this.notificationQueue.add(
          'guardian-message-recipient',
          { recipientId },
          { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
        );
      }
    } catch (error) {
      if (!isRedisUnavailableError(error)) {
        await this.prisma.guardianMessage.update({
          where: { id: created.message.id },
          data: { processedJobs: rows.length, failedJobs: rows.length },
        });
        throw new ServiceUnavailableException(
          'The messaging queue is unavailable. Nothing was charged; try again when the queue is back.',
        );
      }

      // Redis is offline (common in local/self-hosted installs). Deliver
      // inline so schools can still reach guardians; this is slower but the
      // result is recorded identically.
      this.logger.warn(
        `Queue unavailable; sending guardian message ${created.message.id} inline to ${rows.length} recipient(s).`,
      );
      for (const recipientId of created.recipientIds) {
        try {
          await this.delivery.deliver(recipientId);
        } catch (deliveryError: any) {
          this.logger.error(
            `Inline guardian delivery ${recipientId} failed: ${deliveryError?.message}`,
          );
        }
      }
    }

    const message = await this.prisma.guardianMessage.findUnique({
      where: { id: created.message.id },
      select: {
        id: true,
        subject: true,
        audienceType: true,
        totalJobs: true,
        processedJobs: true,
      },
    });

    return {
      id: created.message.id,
      recipients: rows.length,
      smsRecipients: smsRows,
      smsSegments: segments,
      smsCreditsRequired,
      skipped,
      channels,
      deliveriesStarted: message?.processedJobs ?? 0,
    };
  }

  /**
   * Sends a campaign to contact records that have no portal account.
   *
   * The standard Communication rail is keyed on `User`, so imported staff,
   * students and guardians without logins used to disappear from a broadcast.
   * This method stores those recipients in the guardian-message tables, which
   * already model a name plus a phone/email, and reuses the same provider,
   * credit and retry handling. `guardianId` stays null for staff/student rows.
   */
  async sendContactCampaign(
    schoolId: string,
    authorId: string,
    input: {
      subject?: string;
      content: string;
      audienceType?: string;
      audienceMeta?: Record<string, any>;
      rows: Array<{
        name: string;
        email: string | null;
        phone: string | null;
        channel: 'EMAIL' | 'SMS' | string;
        guardianId?: string | null;
      }>;
    },
  ) {
    const dateVars = await this.currentDateVars(schoolId);
    const content = this.renderMessage(
      typeof input.content === 'string' ? input.content.trim() : '',
      dateVars,
    );
    if (!content) {
      throw new BadRequestException('Message content is required.');
    }
    if (content.length > 2000) {
      throw new BadRequestException('Keep the message under 2000 characters.');
    }
    const subject = typeof input.subject === 'string'
      ? this.renderMessage(input.subject.trim(), dateVars)
      : '';

    const rows = (Array.isArray(input.rows) ? input.rows : [])
      .map((row) => {
        const channel = String(row.channel).toUpperCase();
        if (channel === CommunicationChannel.EMAIL && row.email) {
          return {
            guardianId: row.guardianId ?? null,
            userId: null,
            recipientName: String(row.name || row.email).trim(),
            phone: null,
            email: String(row.email).trim(),
            channel: CommunicationChannel.EMAIL,
          };
        }
        if (channel === CommunicationChannel.SMS && row.phone) {
          return {
            guardianId: row.guardianId ?? null,
            userId: null,
            recipientName: String(row.name || row.phone).trim(),
            phone: String(row.phone).trim(),
            email: null,
            channel: CommunicationChannel.SMS,
          };
        }
        return null;
      })
      .filter((row): row is NonNullable<typeof row> => Boolean(row));

    if (rows.length === 0) return null;

    const segments = smsSegmentCount(content).segments;
    const smsRows = rows.filter(
      (row) => row.channel === CommunicationChannel.SMS,
    ).length;
    const smsCreditsRequired = smsRows * segments;
    if (smsCreditsRequired > 0) {
      await this.assertSmsCredits(schoolId, smsCreditsRequired);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const message = await tx.guardianMessage.create({
        data: {
          schoolId,
          authorId,
          subject: subject || null,
          content,
          audienceType: String(input.audienceType || 'CONTACT').toUpperCase(),
          audienceMeta: {
            ...(input.audienceMeta ?? {}),
            source: 'COMMUNICATION_CONTACTS',
          },
          totalJobs: rows.length,
        },
      });

      const recipients = await tx.guardianMessageRecipient.createManyAndReturn({
        data: rows.map((row) => ({
          messageId: message.id,
          guardianId: row.guardianId,
          userId: row.userId,
          recipientName: row.recipientName,
          phone: row.phone,
          email: row.email,
          channel: row.channel,
          status: DeliveryStatus.PENDING,
        })),
        select: { id: true },
      });

      return { message, recipientIds: recipients.map((row) => row.id) };
    });

    try {
      if (!(await isQueueReady(this.notificationQueue))) {
        throw queueUnavailableError();
      }
      for (const recipientId of created.recipientIds) {
        await this.notificationQueue.add(
          'guardian-message-recipient',
          { recipientId },
          { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
        );
      }
    } catch (error) {
      if (!isRedisUnavailableError(error)) {
        await this.prisma.guardianMessage.update({
          where: { id: created.message.id },
          data: { processedJobs: rows.length, failedJobs: rows.length },
        });
        throw new ServiceUnavailableException(
          'The messaging queue is unavailable. Nothing was charged; try again when the queue is back.',
        );
      }

      this.logger.warn(
        `Queue unavailable; sending contact campaign ${created.message.id} inline to ${rows.length} recipient(s).`,
      );
      for (const recipientId of created.recipientIds) {
        try {
          await this.delivery.deliver(recipientId);
        } catch (deliveryError: any) {
          this.logger.error(
            `Inline contact delivery ${recipientId} failed: ${deliveryError?.message}`,
          );
        }
      }
    }

    return {
      id: created.message.id,
      recipients: rows.length,
      smsRecipients: smsRows,
      smsSegments: segments,
      smsCreditsRequired,
    };
  }

  async list(
    schoolId: string,
    options: { page?: number; limit?: number } = {},
    user?: { id: string; roles?: string[] },
  ) {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(options.limit) || 10));
    const roles = new Set((user?.roles ?? []).map((role) => String(role).toUpperCase()));
    const privileged = [
      'SCHOOL_ADMIN',
      'ADMIN',
      'PRINCIPAL',
      'SUPER_ADMIN',
      'PLATFORM_SUPER_ADMIN',
      'HR',
      'HR_OFFICER',
    ].some((role) => roles.has(role));
    const where: any = { schoolId };
    if (!privileged) where.authorId = user?.id;

    const [items, total] = await Promise.all([
      this.prisma.guardianMessage.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          author: { select: { id: true, firstName: true, lastName: true } },
          _count: { select: { recipients: true } },
        },
      }),
      this.prisma.guardianMessage.count({ where }),
    ]);

    const withStatus = await this.attachCounts(schoolId, items);
    return { items: withStatus, total, page, limit };
  }

  async getOne(
    schoolId: string,
    id: string,
    user?: { id: string; roles?: string[] },
  ) {
    const roles = new Set((user?.roles ?? []).map((role) => String(role).toUpperCase()));
    const privileged = [
      'SCHOOL_ADMIN',
      'ADMIN',
      'PRINCIPAL',
      'SUPER_ADMIN',
      'PLATFORM_SUPER_ADMIN',
      'HR',
      'HR_OFFICER',
    ].some((role) => roles.has(role));
    const message = await this.prisma.guardianMessage.findFirst({
      where: {
        id,
        schoolId,
        ...(privileged ? {} : { authorId: user?.id }),
      },
      include: {
        author: { select: { id: true, firstName: true, lastName: true } },
        recipients: {
          orderBy: { recipientName: 'asc' },
          take: 500,
          select: {
            id: true,
            recipientName: true,
            phone: true,
            email: true,
            channel: true,
            status: true,
            errorCode: true,
            errorMessage: true,
            attemptCount: true,
            sentAt: true,
            deliveredAt: true,
            failedAt: true,
          },
        },
      },
    });
    if (!message) throw new NotFoundException('Guardian message not found');

    const [counts] = await this.countsFor([id]);
    return { ...message, status: this.deriveStatus(message.totalJobs, counts) };
  }

  /**
   * Re-queues one failed recipient row of a guardian message.
   *
   * The recipient row is the unit of work, and `GuardianDeliveryService.deliver`
   * refuses to send twice to the same row, so this is safe to call repeatedly.
   * The SMS credit check still happens inside `deliver`, so a school can never
   * retry its way into an unpaid message.
   */
  async retryRecipient(
    schoolId: string,
    messageId: string,
    recipientId: string,
    user?: { id: string; roles?: string[] },
  ) {
    const roles = new Set((user?.roles ?? []).map((role) => String(role).toUpperCase()));
    const privileged = [
      'SCHOOL_ADMIN',
      'ADMIN',
      'PRINCIPAL',
      'SUPER_ADMIN',
      'PLATFORM_SUPER_ADMIN',
      'HR',
      'HR_OFFICER',
    ].some((role) => roles.has(role));

    const message = await this.prisma.guardianMessage.findFirst({
      where: {
        id: messageId,
        schoolId,
        ...(privileged ? {} : { authorId: user?.id }),
      },
      select: { id: true },
    });
    if (!message) throw new NotFoundException('Guardian message not found');

    const recipient = await this.prisma.guardianMessageRecipient.findFirst({
      where: { id: recipientId, messageId },
      select: { id: true, status: true, sentAt: true, channel: true },
    });
    if (!recipient) throw new NotFoundException('Recipient not found');

    if (recipient.sentAt) {
      throw new BadRequestException(
        'This recipient already received the message, so it cannot be retried.',
      );
    }
    if (recipient.status !== DeliveryStatus.FAILED) {
      throw new BadRequestException('Only failed recipients can be retried.');
    }

    // Claim the retry atomically so two clicks cannot both enqueue the row.
    const claimed = await this.prisma.guardianMessageRecipient.updateMany({
      where: {
        id: recipientId,
        messageId,
        status: DeliveryStatus.FAILED,
        sentAt: null,
      },
      data: {
        status: DeliveryStatus.PENDING,
        errorCode: null,
        errorMessage: null,
        failedAt: null,
      },
    });
    if (claimed.count === 0) {
      throw new BadRequestException(
        'This recipient is already being retried or has already been processed.',
      );
    }

    try {
      if (!(await isQueueReady(this.notificationQueue))) {
        throw queueUnavailableError();
      }
      await this.notificationQueue.add(
        'guardian-message-recipient',
        { recipientId },
        { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
      );
    } catch (error) {
      if (!isRedisUnavailableError(error)) {
        await this.prisma.guardianMessageRecipient.update({
          where: { id: recipientId },
          data: {
            status: DeliveryStatus.FAILED,
            errorMessage: 'The messaging queue is unavailable; the retry was not queued.',
            failedAt: new Date(),
          },
        });
        throw new ServiceUnavailableException(
          'The messaging queue is unavailable. Nothing was charged; try again when the queue is back.',
        );
      }

      this.logger.warn(
        `Queue unavailable; retrying guardian recipient ${recipientId} inline.`,
      );
      await this.delivery.deliver(recipientId);
    }

    const updated = await this.prisma.guardianMessageRecipient.findUnique({
      where: { id: recipientId },
      select: { id: true, status: true, errorMessage: true },
    });

    return {
      id: recipientId,
      status: updated?.status ?? DeliveryStatus.PENDING,
      errorMessage: updated?.errorMessage ?? null,
    };
  }

  private async attachCounts(schoolId: string, items: any[]) {
    if (items.length === 0) return items;
    const counts = await this.countsFor(items.map((item) => item.id));
    return items.map((item, index) => ({
      ...item,
      status: this.deriveStatus(item.totalJobs, counts[index]),
    }));
  }

  private async countsFor(messageIds: string[]) {
    const results = await Promise.all(
      messageIds.map(async (messageId) => {
        const [succeeded, failed, pending] = await Promise.all([
          this.prisma.guardianMessageRecipient.count({
            where: {
              messageId,
              status: { in: [DeliveryStatus.SENT, DeliveryStatus.DELIVERED] },
            },
          }),
          this.prisma.guardianMessageRecipient.count({
            where: { messageId, status: DeliveryStatus.FAILED },
          }),
          this.prisma.guardianMessageRecipient.count({
            where: { messageId, status: { in: [DeliveryStatus.PENDING, DeliveryStatus.QUEUED] } },
          }),
        ]);
        return { succeeded, failed, pending };
      }),
    );
    return results;
  }

  private deriveStatus(
    totalJobs: number,
    counts: { succeeded: number; failed: number; pending: number },
  ): GuardianMessageStatus['status'] {
    if (counts.pending > 0 || counts.succeeded + counts.failed < totalJobs) return 'SENDING';
    if (counts.succeeded === 0) return 'FAILED';
    if (counts.failed > 0) return 'PARTIALLY_SENT';
    return 'SENT';
  }

  /**
   * Admins and HR can address the whole school. Teachers can only address
   * guardians of the classes/sections they actually teach, so a teacher cannot
   * use the guardian endpoint to broadcast to every parent in the school.
   */
  private async assertCanTargetAudience(
    schoolId: string,
    user: { id: string; roles?: string[] } | undefined,
    audience: GuardianAudienceFilter | undefined,
  ) {
    if (!user) return;
    const roles = new Set((user.roles ?? []).map((role) => String(role).toUpperCase()));
    const privileged = [
      'SCHOOL_ADMIN',
      'ADMIN',
      'PRINCIPAL',
      'SUPER_ADMIN',
      'PLATFORM_SUPER_ADMIN',
      'HR',
      'HR_OFFICER',
    ].some((role) => roles.has(role));
    if (privileged) return;

    const teacher =
      roles.has('TEACHER') || roles.has('ACADEMIC_COORDINATOR')
        ? await this.prisma.teacher.findFirst({
            where: { schoolId, userId: user.id },
            select: {
              id: true,
              assignments: {
                where: { status: 'ACTIVE' },
                select: { sectionId: true, section: { select: { classId: true } } },
              },
            },
          })
        : null;

    if (!teacher) {
      throw new ForbiddenException(
        'You do not have permission to message guardians directly. Ask a school administrator.',
      );
    }

    const allowedClassIds = new Set(
      teacher.assignments.map((assignment) => assignment.section.classId),
    );
    const allowedSectionIds = new Set(
      teacher.assignments.map((assignment) => assignment.sectionId),
    );
    const type = String(audience?.type ?? 'ALL').toUpperCase();

    if (type === 'ALL') {
      throw new ForbiddenException(
        'Teachers can message guardians of their own classes. Select a class instead of the whole school.',
      );
    }

    if (type === 'CLASS') {
      const classIds = Array.from(
        new Set(
          [...(audience?.classIds ?? []), audience?.classId].filter(
            (value): value is string => Boolean(value),
          ),
        ),
      );
      if (classIds.length === 0) {
        throw new BadRequestException(
          'Select one of the classes you teach before sending.',
        );
      }
      if (classIds.some((classId) => !allowedClassIds.has(classId))) {
        throw new ForbiddenException(
          'You can only message guardians of the classes you teach.',
        );
      }
      if (audience?.sectionId && !allowedSectionIds.has(audience.sectionId)) {
        throw new ForbiddenException(
          'You can only message guardians of the sections you teach.',
        );
      }
      return;
    }

    if (type === 'STUDENT') {
      if (!audience?.studentId) {
        throw new BadRequestException('Select a student from one of your classes.');
      }
      const enrollment = await this.prisma.enrollment.findFirst({
        where: {
          studentId: audience.studentId,
          schoolId,
          status: 'ACTIVE',
          sectionId: { in: [...allowedSectionIds] },
        },
        select: { id: true },
      });
      if (!enrollment) {
        throw new ForbiddenException(
          'That student is not in one of your classes.',
        );
      }
      return;
    }

    throw new ForbiddenException('Select a class you teach as the audience.');
  }

  private normalizeChannels(input: unknown): GuardianMessageChannel[] {
    const allowed = new Set<string>([
      CommunicationChannel.SMS,
      CommunicationChannel.EMAIL,
      CommunicationChannel.IN_APP,
    ]);
    if (!Array.isArray(input)) return [];
    return Array.from(
      new Set(
        input
          .map((channel) => String(channel).toUpperCase())
          .filter((channel) => allowed.has(channel)),
      ),
    ) as GuardianMessageChannel[];
  }

  private async assertSmsCredits(schoolId: string, required: number) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { smsCreditBalance: true },
    });
    if (!school) throw new NotFoundException('School not found');

    const balance = Number(school.smsCreditBalance);
    if (balance < required) {
      throw new BadRequestException(
        `This message needs ${required} SMS credit${required === 1 ? '' : 's'}, but the school balance is ${balance}. Purchase SMS credits before sending.`,
      );
    }
  }

  private audienceMeta(audience?: GuardianAudienceFilter): Prisma.InputJsonValue {
    return {
      type: String(audience?.type || 'ALL').toUpperCase(),
      ...(audience?.classId ? { classId: audience.classId } : {}),
      ...(Array.isArray(audience?.classIds) && audience.classIds.length > 0
        ? { classIds: audience.classIds }
        : {}),
      ...(audience?.sectionId ? { sectionId: audience.sectionId } : {}),
      ...(audience?.studentId ? { studentId: audience.studentId } : {}),
    } as Prisma.InputJsonValue;
  }
}
