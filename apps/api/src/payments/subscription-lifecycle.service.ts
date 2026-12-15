import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { EmailProvider } from '../communication/providers/email.provider';
import { CommunicationGateway } from '../communication/gateways/communication.gateway';
import { formatGhs, resolvePesewas } from '../common/utils/money';

const DAY_MS = 24 * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

function graceDaysFor(subscription: any): number {
  const configured =
    subscription.gracePeriodDays ??
    subscription.plan?.gracePeriodDays ??
    Number(process.env.SUBSCRIPTION_GRACE_DAYS ?? 7);
  return Number.isFinite(configured) ? Math.max(0, Number(configured)) : 7;
}

/**
 * Drives the subscription lifecycle without assuming a reusable Mobile Money
 * mandate:
 *  - sends renewal reminders before expiry,
 *  - raises a fresh renewal invoice when a period ends,
 *  - moves the school into PAST_DUE and a configurable grace window,
 *  - expires the subscription once the grace window closes.
 *
 * Nothing here extends a paid period. Only a verified payment does that.
 */
@Injectable()
export class SubscriptionLifecycleService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SubscriptionLifecycleService.name);
  private timer?: NodeJS.Timeout;
  private initialTimer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly subscriptions: SubscriptionsService,
    private readonly email: EmailProvider,
    private readonly realtime: CommunicationGateway,
  ) {}

  private publishRealtime(schoolId: string, event: string, payload: Record<string, any>) {
    if (!this.realtime || !schoolId) return;
    try {
      this.realtime.broadcastToSchool(schoolId, event, payload);
      this.realtime.broadcastToPlatform('platform.subscription.updated', payload);
      if (event !== 'platform.subscription.updated') {
        this.realtime.broadcastToPlatform('platform.billing.updated', payload);
      }
    } catch (error: any) {
      this.logger.warn(`Realtime lifecycle broadcast failed: ${error?.message || error}`);
    }
  }

  onApplicationBootstrap() {
    if (String(process.env.SUBSCRIPTION_LIFECYCLE_ENABLED || 'true') === 'false') {
      return;
    }
    this.initialTimer = setTimeout(() => {
      void this.runOnce('startup');
    }, 20_000);
    this.initialTimer.unref?.();
    this.timer = setInterval(() => {
      void this.runOnce('scheduled');
    }, SWEEP_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.initialTimer) clearTimeout(this.initialTimer);
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(trigger: 'startup' | 'scheduled' | 'manual' = 'manual') {
    if (this.running) return { skipped: true };
    this.running = true;
    try {
      const reminders = await this.sendReminders();
      const renewals = await this.subscriptions.processRenewals();
      const expiries = await this.expireSubscriptions();
      const result = { trigger, reminders, renewals, expiries };
      if (reminders || renewals || expiries) {
        this.logger.log(
          `Subscription lifecycle (${trigger}): ${reminders} reminders, ${renewals} renewals, ${expiries} expiries.`,
        );
      }
      return result;
    } catch (error: any) {
      this.logger.error(
        `Subscription lifecycle (${trigger}) failed: ${error?.message || error}`,
        error?.stack,
      );
      return { trigger, error: String(error?.message || error) };
    } finally {
      this.running = false;
    }
  }

  private async sendReminders() {
    const now = new Date();
    const horizon = new Date(now.getTime() + 7 * DAY_MS);

    const subscriptions = await this.prisma.schoolSubscription.findMany({
      where: {
        status: {
          in: [
            SubscriptionStatus.ACTIVE,
            SubscriptionStatus.TRIALING,
            SubscriptionStatus.PAST_DUE,
          ],
        },
        OR: [
          { currentPeriodEnd: { gte: now, lte: horizon } },
          { trialEnd: { gte: now, lte: horizon } },
        ],
      },
      include: { plan: true, pricing: true, school: true },
    });

    let sent = 0;
    for (const subscription of subscriptions) {
      const end =
        subscription.status === SubscriptionStatus.TRIALING
          ? subscription.trialEnd || subscription.currentPeriodEnd
          : subscription.currentPeriodEnd;
      if (!end) continue;

      const daysRemaining = Math.max(
        0,
        Math.ceil((end.getTime() - now.getTime()) / DAY_MS),
      );
      const stage = daysRemaining <= 1 ? 'T-1' : daysRemaining <= 3 ? 'T-3' : 'T-7';
      const stageKey = `${stage}:${end.toISOString().slice(0, 10)}`;
      if (subscription.reminderStage === stageKey) continue;

      const amountPesewas = resolvePesewas(
        subscription.pricing?.amountPesewas,
        subscription.pricing?.amount,
      );
      const overdue = subscription.status === SubscriptionStatus.PAST_DUE;
      const subject = overdue
        ? `${subscription.school.name}: subscription payment overdue`
        : `${subscription.school.name}: ${daysRemaining} day${
            daysRemaining === 1 ? '' : 's'
          } left on your plan`;
      const body = [
        `Hello ${subscription.school.name},`,
        '',
        overdue
          ? `Your ${subscription.plan.name} subscription is past its renewal date. A renewal invoice is waiting in your billing dashboard.`
          : `Your ${subscription.plan.name} subscription ${
              subscription.status === SubscriptionStatus.TRIALING
                ? 'trial'
                : 'plan'
            } ends on ${end.toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })} (${daysRemaining} day${daysRemaining === 1 ? '' : 's'} remaining).`,
        '',
        `Renewal price: ${formatGhs(amountPesewas)} (GHS).`,
        'Mobile Money payments are authorised per transaction, so a new payment request is required for each renewal.',
        '',
        'Open your SchoolMA billing dashboard to review the invoice and pay with MTN Mobile Money, Telecel Cash or AT Money.',
        '',
        'SchoolMA Billing',
      ].join('\n');

      let delivery = 'skipped';
      if (subscription.school.email) {
        try {
          await this.email.send({
            to: subscription.school.email,
            subject,
            body,
          });
          delivery = 'sent';
          sent += 1;
        } catch (error: any) {
          delivery = `failed: ${String(error?.message || error).slice(0, 120)}`;
        }
      }

      await this.prisma.schoolSubscription.update({
        where: { id: subscription.id },
        data: { lastReminderAt: now, reminderStage: stageKey },
      });

      await this.audit.log({
        schoolId: subscription.schoolId,
        action: 'SUBSCRIPTION_RENEWAL_REMINDER',
        module: 'BILLING',
        resourceId: subscription.id,
        metadata: {
          stage,
          daysRemaining,
          periodEnd: end,
          amountPesewas,
          currency: 'GHS',
          delivery,
        },
      });

      const reminderPayload = {
        schoolId: subscription.schoolId,
        subscriptionId: subscription.id,
        planId: subscription.planId,
        planName: subscription.plan?.name,
        subscriptionStatus: subscription.status,
        currentPeriodEnd: end,
        daysRemaining,
        reminderStage: stage,
        amountPesewas,
        currency: 'GHS',
        timestamp: now.toISOString(),
      };
      this.publishRealtime(subscription.schoolId, 'subscription.updated', reminderPayload);
      this.realtime?.broadcastToSchool(subscription.schoolId, 'subscription.notification', {
        type: overdue ? 'error' : 'warning',
        title: overdue ? 'Subscription payment overdue' : 'Upcoming subscription renewal',
        message: overdue
          ? `${subscription.plan?.name || 'Your plan'} is past its renewal date. Pay the renewal invoice to keep full access.`
          : `${daysRemaining} day${daysRemaining === 1 ? '' : 's'} left on your ${subscription.plan?.name || 'plan'}. Renew to avoid interruption.`,
        payload: reminderPayload,
      });
    }

    return sent;
  }

  private async expireSubscriptions() {
    const now = new Date();
    const candidates = await this.prisma.schoolSubscription.findMany({
      where: {
        status: {
          in: [
            SubscriptionStatus.ACTIVE,
            SubscriptionStatus.TRIALING,
            SubscriptionStatus.PAST_DUE,
            SubscriptionStatus.CANCELLED,
          ],
        },
      },
      include: { plan: true, pricing: true },
    });

    let expired = 0;
    for (const subscription of candidates) {
      const end =
        subscription.status === SubscriptionStatus.TRIALING
          ? subscription.trialEnd || subscription.currentPeriodEnd
          : subscription.currentPeriodEnd;
      if (!end) continue;

      const grace = graceDaysFor(subscription);
      const expiresAt = end.getTime() + grace * DAY_MS;

      const shouldExpire =
        subscription.status === SubscriptionStatus.CANCELLED
          ? now.getTime() >= end.getTime()
          : now.getTime() > expiresAt;

      if (!shouldExpire) continue;

      await this.prisma.schoolSubscription.update({
        where: { id: subscription.id },
        data: {
          status: SubscriptionStatus.EXPIRED,
          endedAt: now,
          autoRenew: false,
        },
      });

      await this.audit.log({
        schoolId: subscription.schoolId,
        action: 'SUBSCRIPTION_EXPIRED',
        module: 'BILLING',
        resourceId: subscription.id,
        metadata: {
          previousStatus: subscription.status,
          periodEnd: end,
          graceDays: grace,
          plan: subscription.plan?.code,
        },
      });

      const expiredPayload = {
        schoolId: subscription.schoolId,
        subscriptionId: subscription.id,
        planId: subscription.planId,
        planName: subscription.plan?.name,
        subscriptionStatus: SubscriptionStatus.EXPIRED,
        previousStatus: subscription.status,
        currentPeriodEnd: end,
        graceDays: grace,
        timestamp: now.toISOString(),
      };
      this.publishRealtime(subscription.schoolId, 'subscription.updated', expiredPayload);
      this.realtime?.broadcastToSchool(subscription.schoolId, 'subscription.notification', {
        type: 'error',
        title: 'Subscription expired',
        message:
          'Your school subscription has expired and operational access is restricted. Renew in Subscription & Billing to restore access. Your records remain safe.',
        payload: expiredPayload,
      });
      expired += 1;
    }

    return expired;
  }
}
