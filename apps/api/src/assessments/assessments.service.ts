import { Injectable, ConflictException, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateAssessmentDto, UpdateAssessmentDto } from './dto/assessment.dto';
import { CreateAssessmentTypeDto, UpdateAssessmentTypeDto } from './dto/assessment-type.dto';
import { AssessmentStatus, Prisma, ScoreStatus } from '@prisma/client';
import { TeacherAccessService } from '../common/access/teacher-access.service';

const EDITABLE_STATUSES: AssessmentStatus[] = [
  AssessmentStatus.DRAFT,
  AssessmentStatus.SCHEDULED,
  AssessmentStatus.OPEN,
  AssessmentStatus.SUBMISSION_OPEN,
];

const MANAGER_TRANSITIONS: Record<AssessmentStatus, AssessmentStatus[]> = {
  DRAFT: [AssessmentStatus.SCHEDULED, AssessmentStatus.OPEN, AssessmentStatus.SUBMISSION_OPEN, AssessmentStatus.SUBMITTED, AssessmentStatus.CANCELLED],
  SCHEDULED: [AssessmentStatus.OPEN, AssessmentStatus.SUBMISSION_OPEN, AssessmentStatus.SUBMITTED, AssessmentStatus.CANCELLED],
  OPEN: [AssessmentStatus.SUBMISSION_OPEN, AssessmentStatus.SUBMITTED, AssessmentStatus.CANCELLED],
  SUBMISSION_OPEN: [AssessmentStatus.SUBMITTED, AssessmentStatus.OPEN, AssessmentStatus.CANCELLED],
  SUBMITTED: [AssessmentStatus.UNDER_REVIEW, AssessmentStatus.APPROVED, AssessmentStatus.SUBMISSION_OPEN, AssessmentStatus.DRAFT, AssessmentStatus.CANCELLED],
  UNDER_REVIEW: [AssessmentStatus.APPROVED, AssessmentStatus.SUBMISSION_OPEN, AssessmentStatus.DRAFT, AssessmentStatus.CANCELLED],
  APPROVED: [AssessmentStatus.PUBLISHED, AssessmentStatus.UNDER_REVIEW],
  PUBLISHED: [AssessmentStatus.LOCKED],
  LOCKED: [],
  CANCELLED: [],
};

const TEACHER_SUBMITTABLE_FROM: AssessmentStatus[] = [
  AssessmentStatus.DRAFT,
  AssessmentStatus.SCHEDULED,
  AssessmentStatus.OPEN,
  AssessmentStatus.SUBMISSION_OPEN,
];

@Injectable()
export class AssessmentsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private access: TeacherAccessService,
  ) {}

  private assertAssessmentAccess(
    scope: Awaited<ReturnType<TeacherAccessService['resolve']>>,
    assessment: { classId: string; sectionId?: string | null; subjectId: string },
  ) {
    this.access.assertCovers(
      scope,
      {
        classId: assessment.classId,
        sectionId: assessment.sectionId || undefined,
        subjectId: assessment.subjectId,
      },
      'You can only manage assessments for classes and subjects assigned to you.',
    );
  }

  // Assessment Types
  async createType(schoolId: string, dto: CreateAssessmentTypeDto, actorId: string) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.assessmentType.findFirst({
      where: { schoolId, code },
    });
    if (existing) throw new ConflictException('Assessment type code already exists');

    const type = await this.prisma.assessmentType.create({
      data: { ...dto, name: dto.name.trim(), code, schoolId },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ASSESSMENT_TYPE_CREATED',
      module: 'ASSESSMENTS',
      resourceId: type.id,
    });

    return type;
  }

  async findAllTypes(schoolId: string) {
    return this.prisma.assessmentType.findMany({
      where: { OR: [{ schoolId }, { schoolId: null }] },
      orderBy: { name: 'asc' },
    });
  }

  async updateType(
    schoolId: string,
    id: string,
    dto: UpdateAssessmentTypeDto,
    actorId: string,
  ) {
    const type = await this.prisma.assessmentType.findFirst({
      where: { id, schoolId },
    });
    if (!type) throw new NotFoundException('Assessment type not found in this school');

    const code = dto.code ? dto.code.trim().toUpperCase() : undefined;
    if (code && code !== type.code) {
      const duplicate = await this.prisma.assessmentType.findFirst({
        where: { schoolId, code, NOT: { id } },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException('Assessment type code already exists');
    }

    const updated = await this.prisma.assessmentType.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(code ? { code } : {}),
        ...(dto.category ? { category: dto.category } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ASSESSMENT_TYPE_UPDATED',
      module: 'ASSESSMENTS',
      resourceId: id,
      metadata: { code: updated.code },
    });

    return updated;
  }

  // Assessments
  async create(schoolId: string, dto: CreateAssessmentDto, actor: { id: string; roles?: string[] }) {
    const actorId = actor.id;
    const scope = await this.access.resolve(schoolId, actor);
    this.access.assertCovers(
      scope,
      { classId: dto.classId, sectionId: dto.sectionId || undefined, subjectId: dto.subjectId },
      'You can only create assessments for classes and subjects assigned to you.',
    );
    // Verify entities
    const [year, clazz, subject, assessmentType] = await Promise.all([
      this.prisma.academicYear.findFirst({ where: { id: dto.academicYearId, schoolId } }),
      this.prisma.class.findFirst({ where: { id: dto.classId, schoolId } }),
      this.prisma.subject.findFirst({ where: { id: dto.subjectId, schoolId } }),
      this.prisma.assessmentType.findFirst({ where: { id: dto.assessmentTypeId, schoolId } }),
    ]);

    if (!year) throw new NotFoundException('Academic year not found');
    if (!clazz) throw new NotFoundException('Class not found');
    if (!subject) throw new NotFoundException('Subject not found');
    if (!assessmentType) throw new BadRequestException('Select an assessment type from this school.');

    if (dto.termId) {
      const term = await this.prisma.term.findFirst({
        where: { id: dto.termId, academicYearId: dto.academicYearId },
        select: { id: true },
      });
      if (!term) throw new BadRequestException('Select a term that belongs to the academic year.');
    }
    if (dto.sectionId) {
      const section = await this.prisma.section.findFirst({
        where: { id: dto.sectionId, classId: dto.classId },
        select: { id: true },
      });
      if (!section) throw new BadRequestException('Select a section that belongs to the class.');
    }
    const classSubjectCount = await this.prisma.classSubject.count({
      where: { classId: dto.classId },
    });
    if (classSubjectCount > 0) {
      const offered = await this.prisma.classSubject.findFirst({
        where: { classId: dto.classId, subjectId: dto.subjectId },
        select: { id: true },
      });
      if (!offered) {
        throw new BadRequestException(
          'This subject is not offered in the selected class. Assign it under Classes → Subjects first.',
        );
      }
    }
    if (dto.startDate && dto.endDate && dto.startDate > dto.endDate) {
      throw new BadRequestException('The assessment end date must be after the start date.');
    }
    if (!Number.isFinite(dto.totalMarks) || dto.totalMarks <= 0) {
      throw new BadRequestException('Total marks must be greater than zero.');
    }

    const code = dto.code?.trim();
    const name = dto.name?.trim();
    if (!code || !name) {
      throw new BadRequestException('Assessment name and code are required.');
    }
    const duplicate = await this.prisma.assessment.findFirst({
      where: {
        schoolId,
        academicYearId: dto.academicYearId,
        code: { equals: code, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException(`An assessment with code "${code}" already exists for this academic year.`);
    }

    const assessment = await this.prisma.assessment.create({
      data: {
        ...dto,
        code,
        name,
        schoolId,
        createdBy: actorId,
        ...(dto.description ? { description: dto.description.trim() } : {}),
      },
      include: { assessmentType: true, class: true, section: true, subject: true },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ASSESSMENT_CREATED',
      module: 'ASSESSMENTS',
      resourceId: assessment.id,
      metadata: { name: assessment.name, code: assessment.code },
    });

    return assessment;
  }

  async findAll(schoolId: string, filters: any = {}, actor?: { id: string; roles?: string[] }) {
    const where: Prisma.AssessmentWhereInput = { schoolId };
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) {
        if (scope.assignments.length === 0) return [];
        where.AND = [
          {
            OR: scope.assignments.map((a) => ({
              classId: a.classId,
              subjectId: a.subjectId,
              OR: [{ sectionId: a.sectionId }, { sectionId: null }],
            })),
          },
        ];
      }
    }
    const stringFilters = [
      'academicYearId',
      'termId',
      'classId',
      'sectionId',
      'subjectId',
      'assessmentTypeId',
      'status',
    ] as const;
    for (const key of stringFilters) {
      const value = filters?.[key];
      if (typeof value === 'string' && value.trim()) {
        (where as any)[key] = value.trim();
      }
    }
    const search = typeof filters?.search === 'string' ? filters.search.trim() : '';
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
        { subject: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    return this.prisma.assessment.findMany({
      where,
      include: {
        assessmentType: true,
        class: true,
        section: true,
        subject: true,
        academicYear: true,
        term: true,
        _count: { select: { scores: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(schoolId: string, id: string, actor?: { id: string; roles?: string[] }) {
    const assessment = await this.prisma.assessment.findFirst({
      where: { id, schoolId },
      include: {
        assessmentType: true,
        class: true,
        section: true,
        subject: true,
        academicYear: true,
        term: true,
        components: true,
        scores: {
          include: { student: true }
        }
      },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      this.assertAssessmentAccess(scope, assessment);
    }
    return assessment;
  }

  async update(schoolId: string, id: string, dto: UpdateAssessmentDto, actor: { id: string; roles?: string[] }) {
    const actorId = actor.id;
    const assessment = await this.prisma.assessment.findFirst({ where: { id, schoolId } });
    if (!assessment) throw new NotFoundException('Assessment not found');

    const scope = await this.access.resolve(schoolId, actor);
    this.assertAssessmentAccess(scope, assessment);

    if (!EDITABLE_STATUSES.includes(assessment.status)) {
      throw new ForbiddenException(
        `This assessment is ${assessment.status} and can no longer be edited. Reopen it before making changes.`,
      );
    }

    if (!scope.unrestricted) {
      this.assertAssessmentAccess(scope, {
        classId: (dto as any).classId ?? assessment.classId,
        sectionId: (dto as any).sectionId ?? assessment.sectionId,
        subjectId: (dto as any).subjectId ?? assessment.subjectId,
      });
    }

    const code = dto.code?.trim();
    if (code && code.toLowerCase() !== assessment.code.toLowerCase()) {
      const duplicate = await this.prisma.assessment.findFirst({
        where: {
          schoolId,
          academicYearId: assessment.academicYearId,
          code: { equals: code, mode: 'insensitive' },
          NOT: { id },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException(
          `An assessment with code "${code}" already exists for this academic year.`,
        );
      }
    }

    if (dto.totalMarks !== undefined) {
      if (!Number.isFinite(dto.totalMarks) || dto.totalMarks <= 0) {
        throw new BadRequestException('Total marks must be greater than zero.');
      }
      if (dto.totalMarks !== assessment.totalMarks) {
        // Recorded scores store their own maximum and percentage, so changing
        // the total would silently invalidate every mark already entered.
        const scoreCount = await this.prisma.studentAssessmentScore.count({
          where: { assessmentId: id, schoolId },
        });
        if (scoreCount > 0) {
          throw new BadRequestException(
            `Total marks cannot be changed because ${scoreCount} score${
              scoreCount === 1 ? ' has' : 's have'
            } already been recorded. Create a new assessment instead.`,
          );
        }
      }
    }

    const updated = await this.prisma.assessment.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(code ? { code } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.totalMarks !== undefined ? { totalMarks: dto.totalMarks } : {}),
        ...(dto.weight !== undefined ? { weight: dto.weight } : {}),
      },
      include: {
        assessmentType: true,
        class: true,
        section: true,
        subject: true,
        academicYear: true,
        term: true,
        _count: { select: { scores: true } },
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ASSESSMENT_UPDATED',
      module: 'ASSESSMENTS',
      resourceId: id,
    });

    return updated;
  }

  async updateStatus(schoolId: string, id: string, status: AssessmentStatus, actor: { id: string; roles?: string[] }) {
    const actorId = actor.id;
    const assessment = await this.prisma.assessment.findFirst({ where: { id, schoolId } });
    if (!assessment) throw new NotFoundException('Assessment not found');

    if (!Object.values(AssessmentStatus).includes(status)) {
      throw new BadRequestException('Unknown assessment status.');
    }
    if (assessment.status === status) return assessment;

    const scope = await this.access.resolve(schoolId, actor);
    if (!scope.unrestricted) {
      this.assertAssessmentAccess(scope, assessment);
      if (status !== AssessmentStatus.SUBMITTED) {
        throw new ForbiddenException('Teachers can only submit assessments for review.');
      }
      if (!TEACHER_SUBMITTABLE_FROM.includes(assessment.status)) {
        throw new ForbiddenException(
          `This assessment is already ${assessment.status} and cannot be submitted again.`,
        );
      }
    } else {
      const allowed = MANAGER_TRANSITIONS[assessment.status] ?? [];
      if (!allowed.includes(status)) {
        throw new BadRequestException(
          `Cannot move an assessment from ${assessment.status} to ${status}.`,
        );
      }
    }

    const updated = await this.prisma.assessment.update({
      where: { id },
      data: { status },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: `ASSESSMENT_STATUS_${status}`,
      module: 'ASSESSMENTS',
      resourceId: id,
      metadata: { previousStatus: assessment.status, newStatus: status },
    });

    return updated;
  }
}
