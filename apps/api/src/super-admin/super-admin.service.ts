import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EmailProvider } from '../communication/providers/email.provider';
import { SmsProvider } from '../communication/providers/sms.provider';
import { SmsService } from '../sms/sms.service';
import { GrantSmsCreditsDto } from '../sms/dto/sms-package.dto';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { PaystackClient } from '../payments/paystack.client';
import { CommunicationGateway } from '../communication/gateways/communication.gateway';
import {
  PLATFORM_CURRENCY,
  fromPesewas,
  resolvePesewas,
  toPesewas,
} from '../common/utils/money';
import {
  endOfDayForDateKey,
  lastNMonthsInTimeZone,
  monthKeyInTimeZone,
  startOfDayForDateKey,
  startOfMonthInTimeZone,
} from '../common/utils/localization';
import {
  AnnouncementStatus,
  BillingInterval,
  CommunicationChannel,
  DeliveryStatus,
  IncidentStatus,
  MaintenanceStatus,
  NotificationPriority,
  NotificationStatus,
  PlatformInvoiceStatus,
  PlatformPaymentStatus,
  PlanStatus,
  Prisma,
  SchoolStatus,
  SecuritySeverity,
  SessionStatus,
  SubscriptionStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

const ACTIVE_SUBSCRIPTION_STATUSES = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.PAST_DUE,
];

const SCHOOL_STATUS_FLOW: Record<SchoolStatus, SchoolStatus[]> = {
  PENDING: [SchoolStatus.ACTIVE, SchoolStatus.REJECTED],
  ACTIVE: [
    SchoolStatus.SUSPENDED,
    SchoolStatus.MAINTENANCE,
    SchoolStatus.EXPIRED,
    SchoolStatus.DEACTIVATED,
  ],
  TRIAL: [
    SchoolStatus.ACTIVE,
    SchoolStatus.SUSPENDED,
    SchoolStatus.EXPIRED,
    SchoolStatus.DEACTIVATED,
  ],
  SUSPENDED: [SchoolStatus.ACTIVE, SchoolStatus.DEACTIVATED],
  MAINTENANCE: [SchoolStatus.ACTIVE, SchoolStatus.SUSPENDED],
  EXPIRED: [SchoolStatus.ACTIVE, SchoolStatus.DEACTIVATED],
  REJECTED: [SchoolStatus.PENDING, SchoolStatus.ACTIVE],
  DEACTIVATED: [SchoolStatus.ACTIVE],
};

type SettingsWithKeyValues = Array<{ key: string; value: Prisma.JsonValue }>;

/**
 * Outcome of a trial-grant attempt. Uses a string discriminant rather than a
 * boolean flag on purpose: this project compiles the API with `strict: false`,
 * so `strictNullChecks` is off and a `{ ok: true } | { ok: false }` union does
 * not narrow at the call site - reading `.reason` on the failure branch is a
 * compile error. String literals narrow correctly regardless.
 */
export type TrialGrantOutcome =
  | { kind: 'granted'; subscription: any }
  | { kind: 'not_granted'; reason: string };

@Injectable()
export class SuperAdminService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private emailProvider: EmailProvider,
    private smsProvider: SmsProvider,
    private sms: SmsService,
    private subscriptions: SubscriptionsService,
    private paystack: PaystackClient,
    private realtime: CommunicationGateway,
  ) {}

  private publishSubscriptionStatus(subscription: any, eventType: string, message: string) {
    if (!this.realtime || !subscription?.schoolId) return;
    const payload = {
      schoolId: subscription.schoolId,
      eventType,
      subscriptionId: subscription.id,
      subscriptionStatus: subscription.status,
      planId: subscription.planId,
      planName: subscription.plan?.name,
      planCode: subscription.plan?.code,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      timestamp: new Date().toISOString(),
    };
    try {
      this.realtime.broadcastToSchool(subscription.schoolId, 'subscription.updated', payload);
      this.realtime.broadcastToPlatform('platform.subscription.updated', payload);
      this.realtime.broadcastToSchool(subscription.schoolId, 'subscription.notification', {
        type: 'info',
        title: 'Subscription status updated',
        message,
        payload,
      });
    } catch {
      // best-effort realtime notification
    }
  }

  private number(value: Prisma.Decimal | number | string | null | undefined) {
    return Number(value ?? 0);
  }

  private intervalMonths(interval: BillingInterval) {
    return {
      MONTHLY: 1,
      QUARTERLY: 3,
      SEMI_ANNUAL: 6,
      ANNUAL: 12,
    }[interval];
  }

  private getSetting(settings: SettingsWithKeyValues | undefined, key: string) {
    const value = settings?.find((setting) => setting.key === key)?.value;
    return typeof value === 'string' ? value : value == null ? null : String(value);
  }

  private mapSchool(school: any) {
    return {
      ...school,
      region: this.getSetting(school.schoolSettings, 'region'),
      district: this.getSetting(school.schoolSettings, 'district'),
      city: this.getSetting(school.schoolSettings, 'city'),
      schoolType: this.getSetting(school.schoolSettings, 'school_type'),
    };
  }

  private sumPesewas(sum: any): number {
    return resolvePesewas(sum?.amountPesewas, sum?.amount);
  }

  private dateRange(from?: string, to?: string) {
    const range: { gte?: Date; lte?: Date } = {};
    const parseBoundary = (value: string, boundary: 'start' | 'end') => {
      const raw = String(value || '').trim();
      if (!raw) return null;
      if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        return boundary === 'start'
          ? startOfDayForDateKey(raw, 'UTC')
          : endOfDayForDateKey(raw, 'UTC');
      }
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) {
        throw new BadRequestException(`Invalid ${boundary === 'start' ? 'start' : 'end'} date`);
      }
      return date;
    };
    if (from) {
      const date = parseBoundary(from, 'start');
      if (date) range.gte = date;
    }
    if (to) {
      const date = parseBoundary(to, 'end');
      if (date) range.lte = date;
    }
    if (range.gte && range.lte && range.gte.getTime() > range.lte.getTime()) {
      throw new BadRequestException('Start date must be before or equal to end date');
    }
    return Object.keys(range).length ? range : undefined;
  }

  private async billingMetrics() {
    const now = new Date();
    const timezone = 'UTC';
    const monthStart = startOfMonthInTimeZone(now, timezone);
    const yearStart = startOfMonthInTimeZone(now, timezone, -now.getUTCMonth());
    const upcomingHorizon = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

    const [
      totalSchools,
      schoolGroups,
      subscriptionGroups,
      subscriptions,
      totalRevenueAgg,
      monthlyRevenueAgg,
      annualRevenueAgg,
      openInvoices,
      invoiceGroups,
      paymentGroups,
      recentPayments,
      upcomingRenewals,
      revenueHistory,
    ] = await Promise.all([
      this.prisma.school.count(),
      this.prisma.school.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.schoolSubscription.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.schoolSubscription.findMany({
        where: { status: { in: ACTIVE_SUBSCRIPTION_STATUSES } },
        include: { pricing: true },
      }),
      this.prisma.platformPayment.aggregate({
        _sum: { amountPesewas: true, amount: true },
        _count: { _all: true },
        where: { status: PlatformPaymentStatus.SUCCESS },
      }),
      this.prisma.platformPayment.aggregate({
        _sum: { amountPesewas: true, amount: true },
        _count: { _all: true },
        where: {
          status: PlatformPaymentStatus.SUCCESS,
          paymentDate: { gte: monthStart },
        },
      }),
      this.prisma.platformPayment.aggregate({
        _sum: { amountPesewas: true, amount: true },
        _count: { _all: true },
        where: {
          status: PlatformPaymentStatus.SUCCESS,
          paymentDate: { gte: yearStart },
        },
      }),
      this.prisma.platformInvoice.findMany({
        where: {
          status: {
            in: [
              PlatformInvoiceStatus.ISSUED,
              PlatformInvoiceStatus.OVERDUE,
            ],
          },
        },
        select: { totalPesewas: true, paidPesewas: true, total: true },
      }),
      this.prisma.platformInvoice.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.platformPayment.groupBy({
        by: ['status'],
        _count: { _all: true },
        _sum: { amountPesewas: true, amount: true },
      }),
      this.prisma.platformPayment.findMany({
        take: 8,
        orderBy: { paymentDate: 'desc' },
        include: {
          school: { select: { id: true, name: true } },
          invoice: { select: { invoiceNumber: true, status: true } },
        },
      }),
      this.prisma.schoolSubscription.findMany({
        where: {
          status: {
            in: [
              SubscriptionStatus.ACTIVE,
              SubscriptionStatus.PAST_DUE,
              SubscriptionStatus.TRIALING,
            ],
          },
          currentPeriodEnd: { gte: now, lte: upcomingHorizon },
        },
        orderBy: { currentPeriodEnd: 'asc' },
        take: 12,
        include: {
          school: { select: { id: true, name: true, code: true } },
          plan: { select: { id: true, name: true, code: true } },
          pricing: { select: { amountPesewas: true, amount: true, currency: true, interval: true } },
        },
      }),
      this.prisma.platformPayment.findMany({
        where: {
          status: PlatformPaymentStatus.SUCCESS,
          paymentDate: { gte: lastNMonthsInTimeZone(now, timezone, 6)[0].start },
        },
        select: { paymentDate: true, amountPesewas: true, amount: true },
      }),
    ]);

    const mrrPesewas = Math.round(
      subscriptions.reduce((sum, subscription) => {
        const pricing = subscription.pricing;
        if (!pricing) return sum;
        const months = this.intervalMonths(pricing.interval) || 1;
        const amount = resolvePesewas(pricing.amountPesewas, pricing.amount);
        return sum + amount / months;
      }, 0),
    );

    const outstandingPesewas = openInvoices.reduce((sum, invoice) => {
      const total = resolvePesewas(invoice.totalPesewas, invoice.total);
      const paid = resolvePesewas(invoice.paidPesewas, 0);
      return sum + Math.max(0, total - paid);
    }, 0);

    const invoiceCounts = Object.fromEntries(
      invoiceGroups.map((group) => [group.status, group._count._all]),
    ) as Record<string, number>;
    const paymentCounts = Object.fromEntries(
      paymentGroups.map((group) => [group.status, group._count._all]),
    ) as Record<string, number>;
    const subscriptionCounts = Object.fromEntries(
      subscriptionGroups.map((group) => [group.status, group._count._all]),
    ) as Record<string, number>;
    const schoolCounts = Object.fromEntries(
      schoolGroups.map((group) => [group.status, group._count._all]),
    ) as Record<string, number>;

    const months = lastNMonthsInTimeZone(now, timezone, 6);
    const revenueByMonthMap = new Map<string, number>();
    for (const payment of revenueHistory) {
      const key = monthKeyInTimeZone(new Date(payment.paymentDate), timezone);
      const amount = resolvePesewas(payment.amountPesewas, payment.amount);
      revenueByMonthMap.set(key, (revenueByMonthMap.get(key) || 0) + amount);
    }
    const revenueByMonth = months.map((bucket) => {
      const pesewas = revenueByMonthMap.get(bucket.key) || 0;
      return {
        key: bucket.key,
        month: bucket.label,
        amountPesewas: pesewas,
        amount: fromPesewas(pesewas),
      };
    });

    const totalRevenuePesewas = this.sumPesewas(totalRevenueAgg._sum);
    const monthlyRevenuePesewas = this.sumPesewas(monthlyRevenueAgg._sum);
    const annualRevenuePesewas = this.sumPesewas(annualRevenueAgg._sum);
    const paymentAmountByStatus = new Map<string, number>();
    for (const group of paymentGroups as any[]) {
      paymentAmountByStatus.set(group.status, this.sumPesewas(group._sum));
    }
    const pendingTransactionsPesewas =
      (paymentAmountByStatus.get(PlatformPaymentStatus.PENDING) || 0) +
      (paymentAmountByStatus.get(PlatformPaymentStatus.PROCESSING) || 0);
    const failedTransactionsPesewas =
      paymentAmountByStatus.get(PlatformPaymentStatus.FAILED) || 0;
    const pendingTransactions = {
      count:
        (paymentCounts.PENDING || 0) + (paymentCounts.PROCESSING || 0),
      amountPesewas: pendingTransactionsPesewas,
      amount: fromPesewas(pendingTransactionsPesewas),
    };
    const failedTransactions = {
      count: paymentCounts.FAILED || 0,
      amountPesewas: failedTransactionsPesewas,
      amount: fromPesewas(failedTransactionsPesewas),
    };

    return {
      currency: PLATFORM_CURRENCY,
      generatedAt: now,
      schools: {
        total: totalSchools,
        pending: schoolCounts.PENDING || 0,
        active: schoolCounts.ACTIVE || 0,
        trial: schoolCounts.TRIAL || 0,
        suspended: schoolCounts.SUSPENDED || 0,
        expired: schoolCounts.EXPIRED || 0,
        rejected: schoolCounts.REJECTED || 0,
        deactivated: schoolCounts.DEACTIVATED || 0,
      },
      subscriptions: {
        active: subscriptionCounts.ACTIVE || 0,
        pending: subscriptionCounts.PENDING || 0,
        trialing: subscriptionCounts.TRIALING || 0,
        pastDue: subscriptionCounts.PAST_DUE || 0,
        expired: subscriptionCounts.EXPIRED || 0,
        cancelled: subscriptionCounts.CANCELLED || 0,
        suspended: subscriptionCounts.SUSPENDED || 0,
      },
      revenue: {
        totalPesewas: totalRevenuePesewas,
        total: fromPesewas(totalRevenuePesewas),
        monthlyPesewas: monthlyRevenuePesewas,
        monthly: fromPesewas(monthlyRevenuePesewas),
        annualPesewas: annualRevenuePesewas,
        annual: fromPesewas(annualRevenuePesewas),
        mrrPesewas,
        mrr: fromPesewas(mrrPesewas),
        arrPesewas: mrrPesewas * 12,
        arr: fromPesewas(mrrPesewas * 12),
        outstandingPesewas,
        outstanding: fromPesewas(outstandingPesewas),
        paymentsReceivedPesewas: totalRevenuePesewas,
        paymentsReceived: fromPesewas(totalRevenuePesewas),
      },
      pendingTransactions,
      failedTransactions,
      transactions: {
        total: paymentGroups.reduce((sum, group) => sum + group._count._all, 0),
        successful: paymentCounts.SUCCESS || 0,
        failed: paymentCounts.FAILED || 0,
        pending: paymentCounts.PENDING || 0,
        processing: paymentCounts.PROCESSING || 0,
        refunded: paymentCounts.REFUNDED || 0,
        cancelled: paymentCounts.CANCELLED || 0,
      },
      upcomingRenewals: upcomingRenewals.map((subscription) => {
        const amountPesewas = resolvePesewas(
          subscription.pricing.amountPesewas,
          subscription.pricing.amount,
        );
        return {
          id: subscription.id,
          school: subscription.school,
          plan: subscription.plan,
          status: subscription.status,
          currentPeriodEnd: subscription.currentPeriodEnd,
          daysRemaining: Math.max(
            0,
            Math.ceil(
              (subscription.currentPeriodEnd.getTime() - now.getTime()) /
                (24 * 60 * 60 * 1000),
            ),
          ),
          amountPesewas,
          amount: fromPesewas(amountPesewas),
          currency: PLATFORM_CURRENCY,
          interval: subscription.pricing.interval,
        };
      }),
      gateway: this.paystack.getPublicStatus(),
      invoiceCounts,
      paymentCounts,
      recentPayments,
      revenueByMonth,
      // Backwards-compatible aliases for the existing dashboard tiles.
      mrr: fromPesewas(mrrPesewas),
      arr: fromPesewas(mrrPesewas * 12),
      totalPaid: fromPesewas(totalRevenuePesewas),
      outstanding: fromPesewas(outstandingPesewas),
      activeSubscriptions: subscriptionCounts.ACTIVE || 0,
      pastDueSubscriptions: subscriptionCounts.PAST_DUE || 0,
    };
  }

  async getDashboardMetrics(params: { from?: string; to?: string } = {}) {
    const now = new Date();
    const createdAt = this.dateRange(params.from, params.to);
    const dateWhere = createdAt ? { createdAt } : {};
    const timezone = 'UTC';
    const monthStart = startOfMonthInTimeZone(now, timezone);
    const sixMonthsAgo = startOfMonthInTimeZone(now, timezone, -5);
    const activityStart =
      createdAt?.gte ?? new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      totalSchools,
      schoolGroups,
      totalUsers,
      activeUsers,
      newUsers,
      totalStudents,
      totalTeachers,
      subscriptionGroups,
      billing,
      recentSchools,
      pendingSchools,
      recentSecurityEvents,
      recentAuditLogs,
      schoolsHistory,
      smsGroups,
      recentTransactions,
      overdueInvoices,
      failedDeliveries,
      lowSmsCreditSchools,
      pendingSmsPurchases,
      gatewaySettings,
    ] = await Promise.all([
      this.prisma.school.count({ where: dateWhere }),
      this.prisma.school.groupBy({ by: ['status'], _count: { _all: true }, where: dateWhere }),
      this.prisma.user.count({ where: dateWhere }),
      this.prisma.user.count({ where: { isActive: true, ...dateWhere } }),
      this.prisma.user.count({
        where: createdAt ? { createdAt } : { createdAt: { gte: monthStart } },
      }),
      this.prisma.student.count({ where: dateWhere }),
      this.prisma.teacher.count({ where: dateWhere }),
      this.prisma.schoolSubscription.groupBy({
        by: ['status'],
        _count: { _all: true },
        where: dateWhere,
      }),
      this.billingMetrics(),
      this.prisma.school.findMany({
        take: 6,
        where: dateWhere,
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, code: true, status: true, createdAt: true },
      }),
      this.prisma.school.findMany({
        take: 5,
        where: { status: SchoolStatus.PENDING, ...dateWhere },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, code: true, status: true, createdAt: true },
      }),
      this.prisma.securityEvent.findMany({
        take: 5,
        where: createdAt ? { createdAt } : {},
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { email: true, firstName: true, lastName: true } } },
      }),
      this.prisma.auditLog.findMany({
        take: 10,
        where: createdAt ? { createdAt } : {},
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.school.findMany({
        where: { createdAt: createdAt ?? { gte: sixMonthsAgo } },
        select: { createdAt: true },
      }),
      this.prisma.notificationDelivery.groupBy({
        by: ['status'],
        _count: { _all: true },
        where: {
          channel: CommunicationChannel.SMS,
          ...(createdAt ? { lastAttemptAt: createdAt } : {}),
        },
      }),
      this.prisma.platformPayment.findMany({
        take: 8,
        where: createdAt ? { paymentDate: createdAt } : {},
        orderBy: { paymentDate: 'desc' },
        include: {
          school: { select: { id: true, name: true, code: true } },
          invoice: { select: { id: true, invoiceNumber: true, status: true } },
          subscription: { include: { plan: { select: { id: true, name: true } } } },
        },
      }),
      this.prisma.platformInvoice.count({
        where: { status: PlatformInvoiceStatus.OVERDUE, ...dateWhere },
      }),
      this.prisma.notificationDelivery.count({
        where: {
          status: DeliveryStatus.FAILED,
          failedAt: createdAt ?? { gte: activityStart },
        },
      }),
      this.prisma.school.count({
        where: {
          smsCreditBalance: { lt: 10 },
          status: { in: [SchoolStatus.ACTIVE, SchoolStatus.TRIAL] },
        },
      }),
      this.prisma.smsCreditPurchase.count({ where: { status: 'PENDING' } }),
      this.prisma.smsGatewaySettings.findUnique({
        where: { id: 'central' },
        select: {
          enabled: true,
          apiKeyLast4: true,
          apiKeyCiphertext: true,
          senderId: true,
          baseUrl: true,
          lastBalance: true,
          lastBalanceAt: true,
          lastBalanceAccount: true,
          lastBalanceError: true,
          lowBalanceThreshold: true,
        },
      }),
    ]);

    const schoolCounts = Object.fromEntries(
      schoolGroups.map((group) => [group.status, group._count._all]),
    ) as Record<string, number>;
    const subscriptionCounts = Object.fromEntries(
      subscriptionGroups.map((group) => [group.status, group._count._all]),
    ) as Record<string, number>;
    const smsCounts = Object.fromEntries(
      smsGroups.map((group) => [group.status, group._count._all]),
    ) as Record<string, number>;
    const smsTotal = smsGroups.reduce((sum, group) => sum + group._count._all, 0);

    const growthMonths = lastNMonthsInTimeZone(now, timezone, 6);
    const schoolsByMonth = new Map<string, number>();
    for (const school of schoolsHistory) {
      const key = monthKeyInTimeZone(new Date(school.createdAt), timezone);
      schoolsByMonth.set(key, (schoolsByMonth.get(key) || 0) + 1);
    }
    const monthlyGrowth = growthMonths.map((bucket) => ({
      key: bucket.key,
      month: bucket.label,
      count: schoolsByMonth.get(bucket.key) || 0,
    }));

    const actorIds = [...new Set(recentAuditLogs.map((log) => log.userId).filter(Boolean))] as string[];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, firstName: true, lastName: true, email: true },
        })
      : [];
    const actorMap = new Map(actors.map((actor) => [actor.id, actor]));

    const gatewayConfigured = Boolean(
      gatewaySettings?.apiKeyCiphertext ||
        process.env.ARKESEL_API_KEY ||
        process.env.ARKESEL_SANDBOX_API_KEY ||
        process.env.SMS_API_KEY,
    );
    const smsBalanceValue = gatewaySettings?.lastBalance ?? null;
    const smsBalanceLow =
      smsBalanceValue !== null &&
      smsBalanceValue <= (gatewaySettings?.lowBalanceThreshold ?? 50);

    const alerts = [
      ...(pendingSchools.length > 0
        ? [{
            id: 'pending-schools',
            type: 'approval',
            severity: 'medium',
            title: 'Pending School Approvals',
            description: `${schoolCounts.PENDING || pendingSchools.length} school(s) awaiting review.`,
            href: '/super-admin/schools?status=PENDING',
            time: now,
          }]
        : []),
      ...(overdueInvoices > 0
        ? [{
            id: 'overdue-invoices',
            type: 'billing',
            severity: 'high',
            title: 'Overdue Platform Invoices',
            description: `${overdueInvoices} invoice(s) are overdue.`,
            href: '/super-admin/payments?status=OVERDUE',
            time: now,
          }]
        : []),
      ...(failedDeliveries > 0
        ? [{
            id: 'failed-deliveries',
            type: 'delivery',
            severity: 'high',
            title: 'Failed Message Deliveries',
            description: `${failedDeliveries} delivery failure(s) recorded in the selected period.`,
            href: '/super-admin/monitoring',
            time: now,
          }]
        : []),
      ...(lowSmsCreditSchools > 0
        ? [{
            id: 'low-sms-credit',
            type: 'sms',
            severity: 'medium',
            title: 'Schools with Low SMS Credits',
            description: `${lowSmsCreditSchools} active school(s) have fewer than 10 SMS credits.`,
            href: '/super-admin/sms-credits',
            time: now,
          }]
        : []),
      ...(pendingSmsPurchases > 0
        ? [{
            id: 'pending-sms-purchases',
            type: 'sms',
            severity: 'medium',
            title: 'SMS Purchases Awaiting Confirmation',
            description: `${pendingSmsPurchases} SMS credit purchase(s) await payment confirmation.`,
            href: '/super-admin/sms-credits',
            time: now,
          }]
        : []),
      ...(gatewaySettings?.lastBalanceError
        ? [{
            id: 'sms-gateway-error',
            type: 'sms',
            severity: 'high',
            title: 'Central SMS Balance Check Failed',
            description: gatewaySettings.lastBalanceError,
            href: '/super-admin/sms',
            time: gatewaySettings.lastBalanceAt ?? now,
          }]
        : []),
      ...(smsBalanceLow
        ? [{
            id: 'sms-gateway-low',
            type: 'sms',
            severity: 'high',
            title: 'Central Arkesel Balance Is Low',
            description: `Platform SMS balance is ${smsBalanceValue} (threshold ${gatewaySettings?.lowBalanceThreshold ?? 50}).`,
            href: '/super-admin/sms',
            time: gatewaySettings?.lastBalanceAt ?? now,
          }]
        : []),
    ];

    return {
      filters: { from: params.from || null, to: params.to || null },
      schools: {
        total: totalSchools,
        pending: schoolCounts.PENDING || 0,
        active: schoolCounts.ACTIVE || 0,
        trial: schoolCounts.TRIAL || 0,
        suspended: schoolCounts.SUSPENDED || 0,
        expired: schoolCounts.EXPIRED || 0,
        maintenance: schoolCounts.MAINTENANCE || 0,
        rejected: schoolCounts.REJECTED || 0,
        deactivated: schoolCounts.DEACTIVATED || 0,
      },
      users: {
        total: totalUsers,
        active: activeUsers,
        disabled: totalUsers - activeUsers,
        newThisMonth: newUsers,
      },
      students: { total: totalStudents },
      teachers: { total: totalTeachers },
      subscriptions: {
        active: subscriptionCounts.ACTIVE || 0,
        trialing: subscriptionCounts.TRIALING || 0,
        pastDue: subscriptionCounts.PAST_DUE || 0,
        expired: subscriptionCounts.EXPIRED || 0,
        cancelled: subscriptionCounts.CANCELLED || 0,
      },
      revenue: {
        totalPaid: billing.totalPaid,
        mrr: billing.mrr,
        outstanding: billing.outstanding,
        currency: billing.currency,
      },
      sms: {
        total: smsTotal,
        delivered: (smsCounts.DELIVERED || 0) + (smsCounts.SENT || 0),
        failed: smsCounts.FAILED || 0,
        pending: (smsCounts.PENDING || 0) + (smsCounts.QUEUED || 0),
        byStatus: smsCounts,
        centralBalance: smsBalanceValue,
        centralBalanceAt: gatewaySettings?.lastBalanceAt ?? null,
        centralBalanceAccount: gatewaySettings?.lastBalanceAccount ?? null,
        centralBalanceError: gatewaySettings?.lastBalanceError ?? null,
        gatewayConfigured,
        gatewayEnabled: gatewaySettings?.enabled ?? true,
        lowBalanceThreshold: gatewaySettings?.lowBalanceThreshold ?? 50,
        lowBalance: smsBalanceLow,
        lowCreditSchools: lowSmsCreditSchools,
        pendingPurchases: pendingSmsPurchases,
      },
      recentSchools,
      pendingSchools,
      recentSecurityEvents,
      recentAuditLogs: recentAuditLogs.map((log) => ({
        ...log,
        actor: log.userId ? actorMap.get(log.userId) || null : null,
      })),
      recentTransactions: recentTransactions.map((payment) => ({
        id: payment.id,
        paymentReference: payment.paymentReference,
        externalReference: payment.externalReference,
        school: payment.school,
        invoice: payment.invoice,
        plan: payment.subscription?.plan ?? null,
        provider: payment.provider,
        mode: payment.mode,
        status: payment.status,
        amountPesewas: resolvePesewas(payment.amountPesewas, payment.amount),
        amount: fromPesewas(resolvePesewas(payment.amountPesewas, payment.amount)),
        currency: PLATFORM_CURRENCY,
        paymentDate: payment.paymentDate,
      })),
      alerts,
      monthlyGrowth,
    };
  }

  async getSchools(params: {
    skip?: number;
    take?: number;
    search?: string;
    statuses?: SchoolStatus[];
    region?: string;
    schoolType?: string;
    from?: string;
    to?: string;
    sort?: 'name';
    all?: boolean;
  }) {
    const skip = Math.max(0, params.skip ?? 0);
    const take = Math.min(params.all ? 1000 : 100, Math.max(1, params.take ?? 10));
    const createdAt = this.dateRange(params.from, params.to);
    const where: Prisma.SchoolWhereInput = {
      ...(params.statuses?.length ? { status: { in: params.statuses } } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(params.search
        ? {
            OR: [
              { name: { contains: params.search, mode: 'insensitive' } },
              { code: { contains: params.search, mode: 'insensitive' } },
              { slug: { contains: params.search, mode: 'insensitive' } },
              { email: { contains: params.search, mode: 'insensitive' } },
              { phone: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(params.region
        ? { schoolSettings: { some: { key: 'region', value: { equals: params.region } } } }
        : {}),
      ...(params.schoolType
        ? { schoolSettings: { some: { key: 'school_type', value: { equals: params.schoolType } } } }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.school.findMany({
        where,
        skip,
        take,
        // Registry listings only need light metadata. Base64 logos, workspace
        // backgrounds and print signatures can be hundreds of KB per school,
        // so keep them on the detail endpoint instead of every list row. The
        // explicit select returns every other school column, preserving the
        // list API shape without relying on Prisma's preview `omit` option.
        select: {
          id: true,
          name: true,
          code: true,
          slug: true,
          address: true,
          phone: true,
          email: true,
          principalName: true,
          motto: true,
          attendanceStartTime: true,
          attendanceLateGraceMinutes: true,
          attendanceOpeningTime: true,
          attendanceClosingTime: true,
          attendanceDeadlineTime: true,
          attendanceRequireClockIn: true,
          attendanceRequireClockOut: true,
          attendanceRequireBiometricClockOut: true,
          attendanceAutoAbsentEnabled: true,
          attendanceTeacherCanCorrectBiometric: true,
          attendanceNotifyGuardians: true,
          attendanceNotifyOnAbsent: true,
          attendanceNotifyOnLate: true,
          attendanceNotifySms: true,
          attendanceNotifyEmail: true,
          attendanceNotifyInApp: true,
          attendanceNotifyOnClockIn: true,
          attendanceNotifyOnClockOut: true,
          attendanceNotifyOnCorrection: true,
          attendanceNotifyOnExcused: true,
          attendanceRequireReason: true,
          attendanceNotifyMode: true,
          attendanceNotifyBatchTime: true,
          attendanceNotifyLanguage: true,
          attendanceNotifyMultipleGuardians: true,
          biometricDataRetentionDays: true,
          backgroundPosition: true,
          backgroundOverlay: true,
          primaryColor: true,
          secondaryColor: true,
          timezone: true,
          currency: true,
          smsCreditBalance: true,
          brandName: true,
          smsSenderIdRequested: true,
          smsSenderId: true,
          smsSenderStatus: true,
          smsSenderRequestedAt: true,
          smsSenderApprovedAt: true,
          smsSenderRejectedReason: true,
          emailFromName: true,
          emailFromAddress: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          subscription: { include: { plan: true } },
          schoolSettings: {
            where: { key: { in: ['region', 'district', 'city', 'school_type'] } },
            select: { key: true, value: true },
          },
          _count: { select: { students: true, teachers: true } },
        },
        orderBy:
          params.sort === 'name'
            ? [{ name: 'asc' }]
            : [{ createdAt: 'desc' }],
      }),
      this.prisma.school.count({ where }),
    ]);

    return { items: items.map((school) => this.mapSchool(school)), total, skip, take };
  }

  async getSchoolFilters() {
    const [statusGroups, regionSettings, typeSettings] = await Promise.all([
      this.prisma.school.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.schoolSetting.findMany({
        where: { key: 'region' },
        select: { value: true },
        distinct: ['value'],
      }),
      this.prisma.schoolSetting.findMany({
        where: { key: 'school_type' },
        select: { value: true },
        distinct: ['value'],
      }),
    ]);

    const values = (settings: Array<{ value: Prisma.JsonValue }>) =>
      [...new Set(settings.map((setting) => String(setting.value)).filter(Boolean))].sort();

    return {
      statuses: statusGroups.map((group) => ({ status: group.status, count: group._count._all })),
      regions: values(regionSettings),
      schoolTypes: values(typeSettings),
    };
  }

  async getSchoolDetail(schoolId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      include: {
        subscription: { include: { plan: true, pricing: true } },
        schoolSettings: true,
        memberships: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                phone: true,
                firstName: true,
                lastName: true,
                isActive: true,
                emailVerified: true,
                accountState: true,
                createdAt: true,
                updatedAt: true,
                userRoles: { include: { role: true } },
              },
            },
          },
        },
        usageLogs: { take: 5, orderBy: { billingPeriodStart: 'desc' } },
        platformInvoices: {
          take: 10,
          orderBy: { issueDate: 'desc' },
          include: {
            payments: { orderBy: { paymentDate: 'desc' } },
          },
        },
        _count: { select: { students: true, teachers: true, staff: true } },
      },
    });

    if (!school) throw new NotFoundException('School not found');

    const auditLogs = await this.prisma.auditLog.findMany({
      where: { schoolId },
      take: 20,
      orderBy: { createdAt: 'desc' },
    });

    return {
      ...this.mapSchool(school),
      smsCreditBalance: Number(school.smsCreditBalance),
      auditLogs,
    };
  }

  async provisionSchool(
    dto: {
      name: string;
      code: string;
      slug?: string;
      email?: string;
      phone?: string;
      address?: string;
      timezone?: string;
      currency?: string;
      region?: string;
      district?: string;
      city?: string;
      schoolType?: string;
      status?: SchoolStatus;
      adminFirstName: string;
      adminLastName: string;
      adminEmail: string;
      adminPassword?: string;
      planId?: string;
    },
    actorId: string,
  ) {
    const code = dto.code.trim().toUpperCase();
    const slug = (dto.slug || code.toLowerCase().replace(/[^a-z0-9]/g, '-')).trim().toLowerCase();
    const adminEmail = dto.adminEmail.trim().toLowerCase();

    const existing = await this.prisma.school.findFirst({
      where: { OR: [{ code }, { slug }] },
      select: { code: true, slug: true },
    });
    if (existing) {
      throw new BadRequestException(
        existing.code === code ? `School code '${code}' already exists` : `School slug '${slug}' already exists`,
      );
    }

    const generatedPassword = dto.adminPassword ? null : `${randomBytes(9).toString('base64url')}aA1!`;
    const password = dto.adminPassword || generatedPassword!;
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    const plan = dto.planId
      ? await this.prisma.subscriptionPlan.findUnique({
          where: { id: dto.planId },
          include: { pricing: { where: { isActive: true } } },
        })
      : null;
    if (dto.planId && !plan) throw new NotFoundException('Subscription plan not found');
    if (plan?.status === 'ARCHIVED') throw new BadRequestException('Cannot assign an archived plan');

    const result = await this.prisma.$transaction(async (tx) => {
      const school = await tx.school.create({
        data: {
          name: dto.name.trim(),
          code,
          slug,
          email: dto.email || null,
          phone: dto.phone || null,
          address: dto.address || null,
          timezone: dto.timezone || 'UTC',
          currency: dto.currency || 'GHS',
          status: dto.status || SchoolStatus.ACTIVE,
        },
      });

      const settings = [
        dto.region ? { key: 'region', value: dto.region } : null,
        dto.district ? { key: 'district', value: dto.district } : null,
        dto.city ? { key: 'city', value: dto.city } : null,
        dto.schoolType ? { key: 'school_type', value: dto.schoolType } : null,
      ].filter(Boolean) as Array<{ key: string; value: string }>;
      if (settings.length) {
        await tx.schoolSetting.createMany({
          data: settings.map((setting) => ({ schoolId: school.id, ...setting })),
        });
      }

      let user = await tx.user.findUnique({ where: { email: adminEmail } });
      if (!user) {
        user = await tx.user.create({
          data: {
            email: adminEmail,
            passwordHash,
            firstName: dto.adminFirstName.trim(),
            lastName: dto.adminLastName.trim(),
            accountState: 'ACTIVE',
            emailVerified: new Date(),
            isActive: true,
          },
        });
      }

      let role = await tx.role.findFirst({ where: { name: 'SCHOOL_ADMIN', schoolId: school.id } });
      if (!role) {
        role = await tx.role.create({
          data: {
            name: 'SCHOOL_ADMIN',
            description: 'Administrator for this school instance',
            schoolId: school.id,
            isSystem: true,
          },
        });
      }

      const existingRole = await tx.userRole.findFirst({
        where: { userId: user.id, roleId: role.id, schoolId: school.id },
      });
      if (!existingRole) {
        await tx.userRole.create({ data: { userId: user.id, roleId: role.id, schoolId: school.id } });
      }

      const existingMembership = await tx.schoolMembership.findFirst({
        where: { schoolId: school.id, userId: user.id },
      });
      if (!existingMembership) {
        await tx.schoolMembership.create({
          data: { schoolId: school.id, userId: user.id, status: 'ACTIVE' },
        });
      }

      if (plan) {
        const pricing = plan.pricing[0];
        if (!pricing) throw new BadRequestException('Selected plan has no active pricing');
        const months = this.intervalMonths(pricing.interval);
        const periodEnd = new Date();
        periodEnd.setMonth(periodEnd.getMonth() + months);
        await tx.schoolSubscription.create({
          data: {
            schoolId: school.id,
            planId: plan.id,
            pricingId: pricing.id,
            status: SubscriptionStatus.ACTIVE,
            currentPeriodStart: new Date(),
            currentPeriodEnd: periodEnd,
          },
        });
      }

      await this.audit.log(
        {
          userId: actorId,
          schoolId: school.id,
          action: 'SCHOOL_PROVISIONED',
          module: 'SCHOOLS',
          resourceId: school.id,
          metadata: {
            name: school.name,
            code: school.code,
            adminEmail,
            generatedPassword: Boolean(generatedPassword),
            planId: plan?.id,
          },
        },
        tx,
      );

      return { ...school, adminTemporaryPassword: generatedPassword };
    });

    return result;
  }

  async updateSchool(
    schoolId: string,
    dto: {
      name?: string;
      code?: string;
      slug?: string;
      email?: string;
      phone?: string;
      address?: string;
      timezone?: string;
      currency?: string;
      region?: string;
      district?: string;
      city?: string;
      schoolType?: string;
      logo?: string;
    },
    actorId: string,
  ) {
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found');

    if (dto.code && dto.code.trim().toUpperCase() !== school.code) {
      const duplicate = await this.prisma.school.findUnique({ where: { code: dto.code.trim().toUpperCase() } });
      if (duplicate) throw new BadRequestException('School code is already in use');
    }
    if (dto.slug && dto.slug !== school.slug) {
      const duplicate = await this.prisma.school.findUnique({ where: { slug: dto.slug } });
      if (duplicate) throw new BadRequestException('School slug is already in use');
    }

    const { region, district, city, schoolType, ...schoolData } = dto;
    const settingData = { region, district, city, school_type: schoolType };
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.school.update({
        where: { id: schoolId },
        data: {
          ...schoolData,
          ...(dto.code ? { code: dto.code.trim().toUpperCase() } : {}),
          ...(dto.slug ? { slug: dto.slug.trim().toLowerCase() } : {}),
        },
      });

      for (const [key, value] of Object.entries(settingData)) {
        if (value === undefined) continue;
        await tx.schoolSetting.upsert({
          where: { schoolId_key: { schoolId, key } },
          update: { value },
          create: { schoolId, key, value },
        });
      }

      await this.audit.log(
        {
          userId: actorId,
          schoolId,
          action: 'SCHOOL_DETAILS_UPDATED',
          module: 'SCHOOLS',
          resourceId: schoolId,
          metadata: { changedFields: Object.keys(dto) },
        },
        tx,
      );

      return result;
    });

    return updated;
  }

  /**
   * Billing start state for a school that has just been approved.
   *
   * Approval used to flip `School.status` and nothing else, so
   * `school_subscriptions` stayed empty forever and every revenue, MRR,
   * subscription and expiry figure on the platform dashboards was permanently
   * zero no matter how many schools came through registration.
   *
   * The trial plan is resolved from the live catalogue (ACTIVE plans that
   * declare `trialDays > 0`, lowest `displayOrder` first) instead of a
   * hardcoded plan id, so renaming or re-ordering plans in Super Admin keeps
   * working. Idempotent: a school that already carries a subscription is left
   * untouched, which makes a repeated approve/reactivate safe.
   *
   * Returns the outcome rather than throwing: a billing configuration gap must
   * not block a school from being activated, but the caller gets the reason so
   * it can be surfaced instead of silently swallowed.
   */
  private async grantTrialSubscription(
    tx: Prisma.TransactionClient,
    schoolId: string,
    actorId: string,
  ): Promise<TrialGrantOutcome> {
    const existing = await tx.schoolSubscription.findUnique({
      where: { schoolId },
      include: { plan: { select: { id: true, name: true, code: true } } },
    });
    if (existing) {
      return { kind: 'not_granted', reason: `already_on_${existing.plan.code.toLowerCase()}` };
    }

    const plan = await tx.subscriptionPlan.findFirst({
      where: { status: PlanStatus.ACTIVE, trialDays: { gt: 0 } },
      include: { pricing: { where: { isActive: true } } },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
    });
    if (!plan) return { kind: 'not_granted', reason: 'no_active_trial_plan' };

    const pricing = plan.pricing[0];
    if (!pricing) return { kind: 'not_granted', reason: `plan_${plan.code}_has_no_active_pricing` };

    const now = new Date();
    const trialEnd = new Date(now);
    trialEnd.setDate(trialEnd.getDate() + plan.trialDays);
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + this.intervalMonths(pricing.interval));

    const subscription = await tx.schoolSubscription.create({
      data: {
        schoolId,
        planId: plan.id,
        pricingId: pricing.id,
        status: SubscriptionStatus.TRIALING,
        startDate: now,
        trialStart: now,
        trialEnd,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
      },
      include: { plan: { select: { id: true, name: true, code: true } }, pricing: true },
    });

    await this.audit.log(
      {
        userId: actorId,
        schoolId,
        action: 'SUBSCRIPTION_TRIAL_GRANTED',
        module: 'BILLING',
        resourceId: subscription.id,
        metadata: {
          planId: plan.id,
          planCode: plan.code,
          pricingId: pricing.id,
          interval: pricing.interval,
          trialDays: plan.trialDays,
          trialEnd,
          triggeredBy: 'SCHOOL_APPROVAL',
        },
      },
      tx,
    );

    return { kind: 'granted', subscription };
  }

  async updateSchoolStatus(
    schoolId: string,
    status: SchoolStatus,
    actorId: string,
    reason?: string,
    phone?: string,
  ) {
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found');
    if (school.status === status) throw new BadRequestException(`School is already ${status}`);

    const allowed = SCHOOL_STATUS_FLOW[school.status] || [];
    if (!allowed.includes(status)) {
      throw new BadRequestException(
        `Cannot move school from ${school.status} to ${status}. Allowed: ${allowed.join(', ') || 'none'}`,
      );
    }
    if ((status === SchoolStatus.SUSPENDED || status === SchoolStatus.REJECTED) && !reason?.trim()) {
      throw new BadRequestException('A reason is required for this status change');
    }

    const actionMap: Partial<Record<SchoolStatus, string>> = {
      ACTIVE: school.status === SchoolStatus.PENDING || school.status === SchoolStatus.REJECTED ? 'SCHOOL_APPROVED' : 'SCHOOL_REACTIVATED',
      REJECTED: 'SCHOOL_REJECTED',
      SUSPENDED: 'SCHOOL_SUSPENDED',
      MAINTENANCE: 'SCHOOL_MAINTENANCE_MODE',
      EXPIRED: 'SCHOOL_EXPIRED',
      DEACTIVATED: 'SCHOOL_DEACTIVATED',
      PENDING: 'SCHOOL_RETURNED_TO_PENDING',
    };

    const isApproval = actionMap[status] === 'SCHOOL_APPROVED';
    const nextPhone = phone?.trim();

    const outcome = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.school.update({
        where: { id: schoolId },
        data: { status, ...(nextPhone ? { phone: nextPhone } : {}) },
      });
      await this.audit.log(
        {
          userId: actorId,
          schoolId,
          action: actionMap[status] || 'SCHOOL_STATUS_UPDATED',
          module: 'SCHOOLS',
          resourceId: schoolId,
          metadata: {
            previousStatus: school.status,
            newStatus: status,
            reason: reason || null,
            ...(nextPhone ? { phoneUpdated: true } : {}),
          },
        },
        tx,
      );
      if (!isApproval) return { school: updated, trialGrant: null as TrialGrantOutcome | null };

      // Approval is also the point where a tenant enters billing. Without this
      // the subscription table never fills and the whole billing pipeline reads
      // as broken even though every endpoint answered correctly.
      const trialGrant = await this.grantTrialSubscription(tx, schoolId, actorId);
      return { school: updated, trialGrant };
    });

    if (!isApproval) return outcome.school;

    // Delivery happens after the transaction commits. SMTP or an SMS gateway
    // must never hold a tenant write open, and a provider outage must not roll
    // back an approval that already succeeded.
    let approvalNotification: any;
    try {
      approvalNotification = await this.notifySchoolApproval(
        outcome.school,
        outcome.trialGrant,
      );
    } catch (error: any) {
      // Even an unexpected failure while resolving recipients must not turn a
      // successful approval into an error response. Report it instead.
      approvalNotification = {
        recipients: 0,
        emailSent: 0,
        emailFailed: 0,
        emailSkipped: 0,
        smsSent: 0,
        smsFailed: 0,
        smsSkipped: 0,
        error: error?.message || 'Approval notice delivery failed',
      };
    }

    return {
      ...outcome.school,
      trialGrant: outcome.trialGrant,
      approvalNotification,
    };
  }

  /**
   * Re-sends the approval notice, for operators who corrected the school's
   * contact details after the first attempt had no phone or bounced. The
   * approval itself already committed, so this only touches delivery.
   */
  async resendApprovalNotification(schoolId: string, actorId: string) {
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found');
    if (school.status !== SchoolStatus.ACTIVE && school.status !== SchoolStatus.TRIAL) {
      throw new BadRequestException('Approval notices can only be sent to an active school');
    }

    const subscription = await this.prisma.schoolSubscription.findUnique({
      where: { schoolId },
      select: { trialEnd: true },
    });
    const delivery = await this.notifySchoolApproval(
      school,
      subscription?.trialEnd
        ? ({ kind: 'granted', subscription } as TrialGrantOutcome)
        : null,
    );

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SCHOOL_APPROVAL_NOTICE_RESENT',
      module: 'SCHOOLS',
      resourceId: schoolId,
      metadata: delivery,
    });

    return delivery;
  }

  /**
   * Tells a newly approved school's administrators that they can sign in.
   *
   * Approval is the first moment a tenant can use the workspace, so this has
   * to reach the people who registered even if they never open the app:
   * - Email goes to the admin, falling back to the school's contact address.
   * - SMS goes to the admin's phone, falling back to the school's phone.
   * - An in-app notification preserves the message for later reading.
   *
   * Delivery failures are reported in the response, never thrown. The status
   * change has already committed and must not be replayed just because SMTP
   * or the SMS gateway was briefly unavailable.
   */
  private async notifySchoolApproval(
    school: {
      id: string;
      name: string;
      code: string;
      email: string | null;
      phone: string | null;
    },
    trialGrant: TrialGrantOutcome | null,
  ) {
    const admins = await this.prisma.userRole.findMany({
      where: { schoolId: school.id, role: { name: 'SCHOOL_ADMIN' } },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            phone: true,
            firstName: true,
            lastName: true,
            isActive: true,
          },
        },
      },
    });

    const trialEnd =
      trialGrant?.kind === 'granted' ? trialGrant.subscription?.trialEnd ?? null : null;
    const appUrl = (
      process.env.APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:3000'
    ).replace(/\/$/, '');
    const loginUrl = `${appUrl}/login`;
    const trialLine = trialEnd
      ? ` Your free trial runs until ${new Date(trialEnd).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })}.`
      : '';

    const title = `${school.name} is approved`;
    const content =
      `Good news — ${school.name} (${school.code}) has been approved on SchooMA.` +
      `${trialLine} Sign in with your admin email to add classes, staff, students and start messaging guardians.`;
    const emailBody =
      `Hello,\n\n${content}\n\nSign in: ${loginUrl}\n\n` +
      `If you did not register this school, you can ignore this message.\n\n— The SchooMA team`;
    const smsBody =
      `SchooMA: ${school.name} (${school.code}) is approved.${trialLine} Sign in: ${loginUrl}`;

    type ApprovalRecipient = {
      userId: string | null;
      email: string | null;
      phone: string | null;
    };

    // A pending school always has an admin from registration, but fall back to
    // the school's own contact details so an approval is never silent.
    const recipients: ApprovalRecipient[] = admins
      .filter((admin) => admin.user?.isActive)
      .map((admin) => ({
        userId: admin.user.id,
        email: admin.user.email || school.email,
        phone: admin.user.phone || school.phone,
      }));
    if (!recipients.length && (school.email || school.phone)) {
      recipients.push({ userId: null, email: school.email, phone: school.phone });
    }

    let emailSent = 0;
    let emailFailed = 0;
    let emailSkipped = 0;
    let smsSent = 0;
    let smsFailed = 0;
    let smsSkipped = 0;

    for (const recipient of recipients) {
      const email = recipient.email?.trim();
      const phone = recipient.phone?.trim();

      let emailDelivery:
        | { status: DeliveryStatus; providerRef?: string; error?: string }
        | null = null;
      if (email) {
        try {
          const result = await this.emailProvider.send({
            to: email,
            subject: `[SchooMA] ${title}`,
            body: emailBody,
          });
          emailDelivery = result.success
            ? { status: DeliveryStatus.SENT, providerRef: result.reference }
            : { status: DeliveryStatus.FAILED, error: result.error };
          if (result.success) emailSent += 1;
          else emailFailed += 1;
        } catch (error: any) {
          emailDelivery = {
            status: DeliveryStatus.FAILED,
            error: error?.message || 'Email delivery failed unexpectedly',
          };
          emailFailed += 1;
        }
      } else {
        emailSkipped += 1;
      }

      let smsDelivery:
        | { status: DeliveryStatus; providerRef?: string; error?: string; senderId?: string }
        | null = null;
      if (phone) {
        try {
          // Platform message. It is not attributed to a school, so it keeps the
          // central platform sender rather than a school identity.
          const result = await this.smsProvider.send({ to: phone, message: smsBody });
          smsDelivery = result.success
            ? { status: DeliveryStatus.SENT, providerRef: result.reference, senderId: result.senderId }
            : { status: DeliveryStatus.FAILED, error: result.error, senderId: result.senderId };
          if (result.success) smsSent += 1;
          else smsFailed += 1;
        } catch (error: any) {
          smsDelivery = {
            status: DeliveryStatus.FAILED,
            error: error?.message || 'SMS delivery failed unexpectedly',
          };
          smsFailed += 1;
        }
      } else {
        smsSkipped += 1;
      }

      // Without a recipient account there is nowhere to store the in-app copy;
      // the email/SMS just sent still carries the message.
      if (!recipient.userId) continue;

      try {
        await this.prisma.notification.create({
        data: {
          schoolId: school.id,
          userId: recipient.userId,
          notificationType: 'SCHOOL_APPROVAL',
          title,
          content,
          priority: NotificationPriority.HIGH,
          status: NotificationStatus.SENT,
          deliveries: {
            create: [
              {
                channel: CommunicationChannel.IN_APP,
                status: DeliveryStatus.DELIVERED,
                deliveredAt: new Date(),
                attemptCount: 1,
                lastAttemptAt: new Date(),
              },
              ...(emailDelivery
                ? [
                    {
                      channel: CommunicationChannel.EMAIL,
                      provider: 'SMTP',
                      status: emailDelivery.status,
                      providerRef: emailDelivery.providerRef,
                      errorMessage: emailDelivery.error,
                      attemptCount: 1,
                      lastAttemptAt: new Date(),
                      sentAt: emailDelivery.status === DeliveryStatus.SENT ? new Date() : null,
                      failedAt: emailDelivery.status === DeliveryStatus.FAILED ? new Date() : null,
                    },
                  ]
                : []),
              ...(smsDelivery
                ? [
                    {
                      channel: CommunicationChannel.SMS,
                      provider: 'Arkesel',
                      status: smsDelivery.status,
                      providerRef: smsDelivery.providerRef,
                      errorMessage: smsDelivery.error,
                      smsSenderId: smsDelivery.senderId ?? null,
                      attemptCount: 1,
                      lastAttemptAt: new Date(),
                      sentAt: smsDelivery.status === DeliveryStatus.SENT ? new Date() : null,
                      failedAt: smsDelivery.status === DeliveryStatus.FAILED ? new Date() : null,
                    },
                  ]
                : []),
            ],
          },
        },
        });
      } catch {
        // Keep the approval even if the in-app copy cannot be stored. The
        // email/SMS just sent is the durable channel.
      }
    }

    return {
      recipients: recipients.length,
      emailSent,
      emailFailed,
      emailSkipped,
      smsSent,
      smsFailed,
      smsSkipped,
    };
  }

  /**
   * Repairs the historical gap left before approval started granting trials:
   * tenants parked in TRIAL that own no SchoolSubscription row. Those schools
   * made every billing surface read as empty even though the endpoints were
   * answering correctly.
   *
   * Deliberately reuses grantTrialSubscription rather than writing rows here,
   * so a backfilled school gets exactly what a newly approved school gets
   * (same plan resolution, same dates, same audit action) and the operation
   * stays idempotent - running it twice grants nothing the second time.
   *
   * Only TRIAL tenants are touched. An ACTIVE school with no subscription is
   * reported, not silently given a paid plan - creating a billing record for a
   * payment that never happened would be fabrication.
   */
  async backfillTrialSubscriptions(actorId: string, dryRun = false) {
    const orphans = await this.prisma.school.findMany({
      where: { status: SchoolStatus.TRIAL, subscription: { is: null } },
      select: { id: true, name: true, code: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const activeWithoutSubscription = await this.prisma.school.count({
      where: { status: SchoolStatus.ACTIVE, subscription: { is: null } },
    });

    if (dryRun) {
      return {
        dryRun: true,
        candidates: orphans.length,
        schools: orphans,
        activeWithoutSubscription,
      };
    }

    const granted: Array<{ schoolId: string; planCode: string; trialEnd: Date | null }> = [];
    const skipped: Array<{ schoolId: string; reason: string }> = [];

    for (const school of orphans) {
      // One transaction per school: a failure on tenant 7 must not roll back
      // the six tenants that already succeeded.
      const outcome = await this.prisma.$transaction((tx) =>
        this.grantTrialSubscription(tx, school.id, actorId),
      );
      if (outcome.kind === 'granted') {
        granted.push({
          schoolId: school.id,
          planCode: outcome.subscription.plan?.code,
          trialEnd: outcome.subscription.trialEnd,
        });
      } else {
        skipped.push({ schoolId: school.id, reason: outcome.reason });
      }
    }

    if (granted.length) {
      await this.audit.log({
        userId: actorId,
        action: 'SUBSCRIPTION_TRIAL_BACKFILLED',
        module: 'BILLING',
        metadata: {
          candidates: orphans.length,
          granted: granted.length,
          skipped: skipped.length,
          grantedSchoolIds: granted.map((g) => g.schoolId),
          skipReasons: Array.from(new Set(skipped.map((s) => s.reason))),
        },
      });
    }

    return {
      dryRun: false,
      candidates: orphans.length,
      granted: granted.length,
      skipped: skipped.length,
      activeWithoutSubscription,
      results: granted,
      skippedReasons: skipped,
    };
  }

  async assignSubscription(
    schoolId: string,
    dto: { planId: string; pricingId?: string; status?: SubscriptionStatus },
    actorId: string,
  ) {
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found');

    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id: dto.planId },
      include: { pricing: true },
    });
    if (!plan) throw new NotFoundException('Subscription plan not found');
    if (plan.status === 'ARCHIVED') throw new BadRequestException('Cannot assign an archived plan');

    const pricing = dto.pricingId
      ? plan.pricing.find((item) => item.id === dto.pricingId)
      : plan.pricing.find((item) => item.isActive);
    if (!pricing) throw new BadRequestException('Plan has no active pricing tier configured');

    const months = this.intervalMonths(pricing.interval);
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + months);
    const status = dto.status || SubscriptionStatus.ACTIVE;

    // A trial must have a real end date, otherwise `checkFeature` treats it as
    // an eternal trial. Fall back to the paid period when the plan defines no
    // trial length, so an operator can never accidentally grant forever.
    const trialDays = plan.trialDays ?? 0;
    const trialEnd =
      status === SubscriptionStatus.TRIALING
        ? new Date(now.getTime() + (trialDays > 0 ? trialDays : months * 30) * 24 * 60 * 60 * 1000)
        : null;

    const subscription = await this.prisma.schoolSubscription.upsert({
      where: { schoolId },
      update: {
        planId: plan.id,
        pricingId: pricing.id,
        status,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        trialStart: status === SubscriptionStatus.TRIALING ? now : null,
        trialEnd,
        endedAt: null,
        suspendedAt: status === SubscriptionStatus.SUSPENDED ? now : null,
        cancelledAt: null,
        cancellationReason: null,
        autoRenew: status !== SubscriptionStatus.CANCELLED,
      },
      create: {
        schoolId,
        planId: plan.id,
        pricingId: pricing.id,
        status,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        trialStart: status === SubscriptionStatus.TRIALING ? now : null,
        trialEnd,
      },
      include: { plan: true, pricing: true },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SUBSCRIPTION_ASSIGNED',
      module: 'BILLING',
      resourceId: subscription.id,
      metadata: { planId: plan.id, planName: plan.name, pricingId: pricing.id, status },
    });

    return subscription;
  }

  async getSubscriptions(params: {
    skip?: number;
    take?: number;
    search?: string;
    status?: SubscriptionStatus;
    schoolId?: string;
    planId?: string;
    from?: string;
    to?: string;
  }) {
    const skip = Math.max(0, params.skip ?? 0);
    const take = Math.min(100, Math.max(1, params.take ?? 20));
    const now = new Date();
    const soon = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const periodRange = this.dateRange(params.from, params.to);

    const where: Prisma.SchoolSubscriptionWhereInput = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.schoolId ? { schoolId: params.schoolId } : {}),
      ...(params.planId ? { planId: params.planId } : {}),
      ...(periodRange ? { currentPeriodEnd: periodRange } : {}),
      ...(params.search
        ? {
            school: {
              OR: [
                { name: { contains: params.search, mode: 'insensitive' } },
                { code: { contains: params.search, mode: 'insensitive' } },
                { email: { contains: params.search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };

    const [items, total, grouped, expiringSoon, withoutSubscription, pendingPayments, revenue, upcomingRenewals] = await Promise.all([
      this.prisma.schoolSubscription.findMany({
        where,
        skip,
        take,
        include: {
          school: { select: { id: true, name: true, code: true, status: true } },
          plan: { select: { id: true, name: true, code: true, features: true } },
          pricing: true,
        },
        orderBy: [{ currentPeriodEnd: 'asc' }],
      }),
      this.prisma.schoolSubscription.count({ where }),
      this.prisma.schoolSubscription.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.schoolSubscription.count({
        where: {
          status: {
            in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING, SubscriptionStatus.PAST_DUE],
          },
          currentPeriodEnd: { gte: now, lte: soon },
        },
      }),
      this.prisma.school.count({ where: { subscription: { is: null } } }),
      this.prisma.platformPayment.count({
        where: {
          status: {
            in: [PlatformPaymentStatus.PENDING, PlatformPaymentStatus.PROCESSING],
          },
          ...(params.schoolId ? { schoolId: params.schoolId } : {}),
        },
      }),
      this.prisma.platformPayment.aggregate({
        where: {
          status: PlatformPaymentStatus.SUCCESS,
          ...(params.schoolId ? { schoolId: params.schoolId } : {}),
        },
        _sum: { amountPesewas: true, amount: true },
      }),
      this.prisma.schoolSubscription.count({
        where: {
          status: {
            in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING, SubscriptionStatus.PAST_DUE],
          },
          currentPeriodEnd: { gte: now, lte: soon },
          ...(params.schoolId ? { schoolId: params.schoolId } : {}),
          ...(params.planId ? { planId: params.planId } : {}),
        },
      }),
    ]);

    const byStatus = grouped.reduce<Record<string, number>>((acc, row) => {
      acc[row.status] = row._count._all;
      return acc;
    }, {});

    const subscriptionWhere: Prisma.SchoolSubscriptionWhereInput = {
      ...(params.schoolId ? { schoolId: params.schoolId } : {}),
      ...(params.planId ? { planId: params.planId } : {}),
      ...(periodRange ? { currentPeriodEnd: periodRange } : {}),
    };
    const [scopeGrouped, revenueScope] = await Promise.all([
      this.prisma.schoolSubscription.groupBy({
        by: ['status'],
        where: subscriptionWhere,
        _count: { _all: true },
      }),
      this.prisma.platformPayment.aggregate({
        where: {
          status: PlatformPaymentStatus.SUCCESS,
          ...(params.schoolId ? { schoolId: params.schoolId } : {}),
          ...(params.planId
            ? { subscription: { planId: params.planId } }
            : {}),
        },
        _sum: { amountPesewas: true, amount: true },
      }),
    ]);
    const scopeByStatus = scopeGrouped.reduce<Record<string, number>>((acc, row) => {
      acc[row.status] = row._count._all;
      return acc;
    }, {});
    const revenuePesewas =
      Number(revenueScope._sum.amountPesewas ?? 0) ||
      toPesewas(revenueScope._sum.amount ?? 0);

    return {
      items,
      total,
      skip,
      take,
      summary: {
        totalSubscriptions: grouped.reduce((sum, row) => sum + row._count._all, 0),
        totalSubscribedSchools: grouped.reduce((sum, row) => sum + row._count._all, 0),
        active: byStatus[SubscriptionStatus.ACTIVE] ?? 0,
        pending: byStatus[SubscriptionStatus.PENDING] ?? 0,
        trialing: byStatus[SubscriptionStatus.TRIALING] ?? 0,
        pastDue: byStatus[SubscriptionStatus.PAST_DUE] ?? 0,
        suspended: byStatus[SubscriptionStatus.SUSPENDED] ?? 0,
        cancelled: byStatus[SubscriptionStatus.CANCELLED] ?? 0,
        expired: byStatus[SubscriptionStatus.EXPIRED] ?? 0,
        expiringSoon,
        upcomingRenewals,
        pendingPayments,
        withoutSubscription,
        revenuePesewas,
        revenue: fromPesewas(revenuePesewas),
        paymentsReceivedPesewas: revenuePesewas,
        paymentsReceived: fromPesewas(revenuePesewas),
        currency: PLATFORM_CURRENCY,
        scopedActive: scopeByStatus[SubscriptionStatus.ACTIVE] ?? 0,
        scopedExpired: scopeByStatus[SubscriptionStatus.EXPIRED] ?? 0,
        scopedCancelled: scopeByStatus[SubscriptionStatus.CANCELLED] ?? 0,
        scopedTotal: scopeGrouped.reduce((sum, row) => sum + row._count._all, 0),
      },
    };
  }

  /**
   * Lifecycle changes that are not a plan change (suspend, reactivate, cancel,
   * expire) belong here rather than on the school endpoint: they must not reset
   * the billing period or silently move a school onto another plan.
   */
  async updateSubscriptionStatus(
    subscriptionId: string,
    status: SubscriptionStatus,
    reason: string | undefined,
    actorId: string,
  ) {
    const subscription = await this.prisma.schoolSubscription.findUnique({
      where: { id: subscriptionId },
      include: {
        plan: { select: { name: true, code: true, trialDays: true } },
        school: { select: { id: true, name: true } },
      },
    });
    if (!subscription) throw new NotFoundException('Subscription not found');

    const now = new Date();
    const data: Prisma.SchoolSubscriptionUncheckedUpdateInput = {
      status,
      suspendedAt: status === SubscriptionStatus.SUSPENDED ? now : null,
      endedAt:
        status === SubscriptionStatus.EXPIRED || status === SubscriptionStatus.CANCELLED
          ? now
          : null,
      cancelledAt: status === SubscriptionStatus.CANCELLED ? now : null,
      cancellationReason:
        status === SubscriptionStatus.CANCELLED
          ? reason || 'Cancelled by platform operator'
          : null,
      autoRenew: status !== SubscriptionStatus.CANCELLED,
    };

    // Reactivating into a trial needs a bounded window; keeping a stale or
    // missing trialEnd would either end it instantly or never let it expire.
    if (status === SubscriptionStatus.TRIALING) {
      const trialDays = subscription.plan.trialDays > 0 ? subscription.plan.trialDays : 14;
      data.trialStart = subscription.trialStart ?? now;
      data.trialEnd = subscription.trialEnd ?? new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);
    }

    const updated = await this.prisma.schoolSubscription.update({
      where: { id: subscriptionId },
      data,
      include: {
        school: { select: { id: true, name: true, code: true, status: true } },
        plan: { select: { id: true, name: true, code: true } },
        pricing: true,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId: subscription.schoolId,
      action: 'SUBSCRIPTION_STATUS_CHANGED',
      module: 'BILLING',
      resourceId: subscriptionId,
      metadata: {
        school: subscription.school.name,
        plan: subscription.plan.code,
        from: subscription.status,
        to: status,
        reason: reason || null,
      },
    });
    this.publishSubscriptionStatus(
      updated,
      'SUBSCRIPTION_STATUS_CHANGED',
      status === SubscriptionStatus.ACTIVE
        ? 'Your subscription has been reactivated.'
        : `Your subscription status is now ${String(status).toLowerCase().replace(/_/g, ' ')}.`,
    );

    return updated;
  }

  async getBillingMetrics() {
    return this.billingMetrics();
  }

  async getPaymentGatewayStatus() {
    return this.paystack.getPublicStatus();
  }

  async getInvoices(params: {
    skip?: number;
    take?: number;
    search?: string;
    status?: PlatformInvoiceStatus;
    schoolId?: string;
    planId?: string;
    from?: string;
    to?: string;
    provider?: string;
    mode?: string;
  }) {
    const skip = Math.max(0, params.skip ?? 0);
    const take = Math.min(100, Math.max(1, params.take ?? 20));
    const issueDate = this.dateRange(params.from, params.to);
    const invoiceWhere: Prisma.PlatformInvoiceWhereInput = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.schoolId ? { schoolId: params.schoolId } : {}),
      ...(params.planId ? { subscription: { planId: params.planId } } : {}),
      ...(issueDate ? { issueDate } : {}),
      ...(params.search
        ? {
            OR: [
              { invoiceNumber: { contains: params.search, mode: 'insensitive' } },
              { school: { name: { contains: params.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const paymentScope: Prisma.PlatformPaymentWhereInput = {
      ...(params.provider
        ? { provider: { equals: params.provider, mode: 'insensitive' } }
        : {}),
      ...(params.mode ? { mode: params.mode.toUpperCase() } : {}),
    };
    const where: Prisma.PlatformInvoiceWhereInput = Object.keys(paymentScope).length
      ? { ...invoiceWhere, payments: { some: paymentScope } }
      : invoiceWhere;

    const [items, total] = await Promise.all([
      this.prisma.platformInvoice.findMany({
        where,
        skip,
        take,
        orderBy: { issueDate: 'desc' },
        include: {
          school: { select: { id: true, name: true, code: true } },
          subscription: { include: { plan: { select: { id: true, name: true } } } },
          payments: { orderBy: { paymentDate: 'desc' } },
        },
      }),
      this.prisma.platformInvoice.count({ where }),
    ]);

    return {
      items: items.map((invoice) => {
        const totalPesewas = resolvePesewas(invoice.totalPesewas, invoice.total);
        const amountPaidPesewas = invoice.payments
          .filter((payment) => payment.status === PlatformPaymentStatus.SUCCESS)
          .reduce(
            (sum, payment) =>
              sum + resolvePesewas(payment.amountPesewas, payment.amount),
            0,
          );
        return {
          ...invoice,
          totalPesewas,
          paidPesewas: resolvePesewas(invoice.paidPesewas, 0),
          total: fromPesewas(totalPesewas),
          amountPaidPesewas,
          amountPaid: fromPesewas(amountPaidPesewas),
          currency: PLATFORM_CURRENCY,
        };
      }),
      total,
      skip,
      take,
    };
  }

  async getPayments(params: {
    skip?: number;
    take?: number;
    search?: string;
    status?: PlatformPaymentStatus;
    provider?: string;
    momoProvider?: string;
    mode?: string;
    from?: string;
    to?: string;
    schoolId?: string;
    planId?: string;
  }) {
    const skip = Math.max(0, params.skip ?? 0);
    const take = Math.min(100, Math.max(1, params.take ?? 20));
    const paymentDate = this.dateRange(params.from, params.to);
    const where: Prisma.PlatformPaymentWhereInput = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.schoolId ? { schoolId: params.schoolId } : {}),
      ...(params.planId ? { subscription: { planId: params.planId } } : {}),
      ...(params.provider
        ? { provider: { equals: params.provider, mode: 'insensitive' } }
        : {}),
      ...(params.momoProvider
        ? { momoProvider: { equals: params.momoProvider, mode: 'insensitive' } }
        : {}),
      ...(params.mode ? { mode: params.mode.toUpperCase() } : {}),
      ...(paymentDate ? { paymentDate } : {}),
      ...(params.search
        ? {
            OR: [
              { paymentReference: { contains: params.search, mode: 'insensitive' } },
              { externalReference: { contains: params.search, mode: 'insensitive' } },
              { failureReason: { contains: params.search, mode: 'insensitive' } },
              { provider: { contains: params.search, mode: 'insensitive' } },
              { momoProvider: { contains: params.search, mode: 'insensitive' } },
              { payerEmail: { contains: params.search, mode: 'insensitive' } },
              { school: { name: { contains: params.search, mode: 'insensitive' } } },
              { invoice: { invoiceNumber: { contains: params.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.platformPayment.findMany({
        where,
        skip,
        take,
        orderBy: { paymentDate: 'desc' },
        include: {
          school: { select: { id: true, name: true, code: true } },
          invoice: { select: { id: true, invoiceNumber: true, status: true } },
          subscription: { include: { plan: { select: { id: true, name: true } } } },
        },
      }),
      this.prisma.platformPayment.count({ where }),
    ]);

    return {
      items: items.map((payment) => ({
        ...payment,
        amountPesewas: resolvePesewas(payment.amountPesewas, payment.amount),
        amount: fromPesewas(
          resolvePesewas(payment.amountPesewas, payment.amount),
        ),
        currency: PLATFORM_CURRENCY,
      })),
      total,
      skip,
      take,
    };
  }

  async voidInvoice(invoiceId: string, actorId: string) {
    const invoice = await this.prisma.platformInvoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) throw new NotFoundException('Invoice not found');
    if (invoice.status === PlatformInvoiceStatus.PAID) {
      throw new BadRequestException('Paid invoices cannot be voided');
    }

    const updated = await this.prisma.platformInvoice.update({
      where: { id: invoiceId },
      data: { status: PlatformInvoiceStatus.VOID },
    });
    await this.audit.log({
      userId: actorId,
      schoolId: invoice.schoolId,
      action: 'PLATFORM_INVOICE_VOIDED',
      module: 'BILLING',
      resourceId: invoiceId,
      metadata: { invoiceNumber: invoice.invoiceNumber, previousStatus: invoice.status },
    });
    try {
      const payload = {
        schoolId: invoice.schoolId,
        eventType: 'INVOICE_VOIDED',
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        invoiceStatus: PlatformInvoiceStatus.VOID,
        timestamp: new Date().toISOString(),
      };
      this.realtime?.broadcastToSchool(invoice.schoolId, 'billing.updated', payload);
      this.realtime?.broadcastToPlatform('platform.billing.updated', payload);
    } catch {
      // best effort
    }
    return updated;
  }

  async getPlans() {
    const plans = await this.prisma.subscriptionPlan.findMany({
      include: {
        pricing: { orderBy: { createdAt: 'asc' } },
        _count: { select: { subscriptions: true } },
      },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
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

  async createPlan(dto: any, actorId: string) {
    return this.subscriptions.createPlan(dto, actorId);
  }

  async updatePlan(planId: string, dto: any, actorId: string) {
    return this.subscriptions.updatePlan(planId, dto, actorId);
  }

  async archivePlan(planId: string, actorId: string) {
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id: planId },
      include: {
        _count: {
          select: {
            subscriptions: {
              where: {
                status: {
                  in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING, SubscriptionStatus.PAST_DUE],
                },
              },
            },
          },
        },
      },
    });
    if (!plan) throw new NotFoundException('Plan not found');
    if (plan._count.subscriptions > 0) {
      throw new BadRequestException(
        `Plan has ${plan._count.subscriptions} active subscription(s). Move them to another plan before archiving.`,
      );
    }

    const updated = await this.prisma.subscriptionPlan.update({
      where: { id: planId },
      data: { status: 'ARCHIVED' },
    });
    await this.audit.log({
      userId: actorId,
      action: 'PLAN_ARCHIVED',
      module: 'BILLING',
      resourceId: planId,
      metadata: { code: plan.code, name: plan.name },
    });
    return updated;
  }

  async getAuditLogs(params: {
    skip?: number;
    take?: number;
    search?: string;
    action?: string;
    module?: string;
    schoolId?: string;
    from?: string;
    to?: string;
  }) {
    const skip = Math.max(0, params.skip ?? 0);
    const take = Math.min(200, Math.max(1, params.take ?? 50));
    const createdAt = this.dateRange(params.from, params.to);

    let searchUserIds: string[] = [];
    if (params.search) {
      const users = await this.prisma.user.findMany({
        where: {
          OR: [
            { email: { contains: params.search, mode: 'insensitive' } },
            { firstName: { contains: params.search, mode: 'insensitive' } },
            { lastName: { contains: params.search, mode: 'insensitive' } },
          ],
        },
        select: { id: true },
        take: 100,
      });
      searchUserIds = users.map((user) => user.id);
    }

    const where: Prisma.AuditLogWhereInput = {
      ...(params.action ? { action: params.action } : {}),
      ...(params.module ? { module: params.module } : {}),
      ...(params.schoolId ? { schoolId: params.schoolId } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(params.search
        ? {
            OR: [
              { action: { contains: params.search, mode: 'insensitive' } },
              { module: { contains: params.search, mode: 'insensitive' } },
              { resourceId: { contains: params.search, mode: 'insensitive' } },
              ...(searchUserIds.length ? [{ userId: { in: searchUserIds } }] : []),
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    const userIds = [...new Set(items.map((item) => item.userId).filter(Boolean))] as string[];
    const schoolIds = [...new Set(items.map((item) => item.schoolId).filter(Boolean))] as string[];
    const [users, schools] = await Promise.all([
      userIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, firstName: true, lastName: true, email: true },
          })
        : [],
      schoolIds.length
        ? this.prisma.school.findMany({
            where: { id: { in: schoolIds } },
            select: { id: true, name: true, code: true },
          })
        : [],
    ]);
    const userMap = new Map<string, any>(users.map((user) => [user.id, user] as [string, any]));
    const schoolMap = new Map<string, any>(schools.map((school) => [school.id, school] as [string, any]));

    return {
      items: items.map((item) => ({
        ...item,
        actor: item.userId ? userMap.get(item.userId) || null : null,
        school: item.schoolId ? schoolMap.get(item.schoolId) || null : null,
      })),
      total,
      skip,
      take,
    };
  }

  async getAuditFilters() {
    const [actions, modules] = await Promise.all([
      this.prisma.auditLog.groupBy({ by: ['action'], _count: { _all: true }, orderBy: { action: 'asc' } }),
      this.prisma.auditLog.groupBy({ by: ['module'], _count: { _all: true }, orderBy: { module: 'asc' } }),
    ]);
    return {
      actions: actions.map((item) => ({ value: item.action, count: item._count._all })),
      modules: modules.map((item) => ({ value: item.module, count: item._count._all })),
    };
  }

  async getSecurityOverview() {
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const [activeSessions, openIncidents, incidentGroups, highRiskEvents, mfaUsers, activeUsers, recentEvents] =
      await Promise.all([
        this.prisma.userSession.count({
          where: { status: SessionStatus.ACTIVE, expiresAt: { gt: now } },
        }),
        this.prisma.securityIncident.count({
          where: { status: { in: [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING] } },
        }),
        this.prisma.securityIncident.groupBy({
          by: ['severity'],
          where: { status: { in: [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING] } },
          _count: { _all: true },
        }),
        this.prisma.securityEvent.count({
          where: {
            createdAt: { gte: dayAgo },
            severity: { in: [SecuritySeverity.HIGH, SecuritySeverity.CRITICAL] },
          },
        }),
        this.prisma.mfaMethod.findMany({
          where: { verifiedAt: { not: null } },
          distinct: ['userId'],
          select: { userId: true },
        }),
        this.prisma.user.count({ where: { isActive: true } }),
        this.prisma.securityEvent.findMany({
          take: 8,
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
        }),
      ]);

    const incidentCounts = Object.fromEntries(
      incidentGroups.map((group) => [group.severity, group._count._all]),
    ) as Record<string, number>;
    const mfaAdoption = activeUsers ? Math.round((mfaUsers.length / activeUsers) * 100) : 0;
    const criticalIncidents = incidentCounts.CRITICAL || 0;
    const highIncidents = incidentCounts.HIGH || 0;

    return {
      activeSessions,
      openIncidents,
      criticalIncidents,
      highIncidents,
      incidentCounts,
      highRiskEvents24h: highRiskEvents,
      mfaAdoption,
      mfaUsers: mfaUsers.length,
      activeUsers,
      riskStatus: criticalIncidents > 0 ? 'CRITICAL' : highIncidents > 0 ? 'ELEVATED' : highRiskEvents > 10 ? 'GUARDED' : 'HEALTHY',
      recentEvents,
      generatedAt: now.toISOString(),
    };
  }

  async getSecurityIncidents(params: {
    skip?: number;
    take?: number;
    status?: IncidentStatus;
    severity?: SecuritySeverity;
    search?: string;
  }) {
    const skip = Math.max(0, params.skip ?? 0);
    const take = Math.min(100, Math.max(1, params.take ?? 20));
    const where: Prisma.SecurityIncidentWhereInput = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.severity ? { severity: params.severity } : {}),
      ...(params.search
        ? {
            OR: [
              { title: { contains: params.search, mode: 'insensitive' } },
              { description: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.securityIncident.findMany({
        where,
        skip,
        take,
        orderBy: { detectedAt: 'desc' },
        include: { school: { select: { id: true, name: true, code: true } } },
      }),
      this.prisma.securityIncident.count({ where }),
    ]);
    return { items, total, skip, take };
  }

  async updateSecurityIncident(incidentId: string, dto: { status: string; note?: string }, actorId: string) {
    const incident = await this.prisma.securityIncident.findUnique({ where: { id: incidentId } });
    if (!incident) throw new NotFoundException('Security incident not found');
    const status = dto.status as IncidentStatus;
    const updated = await this.prisma.securityIncident.update({
      where: { id: incidentId },
      data: {
        status,
        resolvedAt: status === IncidentStatus.RESOLVED || status === IncidentStatus.CLOSED ? new Date() : null,
      },
    });
    await this.audit.log({
      userId: actorId,
      schoolId: incident.schoolId || undefined,
      action: 'SECURITY_INCIDENT_UPDATED',
      module: 'SECURITY',
      resourceId: incidentId,
      metadata: { previousStatus: incident.status, newStatus: status, note: dto.note || null },
    });
    return updated;
  }

  async getSecurityEvents(params: {
    skip?: number;
    take?: number;
    severity?: SecuritySeverity;
    eventType?: string;
    search?: string;
  }) {
    const skip = Math.max(0, params.skip ?? 0);
    const take = Math.min(200, Math.max(1, params.take ?? 50));
    let searchUserIds: string[] = [];
    if (params.search) {
      const users = await this.prisma.user.findMany({
        where: {
          OR: [
            { email: { contains: params.search, mode: 'insensitive' } },
            { firstName: { contains: params.search, mode: 'insensitive' } },
            { lastName: { contains: params.search, mode: 'insensitive' } },
          ],
        },
        select: { id: true },
        take: 100,
      });
      searchUserIds = users.map((user) => user.id);
    }
    const where: Prisma.SecurityEventWhereInput = {
      ...(params.severity ? { severity: params.severity } : {}),
      ...(params.eventType ? { eventType: params.eventType as any } : {}),
      ...(params.search
        ? {
            OR: [
              { ipAddress: { contains: params.search, mode: 'insensitive' } },
              ...(searchUserIds.length ? [{ userId: { in: searchUserIds } }] : []),
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.securityEvent.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true } },
          school: { select: { id: true, name: true } },
        },
      }),
      this.prisma.securityEvent.count({ where }),
    ]);
    return { items, total, skip, take };
  }

  async getSecurityPolicy() {
    const policy = await this.prisma.securityPolicy.findFirst({ where: { schoolId: null } });
    return (
      policy || {
        id: null,
        schoolId: null,
        passwordMinLength: 8,
        passwordRequireUpper: true,
        passwordRequireNumber: true,
        passwordRequireSymbol: true,
        mfaEnforcement: 'OPTIONAL',
        sessionTimeoutMinutes: 60,
        idleTimeoutMinutes: 15,
        maxConcurrentSessions: 5,
        lockoutThreshold: 5,
        lockoutDurationMinutes: 30,
      }
    );
  }

  async updateSecurityPolicy(dto: any, actorId: string) {
    const existing = await this.prisma.securityPolicy.findFirst({ where: { schoolId: null } });
    const data = { ...dto };
    if (data.mfaEnforcement) data.mfaEnforcement = data.mfaEnforcement as any;
    const policy = existing
      ? await this.prisma.securityPolicy.update({ where: { id: existing.id }, data })
      : await this.prisma.securityPolicy.create({ data: { ...data, schoolId: null } });

    await this.audit.log({
      userId: actorId,
      action: 'PLATFORM_SECURITY_POLICY_UPDATED',
      module: 'SECURITY',
      resourceId: policy.id,
      metadata: { changedFields: Object.keys(dto) },
    });
    return policy;
  }

  async getMaintenanceWindows() {
    return this.prisma.maintenanceWindow.findMany({
      include: {
        schools: { select: { id: true, name: true, code: true, status: true } },
      },
      orderBy: { startAt: 'desc' },
    });
  }

  async createMaintenanceWindow(dto: any, actorId: string) {
    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      throw new BadRequestException('Valid start and end dates are required');
    }
    if (endAt <= startAt) throw new BadRequestException('End time must be after start time');
    const allSchools = dto.allSchools ?? true;
    if (!allSchools && !dto.schoolIds?.length) {
      throw new BadRequestException('Select at least one school or target all schools');
    }

    const window = await this.prisma.maintenanceWindow.create({
      data: {
        title: dto.title,
        description: dto.description || null,
        affectedServices: dto.affectedServices,
        startAt,
        endAt,
        priority: dto.priority || NotificationPriority.NORMAL,
        allSchools,
        createdBy: actorId,
        schools: allSchools ? undefined : { connect: dto.schoolIds.map((id: string) => ({ id })) },
      },
      include: { schools: { select: { id: true, name: true, code: true, status: true } } },
    });

    await this.audit.log({
      userId: actorId,
      action: 'MAINTENANCE_SCHEDULED',
      module: 'SYSTEM',
      resourceId: window.id,
      metadata: {
        title: window.title,
        startAt,
        endAt,
        allSchools,
        schoolCount: window.schools.length,
      },
    });
    return window;
  }

  async updateMaintenanceWindow(windowId: string, dto: any, actorId: string) {
    const existing = await this.prisma.maintenanceWindow.findUnique({ where: { id: windowId } });
    if (!existing) throw new NotFoundException('Maintenance window not found');

    const startAt = dto.startAt ? new Date(dto.startAt) : existing.startAt;
    const endAt = dto.endAt ? new Date(dto.endAt) : existing.endAt;
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      throw new BadRequestException('Valid start and end dates are required');
    }
    if (endAt <= startAt) throw new BadRequestException('End time must be after start time');

    const allSchools = dto.allSchools ?? existing.allSchools;
    if (!allSchools && dto.schoolIds && dto.schoolIds.length === 0) {
      throw new BadRequestException('Select at least one school or target all schools');
    }

    const updated = await this.prisma.maintenanceWindow.update({
      where: { id: windowId },
      data: {
        ...(dto.title ? { title: dto.title } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.affectedServices ? { affectedServices: dto.affectedServices } : {}),
        ...(dto.startAt ? { startAt } : {}),
        ...(dto.endAt ? { endAt } : {}),
        ...(dto.priority ? { priority: dto.priority } : {}),
        allSchools,
        ...(dto.schoolIds
          ? { schools: { set: dto.schoolIds.map((id: string) => ({ id })) } }
          : allSchools
            ? { schools: { set: [] } }
            : {}),
      },
      include: { schools: { select: { id: true, name: true, code: true, status: true } } },
    });

    await this.audit.log({
      userId: actorId,
      action: 'MAINTENANCE_UPDATED',
      module: 'SYSTEM',
      resourceId: windowId,
      metadata: { changedFields: Object.keys(dto), status: updated.status },
    });
    return updated;
  }

  async getMaintenanceStatus(schoolId?: string) {
    const now = new Date();
    await this.prisma.maintenanceWindow.updateMany({
      where: {
        status: MaintenanceStatus.ACTIVE,
        endAt: { lte: now },
      },
      data: {
        status: MaintenanceStatus.COMPLETED,
        endedAt: now,
      },
    });

    const audience = schoolId
      ? {
          OR: [
            { allSchools: true },
            { schools: { some: { id: schoolId } } },
          ],
        }
      : { allSchools: true };

    const [active, upcoming] = await Promise.all([
      this.prisma.maintenanceWindow.findMany({
        where: {
          ...audience,
          status: MaintenanceStatus.ACTIVE,
          startAt: { lte: now },
          endAt: { gt: now },
        },
        include: {
          schools: { select: { id: true, name: true, code: true } },
        },
        orderBy: { startAt: 'asc' },
      }),
      this.prisma.maintenanceWindow.findMany({
        where: {
          ...audience,
          status: MaintenanceStatus.SCHEDULED,
          endAt: { gt: now },
        },
        include: {
          schools: { select: { id: true, name: true, code: true } },
        },
        orderBy: { startAt: 'asc' },
        take: 10,
      }),
    ]);

    return {
      serverTime: now,
      active,
      upcoming,
      isInMaintenance: active.length > 0,
    };
  }

  async startMaintenanceWindow(windowId: string, actorId: string) {
    const window = await this.prisma.maintenanceWindow.findUnique({
      where: { id: windowId },
    });
    if (!window) throw new NotFoundException('Maintenance window not found');
    if (window.status !== MaintenanceStatus.SCHEDULED) {
      throw new BadRequestException('Only scheduled maintenance can be started.');
    }

    const now = new Date();
    const updated = await this.prisma.maintenanceWindow.update({
      where: { id: windowId },
      data: {
        status: MaintenanceStatus.ACTIVE,
        startedAt: now,
        endedAt: null,
        cancelledAt: null,
        startAt: window.startAt > now ? now : window.startAt,
        endAt: window.endAt <= now ? new Date(now.getTime() + 60 * 60 * 1000) : window.endAt,
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'MAINTENANCE_STARTED',
      module: 'SYSTEM',
      resourceId: windowId,
      metadata: { title: window.title, startedAt: now },
    });

    return updated;
  }

  async endMaintenanceWindow(windowId: string, actorId: string) {
    const window = await this.prisma.maintenanceWindow.findUnique({
      where: { id: windowId },
    });
    if (!window) throw new NotFoundException('Maintenance window not found');
    if (window.status !== MaintenanceStatus.ACTIVE) {
      throw new BadRequestException('Only active maintenance can be ended.');
    }

    const now = new Date();
    const updated = await this.prisma.maintenanceWindow.update({
      where: { id: windowId },
      data: {
        status: MaintenanceStatus.COMPLETED,
        endedAt: now,
        endAt: now,
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'MAINTENANCE_ENDED',
      module: 'SYSTEM',
      resourceId: windowId,
      metadata: { title: window.title, endedAt: now },
    });

    return updated;
  }

  async cancelMaintenanceWindow(windowId: string, actorId: string, reason?: string) {
    const window = await this.prisma.maintenanceWindow.findUnique({
      where: { id: windowId },
    });
    if (!window) throw new NotFoundException('Maintenance window not found');
    if (
      window.status !== MaintenanceStatus.SCHEDULED &&
      window.status !== MaintenanceStatus.ACTIVE
    ) {
      throw new BadRequestException('This maintenance window cannot be cancelled.');
    }

    const now = new Date();
    const updated = await this.prisma.maintenanceWindow.update({
      where: { id: windowId },
      data: {
        status: MaintenanceStatus.CANCELLED,
        cancelledAt: now,
        endedAt: now,
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'MAINTENANCE_CANCELLED',
      module: 'SYSTEM',
      resourceId: windowId,
      metadata: { title: window.title, reason: reason || null, cancelledAt: now },
    });

    return updated;
  }

  async broadcastMaintenance(windowId: string, actorId: string) {
    const window = await this.prisma.maintenanceWindow.findUnique({
      where: { id: windowId },
      include: { schools: { select: { id: true, name: true } } },
    });
    if (!window) throw new NotFoundException('Maintenance window not found');

    const schools = window.allSchools
      ? await this.prisma.school.findMany({
          where: { status: { in: [SchoolStatus.ACTIVE, SchoolStatus.TRIAL] } },
          select: { id: true, name: true },
        })
      : window.schools;

    const admins = schools.length
      ? await this.prisma.userRole.findMany({
          where: {
            schoolId: { in: schools.map((school) => school.id) },
            role: { name: 'SCHOOL_ADMIN' },
          },
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true, isActive: true } },
            school: { select: { id: true, name: true } },
          },
        })
      : [];

    const recipients = new Map<string, { email: string; name: string; schoolName: string }>();
    for (const admin of admins) {
      if (!admin.user.isActive || !admin.user.email || !admin.school) continue;
      recipients.set(`${admin.school.id}:${admin.user.id}`, {
        email: admin.user.email,
        name: `${admin.user.firstName} ${admin.user.lastName}`.trim(),
        schoolName: admin.school.name,
      });
    }

    let sent = 0;
    let failed = 0;
    for (const recipient of recipients.values()) {
      const result = await this.emailProvider.send({
        to: recipient.email,
        subject: `[SchooMA] ${window.priority} maintenance: ${window.title}`,
        body: `Hello ${recipient.name},\n\nA ${window.priority.toLowerCase()} priority maintenance window has been scheduled for ${recipient.schoolName}.\n\n${window.title}\n${window.description || ''}\n\nStart: ${window.startAt.toLocaleString()}\nEnd: ${window.endAt.toLocaleString()}\nAffected services: ${window.affectedServices.join(', ')}\n\nWe apologize for any inconvenience.`,
      });
      if (result.success) sent += 1;
      else failed += 1;
    }

    await this.audit.log({
      userId: actorId,
      action: 'MAINTENANCE_BROADCAST',
      module: 'SYSTEM',
      resourceId: windowId,
      metadata: { recipients: recipients.size, sent, failed, schoolCount: schools.length },
    });

    return {
      recipients: recipients.size,
      sent,
      failed,
      schools: schools.length,
      message: recipients.size
        ? `Broadcast attempted for ${recipients.size} school administrator(s).`
        : 'No active school administrators were found for the selected schools.',
    };
  }

  async getPlatformAnnouncements() {
    const items = await this.prisma.announcement.findMany({
      where: { schoolId: null },
      orderBy: { createdAt: 'desc' },
      include: {
        author: { select: { id: true, firstName: true, lastName: true, email: true } },
        _count: { select: { notifications: true } },
      },
      take: 50,
    });
    return items;
  }

  async createPlatformAnnouncement(dto: any, actorId: string) {
    if (dto.allSchools === false && !dto.schoolIds?.length) {
      throw new BadRequestException('Select at least one school or target all schools');
    }
    const publishImmediately = dto.publishImmediately ?? false;
    const publishAt = dto.publishAt ? new Date(dto.publishAt) : publishImmediately ? new Date() : null;
    if (publishAt && Number.isNaN(publishAt.getTime())) throw new BadRequestException('Invalid publish date');
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) throw new BadRequestException('Invalid expiry date');
    if (expiresAt && publishAt && expiresAt <= publishAt) {
      throw new BadRequestException('Expiry date must be after the publish date');
    }

    const announcement = await this.prisma.announcement.create({
      data: {
        schoolId: null,
        authorId: actorId,
        title: dto.title,
        content: dto.content,
        priority: dto.priority || NotificationPriority.NORMAL,
        status: publishImmediately ? AnnouncementStatus.PUBLISHED : AnnouncementStatus.DRAFT,
        publishAt,
        expiresAt,
        audiences: { create: [{ audienceType: 'ALL' }] },
      },
      include: { author: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });

    const delivery = publishImmediately
      ? await this.deliverAnnouncement(announcement, dto)
      : null;

    await this.audit.log({
      userId: actorId,
      action: publishImmediately ? 'PLATFORM_ANNOUNCEMENT_PUBLISHED' : 'PLATFORM_ANNOUNCEMENT_CREATED',
      module: 'COMMUNICATION',
      resourceId: announcement.id,
      metadata: {
        title: announcement.title,
        allSchools: dto.allSchools ?? true,
        schoolIds: dto.schoolIds || [],
        delivery,
      },
    });

    return { ...announcement, delivery };
  }

  async publishPlatformAnnouncement(announcementId: string, dto: any, actorId: string) {
    const announcement = await this.prisma.announcement.findFirst({
      where: { id: announcementId, schoolId: null },
      include: { author: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });
    if (!announcement) throw new NotFoundException('Platform announcement not found');
    if (announcement.status === AnnouncementStatus.CANCELLED) {
      throw new BadRequestException('Cancelled announcements cannot be published');
    }

    const notifications = await this.prisma.notification.findMany({
      where: { announcementId },
      select: { schoolId: true },
    });
    const notificationCount = notifications.length;
    if (notificationCount > 0) {
      const schoolIds = new Set(notifications.map((item) => item.schoolId).filter(Boolean));
      return {
        ...announcement,
        delivery: {
          recipients: notificationCount,
          sent: 0,
          failed: 0,
          smsSent: 0,
          smsFailed: 0,
          smsSkipped: 0,
          schools: schoolIds.size,
          alreadyDelivered: true,
        },
      };
    }

    const updated = await this.prisma.announcement.update({
      where: { id: announcementId },
      data: {
        status: AnnouncementStatus.PUBLISHED,
        publishAt: announcement.publishAt || new Date(),
      },
      include: { author: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });
    const delivery = await this.deliverAnnouncement(updated, dto);

    await this.audit.log({
      userId: actorId,
      action: 'PLATFORM_ANNOUNCEMENT_PUBLISHED',
      module: 'COMMUNICATION',
      resourceId: announcementId,
      metadata: { title: updated.title, delivery },
    });

    return { ...updated, delivery };
  }

  private async deliverAnnouncement(announcement: any, options: any) {
    if (options.allSchools === false && !options.schoolIds?.length) {
      throw new BadRequestException('Select at least one school or target all schools');
    }
    const schools = options.allSchools === false && options.schoolIds?.length
      ? await this.prisma.school.findMany({
          where: {
            id: { in: options.schoolIds },
            status: { in: [SchoolStatus.ACTIVE, SchoolStatus.TRIAL] },
          },
          select: { id: true, name: true },
        })
      : await this.prisma.school.findMany({
          where: { status: { in: [SchoolStatus.ACTIVE, SchoolStatus.TRIAL] } },
          select: { id: true, name: true },
        });

    if (!schools.length) return { recipients: 0, sent: 0, failed: 0, schools: 0 };

    const admins = await this.prisma.userRole.findMany({
      where: {
        schoolId: { in: schools.map((school) => school.id) },
        role: { name: 'SCHOOL_ADMIN' },
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            phone: true,
            firstName: true,
            lastName: true,
            isActive: true,
          },
        },
        school: { select: { id: true, name: true } },
      },
    });

    const uniqueRecipients = new Map<string, any>();
    for (const admin of admins) {
      if (!admin.user.isActive || !admin.school) continue;
      uniqueRecipients.set(`${admin.school.id}:${admin.user.id}`, admin);
    }

    let sent = 0;
    let failed = 0;
    let smsSent = 0;
    let smsFailed = 0;
    let smsSkipped = 0;

    for (const admin of uniqueRecipients.values()) {
      let emailDelivery: { status: DeliveryStatus; providerRef?: string; error?: string } | null = null;
      if (options.sendEmail && admin.user.email) {
        const result = await this.emailProvider.send({
          to: admin.user.email,
          subject: `[SchooMA] ${announcement.title}`,
          body: `Hello ${admin.user.firstName || 'Administrator'},\n\n${announcement.content}\n\nThis is a platform-wide announcement from SchooMA.`,
        });
        emailDelivery = result.success
          ? { status: DeliveryStatus.SENT, providerRef: result.reference }
          : { status: DeliveryStatus.FAILED, error: result.error };
        if (result.success) sent += 1;
        else failed += 1;
      }

      // SMS to the school administrator's own phone. The platform wallet pays
      // for these, so they are not deducted from the school's SMS credits.
      let smsDelivery: { status: DeliveryStatus; providerRef?: string; error?: string; senderId?: string } | null = null;
      if (options.sendSms) {
        if (!admin.user.phone) {
          smsSkipped += 1;
        } else {
          const result = await this.smsProvider.send({
            to: admin.user.phone,
            message: `[SchooMA] ${announcement.title}\n\n${announcement.content}`,
          });
          smsDelivery = result.success
            ? { status: DeliveryStatus.SENT, providerRef: result.reference, senderId: result.senderId }
            : { status: DeliveryStatus.FAILED, error: result.error, senderId: result.senderId };
          if (result.success) smsSent += 1;
          else smsFailed += 1;
        }
      }

      await this.prisma.notification.create({
        data: {
          schoolId: admin.school.id,
          userId: admin.user.id,
          notificationType: 'PLATFORM_ANNOUNCEMENT',
          announcementId: announcement.id,
          title: announcement.title,
          content: announcement.content,
          priority: announcement.priority,
          status: NotificationStatus.SENT,
          deliveries: {
            create: [
              {
                channel: CommunicationChannel.IN_APP,
                status: DeliveryStatus.DELIVERED,
                deliveredAt: new Date(),
                attemptCount: 1,
                lastAttemptAt: new Date(),
              },
              ...(emailDelivery
                ? [
                    {
                      channel: CommunicationChannel.EMAIL,
                      provider: 'SMTP',
                      status: emailDelivery.status,
                      providerRef: emailDelivery.providerRef,
                      errorMessage: emailDelivery.error,
                      attemptCount: 1,
                      lastAttemptAt: new Date(),
                      sentAt: emailDelivery.status === DeliveryStatus.SENT ? new Date() : null,
                      deliveredAt: emailDelivery.status === DeliveryStatus.DELIVERED ? new Date() : null,
                      failedAt: emailDelivery.status === DeliveryStatus.FAILED ? new Date() : null,
                    },
                  ]
                : []),
              ...(smsDelivery
                ? [
                    {
                      channel: CommunicationChannel.SMS,
                      provider: 'Arkesel',
                      status: smsDelivery.status,
                      providerRef: smsDelivery.providerRef,
                      errorMessage: smsDelivery.error,
                      smsSenderId: smsDelivery.senderId ?? null,
                      attemptCount: 1,
                      lastAttemptAt: new Date(),
                      sentAt: smsDelivery.status === DeliveryStatus.SENT ? new Date() : null,
                      failedAt: smsDelivery.status === DeliveryStatus.FAILED ? new Date() : null,
                    },
                  ]
                : []),
            ],
          },
        },
      });
    }

    return {
      recipients: uniqueRecipients.size,
      sent,
      failed,
      smsSent,
      smsFailed,
      smsSkipped,
      schools: schools.length,
      emailRequested: Boolean(options.sendEmail),
      smsRequested: Boolean(options.sendSms),
    };
  }

  /* ============================================================
     SMS Credit Management
     Platform Super Admin manages SMS token balances per school
     ============================================================ */

  async getSmsCredits() {
    const schools = await this.prisma.school.findMany({
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
        currency: true,
        smsCreditBalance: true,
      },
      orderBy: [{ smsCreditBalance: 'asc' }, { name: 'asc' }],
    });

    return schools.map((school) => ({
      schoolId: school.id,
      schoolName: school.name,
      schoolCode: school.code,
      status: school.status,
      currency: school.currency,
      smsCreditBalance: Number(school.smsCreditBalance),
    }));
  }

  async getSmsCreditDetail(schoolId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
        currency: true,
        smsCreditBalance: true,
      },
    });
    if (!school) throw new NotFoundException('School not found');

    // Recent SMS deliveries are the real usage ledger. The legacy
    // CommunicationUsage aggregate table is not populated by the SMS queue,
    // so reading it here made every school look like it had no SMS history.
    const recentDeliveries = await this.prisma.notificationDelivery.findMany({
      where: {
        channel: CommunicationChannel.SMS,
        notification: { schoolId },
      },
      orderBy: { lastAttemptAt: 'desc' },
      take: 50,
      select: {
        id: true,
        status: true,
        provider: true,
        smsSegments: true,
        smsCreditsCost: true,
        smsSenderId: true,
        lastAttemptAt: true,
        sentAt: true,
        deliveredAt: true,
        failedAt: true,
        errorMessage: true,
      },
    });
    const usageByDate = new Map<string, { successfulCount: number; failedCount: number }>();
    for (const delivery of recentDeliveries) {
      const at = delivery.lastAttemptAt || delivery.sentAt || delivery.failedAt;
      if (!at) continue;
      const key = at.toISOString().slice(0, 10);
      const current = usageByDate.get(key) || { successfulCount: 0, failedCount: 0 };
      if (delivery.status === DeliveryStatus.FAILED) current.failedCount += 1;
      else if (delivery.status === DeliveryStatus.DELIVERED || delivery.status === DeliveryStatus.SENT) {
        current.successfulCount += 1;
      }
      usageByDate.set(key, current);
    }
    const recentUsage = Array.from(usageByDate.entries()).map(([date, counts]) => ({
      periodStart: new Date(`${date}T00:00:00.000Z`),
      periodEnd: new Date(`${date}T23:59:59.999Z`),
      successfulCount: counts.successfulCount,
      failedCount: counts.failedCount,
    }));

    return {
      schoolId: school.id,
      schoolName: school.name,
      schoolCode: school.code,
      status: school.status,
      currency: school.currency,
      smsCreditBalance: Number(school.smsCreditBalance),
      recentUsage,
      recentDeliveries,
    };
  }

  /**
   * Platform credit grant. Delegated to SmsService, which owns the credit
   * ledger, so there is exactly one implementation that writes balances and
   * `SmsCreditPurchase` rows. Super Admin keeps control of who may call it via
   * the PLATFORM_SUPER_ROLES guard on the route.
   */
  async topUpSmsCredit(dto: GrantSmsCreditsDto, actorId: string) {
    return this.sms.grantSmsCredits(dto.schoolId, dto.packageId, dto.reason, actorId);
  }

  async getSmsPurchaseLedger(params: { status?: string; schoolId?: string; take?: number }) {
    return this.sms.getSmsPurchaseLedger(params);
  }

  async getOperationsData() {
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      securityEvents,
      failedDeliveries,
      recentAuditLogs,
      pendingSchools,
      expiringSubscriptions,
      lowSmsCreditSchools,
    ] = await Promise.all([
      this.prisma.securityEvent.findMany({
        where: { createdAt: { gte: dayAgo } },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true } },
          school: { select: { id: true, name: true, code: true } },
        },
      }),
      this.prisma.notificationDelivery.findMany({
        where: {
          status: 'FAILED',
          failedAt: { gte: dayAgo },
        },
        orderBy: { failedAt: 'desc' },
        take: 20,
        include: {
          notification: {
            select: { id: true, title: true, schoolId: true, createdAt: true },
          },
        },
      }),
      this.prisma.auditLog.findMany({
        where: { createdAt: { gte: dayAgo } },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.school.count({
        where: { status: SchoolStatus.PENDING },
      }),
      this.prisma.schoolSubscription.count({
        where: {
          status: SubscriptionStatus.TRIALING,
          trialEnd: { lt: now },
        },
      }),
      this.prisma.school.findMany({
        where: {
          smsCreditBalance: { lt: 10 },
          status: SchoolStatus.ACTIVE,
        },
        select: { id: true, name: true, code: true, smsCreditBalance: true },
        take: 20,
        orderBy: { smsCreditBalance: 'asc' },
      }),
    ]);

    // AuditLog has no Prisma relations to User/School, so enrich ids separately.
    const auditUserIds = Array.from(
      new Set(recentAuditLogs.map((log) => log.userId).filter((id): id is string => Boolean(id))),
    );
    const auditSchoolIds = Array.from(
      new Set(recentAuditLogs.map((log) => log.schoolId).filter((id): id is string => Boolean(id))),
    );
    const [auditUsers, auditSchools] = await Promise.all([
      auditUserIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: auditUserIds } },
            select: { id: true, firstName: true, lastName: true },
          })
        : [],
      auditSchoolIds.length
        ? this.prisma.school.findMany({
            where: { id: { in: auditSchoolIds } },
            select: { id: true, name: true },
          })
        : [],
    ]);
    const auditUserMap = new Map<string, { firstName: string; lastName: string }>(
      auditUsers.map((u) => [u.id, u] as [string, { firstName: string; lastName: string }]),
    );
    const auditSchoolMap = new Map<string, { name: string }>(
      auditSchools.map((s) => [s.id, s] as [string, { name: string }]),
    );

    const alerts = [
      ...securityEvents.map((event: any) => ({
        id: event.id,
        type: 'security' as const,
        severity: event.severity || 'medium',
        title: event.title || 'Security Event',
        description: event.description || '',
        user: event.user ? `${event.user.firstName} ${event.user.lastName}` : 'System',
        school: event.school ? event.school.name : 'Platform',
        time: event.createdAt,
      })),
      ...failedDeliveries.map((d: any) => ({
        id: d.id,
        type: 'delivery' as const,
        severity: 'high' as const,
        title: 'Failed Message Delivery',
        description: d.errorMessage || 'Message failed to send',
        user: d.notification ? 'System' : 'Unknown',
        school: d.notification?.schoolId ? 'School' : 'Platform',
        time: d.failedAt,
      })),
      ...(pendingSchools > 0 ? [{
        id: 'pending-schools',
        type: 'approval' as const,
        severity: 'medium' as const,
        title: 'Pending School Registrations',
        description: `${pendingSchools} school(s) awaiting approval`,
        user: 'System',
        school: 'Platform',
        time: now,
      }] : []),
      ...(expiringSubscriptions > 0 ? [{
        id: 'expiring-subscriptions',
        type: 'billing' as const,
        severity: 'medium' as const,
        title: 'Trial Subscriptions Expiring',
        description: `${expiringSubscriptions} trial subscription(s) expiring soon`,
        user: 'System',
        school: 'Platform',
        time: now,
      }] : []),
      ...(lowSmsCreditSchools.length > 0 ? [{
        id: 'low-sms-credits',
        type: 'billing' as const,
        severity: 'high' as const,
        title: 'Low SMS Credit Balances',
        description: `${lowSmsCreditSchools.length} school(s) have SMS credits below 10`,
        user: 'System',
        school: 'Platform',
        time: now,
      }] : []),
    ].sort((a: any, b: any) =>
      new Date(b.time).getTime() - new Date(a.time).getTime(),
    );

    return {
      alerts,
      alertCount: alerts.length,
      criticalCount: alerts.filter((a: any) => a.severity === 'critical').length,
      highCount: alerts.filter((a: any) => a.severity === 'high').length,
      mediumCount: alerts.filter((a: any) => a.severity === 'medium').length,
      lowCount: alerts.filter((a: any) => a.severity === 'low').length,
      recentActivity: recentAuditLogs.map((log: any) => ({
        id: log.id,
        action: log.action,
        module: log.module,
        user: log.userId
          ? `${(auditUserMap.get(log.userId)?.firstName ?? '')} ${(auditUserMap.get(log.userId)?.lastName ?? '')}`.trim() ||
            'Unknown user'
          : 'System',
        school: log.schoolId ? auditSchoolMap.get(log.schoolId)?.name || 'Platform' : 'Platform',
        time: log.createdAt,
      })),
      pendingApprovals: pendingSchools,
      expiringTrials: expiringSubscriptions,
      lowSmsCreditSchools,
      generatedAt: now.toISOString(),
    };
  }
}
