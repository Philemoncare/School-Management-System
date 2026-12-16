import { Injectable, ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateAcademicYearDto, UpdateAcademicYearDto } from './dto/academic-year.dto';
import { AcademicYearStatus } from '@prisma/client';

const CLOSED_YEAR_STATUSES: AcademicYearStatus[] = [
  AcademicYearStatus.COMPLETED,
  AcademicYearStatus.ARCHIVED,
];

@Injectable()
export class AcademicYearsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /** An academic year whose history has been closed must never be re-opened. */
  private assertNotClosed(status: AcademicYearStatus, label: string) {
    if (CLOSED_YEAR_STATUSES.includes(status)) {
      throw new BadRequestException(
        `${label} is ${status.toLowerCase()} and its records are closed. It cannot be re-opened because that would rewrite historical data.`,
      );
    }
  }

  private assertDateOrder(startDate: Date, endDate: Date) {
    if (!(startDate instanceof Date) || !(endDate instanceof Date)) {
      throw new BadRequestException('Start and end dates are required.');
    }
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('Start and end dates must be valid dates.');
    }
    if (endDate <= startDate) {
      throw new BadRequestException('The academic year must end after it starts.');
    }
  }

  private async assertNoOverlap(
    schoolId: string,
    startDate: Date,
    endDate: Date,
    excludeId?: string,
  ) {
    const overlapping = await this.prisma.academicYear.findFirst({
      where: {
        schoolId,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
      select: { id: true, name: true },
    });

    if (overlapping) {
      throw new BadRequestException(
        `Academic year dates overlap with "${overlapping.name}".`,
      );
    }
  }

  async create(schoolId: string, dto: CreateAcademicYearDto, actorId: string) {
    this.assertDateOrder(dto.startDate, dto.endDate);

    const name = dto.name.trim();
    const code = dto.code.trim();
    if (!name || !code) {
      throw new BadRequestException('Academic year name and code are required.');
    }

    // Check for unique code within school
    const existing = await this.prisma.academicYear.findFirst({
      where: { schoolId, code },
    });

    if (existing) {
      throw new ConflictException('Academic year code already exists in this school');
    }

    if (dto.isCurrent && dto.status) {
      this.assertNotClosed(dto.status, `"${dto.name}"`);
    }

    // Check for overlaps (simplified check)
    const overlapping = await this.prisma.academicYear.findFirst({
      where: {
        schoolId,
        OR: [
          {
            startDate: { lte: dto.endDate },
            endDate: { gte: dto.startDate },
          },
        ],
      },
    });

    if (overlapping) {
      throw new BadRequestException('Academic year dates overlap with an existing one');
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.isCurrent) {
        await tx.academicYear.updateMany({
          where: { schoolId, isCurrent: true },
          data: { isCurrent: false },
        });
      }

      const academicYear = await tx.academicYear.create({
        data: {
          ...dto,
          name,
          code,
          schoolId,
        },
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'ACADEMIC_YEAR_CREATED',
        module: 'ACADEMICS',
        resourceId: academicYear.id,
        metadata: { name: academicYear.name, code: academicYear.code },
      });

      return academicYear;
    });
  }

  async findAll(schoolId: string) {
    return this.prisma.academicYear.findMany({
      where: { schoolId },
      orderBy: [{ isCurrent: 'desc' }, { startDate: 'desc' }],
      include: {
        _count: {
          select: { terms: true, enrollments: true },
        },
      },
    });
  }

  async findOne(schoolId: string, id: string) {
    const year = await this.prisma.academicYear.findFirst({
      where: { id, schoolId },
      include: { terms: true },
    });
    if (!year) throw new NotFoundException('Academic year not found');
    return year;
  }

  async update(schoolId: string, id: string, dto: UpdateAcademicYearDto, actorId: string) {
    const year = await this.findOne(schoolId, id);

    const nextStartDate = dto.startDate ?? year.startDate;
    const nextEndDate = dto.endDate ?? year.endDate;
    this.assertDateOrder(nextStartDate, nextEndDate);

    if (dto.code !== undefined && dto.code.trim() !== year.code) {
      const duplicate = await this.prisma.academicYear.findFirst({
        where: { schoolId, code: dto.code.trim(), NOT: { id } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException('Academic year code already exists in this school');
      }
    }

    if (dto.startDate !== undefined || dto.endDate !== undefined) {
      await this.assertNoOverlap(schoolId, nextStartDate, nextEndDate, id);
    }

    // A closed year must never be re-opened or made current again.
    const nextStatus = dto.status ?? year.status;
    const isClosedNow = CLOSED_YEAR_STATUSES.includes(year.status);
    const isClosing = dto.status !== undefined && CLOSED_YEAR_STATUSES.includes(dto.status);
    if (isClosedNow && !isClosing && (dto.status !== undefined || dto.isCurrent)) {
      throw new BadRequestException(
        `"${year.name}" is ${year.status.toLowerCase()} and its records are closed. Re-opening it would rewrite historical data.`,
      );
    }
    if (dto.isCurrent && CLOSED_YEAR_STATUSES.includes(nextStatus)) {
      throw new BadRequestException(
        'A completed or archived academic year cannot be made current.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.isCurrent) {
        await tx.academicYear.updateMany({
          where: { schoolId, isCurrent: true },
          data: { isCurrent: false },
        });
      }

      const updated = await tx.academicYear.update({
        where: { id },
        data: {
          ...dto,
          ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
          ...(dto.status !== undefined && CLOSED_YEAR_STATUSES.includes(dto.status)
            ? { isCurrent: false }
            : {}),
        },
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'ACADEMIC_YEAR_UPDATED',
        module: 'ACADEMICS',
        resourceId: id,
        metadata: dto,
      });

      return updated;
    });
  }

  /**
   * Activate an academic year.
   *
   * Activation is validated rather than applied blindly: a closed year cannot be
   * re-opened, and the target becomes the single current session so downstream
   * features that read `/academic-years/current` never resolve to a stale year.
   */
  async setStatus(schoolId: string, id: string, status: AcademicYearStatus, actorId: string) {
    const year = await this.findOne(schoolId, id);

    if (status === AcademicYearStatus.ACTIVE) {
      this.assertNotClosed(year.status, `"${year.name}"`);
      if (year.endDate < new Date()) {
        throw new BadRequestException(
          `"${year.name}" ended on ${year.endDate.toISOString().slice(0, 10)} and can no longer be activated.`,
        );
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (status === AcademicYearStatus.ACTIVE) {
        await tx.academicYear.updateMany({
          where: { schoolId, isCurrent: true, NOT: { id } },
          data: { isCurrent: false },
        });
      }

      return tx.academicYear.update({
        where: { id },
        data: {
          status,
          ...(status === AcademicYearStatus.ACTIVE
            ? { isCurrent: true }
            : CLOSED_YEAR_STATUSES.includes(status)
              ? { isCurrent: false }
              : {}),
        },
      });
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: `ACADEMIC_YEAR_${status}`,
      module: 'ACADEMICS',
      resourceId: id,
    });

    return updated;
  }

  async getCurrent(schoolId: string) {
    const current = await this.prisma.academicYear.findFirst({
      where: { schoolId, isCurrent: true },
      include: { terms: true },
    });
    if (!current) throw new NotFoundException('No current academic year found');
    return current;
  }
}
