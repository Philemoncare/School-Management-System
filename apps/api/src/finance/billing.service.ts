import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from './ledger.service';
import { CommunicationService } from '../communication/communication.service';
import { SettingsService } from '../settings/settings.service';
import { CreateInvoiceDto } from './dto/invoice.dto';
import { InvoiceStatus, BillingRunStatus, LedgerTransactionType, LedgerDirection, Prisma } from '@prisma/client';

@Injectable()
export class BillingService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private ledger: LedgerService,
    private comms: CommunicationService,
    private settings: SettingsService,
  ) {}

  private invoiceStatus(balance: Prisma.Decimal, amountPaid: Prisma.Decimal, dueDate: Date) {
    if (balance.lte(0)) return InvoiceStatus.PAID;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    if (dueDate.getTime() < startOfToday.getTime()) return InvoiceStatus.OVERDUE;
    return amountPaid.gt(0) ? InvoiceStatus.PARTIALLY_PAID : InvoiceStatus.ISSUED;
  }

  async createIndividualInvoice(schoolId: string, dto: CreateInvoiceDto, actorId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { id: true, code: true, currency: true },
    });
    if (!school) throw new NotFoundException('School not found');

    if (!dto.dueDate || Number.isNaN(new Date(dto.dueDate).getTime())) {
      throw new BadRequestException('Enter a valid invoice due date.');
    }
    const currency = (dto.currency || school.currency || 'USD').toUpperCase();
    if (school.currency && dto.currency && dto.currency.toUpperCase() !== school.currency.toUpperCase()) {
      throw new BadRequestException(`Invoice currency must match the school currency (${school.currency}).`);
    }

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { studentId: dto.studentId, academicYearId: dto.academicYearId, schoolId },
      include: { student: true },
    });
    if (!enrollment) throw new NotFoundException('Active enrollment not found for student');

    if (dto.termId) {
      const term = await this.prisma.term.findFirst({
        where: { id: dto.termId, academicYearId: dto.academicYearId, academicYear: { schoolId } },
        select: { id: true },
      });
      if (!term) throw new BadRequestException('Selected term does not belong to the academic year.');
    }

    const feeStructures = await this.prisma.feeStructure.findMany({
      where: { id: { in: dto.feeStructureIds || [] }, schoolId },
      include: { feeCategory: true },
    });
    if (feeStructures.length === 0) throw new BadRequestException('No valid fee structures selected');
    if (dto.feeStructureIds && feeStructures.length !== new Set(dto.feeStructureIds).size) {
      throw new BadRequestException('One or more fee structures do not belong to this school.');
    }
    for (const structure of feeStructures) {
      if (structure.classId && structure.classId !== enrollment.classId) {
        throw new BadRequestException(`Fee "${structure.name}" does not apply to the student's class.`);
      }
      if (structure.currency && structure.currency.toUpperCase() !== currency) {
        throw new BadRequestException(`Fee "${structure.name}" uses ${structure.currency}, which does not match ${currency}.`);
      }
    }

    // Duplicate detection is based on the exact set of fee items already billed for the same period.
    const requestedKey = feeStructures.map((f) => f.id).sort().join(',');
    const existingInvoices = await this.prisma.invoice.findMany({
      where: {
        schoolId,
        studentId: dto.studentId,
        academicYearId: dto.academicYearId,
        termId: dto.termId ?? null,
        status: { notIn: [InvoiceStatus.VOID, InvoiceStatus.CANCELLED] },
      },
      include: { items: true },
    });
    const duplicate = existingInvoices.find((invoice) => {
      const existingKeys = invoice.items
        .map((item) => {
          const match = feeStructures.find((f) => f.feeCategoryId === item.feeCategoryId && f.name === item.description);
          return match?.id || `${item.feeCategoryId}:${item.description}`;
        })
        .sort()
        .join(',');
      return existingKeys === requestedKey;
    });
    if (duplicate) {
      throw new ConflictException(`An equivalent invoice (${duplicate.invoiceNumber}) already exists for this student in the selected period.`);
    }

    const subtotal = feeStructures.reduce((acc, f) => acc.add(f.amount), new Prisma.Decimal(0));
    const invoiceNumber = await this.settings.generateNextNumber(schoolId, 'INVOICE');
    const initialStatus = this.invoiceStatus(subtotal, new Prisma.Decimal(0), dto.dueDate);

    const invoice = await this.prisma.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          schoolId,
          studentId: dto.studentId,
          enrollmentId: enrollment.id,
          academicYearId: dto.academicYearId,
          termId: dto.termId,
          classId: enrollment.classId,
          sectionId: enrollment.sectionId,
          invoiceNumber,
          dueDate: dto.dueDate,
          currency,
          subtotal,
          totalAmount: subtotal,
          balance: subtotal,
          status: initialStatus,
          createdBy: actorId,
          items: {
            create: feeStructures.map((f) => ({
              feeCategoryId: f.feeCategoryId,
              description: f.name,
              unitAmount: f.amount,
              totalAmount: f.amount,
            })),
          },
        },
      });

      await this.ledger.recordEntry({
        schoolId,
        studentId: dto.studentId,
        transactionType: LedgerTransactionType.INVOICE,
        amount: subtotal,
        currency,
        direction: LedgerDirection.DEBIT,
        description: `Invoice ${invoiceNumber} issued`,
        referenceId: created.id,
        referenceType: 'Invoice',
        actorId,
        tx,
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'INVOICE_ISSUED',
        module: 'FINANCE',
        resourceId: created.id,
        metadata: { invoiceNumber, totalAmount: subtotal.toString(), currency },
        tx,
      });

      return created;
    });

    if (enrollment.student.userId) {
      try {
        await this.comms.sendNotification({
          schoolId,
          userId: enrollment.student.userId,
          type: 'INVOICE_ISSUED',
          data: {
            invoiceNumber,
            totalAmount: subtotal.toString(),
            dueDate: dto.dueDate.toLocaleDateString(),
            studentName: `${enrollment.student.firstName} ${enrollment.student.lastName}`,
          },
        });
      } catch (err) {
        console.error('Failed to send invoice notification', err);
      }
    }

    return invoice;
  }

  async startBulkBilling(schoolId: string, params: {
    academicYearId: string;
    termId: string;
    classId?: string;
    feeStructureIds: string[];
    dueDate: Date | string;
  }, actorId: string) {
    const academicYear = await this.prisma.academicYear.findFirst({
      where: { id: params.academicYearId, schoolId },
      select: { id: true },
    });
    if (!academicYear) throw new BadRequestException('Select a valid academic year.');

    const term = await this.prisma.term.findFirst({
      where: { id: params.termId, academicYearId: params.academicYearId, academicYear: { schoolId } },
      select: { id: true },
    });
    if (!term) throw new BadRequestException('Select a valid term for the academic year.');

    if (params.classId) {
      const existingClass = await this.prisma.class.findFirst({
        where: { id: params.classId, schoolId },
        select: { id: true },
      });
      if (!existingClass) throw new BadRequestException('Select a valid class.');
    }

    if (!Array.isArray(params.feeStructureIds) || params.feeStructureIds.length === 0) {
      throw new BadRequestException('Select at least one fee structure.');
    }
    const dueDate = new Date(params.dueDate);
    if (Number.isNaN(dueDate.getTime())) throw new BadRequestException('Enter a valid due date.');

    const feeCount = await this.prisma.feeStructure.count({
      where: { id: { in: params.feeStructureIds }, schoolId },
    });
    if (feeCount !== new Set(params.feeStructureIds).size) {
      throw new BadRequestException('One or more fee structures do not belong to this school.');
    }

    const billingRun = await this.prisma.billingRun.create({
      data: {
        schoolId,
        academicYearId: params.academicYearId,
        termId: params.termId,
        status: BillingRunStatus.PROCESSING,
        criteria: { ...params, dueDate: dueDate.toISOString() } as any,
        createdBy: actorId,
        startTime: new Date(),
      },
    });

    try {
      await this.processBulkBilling(billingRun.id, schoolId, { ...params, dueDate }, actorId);
    } catch (error: any) {
      await this.prisma.billingRun.update({
        where: { id: billingRun.id },
        data: {
          status: BillingRunStatus.FAILED,
          errorSummary: error?.message?.slice(0, 500) || 'Bulk billing failed.',
          completionTime: new Date(),
        },
      });
      throw error;
    }

    return this.prisma.billingRun.findUnique({ where: { id: billingRun.id } });
  }

  async findAllRuns(schoolId: string) {
    const [runs, academicYears, terms] = await Promise.all([
      this.prisma.billingRun.findMany({
        where: { schoolId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.academicYear.findMany({
        where: { schoolId },
        select: { id: true, name: true, code: true },
      }),
      this.prisma.term.findMany({
        where: { academicYear: { is: { schoolId } } },
        select: { id: true, name: true },
      }),
    ]);

    return runs.map((run) => ({
      ...run,
      academicYear: academicYears.find((year) => year.id === run.academicYearId) || null,
      term: run.termId ? terms.find((term) => term.id === run.termId) || null : null,
    }));
  }

  private async processBulkBilling(runId: string, schoolId: string, params: any, actorId: string) {
    const students = await this.prisma.student.findMany({
      where: {
        schoolId,
        status: 'ACTIVE',
        enrollments: {
          some: {
            academicYearId: params.academicYearId,
            ...(params.classId ? { classId: params.classId } : {}),
            status: 'ACTIVE',
          },
        },
      },
      select: { id: true },
    });

    let success = 0;
    let failure = 0;
    const errors: string[] = [];

    for (const student of students) {
      try {
        await this.createIndividualInvoice(schoolId, {
          studentId: student.id,
          academicYearId: params.academicYearId,
          termId: params.termId,
          feeStructureIds: params.feeStructureIds,
          dueDate: new Date(params.dueDate),
        }, actorId);
        success++;
      } catch (e: any) {
        failure++;
        if (errors.length < 20) errors.push(`${student.id}: ${e?.message || 'billing failed'}`);
      }
    }

    await this.prisma.billingRun.update({
      where: { id: runId },
      data: {
        status: failure === 0 ? BillingRunStatus.COMPLETED : BillingRunStatus.PARTIALLY_COMPLETED,
        studentsProcessed: students.length,
        invoicesGenerated: success,
        failures: failure,
        errorSummary: errors.length ? errors.join(' | ').slice(0, 1000) : null,
        completionTime: new Date(),
      },
    });
  }
}
