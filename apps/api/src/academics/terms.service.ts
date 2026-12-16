import { Injectable, ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateTermDto, UpdateTermDto } from './dto/term.dto';
import { AcademicYearStatus, TermStatus } from '@prisma/client';

const CLOSED_YEAR_STATUSES: AcademicYearStatus[] = [
  AcademicYearStatus.COMPLETED,
  AcademicYearStatus.ARCHIVED,
];

@Injectable()
export class TermsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  private assertYearOpen(year: { name: string; status: AcademicYearStatus }) {
    if (CLOSED_YEAR_STATUSES.includes(year.status)) {
      throw new BadRequestException(
        `"${year.name}" is ${year.status.toLowerCase()} and its records are closed. Its terms can no longer be changed.`,
      );
    }
  }

  private assertDateOrder(startDate: Date, endDate: Date) {
    if (!(startDate instanceof Date) || !(endDate instanceof Date)) {
      throw new BadRequestException('Term start and end dates are required.');
    }
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('Term start and end dates must be valid dates.');
    }
    if (endDate <= startDate) {
      throw new BadRequestException('The term must end after it starts.');
    }
  }

  private assertWithinYear(
    year: { startDate: Date; endDate: Date },
    startDate: Date,
    endDate: Date,
  ) {
    if (startDate < year.startDate || endDate > year.endDate) {
      throw new BadRequestException('Term dates must be within the academic year dates');
    }
  }

  private async assertNoOverlap(
    academicYearId: string,
    startDate: Date,
    endDate: Date,
    excludeId?: string,
  ) {
    const overlapping = await this.prisma.term.findFirst({
      where: {
        academicYearId,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
        startDate: { lt: endDate },
        endDate: { gt: startDate },
      },
      orderBy: { sequence: 'asc' },
    });
    if (overlapping) {
      throw new ConflictException(
        `Term dates overlap with "${overlapping.name}" (${overlapping.startDate
          .toISOString()
          .slice(0, 10)} to ${overlapping.endDate.toISOString().slice(0, 10)}).`,
      );
    }
  }

  async create(schoolId: string, dto: CreateTermDto, actorId: string) {
    const year = await this.prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, schoolId },
    });
    if (!year) throw new NotFoundException('Academic year not found');
    this.assertYearOpen(year);

    const existing = await this.prisma.term.findFirst({
      where: {
        academicYearId: dto.academicYearId,
        OR: [{ code: dto.code }, { sequence: dto.sequence }],
      },
    });
    if (existing) throw new ConflictException('Term code or sequence already exists in this year');

    this.assertDateOrder(dto.startDate, dto.endDate);

    // Date validation: term must be within academic year
    this.assertWithinYear(year, dto.startDate, dto.endDate);

    await this.assertNoOverlap(dto.academicYearId, dto.startDate, dto.endDate);

    const term = await this.prisma.term.create({
      data: {
        ...dto,
        name: dto.name.trim(),
        code: dto.code.trim(),
        status: dto.status ?? TermStatus.UPCOMING,
      },
    });

    if (term.status === TermStatus.ACTIVE) {
      await this.prisma.term.updateMany({
        where: {
          academicYearId: dto.academicYearId,
          status: TermStatus.ACTIVE,
          NOT: { id: term.id },
        },
        data: { status: TermStatus.UPCOMING },
      });
    }

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'TERM_CREATED',
      module: 'ACADEMICS',
      resourceId: term.id,
      metadata: { name: term.name, academicYearId: term.academicYearId },
    });

    return term;
  }

  async findByYear(schoolId: string, academicYearId: string) {
    return this.prisma.term.findMany({
      where: {
        academicYearId,
        academicYear: { schoolId },
      },
      orderBy: { sequence: 'asc' },
    });
  }

  async update(schoolId: string, id: string, dto: UpdateTermDto, actorId: string) {
    const term = await this.prisma.term.findFirst({
      where: { id, academicYear: { schoolId } },
      include: { academicYear: true },
    });
    if (!term) throw new NotFoundException('Term not found');
    this.assertYearOpen(term.academicYear);

    const nextName = dto.name !== undefined ? dto.name.trim() : term.name;
    const nextCode = dto.code !== undefined ? dto.code.trim() : term.code;
    const nextSequence = dto.sequence ?? term.sequence;
    const nextStartDate = dto.startDate ?? term.startDate;
    const nextEndDate = dto.endDate ?? term.endDate;
    const nextStatus = dto.status ?? term.status;

    if (!nextName || !nextCode) {
      throw new BadRequestException('Term name and code cannot be empty.');
    }

    if (nextCode !== term.code || nextSequence !== term.sequence) {
      const duplicate = await this.prisma.term.findFirst({
        where: {
          academicYearId: term.academicYearId,
          NOT: { id },
          OR: [{ code: nextCode }, { sequence: nextSequence }],
        },
      });
      if (duplicate) {
        throw new ConflictException('Term code or sequence already exists in this year');
      }
    }

    const datesChanged =
      dto.startDate !== undefined || dto.endDate !== undefined;
    this.assertDateOrder(nextStartDate, nextEndDate);
    this.assertWithinYear(term.academicYear, nextStartDate, nextEndDate);
    if (datesChanged) {
      await this.assertNoOverlap(term.academicYearId, nextStartDate, nextEndDate, id);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (nextStatus === TermStatus.ACTIVE && term.status !== TermStatus.ACTIVE) {
        await tx.term.updateMany({
          where: {
            academicYearId: term.academicYearId,
            status: TermStatus.ACTIVE,
            NOT: { id },
          },
          data: { status: TermStatus.UPCOMING },
        });
      }
      return tx.term.update({
        where: { id },
        data: {
          name: nextName,
          code: nextCode,
          sequence: nextSequence,
          startDate: nextStartDate,
          endDate: nextEndDate,
          status: nextStatus,
        },
      });
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'TERM_UPDATED',
      module: 'ACADEMICS',
      resourceId: id,
      metadata: {
        academicYearId: term.academicYearId,
        previousStatus: term.status,
        status: updated.status,
      },
    });

    return updated;
  }
}
