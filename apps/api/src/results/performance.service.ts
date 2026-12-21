import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TeacherAccessService } from '../common/access/teacher-access.service';
import { GuardianMessagingService } from '../communication/guardian-messaging.service';
import { PdfService } from '../common/pdf/pdf.service';
import { StorageService } from '../storage/storage.service';
import {
  endOfDayForDateKey,
  isValidTimezone,
  startOfDayForDateKey,
} from '../common/utils/localization';
import { loadGradingRuleSet } from '../common/utils/grading';
import {
  ListSharesQueryDto,
  PerformanceQueryDto,
  PerformanceReportScheduleDto,
  SharePerformanceDto,
  StudentPerformanceQueryDto,
} from './dto/performance.dto';

const ATTENDED_STATUSES = new Set(['PRESENT', 'LATE', 'LEFT_EARLY']);
const DAY_MS = 24 * 60 * 60 * 1000;

function dayKey(date: Date, timezone = 'UTC') {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function shiftDayKey(key: string, days: number) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

function dayBounds(key: string, timezone = 'UTC') {
  const tz = isValidTimezone(timezone) ? timezone : 'UTC';
  return {
    start: startOfDayForDateKey(key, tz),
    end: endOfDayForDateKey(key, tz),
  };
}

/**
 * Bounds for Prisma `@db.Date` columns, which store a calendar date at UTC
 * midnight rather than a wall-clock instant. The date key is already resolved
 * in the school's timezone before these bounds are built.
 */
function dateOnlyBounds(key: string) {
  return {
    start: new Date(`${key}T00:00:00.000Z`),
    end: new Date(`${key}T23:59:59.999Z`),
  };
}

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function studentName(student: any) {
  if (!student) return 'Student';
  return [student.firstName, student.middleName, student.lastName]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

@Injectable()
export class PerformanceService {
  private readonly logger = new Logger(PerformanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: TeacherAccessService,
    private readonly messaging: GuardianMessagingService,
    private readonly pdf: PdfService,
    private readonly storage: StorageService,
  ) {}

  private publicBaseUrl() {
    const base =
      process.env.PUBLIC_APP_URL ||
      process.env.APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:3000';
    return String(base).replace(/\/+$/, '');
  }

  private async resolveSchoolTimezone(schoolId: string): Promise<string> {
    const delegate = (this.prisma as any)?.school;
    if (!delegate || typeof delegate.findUnique !== 'function') return 'UTC';
    const school = await delegate.findUnique({
      where: { id: schoolId },
      select: { timezone: true },
    });
    return school?.timezone && isValidTimezone(school.timezone) ? school.timezone : 'UTC';
  }

  private async resolveAcademicYear(schoolId: string, academicYearId?: string) {
    if (academicYearId) {
      const year = await this.prisma.academicYear.findFirst({
        where: { id: academicYearId, schoolId },
      });
      if (!year) throw new NotFoundException('Academic year not found for this school.');
      return year;
    }
    const current = await this.prisma.academicYear.findFirst({
      where: { schoolId, isCurrent: true },
      orderBy: { startDate: 'desc' },
    });
    if (current) return current;
    const latest = await this.prisma.academicYear.findFirst({
      where: { schoolId },
      orderBy: { startDate: 'desc' },
    });
    if (!latest) throw new BadRequestException('Set up an academic year before reviewing performance.');
    return latest;
  }

  private async resolveTerm(
    schoolId: string,
    academicYearId: string,
    termId?: string,
    preferCurrent = false,
  ) {
    if (termId) {
      const term = await this.prisma.term.findFirst({
        where: { id: termId, academicYearId, academicYear: { schoolId } },
      });
      if (!term) throw new NotFoundException('Term not found for the selected academic year.');
      return term;
    }
    if (!preferCurrent) return null;
    const now = new Date();
    const active = await this.prisma.term.findFirst({
      where: {
        academicYearId,
        OR: [
          { status: 'ACTIVE' },
          { startDate: { lte: now }, endDate: { gte: now } },
        ],
      },
      orderBy: { sequence: 'desc' },
    });
    if (active) return active;
    return this.prisma.term.findFirst({
      where: { academicYearId },
      orderBy: { sequence: 'desc' },
    });
  }

  private async attendanceMap(schoolId: string, studentIds: string[], from?: Date, to?: Date) {
    const map = new Map<string, any>();
    for (const id of studentIds) {
      map.set(id, {
        total: 0,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
        leftEarly: 0,
        authorizedAbsence: 0,
      });
    }
    if (studentIds.length === 0) return map;
    const rows = await this.prisma.studentAttendance.groupBy({
      by: ['studentId', 'status'],
      where: {
        schoolId,
        studentId: { in: studentIds },
        ...(from || to
          ? {
              session: {
                date: {
                  ...(from ? { gte: from } : {}),
                  ...(to ? { lte: to } : {}),
                },
              },
            }
          : {}),
      },
      _count: { _all: true },
    });
    for (const row of rows) {
      const entry = map.get(row.studentId);
      if (!entry) continue;
      const count = row._count._all;
      entry.total += count;
      const status = String(row.status);
      if (status === 'PRESENT') entry.present += count;
      else if (status === 'LATE') entry.late += count;
      else if (status === 'ABSENT') entry.absent += count;
      else if (status === 'EXCUSED') entry.excused += count;
      else if (status === 'LEFT_EARLY') entry.leftEarly += count;
      else if (status === 'AUTHORIZED_ABSENCE') entry.authorizedAbsence += count;
    }
    return map;
  }

  private rateFor(attendance: any) {
    if (!attendance || attendance.total === 0) return 0;
    const attended = attendance.present + attendance.late + attendance.leftEarly;
    return round((attended / attendance.total) * 100, 1);
  }

  // ---------- Overview for school managers and granted teachers ----------

  async overview(schoolId: string, query: PerformanceQueryDto, actor: { id: string; roles?: string[] }) {
    const scope = await this.access.resolve(schoolId, actor);
    const year = await this.resolveAcademicYear(schoolId, query.academicYearId);
    const term = await this.resolveTerm(schoolId, year.id, query.termId, true);

    const baseAccess = {
      restricted: !scope.unrestricted,
      teacherId: scope.teacherId,
      assignedClassIds: scope.classIds,
      assignedSectionIds: scope.sectionIds,
      assignedSubjectIds: scope.subjectIds,
    };

    if (!scope.unrestricted && scope.sectionIds.length === 0) {
      return {
        academicYear: { id: year.id, name: year.name },
        term: term ? { id: term.id, name: term.name } : null,
        filters: { classId: query.classId || null, sectionId: query.sectionId || null },
        access: {
          ...baseAccess,
          message: 'No active teaching assignments were found for your account, so no class performance is visible yet.',
        },
        generatedAt: new Date().toISOString(),
        summary: {
          studentCount: 0,
          classAverage: 0,
          attendanceRate: 0,
          topPerformers: 0,
          needsSupport: 0,
        },
        classes: [],
        subjects: [],
        students: [],
      };
    }

    if (scope.unrestricted) {
      if (query.sectionId) {
        const section = await this.prisma.section.findFirst({
          where: { id: query.sectionId, class: { schoolId } },
          select: { id: true, classId: true },
        });
        if (!section) throw new NotFoundException('Section not found for this school.');
        if (query.classId && section.classId !== query.classId) {
          throw new BadRequestException('The selected section does not belong to the selected class.');
        }
      }
      if (query.classId) {
        const klass = await this.prisma.class.findFirst({
          where: { id: query.classId, schoolId },
          select: { id: true },
        });
        if (!klass) throw new NotFoundException('Class not found for this school.');
      }
    }

    const scopeWhere: any = {};
    if (!scope.unrestricted) {
      scopeWhere.sectionId = { in: scope.sectionIds };
      if (query.classId) {
        if (!scope.classIds.includes(query.classId)) {
          throw new ForbiddenException('You can only view performance for classes assigned to you.');
        }
        scopeWhere.classId = query.classId;
      }
      if (query.sectionId) {
        if (!scope.sectionIds.includes(query.sectionId)) {
          throw new ForbiddenException('You can only view performance for sections assigned to you.');
        }
        scopeWhere.sectionId = query.sectionId;
      }
    } else {
      if (query.classId) scopeWhere.classId = query.classId;
      if (query.sectionId) scopeWhere.sectionId = query.sectionId;
    }

    const timezone = await this.resolveSchoolTimezone(schoolId);
    const [results, gradingRules] = await Promise.all([
      this.prisma.overallResult.findMany({
        where: {
          schoolId,
          academicYearId: year.id,
          ...(term ? { termId: term.id } : {}),
          status: 'PUBLISHED',
          ...scopeWhere,
        },
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              middleName: true,
              lastName: true,
              studentNumber: true,
              photoUrl: true,
              photoAssetId: true,
            },
          },
          class: { select: { id: true, name: true } },
          section: { select: { id: true, name: true } },
          term: { select: { id: true, name: true } },
        },
        orderBy: { averagePercentage: 'desc' },
      }),
      loadGradingRuleSet(this.prisma, schoolId),
    ]);

    const studentIds = [...new Set(results.map((row) => row.studentId))];
    const attendanceStartKey = dayKey(term?.startDate || year.startDate, timezone);
    const attendanceEndKey = dayKey(term?.endDate || year.endDate, timezone);
    const [subjectResults, attendance] = await Promise.all([
      studentIds.length
        ? this.prisma.subjectResult.findMany({
            where: {
              schoolId,
              academicYearId: year.id,
              ...(term ? { termId: term.id } : {}),
              studentId: { in: studentIds },
              status: 'PUBLISHED',
            },
            include: { subject: { select: { id: true, name: true, code: true } } },
            orderBy: { percentage: 'desc' },
          })
        : Promise.resolve([]),
      this.attendanceMap(
        schoolId,
        studentIds,
        dateOnlyBounds(attendanceStartKey).start,
        dateOnlyBounds(attendanceEndKey).end,
      ),
    ]);

    const subjectsByStudent = new Map<string, any[]>();
    for (const row of subjectResults) {
      const key = `${row.studentId}:${row.termId || 'none'}`;
      const list = subjectsByStudent.get(key) || [];
      list.push({
        subjectId: row.subjectId,
        subject: row.subject?.name || 'Subject',
        subjectCode: row.subject?.code || null,
        percentage: round(row.percentage, 1),
        grade: row.grade,
        remark: row.remark,
      });
      subjectsByStudent.set(key, list);
    }

    const students = results.map((row) => {
      const attendanceEntry = attendance.get(row.studentId);
      const subjects = subjectsByStudent.get(`${row.studentId}:${row.termId || 'none'}`) || [];
      return {
        id: row.id,
        studentId: row.studentId,
        name: studentName(row.student),
        studentNumber: row.student?.studentNumber || null,
        photoUrl: row.student?.photoUrl || null,
        photoAssetId: row.student?.photoAssetId || null,
        classId: row.classId,
        className: row.class?.name || 'Class',
        sectionId: row.sectionId,
        sectionName: row.section?.name || null,
        termId: row.termId,
        termName: row.term?.name || null,
        averagePercentage: round(row.averagePercentage, 1),
        position: row.position,
        totalStudents: row.totalStudents,
        remark: row.remark,
        attendanceRate: this.rateFor(attendanceEntry),
        attendance: attendanceEntry,
        subjectCount: subjects.length,
        subjects,
      };
    });

    const classMap = new Map<string, any>();
    for (const row of results) {
      const key = `${row.classId}:${row.sectionId || 'none'}`;
      const entry =
        classMap.get(key) ||
        {
          classId: row.classId,
          className: row.class?.name || 'Class',
          sectionId: row.sectionId,
          sectionName: row.section?.name || null,
          studentCount: 0,
          totalAverage: 0,
          averagePercentage: 0,
          attendanceTotal: 0,
          attendanceAttended: 0,
          attendanceRate: 0,
        };
      const attendanceEntry = attendance.get(row.studentId);
      entry.studentCount += 1;
      entry.totalAverage += Number(row.averagePercentage) || 0;
      if (attendanceEntry) {
        entry.attendanceTotal += attendanceEntry.total;
        entry.attendanceAttended +=
          attendanceEntry.present + attendanceEntry.late + attendanceEntry.leftEarly;
      }
      classMap.set(key, entry);
    }
    const classes = [...classMap.values()]
      .map((entry) => ({
        ...entry,
        averagePercentage: entry.studentCount
          ? round(entry.totalAverage / entry.studentCount, 1)
          : 0,
        attendanceRate: entry.attendanceTotal
          ? round((entry.attendanceAttended / entry.attendanceTotal) * 100, 1)
          : 0,
        totalAverage: undefined,
        attendanceTotal: undefined,
        attendanceAttended: undefined,
      }))
      .sort((a, b) => a.className.localeCompare(b.className));

    const subjectMap = new Map<string, any>();
    for (const row of subjectResults) {
      const entry =
        subjectMap.get(row.subjectId) ||
        {
          subjectId: row.subjectId,
          subject: row.subject?.name || 'Subject',
          subjectCode: row.subject?.code || null,
          entries: 0,
          totalPercentage: 0,
          averagePercentage: 0,
          passed: 0,
          passRate: 0,
        };
      entry.entries += 1;
      entry.totalPercentage += Number(row.percentage) || 0;
      if (Number(row.percentage) >= gradingRules.passThreshold) entry.passed += 1;
      subjectMap.set(row.subjectId, entry);
    }
    const subjects = [...subjectMap.values()]
      .map((entry) => ({
        ...entry,
        averagePercentage: entry.entries ? round(entry.totalPercentage / entry.entries, 1) : 0,
        passRate: entry.entries ? round((entry.passed / entry.entries) * 100, 1) : 0,
        totalPercentage: undefined,
      }))
      .sort((a, b) => b.averagePercentage - a.averagePercentage);

    const averages = students.map((row) => row.averagePercentage).filter((v) => v > 0);
    const classAverage = averages.length
      ? round(averages.reduce((sum, value) => sum + value, 0) / averages.length, 1)
      : 0;
    const totalAttendance = students.reduce((sum, row) => sum + (row.attendance?.total || 0), 0);
    const attended = students.reduce(
      (sum, row) =>
        sum +
        ((row.attendance?.present || 0) + (row.attendance?.late || 0) + (row.attendance?.leftEarly || 0)),
      0,
    );
    const ordered = [...students].sort(
      (a, b) =>
        a.className.localeCompare(b.className) ||
        (a.sectionName || '').localeCompare(b.sectionName || '') ||
        b.averagePercentage - a.averagePercentage,
    );

    return {
      academicYear: { id: year.id, name: year.name },
      term: term ? { id: term.id, name: term.name } : null,
      filters: {
        classId: query.classId || null,
        sectionId: query.sectionId || null,
        subjectId: query.subjectId || null,
      },
      access: baseAccess,
      generatedAt: new Date().toISOString(),
      grading: {
        policyId: gradingRules.policyId,
        policyName: gradingRules.policyName,
        scaleId: gradingRules.scaleId,
        scaleName: gradingRules.scaleName,
        passThreshold: gradingRules.passThreshold,
        topPerformerThreshold: gradingRules.topPerformerThreshold,
        source: gradingRules.source,
      },
      summary: {
        studentCount: students.length,
        classAverage,
        attendanceRate: totalAttendance ? round((attended / totalAttendance) * 100, 1) : 0,
        topPerformers: students.filter(
          (row) => row.averagePercentage >= gradingRules.topPerformerThreshold,
        ).length,
        needsSupport: students.filter(
          (row) => row.averagePercentage > 0 && row.averagePercentage < gradingRules.passThreshold,
        ).length,
      },
      classes,
      subjects,
      students: ordered,
    };
  }

  // ---------- Whole performance for one student ----------

  async studentPerformance(
    schoolId: string,
    studentId: string,
    query: StudentPerformanceQueryDto,
    actor: { id: string; roles?: string[] },
  ) {
    const scope = await this.access.resolve(schoolId, actor);
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, schoolId },
      select: {
        id: true,
        firstName: true,
        middleName: true,
        lastName: true,
        studentNumber: true,
        admissionNumber: true,
        photoUrl: true,
        photoAssetId: true,
        status: true,
      },
    });
    if (!student) throw new NotFoundException('Student not found.');
    await this.access.assertStudentAccess(
      schoolId,
      scope,
      studentId,
      'You can only view performance for students in classes assigned to you.',
    );

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { schoolId, studentId },
      orderBy: { createdAt: 'desc' },
      include: {
        academicYear: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
        class: { select: { id: true, name: true } },
        section: { select: { id: true, name: true } },
      },
    });

    const whereYearTerm: any = { schoolId, studentId, status: 'PUBLISHED' };
    if (query.academicYearId) whereYearTerm.academicYearId = query.academicYearId;
    if (query.termId) whereYearTerm.termId = query.termId;
    const assessmentWhere: any = {};
    if (query.academicYearId) assessmentWhere.academicYearId = query.academicYearId;
    if (query.termId) assessmentWhere.termId = query.termId;
    const attendanceSessionWhere: any = {};
    if (query.academicYearId) attendanceSessionWhere.academicYearId = query.academicYearId;
    if (query.termId) attendanceSessionWhere.termId = query.termId;

    const [overallResults, subjectResults, scores, attendanceRows] = await Promise.all([
      this.prisma.overallResult.findMany({
        where: { ...whereYearTerm },
        include: {
          academicYear: { select: { id: true, name: true, startDate: true } },
          term: { select: { id: true, name: true, sequence: true } },
          class: { select: { id: true, name: true } },
          section: { select: { id: true, name: true } },
          enrollment: {
            select: {
              academicYearId: true,
              termId: true,
              classId: true,
              sectionId: true,
            },
          },
        },
        orderBy: { calculatedAt: 'desc' },
      }),
      this.prisma.subjectResult.findMany({
        where: { ...whereYearTerm },
        include: {
          subject: { select: { id: true, name: true, code: true } },
          academicYear: { select: { id: true, name: true, startDate: true } },
          term: { select: { id: true, name: true, sequence: true } },
          class: { select: { id: true, name: true } },
          section: { select: { id: true, name: true } },
        },
        orderBy: { calculatedAt: 'desc' },
      }),
      this.prisma.studentAssessmentScore.findMany({
        where: {
          schoolId,
          studentId,
          percentage: { not: null },
          ...(Object.keys(assessmentWhere).length ? { assessment: assessmentWhere } : {}),
        },
        include: {
          assessment: {
            select: {
              id: true,
              name: true,
              totalMarks: true,
              startDate: true,
              academicYearId: true,
              termId: true,
              subject: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 80,
      }),
      this.prisma.studentAttendance.findMany({
        where: {
          schoolId,
          studentId,
          ...(Object.keys(attendanceSessionWhere).length
            ? { session: attendanceSessionWhere }
            : {}),
        },
        select: {
          status: true,
          session: {
            select: {
              date: true,
              academicYearId: true,
              termId: true,
              classId: true,
              sectionId: true,
            },
          },
        },
        orderBy: { session: { date: 'desc' } },
      }),
    ]);

    const attendanceSummary = () => ({
      total: 0,
      present: 0,
      late: 0,
      absent: 0,
      excused: 0,
      leftEarly: 0,
      authorizedAbsence: 0,
    });
    const tally = (target: ReturnType<typeof attendanceSummary>, status: string) => {
      target.total += 1;
      if (status === 'PRESENT') target.present += 1;
      else if (status === 'LATE') target.late += 1;
      else if (status === 'ABSENT') target.absent += 1;
      else if (status === 'EXCUSED') target.excused += 1;
      else if (status === 'LEFT_EARLY') target.leftEarly += 1;
      else if (status === 'AUTHORIZED_ABSENCE') target.authorizedAbsence += 1;
    };

    const filteredAttendance = attendanceRows.filter(
      (row) =>
        (!query.academicYearId || row.session.academicYearId === query.academicYearId) &&
        (!query.termId || row.session.termId === query.termId),
    );
    const attendanceTotal = attendanceSummary();
    const attendanceByTerm = new Map<string, { label: string; data: ReturnType<typeof attendanceSummary> }>();
    for (const row of filteredAttendance) {
      const status = String(row.status);
      tally(attendanceTotal, status);
      const key = `${row.session.academicYearId}:${row.session.termId || 'year'}`;
      if (!attendanceByTerm.has(key)) {
        attendanceByTerm.set(key, {
          label: row.session.termId ? 'Term' : 'Year',
          data: attendanceSummary(),
        });
      }
      tally(attendanceByTerm.get(key)!.data, status);
    }

    const termMap = new Map<string, any>();
    for (const overall of overallResults) {
      const key = `${overall.academicYearId}:${overall.termId || 'none'}`;
      termMap.set(key, {
        academicYearId: overall.academicYearId,
        academicYear: overall.academicYear?.name || '',
        academicYearStart: overall.academicYear?.startDate || overall.calculatedAt,
        termId: overall.termId,
        termName: overall.term?.name || 'Academic Year',
        termSequence: overall.term?.sequence || 0,
        className: overall.class?.name || null,
        sectionName: overall.section?.name || null,
        overall: {
          averagePercentage: round(overall.averagePercentage, 1),
          position: overall.position,
          totalStudents: overall.totalStudents,
          remark: overall.remark,
          publishedAt: overall.publishedAt,
        },
        subjects: [],
      });
    }
    for (const subject of subjectResults) {
      const key = `${subject.academicYearId}:${subject.termId || 'none'}`;
      let entry = termMap.get(key);
      if (!entry) {
        entry = {
          academicYearId: subject.academicYearId,
          academicYear: subject.academicYear?.name || '',
          academicYearStart: subject.academicYear?.startDate || subject.calculatedAt,
          termId: subject.termId,
          termName: subject.term?.name || 'Academic Year',
          termSequence: subject.term?.sequence || 0,
          className: subject.class?.name || null,
          sectionName: subject.section?.name || null,
          overall: null,
          subjects: [],
        };
        termMap.set(key, entry);
      }
      if (entry.subjects.some((item: any) => item.subjectId === subject.subjectId)) continue;
      entry.subjects.push({
        subjectId: subject.subjectId,
        subject: subject.subject?.name || 'Subject',
        subjectCode: subject.subject?.code || null,
        percentage: round(subject.percentage, 1),
        grade: subject.grade,
        remark: subject.remark,
      });
    }
    const history = [...termMap.values()]
      .map((entry) => ({
        ...entry,
        subjects: entry.subjects.sort((a: any, b: any) => b.percentage - a.percentage),
      }))
      .sort(
        (a, b) =>
          new Date(b.academicYearStart).getTime() - new Date(a.academicYearStart).getTime() ||
          b.termSequence - a.termSequence,
      );

    const scoreSubjectMap = new Map<string, { subjectId: string; subject: string; total: number; count: number; averagePercentage: number }>();
    const assessments = scores.map((score) => {
      const percentage = Number(score.percentage) || 0;
      const subjectId = score.assessment?.subject?.id || 'unknown';
      const subjectName = score.assessment?.subject?.name || 'Subject';
      const entry =
        scoreSubjectMap.get(subjectId) ||
        { subjectId, subject: subjectName, total: 0, count: 0, averagePercentage: 0 };
      entry.total += percentage;
      entry.count += 1;
      scoreSubjectMap.set(subjectId, entry);
      return {
        id: score.id,
        assessmentId: score.assessmentId,
        assessment: score.assessment?.name || 'Assessment',
        subjectId,
        subject: subjectName,
        rawScore: score.rawScore,
        maximumScore: score.maximumScore,
        percentage: round(percentage, 1),
        remarks: score.remarks || null,
        recordedAt: score.enteredAt || score.updatedAt,
        assessmentDate: score.assessment?.startDate || null,
      };
    });
    const assessmentSubjectAverages = [...scoreSubjectMap.values()]
      .map((entry) => ({
        ...entry,
        averagePercentage: entry.count ? round(entry.total / entry.count, 1) : 0,
        total: undefined,
      }))
      .sort((a, b) => b.averagePercentage - a.averagePercentage);

    const attendanceForRate = attendanceByTerm.size
      ? filteredAttendance.reduce(
          (acc, row) => {
            tally(acc, String(row.status));
            return acc;
          },
          attendanceSummary(),
        )
      : attendanceTotal;

    return {
      student: {
        id: student.id,
        name: studentName(student),
        studentNumber: student.studentNumber,
        admissionNumber: student.admissionNumber,
        photoUrl: student.photoUrl,
        photoAssetId: student.photoAssetId,
        status: student.status,
        className: enrollment?.class?.name || null,
        sectionName: enrollment?.section?.name || null,
        academicYear: enrollment?.academicYear?.name || null,
        term: enrollment?.term?.name || null,
      },
      access: {
        restricted: !scope.unrestricted,
        teacherId: scope.teacherId,
        assignedClassIds: scope.classIds,
        assignedSectionIds: scope.sectionIds,
        granted: true,
      },
      generatedAt: new Date().toISOString(),
      history,
      attendance: {
        ...attendanceForRate,
        attendanceRate: this.rateFor(attendanceForRate),
        byTerm: [...attendanceByTerm.entries()].map(([key, value]) => {
          const [academicYearId, termId] = key.split(':');
          return {
            academicYearId,
            termId: termId === 'year' ? null : termId,
            ...value.data,
            attendanceRate: this.rateFor(value.data),
          };
        }),
      },
      assessments,
      assessmentSummary: {
        count: assessments.length,
        averagePercentage: assessments.length
          ? round(
              assessments.reduce((sum, row) => sum + row.percentage, 0) / assessments.length,
              1,
            )
          : 0,
        bySubject: assessmentSubjectAverages,
      },
    };
  }

  // ---------- Share snapshots, delivery and public access ----------

  private periodRange(
    period: SharePerformanceDto['period'],
    timezone: string,
    term: any | null,
    year: any,
  ) {
    const todayKey = dayKey(new Date(), timezone);
    if (period === 'DAILY') {
      return { fromKey: todayKey, toKey: todayKey };
    }
    if (period === 'WEEKLY') {
      return { fromKey: shiftDayKey(todayKey, -6), toKey: todayKey };
    }
    if (period === 'MONTHLY') {
      return { fromKey: shiftDayKey(todayKey, -29), toKey: todayKey };
    }
    const fromKey = dayKey(term?.startDate || year.startDate, timezone);
    const toKey = dayKey(term?.endDate || year.endDate, timezone);
    return { fromKey, toKey: toKey < fromKey ? fromKey : toKey };
  }

  private periodTitle(period: SharePerformanceDto['period']) {
    switch (period) {
      case 'DAILY':
        return 'Daily Performance Report';
      case 'WEEKLY':
        return 'Weekly Performance Report';
      case 'MONTHLY':
        return 'Monthly Performance Report';
      default:
        return 'Term Performance Report';
    }
  }

  private async buildSnapshot(
    school: any,
    student: any,
    year: any,
    term: any | null,
    period: SharePerformanceDto['period'],
  ) {
    const timezone = isValidTimezone(school.timezone || 'UTC') ? school.timezone || 'UTC' : 'UTC';
    const { fromKey, toKey } = this.periodRange(period, timezone, term, year);
    const attendanceFrom = dateOnlyBounds(fromKey).start;
    const attendanceTo = dateOnlyBounds(toKey).end;
    const timestampFrom = dayBounds(fromKey, timezone).start;
    const timestampTo = dayBounds(toKey, timezone).end;

    const [attendanceRows, scoreRows, overall, subjectResults, gradingRules] = await Promise.all([
      this.prisma.studentAttendance.findMany({
        where: {
          schoolId: school.id,
          studentId: student.id,
          session: { date: { gte: attendanceFrom, lte: attendanceTo } },
        },
        select: { status: true, session: { select: { date: true } } },
        orderBy: { session: { date: 'desc' } },
      }),
      this.prisma.studentAssessmentScore.findMany({
        where: {
          schoolId: school.id,
          studentId: student.id,
          percentage: { not: null },
          assessment: {
            schoolId: school.id,
            academicYearId: year.id,
            ...(term ? { termId: term.id } : {}),
          },
        },
        include: {
          assessment: {
            select: {
              id: true,
              name: true,
              totalMarks: true,
              startDate: true,
              subject: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.overallResult.findFirst({
        where: {
          schoolId: school.id,
          studentId: student.id,
          academicYearId: year.id,
          ...(term ? { termId: term.id } : { term: { is: null } }),
          status: 'PUBLISHED',
        },
        include: {
          term: { select: { id: true, name: true } },
          class: { select: { name: true } },
          section: { select: { name: true } },
        },
        orderBy: [{ publishedAt: 'desc' }, { calculatedAt: 'desc' }],
      }),
      this.prisma.subjectResult.findMany({
        where: {
          schoolId: school.id,
          studentId: student.id,
          academicYearId: year.id,
          ...(term ? { termId: term.id } : {}),
          status: 'PUBLISHED',
        },
        include: { subject: { select: { id: true, name: true } } },
        orderBy: { percentage: 'desc' },
      }),
      loadGradingRuleSet(this.prisma, school.id),
    ]);

    // If no term was supplied for a term-wide share, anchor the standing to
    // the latest published overall result for the year.
    let standingOverall = overall;
    let standingSubjects = subjectResults;
    if (!term && period === 'TERM' && !standingOverall) {
      standingOverall = await this.prisma.overallResult.findFirst({
        where: {
          schoolId: school.id,
          studentId: student.id,
          academicYearId: year.id,
          status: 'PUBLISHED',
        },
        include: {
          term: { select: { id: true, name: true } },
          class: { select: { name: true } },
          section: { select: { name: true } },
        },
        orderBy: [{ publishedAt: 'desc' }, { calculatedAt: 'desc' }],
      });
      if (standingOverall) {
        standingSubjects = await this.prisma.subjectResult.findMany({
          where: {
            schoolId: school.id,
            studentId: student.id,
            academicYearId: year.id,
            termId: standingOverall.termId,
            status: 'PUBLISHED',
          },
          include: { subject: { select: { id: true, name: true } } },
          orderBy: { percentage: 'desc' },
        });
      }
    }

    const attendance = {
      total: attendanceRows.length,
      present: 0,
      late: 0,
      absent: 0,
      excused: 0,
      leftEarly: 0,
      authorizedAbsence: 0,
      attendanceRate: 0,
    };
    for (const row of attendanceRows) {
      const status = String(row.status);
      if (status === 'PRESENT') attendance.present += 1;
      else if (status === 'LATE') attendance.late += 1;
      else if (status === 'ABSENT') attendance.absent += 1;
      else if (status === 'EXCUSED') attendance.excused += 1;
      else if (status === 'LEFT_EARLY') attendance.leftEarly += 1;
      else if (status === 'AUTHORIZED_ABSENCE') attendance.authorizedAbsence += 1;
    }
    attendance.attendanceRate = this.rateFor(attendance);

    const inRange = (date?: Date | null) =>
      date ? date >= timestampFrom && date <= timestampTo : false;
    const assessments = scoreRows
      .filter((row) => {
        if (period === 'TERM') return true;
        const entered = row.enteredAt || row.updatedAt;
        const start = row.assessment?.startDate;
        return inRange(entered) || inRange(start);
      })
      .slice(0, 40)
      .map((row) => ({
        id: row.id,
        assessmentId: row.assessmentId,
        assessment: row.assessment?.name || 'Assessment',
        subjectId: row.assessment?.subject?.id || null,
        subject: row.assessment?.subject?.name || 'Subject',
        rawScore: row.rawScore,
        maximumScore: row.maximumScore,
        percentage: round(Number(row.percentage) || 0, 1),
        remarks: row.remarks || null,
        date: row.assessment?.startDate || row.enteredAt || row.updatedAt,
      }));

    const subjectAveragesMap = new Map<string, { subjectId: string; subject: string; total: number; count: number; averagePercentage: number }>();
    for (const assessment of assessments) {
      const key = assessment.subjectId || assessment.subject;
      const entry =
        subjectAveragesMap.get(key) ||
        {
          subjectId: assessment.subjectId || key,
          subject: assessment.subject,
          total: 0,
          count: 0,
          averagePercentage: 0,
        };
      entry.total += assessment.percentage;
      entry.count += 1;
      subjectAveragesMap.set(key, entry);
    }
    const assessmentBySubject = [...subjectAveragesMap.values()]
      .map((entry) => ({
        ...entry,
        averagePercentage: entry.count ? round(entry.total / entry.count, 1) : 0,
        total: undefined,
      }))
      .sort((a, b) => b.averagePercentage - a.averagePercentage);
    const averageScore = assessments.length
      ? round(assessments.reduce((sum, row) => sum + row.percentage, 0) / assessments.length, 1)
      : 0;

    const standingSubjectsMapped = (standingSubjects || []).map((row) => ({
      subject: row.subject?.name || 'Subject',
      percentage: round(row.percentage, 1),
      grade: row.grade,
      remark: row.remark || null,
    }));

    const standing = {
      available: Boolean(standingOverall || standingSubjectsMapped.length),
      termName: (standingOverall as any)?.term?.name || term?.name || (period === 'TERM' ? 'Academic Year' : null),
      className: (standingOverall as any)?.class?.name || null,
      averagePercentage: standingOverall ? round(standingOverall.averagePercentage, 1) : 0,
      position: standingOverall?.position ?? null,
      totalStudents: standingOverall?.totalStudents ?? null,
      remark: standingOverall?.remark ?? null,
      publishedAt: standingOverall?.publishedAt ?? null,
      subjects: standingSubjectsMapped,
    };

    if (!standing.available && assessments.length === 0 && attendance.total === 0) {
      throw new BadRequestException(
        'No published results, assessment scores or attendance records exist for this student in the selected period.',
      );
    }

    const insights: string[] = [];
    if (attendance.total > 0) {
      insights.push(
        attendance.attendanceRate >= 90
          ? `Attendance is strong at ${attendance.attendanceRate}% across ${attendance.total} recorded sessions.`
          : attendance.attendanceRate >= 75
            ? `Attendance is ${attendance.attendanceRate}% across ${attendance.total} sessions; keep an eye on absences (${attendance.absent}).`
            : `Attendance is low at ${attendance.attendanceRate}% across ${attendance.total} sessions. Please follow up with the school.`,
      );
    }
    if (assessments.length > 0) {
      insights.push(
        `Average assessment score for this period is ${averageScore}% across ${assessments.length} recorded assessment${assessments.length === 1 ? '' : 's'}.`,
      );
    }
    if (assessmentBySubject.length > 0) {
      const best = assessmentBySubject[0];
      insights.push(`Strongest subject in this period: ${best.subject} (${best.averagePercentage}%).`);
      const weakest = assessmentBySubject[assessmentBySubject.length - 1];
      if (
        assessmentBySubject.length > 1 &&
        weakest.averagePercentage < gradingRules.passThreshold
      ) {
        insights.push(`Needs attention: ${weakest.subject} (${weakest.averagePercentage}%).`);
      }
    }
    if (standing.available && standing.averagePercentage > 0) {
      insights.push(
        `Latest published standing: ${standing.averagePercentage}%${standing.position ? ` (position ${standing.position} of ${standing.totalStudents || '?'})` : ''}.`,
      );
    }

    const periodLabel = `${this.periodTitle(period)}`;
    const className = student.enrollments?.[0]?.class?.name || null;
    const sectionName = student.enrollments?.[0]?.section?.name || null;

    return {
      format: 'schoolma-performance-share',
      version: 1,
      title: periodLabel,
      period,
      periodLabel,
      generatedAt: new Date().toISOString(),
      fromDate: fromKey,
      toDate: toKey,
      school: {
        id: school.id,
        name: school.name,
        brandName: school.brandName || school.name,
        logo: school.logo || null,
        logoAssetId: school.logoAssetId || null,
        motto: school.motto || null,
        address: school.address || null,
        phone: school.phone || null,
        email: school.email || null,
        primaryColor: school.primaryColor || '#174d3c',
      },
      student: {
        id: student.id,
        name: studentName(student),
        studentNumber: student.studentNumber,
        className: standing.className || className,
        sectionName,
      },
      academicYear: { id: year.id, name: year.name },
      term: (standingOverall as any)?.term || (term ? { id: term.id, name: term.name } : null),
      summary: {
        attendanceRate: attendance.attendanceRate,
        assessmentsCount: assessments.length,
        averageScore,
        standingAverage: standing.averagePercentage,
        subjectsCount: Math.max(standing.subjects.length, assessmentBySubject.length),
      },
      attendance,
      assessments,
      assessmentSummary: {
        count: assessments.length,
        averagePercentage: averageScore,
        bySubject: assessmentBySubject,
      },
      standing,
      insights,
    };
  }

  async createShare(
    schoolId: string,
    dto: SharePerformanceDto,
    actor: { id: string; roles?: string[] },
  ) {
    const student = await this.prisma.student.findFirst({
      where: { id: dto.studentId, schoolId },
      include: {
        enrollments: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: {
            class: { select: { name: true } },
            section: { select: { name: true } },
          },
        },
      },
    });
    if (!student) throw new NotFoundException('Student not found for this school.');

    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found.');

    const year = await this.resolveAcademicYear(schoolId, dto.academicYearId);
    const term = await this.resolveTerm(schoolId, year.id, dto.termId, dto.period === 'TERM');
    const snapshot = await this.buildSnapshot(school, student, year, term, dto.period);

    const token = randomBytes(24).toString('hex');
    const expiresInDays = dto.expiresInDays ?? 14;
    const expiresAt = new Date(Date.now() + expiresInDays * DAY_MS);
    const publicUrl = `${this.publicBaseUrl()}/performance/view/${token}`;
    const channels = Array.from(new Set((dto.channels || []).map((c) => String(c).toUpperCase())));

    const share = await this.prisma.reportShare.create({
      data: {
        schoolId,
        studentId: student.id,
        academicYearId: year.id,
        termId: snapshot.term?.id || term?.id || null,
        period: dto.period,
        token,
        status: 'ACTIVE',
        expiresAt,
        createdById: actor?.id || null,
        snapshot: snapshot as any,
      },
    });

    let delivery: any = {
      requested: channels,
      sent: false,
      status: channels.length ? 'NOT_SENT' : 'LINK_ONLY',
      message: channels.length
        ? 'No delivery was attempted.'
        : 'Private link created. No email or SMS channel was selected.',
    };

    if (channels.length > 0) {
      const audience = { type: 'STUDENT', studentId: student.id };
      const link = publicUrl;
      const subject = `${snapshot.student.name} - ${snapshot.title}`;
      const content = [
        `Dear Parent/Guardian,`,
        ``,
        `${snapshot.school.name} has shared ${snapshot.student.name}'s ${snapshot.title.toLowerCase()} for ${snapshot.fromDate} to ${snapshot.toDate}.`,
        ``,
        `Open the report securely in your browser (PDF download available):`,
        link,
        ``,
        `This private link expires on ${expiresAt.toISOString().slice(0, 10)}.`,
      ].join('\n');

      try {
        const preview = await this.messaging.preview(
          schoolId,
          {
            channels,
            audience,
          },
          actor,
        );
        if (!preview.guardians || preview.guardians === 0) {
          throw new BadRequestException(
            'No guardians are linked to this student. Add a guardian with an email address or phone number before sending reports.',
          );
        }
        const result = await this.messaging.send(
          schoolId,
          actor?.id,
          {
            subject,
            content,
            channels,
            audience,
          },
          actor,
        );
        delivery = {
          requested: channels,
          sent: true,
          status: 'QUEUED',
          messageId: result.id,
          recipients: result.recipients,
          smsRecipients: result.smsRecipients,
          smsCreditsRequired: result.smsCreditsRequired,
          skipped: result.skipped,
          channels: result.channels,
          note: 'Delivery has been handed to the central messaging provider. Check the messaging log for final delivery status.',
        };
      } catch (error: any) {
        const message = String(error?.message || error).slice(0, 500);
        delivery = {
          requested: channels,
          sent: false,
          status: 'FAILED',
          error: message,
          message: `The private link was created, but sending to guardians failed: ${message}`,
        };
      }
    }

    const updated = await this.prisma.reportShare.update({
      where: { id: share.id },
      data: {
        recipientSummary: {
          channels,
          guardians: delivery.recipients ?? null,
          smsRecipients: delivery.smsRecipients ?? null,
          skipped: delivery.skipped ?? null,
        } as any,
        delivery: delivery as any,
      },
    });

    await this.audit.log({
      schoolId,
      userId: actor?.id,
      action: 'PERFORMANCE_REPORT_SHARED',
      module: 'RESULTS',
      resourceId: updated.id,
      metadata: {
        studentId: student.id,
        period: dto.period,
        channels,
        deliveryStatus: delivery.status,
        expiresAt: expiresAt.toISOString(),
      },
    });

    return {
      share: this.mapShare(updated),
      delivery,
      publicUrl,
    };
  }

  private mapShare(share: any, includeSnapshot = false) {
    const snapshot = share.snapshot || {};
    const token = share.token;
    return {
      id: share.id,
      studentId: share.studentId,
      studentName: snapshot.student?.name || null,
      studentNumber: snapshot.student?.studentNumber || null,
      className: snapshot.student?.className || null,
      period: share.period,
      title: snapshot.title || share.period,
      fromDate: snapshot.fromDate || null,
      toDate: snapshot.toDate || null,
      academicYear: snapshot.academicYear?.name || null,
      term: snapshot.term?.name || null,
      status:
        share.status === 'ACTIVE' && share.expiresAt && new Date(share.expiresAt) < new Date()
          ? 'EXPIRED'
          : share.status,
      expiresAt: share.expiresAt,
      revokedAt: share.revokedAt,
      viewCount: share.viewCount,
      lastViewedAt: share.lastViewedAt,
      createdAt: share.createdAt,
      delivery: share.delivery || null,
      recipientSummary: share.recipientSummary || null,
      publicUrl: share.status === 'ACTIVE' ? `${this.publicBaseUrl()}/performance/view/${token}` : null,
      pdfUrl: share.status === 'ACTIVE' ? `${this.publicBaseUrl()}/api/v1/public/performance/${token}/pdf` : null,
      ...(includeSnapshot ? { snapshot } : {}),
    };
  }

  async listShares(schoolId: string, query: ListSharesQueryDto) {
    const where: any = { schoolId };
    if (query.studentId) where.studentId = query.studentId;
    if (query.status) {
      const status = String(query.status).toUpperCase();
      if (status === 'EXPIRED') {
        where.status = 'ACTIVE';
        where.expiresAt = { lt: new Date() };
      } else {
        where.status = status;
      }
    }
    const shares = await this.prisma.reportShare.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return shares.map((share) => this.mapShare(share));
  }

  async revokeShare(schoolId: string, id: string, actorId?: string) {
    const share = await this.prisma.reportShare.findFirst({ where: { id, schoolId } });
    if (!share) throw new NotFoundException('Shared report not found.');
    const updated = await this.prisma.reportShare.update({
      where: { id: share.id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'PERFORMANCE_SHARE_REVOKED',
      module: 'RESULTS',
      resourceId: updated.id,
      metadata: { studentId: updated.studentId, period: updated.period },
    });
    return this.mapShare(updated);
  }

  private async requirePublicShare(token: string) {
    if (!token || !/^[a-f0-9]{32,64}$/i.test(token)) {
      throw new NotFoundException('This report link is not valid.');
    }
    const share = await this.prisma.reportShare.findUnique({ where: { token } });
    if (!share || share.revokedAt || share.status !== 'ACTIVE') {
      throw new NotFoundException('This report link is no longer available.');
    }
    if (share.expiresAt && share.expiresAt < new Date()) {
      if (share.status === 'ACTIVE') {
        await this.prisma.reportShare.update({
          where: { id: share.id },
          data: { status: 'EXPIRED' },
        });
      }
      throw new GoneException('This report link has expired. Please contact the school for a new link.');
    }
    return share;
  }

  async getPublicSnapshot(token: string) {
    const share = await this.requirePublicShare(token);
    const updated = await this.prisma.reportShare.update({
      where: { id: share.id },
      data: { viewCount: { increment: 1 }, lastViewedAt: new Date() },
      select: { viewCount: true, expiresAt: true, createdAt: true, period: true, snapshot: true, token: true },
    });
    const snapshot = (updated.snapshot || {}) as any;
    if (snapshot?.school) {
      const logo = await this.storage.resolvePublicUrlForCapability(
        share.schoolId,
        snapshot.school.logoAssetId,
        'SCHOOL_LOGO',
      );
      if (logo) {
        snapshot.school = { ...snapshot.school, logo };
      }
    }
    return {
      token: updated.token,
      period: updated.period,
      expiresAt: updated.expiresAt,
      createdAt: updated.createdAt,
      viewCount: updated.viewCount,
      pdfUrl: `${this.publicBaseUrl()}/api/v1/public/performance/${updated.token}/pdf`,
      snapshot,
    };
  }

  async getPublicPdf(token: string) {
    const share = await this.requirePublicShare(token);
    const snapshot = (share.snapshot || {}) as any;
    const buffer = await this.pdf.renderPerformanceSummaryPdf(snapshot);
    const safeName = `${snapshot.student?.name || 'student'}-${snapshot.period || 'performance'}-${snapshot.fromDate || ''}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
    return { buffer, filename: `${safeName || 'performance-report'}.pdf` };
  }

  // ---------- Automated guardian report schedule (spec section 5) ----------

  private static readonly SCHEDULE_SETTING_KEY = 'performanceReportSchedule';

  private defaultScheduleConfig() {
    return {
      enabled: false,
      frequency: 'WEEKLY' as 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'TERM',
      channels: ['EMAIL', 'SMS'] as string[],
      expiresInDays: 14,
      classIds: [] as string[],
      lastRunAt: null as string | null,
      lastRunTermId: null as string | null,
    };
  }

  async getReportSchedule(schoolId: string) {
    const setting = await this.prisma.schoolSetting.findUnique({
      where: { schoolId_key: { schoolId, key: PerformanceService.SCHEDULE_SETTING_KEY } },
    });
    const stored = (setting?.value || {}) as any;
    return { ...this.defaultScheduleConfig(), ...stored };
  }

  // Automated runs still need a real User row to attribute the guardian message
  // (GuardianMessage.authorId is a required FK), so we resolve an actual school
  // admin/principal rather than inventing a system actor.
  private async resolveSchoolActor(schoolId: string) {
    const userRole = await this.prisma.userRole.findFirst({
      where: {
        schoolId,
        role: { name: { in: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] } },
      },
      select: { userId: true, role: { select: { name: true } } },
    });
    if (!userRole) return null;
    return { id: userRole.userId, roles: [userRole.role.name] };
  }

  async updateReportSchedule(schoolId: string, dto: PerformanceReportScheduleDto, actorId?: string) {
    const classIds = Array.from(new Set(dto.classIds ?? []));
    if (classIds.length > 0) {
      const classes = await this.prisma.class.findMany({
        where: { id: { in: classIds }, schoolId },
        select: { id: true },
      });
      if (classes.length !== classIds.length) {
        throw new BadRequestException('One or more selected classes do not belong to this school.');
      }
    }

    const channels = Array.from(
      new Set((dto.channels ?? ['EMAIL', 'SMS']).map((channel) => String(channel).toUpperCase())),
    );

    const existing = await this.getReportSchedule(schoolId);
    const value = {
      ...existing,
      enabled: dto.enabled,
      frequency: dto.frequency,
      channels,
      expiresInDays: dto.expiresInDays ?? existing.expiresInDays ?? 14,
      classIds,
    };

    await this.prisma.schoolSetting.upsert({
      where: { schoolId_key: { schoolId, key: PerformanceService.SCHEDULE_SETTING_KEY } },
      update: { value: value as any },
      create: { schoolId, key: PerformanceService.SCHEDULE_SETTING_KEY, value: value as any },
    });

    await this.audit.log({
      schoolId,
      userId: actorId ?? null,
      action: 'PERFORMANCE_REPORT_SCHEDULE_UPDATED',
      module: 'RESULTS',
      metadata: {
        enabled: value.enabled,
        frequency: value.frequency,
        channels: value.channels,
        classIds: value.classIds,
        expiresInDays: value.expiresInDays,
      },
    });

    return value;
  }

  async runScheduledPerformanceReports() {
    const schools = await this.prisma.school.findMany({ select: { id: true } });
    const summary = {
      schoolsChecked: 0,
      schoolsTriggered: 0,
      sharesCreated: 0,
      skippedNoData: 0,
      skippedDuplicate: 0,
      errors: 0,
    };

    for (const school of schools) {
      summary.schoolsChecked += 1;
      try {
        const config = await this.getReportSchedule(school.id);
        if (!config.enabled) continue;

        const frequency = String(config.frequency || 'WEEKLY').toUpperCase() as
          | 'DAILY'
          | 'WEEKLY'
          | 'MONTHLY'
          | 'TERM';

        let year: any;
        try {
          year = await this.resolveAcademicYear(school.id);
        } catch (error: any) {
          if (error instanceof BadRequestException || error instanceof NotFoundException) {
            this.logger.warn(
              `Scheduled performance reports skipped for school ${school.id}: ${error?.message || error}`,
            );
            continue;
          }
          throw error;
        }

        const term = frequency === 'TERM' ? await this.resolveTerm(school.id, year.id, undefined, true) : null;

        if (frequency === 'TERM') {
          if (!term) {
            this.logger.warn(`Scheduled performance reports skipped for school ${school.id}: no active term found.`);
            continue;
          }
          if (config.lastRunTermId === term.id) continue;
        } else {
          const minAgeDays = frequency === 'MONTHLY' ? 28 : frequency === 'WEEKLY' ? 6 : 1;
          if (config.lastRunAt) {
            const lastRun = new Date(config.lastRunAt);
            if (!Number.isNaN(lastRun.getTime()) && Date.now() - lastRun.getTime() < minAgeDays * DAY_MS) {
              continue;
            }
          }
        }

        const classIds = Array.isArray(config.classIds) && config.classIds.length > 0 ? config.classIds : null;
        const students = await this.prisma.student.findMany({
          where: {
            schoolId: school.id,
            enrollments: {
              some: {
                status: 'ACTIVE',
                ...(classIds ? { classId: { in: classIds } } : {}),
              },
            },
          },
          select: { id: true },
        });

        const actor = await this.resolveSchoolActor(school.id);
        if (!actor) {
          this.logger.warn(
            `Scheduled performance reports skipped for school ${school.id}: no school administrator or principal account was found to attribute guardian messages to.`,
          );
          continue;
        }

        const dedupeFrom =
          frequency === 'TERM'
            ? config.lastRunAt
              ? new Date(config.lastRunAt)
              : new Date(0)
            : new Date(Date.now() - (frequency === 'MONTHLY' ? 28 : frequency === 'WEEKLY' ? 6 : 1) * DAY_MS);

        for (const student of students) {
          try {
            const duplicate = await this.prisma.reportShare.findFirst({
              where: {
                schoolId: school.id,
                studentId: student.id,
                period: frequency,
                status: 'ACTIVE',
                expiresAt: { gt: new Date() },
                createdAt: { gte: dedupeFrom },
                ...(frequency === 'TERM' && term ? { termId: term.id } : {}),
              },
              select: { id: true },
            });
            if (duplicate) {
              summary.skippedDuplicate += 1;
              continue;
            }

            await this.createShare(
              school.id,
              {
                studentId: student.id,
                period: frequency,
                academicYearId: year.id,
                termId: term?.id,
                channels: config.channels,
                expiresInDays: config.expiresInDays,
              },
              actor,
            );
            summary.sharesCreated += 1;
          } catch (error: any) {
            if (error instanceof BadRequestException || error instanceof NotFoundException) {
              summary.skippedNoData += 1;
            } else {
              summary.errors += 1;
              this.logger.warn(
                `Scheduled performance report failed for student ${student.id}: ${error?.message || error}`,
              );
            }
          }
        }

        await this.prisma.schoolSetting.upsert({
          where: { schoolId_key: { schoolId: school.id, key: PerformanceService.SCHEDULE_SETTING_KEY } },
          update: {
            value: {
              ...config,
              lastRunAt: new Date().toISOString(),
              ...(frequency === 'TERM' && term ? { lastRunTermId: term.id } : {}),
            } as any,
          },
          create: {
            schoolId: school.id,
            key: PerformanceService.SCHEDULE_SETTING_KEY,
            value: {
              ...config,
              lastRunAt: new Date().toISOString(),
              ...(frequency === 'TERM' && term ? { lastRunTermId: term.id } : {}),
            } as any,
          },
        });
        summary.schoolsTriggered += 1;
      } catch (error: any) {
        summary.errors += 1;
        this.logger.warn(
          `Scheduled performance report check for school ${school.id} failed: ${error?.message || error}`,
        );
      }
    }

    return summary;
  }
}
