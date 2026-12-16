import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BulkEnterScoresDto, EnterScoreDto } from './dto/score.dto';
import { AssessmentStatus, ScoreStatus } from '@prisma/client';
import { TeacherAccessService, TeacherScope } from '../common/access/teacher-access.service';

const EDITABLE_STATUSES: AssessmentStatus[] = [
  AssessmentStatus.DRAFT,
  AssessmentStatus.SCHEDULED,
  AssessmentStatus.OPEN,
  AssessmentStatus.SUBMISSION_OPEN,
];

@Injectable()
export class ScoresService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private access: TeacherAccessService,
  ) {}

  private assertAssessmentAccess(
    scope: TeacherScope,
    assessment: { classId: string; sectionId?: string | null; subjectId: string },
  ) {
    this.access.assertCovers(
      scope,
      {
        classId: assessment.classId,
        sectionId: assessment.sectionId || undefined,
        subjectId: assessment.subjectId,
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
        where: { assessmentId, schoolId, assessmentComponentId: null },
        include: { student: true },
      }),
      this.prisma.enrollment.findMany({
        where: enrollmentWhere,
        include: { student: true },
        orderBy: { student: { lastName: 'asc' } },
      }),
    ]);

    const allowedStudentIds = new Set(eligible.map((enrollment) => enrollment.studentId));
    const visibleScores = scope.unrestricted
      ? scores
      : scores.filter((score) => allowedStudentIds.has(score.studentId));

    return {
      assessment,
      scores: visibleScores.map((score) => ({
        id: score.id,
        studentId: score.studentId,
        rawScore: score.rawScore,
        maximumScore: score.maximumScore,
        percentage: score.percentage,
        status: score.status,
        remarks: score.remarks,
        student: score.student,
      })),
      students: eligible.map((enrollment) => ({
        enrollmentId: enrollment.id,
        student: enrollment.student,
      })),
    };
  }

  async bulkEnterScores(schoolId: string, assessmentId: string, dto: BulkEnterScoresDto, actor: { id: string; roles?: string[] }) {
    const actorId = actor.id;
    const assessment = await this.prisma.assessment.findFirst({
      where: { id: assessmentId, schoolId },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');

    const scope = await this.access.resolve(schoolId, actor);
    if (!scope.unrestricted) this.assertAssessmentAccess(scope, assessment);

    if (!EDITABLE_STATUSES.includes(assessment.status)) {
      throw new ForbiddenException(
        `Scores cannot be changed while this assessment is ${assessment.status}.`,
      );
    }

    // A student may hold more than one active enrollment row for the same class
    // and year, so a payload can legitimately repeat an id. Reject it rather
    // than letting the last write silently win.
    const seen = new Set<string>();
    for (const scoreDto of dto.scores ?? []) {
      if (seen.has(scoreDto.studentId)) {
        throw new BadRequestException(
          'The score sheet contains the same student more than once. Reload it and try again.',
        );
      }
      seen.add(scoreDto.studentId);
    }

    return this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const scoreDto of dto.scores) {
        // 1. Verify enrollment
        const enrollment = await tx.enrollment.findFirst({
          where: {
            studentId: scoreDto.studentId,
            academicYearId: assessment.academicYearId,
            classId: assessment.classId,
            ...(assessment.sectionId
              ? { sectionId: assessment.sectionId }
              : !scope.unrestricted
                ? { sectionId: { in: scope.sectionIds } }
                : {}),
            schoolId,
            status: 'ACTIVE',
          },
        });

        if (!enrollment) continue;

        // 2. Validate score range
        if (scoreDto.rawScore !== undefined && (scoreDto.rawScore < 0 || scoreDto.rawScore > assessment.totalMarks)) {
          throw new BadRequestException(`Score for student ${scoreDto.studentId} is out of range`);
        }

        const percentage = scoreDto.rawScore !== undefined
          ? (scoreDto.rawScore / assessment.totalMarks) * 100
          : null;

        const existing = await tx.studentAssessmentScore.findFirst({
          where: { assessmentId, studentId: scoreDto.studentId, assessmentComponentId: null },
          select: { id: true },
        });

        const score = existing
          ? await tx.studentAssessmentScore.update({
              where: { id: existing.id },
              data: {
                rawScore: scoreDto.rawScore ?? null,
                maximumScore: assessment.totalMarks,
                percentage,
                status: scoreDto.status || ScoreStatus.SUBMITTED,
                remarks: scoreDto.remarks,
                updatedBy: actorId,
              },
            })
          : await tx.studentAssessmentScore.create({
              data: {
                schoolId,
                assessmentId,
                studentId: scoreDto.studentId,
                enrollmentId: enrollment.id,
                rawScore: scoreDto.rawScore,
                maximumScore: assessment.totalMarks,
                percentage,
                status: scoreDto.status || ScoreStatus.SUBMITTED,
                remarks: scoreDto.remarks,
                enteredBy: actorId,
                enteredAt: new Date(),
              },
            });
        results.push(score);
      }

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'SCORES_BULK_ENTERED',
        module: 'ASSESSMENTS',
        resourceId: assessmentId,
        metadata: { count: results.length, assessmentStatus: assessment.status },
      });

      return results;
    });
  }
}
