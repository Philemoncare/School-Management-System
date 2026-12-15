import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from './ledger.service';
import { AdjustmentType, AdjustmentStatus, InvoiceStatus, LedgerTransactionType, LedgerDirection, Prisma } from '@prisma/client';

@Injectable()
export class FinancialAdjustmentService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private ledger: LedgerService,
  ) {}

  async createAdjustment(schoolId: string, dto: {
    studentId: string;
    invoiceId?: string;
    type: AdjustmentType;
    amount: number | Prisma.Decimal;
    currency?: string;
    reason: string;
  }, actorId: string) {
    if (!Object.values(AdjustmentType).includes(dto.type)) {
      throw new BadRequestException('Select a valid adjustment type.');
    }
    if (!dto.reason || !String(dto.reason).trim()) {
      throw new BadRequestException('Enter a reason for this adjustment.');
    }
    const amount = new Prisma.Decimal(dto.amount);
    if (amount.lte(0)) throw new BadRequestException('Adjustment amount must be greater than zero.');

    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { id: true, currency: true },
    });
    if (!school) throw new NotFoundException('School not found');

    const student = await this.prisma.student.findFirst({
      where: { id: dto.studentId, schoolId },
      select: { id: true },
    });
    if (!student) throw new BadRequestException('Student not found in this school.');

    const currency = (dto.currency || school.currency || 'USD').toUpperCase();
    const isDebit = dto.type === AdjustmentType.DEBIT_ADJUSTMENT;

    const adjustment = await this.prisma.$transaction(async (tx) => {
      let targetInvoice: any = null;
      if (dto.invoiceId) {
        targetInvoice = await tx.invoice.findFirst({
          where: { id: dto.invoiceId, schoolId, studentId: dto.studentId },
          include: { allocations: true },
        });
        if (!targetInvoice) throw new BadRequestException('Invoice not found for this student.');
        if (targetInvoice.currency.toUpperCase() !== currency) {
          throw new BadRequestException(`Currency mismatch: adjustment (${currency}) vs invoice (${targetInvoice.currency}).`);
        }
        if ([InvoiceStatus.VOID, InvoiceStatus.CANCELLED].includes(targetInvoice.status)) {
          throw new BadRequestException('Cannot adjust a void or cancelled invoice.');
        }
        if (!isDebit && amount.gt(targetInvoice.balance)) {
          throw new BadRequestException('Adjustment cannot exceed the outstanding invoice balance.');
        }
      } else if (!isDebit) {
        throw new BadRequestException('Select an invoice for a credit adjustment.');
      }

      const created = await tx.financialAdjustment.create({
        data: {
          schoolId,
          studentId: dto.studentId,
          invoiceId: dto.invoiceId,
          type: dto.type,
          amount,
          currency,
          reason: dto.reason.trim(),
          createdBy: actorId,
          status: AdjustmentStatus.APPROVED,
          approvedBy: actorId,
          approvedAt: new Date(),
        },
      });

      if (targetInvoice) {
        const newTotal = isDebit
          ? targetInvoice.totalAmount.add(amount)
          : targetInvoice.totalAmount.sub(amount);
        const newBalance = isDebit
          ? targetInvoice.balance.add(amount)
          : targetInvoice.balance.sub(amount);
        const newDiscount = dto.type === AdjustmentType.DISCOUNT
          ? targetInvoice.discountTotal.add(amount)
          : targetInvoice.discountTotal;
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const newStatus = newBalance.lte(0)
          ? InvoiceStatus.PAID
          : targetInvoice.dueDate.getTime() < startOfToday.getTime()
            ? InvoiceStatus.OVERDUE
            : targetInvoice.amountPaid.gt(0)
              ? InvoiceStatus.PARTIALLY_PAID
              : InvoiceStatus.ISSUED;

        await tx.invoice.update({
          where: { id: targetInvoice.id },
          data: {
            totalAmount: newTotal.lte(0) ? new Prisma.Decimal(0) : newTotal,
            balance: newBalance.lte(0) ? new Prisma.Decimal(0) : newBalance,
            discountTotal: newDiscount,
            status: newStatus,
          },
        });
      }

      let ledgerType: LedgerTransactionType = LedgerTransactionType.ADJUSTMENT;
      if (dto.type === AdjustmentType.DISCOUNT) ledgerType = LedgerTransactionType.DISCOUNT;
      if (dto.type === AdjustmentType.WAIVER) ledgerType = LedgerTransactionType.WAIVER;
      if (dto.type === AdjustmentType.SCHOLARSHIP) ledgerType = LedgerTransactionType.SCHOLARSHIP;

      await this.ledger.recordEntry({
        schoolId,
        studentId: dto.studentId,
        transactionType: ledgerType,
        amount,
        currency,
        direction: isDebit ? LedgerDirection.DEBIT : LedgerDirection.CREDIT,
        description: `Adjustment (${dto.type}): ${dto.reason.trim()}`,
        referenceId: created.id,
        referenceType: 'FinancialAdjustment',
        actorId,
        tx,
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'FINANCIAL_ADJUSTMENT_CREATED',
        module: 'FINANCE',
        resourceId: created.id,
        metadata: { type: dto.type, amount: amount.toString(), invoiceId: dto.invoiceId || null },
        tx,
      });

      return created;
    });

    return adjustment;
  }
}
