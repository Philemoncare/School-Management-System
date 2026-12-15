import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from './ledger.service';
import { CommunicationService } from '../communication/communication.service';
import { SettingsService } from '../settings/settings.service';
import { RecordPaymentDto } from './dto/payment.dto';
import { PaymentStatus, InvoiceStatus, LedgerTransactionType, LedgerDirection, Prisma } from '@prisma/client';

@Injectable()
export class PaymentService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private ledger: LedgerService,
    private comms: CommunicationService,
    private settings: SettingsService,
  ) {}

  private invoiceStatusFor(balance: Prisma.Decimal, amountPaid: Prisma.Decimal, dueDate: Date) {
    if (balance.lte(0)) return InvoiceStatus.PAID;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    if (dueDate.getTime() < startOfToday.getTime()) return InvoiceStatus.OVERDUE;
    return amountPaid.gt(0) ? InvoiceStatus.PARTIALLY_PAID : InvoiceStatus.ISSUED;
  }

  private async applyAllocation(
    tx: Prisma.TransactionClient,
    paymentId: string,
    invoice: { id: string; amountPaid: Prisma.Decimal; balance: Prisma.Decimal; totalAmount: Prisma.Decimal; dueDate: Date },
    allocAmount: Prisma.Decimal,
  ) {
    await tx.paymentAllocation.create({
      data: { paymentId, invoiceId: invoice.id, amount: allocAmount },
    });
    const newPaid = invoice.amountPaid.add(allocAmount);
    const newBalance = invoice.totalAmount.sub(newPaid);
    const newStatus = this.invoiceStatusFor(newBalance, newPaid, invoice.dueDate);
    await tx.invoice.update({
      where: { id: invoice.id },
      data: { amountPaid: newPaid, balance: newBalance.lte(0) ? new Prisma.Decimal(0) : newBalance, status: newStatus },
    });
  }

  async recordManualPayment(schoolId: string, dto: RecordPaymentDto, actorId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { id: true, code: true, currency: true },
    });
    if (!school) throw new NotFoundException('School not found');

    const student = await this.prisma.student.findFirst({
      where: { id: dto.studentId, schoolId },
      select: { id: true, userId: true, firstName: true, lastName: true },
    });
    if (!student) throw new BadRequestException('Student not found in this school.');

    const currency = (dto.currency || school.currency || 'USD').toUpperCase();
    const amount = new Prisma.Decimal(dto.amount);
    if (amount.lte(0)) throw new BadRequestException('Payment amount must be greater than zero.');

    const paymentReference = await this.settings.generateNextNumber(schoolId, 'PAYMENT');
    const receiptNumber = await this.settings.generateNextNumber(schoolId, 'RECEIPT');

    const payment = await this.prisma.$transaction(async (tx) => {
      const createdPayment = await tx.payment.create({
        data: {
          schoolId,
          studentId: dto.studentId,
          paymentReference,
          externalReference: dto.externalReference?.trim() || null,
          amount,
          currency,
          paymentMethod: dto.paymentMethod,
          status: PaymentStatus.SUCCESS,
          verifiedAt: new Date(),
          verifiedBy: actorId,
        },
      });

      let remaining = amount;

      // Explicit invoice allocations supplied by the cashier.
      for (const alloc of dto.allocations ?? []) {
        const allocAmount = new Prisma.Decimal(alloc.amount);
        if (allocAmount.lte(0)) throw new BadRequestException('Allocation amounts must be greater than zero.');
        if (allocAmount.gt(remaining)) {
          throw new BadRequestException('Allocated amounts cannot exceed the total payment amount.');
        }

        const invoice = await tx.invoice.findFirst({ where: { id: alloc.invoiceId, schoolId, studentId: dto.studentId } });
        if (!invoice) throw new BadRequestException('One of the selected invoices does not belong to this student.');
        if (invoice.status === InvoiceStatus.VOID || invoice.status === InvoiceStatus.CANCELLED) {
          throw new BadRequestException(`Invoice ${invoice.invoiceNumber} is ${invoice.status.toLowerCase()} and cannot receive payments.`);
        }
        if (invoice.currency.toUpperCase() !== currency) {
          throw new BadRequestException(`Currency mismatch: payment (${currency}) vs invoice (${invoice.currency}).`);
        }
        if (allocAmount.gt(invoice.balance)) {
          throw new BadRequestException(`Allocation exceeds the outstanding balance on invoice ${invoice.invoiceNumber}.`);
        }

        await this.applyAllocation(tx, createdPayment.id, invoice, allocAmount);
        remaining = remaining.sub(allocAmount);
      }

      // Remaining funds are applied automatically to the student's oldest outstanding invoices.
      if (remaining.gt(0)) {
        const openInvoices = await tx.invoice.findMany({
          where: {
            schoolId,
            studentId: dto.studentId,
            currency,
            status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] },
            balance: { gt: 0 },
          },
          orderBy: [{ dueDate: 'asc' }, { issueDate: 'asc' }],
        });
        for (const invoice of openInvoices) {
          if (remaining.lte(0)) break;
          const allocAmount = remaining.gte(invoice.balance) ? invoice.balance : remaining;
          if (allocAmount.lte(0)) continue;
          await this.applyAllocation(tx, createdPayment.id, invoice, allocAmount);
          remaining = remaining.sub(allocAmount);
        }
      }

      await this.ledger.recordEntry({
        schoolId,
        studentId: dto.studentId,
        transactionType: LedgerTransactionType.PAYMENT,
        amount,
        currency,
        direction: LedgerDirection.CREDIT,
        description: `Payment ${paymentReference} recorded`,
        referenceId: createdPayment.id,
        referenceType: 'Payment',
        actorId,
        tx,
      });

      const receipt = await tx.receipt.create({
        data: {
          schoolId,
          studentId: dto.studentId,
          paymentId: createdPayment.id,
          receiptNumber,
          amount,
          currency,
          paymentMethod: dto.paymentMethod,
          paymentDate: createdPayment.paymentDate,
          issuedBy: actorId,
        },
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'PAYMENT_RECORDED',
        module: 'FINANCE',
        resourceId: createdPayment.id,
        metadata: {
          paymentReference,
          receiptNumber,
          amount: amount.toString(),
          currency,
          unallocated: remaining.toString(),
        },
        tx,
      });

      return { createdPayment, remaining, receipt };
    });

    if (student.userId) {
      try {
        await this.comms.sendNotification({
          schoolId,
          userId: student.userId,
          type: 'PAYMENT_RECEIVED',
          data: {
            amount: amount.toString(),
            currency,
            paymentReference,
            receiptNumber: payment.receipt.receiptNumber,
          },
        });
      } catch (err) {
        console.error('Failed to send payment notification', err);
      }
    }

    return { ...payment.createdPayment, receipt: payment.receipt, unallocatedAmount: payment.remaining };
  }

  async getPayments(schoolId: string, filters: any = {}) {
    const search = typeof filters?.search === 'string' ? filters.search.trim() : '';
    const where: Prisma.PaymentWhereInput = { schoolId };

    if (typeof filters?.studentId === 'string' && filters.studentId.trim()) {
      where.studentId = filters.studentId.trim();
    }
    if (typeof filters?.status === 'string' && Object.values(PaymentStatus).includes(filters.status as PaymentStatus)) {
      where.status = filters.status as PaymentStatus;
    }
    if (typeof filters?.paymentMethod === 'string' && filters.paymentMethod.trim()) {
      (where as any).paymentMethod = filters.paymentMethod.trim();
    }
    if (typeof filters?.from === 'string' && !Number.isNaN(new Date(filters.from).getTime())) {
      where.paymentDate = { ...(where.paymentDate as any), gte: new Date(filters.from) };
    }
    if (typeof filters?.to === 'string' && !Number.isNaN(new Date(filters.to).getTime())) {
      const end = new Date(filters.to);
      end.setDate(end.getDate() + 1);
      where.paymentDate = { ...(where.paymentDate as any), lt: end };
    }
    if (search) {
      where.OR = [
        { paymentReference: { contains: search, mode: 'insensitive' } },
        { externalReference: { contains: search, mode: 'insensitive' } },
        { student: { firstName: { contains: search, mode: 'insensitive' } } },
        { student: { lastName: { contains: search, mode: 'insensitive' } } },
        { student: { studentNumber: { contains: search, mode: 'insensitive' } } },
      ];
    }

    return this.prisma.payment.findMany({
      where,
      include: {
        student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } },
        allocations: { include: { invoice: { select: { id: true, invoiceNumber: true, status: true, balance: true, totalAmount: true } } } },
        receipts: true,
        refunds: true,
      },
      orderBy: { paymentDate: 'desc' },
    });
  }
}
