import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScoreStatus, ResultStatus } from '@prisma/client';
import { gradeForPercentage, loadGradingRuleSet } from '../common/utils/grading';

export interface ResultCalculationScope {
  /** Term selected in the results workspace. `null` means annual results. */
  termId?: string | null;
  academicYearId?: string;
  classId?: string;
}

@Injectable()
export class ResultCalculationService {
  constructor(private prisma: PrismaService) {}

  async calculateSubjectResult(
    enrollmentId: string,
    subjectId: string,
    scope: ResultCalculationScope = {},
  ) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: { student: true }
    });

    if (!enrollment) throw new Error('Enrollment not found');

    const academicYearId = scope.academicYearId ?? enrollment.academicYearId;
    const classId = scope.classId ?? enrollment.classId;
    // Enrollments are often annual (termId = null) while assessments are
    // recorded against a specific term. The selected term must therefore come
    // from the calculation scope, not from the enrollment row.
    const termId = scope.termId !== undefined ? scope.termId ?? null : enrollment.termId ?? null;

    // Fetch all published assessments for this subject and class. When a term
    // is selected, only assessments for that term contribute. Annual results
    // (termId = null) aggregate every published assessment in the year.
    const assessments = await this.prisma.assessment.findMany({
      where: {
        schoolId: enrollment.schoolId,
        academicYearId,
        classId,
        subjectId,
        status: 'PUBLISHED',
        ...(termId ? { termId } : {}),
      },
      include: {
        scores: {
          where: { studentId: enrollment.studentId }
        }
      }
    });

    // Do not manufacture a zero/F result for a subject that has no published
    // assessment. This keeps an empty calculation from looking like a real
    // failing grade.
    if (assessments.length === 0) return null;

    let totalWeightedScore = 0;
    let totalWeight = 0;

    for (const assessment of assessments) {
      const score = assessment.scores[0];
      if (!score || score.rawScore === null) continue;

      if (score.status === ScoreStatus.EXEMPTED) continue;

      const totalMarks = Number(assessment.totalMarks) || 0;
      if (totalMarks <= 0) continue;

      const percentage = (score.rawScore / totalMarks) * 100;
      const weightedScore = (percentage * assessment.weight) / 100;

      totalWeightedScore += weightedScore;
      totalWeight += assessment.weight;
    }

    // Normalize if weights don't add up to 1 (or 100)
    const finalPercentage = totalWeight > 0 ? (totalWeightedScore / totalWeight) * 100 : 0;

    // Determine grade using the school's default active policy/scale. The
    // helper picks deterministically (default policy, then usable scale) and
    // only falls back to F/Fail when the school has no configured bands.
    const gradingRules = await loadGradingRuleSet(this.prisma, enrollment.schoolId);
    const { grade, gradePoint, remark } = gradeForPercentage(
      gradingRules.bands,
      finalPercentage,
    );

    return this.prisma.subjectResult.upsert({
      where: { enrollmentId_subjectId: { enrollmentId, subjectId } },
      update: {
        academicYearId,
        termId,
        classId,
        weightedScore: totalWeightedScore,
        percentage: finalPercentage,
        grade,
        gradePoint,
        remark,
        status: ResultStatus.CALCULATED
      },
      create: {
        schoolId: enrollment.schoolId,
        academicYearId,
        termId,
        enrollmentId,
        studentId: enrollment.studentId,
        subjectId,
        classId,
        weightedScore: totalWeightedScore,
        percentage: finalPercentage,
        grade,
        gradePoint,
        remark,
        status: ResultStatus.CALCULATED
      }
    });
  }

  async calculateOverallResult(
    enrollmentId: string,
    scope: ResultCalculationScope = {},
  ) {
    const enrollment = await this.prisma.enrollment.findUnique({ where: { id: enrollmentId } });
    if (!enrollment) return null;

    const academicYearId = scope.academicYearId ?? enrollment.academicYearId;
    const classId = scope.classId ?? enrollment.classId;
    const termId = scope.termId !== undefined ? scope.termId ?? null : enrollment.termId ?? null;

    const subjectResults = await this.prisma.subjectResult.findMany({
      where: {
        enrollmentId,
        academicYearId,
        ...(termId ? { termId } : {}),
      }
    });

    if (subjectResults.length === 0) return null;

    const totalScore = subjectResults.reduce((acc, curr) => acc + curr.percentage, 0);
    const averagePercentage = totalScore / subjectResults.length;
    const totalGradePoints = subjectResults.reduce((acc, curr) => acc + (curr.gradePoint || 0), 0);
    const averageGradePoint = totalGradePoints / subjectResults.length;

    return this.prisma.overallResult.upsert({
      where: { enrollmentId_academicYearId_termId: { enrollmentId, academicYearId, termId } },
      update: {
        classId,
        totalScore,
        averagePercentage,
        totalGradePoints,
        averageGradePoint,
        status: ResultStatus.CALCULATED
      },
      create: {
        schoolId: enrollment.schoolId,
        academicYearId,
        termId,
        enrollmentId,
        studentId: enrollment.studentId,
        classId,
        totalScore,
        averagePercentage,
        totalGradePoints,
        averageGradePoint,
        status: ResultStatus.CALCULATED
      }
    });
  }

  /**
   * Ranks the overall results of one class. When no term is supplied every term
   * of the academic year is ranked inside its own term, so positions are never
   * mixed across terms. Results are always scoped to the calling school.
   */
  async rankStudents(schoolId: string, classId: string, academicYearId: string, termId?: string | null) {
    const results = await this.prisma.overallResult.findMany({
      where: { schoolId, classId, academicYearId, ...(termId === undefined ? {} : { termId: termId ?? null }) },
      orderBy: { averagePercentage: 'desc' }
    });

    const byTerm = new Map<string, typeof results>();
    for (const result of results) {
      const key = result.termId ?? 'annual';
      const bucket = byTerm.get(key);
      if (bucket) bucket.push(result);
      else byTerm.set(key, [result]);
    }

    for (const bucket of byTerm.values()) {
      for (let i = 0; i < bucket.length; i++) {
        await this.prisma.overallResult.update({
          where: { id: bucket[i].id },
          data: { position: i + 1, totalStudents: bucket.length }
        });
      }
    }
  }
}
