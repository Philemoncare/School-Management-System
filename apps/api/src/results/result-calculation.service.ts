import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScoreStatus, ResultStatus } from '@prisma/client';
import {
  buildPolicySnapshot,
  normaliseEducationLevel,
  resolveGradingPolicy,
  type ResolvedGradingPolicy,
} from '../common/utils/grading';
import {
  calculateCgpa,
  calculateOverall,
  calculateSubject,
  normaliseEngineRules,
} from '../common/utils/grading-engine';

export interface ResultCalculationScope {
  /** Term selected in the results workspace. `null` means annual results. */
  termId?: string | null;
  academicYearId?: string;
  classId?: string;
  /** Explicit correction/reapproval path may recalculate protected rows. */
  force?: boolean;
}

const PROTECTED_RESULT_STATUSES = new Set<string>([
  ResultStatus.SUBMITTED,
  ResultStatus.UNDER_REVIEW,
  ResultStatus.APPROVED,
  ResultStatus.PUBLISHED,
  ResultStatus.LOCKED,
]);

@Injectable()
export class ResultCalculationService {
  constructor(private prisma: PrismaService) {}

  private async gradingContext(
    schoolId: string,
    classId: string | null,
    subjectId?: string | null,
    extra: Record<string, any> = {},
  ) {
    const context: Record<string, any> = {
      classId: classId ?? null,
      subjectId: subjectId ?? null,
      academicYearId: extra.academicYearId ?? null,
      termId: extra.termId ?? null,
      programme: extra.programme ?? null,
      educationLevel: extra.educationLevel ?? null,
    };
    try {
      if (classId && typeof (this.prisma as any).class?.findFirst === 'function') {
        const klass = await this.prisma.class.findFirst({
          where: { id: classId, schoolId },
          select: { id: true, name: true, code: true, level: true },
        });
        if (klass) {
          context.className = klass.name;
          context.classCode = klass.code;
          context.classLevel = klass.level;
        }
      }
    } catch {
      // Optional enrichment for policy resolution.
    }
    try {
      if (typeof (this.prisma as any).schoolSetting?.findFirst === 'function') {
        const level = await this.prisma.schoolSetting.findFirst({
          where: { schoolId, key: 'school_level' },
          select: { value: true },
        });
        if (level?.value) context.schoolLevel = level.value;
        const type = await this.prisma.schoolSetting.findFirst({
          where: { schoolId, key: 'school_type' },
          select: { value: true },
        });
        if (type?.value) context.schoolType = type.value;
      }
    } catch {
      // Optional enrichment.
    }
    return context;
  }

  private async resolveStructure(
    schoolId: string,
    context: Record<string, any>,
    assessments: any[],
    educationLevel: string | null,
  ): Promise<any[] | null> {
    const delegate = (this.prisma as any).assessmentStructure;
    if (!delegate || typeof delegate.findMany !== 'function') return null;
    let structures: any[] = [];
    try {
      structures = await delegate.findMany({
        where: { schoolId, isActive: true },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      });
    } catch {
      return null;
    }
    if (!Array.isArray(structures) || structures.length === 0) return null;

    const explicitIds = new Set(
      assessments.map((assessment) => assessment.assessmentStructureId).filter(Boolean),
    );
    const explicit = structures.find((structure) => explicitIds.has(structure.id));
    const level = normaliseEducationLevel(educationLevel);
    const matches = structures.filter((structure) => {
      if (structure.classId && structure.classId !== context.classId) return false;
      if (structure.subjectId && structure.subjectId !== context.subjectId) return false;
      if (structure.academicYearId && structure.academicYearId !== context.academicYearId) {
        return false;
      }
      if (structure.termId && structure.termId !== context.termId) return false;
      if (structure.educationLevel) {
        const wanted = normaliseEducationLevel(structure.educationLevel);
        if (wanted && level && wanted !== level) {
          // A BASIC structure covers PRIMARY and JHS.
          const raw = String(structure.educationLevel).toUpperCase();
          if (!(raw === 'BASIC' && (level === 'PRIMARY' || level === 'JHS'))) return false;
        }
      }
      return true;
    });
    if (explicit) return Array.isArray(explicit.components) ? explicit.components : null;
    const chosen = matches.sort((a, b) => {
      const score = (s: any) =>
        [s.subjectId, s.classId, s.termId, s.academicYearId, s.educationLevel].filter(Boolean)
          .length;
      return score(b) - score(a) || Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault));
    })[0];
    return chosen && Array.isArray(chosen.components) ? chosen.components : null;
  }

  async calculateSubjectResult(
    enrollmentId: string,
    subjectId: string,
    scope: ResultCalculationScope = {},
  ) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: { student: true },
    });

    if (!enrollment) throw new Error('Enrollment not found');

    const academicYearId = scope.academicYearId ?? enrollment.academicYearId;
    const classId = scope.classId ?? enrollment.classId;
    // Enrollments are often annual (termId = null) while assessments are
    // recorded against a specific term. The selected term must therefore come
    // from the calculation scope, not from the enrollment row.
    const termId = scope.termId !== undefined ? scope.termId ?? null : enrollment.termId ?? null;

    // Never overwrite a result that is already submitted, approved or
    // published. Published history must be corrected through the correction
    // workflow so re-approval is always explicit.
    const subjectResultDelegate: any = this.prisma.subjectResult;
    if (typeof subjectResultDelegate?.findFirst === 'function') {
      const existing = await subjectResultDelegate.findFirst({
        where: { enrollmentId, subjectId },
        select: { id: true, status: true },
      });
      if (existing && PROTECTED_RESULT_STATUSES.has(existing.status) && !scope.force) {
        return subjectResultDelegate.findFirst({ where: { id: existing.id } });
      }
    }

    // Fetch all published assessments for this subject and class. When a term
    // is selected, only assessments for that term contribute. Annual results
    // (termId = null) aggregate every published assessment in the year.
    const sectionFilter =
      enrollment.sectionId
        ? { OR: [{ sectionId: enrollment.sectionId }, { sectionId: null }] }
        : enrollment.sectionId === null
          ? { sectionId: null }
          : {};
    const assessments = await this.prisma.assessment.findMany({
      where: {
        schoolId: enrollment.schoolId,
        academicYearId,
        classId,
        subjectId,
        status: 'PUBLISHED',
        ...(termId ? { termId } : {}),
        ...sectionFilter,
      },
      include: {
        assessmentType: true,
        components: { orderBy: { sequence: 'asc' } },
        scores: {
          where: { studentId: enrollment.studentId },
          include: { component: true },
        },
      } as any,
      orderBy: [{ createdAt: 'asc' }],
    });

    // Do not manufacture a zero/F result for a subject that has no published
    // assessment. This keeps an empty calculation from looking like a real
    // failing grade.
    if (!Array.isArray(assessments) || assessments.length === 0) return null;

    let subject: any = null;
    try {
      if (typeof (this.prisma as any).subject?.findFirst === 'function') {
        subject = await this.prisma.subject.findFirst({
          where: { id: subjectId, schoolId: enrollment.schoolId },
          select: { id: true, name: true, credits: true, gpaEligible: true, programme: true },
        });
      }
    } catch {
      subject = null;
    }

    const context = await this.gradingContext(enrollment.schoolId, classId, subjectId, {
      academicYearId,
      termId,
      programme: subject?.programme ?? null,
    });
    const resolved: ResolvedGradingPolicy = await resolveGradingPolicy(
      this.prisma,
      enrollment.schoolId,
      context,
    );
    const structureComponents = await this.resolveStructure(
      enrollment.schoolId,
      { ...context, classId, subjectId, academicYearId, termId },
      assessments as any[],
      resolved.educationLevel ?? (resolved.policy?.educationLevel as string | null),
    );
    const hasPolicy = Boolean(resolved.policyId || structureComponents);
    const rules = hasPolicy ? resolved.calculationRules ?? null : null;

    const engineAssessments = (assessments as any[]).map((assessment) => {
      const components = Array.isArray(assessment.components) ? assessment.components : [];
      const scores = Array.isArray(assessment.scores) ? assessment.scores : [];
      const primaryScore =
        scores.find((score: any) => !score.assessmentComponentId) ??
        (components.length === 0 ? scores[0] : null);
      const componentScores = scores
        .filter((score: any) => Boolean(score.assessmentComponentId))
        .map((score: any) => ({
          componentId: score.assessmentComponentId,
          code: score.component?.code ?? null,
          name: score.component?.name ?? null,
          rawScore: score.rawScore,
          maximumScore: score.maximumScore,
          percentage: score.percentage,
          status: score.status,
        }));
      return {
        id: assessment.id,
        name: assessment.name,
        code: assessment.code,
        category:
          assessment.assessmentType?.category ??
          assessment.category ??
          'CONTINUOUS_ASSESSMENT',
        weight: assessment.weight,
        totalMarks: assessment.totalMarks,
        maximumScore: assessment.totalMarks,
        components: components.map((component: any) => ({
          id: component.id,
          code: component.code,
          name: component.name,
          maximumScore: component.maximumScore,
          weight: component.weight,
          compulsory: component.compulsory,
          sequence: component.sequence,
        })),
        score: primaryScore
          ? {
              rawScore: primaryScore.rawScore,
              maximumScore: primaryScore.maximumScore ?? assessment.totalMarks,
              percentage: primaryScore.percentage,
              status: primaryScore.status ?? ScoreStatus.SUBMITTED,
              components: componentScores,
            }
          : components.length > 0 && componentScores.length > 0
            ? {
                rawScore: null,
                maximumScore: assessment.totalMarks,
                percentage: null,
                status: ScoreStatus.SUBMITTED,
                components: componentScores,
              }
            : null,
      };
    });

    const calculated = calculateSubject({
      assessments: engineAssessments,
      bands: resolved.bands,
      rules,
      structureComponents,
      hasPolicy,
    });

    const policySnapshot = buildPolicySnapshot(resolved);
    const gpaEnabled = Boolean(
      normaliseEngineRules(rules, structureComponents).gpa.enabled && hasPolicy,
    );
    const creditsValue = Number(subject?.credits);
    const credits = gpaEnabled
      ? Number.isFinite(creditsValue) && creditsValue > 0
        ? creditsValue
        : null
      : Number.isFinite(creditsValue) && creditsValue > 0
        ? creditsValue
        : null;
    const calculationSnapshot = {
      calculatedAt: new Date().toISOString(),
      engineVersion: 1,
      mode: calculated.mode,
      breakdown: calculated.breakdown,
      components: calculated.components,
      missingComponents: calculated.missingComponents,
      passMark: calculated.passMark,
      isPass: calculated.isPass,
      rounding: calculated.rounding,
      credits,
      gpaEligible: subject?.gpaEligible !== false,
      gpaEnabled,
      subjectName: subject?.name ?? null,
    };

    const commonData = {
      academicYearId,
      termId,
      classId,
      sectionId: enrollment.sectionId ?? null,
      weightedScore: calculated.weightedScore,
      percentage: calculated.percentage,
      grade: calculated.grade,
      gradePoint: calculated.gradePoint,
      remark: calculated.remark,
      gradingPolicyId: resolved.policyId,
      gradingScaleId: resolved.scaleId,
      policySnapshot: policySnapshot as any,
      calculationSnapshot: calculationSnapshot as any,
      components: calculated.components as any,
      isIncomplete: calculated.isIncomplete,
      missingComponents: calculated.missingComponents as any,
      classification: calculated.classification,
      credits,
      status: ResultStatus.CALCULATED,
    };

    return this.prisma.subjectResult.upsert({
      where: { enrollmentId_subjectId: { enrollmentId, subjectId } },
      update: commonData,
      create: {
        schoolId: enrollment.schoolId,
        enrollmentId,
        studentId: enrollment.studentId,
        subjectId,
        ...commonData,
      },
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

    const overallDelegate: any = this.prisma.overallResult;
    if (typeof overallDelegate?.findFirst === 'function') {
      const existing = await overallDelegate.findFirst({
        where: { enrollmentId, academicYearId, termId },
        select: { id: true, status: true },
      });
      if (existing && PROTECTED_RESULT_STATUSES.has(existing.status) && !scope.force) {
        return overallDelegate.findFirst({ where: { id: existing.id } });
      }
    }

    const subjectResults = await this.prisma.subjectResult.findMany({
      where: {
        enrollmentId,
        academicYearId,
        ...(termId ? { termId } : { termId: null }),
        status: { not: ResultStatus.WITHDRAWN },
      },
      include: { subject: true },
    });

    if (!Array.isArray(subjectResults) || subjectResults.length === 0) return null;

    const context = await this.gradingContext(enrollment.schoolId, classId, null, {
      academicYearId,
      termId,
    });
    const resolved = await resolveGradingPolicy(this.prisma, enrollment.schoolId, context);
    const hasPolicy = Boolean(resolved.policyId);
    const rules = hasPolicy ? resolved.calculationRules ?? null : null;
    const engineRules = normaliseEngineRules(rules, null);

    const subjects = subjectResults.map((result: any) => {
      const snapshot = (result.calculationSnapshot as any) || {};
      const breakdown = snapshot.breakdown || {};
      const subjectCredits = Number(result.credits ?? result.subject?.credits);
      return {
        subjectId: result.subjectId,
        percentage: Number(result.percentage),
        gradePoint: result.gradePoint,
        isIncomplete: Boolean(result.isIncomplete),
        credits: Number.isFinite(subjectCredits) && subjectCredits > 0 ? subjectCredits : null,
        gpaEligible:
          snapshot.gpaEligible !== undefined
            ? Boolean(snapshot.gpaEligible)
            : result.subject?.gpaEligible !== false,
        status: result.status,
        grade: result.grade,
        classification: result.classification,
        _breakdown: breakdown,
      };
    });

    const calculated = calculateOverall({ subjects, rules, hasPolicy });

    // Cumulative GPA: include prior periods that have a computed GPA.
    let cgpa: number | null = null;
    try {
      if (typeof overallDelegate?.findMany === 'function') {
        const prior = await overallDelegate.findMany({
          where: {
            schoolId: enrollment.schoolId,
            studentId: enrollment.studentId,
            NOT: { enrollmentId, academicYearId, termId },
            status: {
              in: [
                ResultStatus.CALCULATED,
                ResultStatus.APPROVED,
                ResultStatus.PUBLISHED,
                ResultStatus.LOCKED,
              ],
            },
          },
          select: { averageGradePoint: true, creditsAttempted: true, isIncomplete: true },
        });
        const periods = (prior || []).map((row: any) => ({
          gpa: row.averageGradePoint,
          creditsAttempted: row.creditsAttempted,
          isIncomplete: row.isIncomplete,
        }));
        periods.push({
          gpa: calculated.gpa,
          creditsAttempted: calculated.creditsAttempted,
          isIncomplete: calculated.isIncomplete,
        });
        cgpa = calculateCgpa({
          periods,
          useCredits: engineRules.gpa.useCredits,
          decimals: engineRules.rounding.gradePointDecimals,
        });
      }
    } catch {
      cgpa = calculated.gpa;
    }

    let classification = calculated.classification;
    if (
      hasPolicy &&
      !calculated.isIncomplete &&
      engineRules.classificationBasis === 'GPA' &&
      cgpa !== null &&
      engineRules.classificationThresholds.length > 0
    ) {
      const threshold = [...engineRules.classificationThresholds]
        .filter((item) => Number.isFinite(Number(item.minGpa)))
        .sort((a, b) => Number(b.minGpa) - Number(a.minGpa))
        .find((item) => cgpa! >= Number(item.minGpa));
      classification = threshold?.label ?? classification;
    }

    const policySnapshot = buildPolicySnapshot(resolved);
    const calculationSnapshot = {
      calculatedAt: new Date().toISOString(),
      engineVersion: 1,
      mode: calculated.mode,
      gpa: calculated.gpa,
      cgpa,
      averageGradePoint: calculated.averageGradePoint,
      totalGradePoints: calculated.totalGradePoints,
      creditsAttempted: calculated.creditsAttempted,
      creditsEarned: calculated.creditsEarned,
      subjectsIncluded: calculated.subjectsIncluded,
      subjectsIncomplete: calculated.subjectsIncomplete,
      classification,
      passMark: calculated.passMark,
      remark: calculated.remark,
    };

    const data = {
      classId,
      sectionId: enrollment.sectionId ?? null,
      totalScore: calculated.totalScore,
      averagePercentage: calculated.averagePercentage,
      totalGradePoints: calculated.totalGradePoints,
      averageGradePoint: calculated.averageGradePoint,
      gradingPolicyId: resolved.policyId,
      policySnapshot: policySnapshot as any,
      calculationSnapshot: calculationSnapshot as any,
      isIncomplete: calculated.isIncomplete,
      cgpa,
      creditsAttempted: calculated.creditsAttempted,
      creditsEarned: calculated.creditsEarned,
      classification,
      remark: calculated.remark,
      status: ResultStatus.CALCULATED,
      ...(scope.force
        ? {
            approvedById: null,
            approvedAt: null,
            publishedAt: null,
            returnedReason: null,
          }
        : {}),
    };

    return this.prisma.overallResult.upsert({
      where: { enrollmentId_academicYearId_termId: { enrollmentId, academicYearId, termId } },
      update: data,
      create: {
        schoolId: enrollment.schoolId,
        academicYearId,
        termId,
        enrollmentId,
        studentId: enrollment.studentId,
        ...data,
      },
    });
  }

  /**
   * Ranks the overall results of one class. When no term is supplied every term
   * of the academic year is ranked inside its own term, so positions are never
   * mixed across terms. Results are always scoped to the calling school.
   * Incomplete results are never given a class position.
   */
  async rankStudents(schoolId: string, classId: string, academicYearId: string, termId?: string | null) {
    const results = await this.prisma.overallResult.findMany({
      where: {
        schoolId,
        classId,
        academicYearId,
        ...(termId === undefined ? {} : { termId: termId ?? null }),
      },
      orderBy: { averagePercentage: 'desc' },
    });

    const byTerm = new Map<string, typeof results>();
    for (const result of results) {
      const key = result.termId ?? 'annual';
      const bucket = byTerm.get(key);
      if (bucket) bucket.push(result);
      else byTerm.set(key, [result]);
    }

    for (const bucket of byTerm.values()) {
      const rankable = bucket
        .filter((result: any) => !result.isIncomplete && result.status !== ResultStatus.WITHDRAWN)
        .sort((a, b) => Number(b.averagePercentage) - Number(a.averagePercentage));
      for (let i = 0; i < rankable.length; i++) {
        await this.prisma.overallResult.update({
          where: { id: rankable[i].id },
          data: { position: i + 1, totalStudents: rankable.length },
        });
      }
    }
  }
}
