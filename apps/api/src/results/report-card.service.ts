import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { TeacherAccessService } from '../common/access/teacher-access.service';
import { OutboxService } from '../workflow/events/outbox.service';
import { DomainEvent } from '../workflow/events/domain-event';
import { resolveGradingPolicy } from '../common/utils/grading';

const MANAGER_ROLES = new Set(['SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR', 'SUPER_ADMIN', 'PLATFORM_SUPER_ADMIN']);

const DEFAULT_TEMPLATE = {
  layout: 'EDITORIAL',
  fontFamily: 'MODERN',
  primaryColor: '#1F4D3A',
  accentColor: '#C97B4A',
  showLogo: true,
  showMotto: true,
  showStudentPhoto: true,
  showAttendance: true,
  showPosition: true,
  showPromotionStatus: true,
  showClassTeacherRemark: true,
  showHeadTeacherRemark: true,
  showSubjectRemarks: true,
  showGradingKey: true,
  showSignatures: true,
  showStamp: true,
  footerNote: null as string | null,
  config: null as any,
};

@Injectable()
export class ReportCardService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private pdf: PdfService,
    private access: TeacherAccessService,
    private outbox: OutboxService,
  ) {}

  // ---------- Template ----------

  async getTemplate(schoolId: string) {
    const existing = await this.prisma.reportCardTemplate.findUnique({ where: { schoolId } });
    return { ...DEFAULT_TEMPLATE, ...(existing || {}) };
  }

  async updateTemplate(schoolId: string, dto: any, actorId: string) {
    const data: any = {};
    if (dto.layout !== undefined) {
      const layout = String(dto.layout).toUpperCase();
      if (!['EDITORIAL', 'HERITAGE', 'CLASSIC', 'MODERN', 'MINIMAL'].includes(layout)) {
        throw new BadRequestException('layout must be one of EDITORIAL, HERITAGE, MODERN, MINIMAL (CLASSIC maps to HERITAGE)');
      }
      data.layout = layout;
    }
    if (dto.fontFamily !== undefined) {
      const fontFamily = String(dto.fontFamily).toUpperCase();
      if (!['MODERN', 'CLASSIC', 'TECH'].includes(fontFamily)) {
        throw new BadRequestException('fontFamily must be one of MODERN, CLASSIC, TECH');
      }
      data.fontFamily = fontFamily;
    }
    for (const key of ['primaryColor', 'accentColor']) {
      if (dto[key] !== undefined) {
        if (!/^#[0-9a-fA-F]{6}$/.test(String(dto[key]))) throw new BadRequestException(`${key} must be a hex colour like #1F4D3A`);
        data[key] = String(dto[key]);
      }
    }
    const boolKeys = [
      'showLogo', 'showMotto', 'showStudentPhoto', 'showAttendance', 'showPosition', 'showPromotionStatus',
      'showClassTeacherRemark', 'showHeadTeacherRemark', 'showSubjectRemarks', 'showGradingKey', 'showSignatures', 'showStamp',
    ];
    for (const key of boolKeys) {
      if (dto[key] !== undefined) data[key] = Boolean(dto[key]);
    }
    if (dto.footerNote !== undefined) data.footerNote = dto.footerNote ? String(dto.footerNote).slice(0, 500) : null;
    if (dto.promotionThreshold !== undefined) {
      const threshold = Number(dto.promotionThreshold);
      if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) throw new BadRequestException('promotionThreshold must be between 0 and 100');
      data.config = { ...((dto.config && typeof dto.config === 'object') ? dto.config : {}), promotionThreshold: threshold };
    } else if (dto.config !== undefined) {
      data.config = dto.config;
    }
    if (dto.config !== undefined && dto.promotionThreshold === undefined) data.config = dto.config;

    const template = await this.prisma.reportCardTemplate.upsert({
      where: { schoolId },
      update: { ...data, updatedById: actorId },
      create: {
        schoolId,
        ...DEFAULT_TEMPLATE,
        ...data,
        footerNote: data.footerNote ?? null,
        config: data.config ?? undefined,
        updatedById: actorId,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'REPORT_CARD_TEMPLATE_UPDATED',
      module: 'RESULTS',
      resourceId: template.id,
      metadata: { changedFields: Object.keys(data) },
    });
    return template;
  }

  // ---------- Shared data builders ----------

  private templateSnapshot(template: any) {
    return {
      layout: template.layout,
      fontFamily: template.fontFamily || 'MODERN',
      primaryColor: template.primaryColor,
      accentColor: template.accentColor,
      showLogo: template.showLogo,
      showMotto: template.showMotto,
      showStudentPhoto: template.showStudentPhoto,
      showAttendance: template.showAttendance,
      showPosition: template.showPosition,
      showPromotionStatus: template.showPromotionStatus,
      showClassTeacherRemark: template.showClassTeacherRemark,
      showHeadTeacherRemark: template.showHeadTeacherRemark,
      showSubjectRemarks: template.showSubjectRemarks,
      showGradingKey: template.showGradingKey,
      showSignatures: template.showSignatures,
      showStamp: template.showStamp,
      footerNote: template.footerNote,
      config: template.config ?? null,
    };
  }

  private async schoolSnapshot(schoolId: string) {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { id: true, name: true, code: true, logo: true, logoAssetId: true, address: true, phone: true, email: true, motto: true, principalName: true, signatureUrl: true, signatureAssetId: true, stampUrl: true, stampAssetId: true },
    });
    if (!school) throw new NotFoundException('School not found');
    return school;
  }

  private async gradingKey(schoolId: string, context: Record<string, any> = {}) {
    const resolved = await resolveGradingPolicy(this.prisma, schoolId, context);
    return resolved.bands.map((b) => ({
      grade: b.grade,
      minimumPercentage: b.minimumPercentage,
      maximumPercentage: b.maximumPercentage,
      remark: b.remark,
      gradePoint: b.gradePoint,
      classification: b.classification ?? null,
    }));
  }

  private async attendanceSummary(schoolId: string, studentId: string, academicYearId: string, termId?: string | null) {
    const records = await this.prisma.studentAttendance.findMany({
      where: {
        schoolId,
        studentId,
        session: {
          academicYearId,
          ...(termId ? { termId } : {}),
          status: { not: 'CANCELLED' },
        },
      },
      select: { status: true },
    });
    if (records.length === 0) return { attendanceDays: null as number | null, totalTeachingDays: null as number | null };
    const present = records.filter((r) => ['PRESENT', 'LATE', 'LEFT_EARLY'].includes(r.status)).length;
    return { attendanceDays: present, totalTeachingDays: records.length };
  }

  private async classTeacherName(schoolId: string, sectionId?: string | null, academicYearId?: string, termId?: string | null) {
    if (!sectionId || !academicYearId) return null;
    const termFilter = termId ? { OR: [{ termId }, { termId: null }] } : { termId: null };
    const baseWhere: any = { section: { class: { schoolId } }, sectionId, academicYearId, status: 'ACTIVE', ...termFilter };
    let assignment = await this.prisma.teacherAssignment.findFirst({
      where: { ...baseWhere, designation: 'CLASS_TEACHER' },
      include: { teacher: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!assignment) {
      assignment = await this.prisma.teacherAssignment.findFirst({
        where: baseWhere,
        include: { teacher: true },
        orderBy: { createdAt: 'asc' },
      });
    }
    if (!assignment?.teacher) return null;
    const t = assignment.teacher;
    return [t.firstName, t.middleName, t.lastName].filter(Boolean).join(' ');
  }

  private async subjectBreakdown(schoolId: string, studentId: string, academicYearId: string, termId: string | null, subjectId: string) {
    // Prefer the persisted authoritative calculation snapshot so report cards
    // never re-invent formulas or double-weight components.
    if (typeof (this.prisma as any).subjectResult?.findFirst === 'function') {
      try {
        const stored = await this.prisma.subjectResult.findFirst({
          where: {
            schoolId,
            studentId,
            academicYearId,
            termId: termId ?? null,
            subjectId,
          },
          select: { calculationSnapshot: true },
        });
        const breakdown = (stored?.calculationSnapshot as any)?.breakdown;
        if (breakdown && typeof breakdown === 'object') {
          const asNumber = (value: any) =>
            value === null || value === undefined || !Number.isFinite(Number(value))
              ? null
              : Number(value);
          return {
            classExerciseScore: asNumber(breakdown.classExerciseScore),
            assignmentScore: asNumber(breakdown.assignmentScore),
            continuousScore: asNumber(breakdown.continuousScore),
            examScore: asNumber(breakdown.examScore),
          };
        }
      } catch {
        // Legacy results without persisted snapshots use the fallback below.
      }
    }

    const scores = await this.prisma.studentAssessmentScore.findMany({
      where: {
        schoolId,
        studentId,
        percentage: { not: null },
        assessment: {
          schoolId,
          academicYearId,
          subjectId,
          status: 'PUBLISHED',
          ...(termId ? { termId } : {}),
        },
      },
      include: { assessment: { include: { assessmentType: true } } },
    });

    const EXERCISE_CATEGORIES = new Set(['QUIZ', 'CLASS_TEST', 'ORAL']);
    const ASSIGNMENT_CATEGORIES = new Set(['ASSIGNMENT', 'PROJECT', 'PRACTICAL', 'COURSEWORK']);
    const EXAM_CATEGORIES = new Set(['FINAL_EXAM', 'MOCK']);

    const perAssessment = new Map<string, { category: string; total: number; count: number }>();
    for (const s of scores) {
      if (s.percentage === null || s.percentage === undefined) continue;
      const category = s.assessment?.assessmentType?.category || 'CONTINUOUS_ASSESSMENT';
      const entry = perAssessment.get(s.assessmentId) || { category, total: 0, count: 0 };
      entry.total += Number(s.percentage);
      entry.count += 1;
      perAssessment.set(s.assessmentId, entry);
    }

    const buckets: Record<'exercise' | 'assignment' | 'continuous' | 'exam', number[]> = {
      exercise: [], assignment: [], continuous: [], exam: [],
    };
    for (const entry of perAssessment.values()) {
      const avg = entry.count > 0 ? entry.total / entry.count : null;
      if (avg === null) continue;
      const upper = entry.category.toUpperCase();
      if (EXERCISE_CATEGORIES.has(upper)) {
        buckets.exercise.push(avg);
      } else if (ASSIGNMENT_CATEGORIES.has(upper)) {
        buckets.assignment.push(avg);
      } else if (EXAM_CATEGORIES.has(upper)) {
        buckets.exam.push(avg);
      } else {
        buckets.continuous.push(avg);
      }
    }
    const average = (values: number[]) =>
      values.length > 0 ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : null;

    return {
      classExerciseScore: average(buckets.exercise),
      assignmentScore: average(buckets.assignment),
      continuousScore: average(buckets.continuous),
      examScore: average(buckets.exam),
    };
  }

  private async resolveEnrollment(schoolId: string, studentId: string, academicYearId: string, termId?: string | null) {
    let enrollment = await this.prisma.enrollment.findFirst({
      where: { schoolId, studentId, academicYearId, ...(termId ? { termId } : {}) },
      include: { class: true, section: true, academicYear: true, term: true },
      orderBy: { createdAt: 'desc' },
    });
    if (!enrollment) {
      enrollment = await this.prisma.enrollment.findFirst({
        where: { schoolId, studentId, academicYearId },
        include: { class: true, section: true, academicYear: true, term: true },
        orderBy: { createdAt: 'desc' },
      });
    }
    return enrollment;
  }

  private promotionThreshold(template: any) {
    const value = template?.config && typeof template.config === 'object' ? Number(template.config.promotionThreshold) : NaN;
    return Number.isFinite(value) && value >= 0 && value <= 100 ? value : 50;
  }

  private cardFixtures(card: any, school: any, template: any, extra: any = {}) {
    return {
      id: card.id,
      status: card.status,
      school,
      template,
      student: card.student,
      className: card.class?.name,
      sectionName: extra.sectionName || null,
      class: card.class,
      academicYear: card.academicYear,
      term: card.term,
      overallScore: card.overallScore,
      averagePercentage: card.averagePercentage,
      gpa: card.gpa,
      cgpa: card.cgpa ?? null,
      classification: card.classification ?? null,
      creditsAttempted: card.creditsAttempted ?? null,
      creditsEarned: card.creditsEarned ?? null,
      isIncomplete: Boolean(card.isIncomplete),
      policySnapshot: card.policySnapshot ?? null,
      rank: card.rank,
      totalStudents: extra.totalStudents ?? null,
      attendanceDays: card.attendanceDays,
      totalTeachingDays: card.totalTeachingDays,
      promotionStatus: card.promotionStatus,
      nextClass: card.nextClass,
      teacherComment: card.teacherComment,
      principalComment: card.principalComment,
      classTeacherName: card.classTeacherName,
      headTeacherName: card.headTeacherName,
      issueDate: card.issueDate,
      approvedAt: card.approvedAt,
      publishedAt: card.publishedAt,
      subjectSnapshots: (card.subjectSnapshots || []).map((s: any) => ({
        subjectId: s.subjectId,
        subject: s.subject,
        subjectName: s.subject?.name,
        score: s.score,
        classExerciseScore: s.classExerciseScore,
        assignmentScore: s.assignmentScore,
        continuousScore: s.continuousScore,
        examScore: s.examScore,
        totalScore: s.totalScore ?? s.score,
        grade: s.grade,
        gradePoint: s.gradePoint,
        credits: s.credits ?? null,
        isIncomplete: Boolean(s.isIncomplete),
        classification: s.classification ?? null,
        components: s.components ?? null,
        policySnapshot: s.policySnapshot ?? null,
        teacherComment: s.teacherComment,
        remark: s.teacherComment,
      })),
      gradingKey: extra.gradingKey || [],
    };
  }

  private async sectionNameFor(schoolId: string, studentId: string, academicYearId: string, termId?: string | null) {
    const enrollment = await this.resolveEnrollment(schoolId, studentId, academicYearId, termId);
    return { sectionName: enrollment?.section?.name || null, totalStudents: null as number | null, enrollment };
  }

  // ---------- Preview ----------

  async preview(schoolId: string, query: any, actor: { id: string; roles?: string[] }) {
    const { studentId, academicYearId, termId } = query || {};
    if (!studentId || !academicYearId) throw new BadRequestException('studentId and academicYearId are required');
    const scope = await this.access.resolve(schoolId, actor);
    if (scope.isTeacher && !scope.isManager) {
      await this.access.assertStudentAccess(schoolId, scope, studentId, undefined, {
        academicYearId,
        termId: termId || undefined,
      });
    }

    const student = await this.prisma.student.findFirst({ where: { id: studentId, schoolId } });
    if (!student) throw new NotFoundException('Student not found');
    const academicYear = await this.prisma.academicYear.findFirst({ where: { id: academicYearId, schoolId } });
    if (!academicYear) throw new NotFoundException('Academic year not found');
    const term = termId ? await this.prisma.term.findFirst({ where: { id: termId, academicYearId } }) : null;

    const existing = await this.prisma.reportCard.findFirst({
      where: { schoolId, studentId, academicYearId, ...(termId ? { termId } : { termId: null }) },
      include: {
        student: true,
        class: true,
        academicYear: true,
        term: true,
        subjectSnapshots: { include: { subject: true } },
      },
    });
    const school = await this.schoolSnapshot(schoolId);
    const template = await this.getTemplate(schoolId);
    const sectionInfo = await this.sectionNameFor(schoolId, studentId, academicYearId, termId);
    const enrollment = sectionInfo.enrollment;
    const gradingContext = {
      classId: enrollment?.classId || undefined,
      className: enrollment?.class?.name || undefined,
      classCode: (enrollment?.class as any)?.code || undefined,
      classLevel: (enrollment?.class as any)?.level || undefined,
      academicYearId,
      termId: termId || null,
    };
    const gradingKey = await this.gradingKey(schoolId, gradingContext);

    if (existing) {
      const snapshotSchool = (existing.schoolSnapshot as any) || school;
      const snapshotTemplate = (existing.templateSnapshot as any) || template;
      return this.cardFixtures(existing, { ...school, ...snapshotSchool }, { ...template, ...snapshotTemplate }, {
        sectionName: sectionInfo.sectionName,
        totalStudents: (await this.prisma.overallResult.findFirst({ where: { schoolId, studentId, academicYearId, ...(termId ? { termId } : {}) } }))?.totalStudents,
        gradingKey: (existing.schoolSnapshot as any)?.gradingKey || gradingKey,
      });
    }

    const overall = await this.prisma.overallResult.findFirst({
      where: { schoolId, studentId, academicYearId, ...(termId ? { termId } : {}), status: 'PUBLISHED' },
    });
    if (!overall) throw new BadRequestException('No published results exist for this student in the selected period.');

    const subjectResults = await this.prisma.subjectResult.findMany({
      where: { schoolId, studentId, academicYearId, ...(termId ? { termId } : { termId: null }), status: 'PUBLISHED' },
      include: { subject: true },
      orderBy: { subject: { name: 'asc' } },
    });
    const attendance = await this.attendanceSummary(schoolId, studentId, academicYearId, termId);
    const classTeacher = await this.classTeacherName(schoolId, enrollment?.sectionId, academicYearId, termId);
    const threshold = this.promotionThreshold(template);
    const subjectSnapshots = [];
    for (const sr of subjectResults) {
      const breakdown = await this.subjectBreakdown(schoolId, studentId, academicYearId, termId || null, sr.subjectId);
      subjectSnapshots.push({
        subjectId: sr.subjectId,
        subject: sr.subject,
        subjectName: sr.subject?.name,
        score: sr.percentage,
        ...breakdown,
        totalScore: sr.percentage,
        grade: sr.grade,
        gradePoint: sr.gradePoint,
        credits: sr.credits ?? null,
        isIncomplete: Boolean(sr.isIncomplete),
        classification: sr.classification ?? null,
        components: sr.components ?? null,
        policySnapshot: sr.policySnapshot ?? null,
        teacherComment: sr.remark,
        remark: sr.remark,
      });
    }

    return this.cardFixtures(
      {
        status: 'PREVIEW',
        student,
        class: enrollment?.class,
        academicYear,
        term,
        overallScore: overall.totalScore,
        averagePercentage: overall.averagePercentage,
        gpa: overall.averageGradePoint,
        cgpa: overall.cgpa ?? null,
        classification: overall.classification ?? null,
        creditsAttempted: overall.creditsAttempted ?? null,
        creditsEarned: overall.creditsEarned ?? null,
        isIncomplete: Boolean(overall.isIncomplete),
        policySnapshot: overall.policySnapshot ?? null,
        rank: overall.position,
        attendanceDays: attendance.attendanceDays,
        totalTeachingDays: attendance.totalTeachingDays,
        promotionStatus: overall.averagePercentage >= threshold ? 'PROMOTED' : 'NOT PROMOTED',
        nextClass: null,
        teacherComment: overall.remark || null,
        principalComment: null,
        classTeacherName: classTeacher,
        headTeacherName: school.principalName || 'Head Teacher',
        issueDate: new Date(),
        subjectSnapshots,
      },
      { ...school, gradingKey },
      template,
      { sectionName: sectionInfo.sectionName, totalStudents: overall.totalStudents, gradingKey },
    );
  }

  // ---------- Generation / approval ----------

  async generateReportCards(schoolId: string, dto: any, actorId: string) {
    const { classId, academicYearId, termId, studentIds } = dto || {};
    if (!classId || !academicYearId) throw new BadRequestException('classId and academicYearId are required');

    const where: any = { schoolId, classId, academicYearId, status: 'PUBLISHED' };
    if (termId) where.termId = termId;
    else where.termId = null;
    if (Array.isArray(studentIds) && studentIds.length > 0) where.studentId = { in: studentIds };

    const overallResults = await this.prisma.overallResult.findMany({
      where,
      include: { student: true },
      orderBy: { student: { lastName: 'asc' } },
    });
    if (overallResults.length === 0) {
      throw new BadRequestException('No published results found for the selected class and period. Publish subject results first.');
    }

    const school = await this.schoolSnapshot(schoolId);
    const template = await this.getTemplate(schoolId);
    let classInfo: any = null;
    try {
      classInfo = await this.prisma.class.findFirst({
        where: { id: classId, schoolId },
        select: { name: true, code: true, level: true },
      });
    } catch {
      classInfo = null;
    }
    const gradingKey = await this.gradingKey(schoolId, {
      classId,
      className: classInfo?.name,
      classCode: classInfo?.code,
      classLevel: classInfo?.level,
      academicYearId,
      termId: termId || null,
    });
    const threshold = this.promotionThreshold(template);
    const schoolSnap = { ...school, gradingKey };
    const templateSnap = this.templateSnapshot(template);

    let generated = 0;
    let skipped = 0;
    for (const res of overallResults) {
      const targetTermId = res.termId || null;
      const key = { studentId: res.studentId, academicYearId: res.academicYearId, termId: targetTermId };
      const existing = await this.prisma.reportCard.findUnique({
        where: { studentId_academicYearId_termId: key },
      });
      if (existing && ['PUBLISHED', 'LOCKED'].includes(existing.status)) {
        skipped += 1;
        continue;
      }

      const enrollment = await this.resolveEnrollment(schoolId, res.studentId, res.academicYearId, targetTermId);
      const subjectResults = await this.prisma.subjectResult.findMany({
        where: { schoolId, studentId: res.studentId, academicYearId: res.academicYearId, ...(targetTermId ? { termId: targetTermId } : { termId: null }), status: 'PUBLISHED' },
        include: { subject: true },
        orderBy: { subject: { name: 'asc' } },
      });
      const attendance = await this.attendanceSummary(schoolId, res.studentId, res.academicYearId, targetTermId);
      const classTeacher = await this.classTeacherName(schoolId, enrollment?.sectionId || res.sectionId, res.academicYearId, targetTermId);
      const promotionStatus = res.averagePercentage >= threshold ? 'PROMOTED' : 'NOT PROMOTED';

      const cardData = {
        schoolId,
        studentId: res.studentId,
        academicYearId: res.academicYearId,
        termId: targetTermId,
        classId: res.classId || enrollment?.classId,
        overallScore: res.totalScore,
        averagePercentage: res.averagePercentage,
        gpa: res.averageGradePoint,
        cgpa: res.cgpa ?? null,
        classification: res.classification ?? null,
        creditsAttempted: res.creditsAttempted ?? null,
        creditsEarned: res.creditsEarned ?? null,
        isIncomplete: Boolean(res.isIncomplete),
        policySnapshot: (res.policySnapshot as any) ?? null,
        rank: res.position,
        classTeacherName: classTeacher,
        headTeacherName: school.principalName || 'Head Teacher',
        attendanceDays: attendance.attendanceDays,
        totalTeachingDays: attendance.totalTeachingDays,
        promotionStatus,
        schoolSnapshot: schoolSnap,
        templateSnapshot: templateSnap,
        status: 'GENERATED' as const,
      };

      // Wrap each student's report card and snapshots in a transaction for atomicity
      await this.prisma.$transaction(async (tx) => {
        const card = await tx.reportCard.upsert({
          where: { studentId_academicYearId_termId: key },
          update: cardData,
          create: cardData,
        });

        for (const sr of subjectResults) {
          const breakdown = await this.subjectBreakdown(schoolId, res.studentId, res.academicYearId, targetTermId, sr.subjectId);
          await tx.reportCardSubjectResultSnapshot.upsert({
            where: { reportCardId_subjectId: { reportCardId: card.id, subjectId: sr.subjectId } },
            update: {
              score: sr.percentage,
              ...breakdown,
              totalScore: sr.percentage,
              grade: sr.grade,
              gradePoint: sr.gradePoint,
              credits: sr.credits ?? null,
              isIncomplete: Boolean(sr.isIncomplete),
              classification: sr.classification ?? null,
              components: (sr.components as any) ?? null,
              policySnapshot: (sr.policySnapshot as any) ?? null,
              teacherComment: sr.remark || null,
            },
            create: {
              reportCardId: card.id,
              subjectId: sr.subjectId,
              score: sr.percentage,
              ...breakdown,
              totalScore: sr.percentage,
              grade: sr.grade,
              gradePoint: sr.gradePoint,
              credits: sr.credits ?? null,
              isIncomplete: Boolean(sr.isIncomplete),
              classification: sr.classification ?? null,
              components: (sr.components as any) ?? null,
              policySnapshot: (sr.policySnapshot as any) ?? null,
              teacherComment: sr.remark || null,
            },
          });
        }
      });
      generated += 1;
    }

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'REPORT_CARDS_GENERATED',
      module: 'RESULTS',
      metadata: { classId, academicYearId, termId: termId || null, generated, skipped },
    });

    return {
      message: `${generated} report card${generated === 1 ? '' : 's'} generated${skipped ? `, ${skipped} already published and left unchanged` : ''}`,
      generated,
      skipped,
      total: overallResults.length,
    };
  }

  /**
   * Approves and publishes generated report cards. The batch must be scoped to a
   * class or to an explicit list of students, so a request can never publish
   * every generated card in the school by accident. `termId` is only applied
   * when it is supplied - pass `null` to target annual (term-less) cards.
   */
  async publishReportCards(
    schoolId: string,
    filters: { classId?: string; academicYearId?: string; termId?: string | null; studentIds?: string[] } = {},
    actorId?: string,
  ) {
    const { classId, academicYearId, termId, studentIds } = filters || {};
    const hasStudentScope = Array.isArray(studentIds) && studentIds.length > 0;
    if (!classId && !hasStudentScope) {
      throw new BadRequestException('Select a class or the students whose report cards should be published.');
    }

    const where: any = { schoolId, status: 'GENERATED' };
    if (classId) where.classId = classId;
    if (academicYearId) where.academicYearId = academicYearId;
    if (termId !== undefined) where.termId = termId ?? null;
    if (hasStudentScope) where.studentId = { in: studentIds };

    const cards = await this.prisma.reportCard.findMany({ where });
    if (cards.length === 0) {
      return { published: 0, skippedIncomplete: 0, message: 'No generated report cards matched this batch' };
    }
    const incompleteCards = cards.filter((card: any) => Boolean(card.isIncomplete));
    const publishableCards = cards.filter((card: any) => !card.isIncomplete);
    if (publishableCards.length === 0) {
      return {
        published: 0,
        skippedIncomplete: incompleteCards.length,
        message: `${incompleteCards.length} report card${incompleteCards.length === 1 ? ' is' : 's are'} incomplete and cannot be published. Resolve missing marks first.`,
      };
    }

    const school = await this.schoolSnapshot(schoolId);
    const template = await this.getTemplate(schoolId);
    const gradingKey = await this.gradingKey(schoolId);
    const schoolSnap = { ...school, gradingKey };
    const templateSnap = this.templateSnapshot(template);

    const now = new Date();
    await this.prisma.$transaction(
      publishableCards.map((card: any) =>
        this.prisma.reportCard.update({
          where: { id: card.id },
          data: {
            status: 'PUBLISHED',
            publishedAt: now,
            approvedAt: now,
            approvedById: actorId || null,
            issueDate: card.issueDate || now,
            schoolSnapshot: schoolSnap,
            templateSnapshot: templateSnap,
          },
        }),
      ),
    );

    await this.outbox.dispatch(
      new DomainEvent('REPORT_CARDS_PUBLISHED', 'CLASS', classId || schoolId, { classId, academicYearId, termId, count: publishableCards.length }, schoolId, actorId),
    );
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'REPORT_CARDS_PUBLISHED',
      module: 'RESULTS',
      metadata: {
        classId,
        academicYearId,
        termId,
        count: publishableCards.length,
        skippedIncomplete: incompleteCards.length,
      },
    });

    return {
      published: publishableCards.length,
      skippedIncomplete: incompleteCards.length,
      message: `${publishableCards.length} report card${publishableCards.length === 1 ? '' : 's'} approved and published${
        incompleteCards.length ? `; ${incompleteCards.length} incomplete card${incompleteCards.length === 1 ? '' : 's'} skipped` : ''
      }`,
    };
  }

  async publishSingleReportCard(schoolId: string, id: string, actorId: string) {
    const card = await this.prisma.reportCard.findFirst({ where: { id, schoolId } });
    if (!card) throw new NotFoundException('Report card not found');
    if (card.status === 'PUBLISHED') throw new BadRequestException('Report card is already published');
    if (card.status === 'LOCKED') throw new BadRequestException('Report card is locked');
    if (card.status !== 'GENERATED') throw new BadRequestException('Only generated report cards can be approved and published');
    const result = await this.publishReportCards(
      schoolId,
      { academicYearId: card.academicYearId, termId: card.termId, studentIds: [card.studentId] },
      actorId,
    );
    return result;
  }

  async updateReportCard(schoolId: string, id: string, dto: any, actor: { id: string; roles?: string[] }) {
    const card = await this.prisma.reportCard.findFirst({
      where: { id, schoolId },
      include: { subjectSnapshots: { include: { subject: true } } },
    });
    if (!card) throw new NotFoundException('Report card not found');
    if (['PUBLISHED', 'LOCKED'].includes(card.status)) {
      throw new ForbiddenException('Approved report cards cannot be modified. Submit a result correction request instead.');
    }
    const roles: string[] = actor.roles || [];
    const scope = await this.access.resolve(schoolId, actor);
    const isManager = scope.isManager || roles.some((r) => MANAGER_ROLES.has(r));
    if (!isManager) {
      if (scope.isTeacher) {
        await this.access.assertStudentAccess(schoolId, scope, card.studentId, undefined, {
          academicYearId: card.academicYearId,
          termId: card.termId || undefined,
        });
      }
      this.access.assertCovers(
        scope,
        {
          classId: card.classId,
          academicYearId: card.academicYearId,
          termId: card.termId || undefined,
        },
        'You can only update report cards for classes assigned to you.',
      );
    }

    const data: any = {};
    if (dto.teacherComment !== undefined) data.teacherComment = dto.teacherComment ? String(dto.teacherComment).slice(0, 2000) : null;
    if (dto.principalComment !== undefined) {
      if (!isManager) throw new ForbiddenException('Only school administrators can edit the head teacher remark');
      data.principalComment = dto.principalComment ? String(dto.principalComment).slice(0, 2000) : null;
    }
    if (dto.promotionStatus !== undefined) {
      if (!isManager) throw new ForbiddenException('Only school administrators can change the promotion status');
      data.promotionStatus = dto.promotionStatus ? String(dto.promotionStatus).slice(0, 80) : null;
    }
    if (dto.nextClass !== undefined) {
      if (!isManager) throw new ForbiddenException('Only school administrators can change the next class');
      data.nextClass = dto.nextClass ? String(dto.nextClass).slice(0, 120) : null;
    }

    if (Object.keys(data).length > 0) {
      await this.prisma.reportCard.update({ where: { id: card.id }, data });
    }

    if (Array.isArray(dto.subjectRemarks)) {
      for (const item of dto.subjectRemarks) {
        if (!item?.subjectId) continue;
        if (!isManager) {
          this.access.assertCovers(
            scope,
            {
              classId: card.classId,
              subjectId: item.subjectId,
              academicYearId: card.academicYearId,
              termId: card.termId || undefined,
            },
            'You can only remark on subjects assigned to you',
          );
        }
        const snapshot = card.subjectSnapshots.find((s) => s.subjectId === item.subjectId);
        if (!snapshot) continue;
        await this.prisma.reportCardSubjectResultSnapshot.update({
          where: { id: snapshot.id },
          data: { teacherComment: item.teacherComment ? String(item.teacherComment).slice(0, 500) : null },
        });
      }
    }

    await this.audit.log({
      userId: actor.id,
      schoolId,
      action: 'REPORT_CARD_UPDATED',
      module: 'RESULTS',
      resourceId: card.id,
      metadata: { changedFields: Object.keys(data), subjectRemarks: Array.isArray(dto.subjectRemarks) ? dto.subjectRemarks.length : 0 },
    });

    return this.prisma.reportCard.findFirst({
      where: { id: card.id, schoolId },
      include: { student: true, class: true, academicYear: true, term: true, subjectSnapshots: { include: { subject: true } } },
    });
  }

  async lockReportCard(schoolId: string, id: string, actorId: string) {
    const card = await this.prisma.reportCard.findFirst({ where: { id, schoolId } });
    if (!card) throw new NotFoundException('Report card not found');
    if (card.status === 'LOCKED') throw new BadRequestException('Report card is already locked');
    if (card.status !== 'PUBLISHED') throw new BadRequestException('Only approved and published report cards can be locked');
    const updated = await this.prisma.reportCard.update({
      where: { id: card.id },
      data: { status: 'LOCKED', lockedAt: new Date() },
    });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'REPORT_CARD_LOCKED',
      module: 'RESULTS',
      resourceId: card.id,
    });
    return updated;
  }

  // ---------- Listing / archive ----------

  async findReportCards(schoolId: string, filters: any = {}) {
    const where: any = { schoolId };
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;
    // An explicit null targets annual (term-less) cards; '' or undefined means every term.
    if (filters.termId === null) where.termId = null;
    else if (filters.termId) where.termId = filters.termId;
    if (filters.classId) where.classId = filters.classId;
    if (filters.studentId) where.studentId = filters.studentId;
    if (filters.status) where.status = filters.status;
    if (filters.search) {
      where.student = {
        OR: [
          { firstName: { contains: filters.search, mode: 'insensitive' } },
          { lastName: { contains: filters.search, mode: 'insensitive' } },
          { studentNumber: { contains: filters.search, mode: 'insensitive' } },
        ],
      };
    }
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

  // ---------- PDF ----------

  private async hydrateSchoolContext(schoolId: string) {
    const [liveSchool, liveTemplate, liveGrading] = await Promise.all([
      this.schoolSnapshot(schoolId),
      this.getTemplate(schoolId),
      this.gradingKey(schoolId),
    ]);
    return { liveSchool, liveTemplate, liveGrading };
  }

  private async hydrateCardData(card: any, context?: any) {
    const { liveSchool, liveTemplate, liveGrading } =
      context ?? (await this.hydrateSchoolContext(card.schoolId));
    const snapshotSchool = (card.schoolSnapshot as any) || {};
    const snapshotTemplate = (card.templateSnapshot as any) || {};
    const school = {
      ...liveSchool,
      ...snapshotSchool,
      gradingKey: snapshotSchool.gradingKey || liveGrading,
    };
    const template = { ...liveTemplate, ...snapshotTemplate };
    const [info, overall] = await Promise.all([
      this.sectionNameFor(card.schoolId, card.studentId, card.academicYearId, card.termId),
      this.prisma.overallResult.findFirst({
        where: { schoolId: card.schoolId, studentId: card.studentId, academicYearId: card.academicYearId, ...(card.termId ? { termId: card.termId } : {}) },
        select: { totalStudents: true },
      }),
    ]);
    return this.cardFixtures(card, school, template, {
      sectionName: info.sectionName,
      totalStudents: overall?.totalStudents,
      gradingKey: school.gradingKey,
    });
  }

  private async loadCardForPdf(schoolId: string, id: string, actor?: { id: string; roles?: string[] }) {
    const card = await this.prisma.reportCard.findFirst({
      where: { id, schoolId },
      include: { student: true, class: true, academicYear: true, term: true, subjectSnapshots: { include: { subject: true } } },
    });
    if (!card) throw new NotFoundException('Report card not found');
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (scope.isTeacher && !scope.isManager) {
        await this.access.assertStudentAccess(schoolId, scope, card.studentId, undefined, {
          academicYearId: card.academicYearId,
          termId: card.termId || undefined,
        });
      }
    }
    return card;
  }

  async renderSinglePdf(schoolId: string, id: string, actor?: { id: string; roles?: string[] }) {
    const card = await this.loadCardForPdf(schoolId, id, actor);
    if (!['PUBLISHED', 'LOCKED'].includes(card.status) && !card.subjectSnapshots.length) {
      throw new BadRequestException('Generate the report card before downloading it.');
    }
    const data = await this.hydrateCardData(card);
    const buffer = await this.pdf.renderReportCardPdf(data);
    const fullName = [card.student?.firstName, card.student?.lastName].filter(Boolean).join('_') || 'student';
    return { buffer, filename: `report-card-${card.academicYear?.code || 'year'}-${fullName}.pdf` };
  }

  async renderBatchPdf(schoolId: string, filters: any = {}) {
    const cards = await this.prisma.reportCard.findMany({
      where: this.reportCardFilter(schoolId, filters),
      include: { student: true, class: true, academicYear: true, term: true, subjectSnapshots: { include: { subject: true } } },
      orderBy: [{ class: { name: 'asc' } }, { student: { lastName: 'asc' } }],
    });
    if (cards.length === 0) throw new BadRequestException('No report cards found for the selected batch.');
    // School branding, template and grading key are identical for every card
    // in the batch, and card hydration is mostly I/O. Load the shared context
    // once and hydrate with bounded concurrency so large batches neither repeat
    // those three queries per student nor open an unbounded number of them.
    const context = await this.hydrateSchoolContext(schoolId);
    const dataList = new Array(cards.length);
    let cursor = 0;
    const workerCount = Math.min(6, cards.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (cursor < cards.length) {
          const index = cursor++;
          dataList[index] = await this.hydrateCardData(cards[index], context);
        }
      }),
    );
    const buffer = await this.pdf.renderReportCardsPdf(dataList);
    return { buffer, filename: `report-cards-${new Date().toISOString().slice(0, 10)}.pdf`, count: cards.length };
  }

  private reportCardFilter(schoolId: string, filters: any = {}) {
    const where: any = { schoolId };
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;
    if (filters.termId === null) where.termId = null;
    else if (filters.termId) where.termId = filters.termId;
    if (filters.classId) where.classId = filters.classId;
    if (filters.studentId) where.studentId = filters.studentId;
    if (filters.status) where.status = filters.status;
    if (Array.isArray(filters.studentIds) && filters.studentIds.length > 0) where.studentId = { in: filters.studentIds };
    return where;
  }

  async renderTranscriptPdf(schoolId: string, studentId: string, actor?: { id: string; roles?: string[] }) {
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (scope.isTeacher && !scope.isManager) await this.access.assertStudentAccess(schoolId, scope, studentId);
    }

    const student = await this.prisma.student.findFirst({
      where: { id: studentId, schoolId },
      select: { id: true, firstName: true, lastName: true, studentNumber: true, dateOfBirth: true, gender: true },
    });
    if (!student) throw new NotFoundException('Student not found.');

    const results = await this.prisma.subjectResult.findMany({
      where: { schoolId, studentId, status: { in: ['PUBLISHED', 'LOCKED'] } },
      include: {
        subject: { select: { name: true, code: true } },
        academicYear: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
        class: { select: { name: true } },
      },
      orderBy: [{ academicYear: { startDate: 'asc' } }, { term: { startDate: 'asc' } }, { subject: { name: 'asc' } }],
    });

    const overallResults = await this.prisma.overallResult.findMany({
      where: { schoolId, studentId, status: { in: ['PUBLISHED', 'LOCKED'] } },
      include: {
        academicYear: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
      },
    });

    const overallMap = new Map<string, any>();
    for (const o of overallResults) {
      const key = `${o.academicYearId}:${o.termId || '__annual__'}`;
      overallMap.set(key, o);
    }

    const yearMap = new Map<string, Map<string, any[]>>();
    for (const r of results) {
      const yearName = r.academicYear?.name || 'Unknown Year';
      const termKey = r.term?.name || 'Annual';
      if (!yearMap.has(yearName)) yearMap.set(yearName, new Map());
      const termMap = yearMap.get(yearName)!;
      if (!termMap.has(termKey)) termMap.set(termKey, []);
      termMap.get(termKey)!.push(r);
    }

    const yearGroups: any[] = [];
    for (const [yearName, termMap] of yearMap) {
      const terms: any[] = [];
      let yearTotal = 0;
      let yearCount = 0;
      let lastYearId = '';

      for (const [termName, termResults] of termMap) {
        const key = `${termResults[0].academicYearId}:${termResults[0].termId || '__annual__'}`;
        const overall = overallMap.get(key);
        lastYearId = termResults[0].academicYearId;
        const rows = termResults.map((r) => ({
          subjectName: r.subject?.name || 'Subject',
          subjectCode: r.subject?.code || '',
          percentage: r.percentage,
          grade: r.grade,
          remark: r.remark,
          teacherName: null as string | null,
        }));

        if (overall?.averagePercentage != null) {
          yearTotal += overall.averagePercentage;
          yearCount++;
        }

        terms.push({
          termName,
          className: termResults[0]?.class?.name || null,
          results: rows,
          average: overall?.averagePercentage != null ? Number(overall.averagePercentage).toFixed(1) : null,
          position: overall?.position ? `${overall.position}${ordinalSuffix(overall.position)}` : null,
        });
      }

      const annualKey = `${lastYearId}:__annual__`;
      const annualOverall = overallMap.get(annualKey);

      yearGroups.push({
        yearName,
        terms,
        yearAverage: yearCount > 0 ? (yearTotal / yearCount).toFixed(1) : null,
        promotionStatus: annualOverall?.remark || null,
      });
    }

    const currentEnrollment = await this.prisma.enrollment.findFirst({
      where: { studentId, status: 'ACTIVE' },
      include: { class: { select: { name: true } } },
    });

    const context = await this.hydrateSchoolContext(schoolId);

    const data = {
      school: {
        id: schoolId,
        name: context.liveSchool?.name || 'School',
        motto: context.liveSchool?.motto || null,
        logo: context.liveSchool?.logo || null,
        logoAssetId: context.liveSchool?.logoAssetId || null,
        signatureUrl: context.liveSchool?.signatureUrl || null,
        signatureAssetId: context.liveSchool?.signatureAssetId || null,
        stampUrl: context.liveSchool?.stampUrl || null,
        stampAssetId: context.liveSchool?.stampAssetId || null,
      },
      studentName: [student.firstName, student.lastName].filter(Boolean).join(' '),
      studentNumber: student.studentNumber,
      dateOfBirth: student.dateOfBirth,
      gender: student.gender,
      currentClass: currentEnrollment?.class?.name || null,
      yearGroups,
    };

    const buffer = await this.pdf.renderTranscriptPdf(data);
    const fullName = [student.firstName, student.lastName].filter(Boolean).join('_') || 'student';
    return { buffer, filename: `transcript-${fullName}.pdf` };
  }
}

function ordinalSuffix(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}
