import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { GuardianAccessService } from '../guardians/guardian-access.service';
import { AttendanceNotificationService } from '../attendance/attendance-notification.service';
import { StudentProgressService, ProgressFilters } from '../student-progress/student-progress.service';
import { ReportCardService } from '../results/report-card.service';
import { summarizeAttendanceRecords } from '../attendance/attendance-summary';
import { parseDateKey } from '../attendance/biometric.utils';

@Injectable()
export class ParentPortalService {
  constructor(
    private prisma: PrismaService,
    private guardianAccess: GuardianAccessService,
    private attendanceNotifications: AttendanceNotificationService,
    private progress: StudentProgressService,
    private reportCards: ReportCardService,
  ) {}

  async getAttendanceNotifications(userId: string, schoolId: string, days = 30) {
    const students = await this.guardianAccess.getAuthorizedStudents(userId, schoolId);
    const studentIds = students.map((student: any) => student.id);
    if (studentIds.length === 0) {
      return this.attendanceNotifications.getSummary(schoolId, {
        studentIds: [],
        userId,
        days,
      });
    }
    return this.attendanceNotifications.getSummary(schoolId, {
      studentIds,
      userId,
      days,
    });
  }

  async getDashboard(userId: string, schoolId: string) {
    const students = await this.guardianAccess.getAuthorizedStudents(userId, schoolId);

    if (students.length === 0) {
      const emptyAlerts = await this.getAttendanceNotifications(userId, schoolId);
      return {
        guardian: await this.prisma.guardian.findUnique({ where: { userId } }),
        students: [],
        activeStudentId: null,
        summary: {
          attendance: {},
          upcomingAssessments: [],
          recentResults: [],
          outstandingFees: 0,
          timetable: [],
        },
        announcements: await this.getAnnouncements(schoolId, []),
        notifications: await this.getNotifications(userId, schoolId),
        attendanceNotifications: emptyAlerts,
      };
    }

    const studentIds = students.map((s) => s.id);
    const activeStudent = students[0]; // Default to first student

    // Fetch aggregated dashboard data
    const [
      announcements,
      notifications,
      attendance,
      upcomingAssessments,
      recentResults,
      outstandingFees,
      timetable,
      attendanceNotifications,
    ] = await Promise.all([
      this.getAnnouncements(schoolId, studentIds),
      this.getNotifications(userId, schoolId),
      this.getAttendanceSummary(activeStudent.id),
      this.getUpcomingAssessments(activeStudent.id),
      this.getRecentResults(activeStudent.id),
      this.getOutstandingFees(activeStudent.id),
      this.getTodayTimetable(activeStudent.id),
      this.getAttendanceNotifications(userId, schoolId),
    ]);

    return {
      guardian: await this.prisma.guardian.findUnique({ where: { userId } }),
      students,
      activeStudentId: activeStudent.id,
      summary: {
        attendance,
        upcomingAssessments,
        recentResults,
        outstandingFees,
        timetable,
      },
      announcements,
      notifications,
      attendanceNotifications,
    };
  }

  private async getAnnouncements(schoolId: string, studentIds: string[]) {
    let classIds: string[] = [];
    if (studentIds.length > 0) {
      const enrollments = await this.prisma.enrollment.findMany({
        where: { studentId: { in: studentIds } },
        select: { classId: true },
      });
      classIds = enrollments.map((e) => e.classId).filter(Boolean);
    }

    return this.prisma.announcement.findMany({
      where: {
        schoolId,
        status: 'PUBLISHED',
        OR: [
          { audiences: { some: { audienceType: 'ALL' } } },
          { audiences: { some: { audienceType: 'PARENTS' } } },
          { audiences: { some: { studentId: { in: studentIds } } } },
          ...(classIds.length ? [{ audiences: { some: { classId: { in: classIds } } } }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
  }

  private async getNotifications(userId: string, schoolId: string) {
    return this.prisma.notification.findMany({
      where: {
        userId,
        schoolId,
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
  }

  private async getAttendanceSummary(studentId: string) {
    const records = await this.prisma.studentAttendance.groupBy({
      by: ['status'],
      where: { studentId },
      _count: true,
    });

    return records.reduce((acc, curr) => {
      acc[curr.status] = curr._count;
      return acc;
    }, {} as Record<string, number>);
  }

  private async getUpcomingAssessments(studentId: string) {
    // Need to find active enrollment first
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { studentId, status: 'ACTIVE' },
    });

    if (!enrollment) return [];

    return this.prisma.assessment.findMany({
      where: {
        classId: enrollment.classId,
        sectionId: enrollment.sectionId,
        startDate: { gte: new Date() },
        status: 'PUBLISHED',
      },
      orderBy: { startDate: 'asc' },
      take: 5,
    });
  }

  private async getRecentResults(studentId: string) {
    return this.prisma.subjectResult.findMany({
      where: {
        studentId,
        status: 'PUBLISHED',
      },
      include: {
        subject: true,
      },
      orderBy: { publishedAt: 'desc' },
      take: 5,
    });
  }

  private async getOutstandingFees(studentId: string) {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        studentId,
        status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] },
      },
      select: {
        balance: true,
      },
    });

    return invoices.reduce((sum, inv) => sum + Number(inv.balance), 0);
  }

  private async getTodayTimetable(studentId: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { studentId, status: 'ACTIVE' },
    });

    if (!enrollment) return [];

    const dayOfWeek = new Date().getDay(); // 0 = Sunday, 1 = Monday, ...

    return this.prisma.timetableEntry.findMany({
      where: {
        classId: enrollment.classId,
        sectionId: enrollment.sectionId,
        dayOfWeek,
      },
      include: {
        subject: true,
        teacher: true,
        room: true,
        period: true,
      },
      orderBy: { startTime: 'asc' },
    });
  }

  async getChildProfile(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    return this.prisma.student.findUnique({
      where: { id: studentId },
      include: {
        enrollments: {
          where: { status: 'ACTIVE' },
          include: {
            class: true,
            section: true,
            academicYear: true,
          },
        },
        guardians: {
          include: {
            guardian: true,
          },
        },
      },
    });
  }

  async getChildAcademics(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { studentId, status: 'ACTIVE' },
      include: {
        class: {
          include: {
            classSubjects: {
              include: {
                subject: true,
              },
            },
          },
        },
        academicYear: true,
        term: true,
      },
    });

    if (!enrollment) throw new NotFoundException('Active enrollment not found');

    const [recentAssessments, publishedResults] = await Promise.all([
      this.prisma.assessment.findMany({
        where: {
          classId: enrollment.classId,
          sectionId: enrollment.sectionId,
          status: 'PUBLISHED',
        },
        take: 10,
        orderBy: { startDate: 'desc' },
      }),
      this.prisma.subjectResult.findMany({
        where: {
          studentId,
          status: 'PUBLISHED',
        },
        include: { subject: true },
        take: 10,
        orderBy: { publishedAt: 'desc' },
      }),
    ]);

    return {
      enrollment,
      recentAssessments,
      publishedResults,
    };
  }

  async getChildTimetable(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { studentId, status: 'ACTIVE' },
    });

    if (!enrollment) throw new NotFoundException('Active enrollment not found');

    return this.prisma.timetableEntry.findMany({
      where: {
        classId: enrollment.classId,
        sectionId: enrollment.sectionId,
      },
      include: {
        subject: true,
        teacher: true,
        room: true,
        period: true,
      },
      orderBy: [
        { dayOfWeek: 'asc' },
        { startTime: 'asc' },
      ],
    });
  }

  async getChildAttendance(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    return this.prisma.studentAttendance.findMany({
      where: { studentId, schoolId, session: { schoolId } },
      include: {
        session: {
          include: {
            subject: true,
            class: { select: { id: true, name: true } },
            section: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { session: { date: 'desc' } },
      take: 200,
    });
  }

  async getChildAttendanceSummary(
    userId: string,
    schoolId: string,
    studentId: string,
    filters: any = {},
  ) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);
    const dateFilter: any = {};
    if (typeof filters.startDate === 'string' && filters.startDate.trim()) {
      const start = parseDateKey(filters.startDate);
      if (!Number.isNaN(start.getTime())) dateFilter.gte = start;
    }
    if (typeof filters.endDate === 'string' && filters.endDate.trim()) {
      const end = parseDateKey(filters.endDate);
      if (!Number.isNaN(end.getTime())) dateFilter.lte = end;
    }
    const records = await this.prisma.studentAttendance.findMany({
      where: {
        studentId,
        schoolId,
        session: {
          schoolId,
          ...(typeof filters.academicYearId === 'string' && filters.academicYearId.trim()
            ? { academicYearId: filters.academicYearId.trim() }
            : {}),
          ...(typeof filters.termId === 'string' && filters.termId.trim()
            ? { termId: filters.termId.trim() }
            : {}),
          ...(Object.keys(dateFilter).length ? { date: dateFilter } : {}),
        },
      },
      include: {
        session: {
          include: {
            subject: true,
            class: { select: { id: true, name: true } },
            section: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { session: { date: 'desc' } },
    });
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, schoolId },
      select: { id: true, firstName: true, lastName: true, studentNumber: true },
    });
    return {
      student,
      summary: summarizeAttendanceRecords(records),
      records,
    };
  }

  async getChildFinance(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    const [invoices, payments, receipts] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { studentId },
        include: { items: true },
        orderBy: { issueDate: 'desc' },
      }),
      this.prisma.payment.findMany({
        where: { studentId },
        include: { receipts: true },
        orderBy: { paymentDate: 'desc' },
      }),
      this.prisma.receipt.findMany({
        where: { studentId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return { invoices, payments, receipts };
  }

  async getChildResults(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    return this.prisma.subjectResult.findMany({
      where: {
        studentId,
        status: 'PUBLISHED',
      },
      include: {
        subject: true,
        academicYear: true,
        term: true,
      },
      orderBy: { publishedAt: 'desc' },
    });
  }

  async getChildAssessments(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { studentId, status: 'ACTIVE' },
    });

    if (!enrollment) return [];

    return this.prisma.assessment.findMany({
      where: {
        classId: enrollment.classId,
        sectionId: enrollment.sectionId,
        status: 'PUBLISHED',
      },
      include: {
        subject: true,
        assessmentType: true,
      },
      orderBy: { startDate: 'desc' },
    });
  }

  async getChildAssignments(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { studentId, status: 'ACTIVE' },
    });

    if (!enrollment) return [];

    return this.prisma.classAssignment.findMany({
      where: {
        classId: enrollment.classId,
        sectionId: enrollment.sectionId,
        status: 'PUBLISHED',
      },
      include: {
        subject: true,
        submissions: {
          where: { studentId },
        },
      },
      orderBy: { dueDate: 'desc' },
    });
  }

  async getChildTransport(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    return this.prisma.transportAssignment.findMany({
      where: { studentId, status: 'ACTIVE' },
      include: {
        route: {
          include: {
            stops: true,
          },
        },
        pickupStop: true,
        dropoffStop: true,
      },
    });
  }

  async getChildLibrary(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: { userId: true },
    });

    if (!student?.userId) return { loans: [], reservations: [], fines: [] };

    const membership = await this.prisma.libraryMembership.findUnique({
      where: { schoolId_userId: { schoolId, userId: student.userId } },
    });

    if (!membership) return { loans: [], reservations: [], fines: [] };

    const [loans, reservations, fines] = await Promise.all([
      this.prisma.libraryLoan.findMany({
        where: { membershipId: membership.id },
        include: { bookCopy: { include: { book: true } } },
      }),
      this.prisma.libraryReservation.findMany({
        where: { membershipId: membership.id },
        include: { book: true },
      }),
      this.prisma.libraryFine.findMany({
        where: { membershipId: membership.id },
      }),
    ]);

    return { loans, reservations, fines };
  }
  async getChildProgress(
    userId: string,
    schoolId: string,
    studentId: string,
    filters: ProgressFilters = {},
  ) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);
    const progress = await this.progress.getProgress(schoolId, studentId, filters, 'guardian');
    return { ...progress, goals: [] };
  }

  async getChildDevelopment(
    userId: string,
    schoolId: string,
    studentId: string,
    filters: ProgressFilters = {},
  ) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);
    const development = await this.progress.getDevelopment(schoolId, studentId, filters, 'guardian');
    return { ...development, goals: [], progress: { ...development.progress, goals: [] } };
  }

  async getChildReportCards(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    return this.prisma.reportCard.findMany({
      where: {
        studentId,
        schoolId,
        status: { in: ['PUBLISHED', 'LOCKED'] },
      },
      include: { academicYear: true, term: true, class: true },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async getChildReportCardPdf(userId: string, schoolId: string, studentId: string, reportCardId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);

    const card = await this.prisma.reportCard.findFirst({
      where: {
        id: reportCardId,
        schoolId,
        studentId,
        status: { in: ['PUBLISHED', 'LOCKED'] },
      },
      select: { id: true },
    });
    if (!card) throw new NotFoundException('Report card not found');

    return this.reportCards.renderSinglePdf(schoolId, card.id);
  }

  async getChildTranscriptPdf(userId: string, schoolId: string, studentId: string) {
    await this.guardianAccess.validateStudentAccess(userId, schoolId, studentId);
    return this.reportCards.renderTranscriptPdf(schoolId, studentId);
  }

}
