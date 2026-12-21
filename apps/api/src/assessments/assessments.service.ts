import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateAssessmentDto,
  CreateAssessmentComponentDto,
  UpdateAssessmentDto,
} from './dto/assessment.dto';
import { CreateAssessmentTypeDto, UpdateAssessmentTypeDto } from './dto/assessment-type.dto';
import { AssessmentStatus, AssessmentCategory, Prisma } from '@prisma/client';
import { TeacherAccessService } from '../common/access/teacher-access.service';

const EDITABLE_STATUSES: AssessmentStatus[] = [
  AssessmentStatus.DRAFT,
  AssessmentStatus.SCHEDULED,
  AssessmentStatus.OPEN,
  AssessmentStatus.SUBMISSION_OPEN,
];

const MANAGER_TRANSITIONS: Record<AssessmentStatus, AssessmentStatus[]> = {
  DRAFT: [
    AssessmentStatus.SCHEDULED,
    AssessmentStatus.OPEN,
    AssessmentStatus.SUBMISSION_OPEN,
    AssessmentStatus.SUBMITTED,
    AssessmentStatus.CANCELLED,
  ],
  SCHEDULED: [
    AssessmentStatus.OPEN,
    AssessmentStatus.SUBMISSION_OPEN,
    AssessmentStatus.SUBMITTED,
    AssessmentStatus.CANCELLED,
  ],
  OPEN: [
    AssessmentStatus.SUBMISSION_OPEN,
    AssessmentStatus.SUBMITTED,
    AssessmentStatus.CANCELLED,
  ],
  SUBMISSION_OPEN: [
    AssessmentStatus.SUBMITTED,
    AssessmentStatus.OPEN,
    AssessmentStatus.CANCELLED,
  ],
  SUBMITTED: [
    AssessmentStatus.UNDER_REVIEW,
    AssessmentStatus.SUBMISSION_OPEN,
    AssessmentStatus.CANCELLED,
  ],
  UNDER_REVIEW: [AssessmentStatus.APPROVED, AssessmentStatus.SUBMISSION_OPEN],
  APPROVED: [AssessmentStatus.PUBLISHED],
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

const COMPLETE_SCORE_STATUSES = new Set(['ABSENT', 'EXCUSED', 'EXEMPTED']);

@Injectable()
export class AssessmentsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private access: TeacherAccessService,
  ) {}

  private assertAssessmentAccess(
    scope: Awaited<ReturnType<TeacherAccessService['resolve']>>,
    assessment: {
      classId: string;
      sectionId?: string | null;
      subjectId: string;
      academicYearId?: string | null;
      termId?: string | null;
    },
  ) {
    this.access.assertCovers(
      scope,
      {
        classId: assessment.classId,
        sectionId: assessment.sectionId || undefined,
        subjectId: assessment.subjectId,
        academicYearId: assessment.academicYearId || undefined,
        termId: assessment.termId || undefined,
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

  private normaliseComponents(components: CreateAssessmentComponentDto[] = []) {
    const seen = new Set<string>();
    return components.map((component, index) => {
      const code = String(component.code || '').trim().toUpperCase();
      const name = String(component.name || '').trim();
      if (!code || !name) {
        throw new BadRequestException('Every assessment component needs a name and code.');
      }
      if (seen.has(code)) {
        throw new BadRequestException(`Assessment component code "${code}" appears more than once.`);
      }
      seen.add(code);
      const maximumScore = Number(component.maximumScore);
      if (!Number.isFinite(maximumScore) || maximumScore <= 0) {
        throw new BadRequestException(`Component "${name}" needs a maximum score above zero.`);
      }
      const weight = component.weight === undefined ? 1 : Number(component.weight);
      if (!Number.isFinite(weight) || weight <= 0) {
        throw new BadRequestException(`Component "${name}" weight must be greater than zero.`);
      }
      return {
        name,
        code,
        maximumScore,
        weight,
        compulsory: component.compulsory !== false,
        sequence: component.sequence ?? index,
      };
    });
  }

  // Assessments
  async create(schoolId: string, dto: CreateAssessmentDto, actor: { id: string; roles?: string[] }) {
    const actorId = actor.id;
    const scope = await this.access.resolve(schoolId, actor);
    this.access.assertCovers(
      scope,
      {
        classId: dto.classId,
        sectionId: dto.sectionId || undefined,
        subjectId: dto.subjectId,
        academicYearId: dto.academicYearId,
        termId: dto.termId || undefined,
      },
      'You can only create assessments for classes and subjects assigned to you.',
    );
    // A new assessment may only start in an editable workflow state. Creating
    // it straight as SUBMITTED/APPROVED/PUBLISHED/LOCKED would bypass the mark
    // completion gate and the submit → review → approve → publish workflow.
    const requestedStatus = dto.status || AssessmentStatus.DRAFT;
    if (requestedStatus !== AssessmentStatus.DRAFT) {
      if (!scope.unrestricted) {
        throw new ForbiddenException('Teachers can only create draft assessments.');
      }
      if (!EDITABLE_STATUSES.includes(requestedStatus)) {
        throw new BadRequestException(
          `New assessments must start in draft or an open status, not ${requestedStatus}.`,
        );
      }
    }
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

    if (dto.assessmentStructureId) {
      const structure = await this.prisma.assessmentStructure.findFirst({
        where: { id: dto.assessmentStructureId, schoolId },
        select: { id: true },
      });
      if (!structure) {
        throw new BadRequestException('Select an assessment structure from this school.');
      }
    }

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
    if (dto.weight !== undefined && (!Number.isFinite(dto.weight) || dto.weight <= 0)) {
      throw new BadRequestException('Assessment weight must be greater than zero.');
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

    const components = this.normaliseComponents(dto.components || []);
    const { components: _components, ...assessmentData } = dto;

    const assessment = await this.prisma.assessment.create({
      data: {
        ...assessmentData,
        code,
        name,
        schoolId,
        createdBy: actorId,
        status: requestedStatus,
        ...(dto.description ? { description: dto.description.trim() } : {}),
        ...(components.length
          ? { components: { create: components } }
          : {}),
      } as any,
      include: {
        assessmentType: true,
        class: true,
        section: true,
        subject: true,
        components: { orderBy: { sequence: 'asc' } },
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ASSESSMENT_CREATED',
      module: 'ASSESSMENTS',
      resourceId: assessment.id,
      metadata: {
        name: assessment.name,
        code: assessment.code,
        components: components.length,
        weight: assessment.weight,
      },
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
            OR: scope.assignments.map((a) => {
              const clause: any = {
                classId: a.classId,
                subjectId: a.subjectId,
                academicYearId: a.academicYearId,
                OR: [{ sectionId: a.sectionId }, { sectionId: null }],
              };
              if (a.termId) {
                clause.AND = [{ OR: [{ termId: a.termId }, { termId: null }] }];
              }
              return clause;
            }),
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
      'assessmentStructureId',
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
        components: { orderBy: { sequence: 'asc' } },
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
        components: { orderBy: { sequence: 'asc' } },
        scores: { include: { student: true, component: true } },
      },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      this.assertAssessmentAccess(scope, assessment);
    }
    return assessment;
  }

  /**
   * Completion is evaluated per eligible student and per assessment component
   * (or the single root score when no components are defined). A component is
   * complete only when a mark or an explicit absent/excused/exempted status is
   * recorded; missing marks are never assumed to be zero.
   */
  async getCompletionStatus(schoolId: string, id: string, actor?: { id: string; roles?: string[] }) {
    const assessment = await this.prisma.assessment.findFirst({
      where: { id, schoolId },
      include: {
        components: { orderBy: { sequence: 'asc' } },
        class: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true } },
      },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');
    let allowedSectionIds: string[] | null = null;
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      this.assertAssessmentAccess(scope, assessment);
      if (!scope.unrestricted && !assessment.sectionId) {
        allowedSectionIds = scope.assignments
          .filter(
            (a) =>
              a.classId === assessment.classId &&
              a.subjectId === assessment.subjectId &&
              a.academicYearId === assessment.academicYearId &&
              (!assessment.termId || a.termId === null || a.termId === assessment.termId),
          )
          .map((a) => a.sectionId);
      }
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        schoolId,
        academicYearId: assessment.academicYearId,
        classId: assessment.classId,
        ...(assessment.sectionId
          ? { sectionId: assessment.sectionId }
          : allowedSectionIds
            ? { sectionId: { in: allowedSectionIds } }
            : {}),
        status: 'ACTIVE',
      },
      include: { student: true },
      orderBy: { student: { lastName: 'asc' } },
    });
    const scores = await this.prisma.studentAssessmentScore.findMany({
      where: { schoolId, assessmentId: id },
      include: { component: true },
    });

    const components = assessment.components?.length
      ? assessment.components
      : [null];
    const scoreIndex = new Map<string, any>();
    for (const score of scores) {
      scoreIndex.set(`${score.studentId}:${score.assessmentComponentId || 'root'}`, score);
    }

    const missing: Array<{
      studentId: string;
      studentName: string;
      componentId: string | null;
      componentCode: string | null;
      reason: string;
    }> = [];
    let expected = 0;
    let entered = 0;

    for (const enrollment of enrollments) {
      const studentName =
        [enrollment.student?.firstName, enrollment.student?.lastName].filter(Boolean).join(' ') ||
        enrollment.studentId;
      for (const component of components) {
        expected += 1;
        const key = `${enrollment.studentId}:${component?.id || 'root'}`;
        const score = scoreIndex.get(key);
        const hasMark = score && score.rawScore !== null && score.rawScore !== undefined;
        const explicitStatus = score && COMPLETE_SCORE_STATUSES.has(String(score.status));
        if (score && score.status !== 'NOT_ENTERED' && score.status !== 'REJECTED' && (hasMark || explicitStatus)) {
          entered += 1;
        } else {
          missing.push({
            studentId: enrollment.studentId,
            studentName,
            componentId: component?.id || null,
            componentCode: component?.code || null,
            reason: !score
              ? 'NOT_ENTERED'
              : score.status === 'NOT_ENTERED'
                ? 'NOT_ENTERED'
                : score.status === 'REJECTED'
                  ? 'REJECTED'
                  : 'MISSING_MARK',
          });
        }
      }
    }

    const total = expected;
    const percentage = total > 0 ? Math.round((entered / total) * 1000) / 10 : 0;
    return {
      assessmentId: id,
      status: assessment.status,
      eligibility: {
        students: enrollments.length,
        components: assessment.components?.length || 0,
        expectedEntries: total,
        enteredEntries: entered,
        missingEntries: missing.length,
        percentage,
      },
      isComplete: total > 0 && missing.length === 0,
      hasEligibleStudents: enrollments.length > 0,
      missing: missing.slice(0, 500),
    };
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
    if (dto.weight !== undefined && (!Number.isFinite(dto.weight) || dto.weight <= 0)) {
      throw new BadRequestException('Assessment weight must be greater than zero.');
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
        components: { orderBy: { sequence: 'asc' } },
        _count: { select: { scores: true } },
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ASSESSMENT_UPDATED',
      module: 'ASSESSMENTS',
      resourceId: id,
      metadata: {
        changedFields: Object.keys(dto).filter((key) => (dto as any)[key] !== undefined),
      },
    });

    return updated;
  }

  private workflowActionFor(previous: AssessmentStatus, next: AssessmentStatus, reason?: string) {
    if (next === AssessmentStatus.SUBMITTED) return 'ASSESSMENT_SUBMITTED';
    if (next === AssessmentStatus.UNDER_REVIEW) return 'ASSESSMENT_REVIEW_STARTED';
    if (next === AssessmentStatus.APPROVED) return 'ASSESSMENT_APPROVED';
    if (
      next === AssessmentStatus.SUBMISSION_OPEN &&
      ([AssessmentStatus.SUBMITTED, AssessmentStatus.UNDER_REVIEW] as AssessmentStatus[]).includes(previous) &&
      reason
    ) {
      return 'ASSESSMENT_REJECTED';
    }
    if (next === AssessmentStatus.PUBLISHED) return 'ASSESSMENT_PUBLISHED';
    if (next === AssessmentStatus.LOCKED) return 'ASSESSMENT_LOCKED';
    if (next === AssessmentStatus.CANCELLED) return 'ASSESSMENT_CANCELLED';
    return `ASSESSMENT_STATUS_${next}`;
  }

  async updateStatus(
    schoolId: string,
    id: string,
    status: AssessmentStatus,
    actor: { id: string; roles?: string[] },
    reason?: string,
  ) {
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

    if (
      status === AssessmentStatus.SUBMISSION_OPEN &&
      ([AssessmentStatus.SUBMITTED, AssessmentStatus.UNDER_REVIEW] as AssessmentStatus[]).includes(assessment.status)
    ) {
      if (!reason || reason.trim().length < 3) {
        throw new BadRequestException('A rejection/return reason of at least 3 characters is required.');
      }
    }

    const needsCompletion = ([AssessmentStatus.SUBMITTED, AssessmentStatus.APPROVED, AssessmentStatus.PUBLISHED] as AssessmentStatus[]).includes(status);
    if (needsCompletion) {
      const completion = await this.getCompletionStatus(schoolId, id);
      if (!completion.hasEligibleStudents) {
        throw new BadRequestException('No active students are enrolled for this assessment.');
      }
      if (!completion.isComplete) {
        throw new BadRequestException(
          `Cannot ${status.toLowerCase()} this assessment: ${completion.eligibility.missingEntries} score entr${
            completion.eligibility.missingEntries === 1 ? 'y is' : 'ies are'
          } still missing.`,
        );
      }
    }

    const now = new Date();
    const data: any = { status };
    if (status === AssessmentStatus.SUBMITTED) {
      data.submittedById = actorId;
      data.submittedAt = now;
      data.returnedReason = null;
      data.reviewNotes = null;
    } else if (status === AssessmentStatus.UNDER_REVIEW) {
      data.reviewedById = actorId;
      data.reviewedAt = now;
    } else if (status === AssessmentStatus.APPROVED) {
      data.approvedById = actorId;
      data.approvedAt = now;
      data.reviewedById = assessment.reviewedById || actorId;
      data.reviewedAt = assessment.reviewedAt || now;
      data.returnedReason = null;
    } else if (
      status === AssessmentStatus.SUBMISSION_OPEN &&
      ([AssessmentStatus.SUBMITTED, AssessmentStatus.UNDER_REVIEW] as AssessmentStatus[]).includes(assessment.status)
    ) {
      data.returnedReason = reason!.trim();
      data.reviewedById = actorId;
      data.reviewedAt = now;
      data.reviewNotes = null;
    } else if (status === AssessmentStatus.PUBLISHED) {
      data.publishedAt = now;
    }

    const updated = await this.prisma.assessment.update({
      where: { id },
      data,
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: this.workflowActionFor(assessment.status, status, reason),
      module: 'ASSESSMENTS',
      resourceId: id,
      metadata: {
        previousStatus: assessment.status,
        newStatus: status,
        reason: reason?.trim() || null,
        submittedById: updated.submittedById || null,
        reviewedById: updated.reviewedById || null,
        approvedById: updated.approvedById || null,
      },
    });

    return updated;
  }

  submit(schoolId: string, id: string, actor: { id: string; roles?: string[] }) {
    return this.updateStatus(schoolId, id, AssessmentStatus.SUBMITTED, actor);
  }

  review(schoolId: string, id: string, actor: { id: string; roles?: string[] }) {
    return this.updateStatus(schoolId, id, AssessmentStatus.UNDER_REVIEW, actor);
  }

  approve(schoolId: string, id: string, actor: { id: string; roles?: string[] }) {
    return this.updateStatus(schoolId, id, AssessmentStatus.APPROVED, actor);
  }

  reject(schoolId: string, id: string, reason: string, actor: { id: string; roles?: string[] }) {
    if (!reason || reason.trim().length < 3) {
      throw new BadRequestException('A rejection/return reason of at least 3 characters is required.');
    }
    return this.updateStatus(schoolId, id, AssessmentStatus.SUBMISSION_OPEN, actor, reason);
  }

  publish(schoolId: string, id: string, actor: { id: string; roles?: string[] }) {
    return this.updateStatus(schoolId, id, AssessmentStatus.PUBLISHED, actor);
  }

  /**
   * CA Compilation: Returns all continuous assessment data for a class/subject/term
   * Shows per-student performance across all CA assessments with completion tracking
   */
  async getCaCompilation(
    schoolId: string,
    filters: {
      academicYearId: string;
      termId?: string;
      classId: string;
      sectionId?: string;
      subjectId: string;
    },
    actor?: { id: string; roles?: string[] },
  ) {
    // Verify academic entities exist
    const [year, cls, subject] = await Promise.all([
      this.prisma.academicYear.findFirst({ where: { id: filters.academicYearId, schoolId } }),
      this.prisma.class.findFirst({ where: { id: filters.classId, schoolId } }),
      this.prisma.subject.findFirst({ where: { id: filters.subjectId, schoolId } }),
    ]);
    if (!year) throw new NotFoundException('Academic year not found');
    if (!cls) throw new NotFoundException('Class not found');
    if (!subject) throw new NotFoundException('Subject not found');

    if (filters.termId) {
      const term = await this.prisma.term.findFirst({
        where: { id: filters.termId, academicYearId: filters.academicYearId },
      });
      if (!term) throw new NotFoundException('Term not found');
    }

    // Check teacher access if actor is a teacher
    let allowedSectionIds: string[] | null = null;
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) {
        this.access.assertCovers(
          scope,
          {
            classId: filters.classId,
            sectionId: filters.sectionId,
            subjectId: filters.subjectId,
            academicYearId: filters.academicYearId,
            termId: filters.termId,
          },
          'You can only view CA compilation for classes and subjects assigned to you.',
        );
        allowedSectionIds = [
          ...new Set(
            scope.assignments
              .filter(
                (a) =>
                  a.classId === filters.classId &&
                  a.subjectId === filters.subjectId &&
                  a.academicYearId === filters.academicYearId &&
                  (!filters.termId || a.termId === null || a.termId === filters.termId),
              )
              .map((a) => a.sectionId),
          ),
        ];
        if (!filters.sectionId && allowedSectionIds.length === 0) {
          return {
            academicYear: { id: year.id, name: year.name },
            term: filters.termId ? { id: filters.termId } : null,
            class: { id: cls.id, name: cls.name },
            section: null,
            subject: { id: subject.id, name: subject.name, code: subject.code },
            assessments: [],
            students: [],
            summary: {
              totalAssessments: 0,
              totalStudents: 0,
              studentsWithCompleteCA: 0,
              studentsWithPartialCA: 0,
              studentsWithNoCA: 0,
              completionRate: 0,
            },
          };
        }
      }
    }

    // CA assessment categories (non-exam)
    const CA_CATEGORIES: AssessmentCategory[] = [
      'QUIZ',
      'CLASS_TEST',
      'ASSIGNMENT',
      'PROJECT',
      'PRACTICAL',
      'ORAL',
      'MIDTERM',
      'CONTINUOUS_ASSESSMENT',
      'COURSEWORK',
      'OTHER',
    ];

    // Load all CA assessments for this class/subject/term
    // Only include assessments that have been published - the result engine
    // uses the same filter, so the CA view stays consistent with final results.
    const assessments = await this.prisma.assessment.findMany({
      where: {
        schoolId,
        academicYearId: filters.academicYearId,
        classId: filters.classId,
        sectionId: filters.sectionId || null,
        subjectId: filters.subjectId,
        status: 'PUBLISHED',
        ...(filters.termId ? { termId: filters.termId } : {}),
        assessmentType: {
          category: { in: CA_CATEGORIES },
        },
      },
      include: {
        assessmentType: true,
        components: { orderBy: { sequence: 'asc' } },
      },
      orderBy: [{ startDate: 'asc' }, { name: 'asc' }],
    });

    // Load enrolled students
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        schoolId,
        academicYearId: filters.academicYearId,
        classId: filters.classId,
        ...(filters.sectionId
          ? { sectionId: filters.sectionId }
          : allowedSectionIds
            ? { sectionId: { in: allowedSectionIds } }
            : {}),
        status: 'ACTIVE',
      },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
          },
        },
      },
      orderBy: { student: { lastName: 'asc' } },
    });

    // Load all scores for these assessments
    const assessmentIds = assessments.map((a) => a.id);
    const scores = await this.prisma.studentAssessmentScore.findMany({
      where: {
        schoolId,
        assessmentId: { in: assessmentIds },
      },
      include: {
        component: { select: { id: true, name: true, code: true, maximumScore: true } },
      },
    });

    // Build per-student CA compilation
    const studentCompilations = enrollments.map((enrollment) => {
      const student = enrollment.student;
      const studentScores = scores.filter((s) => s.studentId === student.id);

      // Build assessment breakdown for this student
      const assessmentBreakdown = assessments.map((assessment) => {
        const assessmentScores = studentScores.filter((s) => s.assessmentId === assessment.id);

        // Calculate total score for this assessment
        let totalRawScore = 0;
        let totalMaximumScore = 0;
        let hasScores = false;
        let status: 'COMPLETED' | 'PARTIAL' | 'MISSING' | 'ABSENT' | 'EXCUSED' | 'EXEMPTED' = 'MISSING';

        if (assessment.components.length > 0) {
          // Assessment has components - use priority-based status resolution
          // instead of last-write-wins so mixed component statuses are deterministic.
          const STATUS_PRIORITY: Record<string, number> = {
            ABSENT: 4,
            EXCUSED: 3,
            EXEMPTED: 2,
            COMPLETED: 1,
            PARTIAL: 0,
            MISSING: -1,
          };
          let highestPriority = STATUS_PRIORITY['MISSING'];

          for (const component of assessment.components) {
            const componentScore = assessmentScores.find((s) => s.assessmentComponentId === component.id);
            if (componentScore) {
              if (componentScore.status === 'ABSENT') {
                if (STATUS_PRIORITY['ABSENT'] > highestPriority) {
                  status = 'ABSENT';
                  highestPriority = STATUS_PRIORITY['ABSENT'];
                }
              } else if (componentScore.status === 'EXCUSED') {
                if (STATUS_PRIORITY['EXCUSED'] > highestPriority) {
                  status = 'EXCUSED';
                  highestPriority = STATUS_PRIORITY['EXCUSED'];
                }
              } else if (componentScore.status === 'EXEMPTED') {
                if (STATUS_PRIORITY['EXEMPTED'] > highestPriority) {
                  status = 'EXEMPTED';
                  highestPriority = STATUS_PRIORITY['EXEMPTED'];
                }
              } else if (componentScore.rawScore !== null) {
                totalRawScore += componentScore.rawScore;
                totalMaximumScore += componentScore.maximumScore;
                hasScores = true;
                if (STATUS_PRIORITY['COMPLETED'] > highestPriority) {
                  status = 'COMPLETED';
                  highestPriority = STATUS_PRIORITY['COMPLETED'];
                }
              }
            }
          }
          if (hasScores && status === 'MISSING') status = 'PARTIAL';
        } else {
          // Assessment has no components - use overall score
          const overallScore = assessmentScores.find((s) => !s.assessmentComponentId);
          if (overallScore) {
            if (overallScore.status === 'ABSENT') {
              status = 'ABSENT';
            } else if (overallScore.status === 'EXCUSED') {
              status = 'EXCUSED';
            } else if (overallScore.status === 'EXEMPTED') {
              status = 'EXEMPTED';
            } else if (overallScore.rawScore !== null) {
              totalRawScore = overallScore.rawScore;
              totalMaximumScore = overallScore.maximumScore;
              hasScores = true;
              status = 'COMPLETED';
            }
          }
        }

        return {
          assessmentId: assessment.id,
          assessmentName: assessment.name,
          assessmentCode: assessment.code,
          typeName: assessment.assessmentType.name,
          category: assessment.assessmentType.category,
          totalMarks: assessment.totalMarks,
          weight: assessment.weight,
          status: assessment.status,
          studentStatus: status,
          rawScore: hasScores ? totalRawScore : null,
          maximumScore: totalMaximumScore || assessment.totalMarks,
          percentage:
            hasScores && totalMaximumScore > 0
              ? Math.round((totalRawScore / totalMaximumScore) * 10000) / 100
              : null,
        };
      });

      // Calculate cumulative CA score
      const completedAssessments = assessmentBreakdown.filter((a) => a.studentStatus === 'COMPLETED');
      const missingAssessments = assessmentBreakdown.filter((a) => a.studentStatus === 'MISSING');
      const absentAssessments = assessmentBreakdown.filter((a) => a.studentStatus === 'ABSENT');
      const excusedAssessments = assessmentBreakdown.filter((a) => a.studentStatus === 'EXCUSED');
      const exemptedAssessments = assessmentBreakdown.filter((a) => a.studentStatus === 'EXEMPTED');

      // Calculate weighted CA score from assessments with a numeric mark.
      // ABSENT/EXCUSED/EXEMPTED assessments are explicitly resolved but are not
      // treated as zero here; the grading policy decides their effect when the
      // final result is calculated.
      let weightedScore = 0;
      let totalWeight = 0;
      for (const a of completedAssessments) {
        if (a.percentage !== null) {
          weightedScore += a.percentage * (a.weight || 1);
          totalWeight += a.weight || 1;
        }
      }

      const caPercentage = totalWeight > 0 ? Math.round((weightedScore / totalWeight) * 100) / 100 : null;
      const totalRawScore = completedAssessments.reduce((sum, a) => sum + (a.rawScore || 0), 0);
      const totalMaximumScore = completedAssessments.reduce((sum, a) => sum + a.maximumScore, 0);

      // An assessment counts as resolved when it has a mark OR an explicit
      // ABSENT/EXCUSED/EXEMPTED status. MISSING/PARTIAL entries still leave the
      // student's CA compilation incomplete.
      const resolvedAssessments = assessmentBreakdown.filter(
        (a) => a.studentStatus !== 'MISSING' && a.studentStatus !== 'PARTIAL',
      );
      let completionStatus: 'COMPLETE' | 'INCOMPLETE' | 'NOT_STARTED' = 'NOT_STARTED';
      if (assessmentBreakdown.length > 0 && resolvedAssessments.length === assessmentBreakdown.length) {
        completionStatus = 'COMPLETE';
      } else if (resolvedAssessments.length > 0) {
        completionStatus = 'INCOMPLETE';
      }

      return {
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`,
        studentNumber: student.admissionNumber || null,
        enrollmentId: enrollment.id,
        assessments: assessmentBreakdown,
        summary: {
          totalAssessments: assessmentBreakdown.length,
          completed: completedAssessments.length,
          missing: missingAssessments.length,
          absent: absentAssessments.length,
          excused: excusedAssessments.length,
          exempted: exemptedAssessments.length,
          totalRawScore,
          totalMaximumScore,
          caPercentage,
          completionStatus,
        },
      };
    });

    // Overall summary
    const totalStudents = enrollments.length;
    const studentsWithCompleteCA = studentCompilations.filter((s) => s.summary.completionStatus === 'COMPLETE').length;
    const studentsWithPartialCA = studentCompilations.filter((s) => s.summary.completionStatus === 'INCOMPLETE').length;
    const studentsWithNoCA = studentCompilations.filter((s) => s.summary.completionStatus === 'NOT_STARTED').length;

    return {
      academicYear: { id: year.id, name: year.name },
      term: filters.termId ? { id: filters.termId } : null,
      class: { id: cls.id, name: cls.name },
      section: filters.sectionId ? { id: filters.sectionId } : null,
      subject: { id: subject.id, name: subject.name, code: subject.code },
      assessments: assessments.map((a) => ({
        id: a.id,
        name: a.name,
        code: a.code,
        typeName: a.assessmentType.name,
        category: a.assessmentType.category,
        totalMarks: a.totalMarks,
        weight: a.weight,
        status: a.status,
        componentCount: a.components.length,
      })),
      students: studentCompilations,
      summary: {
        totalAssessments: assessments.length,
        totalStudents,
        studentsWithCompleteCA,
        studentsWithPartialCA,
        studentsWithNoCA,
        completionRate:
          totalStudents > 0
            ? Math.round((studentsWithCompleteCA / totalStudents) * 10000) / 100
            : 0,
      },
    };
  }
}
