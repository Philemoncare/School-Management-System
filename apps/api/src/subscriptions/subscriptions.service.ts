import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BillingService } from './billing.service';
import { CommunicationGateway } from '../communication/gateways/communication.gateway';
import {
  BillingInterval,
  CreditSource,
  PlatformInvoiceStatus,
  PlanStatus,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import { CreatePlanDto, UpdatePlanDto } from './dto/plan.dto';
import {
  PLATFORM_CURRENCY,
  assertGhsCurrency,
  fromPesewas,
  resolvePesewas,
  toPesewas,
} from '../common/utils/money';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class SubscriptionsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private billing: BillingService,
    private readonly realtime: CommunicationGateway,
  ) {}

  private publishSubscriptionUpdate(
    schoolId: string,
    subscription: any,
    eventType: string,
    message: string,
  ) {
    if (!this.realtime || !schoolId) return;
    const payload = {
      schoolId,
      eventType,
      subscriptionId: subscription?.id ?? null,
      subscriptionStatus: subscription?.status ?? null,
      planId: subscription?.planId ?? null,
      planName: subscription?.plan?.name ?? null,
      planCode: subscription?.plan?.code ?? null,
      currentPeriodStart: subscription?.currentPeriodStart ?? null,
      currentPeriodEnd: subscription?.currentPeriodEnd ?? null,
      scheduledPlanId: subscription?.scheduledPlanId ?? null,
      scheduledChangeKind: subscription?.scheduledChangeKind ?? null,
      timestamp: new Date().toISOString(),
    };
    try {
      this.realtime.broadcastToSchool(schoolId, 'subscription.updated', payload);
      this.realtime.broadcastToPlatform('platform.subscription.updated', payload);
      this.realtime.broadcastToSchool(schoolId, 'subscription.notification', {
        type: eventType === 'SUBSCRIPTION_CANCELLED' ? 'warning' : 'success',
        title: 'Subscription updated',
        message,
        payload,
      });
    } catch {
      // Realtime delivery is best-effort; the database remains the source of truth.
    }
  }

  // --- 1. CORE POLICIES ---

  /**
   * UPGRADE POLICY
   *
   * Paying more for the rest of the current period is a real charge, so the
   * plan switch waits for a verified payment. If the prorated difference is
   * zero or negative (a cheaper plan or credits), the switch can happen
   * immediately because no money is owed.
   */
  async upgrade(schoolId: string, newPricingId: string, actorId: string) {
    const currentSub = await this.getSchoolSubscription(schoolId);
    const newPricing = await this.prisma.subscriptionPricing.findUnique({
      where: { id: newPricingId },
      include: { plan: true },
    });

    if (!newPricing || !newPricing.isActive) {
      throw new NotFoundException('New plan pricing not found');
    }
    assertGhsCurrency(newPricing.currency, 'Subscription pricing');

    const currentPesewas = resolvePesewas(
      currentSub.pricing.amountPesewas,
      currentSub.pricing.amount,
    );
    const newPesewas = resolvePesewas(newPricing.amountPesewas, newPricing.amount);

    const proration = this.billing.calculateProrationPesewas(
      currentPesewas,
      newPesewas,
      currentSub.currentPeriodStart,
      currentSub.currentPeriodEnd,
      new Date(),
    );

    const auditMetadata = {
      previousPlan: currentSub.plan.code,
      newPlan: newPricing.plan.code,
      previousPricePesewas: currentPesewas,
      newPricePesewas: newPesewas,
      prorationCreditPesewas: proration.credit,
      prorationChargePesewas: proration.charge,
      netPesewas: proration.net,
      remainingDays: proration.remainingDays,
    };

    // A cheaper or fully-credited change is safe to apply immediately.
    if (proration.net <= 0) {
      const updated = await this.prisma.$transaction(async (tx) => {
        if (proration.net < 0) {
          const credit = Math.abs(proration.net);
          await tx.subscriptionCredit.create({
            data: {
              schoolId,
              subscriptionId: currentSub.id,
              amount: fromPesewas(credit),
              amountPesewas: credit,
              currency: PLATFORM_CURRENCY,
              source: CreditSource.PRORATION,
              remainingAmount: fromPesewas(credit),
              remainingPesewas: credit,
              reason: `Proration credit from ${currentSub.plan.name} to ${newPricing.plan.name}`,
            },
          });
        }

        return tx.schoolSubscription.update({
          where: { id: currentSub.id },
          data: {
            planId: newPricing.planId,
            pricingId: newPricing.id,
            status: SubscriptionStatus.ACTIVE,
            trialStart: null,
            trialEnd: null,
            suspendedAt: null,
            endedAt: null,
            cancelledAt: null,
            cancellationReason: null,
            autoRenew: true,
            scheduledPlanId: null,
            scheduledPricingId: null,
            scheduledChangeKind: null,
          },
          include: { plan: true, pricing: true },
        });
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'SUBSCRIPTION_UPGRADED',
        module: 'SUBSCRIPTIONS',
        resourceId: currentSub.id,
        metadata: auditMetadata,
      });
      this.publishSubscriptionUpdate(
        schoolId,
        updated,
        'SUBSCRIPTION_UPGRADED',
        `Your plan was changed to ${newPricing.plan.name}.`,
      );

      return { subscription: updated, invoice: null, requiresPayment: false, proration };
    }

    const invoice = await this.prisma.$transaction(async (tx) => {
      const created = await this.createPlatformInvoice(
        tx,
        schoolId,
        currentSub.id,
        proration.net,
        `Upgrade to ${newPricing.plan.name} (prorated for the current period)`,
        {
          periodStart: currentSub.currentPeriodStart,
          periodEnd: currentSub.currentPeriodEnd,
          dueInDays: 3,
        },
      );

      await tx.schoolSubscription.update({
        where: { id: currentSub.id },
        data: {
          scheduledPlanId: newPricing.planId,
          scheduledPricingId: newPricing.id,
          scheduledChangeKind: 'UPGRADE',
        },
      });

      return created;
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SUBSCRIPTION_UPGRADE_PAYMENT_REQUESTED',
      module: 'SUBSCRIPTIONS',
      resourceId: currentSub.id,
      metadata: { ...auditMetadata, invoiceNumber: invoice.invoiceNumber },
    });

    return {
      subscription: await this.getSchoolSubscription(schoolId),
      invoice,
      requiresPayment: true,
      proration,
    };
  }

  /**
   * DOWNGRADE POLICY: delayed until the next renewal. The next renewal invoice
   * uses the cheaper plan, and the switch happens only after that invoice is
   * paid and verified.
   */
  async downgrade(schoolId: string, newPricingId: string, actorId: string) {
    const currentSub = await this.getSchoolSubscription(schoolId);
    const newPricing = await this.prisma.subscriptionPricing.findUnique({
      where: { id: newPricingId },
      include: { plan: true },
    });

    if (!newPricing) throw new NotFoundException('Target plan pricing not found');
    assertGhsCurrency(newPricing.currency, 'Subscription pricing');

    const updated = await this.prisma.schoolSubscription.update({
      where: { id: currentSub.id },
      data: {
        scheduledPlanId: newPricing.planId,
        scheduledPricingId: newPricing.id,
        scheduledChangeKind: 'DOWNGRADE',
      },
      include: { plan: true, pricing: true },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SUBSCRIPTION_DOWNGRADE_SCHEDULED',
      module: 'SUBSCRIPTIONS',
      resourceId: currentSub.id,
      metadata: {
        newPlan: newPricing.plan.code,
        effectiveDate: currentSub.currentPeriodEnd,
      },
    });
    this.publishSubscriptionUpdate(
      schoolId,
      updated,
      'SUBSCRIPTION_DOWNGRADE_SCHEDULED',
      `Downgrade to ${newPricing.plan.name} is scheduled for the end of the current billing period.`,
    );

    return updated;
  }

  async cancel(
    schoolId: string,
    mode: 'IMMEDIATE' | 'PERIOD_END',
    reason: string,
    actorId: string,
  ) {
    const sub = await this.getSchoolSubscription(schoolId);

    const data: Prisma.SchoolSubscriptionUpdateInput = {
      cancellationReason: reason,
      cancelledAt: new Date(),
      autoRenew: false,
    };

    if (mode === 'IMMEDIATE') {
      data.status = SubscriptionStatus.CANCELLED;
      data.endedAt = new Date();
    }

    const updated = await this.prisma.schoolSubscription.update({
      where: { id: sub.id },
      data,
      include: { plan: true, pricing: true },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: `SUBSCRIPTION_CANCEL_${mode}`,
      module: 'SUBSCRIPTIONS',
      resourceId: sub.id,
      metadata: { reason },
    });
    this.publishSubscriptionUpdate(
      schoolId,
      updated,
      'SUBSCRIPTION_CANCELLED',
      mode === 'IMMEDIATE'
        ? 'Your subscription was cancelled immediately. Billing remains available for renewal.'
        : 'Your subscription will cancel at the end of the current billing period.',
    );

    return updated;
  }

  // --- 2. RENEWAL & EXPIRY ---

  /**
   * Raises renewal invoices for periods that have ended. Never extends access
   * on its own: Mobile Money authorisations are per transaction, so the school
   * must approve a fresh payment. Returns the number of subscriptions handled.
   */
  async processRenewals() {
    const now = new Date();
    const expiring = await this.prisma.schoolSubscription.findMany({
      where: {
        status: SubscriptionStatus.ACTIVE,
        currentPeriodEnd: { lte: now },
        autoRenew: true,
      },
      include: { plan: true, pricing: true },
    });

    let handled = 0;
    for (const sub of expiring) {
      const existingInvoice = await this.prisma.platformInvoice.findFirst({
        where: {
          subscriptionId: sub.id,
          billingPeriodStart: sub.currentPeriodEnd,
          status: {
            in: [
              PlatformInvoiceStatus.DRAFT,
              PlatformInvoiceStatus.ISSUED,
              PlatformInvoiceStatus.OVERDUE,
            ],
          },
        },
      });

      // An unpaid upgrade request should not silently become the renewal plan.
      const scheduledIsDowngrade =
        sub.scheduledChangeKind === 'DOWNGRADE' && sub.scheduledPricingId;
      const targetPricing = scheduledIsDowngrade
        ? await this.prisma.subscriptionPricing.findUnique({
            where: { id: sub.scheduledPricingId! },
          })
        : await this.prisma.subscriptionPricing.findFirst({
            where: {
              planId: sub.planId,
              interval: sub.pricing.interval,
              isActive: true,
            },
            orderBy: { createdAt: 'desc' },
          });

      const pricing = targetPricing || sub.pricing;
      const amountPesewas = resolvePesewas(pricing.amountPesewas, pricing.amount);
      const periodStart = sub.currentPeriodEnd;
      const periodEnd =
        sub.plan.durationDays && sub.plan.durationDays > 0
          ? new Date(periodStart.getTime() + sub.plan.durationDays * DAY_MS)
          : this.billing.calculateNextBillingDate(periodStart, pricing.interval);

      await this.prisma.$transaction(async (tx) => {
        let invoice = existingInvoice;
        if (!invoice) {
          invoice = await this.createPlatformInvoice(
            tx,
            sub.schoolId,
            sub.id,
            amountPesewas,
            `Renewal: ${sub.plan.name} (${String(pricing.interval).toLowerCase()})`,
            {
              periodStart,
              periodEnd,
              dueInDays: 7,
            },
          );
          await this.applyCreditsToInvoice(tx, sub.schoolId, invoice.id);
        }

        const freshInvoice = await tx.platformInvoice.findUnique({
          where: { id: invoice.id },
        });
        const totalPesewas = resolvePesewas(freshInvoice?.totalPesewas, freshInvoice?.total);
        const paidPesewas = resolvePesewas(freshInvoice?.paidPesewas, 0);

        if (amountPesewas === 0 || paidPesewas >= totalPesewas) {
          // A free plan or fully credited renewal needs no gateway payment.
          await tx.schoolSubscription.update({
            where: { id: sub.id },
            data: {
              status: SubscriptionStatus.ACTIVE,
              currentPeriodStart: periodStart,
              currentPeriodEnd: periodEnd,
              ...(scheduledIsDowngrade
                ? {
                    planId: sub.scheduledPlanId!,
                    pricingId: sub.scheduledPricingId!,
                    scheduledPlanId: null,
                    scheduledPricingId: null,
                    scheduledChangeKind: null,
                  }
                : {}),
            },
          });
        } else {
          await tx.schoolSubscription.update({
            where: { id: sub.id },
            data: {
              status: SubscriptionStatus.PAST_DUE,
              // Give the unpaid upgrade request back so renewal uses the plan
              // the school actually holds.
              ...(sub.scheduledChangeKind === 'UPGRADE'
                ? {
                    scheduledPlanId: null,
                    scheduledPricingId: null,
                    scheduledChangeKind: null,
                  }
                : {}),
            },
          });
        }
      });

      await this.audit.log({
        schoolId: sub.schoolId,
        action: 'SUBSCRIPTION_RENEWAL_PREPARED',
        module: 'BILLING',
        resourceId: sub.id,
        metadata: {
          amountPesewas,
          currency: PLATFORM_CURRENCY,
          periodStart,
          periodEnd,
          requiresPayment: amountPesewas > 0,
          existingInvoice: Boolean(existingInvoice),
        },
      });
      handled += 1;
    }

    return handled;
  }

  // --- 3. FINANCIAL HELPERS ---

  private async applyCreditsToInvoice(
    tx: Prisma.TransactionClient,
    schoolId: string,
    invoiceId: string,
  ) {
    const invoice = await tx.platformInvoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) return 0;

    const totalPesewas = resolvePesewas(invoice.totalPesewas, invoice.total);
    let paidPesewas = resolvePesewas(invoice.paidPesewas, 0);
    let outstanding = Math.max(0, totalPesewas - paidPesewas);

    const credits = await tx.subscriptionCredit.findMany({
      where: {
        schoolId,
        currency: PLATFORM_CURRENCY,
        OR: [{ remainingPesewas: { gt: 0 } }, { remainingAmount: { gt: 0 } }],
      },
      orderBy: { createdAt: 'asc' },
    });

    for (const credit of credits) {
      if (outstanding <= 0) break;
      const available = resolvePesewas(credit.remainingPesewas, credit.remainingAmount);
      if (available <= 0) continue;

      const applied = Math.min(outstanding, available);
      const remaining = available - applied;

      await tx.subscriptionCredit.update({
        where: { id: credit.id },
        data: {
          remainingPesewas: remaining,
          remainingAmount: fromPesewas(remaining),
        },
      });

      outstanding -= applied;
      paidPesewas += applied;
    }

    await tx.platformInvoice.update({
      where: { id: invoiceId },
      data: {
        paidPesewas,
        status:
          paidPesewas >= totalPesewas
            ? PlatformInvoiceStatus.PAID
            : PlatformInvoiceStatus.ISSUED,
      },
    });

    return paidPesewas;
  }

  private async createPlatformInvoice(
    tx: Prisma.TransactionClient,
    schoolId: string,
    subId: string,
    amountPesewas: number,
    description: string,
    options?: { periodStart?: Date; periodEnd?: Date; dueInDays?: number },
  ) {
    const amount = Math.max(0, Math.round(amountPesewas));
    const now = new Date();
    const dueDate = new Date(
      now.getTime() + (options?.dueInDays ?? 7) * DAY_MS,
    );
    const invoiceNumber = `PLAT-${Date.now()}-${randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

    return tx.platformInvoice.create({
      data: {
        schoolId,
        subscriptionId: subId,
        invoiceNumber,
        description,
        issueDate: now,
        dueDate,
        billingPeriodStart: options?.periodStart || null,
        billingPeriodEnd: options?.periodEnd || null,
        subtotal: fromPesewas(amount),
        discount: 0,
        tax: 0,
        total: fromPesewas(amount),
        subtotalPesewas: amount,
        discountPesewas: 0,
        taxPesewas: 0,
        totalPesewas: amount,
        paidPesewas: 0,
        currency: PLATFORM_CURRENCY,
        status: PlatformInvoiceStatus.ISSUED,
      },
    });
  }

  // --- 4. DATA ACCESS ---

  async getSchoolSubscription(schoolId: string) {
    const sub = await this.prisma.schoolSubscription.findUnique({
      where: { schoolId },
      include: { plan: true, pricing: true },
    });
    if (!sub) throw new NotFoundException('Subscription not found');

    const [openInvoice, recentPayments] = await Promise.all([
      this.prisma.platformInvoice.findFirst({
        where: {
          schoolId,
          status: {
            in: [
              PlatformInvoiceStatus.ISSUED,
              PlatformInvoiceStatus.OVERDUE,
              PlatformInvoiceStatus.DRAFT,
            ],
          },
        },
        orderBy: { issueDate: 'asc' },
      }),
      this.prisma.platformPayment.findMany({
        where: { schoolId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          paymentReference: true,
          status: true,
          amountPesewas: true,
          currency: true,
          momoProvider: true,
          channel: true,
          paymentDate: true,
          verifiedAt: true,
        },
      }),
    ]);

    const amountPesewas = resolvePesewas(sub.pricing.amountPesewas, sub.pricing.amount);
    const currentPeriodEnd = sub.currentPeriodEnd;
    const daysRemaining = currentPeriodEnd
      ? Math.max(0, Math.ceil((currentPeriodEnd.getTime() - Date.now()) / DAY_MS))
      : 0;

    return {
      ...sub,
      pricing: {
        ...sub.pricing,
        amountPesewas,
        amount: fromPesewas(amountPesewas),
        currency: PLATFORM_CURRENCY,
      },
      daysRemaining,
      paymentStatus: openInvoice ? 'PAYMENT_DUE' : sub.status,
      openInvoice: openInvoice
        ? {
            ...openInvoice,
            totalPesewas: resolvePesewas(openInvoice.totalPesewas, openInvoice.total),
            paidPesewas: resolvePesewas(openInvoice.paidPesewas, 0),
            total: fromPesewas(
              resolvePesewas(openInvoice.totalPesewas, openInvoice.total),
            ),
            currency: PLATFORM_CURRENCY,
          }
        : null,
      recentPayments,
    };
  }

  async findAllPlans() {
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { status: PlanStatus.ACTIVE },
      include: {
        pricing: {
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { displayOrder: 'asc' },
    });

    return plans.map((plan) => ({
      ...plan,
      pricing: plan.pricing.map((pricing) => {
        const amountPesewas = resolvePesewas(pricing.amountPesewas, pricing.amount);
        return {
          ...pricing,
          amountPesewas,
          amount: fromPesewas(amountPesewas),
          currency: PLATFORM_CURRENCY,
        };
      }),
    }));
  }

  async getUsage(schoolId: string) {
    const [students, teachers, staff, subscription] = await Promise.all([
      this.prisma.student.count({ where: { schoolId, status: 'ACTIVE' } }),
      this.prisma.teacher.count({ where: { schoolId, status: 'ACTIVE' } }),
      this.prisma.staff.count({ where: { schoolId, status: 'ACTIVE' } }),
      this.prisma.schoolSubscription.findUnique({
        where: { schoolId },
        include: { plan: true },
      }),
    ]);

    const features = (subscription?.plan?.features || {}) as Record<string, any>;
    const studentLimit =
      subscription?.plan?.studentCapacity ??
      (typeof features.students === 'number' ? features.students : null);
    const staffLimit =
      subscription?.plan?.staffCapacity ??
      (typeof features.staff === 'number' ? features.staff : null);

    return {
      students,
      teachers,
      staff,
      limits: {
        students: studentLimit,
        staff: staffLimit,
      },
    };
  }

  async checkFeature(schoolId: string, featureCode: string): Promise<boolean> {
    const sub = await this.prisma.schoolSubscription.findUnique({
      where: { schoolId },
      include: { plan: true },
    });

    if (!sub) return false;
    if (sub.status === SubscriptionStatus.PENDING) return false;

    const configuredGrace =
      sub.gracePeriodDays ??
      sub.plan.gracePeriodDays ??
      Number(process.env.SUBSCRIPTION_GRACE_DAYS ?? 7);
    const graceDays = Number.isFinite(configuredGrace)
      ? Math.max(0, Number(configuredGrace))
      : 7;
    const graceMs = graceDays * DAY_MS;
    const now = Date.now();

    if (sub.status === SubscriptionStatus.TRIALING) {
      const trialEnd = sub.trialEnd ? sub.trialEnd.getTime() : null;
      if (trialEnd !== null && now > trialEnd + graceMs) return false;
    } else if (sub.status === SubscriptionStatus.PAST_DUE) {
      const periodEnd = sub.currentPeriodEnd ? sub.currentPeriodEnd.getTime() : null;
      if (periodEnd !== null && now > periodEnd + graceMs) return false;
    } else if (sub.status !== SubscriptionStatus.ACTIVE) {
      return false;
    }

    const override = await this.prisma.featureFlagOverride.findFirst({
      where: {
        schoolId,
        featureFlag: {
          name: { equals: featureCode, mode: 'insensitive' },
        },
      },
    });

    if (override) return override.isEnabled;

    const features = sub.plan.features as any;
    if (!features || typeof features !== 'object') return true;

    const codeLower = featureCode.toLowerCase();
    const codeUpper = featureCode.toUpperCase();

    if (features[codeLower] !== undefined) return !!features[codeLower];
    if (features[codeUpper] !== undefined) return !!features[codeUpper];
    if (features[featureCode] !== undefined) return !!features[featureCode];

    return true;
  }

  async listSchoolInvoices(schoolId: string) {
    const invoices = await this.prisma.platformInvoice.findMany({
      where: { schoolId },
      include: {
        payments: { orderBy: { paymentDate: 'desc' } },
      },
      orderBy: { issueDate: 'desc' },
      take: 24,
    });

    return invoices.map((invoice) => {
      const totalPesewas = resolvePesewas(invoice.totalPesewas, invoice.total);
      return {
        ...invoice,
        totalPesewas,
        paidPesewas: resolvePesewas(invoice.paidPesewas, 0),
        total: fromPesewas(totalPesewas),
        currency: PLATFORM_CURRENCY,
      };
    });
  }

  /**
   * Creates a PENDING subscription and its first invoice. The subscription is
   * deliberately not activated here - only a verified payment does that.
   */
  async subscribe(
    schoolId: string,
    planId: string,
    actorId: string,
    pricingId?: string,
  ) {
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id: planId },
      include: {
        pricing: {
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!plan || plan.pricing.length === 0) {
      throw new NotFoundException('Plan or active pricing not found');
    }
    if (plan.status === PlanStatus.ARCHIVED) {
      throw new BadRequestException('This plan is no longer available.');
    }

    const pricing = pricingId
      ? plan.pricing.find((item) => item.id === pricingId)
      : plan.pricing[0];
    if (!pricing) throw new NotFoundException('Selected pricing tier not found');
    assertGhsCurrency(pricing.currency, 'Subscription pricing');

    const existing = await this.prisma.schoolSubscription.findUnique({
      where: { schoolId },
      include: { plan: true, pricing: true },
    });

    if (
      existing &&
      (
        [
          SubscriptionStatus.ACTIVE,
          SubscriptionStatus.TRIALING,
          SubscriptionStatus.PAST_DUE,
        ] as SubscriptionStatus[]
      ).includes(existing.status)
    ) {
      if (existing.planId === planId) {
        return existing;
      }
      throw new ConflictException(
        'This school already has a subscription. Use the plan change or renewal option instead.',
      );
    }
    if (existing && existing.status === SubscriptionStatus.SUSPENDED) {
      throw new ConflictException(
        'This subscription is suspended. A platform operator must reactivate it first.',
      );
    }

    const amountPesewas = resolvePesewas(pricing.amountPesewas, pricing.amount);
    const startDate = new Date();
    const endDate =
      plan.durationDays && plan.durationDays > 0
        ? new Date(startDate.getTime() + plan.durationDays * DAY_MS)
        : this.billing.calculateNextBillingDate(startDate, pricing.interval);

    const subscription = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.schoolSubscription.upsert({
        where: { schoolId },
        update: {
          planId: plan.id,
          pricingId: pricing.id,
          status:
            amountPesewas > 0 ? SubscriptionStatus.PENDING : SubscriptionStatus.ACTIVE,
          startDate,
          currentPeriodStart: startDate,
          currentPeriodEnd: endDate,
          trialStart: null,
          trialEnd: null,
          suspendedAt: null,
          endedAt: null,
          cancelledAt: null,
          cancellationReason: null,
          autoRenew: true,
          gracePeriodDays: plan.gracePeriodDays ?? null,
          scheduledPlanId: null,
          scheduledPricingId: null,
          scheduledChangeKind: null,
        },
        create: {
          schoolId,
          planId: plan.id,
          pricingId: pricing.id,
          status:
            amountPesewas > 0 ? SubscriptionStatus.PENDING : SubscriptionStatus.ACTIVE,
          startDate,
          currentPeriodStart: startDate,
          currentPeriodEnd: endDate,
          gracePeriodDays: plan.gracePeriodDays ?? null,
        },
      });

      const openInvoice = await tx.platformInvoice.findFirst({
        where: {
          subscriptionId: sub.id,
          status: {
            in: [
              PlatformInvoiceStatus.DRAFT,
              PlatformInvoiceStatus.ISSUED,
              PlatformInvoiceStatus.OVERDUE,
            ],
          },
        },
        select: { id: true },
      });

      if (!openInvoice) {
        const invoice = await this.createPlatformInvoice(
          tx,
          schoolId,
          sub.id,
          amountPesewas,
          `Subscription: ${plan.name} (${String(pricing.interval).toLowerCase()})`,
          { periodStart: startDate, periodEnd: endDate, dueInDays: 7 },
        );

        const paidPesewas = await this.applyCreditsToInvoice(tx, schoolId, invoice.id);
        if (amountPesewas === 0 || paidPesewas >= amountPesewas) {
          await tx.schoolSubscription.update({
            where: { id: sub.id },
            data: { status: SubscriptionStatus.ACTIVE },
          });
        }
      }

      return sub;
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action:
        amountPesewas > 0 ? 'SUBSCRIPTION_PAYMENT_REQUESTED' : 'SUBSCRIPTION_CREATED',
      module: 'SUBSCRIPTIONS',
      resourceId: subscription.id,
      metadata: {
        planId: plan.id,
        pricingId: pricing.id,
        amountPesewas,
        currency: PLATFORM_CURRENCY,
        requiresPayment: amountPesewas > 0,
      },
    });

    return this.getSchoolSubscription(schoolId);
  }

  // --- 5. SUPER ADMIN METHODS ---

  private planScalars(dto: any) {
    const data: Record<string, any> = {};
    if (dto.name !== undefined) data.name = String(dto.name).trim();
    if (dto.code !== undefined) data.code = String(dto.code).trim().toUpperCase();
    if (dto.description !== undefined) data.description = dto.description || null;
    if (dto.status !== undefined) {
      const status = String(dto.status).toUpperCase();
      if (!Object.values(PlanStatus).includes(status as PlanStatus)) {
        throw new BadRequestException('Invalid plan status.');
      }
      data.status = status;
    }
    if (dto.isActive !== undefined) {
      data.status = dto.isActive ? PlanStatus.ACTIVE : PlanStatus.DRAFT;
    }
    if (dto.trialDays !== undefined) data.trialDays = Number(dto.trialDays);
    if (dto.displayOrder !== undefined) data.displayOrder = Number(dto.displayOrder);
    if (dto.durationDays !== undefined) {
      data.durationDays =
        dto.durationDays === null || dto.durationDays === ''
          ? null
          : Number(dto.durationDays);
    }
    if (dto.studentCapacity !== undefined) {
      data.studentCapacity =
        dto.studentCapacity === null || dto.studentCapacity === ''
          ? null
          : Number(dto.studentCapacity);
    }
    if (dto.staffCapacity !== undefined) {
      data.staffCapacity =
        dto.staffCapacity === null || dto.staffCapacity === ''
          ? null
          : Number(dto.staffCapacity);
    }
    if (dto.gracePeriodDays !== undefined) {
      data.gracePeriodDays =
        dto.gracePeriodDays === null || dto.gracePeriodDays === ''
          ? null
          : Number(dto.gracePeriodDays);
    }
    if (dto.features !== undefined) data.features = dto.features;
    if (dto.metadata !== undefined) data.metadata = dto.metadata;
    return data;
  }

  private pricingRows(dto: any): Array<{
    amountPesewas: number;
    interval: BillingInterval;
    isActive: boolean;
  }> {
    const raw = Array.isArray(dto.pricing)
      ? dto.pricing
      : dto.price !== undefined
        ? [
            {
              amount: dto.price,
              interval: dto.interval || BillingInterval.MONTHLY,
              isActive: true,
            },
          ]
        : [];

    return raw
      .filter((pricing: any) => pricing && pricing.amount !== undefined)
      .map((pricing: any) => {
        assertGhsCurrency(pricing.currency || PLATFORM_CURRENCY, 'Plan pricing');
        const amount = Number(pricing.amount);
        if (!Number.isFinite(amount) || amount < 0) {
          throw new BadRequestException('Plan price must be zero or greater.');
        }
        const interval = String(
          pricing.interval || BillingInterval.MONTHLY,
        ).toUpperCase() as BillingInterval;
        if (!Object.values(BillingInterval).includes(interval)) {
          throw new BadRequestException('Invalid billing interval.');
        }
        return {
          amountPesewas: toPesewas(amount),
          interval,
          isActive: pricing.isActive ?? true,
        };
      });
  }

  async createPlan(dto: CreatePlanDto, actorId: string) {
    const scalars = this.planScalars(dto);
    if (scalars.isActive === false) scalars.status = PlanStatus.DRAFT;
    const pricing = this.pricingRows(dto);

    const existing = await this.prisma.subscriptionPlan.findFirst({
      where: {
        OR: [{ code: scalars.code }, { name: scalars.name }],
      },
    });
    if (existing) {
      throw new ConflictException('A plan with this name or code already exists');
    }

    const plan = await this.prisma.subscriptionPlan.create({
      data: {
        ...(scalars as any),
        status: scalars.status || PlanStatus.ACTIVE,
        pricing: {
          create: pricing.map((row) => ({
            amount: fromPesewas(row.amountPesewas),
            amountPesewas: row.amountPesewas,
            currency: PLATFORM_CURRENCY,
            interval: row.interval,
            isActive: row.isActive,
          })),
        },
      },
      include: { pricing: true },
    });

    await this.audit.log({
      userId: actorId,
      action: 'PLAN_CREATED',
      module: 'BILLING',
      resourceId: plan.id,
      metadata: {
        planCode: plan.code,
        pricing: plan.pricing.map((row) => ({
          amountPesewas: row.amountPesewas,
          interval: row.interval,
        })),
      },
    });

    return plan;
  }

  async updatePlan(id: string, dto: UpdatePlanDto, actorId: string) {
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id },
      include: { pricing: true },
    });
    if (!plan) throw new NotFoundException('Plan not found');

    if (dto.name && dto.name !== plan.name) {
      const duplicate = await this.prisma.subscriptionPlan.findUnique({
        where: { name: dto.name },
      });
      if (duplicate) throw new ConflictException('Plan name is already in use');
    }
    if (dto.code && dto.code.toUpperCase() !== plan.code) {
      const duplicate = await this.prisma.subscriptionPlan.findUnique({
        where: { code: dto.code.toUpperCase() },
      });
      if (duplicate) throw new ConflictException('Plan code is already in use');
    }

    const scalars = this.planScalars(dto);
    if (dto.isActive !== undefined) {
      scalars.status = dto.isActive ? PlanStatus.ACTIVE : PlanStatus.DRAFT;
    }
    const pricing = this.pricingRows(dto);

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.subscriptionPlan.update({
        where: { id },
        data: scalars,
      });

      if (pricing.length > 0) {
        // Version the price: retire the old rows and create new ones. Existing
        // invoices and payments keep their own immutable amount snapshots.
        await tx.subscriptionPricing.updateMany({
          where: { planId: id },
          data: { isActive: false },
        });
        await tx.subscriptionPricing.createMany({
          data: pricing.map((row) => ({
            planId: id,
            amount: fromPesewas(row.amountPesewas),
            amountPesewas: row.amountPesewas,
            currency: PLATFORM_CURRENCY,
            interval: row.interval,
            isActive: row.isActive,
          })),
        });
      }

      await this.audit.log(
        {
          userId: actorId,
          action: 'PLAN_UPDATED',
          module: 'BILLING',
          resourceId: id,
          metadata: {
            changedFields: Object.keys(dto),
            previousPricing: plan.pricing.map((row) => ({
              id: row.id,
              amountPesewas: row.amountPesewas,
              interval: row.interval,
            })),
            newPricing: pricing,
          },
        },
        tx,
      );

      return result;
    });

    return this.prisma.subscriptionPlan.findUnique({
      where: { id: updated.id },
      include: { pricing: { orderBy: { createdAt: 'asc' } } },
    });
  }
}
