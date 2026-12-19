import { Injectable, Logger } from '@nestjs/common';
import {
  CommunicationChannel,
  DeliveryStatus,
  NotificationStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SmsService } from '../sms/sms.service';
import { EmailProvider } from './providers/email.provider';
import { SmsProvider } from './providers/sms.provider';
import { smsSegmentCount } from '../common/utils/sms-segments';

/**
 * Sends one guardian-message recipient row and records the outcome.
 *
 * Shared by the BullMQ processor and the no-Redis inline fallback so a message
 * behaves identically whether or not the queue is available. The row is the
 * unit of work, which makes retries safe: an already-sent row is skipped.
 */
@Injectable()
export class GuardianDeliveryService {
  private readonly logger = new Logger(GuardianDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailProvider: EmailProvider,
    private readonly smsProvider: SmsProvider,
    private readonly smsService: SmsService,
  ) {}

  async deliver(
    recipientId: string,
    options: { throwOnRetryable?: boolean } = {},
  ): Promise<{ success: boolean; retryable?: boolean; code?: string }> {
    const recipient = await this.prisma.guardianMessageRecipient.findUnique({
      where: { id: recipientId },
      include: {
        message: {
          select: { id: true, schoolId: true, subject: true, content: true },
        },
      },
    });

    if (!recipient) {
      this.logger.warn(`Guardian recipient ${recipientId} no longer exists; nothing sent.`);
      return { success: false };
    }
    if (recipient.sentAt) {
      return { success: recipient.status !== DeliveryStatus.FAILED };
    }

    // Optimistic claim on attemptCount: only one worker can advance the row
    // from the attemptCount it just read, so two concurrent queue consumers or
    // a retry racing a worker cannot both call the provider for the same row.
    const claim = await this.prisma.guardianMessageRecipient.updateMany({
      where: {
        id: recipientId,
        sentAt: null,
        attemptCount: recipient.attemptCount,
        status: { in: [DeliveryStatus.PENDING, DeliveryStatus.QUEUED, DeliveryStatus.FAILED] },
      },
      data: { attemptCount: { increment: 1 } },
    });
    if (claim.count === 0) {
      this.logger.warn(`Guardian recipient ${recipientId} is already being delivered; skipping duplicate worker.`);
      return { success: false, code: 'DELIVERY_IN_PROGRESS' };
    }

    const message = recipient.message;
    const isSmsChannel = recipient.channel === CommunicationChannel.SMS;

    let result: {
      success: boolean;
      reference?: string;
      error?: string;
      code?: string;
      senderId?: string;
      providerStatus?: number;
      providerResponse?: string;
      retryable?: boolean;
    } = {
      success: false,
      reference: '',
      error: 'This recipient has no address for the selected channel.',
      code: 'MISSING_RECIPIENT_ADDRESS',
    };
    let smsSegments = 0;

    if (isSmsChannel) {
      if (!recipient.phone) {
        result = {
          success: false,
          error: 'This guardian has no phone number on record.',
          code: 'MISSING_PHONE',
        };
      } else {
        smsSegments = smsSegmentCount(message.content).segments;
        const school = await this.prisma.school.findUnique({
          where: { id: message.schoolId },
          select: { smsCreditBalance: true },
        });
        const availableCredits = Number(school?.smsCreditBalance ?? 0);
        if (availableCredits < smsSegments) {
          result = {
            success: false,
            error: `This message needs ${smsSegments} SMS credit${smsSegments === 1 ? '' : 's'}, but the school balance is ${availableCredits}. Purchase SMS credits before sending.`,
            code: 'INSUFFICIENT_SMS_CREDITS',
          };
        } else {
          result = await this.smsProvider.send({
            to: recipient.phone,
            message: message.content,
            schoolId: message.schoolId,
          });
        }
      }
    } else if (recipient.channel === CommunicationChannel.EMAIL) {
      if (!recipient.email) {
        result = {
          success: false,
          error: 'This guardian has no email address on record.',
          code: 'MISSING_EMAIL',
        };
      } else {
        result = await this.emailProvider.send({
          to: recipient.email,
          subject: message.subject || 'Message from your school',
          body: message.content,
          schoolId: message.schoolId,
        });
      }
    } else if (recipient.channel === CommunicationChannel.IN_APP) {
      result = await this.deliverInApp(recipient);
    }

    // Provider acceptance is SENT, never DELIVERED: only the recipient's own
    // client or a provider receipt can confirm delivery.
    const external =
      recipient.channel === CommunicationChannel.SMS ||
      recipient.channel === CommunicationChannel.EMAIL;
    const status = !result.success
      ? DeliveryStatus.FAILED
      : external
        ? DeliveryStatus.SENT
        : DeliveryStatus.DELIVERED;

    await this.prisma.guardianMessageRecipient.update({
      where: { id: recipientId },
      data: {
        status,
        providerRef: result.reference || null,
        errorCode: result.code ?? null,
        errorMessage: result.success ? null : result.error ?? null,
        providerStatus: result.providerStatus ?? null,
        providerResponse: result.providerResponse ?? null,
        sentAt: result.success ? new Date() : null,
        deliveredAt: status === DeliveryStatus.DELIVERED ? new Date() : null,
        failedAt: result.success ? null : new Date(),
        ...(isSmsChannel
          ? {
              smsSegments,
              smsCreditsCost: smsSegments,
              smsSenderId: result.senderId ?? null,
            }
          : {}),
        // Clear the schedule marker once delivery has been attempted so a
        // batch flush can never pick the same recipient up again.
        scheduledFor: null,
      },
    });

    if (isSmsChannel && result.success) {
      await this.chargeOnce(recipientId, message.schoolId, smsSegments);
    }

    if (!result.success && result.retryable && options.throwOnRetryable) {
      throw Object.assign(
        new Error(result.error || `Delivery failed (${result.code || 'UNKNOWN'})`),
        { retryable: true, code: result.code },
      );
    }

    await this.advanceMessage(message.id);
    return {
      success: result.success,
      ...(result.retryable ? { retryable: true } : {}),
      ...(result.code ? { code: result.code } : {}),
    };
  }

  private async deliverInApp(recipient: {
    userId: string | null;
    attendanceEvent?: string | null;
    message: { schoolId: string; subject: string | null; content: string };
  }): Promise<{ success: boolean; reference?: string; error?: string; code?: string }> {
    if (!recipient.userId) {
      return {
        success: false,
        error: 'This guardian has no portal account, so an in-app message cannot be delivered.',
        code: 'NO_PORTAL_ACCOUNT',
      };
    }

    const notificationType = recipient.attendanceEvent
      ? `STUDENT_${recipient.attendanceEvent}`
      : 'GUARDIAN_MESSAGE';
    const notification = await this.prisma.notification.create({
      data: {
        schoolId: recipient.message.schoolId,
        userId: recipient.userId,
        notificationType,
        title: recipient.message.subject?.trim() || 'Message from your school',
        content: recipient.message.content,
        priority: recipient.attendanceEvent === 'ABSENT' ? 'HIGH' : 'NORMAL',
        status: NotificationStatus.SENT,
      },
    });

    await this.prisma.notificationDelivery.create({
      data: {
        notificationId: notification.id,
        channel: CommunicationChannel.IN_APP,
        provider: 'SchooMA',
        status: DeliveryStatus.DELIVERED,
        deliveredAt: new Date(),
        attemptCount: 1,
        lastAttemptAt: new Date(),
      },
    });

    return { success: true, reference: notification.id };
  }

  /**
   * Deduct a guardian-message SMS exactly once. The claim update is the lock:
   * a concurrent retry cannot match `smsChargedAt: null` twice, so the school
   * is never billed for the same message segment twice.
   */
  private async chargeOnce(recipientId: string, schoolId: string, segments: number): Promise<void> {
    if (segments <= 0) return;

    const claim = await this.prisma.guardianMessageRecipient.updateMany({
      where: { id: recipientId, smsChargedAt: null },
      data: { smsChargedAt: new Date() },
    });
    if (claim.count !== 1) return;

    try {
      const charge = await this.smsService.chargeSmsCredits({
        schoolId,
        credits: segments,
        resourceId: recipientId,
        resourceType: 'GUARDIAN_MESSAGE',
        segments,
      });
      if (!charge.charged) {
        this.logger.warn(
          `Guardian message ${recipientId} was accepted by the provider but could not be charged: ${charge.reason}`,
        );
        // Allow a later reconciliation to attempt the charge again rather than
        // recording a charge that never happened.
        await this.prisma.guardianMessageRecipient.updateMany({
          where: { id: recipientId, smsChargedAt: { not: null } },
          data: { smsChargedAt: null },
        });
      }
    } catch (error: any) {
      await this.prisma.guardianMessageRecipient.updateMany({
        where: { id: recipientId, smsChargedAt: { not: null } },
        data: { smsChargedAt: null },
      });
      this.logger.error(
        `Failed to record SMS charge for guardian message ${recipientId}: ${error?.message}`,
      );
    }
  }

  /** Recomputes the parent message's counters from recipient rows. */
  private async advanceMessage(messageId: string) {
    const [succeeded, failed, total] = await Promise.all([
      this.prisma.guardianMessageRecipient.count({
        where: { messageId, status: { in: [DeliveryStatus.SENT, DeliveryStatus.DELIVERED] } },
      }),
      this.prisma.guardianMessageRecipient.count({
        where: { messageId, status: DeliveryStatus.FAILED },
      }),
      this.prisma.guardianMessageRecipient.count({ where: { messageId } }),
    ]);
    const message = await this.prisma.guardianMessage.findUnique({
      where: { id: messageId },
      select: { totalJobs: true },
    });
    if (!message) return;
    const totalJobs = Math.max(message.totalJobs || 0, total);

    await this.prisma.guardianMessage.update({
      where: { id: messageId },
      data: {
        processedJobs: succeeded + failed,
        succeededJobs: succeeded,
        failedJobs: failed,
      },
    });
  }
}
