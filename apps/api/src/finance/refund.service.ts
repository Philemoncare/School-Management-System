import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from './ledger.service';
import { RefundStatus, InvoiceStatus, PaymentStatus, LedgerTransactionType, LedgerDirection, Prisma } from '@prisma/client';

@Injectable()
export class RefundService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private ledger: LedgerService,
  ) {}

  async processRefund(schoolId: string, dto: {
    paymentId: string;
    amount: number | Prisma.Decimal;
    reason: string;
  }, actorId: string) {
    if (!dto.reason || !String(dto.reason).trim()) {
      throw new BadRequestException('Enter a reason for this refund.');
    }
    const refundAmount = new Prisma.Decimal(dto.amount);
    if (refundAmount.lte(0)) throw new BadRequestException('Refund amount must be greater than zero.');

    const payment = await this.prisma.payment.findFirst({
      where: { id: dto.paymentId, schoolId },
      include: {
        refunds: true,
        allocations: { include: { invoice: true } },
      },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status !== PaymentStatus.SUCCESS && payment.status !== PaymentStatus.REFUNDED) {
      throw new BadRequestException('Only successful payments can be refunded.');
    }

    const totalRefunded = payment.refunds
      .filter((r) => r.status === RefundStatus.COMPLETED)
      .reduce((acc, r) => acc.add(r.amount), new Prisma.Decimal(0));
    const refundableAmount = payment.amount.sub(totalRefunded);
    if (refundAmount.gt(refundableAmount)) {
      throw new BadRequestException('Refund amount exceeds the refundable balance of this payment.');
    }

    return this.prisma.$transaction(async (tx) => {
      const refund = await tx.refund.create({
        data: {
          schoolId,
          paymentId: dto.paymentId,
          amount: refundAmount,
          currency: payment.currency,
          reason: dto.reason.trim(),
          status: RefundStatus.COMPLETED,
          createdBy: actorId,
          approvedBy: actorId,
          approvedAt: new Date(),
        },
      });

      // Reverse allocations (latest first) so invoices and balances stay accurate.
      let toReverse = refundAmount;
      const allocations = [...payment.allocations].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      for (const allocation of allocations) {
        if (toReverse.lte(0)) break;
        if (allocation.amount.lte(0)) continue;
        const reversal = allocation.amount.gte(toReverse) ? toReverse : allocation.amount;

        const nextAllocationAmount = allocation.amount.sub(reversal);
        if (nextAllocationAmount.lte(0)) {
          await tx.paymentAllocation.delete({ where: { id: allocation.id } });
        } else {
          await tx.paymentAllocation.update({
            where: { id: allocation.id },
            data: { amount: nextAllocationAmount },
          });
        }

        const invoice = allocation.invoice;
        const newPaid = invoice.amountPaid.sub(reversal);
        const newBalance = invoice.totalAmount.sub(newPaid);
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const newStatus = newBalance.lte(0)
          ? InvoiceStatus.PAID
          : invoice.dueDate.getTime() < startOfToday.getTime()
            ? InvoiceStatus.OVERDUE
            : newPaid.gt(0)
              ? InvoiceStatus.PARTIALLY_PAID
              : InvoiceStatus.ISSUED;

        await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            amountPaid: newPaid.lte(0) ? new Prisma.Decimal(0) : newPaid,
            balance: newBalance.lte(0) ? new Prisma.Decimal(0) : newBalance,
            status: newStatus,
          },
        });

        toReverse = toReverse.sub(reversal);
      }

      const fullyRefunded = totalRefunded.add(refundAmount).gte(payment.amount);
      if (fullyRefunded) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.REFUNDED },
        });
      }

      await this.ledger.recordEntry({
        schoolId,
        studentId: payment.studentId,
        transactionType: LedgerTransactionType.REFUND,
        amount: refundAmount,
        currency: payment.currency,
        direction: LedgerDirection.DEBIT,
        description: `Refund for payment ${payment.paymentReference}: ${dto.reason.trim()}`,
        referenceId: refund.id,
        referenceType: 'Refund',
        actorId,
        tx,
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'REFUND_PROCESSED',
        module: 'FINANCE',
        resourceId: refund.id,
        metadata: {
          paymentId: payment.id,
          amount: refundAmount.toString(),
          currency: payment.currency,
          unallocatedRefund: toReverse.gt(0) ? toReverse.toString() : '0',
        },
        tx,
      });

      return refund;
    });
  }
}
