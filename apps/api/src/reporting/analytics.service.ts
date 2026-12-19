import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  StudentStatus,
  AttendanceStatus,
  ResultStatus,
  ApplicationStatus,
  StaffStatus,
  ScoreStatus,
  InvoiceStatus,
  PaymentStatus,
  PlatformPaymentStatus,
  PlatformInvoiceStatus,
  SubscriptionStatus,
  BillingInterval,
} from '@prisma/client';
import {
  endOfDayInTimeZone,
  isValidTimezone,
  lastNMonthsInTimeZone,
  monthKeyInTimeZone,
  startOfDayInTimeZone,
} from '../common/utils/localization';
import { loadGradingRuleSet } from '../common/utils/grading';
import { PLATFORM_CURRENCY, fromPesewas, resolvePesewas, toPesewas } from '../common/utils/money';

const DAY_MS = 24 * 60 * 60 * 1000;
const ATTENDED_STATUSES = new Set<string>([
  AttendanceStatus.PRESENT,
  AttendanceStatus.LATE,
  AttendanceStatus.LEFT_EARLY,
]);
const ACTIVE_INVOICE_STATUSES = [
  InvoiceStatus.ISSUED,
  InvoiceStatus.PARTIALLY_PAID,
  InvoiceStatus.OVERDUE,
  InvoiceStatus.PAID,
];
const EXCLUDED_INVOICE_STATUSES = [InvoiceStatus.DRAFT, InvoiceStatus.VOID, InvoiceStatus.CANCELLED];

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function localDateKey(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: isValidTimezone(timezone) ? timezone : 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const byType: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') byType[part.type] = part.value;
  }
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function intervalMonths(interval: BillingInterval | string | null | undefined): number {
  switch (interval) {
    case BillingInterval.QUARTERLY:
      return 3;
    case BillingInterval.SEMI_ANNUAL:
      return 6;
    case BillingInterval.ANNUAL:
      return 12;
    default:
      return 1;
  }
}

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  private async schoolTimezone(schoolId: string): Promise<string> {
    const delegate = (this.prisma as any)?.school;
    if (!delegate || typeof delegate.findUnique !== 'function') return 'UTC';
    const school = await delegate.findUnique({
      where: { id: schoolId },
      select: { timezone: true },
    });
    return school?.timezone && isValidTimezone(school.timezone) ? school.timezone : 'UTC';
  }

  private aggregatePesewas(sum: any): number {
    const canonical = Number(sum?.amountPesewas ?? 0);
    if (Number.isFinite(canonical) && canonical > 0) return Math.round(canonical);
    const legacy = Number(sum?.amount ?? 0);
    return Number.isFinite(legacy) ? toPesewas(legacy) : 0;
  }

  async getSchoolOverview(schoolId: string) {
    const now = new Date();
    const timezone = await this.schoolTimezone(schoolId);
    const todayStart = startOfDayInTimeZone(now, timezone);
    const todayEnd = endOfDayInTimeZone(now, timezone);
    const todayDateOnly = new Date(`${localDateKey(now, timezone)}T00:00:00.000Z`);

    const [
      totalStudents,
      activeStudents,
      pendingApplications,
      totalTeachers,
      totalStaff,
      outstandingFees,
      paymentsToday,
      activeLoans,
      onLeave,
      studentsAbsentToday,
    ] = await Promise.all([
      this.prisma.student.count({ where: { schoolId } }),
      this.prisma.student.count({ where: { schoolId, status: StudentStatus.ACTIVE } }),
      this.prisma.admissionApplication.count({
        where: { schoolId, status: ApplicationStatus.SUBMITTED },
      }),
      this.prisma.teacher.count({ where: { schoolId, status: StaffStatus.ACTIVE } }),
      this.prisma.staff.count({ where: { schoolId, status: StaffStatus.ACTIVE } }),
      this.prisma.invoice.aggregate({
        where: {
          schoolId,
          status: { in: ACTIVE_INVOICE_STATUSES },
          balance: { gt: 0 },
        },
        _sum: { balance: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          schoolId,
          status: PaymentStatus.SUCCESS,
          paymentDate: { gte: todayStart, lte: todayEnd },
        },
        _sum: { amount: true },
      }),
      this.prisma.libraryLoan.count({ where: { schoolId, status: 'ACTIVE' } }),
      this.prisma.leaveRequest.count({
        where: {
          schoolId,
          status: 'APPROVED',
          startDate: { lte: todayEnd },
          endDate: { gte: todayStart },
        },
      }),
      this.prisma.studentAttendance.count({
        where: {
          schoolId,
          status: AttendanceStatus.ABSENT,
          session: { date: todayDateOnly },
        },
      }),
    ]);

    return {
      range: { from: todayStart, to: todayEnd, timezone },
      metrics: {
        totalStudents,
        activeStudents,
        pendingApplications,
        totalTeachers,
        totalStaff,
        outstandingFees: Number(outstandingFees._sum.balance || 0),
        paymentsToday: Number(paymentsToday._sum.amount || 0),
        activeLoans,
        onLeave,
        studentsAbsentToday,
      },
    };
  }

  async getFinanceAnalytics(schoolId: string, academicYearId?: string) {
    const now = new Date();
    const timezone = await this.schoolTimezone(schoolId);
    const todayEnd = endOfDayInTimeZone(now, timezone);
    const start30Days = startOfDayInTimeZone(new Date(now.getTime() - 29 * DAY_MS), timezone);
    const yearScope = academicYearId ? { academicYearId } : {};
    const validInvoiceWhere: any = {
      schoolId,
      ...yearScope,
      status: { notIn: EXCLUDED_INVOICE_STATUSES },
    };

    let collectionsRangeStart: Date | null = null;
    let collectionsRangeEnd: Date | null = null;
    if (academicYearId && typeof (this.prisma as any)?.academicYear?.findFirst === 'function') {
      const year = await this.prisma.academicYear.findFirst({
        where: { id: academicYearId, schoolId },
        select: { startDate: true, endDate: true },
      });
      if (year) {
        collectionsRangeStart = startOfDayInTimeZone(new Date(year.startDate), timezone);
        collectionsRangeEnd = endOfDayInTimeZone(new Date(year.endDate), timezone);
      }
    }
    if (!collectionsRangeStart || !collectionsRangeEnd) {
      const months = lastNMonthsInTimeZone(now, timezone, 12);
      collectionsRangeStart = months[0]?.start || start30Days;
      collectionsRangeEnd = todayEnd;
    }

    const paymentBaseWhere: any = {
      schoolId,
      status: PaymentStatus.SUCCESS,
      ...(academicYearId ? { invoice: { academicYearId } } : {}),
    };

    const [
      collectionPayments,
      categoryPerformance,
      invoiceSummary,
      dailyPaymentRows,
      overdueInvoices,
    ] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          ...paymentBaseWhere,
          paymentDate: { gte: collectionsRangeStart, lte: collectionsRangeEnd },
        },
        select: { paymentDate: true, amount: true },
        orderBy: { paymentDate: 'asc' },
      }),
      this.prisma.invoiceItem.groupBy({
        by: ['feeCategoryId'],
        where: {
          invoice: {
            is: {
              ...validInvoiceWhere,
            },
          },
        },
        _sum: { totalAmount: true },
      }),
      this.prisma.invoice.aggregate({
        where: validInvoiceWhere,
        _sum: { totalAmount: true, amountPaid: true, balance: true },
      }),
      this.prisma.payment.findMany({
        where: {
          schoolId,
          status: PaymentStatus.SUCCESS,
          ...(academicYearId ? { invoice: { academicYearId } } : {}),
          paymentDate: { gte: start30Days, lte: todayEnd },
        },
        select: { paymentDate: true, amount: true },
        orderBy: { paymentDate: 'asc' },
      }),
      this.prisma.invoice.count({
        where: {
          schoolId,
          ...yearScope,
          status: InvoiceStatus.OVERDUE,
        },
      }),
    ]);

    const monthTotals = new Map<string, number>();
    for (const payment of collectionPayments) {
      const key = monthKeyInTimeZone(new Date(payment.paymentDate), timezone);
      monthTotals.set(key, (monthTotals.get(key) || 0) + Number(payment.amount || 0));
    }
    const collectionsByMonth = [...monthTotals.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, amount]) => ({ month, amount: round(amount) }));

    const dayTotals = new Map<string, number>();
    for (const payment of dailyPaymentRows) {
      const key = localDateKey(new Date(payment.paymentDate), timezone);
      dayTotals.set(key, (dayTotals.get(key) || 0) + Number(payment.amount || 0));
    }
    const dailyCollections = [...dayTotals.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, amount]) => ({ date, amount: round(amount) }));

    const totalInvoiced = Number(invoiceSummary._sum.totalAmount || 0);
    const totalCollected = Number(invoiceSummary._sum.amountPaid || 0);
    const outstandingBalance = Number(invoiceSummary._sum.balance || 0);
    const collectionRate =
      totalInvoiced > 0 ? round((totalCollected / totalInvoiced) * 100, 2) : 0;

    return {
      collectionsByMonth,
      categoryPerformance,
      collectionRate,
      totalInvoiced,
      totalCollected,
      dailyCollections,
      overdueInvoices,
      outstandingBalance,
    };
  }

  async getAcademicAnalytics(schoolId: string, classId?: string, academicYearId?: string) {
    const scope = {
      ...(classId ? { classId } : {}),
      ...(academicYearId ? { academicYearId } : {}),
    };
    const resultWhere: any = {
      schoolId,
      ...scope,
      status: ResultStatus.PUBLISHED,
    };
    const gradingRules = await loadGradingRuleSet(this.prisma, schoolId);
    const passThreshold = gradingRules.passThreshold;

    const [
      gradeDistribution,
      subjectAverages,
      performanceTrend,
      resultAggregate,
      passed,
      totalAssessments,
    ] = await Promise.all([
      this.prisma.subjectResult.groupBy({
        by: ['grade'],
        where: resultWhere,
        _count: { _all: true },
      }),
      this.prisma.subjectResult.groupBy({
        by: ['subjectId'],
        where: resultWhere,
        _avg: { percentage: true },
      }),
      this.prisma.overallResult.groupBy({
        by: ['academicYearId', 'termId'],
        where: resultWhere,
        _avg: { averagePercentage: true },
      }),
      this.prisma.overallResult.aggregate({
        where: resultWhere,
        _count: { _all: true },
      }),
      this.prisma.overallResult.count({
        where: {
          ...resultWhere,
          averagePercentage: { gte: passThreshold },
        },
      }),
      this.prisma.assessment.count({
        where: {
          schoolId,
          ...scope,
        },
      }),
    ]);

    const totalResults = resultAggregate._count._all;
    return {
      gradeDistribution,
      subjectAverages,
      performanceTrend,
      passRate: totalResults > 0 ? (passed / totalResults) * 100 : 0,
      passed,
      totalResults,
      passThreshold,
      gradingRules: {
        policyId: gradingRules.policyId,
        policyName: gradingRules.policyName,
        scaleId: gradingRules.scaleId,
        scaleName: gradingRules.scaleName,
        passThreshold: gradingRules.passThreshold,
        topPerformerThreshold: gradingRules.topPerformerThreshold,
        source: gradingRules.source,
      },
      totalAssessments,
    };
  }

  async getAttendanceAnalytics(schoolId: string, classId?: string, academicYearId?: string) {
    const sessionFilter: any = {
      ...(classId ? { classId } : {}),
      ...(academicYearId ? { academicYearId } : {}),
    };
    const recordWhere: any = {
      schoolId,
      ...(Object.keys(sessionFilter).length ? { session: sessionFilter } : {}),
    };
    const sessionWhere: any = {
      schoolId,
      ...sessionFilter,
    };

    const [statusDistribution, sessions, dailyTrends] = await Promise.all([
      this.prisma.studentAttendance.groupBy({
        by: ['status'],
        where: recordWhere,
        _count: { _all: true },
      }),
      this.prisma.attendanceSession.findMany({
        where: sessionWhere,
        include: {
          class: { select: { id: true, name: true } },
          _count: { select: { records: true } },
        },
        take: 20,
        orderBy: { date: 'desc' },
      }),
      this.prisma.attendanceSession.groupBy({
        by: ['date'],
        where: sessionWhere,
        _count: { _all: true },
        orderBy: { date: 'desc' },
        take: 30,
      }),
    ]);

    const sessionIds = sessions.map((session) => session.id);
    const attendedBySession = new Map<string, number>();
    if (sessionIds.length > 0) {
      const sessionStatusGroups = await this.prisma.studentAttendance.groupBy({
        by: ['attendanceSessionId', 'status'],
        where: {
          ...recordWhere,
          attendanceSessionId: { in: sessionIds },
        },
        _count: { _all: true },
      });
      for (const row of sessionStatusGroups) {
        if (!ATTENDED_STATUSES.has(String(row.status))) continue;
        attendedBySession.set(
          row.attendanceSessionId,
          (attendedBySession.get(row.attendanceSessionId) || 0) + row._count._all,
        );
      }
    }

    const classAttendance = sessions.map((session: any) => {
      const totalRecords = Number(session._count?.records || 0);
      const attendedRecords = attendedBySession.get(session.id) || 0;
      return {
        ...session,
        totalRecords,
        attendedRecords,
        attendanceRate: totalRecords > 0 ? round((attendedRecords / totalRecords) * 100, 1) : 0,
      };
    });

    let totalRecords = 0;
    let attendedRecords = 0;
    for (const row of statusDistribution) {
      const count = row._count._all;
      totalRecords += count;
      if (ATTENDED_STATUSES.has(String(row.status))) attendedRecords += count;
    }

    return {
      statusDistribution,
      classAttendance,
      dailyTrends,
      attendanceRate: totalRecords > 0 ? round((attendedRecords / totalRecords) * 100, 1) : 0,
    };
  }

  async getAdmissionsAnalytics(schoolId: string, campaignId?: string) {
    const scope = campaignId ? { campaignId } : {};
    const [statusDistribution, applicationsByClass] = await Promise.all([
      this.prisma.admissionApplication.groupBy({
        by: ['status'],
        where: { schoolId, ...scope },
        _count: { _all: true },
      }),
      this.prisma.admissionApplication.groupBy({
        by: ['classId'],
        where: { schoolId, ...scope },
        _count: { _all: true },
      }),
    ]);

    const counts = new Map<string, number>();
    let total = 0;
    for (const row of statusDistribution) {
      counts.set(String(row.status), row._count._all);
      total += row._count._all;
    }
    const admitted =
      (counts.get(ApplicationStatus.ADMITTED) || 0) +
      (counts.get(ApplicationStatus.ENROLLED) || 0);
    const enrolled = counts.get(ApplicationStatus.ENROLLED) || 0;

    return {
      statusDistribution,
      applicationsByClass,
      totalApplications: total,
      admittedCount: admitted,
      enrolledCount: enrolled,
      conversionRate: total > 0 ? (admitted / total) * 100 : 0,
      enrolledRate: total > 0 ? (enrolled / total) * 100 : 0,
    };
  }

  async getHRAnalytics(schoolId: string) {
    const [staffByStatus, staffByDepartment, leaveStats] = await Promise.all([
      this.prisma.staff.groupBy({
        by: ['status'],
        where: { schoolId },
        _count: { _all: true },
      }),
      this.prisma.staff.groupBy({
        by: ['departmentId'],
        where: { schoolId },
        _count: { _all: true },
      }),
      this.prisma.leaveRequest.groupBy({
        by: ['status'],
        where: { schoolId },
        _count: { _all: true },
      }),
    ]);

    return { staffByStatus, staffByDepartment, leaveStats };
  }

  async getLibraryAnalytics(schoolId: string) {
    const [bookStatus, topBorrowed, overdueCount] = await Promise.all([
      this.prisma.bookCopy.groupBy({
        by: ['status'],
        where: { schoolId },
        _count: { _all: true },
      }),
      this.prisma.libraryLoan.groupBy({
        by: ['bookCopyId'],
        where: { schoolId },
        _count: { _all: true },
        orderBy: { _count: { bookCopyId: 'desc' } },
        take: 10,
      }),
      this.prisma.libraryLoan.count({
        where: { schoolId, status: 'OVERDUE' },
      }),
    ]);

    return { bookStatus, topBorrowed, overdueCount };
  }

  async getTransportAnalytics(schoolId: string) {
    const [vehicleStatus, studentAssignmentCount, tripSummary] = await Promise.all([
      this.prisma.vehicle.groupBy({
        by: ['status'],
        where: { schoolId },
        _count: { _all: true },
      }),
      this.prisma.transportAssignment.count({
        where: { schoolId, status: 'ACTIVE' },
      }),
      this.prisma.transportTrip.groupBy({
        by: ['status'],
        where: { schoolId },
        _count: { _all: true },
      }),
    ]);

    return { vehicleStatus, studentAssignmentCount, tripSummary };
  }

  async getCommunicationAnalytics(schoolId: string) {
    const [notificationStatus, channelUsage] = await Promise.all([
      this.prisma.notification.groupBy({
        by: ['status'],
        where: { schoolId },
        _count: { _all: true },
      }),
      this.prisma.notificationDelivery.groupBy({
        by: ['channel'],
        where: { notification: { schoolId } },
        _count: { _all: true },
      }),
    ]);
    return { notificationStatus, channelUsage };
  }

  async getDocumentAnalytics(schoolId: string) {
    const [verificationStatus, totalDocuments] = await Promise.all([
      this.prisma.staffDocument.groupBy({
        by: ['verificationStatus'],
        where: { staff: { schoolId } },
        _count: { _all: true },
      }),
      this.prisma.staffDocument.count({
        where: { staff: { schoolId } },
      }),
    ]);
    return { verificationStatus, totalDocuments };
  }

  async getExaminationAnalytics(schoolId: string, examPeriodId?: string) {
    const [examStatus, sessionAttendance] = await Promise.all([
      this.prisma.examinationPeriod.groupBy({
        by: ['status'],
        where: { schoolId },
        _count: { _all: true },
      }),
      this.prisma.examinationAttendance.groupBy({
        by: ['status'],
        where: {
          session: {
            period: { schoolId, ...(examPeriodId ? { id: examPeriodId } : {}) },
          },
        },
        _count: { _all: true },
      }),
    ]);
    return { examStatus, sessionAttendance };
  }

  async getOperationsAnalytics(schoolId: string) {
    const [workflowStatus, auditActions] = await Promise.all([
      this.prisma.workflowInstance.groupBy({
        by: ['status'],
        where: { schoolId },
        _count: { _all: true },
      }),
      this.prisma.auditLog.groupBy({
        by: ['action'],
        where: { schoolId },
        _count: { _all: true },
        orderBy: { _count: { action: 'desc' } },
        take: 10,
      }),
    ]);
    return { workflowStatus, auditActions };
  }

  async getPlatformAnalytics() {
    const activeSubscriptionsStatuses = [
      SubscriptionStatus.ACTIVE,
      SubscriptionStatus.PAST_DUE,
    ];
    const [
      totalSchools,
      schoolsByStatus,
      activeSubscriptions,
      subscriptionStatusGroups,
      totalRevenueAgg,
      paymentStatusGroups,
      activeBillingSubscriptions,
      subscriptionDistribution,
      topSchoolsRaw,
      openPlatformInvoices,
    ] = await Promise.all([
      this.prisma.school.count(),
      this.prisma.school.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.schoolSubscription.count({
        where: { status: SubscriptionStatus.ACTIVE },
      }),
      this.prisma.schoolSubscription.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.platformPayment.aggregate({
        where: { status: PlatformPaymentStatus.SUCCESS },
        _sum: { amountPesewas: true, amount: true },
        _count: { _all: true },
      }),
      this.prisma.platformPayment.groupBy({
        by: ['status'],
        _count: { _all: true },
        _sum: { amountPesewas: true, amount: true },
      }),
      this.prisma.schoolSubscription.findMany({
        where: { status: { in: activeSubscriptionsStatuses } },
        select: {
          status: true,
          pricing: { select: { amountPesewas: true, amount: true, interval: true } },
        },
      }),
      this.prisma.schoolSubscription.groupBy({
        by: ['planId'],
        where: {
          status: {
            in: [
              SubscriptionStatus.ACTIVE,
              SubscriptionStatus.TRIALING,
              SubscriptionStatus.PAST_DUE,
            ],
          },
        },
        _count: { _all: true },
      }),
      this.prisma.platformPayment.groupBy({
        by: ['schoolId'],
        where: { status: PlatformPaymentStatus.SUCCESS },
        _sum: { amountPesewas: true, amount: true },
        orderBy: { _sum: { amountPesewas: 'desc' } },
        take: 5,
      }),
      this.prisma.platformInvoice.findMany({
        where: {
          status: {
            notIn: [
              PlatformInvoiceStatus.DRAFT,
              PlatformInvoiceStatus.VOID,
              PlatformInvoiceStatus.CANCELLED,
            ],
          },
        },
        select: { totalPesewas: true, paidPesewas: true, total: true },
      }),
    ]);

    const totalRevenuePesewas = this.aggregatePesewas(totalRevenueAgg._sum);
    const mrrPesewas = Math.round(
      activeBillingSubscriptions.reduce((sum, subscription: any) => {
        const pricing = subscription.pricing;
        if (!pricing) return sum;
        const amount = resolvePesewas(pricing.amountPesewas, pricing.amount);
        return sum + amount / Math.max(1, intervalMonths(pricing.interval));
      }, 0),
    );

    const paymentStatusBreakdown: Record<string, any> = {};
    for (const row of paymentStatusGroups) {
      const amountPesewas = this.aggregatePesewas(row._sum);
      paymentStatusBreakdown[String(row.status)] = {
        count: row._count._all,
        amountPesewas,
        amount: fromPesewas(amountPesewas),
      };
    }
    const pendingStatuses = [
      PlatformPaymentStatus.PENDING,
      PlatformPaymentStatus.PROCESSING,
    ];
    const pendingTransactions = pendingStatuses.reduce(
      (acc, status) => {
        const row = paymentStatusBreakdown[status];
        if (!row) return acc;
        return {
          count: acc.count + row.count,
          amountPesewas: acc.amountPesewas + row.amountPesewas,
        };
      },
      { count: 0, amountPesewas: 0 },
    );
    const failedEntry = paymentStatusBreakdown[PlatformPaymentStatus.FAILED] || {
      count: 0,
      amountPesewas: 0,
    };

    const outstandingInvoicesPesewas = openPlatformInvoices.reduce((sum, invoice: any) => {
      const total = resolvePesewas(invoice.totalPesewas, invoice.total);
      const paid = resolvePesewas(invoice.paidPesewas, 0);
      return sum + Math.max(0, total - paid);
    }, 0);

    const topSchoolsByRevenue = topSchoolsRaw.map((row: any) => {
      const amountPesewas = this.aggregatePesewas(row._sum);
      return {
        schoolId: row.schoolId,
        amountPesewas,
        amount: fromPesewas(amountPesewas),
        _sum: { amountPesewas, amount: fromPesewas(amountPesewas) },
      };
    });

    return {
      currency: PLATFORM_CURRENCY,
      totalSchools,
      schoolsByStatus,
      activeSubscriptions,
      subscriptionStatusDistribution: subscriptionStatusGroups,
      totalRevenue: fromPesewas(totalRevenuePesewas),
      totalRevenuePesewas,
      successfulPayments: {
        count: totalRevenueAgg._count?._all ?? 0,
        amountPesewas: totalRevenuePesewas,
        amount: fromPesewas(totalRevenuePesewas),
      },
      paymentStatusBreakdown,
      pendingTransactions: {
        ...pendingTransactions,
        amount: fromPesewas(pendingTransactions.amountPesewas),
      },
      failedTransactions: {
        count: failedEntry.count,
        amountPesewas: failedEntry.amountPesewas,
        amount: fromPesewas(failedEntry.amountPesewas),
      },
      outstandingInvoicesPesewas,
      outstandingInvoices: fromPesewas(outstandingInvoicesPesewas),
      mrrPesewas,
      mrr: fromPesewas(mrrPesewas),
      arrPesewas: mrrPesewas * 12,
      arr: fromPesewas(mrrPesewas * 12),
      subscriptionDistribution,
      topSchoolsByRevenue,
    };
  }

  async getDataQualityMetrics(schoolId: string) {
    const now = new Date();
    const timezone = await this.schoolTimezone(schoolId);
    const [
      studentsWithoutEnrollment,
      studentsWithoutGuardian,
      incompleteStaffRecords,
      missingAssessmentScores,
      unbalancedInvoices,
      expiredDocuments,
    ] = await Promise.all([
      this.prisma.student.count({
        where: { schoolId, status: StudentStatus.ACTIVE, enrollments: { none: {} } },
      }),
      this.prisma.student.count({
        where: { schoolId, status: StudentStatus.ACTIVE, guardians: { none: {} } },
      }),
      this.prisma.staff.count({
        where: {
          schoolId,
          status: StaffStatus.ACTIVE,
          OR: [
            { employeeId: null },
            { userId: null },
            { AND: [{ positionId: null }, { designation: null }] },
          ],
        },
      }),
      this.prisma.studentAssessmentScore.count({
        where: {
          schoolId,
          status: ScoreStatus.NOT_ENTERED,
          assessment: { status: 'PUBLISHED' },
        },
      }),
      this.prisma.invoice.count({
        where: {
          schoolId,
          status: { notIn: EXCLUDED_INVOICE_STATUSES },
          balance: { lt: 0 },
        },
      }),
      this.prisma.staffDocument.count({
        where: {
          expiryDate: { lt: now },
          OR: [
            { staff: { schoolId } },
            { teacher: { schoolId } },
          ],
        },
      }),
    ]);

    return {
      studentsWithoutEnrollment,
      studentsWithoutGuardian,
      incompleteStaffRecords,
      missingAssessmentScores,
      unbalancedInvoices,
      expiredDocuments,
      lastChecked: now,
      timezone,
    };
  }

  async createSnapshot(
    schoolId: string,
    metricName: string,
    value: number,
    dimension1?: string,
    dimension2?: string,
    period?: { start: Date; end: Date },
  ) {
    let periodStart = period?.start;
    let periodEnd = period?.end;
    if (!periodStart || !periodEnd) {
      const now = new Date();
      const timezone = await this.schoolTimezone(schoolId);
      periodStart = startOfDayInTimeZone(now, timezone);
      periodEnd = endOfDayInTimeZone(now, timezone);
    }

    const existing = await this.prisma.analyticsSnapshot.findFirst({
      where: {
        schoolId,
        metricName,
        dimension1: dimension1 ?? null,
        dimension2: dimension2 ?? null,
        periodStart,
        periodEnd,
        granularity: 'DAILY',
      },
      select: { id: true },
    });
    if (existing) {
      return this.prisma.analyticsSnapshot.update({
        where: { id: existing.id },
        data: { metricValue: value },
      });
    }

    return this.prisma.analyticsSnapshot.create({
      data: {
        schoolId,
        metricName,
        metricValue: value,
        dimension1: dimension1 ?? null,
        dimension2: dimension2 ?? null,
        periodStart,
        periodEnd,
        granularity: 'DAILY',
      },
    });
  }

  async runPeriodicSnapshots() {
    const now = new Date();
    const schools = await this.prisma.school.findMany({
      select: { id: true, timezone: true },
    });
    for (const school of schools) {
      const timezone =
        (school as any).timezone && isValidTimezone((school as any).timezone)
          ? (school as any).timezone
          : 'UTC';
      const period = {
        start: startOfDayInTimeZone(now, timezone),
        end: endOfDayInTimeZone(now, timezone),
      };
      const overview = await this.getSchoolOverview(school.id);
      const metrics = overview.metrics;

      for (const [name, value] of Object.entries(metrics)) {
        if (typeof value === 'number' && Number.isFinite(value)) {
          await this.createSnapshot(school.id, name, value, undefined, undefined, period);
        }
      }
    }
  }
}
