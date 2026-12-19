import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { InvoiceStatus, PaymentStatus } from '@prisma/client';
import {
  isValidTimezone,
  startOfDayInTimeZone,
  startOfMonthInTimeZone,
} from '../common/utils/localization';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class FinanceDashboardService {
  constructor(private prisma: PrismaService) {}

  private async resolveSchoolTimezone(schoolId: string): Promise<string> {
    const delegate = (this.prisma as any)?.school;
    if (!delegate || typeof delegate.findUnique !== 'function') return 'UTC';
    try {
      const school = await delegate.findUnique({
        where: { id: schoolId },
        select: { timezone: true },
      });
      return school?.timezone && isValidTimezone(school.timezone) ? school.timezone : 'UTC';
    } catch {
      return 'UTC';
    }
  }

  async getFinancialReport(schoolId: string) {
    // getAccountantMetrics marks overdue invoices first; doing it here too
    // duplicated the same UPDATE on every report load.
    const [{ metrics }, categoryTotals, recentPayments, paymentMethods] = await Promise.all([
      this.getAccountantMetrics(schoolId),
      this.prisma.invoiceItem.groupBy({
        by: ['feeCategoryId'],
        where: {
          invoice: {
            is: {
              schoolId,
              status: { notIn: [InvoiceStatus.VOID, InvoiceStatus.CANCELLED] },
            },
          },
        },
        _sum: { totalAmount: true },
      }),
      this.prisma.payment.findMany({
        where: { schoolId, status: PaymentStatus.SUCCESS },
        include: { student: { select: { firstName: true, lastName: true, studentNumber: true } } },
        orderBy: { paymentDate: 'desc' },
        take: 8,
      }),
      this.prisma.payment.groupBy({
        by: ['paymentMethod'],
        where: { schoolId, status: PaymentStatus.SUCCESS },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);

    const categoryIds = categoryTotals.map((item) => item.feeCategoryId);
    const categories = categoryIds.length
      ? await this.prisma.feeCategory.findMany({
          where: { id: { in: categoryIds }, schoolId },
          select: { id: true, name: true, code: true },
        })
      : [];

    return {
      metrics,
      revenueByCategory: categoryTotals.map((item) => ({
        category: categories.find((category) => category.id === item.feeCategoryId) || null,
        amount: item._sum.totalAmount || 0,
      })),
      collectionsByMethod: paymentMethods.map((item) => ({
        method: item.paymentMethod,
        amount: item._sum.amount || 0,
        count: item._count._all,
      })),
      recentPayments,
    };
  }

  private async markOverdueInvoices(schoolId: string, timezone = 'UTC') {
    // Compare due dates against local midnight in the school's timezone rather
    // than the API server's local midnight.
    const startOfToday = startOfDayInTimeZone(new Date(), timezone);
    await this.prisma.invoice.updateMany({
      where: {
        schoolId,
        status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
        balance: { gt: 0 },
        dueDate: { lt: startOfToday },
      },
      data: { status: InvoiceStatus.OVERDUE },
    });
  }

  async getAccountantMetrics(schoolId: string) {
    const timezone = await this.resolveSchoolTimezone(schoolId);
    await this.markOverdueInvoices(schoolId, timezone);
    const now = new Date();
    const startOfToday = startOfDayInTimeZone(now, timezone);
    const startOfWeek = startOfDayInTimeZone(new Date(now.getTime() - 6 * DAY_MS), timezone);
    const startOfMonth = startOfMonthInTimeZone(now, timezone);

    // One grouped invoice query replaces three aggregates and three counts.
    const [invoiceGroups, paymentsToday, paymentsWeek, paymentsMonth, studentsWithBalance] =
      await Promise.all([
        this.prisma.invoice.groupBy({
          by: ['status'],
          where: { schoolId },
          _sum: { totalAmount: true, amountPaid: true, balance: true },
          _count: { _all: true },
        }),
        this.prisma.payment.aggregate({
          _sum: { amount: true },
          where: { schoolId, status: PaymentStatus.SUCCESS, paymentDate: { gte: startOfToday } },
        }),
        this.prisma.payment.aggregate({
          _sum: { amount: true },
          where: { schoolId, status: PaymentStatus.SUCCESS, paymentDate: { gte: startOfWeek } },
        }),
        this.prisma.payment.aggregate({
          _sum: { amount: true },
          where: { schoolId, status: PaymentStatus.SUCCESS, paymentDate: { gte: startOfMonth } },
        }),
        this.prisma.student.count({
          where: {
            schoolId,
            invoices: {
              some: { balance: { gt: 0 }, status: { notIn: [InvoiceStatus.VOID, InvoiceStatus.CANCELLED] } },
            },
          },
        }),
      ]);

    const activeInvoiceGroups = invoiceGroups.filter(
      (group) => group.status !== InvoiceStatus.VOID && group.status !== InvoiceStatus.CANCELLED,
    );
    const billed = activeInvoiceGroups.reduce(
      (sum, group) => sum + Number(group._sum.totalAmount || 0),
      0,
    );
    const collected = activeInvoiceGroups.reduce(
      (sum, group) => sum + Number(group._sum.amountPaid || 0),
      0,
    );
    const outstanding = activeInvoiceGroups.reduce(
      (sum, group) => sum + Number(group._sum.balance || 0),
      0,
    );
    const countByStatus = new Map(invoiceGroups.map((group) => [group.status, group._count._all]));
    const overdueCount = countByStatus.get(InvoiceStatus.OVERDUE) || 0;
    const unpaidInvoices = countByStatus.get(InvoiceStatus.ISSUED) || 0;
    const partiallyPaidInvoices = countByStatus.get(InvoiceStatus.PARTIALLY_PAID) || 0;
    const collectionRate = Number(billed) > 0 ? (Number(collected) / Number(billed)) * 100 : 0;

    return {
      metrics: {
        totalBilled: billed,
        totalCollected: collected,
        outstanding,
        overdueCount,
        paymentsToday: paymentsToday._sum.amount || 0,
        paymentsWeek: paymentsWeek._sum.amount || 0,
        paymentsMonth: paymentsMonth._sum.amount || 0,
        collectionRate: collectionRate.toFixed(2),
        unpaidInvoices,
        partiallyPaidInvoices,
        studentsWithBalance,
      },
    };
  }
}
