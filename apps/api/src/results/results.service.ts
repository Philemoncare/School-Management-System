import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { TeacherAccessService } from '../common/access/teacher-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ResultCalculationService } from './result-calculation.service';
import {
  CreateExamPeriodDto,
  CreateExamSessionDto,
  UpdateExamPeriodDto,
  UpdateExamSessionDto,
} from './dto/examination.dto';
import { CreateGradingScaleDto, CreateGradingPolicyDto } from './dto/grading.dto';
import { GenerateReportCardsDto } from './dto/report-card.dto';
import { ValidateImportResultsDto, ImportResultsDto } from './dto/result-import.dto';
import { ResultStatus, ExamPeriodStatus } from '@prisma/client';
import { OutboxService } from '../workflow/events/outbox.service';
import { DomainEvent } from '../workflow/events/domain-event';
import {
  bandsFromPolicySnapshot,
  gradeForPercentage,
  loadGradingRuleSet,
  resolveGradingPolicy,
} from '../common/utils/grading';

@Injectable()
export class ResultsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private calculation: ResultCalculationService,
    private outbox: OutboxService,
    private access: TeacherAccessService,
  ) {}

  // Examination Periods
  /**
   * An examination period is only visible to students once it is published, and
   * the student portal filters on `isPublished`. Keep the flag and the status
   * consistent so a cancelled or draft period can never leak to the portal.
   */
  private static readonly PUBLISHABLE_PERIOD_STATUSES: ExamPeriodStatus[] = [
    ExamPeriodStatus.SCHEDULED,
    ExamPeriodStatus.ACTIVE,
    ExamPeriodStatus.COMPLETED,
  ];

  private static readonly TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

  private static toMinutes(time: string) {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
  }

  private normaliseTime(value: string, field: string) {
    const trimmed = (value || '').trim();
    const match = ResultsService.TIME_PATTERN.exec(trimmed);
    if (!match) {
      throw new BadRequestException(`${field} must be a 24-hour time such as 09:00.`);
    }
    return `${match[1]}:${match[2]}`;
  }

  /**
   * Verifies the year/term pair belongs to this school and that the period
   * window sits inside the year (and inside the term when one is chosen), so a
   * period can never be recorded against an unrelated academic period.
   */
  private async assertPeriodAssociations(
    schoolId: string,
    academicYearId: string,
    termId: string | null | undefined,
    startDate: Date,
    endDate: Date,
  ) {
    if (!(startDate instanceof Date) || Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('A valid start date is required.');
    }
    if (!(endDate instanceof Date) || Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('A valid end date is required.');
    }
    if (endDate < startDate) {
      throw new BadRequestException('The examination period end date cannot be before its start date.');
    }

    const year = await this.prisma.academicYear.findFirst({
      where: { id: academicYearId, schoolId },
    });
    if (!year) throw new NotFoundException('Academic year not found in this school.');

    if (startDate < year.startDate || endDate > year.endDate) {
      throw new BadRequestException(
        `Examination period dates must fall within ${year.name} (${year.startDate
          .toISOString()
          .slice(0, 10)} to ${year.endDate.toISOString().slice(0, 10)}).`,
      );
    }

    if (termId) {
      const term = await this.prisma.term.findFirst({
        where: { id: termId, academicYearId },
      });
      if (!term) {
        throw new BadRequestException('Select a term that belongs to the chosen academic year.');
      }
      if (startDate < term.startDate || endDate > term.endDate) {
        throw new BadRequestException(
          `Examination period dates must fall within ${term.name} (${term.startDate
            .toISOString()
            .slice(0, 10)} to ${term.endDate.toISOString().slice(0, 10)}).`,
        );
      }
    }
  }

  private assertPeriodPublishable(status: ExamPeriodStatus, isPublished: boolean) {
    if (isPublished && !ResultsService.PUBLISHABLE_PERIOD_STATUSES.includes(status)) {
      throw new BadRequestException(
        `A ${status} examination period cannot be published. Schedule or activate it first.`,
      );
    }
  }

  async createExamPeriod(schoolId: string, dto: CreateExamPeriodDto, actorId: string) {
    const code = dto.code.trim();
    const name = dto.name.trim();
    if (!code || !name) {
      throw new BadRequestException('Examination period name and code are required.');
    }

    await this.assertPeriodAssociations(
      schoolId,
      dto.academicYearId,
      dto.termId,
      dto.startDate,
      dto.endDate,
    );

    const duplicate = await this.prisma.examinationPeriod.findFirst({
      where: { schoolId, code },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException('An examination period with this code already exists.');
    }

    const status = dto.status ?? ExamPeriodStatus.DRAFT;
    const isPublished =
      dto.isPublished === undefined ? false : Boolean(dto.isPublished);
    this.assertPeriodPublishable(status, isPublished);

    const period = await this.prisma.examinationPeriod.create({
      data: {
        schoolId,
        academicYearId: dto.academicYearId,
        termId: dto.termId ?? null,
        name,
        code,
        description: dto.description?.trim() || null,
        startDate: dto.startDate,
        endDate: dto.endDate,
        status,
        isPublished,
      },
      include: { academicYear: true, term: true, _count: { select: { sessions: true } } },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'EXAM_PERIOD_CREATED',
      module: 'EXAMINATIONS',
      resourceId: period.id,
      metadata: { code: period.code, status: period.status },
    });

    return period;
  }

  async findAllExamPeriods(schoolId: string) {
    return this.prisma.examinationPeriod.findMany({
      where: { schoolId },
      include: {
        academicYear: true,
        term: true,
        _count: { select: { sessions: true } },
      },
      orderBy: { startDate: 'desc' }
    });
  }

  async updateExamPeriod(
    schoolId: string,
    id: string,
    dto: UpdateExamPeriodDto,
    actorId: string,
  ) {
    const existing = await this.prisma.examinationPeriod.findFirst({
      where: { id, schoolId },
    });
    if (!existing) throw new NotFoundException('Examination period not found');

    const academicYearId = dto.academicYearId ?? existing.academicYearId;
    const termId = dto.termId === undefined ? existing.termId : dto.termId;
    const startDate = dto.startDate ?? existing.startDate;
    const endDate = dto.endDate ?? existing.endDate;
    const status = dto.status ?? existing.status;

    const code = dto.code === undefined ? existing.code : dto.code.trim();
    const name = dto.name === undefined ? existing.name : dto.name.trim();
    if (!code || !name) {
      throw new BadRequestException('Examination period name and code are required.');
    }

    if (code !== existing.code) {
      const duplicate = await this.prisma.examinationPeriod.findFirst({
        where: { schoolId, code, NOT: { id } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException('An examination period with this code already exists.');
      }
    }

    await this.assertPeriodAssociations(schoolId, academicYearId, termId, startDate, endDate);

    const requestedPublished =
      dto.isPublished === undefined ? existing.isPublished : Boolean(dto.isPublished);
    // A period that is no longer publishable must stop being visible to students.
    const isPublished = ResultsService.PUBLISHABLE_PERIOD_STATUSES.includes(status)
      ? requestedPublished
      : false;
    this.assertPeriodPublishable(status, requestedPublished);

    const updated = await this.prisma.examinationPeriod.update({
      where: { id },
      data: {
        academicYearId,
        termId: termId ?? null,
        name,
        code,
        description:
          dto.description === undefined
            ? existing.description
            : dto.description?.trim() || null,
        startDate,
        endDate,
        status,
        isPublished,
      },
      include: { academicYear: true, term: true, _count: { select: { sessions: true } } },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'EXAM_PERIOD_UPDATED',
      module: 'EXAMINATIONS',
      resourceId: id,
      metadata: {
        previousStatus: existing.status,
        status: updated.status,
        isPublished: updated.isPublished,
      },
    });

    return updated;
  }

  // Examination Sessions
  private sessionInclude() {
    return {
      class: { select: { id: true, name: true, code: true } },
      section: { select: { id: true, name: true, code: true } },
      subject: { select: { id: true, name: true, code: true } },
      room: { select: { id: true, name: true, code: true } },
      invigilator: { select: { id: true, firstName: true, lastName: true, email: true } },
      period: {
        select: {
          id: true,
          name: true,
          code: true,
          status: true,
          startDate: true,
          endDate: true,
          academicYearId: true,
          termId: true,
        },
      },
    } as const;
  }

  /**
   * Every session must belong to a class and subject this school actually
   * teaches, sit inside its examination period, and use a room and invigilator
   * from the same tenant.
   */
  private async assertSessionAssociations(
    schoolId: string,
    period: { id: string; startDate: Date; endDate: Date },
    input: {
      classId: string;
      sectionId?: string | null;
      subjectId: string;
      date: Date;
      startTime: string;
      endTime: string;
      roomId?: string | null;
      invigilatorId?: string | null;
    },
  ) {
    if (!(input.date instanceof Date) || Number.isNaN(input.date.getTime())) {
      throw new BadRequestException('A valid examination date is required.');
    }
    const day = new Date(input.date);
    day.setUTCHours(0, 0, 0, 0);
    const periodStart = new Date(period.startDate);
    periodStart.setUTCHours(0, 0, 0, 0);
    const periodEnd = new Date(period.endDate);
    periodEnd.setUTCHours(0, 0, 0, 0);
    if (day < periodStart || day > periodEnd) {
      throw new BadRequestException(
        'The examination date must fall inside the selected examination period.',
      );
    }

    if (
      ResultsService.toMinutes(input.endTime) <= ResultsService.toMinutes(input.startTime)
    ) {
      throw new BadRequestException('The end time must be after the start time.');
    }

    const [clazz, subject] = await Promise.all([
      this.prisma.class.findFirst({
        where: { id: input.classId, schoolId },
        select: { id: true, name: true },
      }),
      this.prisma.subject.findFirst({
        where: { id: input.subjectId, schoolId },
        select: { id: true, name: true },
      }),
    ]);
    if (!clazz) throw new NotFoundException('Class not found in this school.');
    if (!subject) throw new NotFoundException('Subject not found in this school.');

    if (input.sectionId) {
      const section = await this.prisma.section.findFirst({
        where: { id: input.sectionId, classId: input.classId },
        select: { id: true },
      });
      if (!section) {
        throw new BadRequestException('Select a section that belongs to the chosen class.');
      }
    }

    // Mirror the assessment rule: if the school curates class subjects, the
    // examination must be for a subject the class actually offers.
    const classSubjectCount = await this.prisma.classSubject.count({
      where: { classId: input.classId },
    });
    if (classSubjectCount > 0) {
      const offered = await this.prisma.classSubject.findFirst({
        where: { classId: input.classId, subjectId: input.subjectId },
        select: { id: true },
      });
      if (!offered) {
        throw new BadRequestException(
          `${subject.name} is not offered in ${clazz.name}. Assign it under Classes → Subjects first.`,
        );
      }
    }

    if (input.roomId) {
      const room = await this.prisma.room.findFirst({
        where: { id: input.roomId, schoolId },
        select: { id: true },
      });
      if (!room) throw new NotFoundException('Room not found in this school.');
    }

    if (input.invigilatorId) {
      const invigilator = await this.prisma.teacher.findFirst({
        where: { userId: input.invigilatorId, schoolId },
        select: { id: true },
      });
      if (!invigilator) {
        throw new BadRequestException('Select an invigilator who is a teacher in this school.');
      }
    }
  }

  private async assertNoSessionClash(
    periodId: string,
    input: {
      classId: string;
      sectionId?: string | null;
      subjectId: string;
      date: Date;
      startTime: string;
      endTime: string;
      roomId?: string | null;
    },
    excludeId?: string,
  ) {
    const day = new Date(input.date);
    day.setUTCHours(0, 0, 0, 0);
    const nextDay = new Date(day.getTime() + 24 * 60 * 60 * 1000);

    const sameDay = await this.prisma.examinationSession.findMany({
      where: {
        examPeriodId: periodId,
        status: { not: 'CANCELLED' },
        date: { gte: day, lt: nextDay },
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
      select: {
        id: true,
        classId: true,
        sectionId: true,
        subjectId: true,
        startTime: true,
        endTime: true,
        roomId: true,
      },
    });

    const start = ResultsService.toMinutes(input.startTime);
    const end = ResultsService.toMinutes(input.endTime);
    const overlaps = (other: { startTime: string; endTime: string }) => {
      const otherStart = ResultsService.toMinutes(other.startTime);
      const otherEnd = ResultsService.toMinutes(other.endTime);
      return start < otherEnd && otherStart < end;
    };

    for (const other of sameDay) {
      if (!overlaps(other)) continue;

      const sameCohort =
        other.classId === input.classId && (other.sectionId ?? null) === (input.sectionId ?? null);
      const sameSubject = sameCohort && other.subjectId === input.subjectId;
      if (sameSubject) {
        throw new ConflictException(
          'This class already has an examination for that subject at an overlapping time.',
        );
      }
      if (sameCohort) {
        throw new ConflictException(
          'This class already has another examination scheduled at an overlapping time.',
        );
      }
      if (input.roomId && other.roomId === input.roomId) {
        throw new ConflictException('That room is already booked for an overlapping session.');
      }
    }
  }

  async findExamSessions(schoolId: string, periodId: string) {
    const period = await this.prisma.examinationPeriod.findFirst({
      where: { id: periodId, schoolId },
      select: { id: true },
    });
    if (!period) throw new NotFoundException('Examination period not found');

    return this.prisma.examinationSession.findMany({
      where: { examPeriodId: periodId, period: { schoolId } },
      include: this.sessionInclude(),
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });
  }

  async createExamSession(
    schoolId: string,
    periodId: string,
    dto: CreateExamSessionDto,
    actorId: string,
  ) {
    const period = await this.prisma.examinationPeriod.findFirst({
      where: { id: periodId, schoolId },
    });
    if (!period) throw new NotFoundException('Examination period not found');
    if (period.status === ExamPeriodStatus.CANCELLED) {
      throw new BadRequestException('Sessions cannot be added to a cancelled examination period.');
    }

    const startTime = this.normaliseTime(dto.startTime, 'Start time');
    const endTime = this.normaliseTime(dto.endTime, 'End time');
    const associations = {
      classId: dto.classId,
      sectionId: dto.sectionId ?? null,
      subjectId: dto.subjectId,
      date: dto.date,
      startTime,
      endTime,
      roomId: dto.roomId ?? null,
      invigilatorId: dto.invigilatorId ?? null,
    };

    await this.assertSessionAssociations(schoolId, period, associations);
    await this.assertNoSessionClash(period.id, associations);

    const session = await this.prisma.examinationSession.create({
      data: {
        examPeriodId: period.id,
        classId: dto.classId,
        sectionId: dto.sectionId ?? null,
        subjectId: dto.subjectId,
        date: dto.date,
        startTime,
        endTime,
        roomId: dto.roomId ?? null,
        invigilatorId: dto.invigilatorId ?? null,
        instructions: dto.instructions?.trim() || null,
        status: dto.status ?? 'SCHEDULED',
      },
      include: this.sessionInclude(),
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'EXAM_SESSION_CREATED',
      module: 'EXAMINATIONS',
      resourceId: session.id,
      metadata: { examPeriodId: period.id, classId: dto.classId, subjectId: dto.subjectId },
    });

    return session;
  }

  async updateExamSession(
    schoolId: string,
    id: string,
    dto: UpdateExamSessionDto,
    actorId: string,
  ) {
    const existing = await this.prisma.examinationSession.findFirst({
      where: { id, period: { schoolId } },
      include: { period: true },
    });
    if (!existing) throw new NotFoundException('Examination session not found');

    const associations = {
      classId: dto.classId ?? existing.classId,
      sectionId: dto.sectionId === undefined ? existing.sectionId : dto.sectionId,
      subjectId: dto.subjectId ?? existing.subjectId,
      date: dto.date ?? existing.date,
      startTime:
        dto.startTime === undefined
          ? existing.startTime
          : this.normaliseTime(dto.startTime, 'Start time'),
      endTime:
        dto.endTime === undefined
          ? existing.endTime
          : this.normaliseTime(dto.endTime, 'End time'),
      roomId: dto.roomId === undefined ? existing.roomId : dto.roomId,
      invigilatorId:
        dto.invigilatorId === undefined ? existing.invigilatorId : dto.invigilatorId,
    };
    const status = dto.status ?? existing.status;

    await this.assertSessionAssociations(schoolId, existing.period, associations);
    if (status !== 'CANCELLED') {
      await this.assertNoSessionClash(existing.examPeriodId, associations, existing.id);
    }

    const updated = await this.prisma.examinationSession.update({
      where: { id },
      data: {
        classId: associations.classId,
        sectionId: associations.sectionId ?? null,
        subjectId: associations.subjectId,
        date: associations.date,
        startTime: associations.startTime,
        endTime: associations.endTime,
        roomId: associations.roomId ?? null,
        invigilatorId: associations.invigilatorId ?? null,
        instructions:
          dto.instructions === undefined
            ? existing.instructions
            : dto.instructions?.trim() || null,
        status,
      },
      include: this.sessionInclude(),
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'EXAM_SESSION_UPDATED',
      module: 'EXAMINATIONS',
      resourceId: id,
      metadata: { previousStatus: existing.status, status: updated.status },
    });

    return updated;
  }

  // Result Management
  async calculateResultsForClass(
    schoolId: string,
    classId: string | null | undefined,
    academicYearId: string,
    termId?: string,
    actorId?: string,
  ) {
    if (!academicYearId) {
      throw new BadRequestException('An academic year is required to calculate results.');
    }

    if (!classId || classId === 'ALL') {
      const allClasses = await this.prisma.class.findMany({
        where: { schoolId },
        select: { id: true, name: true },
      });
      if (allClasses.length === 0) {
        return {
          message: 'No classes were found in this school.',
          students: 0,
          subjects: 0,
          subjectResults: 0,
          overallResults: 0,
        };
      }

      let totalStudents = 0;
      let totalSubjects = 0;
      let totalSubjectResults = 0;
      let totalOverallResults = 0;

      for (const k of allClasses) {
        const res = await this.calculateResultsForClass(
          schoolId,
          k.id,
          academicYearId,
          termId,
          actorId,
        );
        totalStudents += res.students;
        totalSubjects += res.subjects;
        totalSubjectResults += res.subjectResults;
        totalOverallResults += res.overallResults;
      }

      return {
        message:
          totalStudents === 0
            ? 'No active students were found across any class for this academic year.'
            : totalSubjectResults === 0
              ? 'No published assessment scores were found for any class in this term.'
              : `Results calculated for ${totalStudents} student${totalStudents === 1 ? '' : 's'} across ${allClasses.length} class${allClasses.length === 1 ? '' : 'es'} (${totalSubjectResults} subject result${totalSubjectResults === 1 ? '' : 's'})`,
        students: totalStudents,
        subjects: totalSubjects,
        subjectResults: totalSubjectResults,
        overallResults: totalOverallResults,
      };
    }

    const [klass, year] = await Promise.all([
      this.prisma.class.findFirst({ where: { id: classId, schoolId }, select: { id: true, name: true } }),
      this.prisma.academicYear.findFirst({ where: { id: academicYearId, schoolId }, select: { id: true, name: true } }),
    ]);
    if (!klass) throw new NotFoundException('Class not found in this school');
    if (!year) throw new NotFoundException('Academic year not found in this school');

    const enrollmentWhere: any = {
      schoolId,
      classId,
      academicYearId,
      status: 'ACTIVE',
    };
    // Enrollments are commonly annual (termId = null) while assessments and
    // results are term-scoped. Include annual enrollments when a term is
    // selected, and fall back to every active enrollment for annual results.
    if (termId) {
      enrollmentWhere.OR = [{ termId }, { termId: null }];
    } else {
      enrollmentWhere.termId = null;
    }

    let enrollments = await this.prisma.enrollment.findMany({ where: enrollmentWhere });
    if (enrollments.length === 0) {
      enrollments = await this.prisma.enrollment.findMany({
        where: { schoolId, classId, academicYearId, status: 'ACTIVE' },
      });
    }

    // Class subjects are the usual source, but assessments can exist for a
    // subject that was never linked to the class. Include every subject with a
    // published assessment in this scope so results are not silently skipped.
    const [classSubjects, assessmentSubjects] = await Promise.all([
      this.prisma.classSubject.findMany({
        where: { classId, schoolId },
        select: { subjectId: true },
      }),
      this.prisma.assessment.findMany({
        where: {
          schoolId,
          classId,
          academicYearId,
          status: 'PUBLISHED',
          ...(termId ? { termId } : {}),
        },
        select: { subjectId: true },
        distinct: ['subjectId'],
      }),
    ]);
    const subjectIds = Array.from(
      new Set([
        ...classSubjects.map((item) => item.subjectId),
        ...assessmentSubjects.map((item) => item.subjectId),
      ]),
    );

    let subjectResults = 0;
    let overallResults = 0;
    for (const enrollment of enrollments) {
      for (const subjectId of subjectIds) {
        try {
          const result = await this.calculation.calculateSubjectResult(enrollment.id, subjectId, {
            termId: termId ?? null,
            academicYearId,
            classId,
          });
          if (result) subjectResults += 1;
        } catch (error) {
          console.error('[Results] Error calculating subject result:', {
            enrollmentId: enrollment.id,
            subjectId,
            error: error.message,
          });
        }
      }
      try {
        const overall = await this.calculation.calculateOverallResult(enrollment.id, {
          termId: termId ?? null,
          academicYearId,
          classId,
        });
        if (overall) overallResults += 1;
      } catch (error) {
        console.error('[Results] Error calculating overall result:', {
          enrollmentId: enrollment.id,
          error: error.message,
        });
      }
    }

    try {
      await this.calculation.rankStudents(schoolId, classId, academicYearId, termId ?? null);
    } catch (error) {
      console.error('[Results] Error ranking students:', { error: error.message });
    }

    try {
      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'RESULTS_CALCULATED',
        module: 'RESULTS',
        resourceId: classId,
        metadata: {
          classId,
          academicYearId,
          termId: termId ?? null,
          students: enrollments.length,
          subjects: subjectIds.length,
          subjectResults,
          overallResults,
        },
      });
    } catch (error) {
      console.error('[Results] Error logging audit:', { error: error.message });
    }

    return {
      message:
        enrollments.length === 0
          ? 'No active students were found for this class and academic year.'
          : subjectIds.length === 0
            ? 'No subjects or published assessments were found for this class and period.'
            : `Results calculated for ${enrollments.length} student${enrollments.length === 1 ? '' : 's'}`,
      students: enrollments.length,
      subjects: subjectIds.length,
      subjectResults,
      overallResults,
    };
  }

  // Result workflow transitions: DRAFT/CALCULATED -> SUBMITTED -> UNDER_REVIEW
  // -> APPROVED -> PUBLISHED. Reason is required to return a result.
  /**
   * Builds the tenant/period-safe filter used by result workflow transitions.
   */
  private workflowScope(
    schoolId: string,
    filters: {
      classId?: string | null;
      academicYearId?: string;
      termId?: string | null;
      subjectResultIds?: string[];
      overallResultIds?: string[];
    },
  ) {
    if (!filters?.academicYearId) {
      throw new BadRequestException('An academic year is required for result workflow actions.');
    }
    if (filters.termId === undefined) {
      throw new BadRequestException('A term is required. Send null for annual results.');
    }
    const where: any = {
      schoolId,
      academicYearId: filters.academicYearId,
      termId: filters.termId ?? null,
    };
    if (filters.classId && filters.classId !== 'ALL') where.classId = filters.classId;
    return where;
  }

  async submitResults(
    schoolId: string,
    filters: {
      classId?: string | null;
      academicYearId?: string;
      termId?: string | null;
      subjectResultIds?: string[];
      overallResultIds?: string[];
    },
    actorId?: string,
  ) {
    const base = this.workflowScope(schoolId, filters);
    const subjectWhere: any = {
      ...base,
      status: { in: [ResultStatus.DRAFT, ResultStatus.CALCULATED] },
      ...(filters.subjectResultIds?.length ? { id: { in: filters.subjectResultIds } } : {}),
    };
    const overallWhere: any = {
      ...base,
      status: { in: [ResultStatus.DRAFT, ResultStatus.CALCULATED] },
      ...(filters.overallResultIds?.length ? { id: { in: filters.overallResultIds } } : {}),
    };

    // Teachers may only submit results for the classes, subjects, sections and
    // periods they are assigned to. Managers are unrestricted within the tenant.
    if (actorId && typeof (this.access as any)?.resolve === 'function') {
      const scope = await this.access.resolve(schoolId, { id: actorId });
      if (!scope.unrestricted) {
        const matching = scope.assignments.filter(
          (a) =>
            a.academicYearId === filters.academicYearId &&
            (!filters.classId || filters.classId === 'ALL' || a.classId === filters.classId) &&
            (filters.termId === null ||
              filters.termId === undefined ||
              a.termId === null ||
              a.termId === filters.termId),
        );
        if (matching.length === 0) {
          throw new ForbiddenException(
            'You can only submit results for classes and periods assigned to you.',
          );
        }
        subjectWhere.AND = [
          {
            OR: matching.map((a) => ({
              classId: a.classId,
              subjectId: a.subjectId,
              enrollment: { sectionId: a.sectionId },
            })),
          },
        ];
        const classIds = [...new Set(matching.map((a) => a.classId))];
        const sectionIds = [...new Set(matching.map((a) => a.sectionId))];
        overallWhere.classId = { in: classIds };
        overallWhere.AND = [
          { OR: [{ enrollment: { sectionId: { in: sectionIds } } }] },
        ];
      }
    }
    const [subjects, overalls] = await this.prisma.$transaction([
      this.prisma.subjectResult.updateMany({ where: subjectWhere, data: { status: ResultStatus.SUBMITTED } }),
      this.prisma.overallResult.updateMany({ where: overallWhere, data: { status: ResultStatus.SUBMITTED } }),
    ]);
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'RESULTS_SUBMITTED',
      module: 'RESULTS',
      metadata: { ...base, subjectResults: subjects.count, overallResults: overalls.count },
    });
    return {
      subjectResults: subjects.count,
      overallResults: overalls.count,
      message: `${subjects.count} subject result${subjects.count === 1 ? '' : 's'} and ${overalls.count} overall result${overalls.count === 1 ? '' : 's'} submitted for review`,
    };
  }

  async reviewResults(
    schoolId: string,
    filters: {
      classId?: string | null;
      academicYearId?: string;
      termId?: string | null;
      subjectResultIds?: string[];
      overallResultIds?: string[];
    },
    actorId?: string,
  ) {
    const base = this.workflowScope(schoolId, filters);
    const subjectWhere: any = {
      ...base,
      status: ResultStatus.SUBMITTED,
      ...(filters.subjectResultIds?.length ? { id: { in: filters.subjectResultIds } } : {}),
    };
    const overallWhere: any = {
      ...base,
      status: ResultStatus.SUBMITTED,
      ...(filters.overallResultIds?.length ? { id: { in: filters.overallResultIds } } : {}),
    };
    const now = new Date();
    const [subjects, overalls] = await this.prisma.$transaction([
      this.prisma.subjectResult.updateMany({
        where: subjectWhere,
        data: { status: ResultStatus.UNDER_REVIEW, reviewedById: actorId, calculatedAt: now },
      }),
      this.prisma.overallResult.updateMany({
        where: overallWhere,
        data: { status: ResultStatus.UNDER_REVIEW, reviewedById: actorId },
      }),
    ]);
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'RESULTS_UNDER_REVIEW',
      module: 'RESULTS',
      metadata: { ...base, subjectResults: subjects.count, overallResults: overalls.count },
    });
    return {
      subjectResults: subjects.count,
      overallResults: overalls.count,
      message: `${subjects.count + overalls.count} result${subjects.count + overalls.count === 1 ? '' : 's'} moved under review`,
    };
  }

  async approveResults(
    schoolId: string,
    filters: {
      classId?: string | null;
      academicYearId?: string;
      termId?: string | null;
      subjectResultIds?: string[];
      overallResultIds?: string[];
    },
    actorId?: string,
  ) {
    const base = this.workflowScope(schoolId, filters);
    const subjectWhere: any = {
      ...base,
      status: ResultStatus.UNDER_REVIEW,
      ...(filters.subjectResultIds?.length ? { id: { in: filters.subjectResultIds } } : {}),
    };
    const overallWhere: any = {
      ...base,
      status: ResultStatus.UNDER_REVIEW,
      ...(filters.overallResultIds?.length ? { id: { in: filters.overallResultIds } } : {}),
    };

    // Incomplete results can never be approved. Refuse explicitly so the
    // manager gets a clear reason rather than a silent partial approval.
    if (typeof (this.prisma.subjectResult as any)?.count === 'function') {
      const incompleteSubjects = await this.prisma.subjectResult.count({
        where: { ...base, status: ResultStatus.UNDER_REVIEW, isIncomplete: true },
      });
      const incompleteOveralls = await this.prisma.overallResult.count({
        where: { ...base, status: ResultStatus.UNDER_REVIEW, isIncomplete: true },
      });
      if (incompleteSubjects > 0 || incompleteOveralls > 0) {
        throw new BadRequestException(
          `Cannot approve incomplete results: ${incompleteSubjects} subject result${incompleteSubjects === 1 ? '' : 's'} and ${incompleteOveralls} overall result${incompleteOveralls === 1 ? '' : 's'} have missing marks or components. Resolve them first.`,
        );
      }
    }

    const now = new Date();
    const [subjects, overalls] = await this.prisma.$transaction([
      this.prisma.subjectResult.updateMany({
        where: { ...subjectWhere, isIncomplete: false },
        data: { status: ResultStatus.APPROVED, approvedById: actorId, approvedAt: now, returnedReason: null },
      }),
      this.prisma.overallResult.updateMany({
        where: { ...overallWhere, isIncomplete: false },
        data: { status: ResultStatus.APPROVED, approvedById: actorId, approvedAt: now, returnedReason: null },
      }),
    ]);
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'RESULTS_APPROVED',
      module: 'RESULTS',
      metadata: { ...base, subjectResults: subjects.count, overallResults: overalls.count },
    });
    return {
      subjectResults: subjects.count,
      overallResults: overalls.count,
      message: `${subjects.count} subject result${subjects.count === 1 ? '' : 's'} and ${overalls.count} overall result${overalls.count === 1 ? '' : 's'} approved`,
    };
  }

  async rejectResults(
    schoolId: string,
    filters: {
      classId?: string | null;
      academicYearId?: string;
      termId?: string | null;
      subjectResultIds?: string[];
      overallResultIds?: string[];
    },
    reason: string,
    actorId?: string,
  ) {
    if (!reason || reason.trim().length < 3) {
      throw new BadRequestException('A rejection/return reason of at least 3 characters is required.');
    }
    const base = this.workflowScope(schoolId, filters);
    const subjectWhere: any = {
      ...base,
      status: { in: [ResultStatus.SUBMITTED, ResultStatus.UNDER_REVIEW] },
      ...(filters.subjectResultIds?.length ? { id: { in: filters.subjectResultIds } } : {}),
    };
    const overallWhere: any = {
      ...base,
      status: { in: [ResultStatus.SUBMITTED, ResultStatus.UNDER_REVIEW] },
      ...(filters.overallResultIds?.length ? { id: { in: filters.overallResultIds } } : {}),
    };
    const data = {
      status: ResultStatus.CALCULATED,
      returnedReason: reason.trim(),
      approvedById: null,
      approvedAt: null,
    };
    const [subjects, overalls] = await this.prisma.$transaction([
      this.prisma.subjectResult.updateMany({ where: subjectWhere, data }),
      this.prisma.overallResult.updateMany({ where: overallWhere, data }),
    ]);
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'RESULTS_REJECTED',
      module: 'RESULTS',
      metadata: {
        ...base,
        reason: reason.trim(),
        subjectResults: subjects.count,
        overallResults: overalls.count,
      },
    });
    return {
      subjectResults: subjects.count,
      overallResults: overalls.count,
      message: `${subjects.count + overalls.count} result${subjects.count + overalls.count === 1 ? '' : 's'} returned with reason`,
    };
  }

  async publishResults(
    schoolId: string,
    classId: string | null | undefined,
    academicYearId: string,
    termId: string | null | undefined,
    actorId?: string,
  ) {
    if (!academicYearId) {
      throw new BadRequestException('An academic year is required to publish results.');
    }
    if (termId === undefined) {
      throw new BadRequestException('A term is required to publish results. Send null for annual results.');
    }

    if (!classId || classId === 'ALL') {
      const publishable: ResultStatus[] = [ResultStatus.APPROVED];
      const where: any = {
        schoolId,
        academicYearId,
        termId: termId ?? null,
        isIncomplete: false,
        status: { in: publishable },
      };

      const now = new Date();
      const [subjectUpdate, overallUpdate] = await this.prisma.$transaction([
        this.prisma.subjectResult.updateMany({
          where,
          data: { status: ResultStatus.PUBLISHED, approvedById: actorId, approvedAt: now, publishedAt: now },
        }),
        this.prisma.overallResult.updateMany({
          where,
          data: { status: ResultStatus.PUBLISHED, approvedById: actorId, approvedAt: now, publishedAt: now },
        }),
      ]);

      const published = subjectUpdate.count + overallUpdate.count;

      if (published > 0) {
        await this.outbox.dispatch(
          new DomainEvent(
            'RESULT_PUBLISHED',
            'SCHOOL',
            schoolId,
            { academicYearId, termId: termId ?? null, count: published },
            schoolId,
            actorId,
          ),
        );
      }

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'RESULTS_PUBLISHED',
        module: 'RESULTS',
        resourceId: schoolId,
        metadata: {
          academicYearId,
          termId: termId ?? null,
          subjectResults: subjectUpdate.count,
          overallResults: overallUpdate.count,
        },
      });

      return {
        published,
        subjectResults: subjectUpdate.count,
        overallResults: overallUpdate.count,
        message:
          published > 0
            ? `${subjectUpdate.count} subject result${subjectUpdate.count === 1 ? '' : 's'} and ${overallUpdate.count} overall result${overallUpdate.count === 1 ? '' : 's'} published across all classes`
            : 'No calculated results are ready to publish for this academic year and term. Click "Calculate Results" first.',
      };
    }

    const [klass, year] = await Promise.all([
      this.prisma.class.findFirst({ where: { id: classId, schoolId }, select: { id: true } }),
      this.prisma.academicYear.findFirst({ where: { id: academicYearId, schoolId }, select: { id: true } }),
    ]);
    if (!klass) throw new NotFoundException('Class not found in this school');
    if (!year) throw new NotFoundException('Academic year not found in this school');

    // Never re-stamp rows that are already published or locked, and never
    // resurrect withdrawn results. Only manager-approved, complete results can
    // be published.
    const publishable: ResultStatus[] = [ResultStatus.APPROVED];
    const where: any = {
      schoolId,
      classId,
      academicYearId,
      termId: termId ?? null,
      isIncomplete: false,
      status: { in: publishable },
    };

    const now = new Date();
    const [subjectUpdate, overallUpdate] = await this.prisma.$transaction([
      this.prisma.subjectResult.updateMany({
        where,
        data: {
          status: ResultStatus.PUBLISHED,
          approvedById: actorId,
          approvedAt: now,
          publishedAt: now,
          returnedReason: null,
        },
      }),
      this.prisma.overallResult.updateMany({
        where,
        data: {
          status: ResultStatus.PUBLISHED,
          approvedById: actorId,
          approvedAt: now,
          publishedAt: now,
          returnedReason: null,
        },
      }),
    ]);

    const published = subjectUpdate.count + overallUpdate.count;

    if (published > 0) {
      await this.outbox.dispatch(
        new DomainEvent(
          'RESULT_PUBLISHED',
          'CLASS',
          classId,
          { classId, academicYearId, termId: termId ?? null, count: published },
          schoolId,
          actorId
        )
      );
    }

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'RESULTS_PUBLISHED',
      module: 'RESULTS',
      resourceId: classId,
      metadata: {
        classId,
        academicYearId,
        termId: termId ?? null,
        subjectResults: subjectUpdate.count,
        overallResults: overallUpdate.count,
      },
    });

    return {
      published,
      subjectResults: subjectUpdate.count,
      overallResults: overallUpdate.count,
      message:
        published > 0
          ? `${subjectUpdate.count} subject result${subjectUpdate.count === 1 ? '' : 's'} and ${overallUpdate.count} overall result${overallUpdate.count === 1 ? '' : 's'} published`
          : 'No results are ready to publish for this class, academic year and term. Calculate results first, then publish again.',
    };
  }

  async voidResults(
    schoolId: string,
    params: {
      subjectResultIds?: string[];
      overallResultIds?: string[];
      classId?: string | null;
      academicYearId?: string;
      termId?: string | null;
      reason?: string;
    },
    actorId: string,
  ) {
    const { subjectResultIds = [], overallResultIds = [], classId, academicYearId, termId, reason } = params;
    const hasIds = subjectResultIds.length > 0 || overallResultIds.length > 0;
    const hasScope = Boolean(academicYearId);

    if (!hasIds && !hasScope) {
      throw new BadRequestException('Select results to void or provide an academic year scope.');
    }

    const protectedStatuses: ResultStatus[] = [ResultStatus.LOCKED, ResultStatus.WITHDRAWN];

    if (hasIds) {
      if (subjectResultIds.length) {
        const locked = await this.prisma.subjectResult.count({
          where: { id: { in: subjectResultIds }, schoolId, status: { in: protectedStatuses } },
        });
        if (locked > 0) {
          throw new BadRequestException('Locked or already-withdrawn subject results cannot be voided.');
        }
      }
      if (overallResultIds.length) {
        const locked = await this.prisma.overallResult.count({
          where: { id: { in: overallResultIds }, schoolId, status: { in: protectedStatuses } },
        });
        if (locked > 0) {
          throw new BadRequestException('Locked or already-withdrawn overall results cannot be voided.');
        }
      }
    }

    const scopeWhere: any = {
      schoolId,
      status: { notIn: protectedStatuses },
      ...(classId && classId !== 'ALL' ? { classId } : {}),
      ...(academicYearId ? { academicYearId } : {}),
      ...(termId !== undefined ? { termId: termId ?? null } : {}),
    };

    const [subjectUpdate, overallUpdate] = await this.prisma.$transaction([
      hasIds
        ? this.prisma.subjectResult.updateMany({
            where: { id: { in: subjectResultIds }, schoolId },
            data: { status: ResultStatus.WITHDRAWN, returnedReason: reason || null },
          })
        : this.prisma.subjectResult.updateMany({
            where: scopeWhere,
            data: { status: ResultStatus.WITHDRAWN, returnedReason: reason || null },
          }),
      hasIds
        ? this.prisma.overallResult.updateMany({
            where: { id: { in: overallResultIds }, schoolId },
            data: { status: ResultStatus.WITHDRAWN, returnedReason: reason || null },
          })
        : this.prisma.overallResult.updateMany({
            where: scopeWhere,
            data: { status: ResultStatus.WITHDRAWN, returnedReason: reason || null },
          }),
    ]);

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'RESULTS_VOIDED',
      module: 'RESULTS',
      resourceId: schoolId,
      metadata: {
        subjectResults: subjectUpdate.count,
        overallResults: overallUpdate.count,
        classId: classId || null,
        academicYearId: academicYearId || null,
        termId: termId ?? null,
        reason: reason || null,
      },
    });

    return {
      voided: subjectUpdate.count + overallUpdate.count,
      subjectResults: subjectUpdate.count,
      overallResults: overallUpdate.count,
    };
  }

  // Report Cards
  async publishReportCards(
    schoolId: string,
    filters: { classId?: string; academicYearId?: string; termId?: string },
    actorId?: string,
  ) {
    const { classId, academicYearId, termId } = filters || {};
    const where: any = { schoolId, status: 'GENERATED' };
    if (classId) where.classId = classId;
    if (academicYearId) where.academicYearId = academicYearId;
    if (termId) where.termId = termId;

    const publishedAt = new Date();
    const result = await this.prisma.reportCard.updateMany({
      where,
      data: { status: 'PUBLISHED', publishedAt },
    });

    if (result.count > 0) {
      await this.outbox.dispatch(
        new DomainEvent(
          'REPORT_CARDS_PUBLISHED',
          'CLASS',
          classId || schoolId,
          { classId, academicYearId, termId, count: result.count },
          schoolId,
          actorId,
        ),
      );
    }

    return {
      published: result.count,
      message:
        result.count > 0
          ? `${result.count} report card${result.count === 1 ? '' : 's'} published`
          : 'No generated report cards matched this batch',
    };
  }

  async generateReportCards(schoolId: string, dto: GenerateReportCardsDto, actorId: string) {
    const { classId, academicYearId, termId, studentIds } = dto;

    const where: any = { schoolId, classId, academicYearId, termId, status: 'PUBLISHED' };
    if (studentIds) where.studentId = { in: studentIds };

    const overallResults = await this.prisma.overallResult.findMany({
      where,
      include: {
        student: true,
        enrollment: {
          include: {
            subjectResults: {
              where: { status: 'PUBLISHED' },
              include: { subject: true }
            }
          }
        }
      }
    });

    // Wrap all report card generation in a single transaction for atomicity
    await this.prisma.$transaction(async (tx) => {
      for (const res of overallResults) {
        const reportCard = await tx.reportCard.upsert({
          where: { studentId_academicYearId_termId: { studentId: res.studentId, academicYearId: res.academicYearId, termId: res.termId } },
          update: {
            overallScore: res.totalScore,
            averagePercentage: res.averagePercentage,
            gpa: res.averageGradePoint,
            rank: res.position,
            status: 'GENERATED'
          },
          create: {
            schoolId,
            studentId: res.studentId,
            academicYearId: res.academicYearId,
            termId: res.termId,
            classId: res.classId,
            overallScore: res.totalScore,
            averagePercentage: res.averagePercentage,
            gpa: res.averageGradePoint,
            rank: res.position,
            status: 'GENERATED'
          },
          select: { id: true },
        });

        // Take snapshots. The upsert already returned the card id, so avoid the
        // extra lookup per student and write the subject snapshots together.
        const snapshots = res.enrollment?.subjectResults ?? [];
        if (snapshots.length > 0) {
          await Promise.all(
            snapshots.map((subRes) =>
              tx.reportCardSubjectResultSnapshot.upsert({
                where: { reportCardId_subjectId: { reportCardId: reportCard.id, subjectId: subRes.subjectId } },
                update: {
                  score: subRes.percentage,
                  grade: subRes.grade,
                  gradePoint: subRes.gradePoint,
                },
                create: {
                  reportCardId: reportCard.id,
                  subjectId: subRes.subjectId,
                  score: subRes.percentage,
                  grade: subRes.grade,
                  gradePoint: subRes.gradePoint,
                }
              }),
            ),
          );
        }
      }
    });

    return { message: `${overallResults.length} report cards generated` };
  }

  // Student/Guardian Portal
  /**
   * Resolves which student a portal caller may read results for. Staff keep the
   * existing behaviour; students are pinned to their own record and guardians to
   * students they are actually linked to, so a query-string studentId can never
   * widen the scope.
   */
  async resolvePortalStudentId(
    userId: string,
    schoolId: string,
    requestedStudentId: string | undefined,
    roles: string[],
  ): Promise<string | null> {
    const staffRoles = [
      'SCHOOL_ADMIN',
      'PRINCIPAL',
      'ACADEMIC_COORDINATOR',
      'TEACHER',
      'SUPER_ADMIN',
      'PLATFORM_SUPER_ADMIN',
      'PLATFORM_OPERATIONS_ADMIN',
      'PLATFORM_SUPPORT_ADMIN',
    ];
    if (roles.some((role) => staffRoles.includes(role))) return requestedStudentId || null;

    if (roles.includes('STUDENT')) {
      const student = await this.prisma.student.findFirst({
        where: { userId, schoolId },
        select: { id: true },
      });
      return student?.id ?? null;
    }

    if (roles.includes('GUARDIAN') || roles.includes('PARENT')) {
      if (!requestedStudentId) return null;
      const link = await this.prisma.studentGuardian.findFirst({
        where: {
          studentId: requestedStudentId,
          guardian: { userId },
          student: { schoolId },
        },
        select: { studentId: true },
      });
      return link?.studentId ?? null;
    }

    return null;
  }

  async getStudentResults(schoolId: string, studentId: string, academicYearId?: string, termId?: string) {
    return this.prisma.overallResult.findMany({
      where: { schoolId, studentId, academicYearId, termId, status: ResultStatus.PUBLISHED },
      include: {
        enrollment: {
          include: {
            subjectResults: {
              where: { status: ResultStatus.PUBLISHED },
              include: { subject: true }
            }
          }
        }
      }
    });
  }

  // Report card archive
  async findReportCards(schoolId: string, filters: any = {}) {
    const where: any = { schoolId };
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;
    if (filters.termId) where.termId = filters.termId;
    if (filters.classId) where.classId = filters.classId;
    if (filters.studentId) where.studentId = filters.studentId;
    if (filters.status) where.status = filters.status;

    return this.prisma.reportCard.findMany({
      where,
      include: {
        student: true,
        class: true,
        academicYear: true,
        term: true,
        subjectSnapshots: { include: { subject: true } },
      },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
  }

  /**
   * Publication history grouped by year/term/class, computed from the real
   * report card records so the archive reflects what was actually published.
   */
  async getResultsHistory(schoolId: string, filters: any = {}) {
    const where: any = { schoolId };
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;

    const cards = await this.prisma.reportCard.findMany({
      where,
      include: { academicYear: true, term: true, class: true },
      orderBy: [{ createdAt: 'desc' }],
    });

    const groups = new Map<string, any>();
    for (const card of cards) {
      const key = `${card.academicYearId}:${card.termId || 'none'}:${card.classId}`;
      if (!groups.has(key)) {
        groups.set(key, {
          id: key,
          academicYear: card.academicYear,
          term: card.term,
          class: card.class,
          totalStudents: 0,
          published: 0,
          generated: 0,
          draft: 0,
          locked: 0,
          lastPublishedAt: null as Date | null,
        });
      }
      const group = groups.get(key);
      group.totalStudents += 1;
      if (card.status === 'PUBLISHED') group.published += 1;
      else if (card.status === 'GENERATED') group.generated += 1;
      else if (card.status === 'LOCKED') group.locked += 1;
      else if (card.status === 'DRAFT') group.draft += 1;
      if (card.publishedAt && (!group.lastPublishedAt || card.publishedAt > group.lastPublishedAt)) {
        group.lastPublishedAt = card.publishedAt;
      }
    }

    return [...groups.values()].sort((a, b) => {
      const at = a.lastPublishedAt ? new Date(a.lastPublishedAt).getTime() : 0;
      const bt = b.lastPublishedAt ? new Date(b.lastPublishedAt).getTime() : 0;
      return bt - at;
    });
  }

  // Individual subject results (used to pick a record for correction)
  async findSubjectResults(schoolId: string, filters: any = {}, actor?: { id: string; roles?: string[] }) {
    const where: any = { schoolId };
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) {
        if (scope.assignments.length === 0) return [];
        where.AND = (where.AND || []).concat([
          {
            OR: scope.assignments.map((a) => ({
              subjectId: a.subjectId,
              classId: a.classId,
              academicYearId: a.academicYearId,
              AND: [
                { enrollment: { sectionId: a.sectionId } },
                ...(a.termId
                  ? [{ OR: [{ termId: a.termId }, { termId: null }] }]
                  : []),
              ],
            })),
          },
        ]);
      }
    }
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;
    if (filters.termId) where.termId = filters.termId;
    if (filters.classId) where.classId = filters.classId;
    if (filters.studentId) where.studentId = filters.studentId;
    if (filters.subjectId) where.subjectId = filters.subjectId;
    if (filters.search) {
      where.OR = [
        { student: { firstName: { contains: filters.search, mode: 'insensitive' } } },
        { student: { lastName: { contains: filters.search, mode: 'insensitive' } } },
        { student: { studentNumber: { contains: filters.search, mode: 'insensitive' } } },
      ];
    }

    return this.prisma.subjectResult.findMany({
      where,
      include: { student: true, subject: true, class: true, term: true },
      orderBy: [{ student: { lastName: 'asc' } }, { subject: { name: 'asc' } }],
      take: 500,
    });
  }

  async findCorrectionRequests(schoolId: string, filters: any = {}, actor?: { id: string; roles?: string[] }) {
    const where: any = { schoolId };
    if (filters.status) where.status = filters.status;
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) {
        if (scope.assignments.length === 0) return [];
        where.subjectResult = {
          OR: scope.assignments.map((a) => ({
            subjectId: a.subjectId,
            classId: a.classId,
            academicYearId: a.academicYearId,
            AND: [
              { enrollment: { sectionId: a.sectionId } },
              ...(a.termId ? [{ OR: [{ termId: a.termId }, { termId: null }] }] : []),
            ],
          })),
        };
      }
    }

    return this.prisma.resultCorrectionRequest.findMany({
      where,
      include: {
        student: true,
        requestedBy: { select: { id: true, firstName: true, lastName: true, email: true } },
        reviewedBy: { select: { id: true, firstName: true, lastName: true, email: true } },
        subjectResult: { include: { subject: true, class: true, term: true, academicYear: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  async createCorrectionRequest(
    schoolId: string,
    dto: { subjectResultId: string; newScore: number; reason: string },
    actor: { id: string; roles?: string[] },
  ) {
    const actorId = actor.id;
    if (!dto?.subjectResultId) throw new BadRequestException('subjectResultId is required');
    const newScore = Number(dto.newScore);
    if (!Number.isFinite(newScore) || newScore < 0 || newScore > 100) {
      throw new BadRequestException('newScore must be between 0 and 100');
    }
    if (!dto.reason || dto.reason.trim().length < 5) {
      throw new BadRequestException('A reason of at least 5 characters is required');
    }

    const subjectResult = await this.prisma.subjectResult.findFirst({
      where: { id: dto.subjectResultId, schoolId },
      include: { student: true, subject: true },
    });
    if (!subjectResult) throw new NotFoundException('Subject result not found');

    const scope = await this.access.resolve(schoolId, actor);
    this.access.assertCovers(
      scope,
      {
        classId: subjectResult.classId,
        sectionId: subjectResult.sectionId || undefined,
        subjectId: subjectResult.subjectId,
        academicYearId: subjectResult.academicYearId,
        termId: subjectResult.termId || undefined,
      },
      'You can only request corrections for subjects and classes assigned to you.',
    );

    const openRequest = await this.prisma.resultCorrectionRequest.findFirst({
      where: { subjectResultId: subjectResult.id, status: 'PENDING' },
    });
    if (openRequest) throw new BadRequestException('This result already has a pending correction request');

    if (Math.abs(subjectResult.percentage - newScore) < 0.01) {
      throw new BadRequestException('The corrected score must differ from the current score');
    }

    const request = await this.prisma.resultCorrectionRequest.create({
      data: {
        schoolId,
        subjectResultId: subjectResult.id,
        studentId: subjectResult.studentId,
        requestedById: actorId,
        reason: dto.reason.trim(),
        previousScore: subjectResult.percentage,
        newScore,
        previousResultSnapshot: {
          percentage: subjectResult.percentage,
          weightedScore: subjectResult.weightedScore,
          grade: subjectResult.grade,
          gradePoint: subjectResult.gradePoint,
          remark: subjectResult.remark,
          status: subjectResult.status,
          classification: subjectResult.classification,
          credits: subjectResult.credits,
          isIncomplete: subjectResult.isIncomplete,
          missingComponents: subjectResult.missingComponents,
          components: subjectResult.components,
          policySnapshot: subjectResult.policySnapshot,
          calculationSnapshot: subjectResult.calculationSnapshot,
        } as any,
        status: 'PENDING',
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'RESULT_CORRECTION_REQUESTED',
      module: 'RESULTS',
      resourceId: request.id,
      metadata: {
        subjectResultId: subjectResult.id,
        studentId: subjectResult.studentId,
        subject: subjectResult.subject?.name,
        previousScore: subjectResult.percentage,
        newScore,
      },
    });

    return request;
  }

  private async resolveGrade(schoolId: string, percentage: number) {
    const gradingRules = await loadGradingRuleSet(this.prisma, schoolId);
    return gradeForPercentage(gradingRules.bands, percentage);
  }

  /**
   * Corrects a published result using the grading rules captured on that
   * result when available, falling back to the school's resolved policy. The
   * previous values are preserved on the correction request snapshot.
   */
  private async resolveGradeForSubjectResult(
    schoolId: string,
    subjectResult: any,
    percentage: number,
  ) {
    const captured = bandsFromPolicySnapshot(subjectResult.policySnapshot);
    let bands = captured?.bands || [];
    let rules = captured?.rules || null;
    if (!bands.length) {
      let context: any = {
        classId: subjectResult.classId,
        subjectId: subjectResult.subjectId,
        academicYearId: subjectResult.academicYearId,
        termId: subjectResult.termId ?? null,
      };
      try {
        const klass = await this.prisma.class.findFirst({
          where: { id: subjectResult.classId, schoolId },
          select: { name: true, code: true, level: true },
        });
        if (klass) {
          context = { ...context, className: klass.name, classCode: klass.code, classLevel: klass.level };
        }
      } catch {
        // Optional context enrichment.
      }
      const resolved = await resolveGradingPolicy(this.prisma, schoolId, context);
      bands = resolved.bands;
      rules = resolved.calculationRules;
    }
    const gradeInfo = gradeForPercentage(bands, percentage);
    let classification: string | null = null;
    const thresholds = Array.isArray(rules?.classificationThresholds)
      ? rules.classificationThresholds
      : Array.isArray(rules?.gpa?.classification)
        ? rules.gpa.classification
        : [];
    const basis = String(rules?.classificationBasis || rules?.gpa?.basis || 'PERCENTAGE').toUpperCase();
    if (basis === 'PERCENTAGE') {
      const match = [...thresholds]
        .filter((item: any) => item && Number.isFinite(Number(item.minPercentage)))
        .sort((a: any, b: any) => Number(b.minPercentage) - Number(a.minPercentage))
        .find((item: any) => percentage >= Number(item.minPercentage));
      classification = match?.label ?? null;
    }
    return {
      grade: gradeInfo.grade,
      gradePoint: bands.length ? gradeInfo.gradePoint : subjectResult.gradePoint ?? null,
      remark: gradeInfo.remark,
      classification: classification ?? subjectResult.classification ?? null,
      matchedBand: bands.length ? gradeInfo : null,
    };
  }

  async approveCorrectionRequest(schoolId: string, id: string, actorId: string, comments?: string) {
    const request = await this.prisma.resultCorrectionRequest.findFirst({
      where: { id, schoolId },
      include: { subjectResult: true },
    });
    if (!request) throw new NotFoundException('Correction request not found');
    if (request.status !== 'PENDING') throw new BadRequestException('Request is already processed');

    const gradeInfo = await this.resolveGradeForSubjectResult(
      schoolId,
      request.subjectResult,
      request.newScore,
    );
    const { grade, gradePoint, remark, classification } = gradeInfo;
    const previousSnapshot =
      (request.subjectResult.calculationSnapshot as any) &&
      typeof request.subjectResult.calculationSnapshot === 'object'
        ? { ...(request.subjectResult.calculationSnapshot as any) }
        : {};
    const reviewedAt = new Date();

    // Wrap critical writes in a transaction to ensure atomicity.
    await this.prisma.$transaction(async (tx) => {
      await tx.subjectResult.update({
        where: { id: request.subjectResultId },
        data: {
          percentage: request.newScore,
          weightedScore: request.newScore,
          grade,
          gradePoint,
          remark,
          classification,
          status: ResultStatus.CALCULATED,
          approvedById: null,
          approvedAt: null,
          publishedAt: null,
          returnedReason: null,
          calculationSnapshot: {
            ...previousSnapshot,
            correctedAt: reviewedAt.toISOString(),
            correctedBy: actorId,
            percentage: request.newScore,
            grade,
            gradePoint,
            remark,
            classification,
            correction: {
              requestId: id,
              previousScore: request.previousScore,
              newScore: request.newScore,
              reason: request.reason,
              comments: comments?.trim() || null,
            },
          } as any,
        },
      });

      // Keep any generated report card snapshot consistent with the correction,
      // but return a published/locked card to GENERATED so the correction goes
      // through fresh approval and publication instead of mutating history.
      const card = await tx.reportCard.findFirst({
        where: {
          schoolId,
          studentId: request.studentId,
          academicYearId: request.subjectResult.academicYearId,
          termId: request.subjectResult.termId,
        },
      });
      if (card) {
        const subjectResult: any = request.subjectResult;
        await tx.reportCardSubjectResultSnapshot.upsert({
          where: {
            reportCardId_subjectId: {
              reportCardId: card.id,
              subjectId: request.subjectResult.subjectId,
            },
          },
          update: {
            score: request.newScore,
            totalScore: request.newScore,
            grade,
            gradePoint,
            classification,
            isIncomplete: Boolean(subjectResult.isIncomplete),
          },
          create: {
            reportCardId: card.id,
            subjectId: request.subjectResult.subjectId,
            score: request.newScore,
            totalScore: request.newScore,
            grade,
            gradePoint,
            classification,
            isIncomplete: Boolean(subjectResult.isIncomplete),
            credits: subjectResult.credits ?? null,
            components: subjectResult.components as any,
            policySnapshot: subjectResult.policySnapshot as any,
          },
        });
        if (['PUBLISHED', 'LOCKED'].includes(card.status) || card.publishedAt) {
          await tx.reportCard.update({
            where: { id: card.id },
            data: {
              status: 'GENERATED',
              approvedById: null,
              approvedAt: null,
              publishedAt: null,
              lockedAt: null,
              returnedReason: `Correction approved: ${request.reason}`,
            },
          });
        }
      }

      await tx.resultCorrectionRequest.update({
        where: { id },
        data: {
          status: 'IMPLEMENTED',
          reviewedById: actorId,
          reviewedAt,
          reviewComments: comments?.trim() || null,
        },
      });
    });

    // Recalculate derived data outside the transaction (idempotent operations)
    const recalculatedOverall = await this.calculation.calculateOverallResult(
      request.subjectResult.enrollmentId,
      {
        termId: request.subjectResult.termId,
        academicYearId: request.subjectResult.academicYearId,
        classId: request.subjectResult.classId,
        force: true,
      },
    );
    await this.calculation.rankStudents(
      schoolId,
      request.subjectResult.classId,
      request.subjectResult.academicYearId,
      request.subjectResult.termId,
    );
    if (recalculatedOverall) {
      await this.prisma.reportCard.updateMany({
        where: {
          schoolId,
          studentId: request.studentId,
          academicYearId: request.subjectResult.academicYearId,
          termId: request.subjectResult.termId,
        },
        data: {
          overallScore: recalculatedOverall.totalScore,
          averagePercentage: recalculatedOverall.averagePercentage,
          gpa: recalculatedOverall.averageGradePoint,
          cgpa: recalculatedOverall.cgpa,
          rank: recalculatedOverall.position,
          classification: recalculatedOverall.classification,
          isIncomplete: recalculatedOverall.isIncomplete,
        },
      });
    }

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'RESULT_CORRECTION_APPROVED',
      module: 'RESULTS',
      resourceId: id,
      metadata: {
        subjectResultId: request.subjectResultId,
        previousScore: request.previousScore,
        newScore: request.newScore,
        previousGrade: request.subjectResult.grade,
        newGrade: grade,
        reason: request.reason,
        comments: comments?.trim() || null,
        statusAfter: ResultStatus.CALCULATED,
      },
    });

    return this.prisma.resultCorrectionRequest.findFirst({ where: { id, schoolId } });
  }

  async rejectCorrectionRequest(schoolId: string, id: string, actorId: string, comments?: string) {
    const request = await this.prisma.resultCorrectionRequest.findFirst({ where: { id, schoolId } });
    if (!request) throw new NotFoundException('Correction request not found');
    if (request.status !== 'PENDING') throw new BadRequestException('Request is already processed');

    const updated = await this.prisma.resultCorrectionRequest.update({
      where: { id },
      data: {
        status: 'REJECTED',
        reviewedById: actorId,
        reviewedAt: new Date(),
        reviewComments: comments?.trim() || null,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'RESULT_CORRECTION_REJECTED',
      module: 'RESULTS',
      resourceId: id,
      metadata: { comments: comments?.trim() || null, reason: request.reason },
    });

    return updated;
  }

  // ---------- Assessment completion monitoring ----------

  /**
   * Returns a comprehensive completion summary for a class and academic period.
   * Shows which assessments have marks, which students have missing marks,
   * and which results are ready for the next workflow step.
   */
  async getCompletionStatus(
    schoolId: string,
    filters: { classId: string; academicYearId: string; termId?: string | null },
  ) {
    const { classId, academicYearId, termId } = filters;
    if (!classId || !academicYearId) {
      throw new BadRequestException('classId and academicYearId are required');
    }

    const [enrollments, assessments, subjectResults, overallResults] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { schoolId, classId, academicYearId, status: 'ACTIVE' },
        select: { id: true, studentId: true, student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } } },
      }),
      this.prisma.assessment.findMany({
        where: { schoolId, classId, academicYearId, ...(termId ? { termId } : { termId: null }) },
        select: {
          id: true,
          name: true,
          code: true,
          subjectId: true,
          totalMarks: true,
          status: true,
          assessmentType: { select: { name: true, category: true } },
          components: { select: { id: true, name: true, code: true, maximumScore: true } },
        },
        orderBy: [{ subjectId: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.subjectResult.findMany({
        where: { schoolId, classId, academicYearId, ...(termId ? { termId } : { termId: null }) },
        select: { id: true, subjectId: true, studentId: true, status: true, isIncomplete: true, percentage: true, grade: true },
      }),
      this.prisma.overallResult.findMany({
        where: { schoolId, classId, academicYearId, ...(termId ? { termId } : { termId: null }) },
        select: { id: true, studentId: true, status: true, isIncomplete: true, averagePercentage: true },
      }),
    ]);

    const studentIds = enrollments.map((e) => e.studentId);
    const studentCount = studentIds.length;

    const assessmentIds = assessments.map((a) => a.id);

    const scores = assessmentIds.length > 0
      ? await this.prisma.studentAssessmentScore.findMany({
          where: { schoolId, assessmentId: { in: assessmentIds } },
          select: { assessmentId: true, studentId: true, rawScore: true, status: true, assessmentComponentId: true },
        })
      : [];

    const subjectIds = [...new Set(assessments.map((a) => a.subjectId))];

    const assessmentCompletion = assessments.map((assessment) => {
      const componentIds = assessment.components.map((c) => c.id);
      const relevantScores = scores.filter((s) => s.assessmentId === assessment.id);

      let expectedEntries: number;
      if (componentIds.length > 0) {
        expectedEntries = studentIds.length * componentIds.length;
      } else {
        expectedEntries = studentIds.length;
      }

      const entered = relevantScores.filter((s) => s.rawScore !== null && s.rawScore !== undefined);
      const absent = relevantScores.filter((s) => s.status === 'ABSENT');
      const excused = relevantScores.filter((s) => s.status === 'EXCUSED');
      const exempted = relevantScores.filter((s) => s.status === 'EXEMPTED');
      const notEntered = relevantScores.filter((s) => s.status === 'NOT_ENTERED' || s.rawScore === null || s.rawScore === undefined);

      const studentsWithMarks = [...new Set(entered.map((s) => s.studentId))];
      const studentsMissing = studentIds.filter((id) => !studentsWithMarks.includes(id) && !absent.some((s) => s.studentId === id) && !excused.some((s) => s.studentId === id) && !exempted.some((s) => s.studentId === id));

      return {
        assessmentId: assessment.id,
        assessmentName: assessment.name,
        assessmentCode: assessment.code,
        subjectId: assessment.subjectId,
        category: assessment.assessmentType?.category || 'CONTINUOUS_ASSESSMENT',
        categoryName: assessment.assessmentType?.name || '',
        status: assessment.status,
        totalMarks: assessment.totalMarks,
        componentCount: assessment.components.length,
        expectedEntries,
        enteredCount: entered.length,
        absentCount: absent.length,
        excusedCount: excused.length,
        exemptedCount: exempted.length,
        notEnteredCount: notEntered.length,
        completionPercent: expectedEntries > 0 ? Math.round((entered.length / expectedEntries) * 100) : 0,
        studentsWithMarks: studentsWithMarks.length,
        studentsMissingMarks: studentsMissing.length,
        isComplete: studentsMissing.length === 0 && notEntered.length === 0,
      };
    });

    const resultStatusCounts = {
      draft: subjectResults.filter((r) => r.status === 'DRAFT').length,
      calculated: subjectResults.filter((r) => r.status === 'CALCULATED').length,
      submitted: subjectResults.filter((r) => r.status === 'SUBMITTED').length,
      underReview: subjectResults.filter((r) => r.status === 'UNDER_REVIEW').length,
      approved: subjectResults.filter((r) => r.status === 'APPROVED').length,
      published: subjectResults.filter((r) => r.status === 'PUBLISHED').length,
      locked: subjectResults.filter((r) => r.status === 'LOCKED').length,
    };

    const studentsWithResults = new Set(subjectResults.map((r) => r.studentId));
    const studentsWithoutResults = studentIds.filter((id) => !studentsWithResults.has(id));
    const incompleteResults = subjectResults.filter((r) => r.isIncomplete);

    const overallStatusCounts = {
      draft: overallResults.filter((r) => r.status === 'DRAFT').length,
      calculated: overallResults.filter((r) => r.status === 'CALCULATED').length,
      submitted: overallResults.filter((r) => r.status === 'SUBMITTED').length,
      underReview: overallResults.filter((r) => r.status === 'UNDER_REVIEW').length,
      approved: overallResults.filter((r) => r.status === 'APPROVED').length,
      published: overallResults.filter((r) => r.status === 'PUBLISHED').length,
      locked: overallResults.filter((r) => r.status === 'LOCKED').length,
    };

    const canCalculate = assessmentCompletion.every((a) => a.isComplete) && studentsWithoutResults.length === 0;
    const canSubmit = subjectResults.some((r) => r.status === 'CALCULATED') && !subjectResults.some((r) => r.status === 'DRAFT');
    const canApprove = subjectResults.some((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW');
    const canPublish = subjectResults.some((r) => r.status === 'APPROVED') && !incompleteResults.length;

    const perSubjectSummary = subjectIds.map((subjectId) => {
      const subjectAssessments = assessmentCompletion.filter((a) => a.subjectId === subjectId);
      const subjectRows = subjectResults.filter((r) => r.subjectId === subjectId);
      const allComplete = subjectAssessments.every((a) => a.isComplete);
      const allProcessed = subjectRows.length === studentCount && subjectRows.every((r) => r.status !== 'DRAFT' && r.status !== 'CALCULATED');

      return {
        subjectId,
        assessmentCount: subjectAssessments.length,
        allAssessmentsComplete: allComplete,
        resultsCount: subjectRows.length,
        expectedResults: studentCount,
        allResultsCalculated: subjectRows.length === studentCount,
        allResultsApproved: allProcessed,
        incompleteCount: subjectRows.filter((r) => r.isIncomplete).length,
      };
    });

    return {
      classId,
      academicYearId,
      termId: termId ?? null,
      studentCount,
      subjectCount: subjectIds.length,
      assessmentCount: assessments.length,
      assessments: assessmentCompletion,
      perSubject: perSubjectSummary,
      subjectResultStatus: resultStatusCounts,
      overallResultStatus: overallStatusCounts,
      studentsWithoutResults: studentsWithoutResults.length,
      incompleteResults: incompleteResults.length,
      summary: {
        allAssessmentsComplete: assessmentCompletion.every((a) => a.isComplete),
        allStudentsHaveResults: studentsWithoutResults.length === 0,
        noIncompleteResults: incompleteResults.length === 0,
        canCalculate,
        canSubmit,
        canApprove,
        canPublish,
      },
    };
  }

  async validateImportResults(schoolId: string, dto: ValidateImportResultsDto) {
    const { academicYearId, termId, classId, rows } = dto;

    const [academicYear, cls, terms, subjects, students, enrollments] = await Promise.all([
      this.prisma.academicYear.findFirst({ where: { id: academicYearId, schoolId } }),
      this.prisma.class.findFirst({ where: { id: classId, schoolId } }),
      termId ? this.prisma.term.findMany({ where: { id: termId, academicYearId } }) : Promise.resolve([]),
      this.prisma.subject.findMany({ where: { schoolId } }),
      this.prisma.student.findMany({ where: { schoolId } }),
      this.prisma.enrollment.findMany({ where: { schoolId, classId, academicYearId } }),
    ]);

    if (!academicYear) throw new NotFoundException('Academic year not found.');
    if (!cls) throw new NotFoundException('Class not found.');

    const term = termId ? terms[0] : null;
    if (termId && !term) throw new NotFoundException('Term not found.');

    const subjectByCode = new Map(subjects.map((s) => [s.code?.toUpperCase(), s]));
    const subjectByName = new Map(subjects.map((s) => [s.name.toUpperCase(), s]));
    const studentByNumber = new Map(students.map((s) => [s.studentNumber?.toUpperCase(), s]));
    const enrollmentByStudent = new Map(enrollments.map((e) => [e.studentId, e]));

    const resolvedRows = rows.map((row, index) => {
      const errors: string[] = [];
      const warnings: string[] = [];

      const student = studentByNumber.get(row.studentIdentifier?.toUpperCase());
      if (!student) {
        errors.push(`Student "${row.studentIdentifier}" not found.`);
      }

      const subject = subjectByCode.get(row.subjectIdentifier?.toUpperCase()) || subjectByName.get(row.subjectIdentifier?.toUpperCase());
      if (!subject) {
        errors.push(`Subject "${row.subjectIdentifier}" not found.`);
      }

      const enrollment = student ? enrollmentByStudent.get(student.id) : null;
      if (student && !enrollment) {
        errors.push(`Student "${row.studentIdentifier}" is not enrolled in this class for this academic year.`);
      }

      const percentage = Number(row.percentage);
      if (isNaN(percentage) || percentage < 0 || percentage > 100) {
        errors.push('Percentage must be between 0 and 100.');
      }

      return {
        rowIndex: index,
        studentId: student?.id || null,
        subjectId: subject?.id || null,
        enrollmentId: enrollment?.id || null,
        percentage: isNaN(percentage) ? null : percentage,
        grade: row.grade || null,
        remark: row.remark || null,
        errors,
        warnings,
        isValid: errors.length === 0,
      };
    });

    const validCount = resolvedRows.filter((r) => r.isValid).length;
    const invalidCount = resolvedRows.length - validCount;

    return {
      academicYear: { id: academicYear.id, name: academicYear.name },
      term: term ? { id: term.id, name: term.name } : null,
      class: { id: cls.id, name: cls.name },
      rows: resolvedRows,
      summary: {
        total: rows.length,
        valid: validCount,
        invalid: invalidCount,
      },
    };
  }

  async importResults(schoolId: string, dto: ImportResultsDto, actorId: string) {
    const validation = await this.validateImportResults(schoolId, dto);
    const validRows = validation.rows.filter((r) => r.isValid);

    if (validRows.length === 0) {
      throw new BadRequestException('No valid rows to import.');
    }

    const resolved = await resolveGradingPolicy(this.prisma, schoolId, { classId: dto.classId });
    const bands = resolved.bands || [];

    const created: any[] = [];
    const skipped: any[] = [];

    for (const row of validRows) {
      const existing = await this.prisma.subjectResult.findFirst({
        where: {
          schoolId,
          enrollmentId: row.enrollmentId!,
          subjectId: row.subjectId!,
          academicYearId: dto.academicYearId,
          termId: dto.termId || null,
        },
      });

      if (existing) {
        skipped.push({ rowIndex: row.rowIndex, reason: 'Result already exists for this student/subject/term.' });
        continue;
      }

      const gradeResult = row.grade
        ? { grade: row.grade, gradePoint: null, remark: row.remark || null }
        : gradeForPercentage(bands, row.percentage!);

      const result = await this.prisma.subjectResult.create({
        data: {
          schoolId,
          academicYearId: dto.academicYearId,
          termId: dto.termId || null,
          enrollmentId: row.enrollmentId!,
          studentId: row.studentId!,
          subjectId: row.subjectId!,
          classId: dto.classId,
          weightedScore: row.percentage!,
          percentage: row.percentage!,
          grade: gradeResult.grade,
          gradePoint: gradeResult.gradePoint,
          remark: gradeResult.remark,
          gradingPolicyId: resolved.policyId || null,
          status: ResultStatus.DRAFT,
          calculationSnapshot: { importedAt: new Date().toISOString(), importedBy: actorId },
        },
      });

      created.push({ rowIndex: row.rowIndex, id: result.id });
    }

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'RESULT_IMPORT',
      module: 'Results',
      metadata: {
        academicYearId: dto.academicYearId,
        termId: dto.termId || null,
        classId: dto.classId,
        imported: created.length,
        skipped: skipped.length,
      },
    });

    return {
      imported: created.length,
      skipped: skipped.length,
      details: { created, skipped },
    };
  }
}
