import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BulkEnterScoresDto, EnterScoreDto, ImportScoresDto } from './dto/score.dto';
import { AssessmentStatus, ScoreStatus } from '@prisma/client';
import { TeacherAccessService, TeacherScope } from '../common/access/teacher-access.service';

const EDITABLE_STATUSES: AssessmentStatus[] = [
  AssessmentStatus.DRAFT,
  AssessmentStatus.SCHEDULED,
  AssessmentStatus.OPEN,
  AssessmentStatus.SUBMISSION_OPEN,
];

const ALLOWED_ENTRY_STATUSES = new Set<string>([
  ScoreStatus.NOT_ENTERED,
  ScoreStatus.ABSENT,
  ScoreStatus.EXCUSED,
  ScoreStatus.EXEMPTED,
  ScoreStatus.DRAFT,
  ScoreStatus.SUBMITTED,
  ScoreStatus.VALIDATED,
]);

const NO_MARK_STATUSES = new Set<string>([
  ScoreStatus.ABSENT,
  ScoreStatus.EXCUSED,
  ScoreStatus.EXEMPTED,
]);

@Injectable()
export class ScoresService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private access: TeacherAccessService,
  ) {}

  private assertAssessmentAccess(
    scope: TeacherScope,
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
      'You can only manage scores for classes and subjects assigned to you.',
    );
  }

  private sectionFilter(scope: TeacherScope, assessment: { sectionId?: string | null }) {
    if (assessment.sectionId) return assessment.sectionId;
    if (!scope.unrestricted) return { in: scope.sectionIds };
    return undefined;
  }

  async getEligibleStudents(schoolId: string, assessmentId: string, actor?: { id: string; roles?: string[] }) {
    const assessment = await this.prisma.assessment.findFirst({
      where: { id: assessmentId, schoolId },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');

    const scope = actor
      ? await this.access.resolve(schoolId, actor)
      : await this.access.resolve(schoolId, { id: '' });
    if (!scope.unrestricted) this.assertAssessmentAccess(scope, assessment);

    return this.prisma.enrollment.findMany({
      where: {
        schoolId,
        academicYearId: assessment.academicYearId,
        classId: assessment.classId,
        sectionId: this.sectionFilter(scope, assessment),
        status: 'ACTIVE',
      },
      include: {
        student: true,
      },
      orderBy: { student: { lastName: 'asc' } },
    });
  }

  async getScores(schoolId: string, assessmentId: string, actor?: { id: string; roles?: string[] }) {
    const assessment = await this.prisma.assessment.findFirst({
      where: { id: assessmentId, schoolId },
      include: {
        assessmentType: true,
        class: true,
        section: true,
        subject: true,
        term: true,
        academicYear: true,
        components: { orderBy: { sequence: 'asc' } },
      },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');

    const scope = actor
      ? await this.access.resolve(schoolId, actor)
      : await this.access.resolve(schoolId, { id: '' });
    if (!scope.unrestricted) this.assertAssessmentAccess(scope, assessment);

    const enrollmentWhere: any = {
      schoolId,
      academicYearId: assessment.academicYearId,
      classId: assessment.classId,
      ...(assessment.sectionId ? { sectionId: assessment.sectionId } : {}),
      status: 'ACTIVE',
    };
    if (!scope.unrestricted && !assessment.sectionId) {
      enrollmentWhere.sectionId = { in: scope.sectionIds };
    }

    const [scores, eligible] = await Promise.all([
      this.prisma.studentAssessmentScore.findMany({
        where: { assessmentId, schoolId },
        include: { student: true, component: true },
        orderBy: [{ student: { lastName: 'asc' } }, { assessmentComponentId: 'asc' }],
      }),
      this.prisma.enrollment.findMany({
        where: enrollmentWhere,
        include: { student: true },
        orderBy: { student: { lastName: 'asc' } },
      }),
    ]);

    const allowedStudentIds = new Set(eligible.map((enrollment: any) => enrollment.studentId));
    const visibleScores = scope.unrestricted
      ? scores
      : scores.filter((score: any) => allowedStudentIds.has(score.studentId));
    const components = assessment.components || [];
    const expectedEntries = eligible.length * Math.max(1, components.length);
    const enteredEntries = visibleScores.filter(
      (score: any) =>
        score.status !== ScoreStatus.NOT_ENTERED &&
        score.status !== ScoreStatus.REJECTED &&
        (score.rawScore !== null || NO_MARK_STATUSES.has(String(score.status))),
    ).length;

    return {
      assessment,
      scores: visibleScores.map((score: any) => ({
        id: score.id,
        studentId: score.studentId,
        assessmentComponentId: score.assessmentComponentId,
        component: score.component
          ? {
              id: score.component.id,
              code: score.component.code,
              name: score.component.name,
              maximumScore: score.component.maximumScore,
              weight: score.component.weight,
            }
          : null,
        rawScore: score.rawScore,
        maximumScore: score.maximumScore,
        percentage: score.percentage,
        status: score.status,
        remarks: score.remarks,
        student: score.student,
      })),
      components,
      students: eligible.map((enrollment: any) => ({
        enrollmentId: enrollment.id,
        studentId: enrollment.studentId,
        sectionId: enrollment.sectionId,
        student: enrollment.student,
      })),
      completion: {
        eligibleStudents: eligible.length,
        expectedEntries,
        enteredEntries,
        missingEntries: Math.max(0, expectedEntries - enteredEntries),
        isComplete: expectedEntries > 0 && enteredEntries >= expectedEntries,
      },
    };
  }

  private validateEntry(
    dto: EnterScoreDto,
    assessment: any,
    components: any[],
  ): {
    componentId: string | null;
    maximumScore: number;
    rawScore: number | null;
    percentage: number | null;
    status: string;
    remarks: string | null;
  } {
    if (!dto?.studentId) {
      throw new BadRequestException('Every score entry needs a studentId.');
    }

    let component: any = null;
    const wantedComponentId = dto.assessmentComponentId || null;
    const wantedComponentCode = dto.componentCode
      ? String(dto.componentCode).trim().toUpperCase()
      : null;
    if (wantedComponentId || wantedComponentCode) {
      component =
        (wantedComponentId
          ? components.find((candidate) => candidate.id === wantedComponentId)
          : null) ||
        (wantedComponentCode
          ? components.find(
              (candidate) => String(candidate.code).toUpperCase() === wantedComponentCode,
            )
          : null) ||
        null;
      if (!component) {
        throw new BadRequestException(
          `Assessment component ${wantedComponentCode || wantedComponentId} does not belong to this assessment.`,
        );
      }
    }
    if (components.length > 0 && !component) {
      throw new BadRequestException(
        `Select an assessment component for student ${dto.studentId}. This assessment is marked by component.`,
      );
    }

    const maximumScore = Number(component?.maximumScore ?? assessment.totalMarks);
    if (!Number.isFinite(maximumScore) || maximumScore <= 0) {
      throw new BadRequestException('The maximum score for this assessment is invalid.');
    }

    const rawStatus = dto.status ? String(dto.status).toUpperCase() : undefined;
    if (rawStatus && !ALLOWED_ENTRY_STATUSES.has(rawStatus)) {
      throw new BadRequestException(
        `Score status ${rawStatus} cannot be set directly while entering marks.`,
      );
    }

    const hasScore = dto.rawScore !== undefined && dto.rawScore !== null;
    if (hasScore) {
      const rawScore = Number(dto.rawScore);
      if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > maximumScore) {
        throw new BadRequestException(
          `Score for student ${dto.studentId} must be between 0 and ${maximumScore}.`,
        );
      }
      if (rawStatus && (NO_MARK_STATUSES.has(rawStatus) || rawStatus === ScoreStatus.NOT_ENTERED)) {
        throw new BadRequestException(
          `Student ${dto.studentId} has status ${rawStatus} and cannot also carry a mark.`,
        );
      }
      const status = rawStatus || ScoreStatus.SUBMITTED;
      return {
        componentId: component?.id ?? null,
        maximumScore,
        rawScore,
        percentage: (rawScore / maximumScore) * 100,
        status,
        remarks: dto.remarks?.trim() || null,
      };
    }

    const status = rawStatus || ScoreStatus.NOT_ENTERED;
    if (NO_MARK_STATUSES.has(status)) {
      return {
        componentId: component?.id ?? null,
        maximumScore,
        rawScore: null,
        percentage: null,
        status,
        remarks: dto.remarks?.trim() || null,
      };
    }
    if (status === ScoreStatus.NOT_ENTERED) {
      return {
        componentId: component?.id ?? null,
        maximumScore,
        rawScore: null,
        percentage: null,
        status,
        remarks: dto.remarks?.trim() || null,
      };
    }
    throw new BadRequestException(
      `Enter a mark for student ${dto.studentId} or mark them ABSENT, EXCUSED or EXEMPTED.`,
    );
  }

  async enterScore(
    schoolId: string,
    assessmentId: string,
    dto: EnterScoreDto,
    actor: { id: string; roles?: string[] },
  ) {
    const results = await this.persistScores(
      schoolId,
      assessmentId,
      [dto],
      actor,
      'SCORE_ENTERED',
    );
    return results[0];
  }

  async bulkEnterScores(
    schoolId: string,
    assessmentId: string,
    dto: BulkEnterScoresDto,
    actor: { id: string; roles?: string[] },
  ) {
    return this.persistScores(schoolId, assessmentId, dto?.scores || [], actor, 'SCORES_BULK_ENTERED');
  }

  async importScores(
    schoolId: string,
    assessmentId: string,
    dto: ImportScoresDto,
    actor: { id: string; roles?: string[] },
  ) {
    return this.persistScores(schoolId, assessmentId, dto?.scores || [], actor, 'SCORES_IMPORTED');
  }

  private async persistScores(
    schoolId: string,
    assessmentId: string,
    entries: EnterScoreDto[],
    actor: { id: string; roles?: string[] },
    auditAction: string,
  ) {
    const actorId = actor.id;
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new BadRequestException('Enter at least one score.');
    }

    const assessment = await this.prisma.assessment.findFirst({
      where: { id: assessmentId, schoolId },
      include: { components: { orderBy: { sequence: 'asc' } } },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');

    const scope = await this.access.resolve(schoolId, actor);
    if (!scope.unrestricted) this.assertAssessmentAccess(scope, assessment);

    if (!EDITABLE_STATUSES.includes(assessment.status)) {
      throw new ForbiddenException(
        `Scores cannot be changed while this assessment is ${assessment.status}.`,
      );
    }

    const components = assessment.components || [];
    const validated = entries.map((entry) => ({
      entry,
      values: this.validateEntry(entry, assessment, components),
    }));

    // A student may hold more than one active enrollment row for the same class
    // and year, so a payload can legitimately repeat an id. Reject it rather
    // than letting the last write silently win. Component entries may repeat
    // the student across different components.
    const seen = new Set<string>();
    for (const row of validated) {
      const key = `${row.entry.studentId}:${row.values.componentId || 'root'}`;
      if (seen.has(key)) {
        throw new BadRequestException(
          'The score sheet contains the same student and component more than once. Reload it and try again.',
        );
      }
      seen.add(key);
    }

    const studentIds = Array.from(new Set(validated.map((row) => row.entry.studentId)));
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        schoolId,
        studentId: { in: studentIds },
        academicYearId: assessment.academicYearId,
        classId: assessment.classId,
        ...(assessment.sectionId
          ? { sectionId: assessment.sectionId }
          : !scope.unrestricted
            ? { sectionId: { in: scope.sectionIds } }
            : {}),
        status: 'ACTIVE',
      },
      select: { id: true, studentId: true },
    });
    const enrollmentByStudent = new Map<string, string>();
    for (const enrollment of enrollments) {
      if (!enrollmentByStudent.has(enrollment.studentId)) {
        enrollmentByStudent.set(enrollment.studentId, enrollment.id);
      }
    }
    const unmatched = studentIds.filter((studentId) => !enrollmentByStudent.has(studentId));
    if (unmatched.length > 0) {
      throw new BadRequestException(
        `No active enrollment matches student${unmatched.length === 1 ? '' : 's'} ${unmatched.join(', ')} for this assessment's class, section and academic year. No marks were saved.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const row of validated) {
        const { entry, values } = row;
        const enrollmentId = enrollmentByStudent.get(entry.studentId)!;
        const existing = await tx.studentAssessmentScore.findFirst({
          where: {
            assessmentId,
            studentId: entry.studentId,
            assessmentComponentId: values.componentId,
          },
          select: { id: true, rawScore: true, status: true },
        });

        const score = existing
          ? await tx.studentAssessmentScore.update({
              where: { id: existing.id },
              data: {
                rawScore: values.rawScore,
                maximumScore: values.maximumScore,
                percentage: values.percentage,
                status: values.status as ScoreStatus,
                remarks: values.remarks,
                updatedBy: actorId,
              },
            })
          : await tx.studentAssessmentScore.create({
              data: {
                schoolId,
                assessmentId,
                assessmentComponentId: values.componentId,
                studentId: entry.studentId,
                enrollmentId,
                rawScore: values.rawScore,
                maximumScore: values.maximumScore,
                percentage: values.percentage,
                status: values.status as ScoreStatus,
                remarks: values.remarks,
                enteredBy: actorId,
                enteredAt: new Date(),
              },
            });
        results.push(score);
      }

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: auditAction,
        module: 'ASSESSMENTS',
        resourceId: assessmentId,
        metadata: {
          count: results.length,
          assessmentStatus: assessment.status,
          entries: validated.map((row) => ({
            studentId: row.entry.studentId,
            componentId: row.values.componentId,
            rawScore: row.values.rawScore,
            status: row.values.status,
          })),
        },
      });

      return results;
    });
  }
}
