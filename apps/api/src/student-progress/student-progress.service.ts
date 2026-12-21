import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

export interface ProgressFilters {
  academicYearId?: string;
  termId?: string;
  subjectId?: string;
  from?: string;
  to?: string;
}

const GOAL_CATEGORIES = ['ACADEMIC', 'ATTENDANCE', 'ASSIGNMENT', 'PERSONAL_DEVELOPMENT', 'GENERAL'];
const GOAL_STATUSES = ['ACTIVE', 'COMPLETED', 'PAUSED', 'CANCELLED'];
const ACHIEVEMENT_CATEGORIES = [
  'ACADEMIC',
  'ATTENDANCE',
  'SPORTS',
  'LEADERSHIP',
  'ARTS',
  'COMMUNITY',
  'EXTRACURRICULAR',
  'OTHER',
];
const FEEDBACK_CATEGORIES = ['FEEDBACK', 'PRAISE', 'IMPROVEMENT', 'CONDUCT', 'BEHAVIOUR', 'GENERAL'];
const RESOURCE_TYPES = ['NOTE', 'SLIDES', 'WORKSHEET', 'PAST_QUESTION', 'VIDEO', 'LINK', 'BOOK', 'OTHER'];
const PRESENT_LIKE = new Set(['PRESENT', 'LATE', 'LEFT_EARLY']);

function round1(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  return Math.round(Number(value) * 10) / 10;
}

function clampText(value: unknown, max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function parseOptionalDate(value?: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toDayStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function directionFor(delta: number | null) {
  if (delta === null) return 'INSUFFICIENT_DATA';
  if (delta >= 2) return 'IMPROVING';
  if (delta <= -2) return 'DECLINING';
  return 'STABLE';
}

function trendLabel(direction: string) {
  return direction === 'IMPROVING'
    ? 'Improving'
    : direction === 'DECLINING'
      ? 'Needs attention'
      : direction === 'STABLE'
        ? 'Stable'
        : 'Not enough data yet';
}

@Injectable()
export class StudentProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // Profile access
  // ---------------------------------------------------------------------------

  private async loadStudent(schoolId: string, studentId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, schoolId },
      include: {
        enrollments: {
          where: { status: 'ACTIVE' },
          include: { class: true, section: true, academicYear: true, term: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });
    if (!student) throw new NotFoundException('Student not found in this school.');
    return student;
  }

  // ---------------------------------------------------------------------------
  // Progress analytics - every figure is derived from stored school records.
  // ---------------------------------------------------------------------------

  async getProgress(
    schoolId: string,
    studentId: string,
    filters: ProgressFilters = {},
    audience: 'student' | 'guardian' | 'staff' = 'student',
    preloadedStudent?: any,
  ) {
    const student = preloadedStudent ?? (await this.loadStudent(schoolId, studentId));
    const enrollment: any = student.enrollments?.[0] ?? null;
    const effectiveYearId = filters.academicYearId || enrollment?.academicYearId || null;
    const selectedTermId = filters.termId || null;
    const selectedSubjectId = filters.subjectId || null;
    const fromDate = parseOptionalDate(filters.from);
    const toDate = parseOptionalDate(filters.to);
    if (toDate) toDate.setHours(23, 59, 59, 999);

    const attendanceWhere: any = {
      schoolId,
      studentId,
      session: {
        schoolId,
        status: { not: 'CANCELLED' },
        ...(effectiveYearId ? { academicYearId: effectiveYearId } : {}),
      },
    };

    const resourceAnd: any[] = [{ OR: [{ classId: null }, ...(enrollment ? [{ classId: enrollment.classId }] : [])] }];
    if (enrollment?.sectionId) {
      resourceAnd.push({ OR: [{ sectionId: null }, { sectionId: enrollment.sectionId }] });
    } else {
      resourceAnd.push({ sectionId: null });
    }
    if (effectiveYearId) {
      resourceAnd.push({ OR: [{ academicYearId: null }, { academicYearId: effectiveYearId }] });
    }
    if (selectedSubjectId) {
      resourceAnd.push({ OR: [{ subjectId: null }, { subjectId: selectedSubjectId }] });
    }

    const today = toDayStart(new Date());

    const [
      subjectResults,
      scoreRows,
      overallResults,
      attendanceRows,
      assignments,
      examSessions,
      achievements,
      feedbackRows,
      reportCards,
      resources,
      goals,
      template,
      academicYears,
      terms,
      calendarEvents,
    ] = await Promise.all([
      this.prisma.subjectResult.findMany({
        where: {
          schoolId,
          studentId,
          status: 'PUBLISHED',
          ...(effectiveYearId ? { academicYearId: effectiveYearId } : {}),
          ...(selectedSubjectId ? { subjectId: selectedSubjectId } : {}),
        },
        include: { subject: true, term: true, academicYear: true },
      }),
      this.prisma.studentAssessmentScore.findMany({
        where: {
          schoolId,
          studentId,
          status: { in: ['VALIDATED', 'APPROVED', 'LOCKED'] },
          assessment: {
            schoolId,
            status: { in: ['APPROVED', 'PUBLISHED', 'LOCKED'] },
            ...(effectiveYearId ? { academicYearId: effectiveYearId } : {}),
            ...(selectedSubjectId ? { subjectId: selectedSubjectId } : {}),
          },
        },
        include: {
          assessment: {
            include: { subject: true, assessmentType: true, term: true, academicYear: true },
          },
        },
      }),
      this.prisma.overallResult.findMany({
        where: {
          schoolId,
          studentId,
          status: 'PUBLISHED',
          ...(effectiveYearId ? { academicYearId: effectiveYearId } : {}),
        },
        include: { term: true, academicYear: true },
      }),
      this.prisma.studentAttendance.findMany({
        where: attendanceWhere,
        include: {
          session: {
            select: {
              id: true,
              date: true,
              termId: true,
              academicYearId: true,
              status: true,
              term: { select: { id: true, name: true, sequence: true } },
            },
          },
        },
      }),
      enrollment
        ? this.prisma.classAssignment.findMany({
            where: {
              schoolId,
              status: 'PUBLISHED',
              classId: enrollment.classId,
              sectionId: enrollment.sectionId ?? null,
              ...(effectiveYearId ? { academicYearId: effectiveYearId } : {}),
              ...(selectedSubjectId ? { subjectId: selectedSubjectId } : {}),
              ...(selectedTermId
                ? { OR: [{ termId: selectedTermId }, { termId: null }] }
                : {}),
            },
            include: {
              subject: { select: { id: true, name: true, code: true } },
              term: { select: { id: true, name: true } },
              submissions: { where: { studentId } },
            },
            orderBy: { dueDate: 'asc' },
          })
        : Promise.resolve([] as any[]),
      enrollment
        ? this.prisma.examinationSession.findMany({
            where: {
              classId: enrollment.classId,
              ...(enrollment.sectionId ? { sectionId: enrollment.sectionId } : {}),
              date: { gte: today },
              status: { not: 'CANCELLED' },
              period: {
                schoolId,
                isPublished: true,
                ...(effectiveYearId ? { academicYearId: effectiveYearId } : {}),
                ...(selectedTermId ? { termId: selectedTermId } : {}),
              },
            },
            include: {
              subject: { select: { id: true, name: true, code: true } },
              room: { select: { id: true, name: true } },
              period: { select: { id: true, name: true, startDate: true, endDate: true } },
            },
            orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
            take: 20,
          })
        : Promise.resolve([] as any[]),
      this.prisma.studentAchievement.findMany({
        where: { schoolId, studentId, status: 'PUBLISHED' },
        orderBy: { achievedOn: 'desc' },
        take: 30,
      }),
      this.prisma.studentFeedback.findMany({
        where: {
          schoolId,
          studentId,
          status: 'PUBLISHED',
          ...(audience === 'student'
            ? { visibleToStudent: true }
            : audience === 'guardian'
              ? { visibleToGuardians: true }
              : {}),
        },
        include: {
          teacher: { select: { id: true, firstName: true, lastName: true, photoUrl: true, photoAssetId: true } },
          subject: { select: { id: true, name: true, code: true } },
        },
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
        take: 50,
      }),
      this.prisma.reportCard.findMany({
        where: { schoolId, studentId, status: 'PUBLISHED' },
        include: {
          term: { select: { id: true, name: true } },
          subjectSnapshots: {
            include: { subject: { select: { id: true, name: true } } },
          },
        },
        orderBy: [{ publishedAt: 'desc' }, { updatedAt: 'desc' }],
        take: 8,
      }),
      this.prisma.learningResource.findMany({
        where: {
          schoolId,
          status: 'PUBLISHED',
          AND: [
            ...resourceAnd,
            ...(selectedTermId
              ? [{ OR: [{ termId: null }, { termId: selectedTermId }] }]
              : []),
          ],
        },
        include: {
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.studentGoal.findMany({
        where: {
          schoolId,
          studentId,
          ...(selectedSubjectId ? { OR: [{ subjectId: selectedSubjectId }, { subjectId: null }] } : {}),
        },
        include: { subject: { select: { id: true, name: true } } },
        orderBy: [{ status: 'asc' }, { targetDate: 'asc' }, { createdAt: 'desc' }],
      }),
      this.prisma.reportCardTemplate.findUnique({
        where: { schoolId },
        select: { showPosition: true },
      }),
      this.prisma.academicYear.findMany({
        where: { schoolId },
        select: { id: true, name: true, isCurrent: true, startDate: true, endDate: true },
        orderBy: { startDate: 'desc' },
      }),
      this.prisma.term.findMany({
        where: { academicYear: { schoolId } },
        select: {
          id: true,
          name: true,
          sequence: true,
          academicYearId: true,
          startDate: true,
          endDate: true,
          academicYear: { select: { name: true, startDate: true } },
        },
        orderBy: [{ academicYear: { startDate: 'asc' } }, { sequence: 'asc' }],
      }),
      enrollment
        ? this.prisma.academicCalendar.findMany({
            where: {
              schoolId,
              status: 'PUBLISHED',
              startDate: { gte: today },
              ...(effectiveYearId ? { academicYearId: effectiveYearId } : {}),
            },
            orderBy: { startDate: 'asc' },
            take: 8,
          })
        : Promise.resolve([] as any[]),
    ]);

    // ---- Verified assessment points (component rows aggregated per assessment) ----
    const scoreGroups = new Map<string, any[]>();
    for (const row of scoreRows) {
      const key = row.assessmentId;
      if (!scoreGroups.has(key)) scoreGroups.set(key, []);
      scoreGroups.get(key)!.push(row);
    }
    const assessmentPoints: any[] = [];
    for (const rows of scoreGroups.values()) {
      const assessment: any = rows[0].assessment;
      let rawSum = 0;
      let maxSum = 0;
      let hasRaw = false;
      for (const row of rows) {
        if (row.rawScore !== null && row.rawScore !== undefined) {
          rawSum += Number(row.rawScore);
          maxSum += Number(row.maximumScore) || 0;
          hasRaw = true;
        } else if (row.percentage !== null && row.percentage !== undefined) {
          rawSum += Number(row.percentage);
          maxSum += 100;
          hasRaw = true;
        }
      }
      const percentage = hasRaw && maxSum > 0 ? round1((rawSum / maxSum) * 100) : null;
      if (percentage === null) continue;
      const date =
        assessment.startDate ||
        assessment.endDate ||
        assessment.createdAt ||
        new Date(0);
      assessmentPoints.push({
        id: `assessment:${assessment.id}`,
        assessmentId: assessment.id,
        label: assessment.name,
        subjectId: assessment.subjectId,
        subjectName: assessment.subject?.name || 'Subject',
        date: new Date(date).toISOString(),
        percentage,
        type: assessment.assessmentType?.name || 'Assessment',
        termId: assessment.termId || null,
        termName: assessment.term?.name || null,
        academicYearId: assessment.academicYearId,
        academicYearName: assessment.academicYear?.name || null,
        source: 'ASSESSMENT',
        grade: null,
      });
    }

    const resultPoints = subjectResults.map((row: any) => {
      const date =
        row.publishedAt || row.calculatedAt || row.term?.endDate || row.academicYear?.endDate || row.createdAt;
      return {
        id: `result:${row.id}`,
        assessmentId: null,
        label: `${row.subject?.name || 'Subject'}${row.term?.name ? ` · ${row.term.name}` : ''}`,
        subjectId: row.subjectId,
        subjectName: row.subject?.name || 'Subject',
        date: new Date(date).toISOString(),
        percentage: round1(row.percentage) ?? 0,
        type: row.term?.name ? `${row.term.name} result` : 'Subject result',
        termId: row.termId || null,
        termName: row.term?.name || null,
        academicYearId: row.academicYearId,
        academicYearName: row.academicYear?.name || null,
        source: 'SUBJECT_RESULT',
        grade: row.grade || null,
      };
    });

    const matchesFilters = (point: any) => {
      if (selectedTermId && point.termId !== selectedTermId) return false;
      const pointDate = new Date(point.date);
      if (fromDate && pointDate < fromDate) return false;
      if (toDate && pointDate > toDate) return false;
      return true;
    };

    const trendPoints = [...assessmentPoints, ...resultPoints]
      .filter(matchesFilters)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    // ---- Subject-by-subject performance ----
    const subjectMap = new Map<string, any>();
    const ensureSubject = (subjectId: string, subjectName: string, subjectCode?: string | null) => {
      if (!subjectMap.has(subjectId)) {
        subjectMap.set(subjectId, {
          subjectId,
          subjectName: subjectName || 'Subject',
          subjectCode: subjectCode || null,
          officialResults: [] as any[],
          assessmentPoints: [] as any[],
        });
      }
      return subjectMap.get(subjectId);
    };

    for (const row of subjectResults) {
      const subject: any = row.subject;
      ensureSubject(row.subjectId, subject?.name, subject?.code).officialResults.push(row);
    }
    for (const point of assessmentPoints) {
      ensureSubject(point.subjectId, point.subjectName).assessmentPoints.push(point);
    }

    const subjectPerformance = [...subjectMap.values()].map((entry) => {
      const official = [...entry.officialResults].sort((a: any, b: any) => {
        const aTerm = a.term?.sequence ?? 0;
        const bTerm = b.term?.sequence ?? 0;
        if (a.academicYearId === b.academicYearId && aTerm !== bTerm) return aTerm - bTerm;
        return new Date(a.publishedAt || a.calculatedAt || a.createdAt).getTime() -
          new Date(b.publishedAt || b.calculatedAt || b.createdAt).getTime();
      });
      const points = [...entry.assessmentPoints].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
      );

      let currentPercentage: number | null = null;
      let previousPercentage: number | null = null;
      let currentTermName: string | null = null;
      let currentGrade: string | null = null;
      let source = 'ASSESSMENT';

      if (official.length > 0) {
        source = 'SUBJECT_RESULT';
        const currentRow: any = selectedTermId
          ? official.find((row: any) => row.termId === selectedTermId) || null
          : official[official.length - 1];
        if (currentRow) {
          currentPercentage = round1(currentRow.percentage);
          currentTermName = currentRow.term?.name || null;
          currentGrade = currentRow.grade || null;
          const currentIndex = official.findIndex((row: any) => row.id === currentRow.id);
          const previousRow = currentIndex > 0 ? official[currentIndex - 1] : null;
          previousPercentage = previousRow ? round1(previousRow.percentage) : null;
        }
      }
      if (currentPercentage === null && points.length > 0) {
        const currentPoint = selectedTermId
          ? points.filter((point) => point.termId === selectedTermId).slice(-1)[0]
          : points[points.length - 1];
        if (currentPoint) {
          currentPercentage = round1(currentPoint.percentage);
          currentTermName = currentPoint.termName || null;
          const currentIndex = points.findIndex((p) => p.id === currentPoint.id);
          previousPercentage = currentIndex > 0 ? round1(points[currentIndex - 1].percentage) : null;
        }
      }

      const change =
        currentPercentage !== null && previousPercentage !== null
          ? round1(currentPercentage - previousPercentage)
          : null;
      const trend = directionFor(change);
      const needsImprovement =
        currentPercentage !== null &&
        (currentPercentage < 50 || (change !== null && change <= -5 && currentPercentage < 65));

      return {
        subjectId: entry.subjectId,
        subjectName: entry.subjectName,
        subjectCode: entry.subjectCode,
        currentPercentage,
        previousPercentage,
        change,
        trend,
        trendLabel: trendLabel(trend),
        assessmentsCount: points.length,
        hasOfficialResult: official.length > 0,
        source,
        latestResult: official.length
          ? (() => {
              const latest = selectedTermId
                ? official.find((row: any) => row.termId === selectedTermId) || null
                : official[official.length - 1];
              return latest
                ? {
                    percentage: round1(latest.percentage),
                    grade: latest.grade || null,
                    termId: latest.termId || null,
                    termName: latest.term?.name || null,
                    publishedAt: latest.publishedAt || latest.calculatedAt || null,
                    remark: latest.remark || null,
                  }
                : null;
            })()
          : points.length
            ? {
                percentage: currentPercentage,
                grade: null,
                termId: null,
                termName: currentTermName,
                publishedAt: points[points.length - 1].date,
                remark: null,
              }
            : null,
        needsImprovement,
      };
    });

    subjectPerformance.sort((a, b) => {
      if (a.currentPercentage === null && b.currentPercentage === null) return 0;
      if (a.currentPercentage === null) return 1;
      if (b.currentPercentage === null) return -1;
      return b.currentPercentage - a.currentPercentage;
    });

    const subjectsWithPerformance = subjectPerformance.filter((row) => row.currentPercentage !== null);
    const bestSubjects = [...subjectsWithPerformance]
      .sort((a, b) => (b.currentPercentage as number) - (a.currentPercentage as number))
      .slice(0, 3);
    const improvementSubjects = subjectPerformance
      .filter((row) => row.change !== null && row.change > 0)
      .sort((a, b) => (b.change as number) - (a.change as number));
    const subjectsNeedingImprovement = subjectPerformance.filter((row) => row.needsImprovement);

    // ---- Term / previous comparisons ----
    const sortedOverall = [...overallResults].sort((a: any, b: any) => {
      const aTerm = a.term?.sequence ?? 0;
      const bTerm = b.term?.sequence ?? 0;
      if (a.academicYearId === b.academicYearId && aTerm !== bTerm) return aTerm - bTerm;
      return new Date(a.publishedAt || a.calculatedAt || a.createdAt).getTime() -
        new Date(b.publishedAt || b.calculatedAt || b.createdAt).getTime();
    });

    let currentOverall: any = null;
    let previousOverall: any = null;
    if (selectedTermId) {
      currentOverall = sortedOverall.find((row: any) => row.termId === selectedTermId) || null;
      if (currentOverall) {
        const index = sortedOverall.findIndex((row: any) => row.id === currentOverall.id);
        previousOverall = index > 0 ? sortedOverall[index - 1] : null;
      }
    } else if (sortedOverall.length) {
      currentOverall = sortedOverall[sortedOverall.length - 1];
      previousOverall = sortedOverall.length > 1 ? sortedOverall[sortedOverall.length - 2] : null;
    }

    let currentAverage: number | null =
      currentOverall?.averagePercentage !== undefined
        ? round1(currentOverall.averagePercentage)
        : null;
    let previousAverage: number | null =
      previousOverall?.averagePercentage !== undefined
        ? round1(previousOverall.averagePercentage)
        : null;
    let comparisonBasis = currentOverall ? 'OVERALL_RESULT' : 'SUBJECT_AVERAGE';

    if (currentAverage === null && subjectsWithPerformance.length > 0) {
      const values = subjectsWithPerformance
        .map((row) => row.currentPercentage as number)
        .filter((value) => value !== null);
      currentAverage = round1(values.reduce((sum, value) => sum + value, 0) / values.length);
      const previousValues = subjectPerformance
        .map((row) => row.previousPercentage)
        .filter((value): value is number => value !== null);
      if (previousValues.length > 0) {
        previousAverage = round1(previousValues.reduce((sum, value) => sum + value, 0) / previousValues.length);
      }
    }

    if (currentAverage === null && trendPoints.length > 0) {
      currentAverage = round1(trendPoints[trendPoints.length - 1].percentage);
      comparisonBasis = 'TREND_POINT';
    }

    let change =
      currentAverage !== null && previousAverage !== null
        ? round1(currentAverage - previousAverage)
        : null;
    if (change === null && trendPoints.length >= 2) {
      const first = round1(trendPoints[0].percentage) ?? 0;
      const last = round1(trendPoints[trendPoints.length - 1].percentage) ?? 0;
      change = round1(last - first);
      if (currentAverage === null) currentAverage = last;
      if (previousAverage === null) previousAverage = first;
      comparisonBasis = 'TREND_POINTS';
    }
    const trendDirection = directionFor(change);

    // Term-by-term summaries
    const termResultMap = new Map<string, { termId: string | null; termName: string; academicYearName: string | null; values: number[]; officialAverage: number | null; sequence: number }>();
    for (const row of subjectResults as any[]) {
      const key = row.termId || `${row.academicYearId}:year`;
      if (!termResultMap.has(key)) {
        termResultMap.set(key, {
          termId: row.termId || null,
          termName: row.term?.name || 'Annual',
          academicYearName: row.academicYear?.name || null,
          values: [],
          officialAverage: null,
          sequence: row.term?.sequence ?? 0,
        });
      }
      termResultMap.get(key)!.values.push(Number(row.percentage));
    }
    for (const row of sortedOverall as any[]) {
      const key = row.termId || `${row.academicYearId}:year`;
      const entry = termResultMap.get(key) || {
        termId: row.termId || null,
        termName: row.term?.name || 'Annual',
        academicYearName: row.academicYear?.name || null,
        values: [],
        officialAverage: null,
        sequence: row.term?.sequence ?? 0,
      };
      entry.officialAverage = round1(row.averagePercentage);
      termResultMap.set(key, entry);
    }
    const termComparison = [...termResultMap.values()]
      .sort((a, b) => {
        if (a.sequence !== b.sequence) return a.sequence - b.sequence;
        return a.termName.localeCompare(b.termName);
      })
      .map((entry) => {
        const average =
          entry.officialAverage !== null
            ? entry.officialAverage
            : entry.values.length
              ? round1(entry.values.reduce((sum, value) => sum + value, 0) / entry.values.length)
              : null;
        return {
          termId: entry.termId,
          termName: entry.termName,
          academicYearName: entry.academicYearName,
          average,
          subjectsCount: entry.values.length,
          source: entry.officialAverage !== null ? 'OVERALL_RESULT' : 'SUBJECT_RESULT',
        };
      })
      .map((entry, index, array) => {
        const previous = index > 0 ? array[index - 1] : null;
        const delta =
          previous && entry.average !== null && previous.average !== null
            ? round1(entry.average - previous.average)
            : null;
        return {
          ...entry,
          previousAverage: previous?.average ?? null,
          change: delta,
          trend: directionFor(delta),
        };
      });

    // Highest / lowest published subject results
    const scopedResults = selectedTermId
      ? subjectResults.filter((row: any) => row.termId === selectedTermId)
      : subjectResults;
    const resultCards = scopedResults.map((row: any) => ({
      id: row.id,
      subjectId: row.subjectId,
      subjectName: row.subject?.name || 'Subject',
      percentage: round1(row.percentage),
      grade: row.grade || null,
      termName: row.term?.name || null,
      publishedAt: row.publishedAt || row.calculatedAt || null,
    }));
    const highestResult = resultCards.length
      ? resultCards.reduce((best, item) => ((item.percentage ?? -1) > (best.percentage ?? -1) ? item : best))
      : null;
    const lowestResult = resultCards.length
      ? resultCards.reduce((worst, item) => ((item.percentage ?? 101) < (worst.percentage ?? 101) ? item : worst))
      : null;

    // ---- Attendance consistency ----
    const allAttendanceRows = [...attendanceRows]
      .filter((row: any) => {
        const date = new Date(row.session?.date);
        if (fromDate && date < fromDate) return false;
        if (toDate && date > toDate) return false;
        if (selectedTermId && row.session?.termId !== selectedTermId) return false;
        return true;
      })
      .sort((a: any, b: any) => new Date(a.session.date).getTime() - new Date(b.session.date).getTime());

    const summarizeAttendance = (rows: any[]) => {
      const byStatus: Record<string, number> = {
        PRESENT: 0,
        ABSENT: 0,
        LATE: 0,
        EXCUSED: 0,
        AUTHORIZED_ABSENCE: 0,
        LEFT_EARLY: 0,
      };
      let presentLike = 0;
      for (const row of rows) {
        byStatus[row.status] = (byStatus[row.status] || 0) + 1;
        if (PRESENT_LIKE.has(String(row.status))) presentLike += 1;
      }
      const total = rows.length;
      const rate = total > 0 ? round1((presentLike / total) * 100) : null;
      return { total, byStatus, presentLike, rate };
    };

    const attendanceCurrent = summarizeAttendance(allAttendanceRows);

    let previousAttendance: any = null;
    if (selectedTermId) {
      const selectedTerm = (terms as any[]).find((term) => term.id === selectedTermId);
      if (selectedTerm) {
        const yearTerms = (terms as any[]).filter(
          (term) => term.academicYearId === selectedTerm.academicYearId,
        );
        const index = yearTerms.findIndex((term) => term.id === selectedTermId);
        const previousTerm = index > 0 ? yearTerms[index - 1] : null;
        if (previousTerm) {
          const previousRows = attendanceRows.filter(
            (row: any) => row.session?.termId === previousTerm.id,
          );
          const summary = summarizeAttendance(previousRows);
          previousAttendance = { ...summary, termId: previousTerm.id, termName: previousTerm.name };
        }
      }
    }
    const attendanceChange =
      attendanceCurrent.rate !== null && previousAttendance?.rate !== null && previousAttendance?.rate !== undefined
        ? round1(attendanceCurrent.rate - previousAttendance.rate)
        : null;
    const attendanceConsistency =
      attendanceCurrent.rate === null
        ? 'NO_DATA'
        : attendanceCurrent.rate >= 95
          ? 'EXCELLENT'
          : attendanceCurrent.rate >= 85
            ? 'GOOD'
            : attendanceCurrent.rate >= 70
              ? 'NEEDS_ATTENTION'
              : 'LOW';

    // Monthly attendance timeline for the selected scope
    const monthMap = new Map<string, any[]>();
    for (const row of allAttendanceRows) {
      const date = new Date(row.session.date);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      if (!monthMap.has(key)) monthMap.set(key, []);
      monthMap.get(key)!.push(row);
    }
    const attendanceTimeline = [...monthMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, rows]) => {
        const summary = summarizeAttendance(rows);
        const [year, month] = key.split('-').map(Number);
        return {
          key,
          label: new Date(year, month - 1, 1).toLocaleDateString('en-US', {
            month: 'short',
            year: '2-digit',
          }),
          total: summary.total,
          present: summary.byStatus.PRESENT || 0,
          late: summary.byStatus.LATE || 0,
          absent: summary.byStatus.ABSENT || 0,
          excused: summary.byStatus.EXCUSED || 0,
          rate: summary.rate,
        };
      });

    const attendanceSummary = {
      available: attendanceCurrent.total > 0,
      totalRecords: attendanceCurrent.total,
      present: attendanceCurrent.byStatus.PRESENT || 0,
      absent: attendanceCurrent.byStatus.ABSENT || 0,
      late: attendanceCurrent.byStatus.LATE || 0,
      excused: attendanceCurrent.byStatus.EXCUSED || 0,
      authorizedAbsence: attendanceCurrent.byStatus.AUTHORIZED_ABSENCE || 0,
      leftEarly: attendanceCurrent.byStatus.LEFT_EARLY || 0,
      byStatus: attendanceCurrent.byStatus,
      rate: attendanceCurrent.rate,
      previousRate: previousAttendance?.rate ?? null,
      previousTermName: previousAttendance?.termName ?? null,
      change: attendanceChange,
      consistency: attendanceConsistency,
      timeline: attendanceTimeline,
    };

    // ---- Assignment completion ----
    const now = new Date();
    const assignmentRows = (assignments as any[]).map((assignment) => {
      const submission = assignment.submissions?.[0] || null;
      const completed = Boolean(submission);
      const due = assignment.dueDate ? new Date(assignment.dueDate) : null;
      const overdue = !completed && Boolean(due && due < now);
      return {
        id: assignment.id,
        title: assignment.title,
        subjectId: assignment.subjectId,
        subjectName: assignment.subject?.name || 'Subject',
        dueDate: assignment.dueDate,
        completed,
        status: submission?.status || null,
        submittedAt: submission?.submittedAt || null,
        grade: submission?.grade || null,
        feedback: submission?.feedback || null,
        overdue,
        upcoming: !completed && Boolean(due && due >= now),
      };
    });
    const assignmentTotal = assignmentRows.length;
    const assignmentCompleted = assignmentRows.filter((row) => row.completed).length;
    const assignmentLate = assignmentRows.filter((row) => row.status === 'LATE').length;
    const assignmentPending = assignmentRows.filter((row) => !row.completed).length;
    const assignmentOverdue = assignmentRows.filter((row) => row.overdue).length;
    const assignmentCompletionRate =
      assignmentTotal > 0 ? round1((assignmentCompleted / assignmentTotal) * 100) : null;

    const assignmentSummary = {
      available: assignmentTotal > 0,
      total: assignmentTotal,
      completed: assignmentCompleted,
      pending: assignmentPending,
      overdue: assignmentOverdue,
      late: assignmentLate,
      completionRate: assignmentCompletionRate,
      items: assignmentRows,
      upcoming: assignmentRows
        .filter((row) => !row.completed)
        .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
        .slice(0, 5),
    };

    // ---- Exams / events ----
    const upcomingExams = (examSessions as any[]).map((session) => ({
      id: session.id,
      subjectId: session.subjectId,
      subjectName: session.subject?.name || 'Subject',
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
      roomName: session.room?.name || null,
      periodLabel: null,
      examPeriodName: session.period?.name || null,
      instructions: session.instructions || null,
    }));

    const upcomingEvents = [
      ...upcomingExams.map((exam) => ({
        id: `exam:${exam.id}`,
        type: 'EXAMINATION',
        title: `${exam.subjectName} examination`,
        date: exam.date,
        startTime: exam.startTime,
        endTime: exam.endTime,
        subtitle: [exam.examPeriodName, exam.roomName].filter(Boolean).join(' · ') || null,
      })),
      ...(calendarEvents as any[]).map((event) => ({
        id: `calendar:${event.id}`,
        type: event.type || 'EVENT',
        title: event.title,
        date: event.startDate,
        endDate: event.endDate,
        subtitle: event.description || null,
      })),
    ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    // ---- Achievements, feedback, resources ----
    const achievementRows = (achievements as any[]).map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      category: row.category,
      achievedOn: row.achievedOn,
      certificateUrl: row.certificateUrl,
    }));

    const reportCardFeedback = (reportCards as any[]).flatMap((card) => {
      const entries: any[] = [];
      if (card.teacherComment) {
        entries.push({
          id: `report-card-${card.id}-teacher`,
          title: card.classTeacherName ? `Class teacher remark · ${card.term?.name || ''}`.trim() : 'Class teacher remark',
          content: card.teacherComment,
          category: 'REMARK',
          teacherName: card.classTeacherName || 'Class Teacher',
          subjectName: null,
          termName: card.term?.name || null,
          publishedAt: card.publishedAt || card.issueDate || card.updatedAt,
          source: 'REPORT_CARD',
        });
      }
      if (card.principalComment) {
        entries.push({
          id: `report-card-${card.id}-principal`,
          title: card.headTeacherName ? `Head teacher remark · ${card.term?.name || ''}`.trim() : 'Head teacher remark',
          content: card.principalComment,
          category: 'REMARK',
          teacherName: card.headTeacherName || 'Head Teacher',
          subjectName: null,
          termName: card.term?.name || null,
          publishedAt: card.publishedAt || card.issueDate || card.updatedAt,
          source: 'REPORT_CARD',
        });
      }
      for (const snapshot of card.subjectSnapshots || []) {
        if (snapshot.teacherComment) {
          entries.push({
            id: `report-card-${card.id}-subject-${snapshot.subjectId}`,
            title: `${snapshot.subject?.name || 'Subject'} remark`,
            content: snapshot.teacherComment,
            category: 'SUBJECT_REMARK',
            teacherName: card.classTeacherName || 'Subject Teacher',
            subjectName: snapshot.subject?.name || null,
            termName: card.term?.name || null,
            publishedAt: card.publishedAt || card.issueDate || card.updatedAt,
            source: 'REPORT_CARD',
          });
        }
      }
      return entries;
    });

    const feedback = [
      ...(feedbackRows as any[]).map((row) => ({
        id: row.id,
        title: row.title || 'Teacher feedback',
        content: row.content,
        category: row.category,
        teacherId: row.teacherId || null,
        teacherName: row.teacher
          ? `${row.teacher.firstName} ${row.teacher.lastName}`.trim()
          : null,
        subjectId: row.subjectId || null,
        subjectName: row.subject?.name || null,
        termId: row.termId || null,
        termName: null,
        publishedAt: row.publishedAt || row.createdAt,
        source: 'FEEDBACK',
      })),
      ...reportCardFeedback,
    ].sort(
      (a, b) =>
        new Date(b.publishedAt || 0).getTime() - new Date(a.publishedAt || 0).getTime(),
    );

    const learningResources = (resources as any[]).map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      type: row.type,
      url: row.url,
      subjectId: row.subjectId || null,
      subjectName: row.subject?.name || null,
      teacherName: row.teacher
        ? `${row.teacher.firstName} ${row.teacher.lastName}`.trim()
        : null,
      classId: row.classId || null,
      sectionId: row.sectionId || null,
      createdAt: row.createdAt,
    }));

    // ---- Growth indicators ----
    const behaviourFeedback = feedback.filter((item) =>
      ['CONDUCT', 'BEHAVIOUR'].includes(String(item.category).toUpperCase()),
    );
    const completedGoals = (goals as any[]).filter((goal) => goal.status === 'COMPLETED').length;
    const growthIndicators = [
      {
        key: 'academics',
        label: 'Academic growth',
        available: currentAverage !== null,
        value: currentAverage,
        change,
        direction: trendDirection,
        statusLabel: trendLabel(trendDirection),
        detail:
          currentAverage === null
            ? 'Published results or verified assessment scores will appear here once your school releases them.'
            : change === null
              ? `Current average ${currentAverage}%. More than one published period is needed to measure change.`
              : `${change > 0 ? '+' : ''}${change} points compared with the previous period (${previousAverage}% → ${currentAverage}%).`,
      },
      {
        key: 'attendance',
        label: 'Attendance consistency',
        available: attendanceSummary.available,
        value: attendanceSummary.rate,
        change: attendanceSummary.change,
        direction: directionFor(attendanceSummary.change),
        statusLabel:
          attendanceSummary.consistency === 'NO_DATA'
            ? 'No attendance records yet'
            : attendanceSummary.consistency === 'EXCELLENT'
              ? 'Excellent'
              : attendanceSummary.consistency === 'GOOD'
                ? 'Good'
                : attendanceSummary.consistency === 'NEEDS_ATTENTION'
                  ? 'Needs attention'
                  : 'Low',
        detail:
          attendanceSummary.rate === null
            ? 'Attendance records will appear after your teacher marks the first register.'
            : `${attendanceSummary.present + attendanceSummary.late} present or late out of ${attendanceSummary.totalRecords} recorded sessions.`,
      },
      {
        key: 'assignments',
        label: 'Assignment completion',
        available: assignmentSummary.available,
        value: assignmentSummary.completionRate,
        change: null,
        direction: 'INSUFFICIENT_DATA',
        statusLabel:
          assignmentSummary.completionRate === null
            ? 'No assignments yet'
            : assignmentSummary.completionRate >= 90
              ? 'On track'
              : assignmentSummary.completionRate >= 60
                ? 'Keep going'
                : 'Needs attention',
        detail:
          assignmentSummary.completionRate === null
            ? 'Assignments shared by your teachers will appear here.'
            : `${assignmentSummary.completed} of ${assignmentSummary.total} published assignments submitted${assignmentSummary.overdue ? ` · ${assignmentSummary.overdue} overdue` : ''}.`,
      },
      {
        key: 'participation',
        label: 'Class participation',
        available: false,
        value: null,
        change: null,
        direction: 'INSUFFICIENT_DATA',
        statusLabel: 'Not recorded yet',
        detail:
          'Your school does not record participation separately yet. This indicator will activate when participation records are available.',
      },
      {
        key: 'behaviour',
        label: 'Behaviour & conduct',
        available: behaviourFeedback.length > 0,
        value: behaviourFeedback.length || null,
        change: null,
        direction: 'INSUFFICIENT_DATA',
        statusLabel: behaviourFeedback.length > 0 ? `${behaviourFeedback.length} remark${behaviourFeedback.length === 1 ? '' : 's'} shared` : 'No conduct remarks',
        detail:
          behaviourFeedback.length > 0
            ? 'Based on published conduct or behaviour remarks shared by your teachers.'
            : 'Behaviour remarks from teachers will appear here when shared.',
      },
      {
        key: 'achievements',
        label: 'Achievements & activities',
        available: achievementRows.length > 0,
        value: achievementRows.length || null,
        change: null,
        direction: 'INSUFFICIENT_DATA',
        statusLabel: achievementRows.length > 0 ? `${achievementRows.length} recognised` : 'None recorded yet',
        detail:
          achievementRows.length > 0
            ? 'Recognitions and extracurricular achievements recorded by your school.'
            : 'Achievements, certificates and extracurricular recognitions will appear here once published by your school.',
      },
    ];

    // ---- Deterministic insights computed only from the records above ----
    const insights: any[] = [];
    for (const subject of subjectPerformance) {
      if (subject.change !== null && subject.change >= 3) {
        insights.push({
          type: 'improvement',
          title: `Improved in ${subject.subjectName}`,
          description: `${subject.subjectName} is up ${subject.change} points from ${subject.previousPercentage}% to ${subject.currentPercentage}% compared with the previous result.`,
          subjectId: subject.subjectId,
        });
      } else if (subject.change !== null && subject.change <= -3) {
        insights.push({
          type: 'attention',
          title: `Focus on ${subject.subjectName}`,
          description: `${subject.subjectName} is down ${Math.abs(subject.change)} points from ${subject.previousPercentage}% to ${subject.currentPercentage}%. Review the latest feedback and consider a personal goal.`,
          subjectId: subject.subjectId,
        });
      } else if (
        subject.currentPercentage !== null &&
        subject.currentPercentage >= 75 &&
        (subject.assessmentsCount > 0 || subject.hasOfficialResult)
      ) {
        insights.push({
          type: 'strength',
          title: `Consistent in ${subject.subjectName}`,
          description: `${subject.subjectName} is holding at ${subject.currentPercentage}%. Keep up the steady work.`,
          subjectId: subject.subjectId,
        });
      }
    }
    if (attendanceSummary.rate !== null) {
      if (attendanceSummary.change !== null && attendanceSummary.change <= -5) {
        insights.push({
          type: 'attention',
          title: 'Attendance has decreased',
          description: `Attendance moved from ${attendanceSummary.previousRate}% (${attendanceSummary.previousTermName}) to ${attendanceSummary.rate}% in the selected period.`,
        });
      } else if (attendanceSummary.rate < 85) {
        insights.push({
          type: 'attention',
          title: 'Attendance needs attention',
          description: `You have attended ${attendanceSummary.rate}% of recorded sessions (${attendanceSummary.present + attendanceSummary.late} present or late out of ${attendanceSummary.totalRecords}).`,
        });
      } else if (attendanceSummary.rate >= 95 && attendanceSummary.totalRecords >= 5) {
        insights.push({
          type: 'strength',
          title: 'Attendance is consistent',
          description: `You have attended ${attendanceSummary.rate}% of recorded sessions. Excellent consistency.`,
        });
      }
    }
    if (assignmentSummary.available) {
      if (assignmentSummary.overdue > 0) {
        insights.push({
          type: 'attention',
          title: `${assignmentSummary.overdue} outstanding assignment${assignmentSummary.overdue === 1 ? '' : 's'}`,
          description: `${assignmentSummary.overdue} published assignment${assignmentSummary.overdue === 1 ? ' is' : 's are'} past the due date and not yet submitted.`,
        });
      } else if (assignmentSummary.completionRate === 100) {
        insights.push({
          type: 'strength',
          title: 'All assignments submitted',
          description: `All ${assignmentSummary.total} published assignment${assignmentSummary.total === 1 ? ' has' : 's have'} been submitted on time.`,
        });
      } else if (assignmentSummary.pending > 0) {
        insights.push({
          type: 'info',
          title: `${assignmentSummary.pending} assignment${assignmentSummary.pending === 1 ? '' : 's'} to submit`,
          description: `${assignmentSummary.pending} published assignment${assignmentSummary.pending === 1 ? ' is' : 's are'} still awaiting submission.`,
        });
      }
    }
    if (achievementRows.length > 0) {
      insights.push({
        type: 'strength',
        title: 'Recent recognition',
        description: `${achievementRows[0].title} was recorded on ${new Date(achievementRows[0].achievedOn).toLocaleDateString()}.`,
      });
    }
    if (insights.length === 0) {
      insights.push({
        type: 'info',
        title: 'Your progress story is just getting started',
        description:
          'Published results, verified assessment scores, attendance registers and assignment submissions will generate personalised insights here automatically.',
      });
    }

    // ---- Class position (only where the school report-card policy permits) ----
    const showPosition = template?.showPosition !== false;
    const currentOverallForPosition = selectedTermId
      ? sortedOverall.find((row: any) => row.termId === selectedTermId) || null
      : sortedOverall[sortedOverall.length - 1] || null;
    const classPosition =
      showPosition && currentOverallForPosition?.position
        ? {
            position: currentOverallForPosition.position,
            totalStudents: currentOverallForPosition.totalStudents || null,
            termName: currentOverallForPosition.term?.name || null,
          }
        : null;

    // ---- Goal progress support ----
    const goalsWithProgress = (goals as any[]).map((goal) =>
      this.attachGoalProgress(goal, {
        subjectPerformance,
        attendanceSummary,
        assignmentSummary,
        achievementRows,
      }),
    );

    // ---- Filter options ----
    const availableTerms = (terms as any[])
      .filter((term) => !effectiveYearId || term.academicYearId === effectiveYearId)
      .map((term) => ({
        id: term.id,
        name: term.name,
        sequence: term.sequence,
        academicYearId: term.academicYearId,
        academicYearName: term.academicYear?.name || null,
      }));
    const availableSubjects = [...subjectMap.values()]
      .map((entry) => ({
        id: entry.subjectId,
        name: entry.subjectName,
        code: entry.subjectCode,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    // Activity timeline from real records
    const timelineEntries: any[] = [
      ...achievementRows.map((item) => ({
        id: `achievement:${item.id}`,
        type: 'ACHIEVEMENT',
        date: item.achievedOn,
        title: item.title,
        description: item.description || `${item.category} achievement`,
      })),
      ...feedback.slice(0, 12).map((item) => ({
        id: `feedback:${item.id}`,
        type: 'FEEDBACK',
        date: item.publishedAt,
        title: item.title,
        description: item.content,
      })),
      ...(subjectResults as any[]).map((row) => ({
        id: `result:${row.id}`,
        type: 'RESULT',
        date: row.publishedAt || row.calculatedAt || row.createdAt,
        title: `${row.subject?.name || 'Subject'} result published`,
        description: `${row.grade} · ${round1(row.percentage)}%${row.term?.name ? ` · ${row.term.name}` : ''}`,
      })),
      ...(goalsWithProgress as any[])
        .filter((goal) => goal.completedAt)
        .map((goal) => ({
          id: `goal:${goal.id}`,
          type: 'GOAL',
          date: goal.completedAt,
          title: `Goal completed: ${goal.title}`,
          description: goal.description || 'Personal academic goal marked complete.',
        })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const reportCardSummary = (reportCards as any[]).slice(0, 3).map((card) => ({
      id: card.id,
      termId: card.termId || null,
      termName: card.term?.name || null,
      averagePercentage: round1(card.averagePercentage),
      rank: showPosition ? card.rank : null,
      teacherComment: card.teacherComment || null,
      principalComment: card.principalComment || null,
      publishedAt: card.publishedAt || card.issueDate || null,
      fileUrl: card.fileUrl || null,
    }));

    return {
      student: {
        id: student.id,
        firstName: student.firstName,
        middleName: student.middleName,
        lastName: student.lastName,
        fullName: `${student.firstName} ${student.lastName}`.trim(),
        studentNumber: student.studentNumber,
        photoUrl: student.photoUrl || null,
        photoAssetId: student.photoAssetId || null,
        className: enrollment?.class?.name || null,
        sectionName: enrollment?.section?.name || null,
        academicYearName: enrollment?.academicYear?.name || enrollment?.academicYear?.name || null,
        termName: enrollment?.term?.name || null,
      },
      filters: {
        academicYearId: effectiveYearId,
        termId: selectedTermId,
        subjectId: selectedSubjectId,
        from: fromDate ? fromDate.toISOString() : null,
        to: toDate ? toDate.toISOString() : null,
      },
      filterOptions: {
        academicYears: (academicYears as any[]).map((year) => ({
          id: year.id,
          name: year.name,
          isCurrent: Boolean(year.isCurrent),
        })),
        terms: availableTerms,
        subjects: availableSubjects,
      },
      summary: {
        overallAverage: currentAverage,
        previousAverage,
        change,
        trend: trendDirection,
        trendLabel: trendLabel(trendDirection),
        comparisonBasis,
        bestSubjects,
        improvementSubjects,
        subjectsNeedingImprovement,
        highestResult,
        lowestResult,
        classPosition,
        positionPolicyEnabled: showPosition,
        hasAcademicData: trendPoints.length > 0 || subjectsWithPerformance.length > 0,
      },
      trendPoints,
      subjectPerformance,
      termComparison,
      attendance: attendanceSummary,
      assignments: assignmentSummary,
      growthIndicators,
      insights,
      achievements: achievementRows,
      feedback,
      resources: learningResources,
      goals: goalsWithProgress,
      upcomingExams,
      upcomingEvents,
      reportCards: reportCardSummary,
      activityTimeline: timelineEntries.slice(0, 25),
    };
  }

  private attachGoalProgress(goal: any, data: any) {
    const category = String(goal.category || 'ACADEMIC').toUpperCase();
    let currentValue: number | null = null;
    let supportingLabel = 'No linked school record yet';
    let supported = false;

    if (category === 'ATTENDANCE') {
      if (data.attendanceSummary?.rate !== null && data.attendanceSummary?.rate !== undefined) {
        currentValue = data.attendanceSummary.rate;
        supportingLabel = 'Current attendance rate';
        supported = true;
      }
    } else if (category === 'ASSIGNMENT') {
      if (data.assignmentSummary?.completionRate !== null && data.assignmentSummary?.completionRate !== undefined) {
        currentValue = data.assignmentSummary.completionRate;
        supportingLabel = 'Assignment completion';
        supported = true;
      }
    } else if (category === 'ACADEMIC' && goal.subjectId) {
      const subject = (data.subjectPerformance || []).find((row: any) => row.subjectId === goal.subjectId);
      if (subject && subject.currentPercentage !== null) {
        currentValue = subject.currentPercentage;
        supportingLabel = `${subject.subjectName} latest verified score`;
        supported = true;
      }
    }

    let progressPercent: number | null = null;
    if (supported && currentValue !== null && goal.targetValue !== null && goal.targetValue !== undefined) {
      if (Number(goal.targetValue) > 0) {
        progressPercent = Math.max(0, Math.min(100, round1((currentValue / Number(goal.targetValue)) * 100) || 0));
      }
    }
    if (!supported && currentValue === null && goal.status === 'COMPLETED') {
      progressPercent = 100;
    }

    return {
      id: goal.id,
      title: goal.title,
      description: goal.description || null,
      category,
      subjectId: goal.subjectId || null,
      subjectName: goal.subject?.name || null,
      targetValue: goal.targetValue,
      targetUnit: goal.targetUnit || null,
      targetDate: goal.targetDate,
      status: goal.status,
      completedAt: goal.completedAt,
      createdAt: goal.createdAt,
      updatedAt: goal.updatedAt,
      currentValue,
      supportingLabel,
      progressSupported: supported,
      progressPercent,
      progressNote: supported
        ? null
        : 'Progress tracking activates when linked academic, attendance or assignment records are published.',
    };
  }

  /** Combined development experience: goals, feedback, resources, exams, events and timeline. */
  async getDevelopment(
    schoolId: string,
    studentId: string,
    filters: ProgressFilters = {},
    audience: 'student' | 'guardian' | 'staff' = 'student',
    preloadedStudent?: any,
  ) {
    // Load once and reuse for both analytics and the announcement audience,
    // instead of fetching the student (with enrollment joins) twice per call.
    const student = preloadedStudent ?? (await this.loadStudent(schoolId, studentId));
    const progress = await this.getProgress(schoolId, studentId, filters, audience, student);
    const enrollment: any = student.enrollments?.[0] ?? null;

    const announcements = await this.prisma.announcement.findMany({
      where: {
        schoolId,
        status: 'PUBLISHED',
        OR: [
          { audiences: { some: { audienceType: 'ALL' } } },
          { audiences: { some: { audienceType: 'STUDENTS' } } },
          { audiences: { some: { studentId } } },
          ...(enrollment
            ? [{ audiences: { some: { classId: enrollment.classId } } }]
            : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        title: true,
        content: true,
        priority: true,
        createdAt: true,
        publishAt: true,
      },
    });

    return {
      progress,
      student: progress.student,
      goals: progress.goals,
      achievements: progress.achievements,
      feedback: progress.feedback,
      resources: progress.resources,
      upcomingExams: progress.upcomingExams,
      upcomingEvents: progress.upcomingEvents,
      announcements,
      activityTimeline: progress.activityTimeline,
      subjectsNeedingAttention: progress.summary.subjectsNeedingImprovement,
      reportCards: progress.reportCards,
    };
  }

  // ---------------------------------------------------------------------------
  // Goals (student-owned, progress always computed from real records)
  // ---------------------------------------------------------------------------

  async createGoal(schoolId: string, studentId: string, actorId: string, dto: any) {
    await this.loadStudent(schoolId, studentId);
    const title = clampText(dto?.title, 120);
    if (!title) throw new BadRequestException('Goal title is required.');
    const category = String(dto?.category || 'ACADEMIC').toUpperCase();
    if (!GOAL_CATEGORIES.includes(category)) {
      throw new BadRequestException(`Goal category must be one of: ${GOAL_CATEGORIES.join(', ')}.`);
    }
    const subjectId = dto?.subjectId ? String(dto.subjectId) : null;
    if (subjectId) await this.assertSubjectInSchool(schoolId, subjectId);
    const targetValue = dto?.targetValue === undefined || dto?.targetValue === null || dto?.targetValue === ''
      ? null
      : Number(dto.targetValue);
    if (targetValue !== null && (!Number.isFinite(targetValue) || targetValue <= 0 || targetValue > 1000)) {
      throw new BadRequestException('Target value must be a positive number.');
    }
    let targetDate: Date | null = null;
    if (dto?.targetDate) {
      targetDate = parseOptionalDate(dto.targetDate);
      if (!targetDate) throw new BadRequestException('Enter a valid target date.');
    }
    if (['ATTENDANCE', 'ACADEMIC'].includes(category) && targetValue !== null && targetValue > 100) {
      throw new BadRequestException('Percentage targets cannot be above 100.');
    }
    const goal = await this.prisma.studentGoal.create({
      data: {
        schoolId,
        studentId,
        subjectId,
        createdById: actorId,
        title,
        description: clampText(dto?.description, 500) || null,
        category,
        targetValue,
        targetUnit: clampText(dto?.targetUnit, 30) || (targetValue !== null && ['ACADEMIC', 'ATTENDANCE', 'ASSIGNMENT'].includes(category) ? '%' : null),
        targetDate,
        status: 'ACTIVE',
      },
      include: { subject: { select: { id: true, name: true } } },
    });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_GOAL_CREATED',
      module: 'STUDENT_PROGRESS',
      resourceId: goal.id,
      metadata: { studentId, category, subjectId },
    });
    return goal;
  }

  async updateGoal(schoolId: string, studentId: string, goalId: string, actorId: string, dto: any) {
    const existing = await this.prisma.studentGoal.findFirst({
      where: { id: goalId, schoolId, studentId },
    });
    if (!existing) throw new NotFoundException('Goal not found.');
    const data: any = {};
    if (dto?.title !== undefined) {
      const title = clampText(dto.title, 120);
      if (!title) throw new BadRequestException('Goal title is required.');
      data.title = title;
    }
    if (dto?.description !== undefined) data.description = clampText(dto.description, 500) || null;
    if (dto?.category !== undefined) {
      const category = String(dto.category).toUpperCase();
      if (!GOAL_CATEGORIES.includes(category)) throw new BadRequestException('Invalid goal category.');
      data.category = category;
    }
    if (dto?.subjectId !== undefined) {
      const subjectId = dto.subjectId ? String(dto.subjectId) : null;
      if (subjectId) await this.assertSubjectInSchool(schoolId, subjectId);
      data.subjectId = subjectId;
    }
    if (dto?.targetValue !== undefined) {
      if (dto.targetValue === null || dto.targetValue === '') data.targetValue = null;
      else {
        const value = Number(dto.targetValue);
        if (!Number.isFinite(value) || value <= 0 || value > 1000) {
          throw new BadRequestException('Target value must be a positive number.');
        }
        data.targetValue = value;
      }
    }
    if (dto?.targetUnit !== undefined) data.targetUnit = clampText(dto.targetUnit, 30) || null;
    if (dto?.targetDate !== undefined) {
      if (!dto.targetDate) data.targetDate = null;
      else {
        const date = parseOptionalDate(dto.targetDate);
        if (!date) throw new BadRequestException('Enter a valid target date.');
        data.targetDate = date;
      }
    }
    if (dto?.status !== undefined) {
      const status = String(dto.status).toUpperCase();
      if (!GOAL_STATUSES.includes(status)) throw new BadRequestException('Invalid goal status.');
      data.status = status;
      data.completedAt = status === 'COMPLETED' ? new Date() : null;
    }
    const updated = await this.prisma.studentGoal.update({
      where: { id: existing.id },
      data,
      include: { subject: { select: { id: true, name: true } } },
    });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_GOAL_UPDATED',
      module: 'STUDENT_PROGRESS',
      resourceId: updated.id,
      metadata: { studentId, changedFields: Object.keys(data) },
    });
    return updated;
  }

  async deleteGoal(schoolId: string, studentId: string, goalId: string, actorId: string) {
    const existing = await this.prisma.studentGoal.findFirst({
      where: { id: goalId, schoolId, studentId },
    });
    if (!existing) throw new NotFoundException('Goal not found.');
    await this.prisma.studentGoal.delete({ where: { id: existing.id } });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_GOAL_DELETED',
      module: 'STUDENT_PROGRESS',
      resourceId: existing.id,
      metadata: { studentId },
    });
    return { removed: true };
  }

  // ---------------------------------------------------------------------------
  // Achievements / feedback / learning resources (staff-managed)
  // ---------------------------------------------------------------------------

  private async assertSubjectInSchool(schoolId: string, subjectId: string) {
    const subject = await this.prisma.subject.findFirst({
      where: { id: subjectId, schoolId },
      select: { id: true },
    });
    if (!subject) throw new BadRequestException('Subject not found in this school.');
  }

  async createAchievement(schoolId: string, studentId: string, actorId: string, dto: any) {
    await this.loadStudent(schoolId, studentId);
    const title = clampText(dto?.title, 140);
    if (!title) throw new BadRequestException('Achievement title is required.');
    const category = String(dto?.category || 'OTHER').toUpperCase();
    if (!ACHIEVEMENT_CATEGORIES.includes(category)) {
      throw new BadRequestException('Invalid achievement category.');
    }
    const achievedOn = parseOptionalDate(dto?.achievedOn) || new Date();
    const certificateUrl = clampText(dto?.certificateUrl, 500) || null;
    if (certificateUrl && !/^https?:\/\//i.test(certificateUrl)) {
      throw new BadRequestException('Certificate link must start with http:// or https://.');
    }
    const status = String(dto?.status || 'PUBLISHED').toUpperCase() === 'DRAFT' ? 'DRAFT' : 'PUBLISHED';
    const created = await this.prisma.studentAchievement.create({
      data: {
        schoolId,
        studentId,
        title,
        description: clampText(dto?.description, 800) || null,
        category,
        achievedOn,
        certificateUrl,
        status,
        createdById: actorId,
      },
    });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_ACHIEVEMENT_CREATED',
      module: 'STUDENT_PROGRESS',
      resourceId: created.id,
      metadata: { studentId, category, status },
    });
    return created;
  }

  async updateAchievement(schoolId: string, studentId: string, achievementId: string, actorId: string, dto: any) {
    const existing = await this.prisma.studentAchievement.findFirst({
      where: { id: achievementId, schoolId, studentId },
    });
    if (!existing) throw new NotFoundException('Achievement not found.');
    const data: any = {};
    if (dto?.title !== undefined) {
      const title = clampText(dto.title, 140);
      if (!title) throw new BadRequestException('Achievement title is required.');
      data.title = title;
    }
    if (dto?.description !== undefined) data.description = clampText(dto.description, 800) || null;
    if (dto?.category !== undefined) {
      const category = String(dto.category).toUpperCase();
      if (!ACHIEVEMENT_CATEGORIES.includes(category)) throw new BadRequestException('Invalid achievement category.');
      data.category = category;
    }
    if (dto?.achievedOn !== undefined) {
      const date = parseOptionalDate(dto.achievedOn);
      if (!date) throw new BadRequestException('Enter a valid achievement date.');
      data.achievedOn = date;
    }
    if (dto?.certificateUrl !== undefined) {
      const url = clampText(dto.certificateUrl, 500) || null;
      if (url && !/^https?:\/\//i.test(url)) throw new BadRequestException('Certificate link must start with http:// or https://.');
      data.certificateUrl = url;
    }
    if (dto?.status !== undefined) {
      const status = String(dto.status).toUpperCase();
      if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) throw new BadRequestException('Invalid achievement status.');
      data.status = status;
    }
    const updated = await this.prisma.studentAchievement.update({ where: { id: existing.id }, data });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_ACHIEVEMENT_UPDATED',
      module: 'STUDENT_PROGRESS',
      resourceId: updated.id,
      metadata: { studentId, changedFields: Object.keys(data) },
    });
    return updated;
  }

  async deleteAchievement(schoolId: string, studentId: string, achievementId: string, actorId: string) {
    const existing = await this.prisma.studentAchievement.findFirst({
      where: { id: achievementId, schoolId, studentId },
    });
    if (!existing) throw new NotFoundException('Achievement not found.');
    await this.prisma.studentAchievement.delete({ where: { id: existing.id } });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_ACHIEVEMENT_DELETED',
      module: 'STUDENT_PROGRESS',
      resourceId: existing.id,
      metadata: { studentId },
    });
    return { removed: true };
  }

  async createFeedback(
    schoolId: string,
    studentId: string,
    actor: { id: string; teacherId?: string | null; manager?: boolean },
    dto: any,
  ) {
    await this.loadStudent(schoolId, studentId);
    const content = clampText(dto?.content, 2000);
    if (!content) throw new BadRequestException('Feedback comment is required.');
    const category = String(dto?.category || 'FEEDBACK').toUpperCase();
    if (!FEEDBACK_CATEGORIES.includes(category)) {
      throw new BadRequestException('Invalid feedback category.');
    }
    const subjectId = dto?.subjectId ? String(dto.subjectId) : null;
    if (subjectId) await this.assertSubjectInSchool(schoolId, subjectId);
    let academicYearId = dto?.academicYearId ? String(dto.academicYearId) : null;
    let termId = dto?.termId ? String(dto.termId) : null;
    if (academicYearId) {
      const year = await this.prisma.academicYear.findFirst({ where: { id: academicYearId, schoolId } });
      if (!year) throw new BadRequestException('Academic year not found in this school.');
    }
    if (termId) {
      const term = await this.prisma.term.findFirst({ where: { id: termId } });
      if (!term) throw new BadRequestException('Term not found.');
      if (academicYearId && term.academicYearId !== academicYearId) {
        throw new BadRequestException('Term does not belong to the selected academic year.');
      }
      academicYearId = academicYearId || term.academicYearId;
    }
    const status = String(dto?.status || 'PUBLISHED').toUpperCase() === 'DRAFT' ? 'DRAFT' : 'PUBLISHED';
    const created = await this.prisma.studentFeedback.create({
      data: {
        schoolId,
        studentId,
        teacherId: actor.teacherId || null,
        subjectId,
        termId,
        academicYearId,
        title: clampText(dto?.title, 160) || null,
        content,
        category,
        status,
        visibleToStudent: dto?.visibleToStudent !== false,
        visibleToGuardians: dto?.visibleToGuardians !== false,
        publishedAt: status === 'PUBLISHED' ? new Date() : null,
        createdById: actor.id,
      },
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        subject: { select: { id: true, name: true } },
      },
    });
    await this.audit.log({
      userId: actor.id,
      schoolId,
      action: 'STUDENT_FEEDBACK_CREATED',
      module: 'STUDENT_PROGRESS',
      resourceId: created.id,
      metadata: { studentId, category, status },
    });
    return created;
  }

  async updateFeedback(
    schoolId: string,
    feedbackId: string,
    actor: { id: string; teacherId?: string | null; manager?: boolean },
    dto: any,
  ) {
    const existing = await this.prisma.studentFeedback.findFirst({
      where: { id: feedbackId, schoolId },
    });
    if (!existing) throw new NotFoundException('Feedback not found.');
    if (!actor.manager && existing.teacherId && existing.teacherId !== actor.teacherId) {
      throw new ForbiddenException('You can only edit feedback you created.');
    }
    if (!actor.manager && !existing.teacherId && existing.createdById !== actor.id) {
      throw new ForbiddenException('You can only edit feedback you created.');
    }
    const data: any = {};
    if (dto?.title !== undefined) data.title = clampText(dto.title, 160) || null;
    if (dto?.content !== undefined) {
      const content = clampText(dto.content, 2000);
      if (!content) throw new BadRequestException('Feedback comment is required.');
      data.content = content;
    }
    if (dto?.category !== undefined) {
      const category = String(dto.category).toUpperCase();
      if (!FEEDBACK_CATEGORIES.includes(category)) throw new BadRequestException('Invalid feedback category.');
      data.category = category;
    }
    if (dto?.status !== undefined) {
      const status = String(dto.status).toUpperCase();
      if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) throw new BadRequestException('Invalid feedback status.');
      data.status = status;
      if (status === 'PUBLISHED' && !existing.publishedAt) data.publishedAt = new Date();
    }
    if (dto?.visibleToStudent !== undefined) data.visibleToStudent = Boolean(dto.visibleToStudent);
    if (dto?.visibleToGuardians !== undefined) data.visibleToGuardians = Boolean(dto.visibleToGuardians);
    const updated = await this.prisma.studentFeedback.update({
      where: { id: existing.id },
      data,
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        subject: { select: { id: true, name: true } },
      },
    });
    await this.audit.log({
      userId: actor.id,
      schoolId,
      action: 'STUDENT_FEEDBACK_UPDATED',
      module: 'STUDENT_PROGRESS',
      resourceId: updated.id,
      metadata: { studentId: existing.studentId, changedFields: Object.keys(data) },
    });
    return updated;
  }

  async deleteFeedback(
    schoolId: string,
    feedbackId: string,
    actor: { id: string; teacherId?: string | null; manager?: boolean },
  ) {
    const existing = await this.prisma.studentFeedback.findFirst({
      where: { id: feedbackId, schoolId },
    });
    if (!existing) throw new NotFoundException('Feedback not found.');
    if (!actor.manager && existing.teacherId && existing.teacherId !== actor.teacherId) {
      throw new ForbiddenException('You can only remove feedback you created.');
    }
    if (!actor.manager && !existing.teacherId && existing.createdById !== actor.id) {
      throw new ForbiddenException('You can only remove feedback you created.');
    }
    await this.prisma.studentFeedback.delete({ where: { id: existing.id } });
    await this.audit.log({
      userId: actor.id,
      schoolId,
      action: 'STUDENT_FEEDBACK_DELETED',
      module: 'STUDENT_PROGRESS',
      resourceId: existing.id,
      metadata: { studentId: existing.studentId },
    });
    return { removed: true };
  }

  async listManagedResources(schoolId: string, filters: { teacherId?: string | null; classId?: string; subjectId?: string } = {}) {
    return this.prisma.learningResource.findMany({
      where: {
        schoolId,
        ...(filters.teacherId ? { teacherId: filters.teacherId } : {}),
        ...(filters.classId ? { classId: filters.classId } : {}),
        ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
      },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
    });
  }

  async createResource(
    schoolId: string,
    actor: { id: string; teacherId?: string | null; manager?: boolean },
    dto: any,
  ) {
    const title = clampText(dto?.title, 160);
    if (!title) throw new BadRequestException('Resource title is required.');
    const url = clampText(dto?.url, 1000);
    if (!url || !/^https?:\/\//i.test(url)) {
      throw new BadRequestException('Resource link must start with http:// or https://.');
    }
    const type = String(dto?.type || 'LINK').toUpperCase();
    if (!RESOURCE_TYPES.includes(type)) throw new BadRequestException('Invalid resource type.');
    let classId = dto?.classId ? String(dto.classId) : null;
    let sectionId = dto?.sectionId ? String(dto.sectionId) : null;
    let subjectId = dto?.subjectId ? String(dto.subjectId) : null;
    let academicYearId = dto?.academicYearId ? String(dto.academicYearId) : null;
    let termId = dto?.termId ? String(dto.termId) : null;

    if (subjectId) await this.assertSubjectInSchool(schoolId, subjectId);
    if (classId) {
      const clazz = await this.prisma.class.findFirst({ where: { id: classId, schoolId } });
      if (!clazz) throw new BadRequestException('Class not found in this school.');
    }
    if (sectionId) {
      const section = await this.prisma.section.findFirst({
        where: { id: sectionId, ...(classId ? { classId } : {}), class: { schoolId } },
      });
      if (!section) throw new BadRequestException('Section not found in this class.');
      classId = classId || section.classId;
    }
    if (academicYearId) {
      const year = await this.prisma.academicYear.findFirst({ where: { id: academicYearId, schoolId } });
      if (!year) throw new BadRequestException('Academic year not found in this school.');
    }
    if (termId) {
      const term = await this.prisma.term.findFirst({ where: { id: termId } });
      if (!term) throw new BadRequestException('Term not found.');
      if (academicYearId && term.academicYearId !== academicYearId) {
        throw new BadRequestException('Term does not belong to the selected academic year.');
      }
      academicYearId = academicYearId || term.academicYearId;
    }
    if (!actor.manager && !actor.teacherId) {
      throw new ForbiddenException('Only teachers or administrators can share learning resources.');
    }
    const created = await this.prisma.learningResource.create({
      data: {
        schoolId,
        academicYearId,
        termId,
        classId,
        sectionId,
        subjectId,
        teacherId: actor.manager ? dto?.teacherId ? String(dto.teacherId) : null : actor.teacherId || null,
        title,
        description: clampText(dto?.description, 1000) || null,
        type,
        url,
        status: String(dto?.status || 'PUBLISHED').toUpperCase() === 'DRAFT' ? 'DRAFT' : 'PUBLISHED',
        createdById: actor.id,
      },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    await this.audit.log({
      userId: actor.id,
      schoolId,
      action: 'LEARNING_RESOURCE_CREATED',
      module: 'STUDENT_PROGRESS',
      resourceId: created.id,
      metadata: { classId, sectionId, subjectId, type },
    });
    return created;
  }

  async updateResource(
    schoolId: string,
    resourceId: string,
    actor: { id: string; teacherId?: string | null; manager?: boolean },
    dto: any,
  ) {
    const existing = await this.prisma.learningResource.findFirst({
      where: { id: resourceId, schoolId },
    });
    if (!existing) throw new NotFoundException('Learning resource not found.');
    if (!actor.manager && existing.teacherId && existing.teacherId !== actor.teacherId) {
      throw new ForbiddenException('You can only edit resources you shared.');
    }
    if (!actor.manager && !existing.teacherId && existing.createdById !== actor.id) {
      throw new ForbiddenException('You can only edit resources you shared.');
    }
    const data: any = {};
    if (dto?.title !== undefined) {
      const title = clampText(dto.title, 160);
      if (!title) throw new BadRequestException('Resource title is required.');
      data.title = title;
    }
    if (dto?.description !== undefined) data.description = clampText(dto.description, 1000) || null;
    if (dto?.url !== undefined) {
      const url = clampText(dto.url, 1000);
      if (!url || !/^https?:\/\//i.test(url)) throw new BadRequestException('Resource link must start with http:// or https://.');
      data.url = url;
    }
    if (dto?.type !== undefined) {
      const type = String(dto.type).toUpperCase();
      if (!RESOURCE_TYPES.includes(type)) throw new BadRequestException('Invalid resource type.');
      data.type = type;
    }
    if (dto?.status !== undefined) {
      const status = String(dto.status).toUpperCase();
      if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) throw new BadRequestException('Invalid resource status.');
      data.status = status;
    }
    const updated = await this.prisma.learningResource.update({
      where: { id: existing.id },
      data,
      include: {
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    await this.audit.log({
      userId: actor.id,
      schoolId,
      action: 'LEARNING_RESOURCE_UPDATED',
      module: 'STUDENT_PROGRESS',
      resourceId: updated.id,
      metadata: { changedFields: Object.keys(data) },
    });
    return updated;
  }

  async deleteResource(
    schoolId: string,
    resourceId: string,
    actor: { id: string; teacherId?: string | null; manager?: boolean },
  ) {
    const existing = await this.prisma.learningResource.findFirst({
      where: { id: resourceId, schoolId },
    });
    if (!existing) throw new NotFoundException('Learning resource not found.');
    if (!actor.manager && existing.teacherId && existing.teacherId !== actor.teacherId) {
      throw new ForbiddenException('You can only remove resources you shared.');
    }
    if (!actor.manager && !existing.teacherId && existing.createdById !== actor.id) {
      throw new ForbiddenException('You can only remove resources you shared.');
    }
    await this.prisma.learningResource.delete({ where: { id: existing.id } });
    await this.audit.log({
      userId: actor.id,
      schoolId,
      action: 'LEARNING_RESOURCE_DELETED',
      module: 'STUDENT_PROGRESS',
      resourceId: existing.id,
      metadata: { title: existing.title },
    });
    return { removed: true };
  }

  /** Teacher-facing lightweight summary of a student in an assigned section. */
  async getStudentGrowthForTeacher(schoolId: string, studentId: string, filters: ProgressFilters = {}) {
    const progress = await this.getProgress(schoolId, studentId, filters, 'staff');
    return {
      student: progress.student,
      summary: progress.summary,
      growthIndicators: progress.growthIndicators,
      insights: progress.insights,
      subjectPerformance: progress.subjectPerformance,
      attendance: progress.attendance,
      assignments: progress.assignments,
      achievements: progress.achievements,
      feedback: progress.feedback,
      resources: progress.resources,
      goals: progress.goals,
      upcomingExams: progress.upcomingExams,
    };
  }
}
