import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { SmsService } from '../../sms/sms.service';
import { TemplateService } from '../template.service';
import { EmailProvider } from '../providers/email.provider';
import { SmsProvider } from '../providers/sms.provider';
import { smsSegmentCount } from '../../common/utils/sms-segments';
import { CommunicationChannel, DeliveryStatus } from '@prisma/client';
import { Logger } from '@nestjs/common';
import { GuardianDeliveryService } from '../guardian-delivery.service';

@Processor('notifications')
export class NotificationProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationProcessor.name);

  constructor(
    private prisma: PrismaService,
    private templateService: TemplateService,
    private emailProvider: EmailProvider,
    private smsProvider: SmsProvider,
    private smsService: SmsService,
    private guardianDelivery: GuardianDeliveryService,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    if (job.name === 'send-delivery') {
      return this.handleSendDelivery(job.data);
    }
    if (job.name === 'process-communication') {
      return this.handleProcessCommunication(job.data);
    }
    if (job.name === 'guardian-message-recipient') {
      const maxAttempts = job.opts?.attempts ?? 1;
      return this.guardianDelivery.deliver(job.data.recipientId, {
        throwOnRetryable: job.attemptsMade + 1 < maxAttempts,
      });
    }
  }

  async handleProcessCommunication(data: any) {
    const { communicationId, userId, channel, data: variables } = data;

    const comm = await this.prisma.communication.findUnique({
      where: { id: communicationId }
    });

    if (!comm) return;
    if (comm.status === 'CANCELLED') return;

    // Idempotency: BullMQ can redeliver a job, and the inline fallback can run
    // the same recipient/channel twice if a request is retried. If a delivery
    // for this communication/user/channel already exists, skip creating a
    // second notification and sending a duplicate message.
    const existing = await this.prisma.notification.findFirst({
      where: {
        communicationId,
        userId,
        notificationType: 'OPERATIONAL_COMMUNICATION',
        deliveries: { some: { channel } },
      },
      select: { id: true },
    });
    if (existing) {
      return { skipped: true, notificationId: existing.id };
    }

    const renderVars = variables ?? {};
    // Create a notification record linked to the communication intent
    const notification = await this.prisma.notification.create({
      data: {
        schoolId: comm.schoolId,
        userId,
        communicationId,
        notificationType: 'OPERATIONAL_COMMUNICATION',
        title: this.templateService.render(comm.title, renderVars),
        content: this.templateService.render(comm.content, renderVars),
        priority: comm.priority,
        status: 'PENDING'
      }
    });

    const delivery = await this.prisma.notificationDelivery.create({
      data: {
        notificationId: notification.id,
        channel,
        status: 'PENDING'
      }
    });

    // Reuse delivery logic
    return this.handleSendDelivery({
      deliveryId: delivery.id,
      channel,
      recipientId: userId,
      templateVersionId: comm.templateVersionId, // Might be null if manual content
      data: renderVars,
      manualContent: {
        subject: comm.subject ? this.templateService.render(comm.subject, renderVars) : undefined,
        body: this.templateService.render(comm.content, renderVars)
      }
    });
  }

  private async handleSendDelivery(data: any) {
    const { deliveryId, channel, recipientId, templateVersionId, data: variables, manualContent } = data;

    const [delivery, recipient, templateVersion] = await Promise.all([
      this.prisma.notificationDelivery.findUnique({
        where: { id: deliveryId },
        include: { notification: { select: { schoolId: true, communicationId: true } } },
      }),
      this.prisma.user.findUnique({ where: { id: recipientId } }),
      templateVersionId ? this.prisma.notificationTemplateVersion.findUnique({ where: { id: templateVersionId } }) : Promise.resolve(null),
    ]);

    if (!delivery || !recipient) {
      this.logger.error(`Missing data for delivery ${deliveryId}`);
      return;
    }
    if (!templateVersion && !manualContent) {
      this.logger.error(`Missing template or manual content for delivery ${deliveryId}`);
      return;
    }
    if (delivery.status === DeliveryStatus.SENT || delivery.status === DeliveryStatus.DELIVERED) {
      return { success: true, skipped: true };
    }

    // Atomic claim: only one worker may move a delivery out of PENDING (or
    // recover a QUEUED row whose worker crashed more than five minutes ago).
    // This closes the duplicate-send window when BullMQ retries or two workers
    // pick up the same job. Legacy direct "QUEUED" rows are claimed if stale.
    const staleBefore = new Date(Date.now() - 5 * 60 * 1000);
    const claim = await this.prisma.notificationDelivery.updateMany({
      where: {
        id: deliveryId,
        OR: [
          { status: DeliveryStatus.PENDING },
          { status: DeliveryStatus.QUEUED, lastAttemptAt: { lt: staleBefore } },
        ],
      },
      data: {
        status: DeliveryStatus.QUEUED,
        attemptCount: { increment: 1 },
        lastAttemptAt: new Date(),
      },
    });
    if (claim.count === 0) {
      return { success: true, skipped: true };
    }

    const schoolId = delivery.notification?.schoolId ?? null;
    const communicationId = delivery.notification?.communicationId ?? null;

    try {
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
        error: '',
      };

      const body = manualContent?.body || this.templateService.render(templateVersion!.body, variables ?? {});
      const subject = manualContent?.subject || (templateVersion?.subject ? this.templateService.render(templateVersion.subject, variables ?? {}) : undefined);

      // For direct messages, the target address is stored in directTarget.
      // Otherwise, use the recipient user's contact details.
      const directTarget = (data as any)?.directTarget;

      let smsSegments = 0;
      let smsCreditsCost = 0;

      if (channel === CommunicationChannel.EMAIL) {
        result = await this.emailProvider.send({
          to: directTarget || recipient.email,
          subject: subject || 'Notification',
          body,
          ...(schoolId ? { schoolId } : {}),
        });
      } else if (channel === CommunicationChannel.SMS) {
        const phone = directTarget || (await this.resolveUserPhone(recipient.id, recipient.phone));
        if (!phone) {
          result = {
            success: false,
            code: 'MISSING_PHONE',
            error: 'Recipient has no phone number on record.',
          };
        } else {
          const seg = smsSegmentCount(body);
          smsSegments = seg.segments;
          smsCreditsCost = seg.segments; // 1 credit per segment; refine per provider rate card

          // Never hand a message to the provider the school cannot pay for:
          // the post-send ledger charge would refuse it, giving away a free SMS.
          const school = schoolId
            ? await this.prisma.school.findUnique({
                where: { id: schoolId },
                select: { smsCreditBalance: true },
              })
            : null;
          const available = Number(school?.smsCreditBalance ?? 0);
          if (schoolId && available < smsSegments) {
            result = {
              success: false,
              code: 'INSUFFICIENT_SMS_CREDITS',
              error: `This message needs ${smsSegments} SMS credit${smsSegments === 1 ? '' : 's'}, but the school balance is ${available}. Purchase SMS credits before sending.`,
            };
          } else {
            result = await this.smsProvider.send({
              to: phone,
              message: body,
              ...(schoolId ? { schoolId } : {}),
            });
          }
        }
      } else if (channel === CommunicationChannel.WEBSOCKET) {
        // A real socket push is a genuine delivery once acknowledged by the gateway.
        result = { success: true, reference: 'ws-broadcast' };
      } else if (channel === CommunicationChannel.IN_APP) {
        // In-app is "delivered" as soon as it's in the database.
        result = { success: true, reference: 'db-record' };
      } else {
        result = {
          success: false,
          code: 'UNSUPPORTED_CHANNEL',
          error: `Channel ${channel} is not supported for delivery.`,
        };
      }

      // A provider (SMS/email) handing a message to the network only proves
      // *acceptance*, not delivery. We therefore record SENT and reserve
      // DELIVERED for channels we can truly confirm (IN_APP/WEBSOCKET) or a
      // future provider delivery receipt.
      const isExternalChannel =
        channel === CommunicationChannel.SMS || channel === CommunicationChannel.EMAIL;
      const finalStatus: DeliveryStatus = !result.success
        ? 'FAILED'
        : isExternalChannel
          ? 'SENT'
          : 'DELIVERED';

      await this.prisma.notificationDelivery.update({
        where: { id: deliveryId },
        data: {
          status: finalStatus,
          providerRef: result.reference,
          errorCode: result.code ?? null,
          errorMessage: result.error,
          providerStatus: result.providerStatus ?? null,
          providerResponse: result.providerResponse ?? null,
          sentAt: result.success && isExternalChannel ? new Date() : null,
          deliveredAt: finalStatus === 'DELIVERED' ? new Date() : null,
          failedAt: !result.success ? new Date() : null,
          ...(channel === CommunicationChannel.SMS
            ? {
                smsSegments,
                smsSenderId: result.senderId ?? null,
              }
            : {}),
        },
      });

      // Charge SMS credits only for a provider-accepted SMS, segment-aware,
      // once per delivery (guarded by smsChargedAt so a retry can never
      // double-charge) and through the audited ledger in SmsService.
      if (
        channel === CommunicationChannel.SMS &&
        result.success &&
        schoolId &&
        !delivery.smsChargedAt
      ) {
        try {
          const charge = await this.smsService.chargeSmsDelivery({
            schoolId,
            credits: smsCreditsCost,
            deliveryId,
            segments: smsSegments,
          });
          if (!charge.charged) {
            this.logger.warn(
              `Delivery ${deliveryId} accepted by provider but could not be charged: ${charge.reason}`,
            );
          }
        } catch (chargeErr: any) {
          this.logger.error(
            `Failed to record SMS charge for delivery ${deliveryId}: ${chargeErr?.message}`,
          );
        }
      }

      await this.syncNotificationStatus(delivery.notificationId);

      // Maintain truthful campaign-level progress when this delivery belongs to
      // a bulk communication.
      if (communicationId) {
        await this.prisma.communication.update({
          where: { id: communicationId },
          data: {
            processedJobs: { increment: 1 },
            succeededJobs: { increment: result.success ? 1 : 0 },
            failedJobs: { increment: result.success ? 0 : 1 },
          },
        });
        await this.maybeFinalizeCommunication(communicationId);
      }

      return result;
    } catch (error: any) {
      // Record the failure and do NOT rethrow. Rethrowing asks BullMQ to retry
      // automatically, but at this point we do not know whether the provider
      // accepted the request (for example a timeout after submission), so an
      // automatic retry risks a duplicate SMS/email. Failed deliveries remain
      // visible in the delivery log for an explicit, audited manual retry.
      this.logger.error(`Failed to process delivery ${deliveryId}: ${error.message}`);
      await this.prisma.notificationDelivery.updateMany({
        where: { id: deliveryId, status: DeliveryStatus.QUEUED },
        data: {
          status: 'FAILED',
          errorMessage: error.message,
          failedAt: new Date(),
        },
      });
      await this.syncNotificationStatus(delivery.notificationId);
      if (communicationId) {
        await this.prisma.communication.update({
          where: { id: communicationId },
          data: { processedJobs: { increment: 1 }, failedJobs: { increment: 1 } },
        });
        await this.maybeFinalizeCommunication(communicationId);
      }
      return { success: false, error: error.message };
    }
  }

  /**
   * Derives the parent Notification status from its delivery rows. An external
   * channel only reaches SENT after provider acceptance; a Notification with
   * at least one accepted/channel-confirmed delivery is SENT, one whose
   * deliveries have all terminally failed is FAILED, otherwise it stays PENDING.
   */
  private async syncNotificationStatus(notificationId: string) {
    const deliveries = await this.prisma.notificationDelivery.findMany({
      where: { notificationId },
      select: { status: true },
    });
    if (deliveries.length === 0) return;
    let status: 'SENT' | 'FAILED' | 'PENDING' = 'PENDING';
    if (deliveries.some((d) => d.status === DeliveryStatus.SENT || d.status === DeliveryStatus.DELIVERED)) {
      status = 'SENT';
    } else if (deliveries.every((d) => d.status === DeliveryStatus.FAILED)) {
      status = 'FAILED';
    }
    await this.prisma.notification.updateMany({
      where: { id: notificationId, status: { not: status } },
      data: { status },
    });
  }

  /**
   * Resolves a phone number for a user, checking Student, Guardian, or Staff
   * profiles if User.phone is not populated.
   */
  private async resolveUserPhone(userId: string, userPhone?: string | null): Promise<string | null> {
    if (userPhone?.trim()) return userPhone.trim();

    const [student, guardian, staff] = await Promise.all([
      this.prisma.student.findFirst({
        where: { userId },
        select: { guardians: { select: { guardian: { select: { phone: true } } } } },
      }),
      this.prisma.guardian.findFirst({
        where: { userId },
        select: { phone: true },
      }),
      this.prisma.staff.findFirst({
        where: { userId },
        select: { phone: true },
      }),
    ]);

    if (student?.guardians?.[0]?.guardian?.phone?.trim()) {
      return student.guardians[0].guardian.phone.trim();
    }
    if (guardian?.phone?.trim()) return guardian.phone.trim();
    if (staff?.phone?.trim()) return staff.phone.trim();

    return null;
  }

  /**
   * Flips a communication out of SENDING once every queued recipient/channel
   * job has settled, using an aggregate that reflects the real outcomes rather
   * than the moment the jobs were enqueued.
   */
  private async maybeFinalizeCommunication(communicationId: string) {
    const comm = await this.prisma.communication.findUnique({
      where: { id: communicationId },
      select: { status: true, totalJobs: true, processedJobs: true, succeededJobs: true, failedJobs: true },
    });
    if (!comm || comm.totalJobs <= 0) return;
    if (comm.processedJobs < comm.totalJobs) return;
    if (comm.status !== 'SENDING') return;

    let status: 'SENT' | 'PARTIALLY_SENT' | 'FAILED';
    if (comm.succeededJobs === 0) {
      status = 'FAILED';
    } else if (comm.failedJobs > 0) {
      status = 'PARTIALLY_SENT';
    } else {
      status = 'SENT';
    }

    const finalized = await this.prisma.communication.updateMany({
      where: { id: communicationId, status: 'SENDING' },
      data: { status, sentAt: new Date() },
    });
    if (finalized.count === 0) return;
  }
}
