import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StudentAccessService } from '../students/student-access.service';
import { AuditService } from '../audit/audit.service';
import { StudentProgressService, ProgressFilters } from '../student-progress/student-progress.service';
import { ReportCardService } from '../results/report-card.service';
import { PdfService } from '../common/pdf/pdf.service';
import { StorageService } from '../storage/storage.service';
import { summarizeAttendanceRecords } from '../attendance/attendance-summary';
import { parseDateKey } from '../attendance/biometric.utils';
import { Prisma } from '@prisma/client';

const RESOURCE_PREVIEWABLE_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp'];

@Injectable()
export class StudentPortalService {
  constructor(
    private prisma: PrismaService,
    private studentAccess: StudentAccessService,
    private audit: AuditService,
    private progress: StudentProgressService,
    private reportCards: ReportCardService,
    private pdf: PdfService,
    private storage: StorageService,
  ) {}

  private dayOfWeekInSchoolTimezone(timezone?: string | null) {
    try {
      const weekday = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone || 'UTC',
        weekday: 'short',
      }).format(new Date());
      const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      return map[weekday] ?? new Date().getDay();
    } catch {
      return new Date().getDay();
    }
  }

  private announcementAudienceOr(student: any, enrollment: any) {
    const or: any[] = [{ audienceType: { in: ['ALL', 'STUDENTS'] } }, { studentId: student.id }];
    if (student.userId) or.push({ userId: student.userId });
    if (enrollment?.classId) or.push({ classId: enrollment.classId });
    if (enrollment?.sectionId) or.push({ sectionId: enrollment.sectionId });
    return or;
  }

  private announcementWhere(student: any, enrollment: any, schoolId: string): Prisma.AnnouncementWhereInput {
    const now = new Date();
    return {
      schoolId,
      status: 'PUBLISHED',
      AND: [
        { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
        { OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] },
      ],
      audiences: { some: { OR: this.announcementAudienceOr(student, enrollment) } },
    };
  }

  private sectionScope(enrollment: any) {
    return [{ sectionId: enrollment?.sectionId ?? null }, { sectionId: null }];
  }

  private async getFinanceSummary(studentId: string, schoolId: string) {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        studentId,
        schoolId,
        status: { notIn: ['DRAFT', 'VOID', 'CANCELLED'] },
      },
      select: {
        totalAmount: true,
        amountPaid: true,
        balance: true,
        dueDate: true,
        currency: true,
      },
      orderBy: { dueDate: 'asc' },
    });

    const now = new Date();
    let billed = 0;
    let paid = 0;
    let outstanding = 0;
    let overdueCount = 0;
    let nextDueDate: Date | null = null;

    for (const invoice of invoices) {
      billed += Number(invoice.totalAmount);
      paid += Number(invoice.amountPaid);
      const balance = Number(invoice.balance);
      if (balance > 0) {
        outstanding += balance;
        if (invoice.dueDate < now) overdueCount += 1;
        if (!nextDueDate || invoice.dueDate < nextDueDate) nextDueDate = invoice.dueDate;
      }
    }

    return {
      billed,
      paid,
      outstanding,
      overdueCount,
      invoiceCount: invoices.length,
      currency: invoices[0]?.currency ?? null,
      nextDueDate,
    };
  }

  private getStudentExaminations(student: any, enrollment: any, schoolId: string, take?: number) {
    if (!enrollment) return Promise.resolve([]);

    return this.prisma.examinationSession.findMany({
      where: {
        classId: enrollment.classId,
        OR: this.sectionScope(enrollment),
        status: { not: 'CANCELLED' },
        period: { schoolId, status: { notIn: ['DRAFT', 'CANCELLED'] } },
      },
      include: {
        subject: true,
        room: true,
        period: {
          select: { id: true, name: true, code: true, startDate: true, endDate: true, status: true },
        },
        attendance: { where: { studentId: student.id }, select: { status: true, remarks: true } },
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      ...(take ? { take } : {}),
    });
  }

  async getDashboard(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    const [extras, development] = await Promise.all([
      this.getProfileExtras(student, schoolId),
      // Reuse the already-loaded student profile inside progress analytics.
      this.progress.getDevelopment(schoolId, student.id, {}, 'student', student),
    ]);
    const dashboardProgress = {
      summary: development.progress.summary,
      subjectPerformance: development.progress.subjectPerformance,
      trendPoints: development.progress.trendPoints,
      attendance: development.progress.attendance,
      assignments: development.progress.assignments,
      growthIndicators: development.progress.growthIndicators,
      insights: development.progress.insights,
    };

    if (!enrollment) {
      const finance = await this.getFinanceSummary(student.id, schoolId);
      return {
        student,
        timetable: [],
        assessments: [],
        assignments: [],
        announcements: await this.prisma.announcement.findMany({
          where: this.announcementWhere(student, null, schoolId),
          take: 5,
          orderBy: { createdAt: 'desc' },
        }),
        notifications: [],
        examinations: [],
        finance,
        attendance: { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 },
        ...extras,
        progress: dashboardProgress,
        recentAchievements: development.achievements.slice(0, 3),
        upcomingEvents: development.upcomingEvents.slice(0, 5),
        recentActivities: development.activityTimeline.slice(0, 6),
        goals: development.goals.slice(0, 4),
      };
    }

    const dayOfWeek = this.dayOfWeekInSchoolTimezone(extras.school?.timezone);

    const [timetable, assessments, assignments, announcements, notifications, attendanceGroup, examinations, finance] =
      await Promise.all([
        this.prisma.timetableEntry.findMany({
          where: {
            classId: enrollment.classId,
            sectionId: enrollment.sectionId,
            dayOfWeek,
            schoolId,
            status: 'PUBLISHED',
          },
          include: { subject: true, teacher: true, room: true, period: true },
          orderBy: { startTime: 'asc' },
        }),
        this.prisma.assessment.findMany({
          where: {
            classId: enrollment.classId,
            OR: this.sectionScope(enrollment),
            status: 'PUBLISHED',
            schoolId,
          },
          include: { subject: true },
          take: 5,
          orderBy: { startDate: 'asc' },
        }),
        this.prisma.classAssignment.findMany({
          where: {
            classId: enrollment.classId,
            OR: this.sectionScope(enrollment),
            status: 'PUBLISHED',
            schoolId,
          },
          include: { subject: true, submissions: { where: { studentId: student.id } } },
          take: 5,
          orderBy: { dueDate: 'asc' },
        }),
        this.prisma.announcement.findMany({
          where: this.announcementWhere(student, enrollment, schoolId),
          take: 5,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.notification.findMany({
          where: { userId, schoolId },
          take: 5,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.studentAttendance.groupBy({
          by: ['status'],
          where: { studentId: student.id, schoolId },
          _count: true,
        }),
        this.getStudentExaminations(student, enrollment, schoolId, 5),
        this.getFinanceSummary(student.id, schoolId),
      ]);

    const attendance = attendanceGroup.reduce((acc, curr) => {
      acc[curr.status] = curr._count;
      return acc;
    }, {} as Record<string, number>);

    return {
      student,
      enrollment,
      timetable,
      assessments,
      assignments,
      announcements,
      notifications,
      examinations,
      finance,
      attendance,
      ...extras,
      progress: dashboardProgress,
      recentAchievements: development.achievements.slice(0, 3),
      upcomingEvents: development.upcomingEvents.slice(0, 5),
      recentActivities: development.activityTimeline.slice(0, 6),
      goals: development.goals.slice(0, 4),
    };
  }

  private async getProfileExtras(student: any, schoolId: string) {
    const enrollment = student.enrollments?.[0] ?? null;
    const [school, classTeacherAssignment, guardianLink] = await Promise.all([
      this.prisma.school.findUnique({
        where: { id: schoolId },
        select: {
          id: true,
          name: true,
          code: true,
          logo: true,
          logoAssetId: true,
          address: true,
          phone: true,
          email: true,
          timezone: true,
          motto: true,
          principalName: true,
        },
      }),
      enrollment
        ? this.prisma.teacherAssignment.findFirst({
            where: {
              status: 'ACTIVE',
              academicYearId: enrollment.academicYearId,
              designation: { in: ['CLASS_TEACHER', 'FORM_MASTER', 'FORM_MISTRESS'] },
              section: {
                classId: enrollment.classId,
                class: { schoolId },
                ...(enrollment.sectionId ? { id: enrollment.sectionId } : {}),
              },
            },
            include: {
              teacher: {
                select: {
                  id: true,
                  firstName: true,
                  middleName: true,
                  lastName: true,
                  email: true,
                  phone: true,
                  photoUrl: true,
                  photoAssetId: true,
                  specialization: true,
                },
              },
            },
          })
        : Promise.resolve(null),
      this.prisma.studentGuardian.findFirst({
        where: { studentId: student.id },
        include: {
          guardian: {
            select: { id: true, firstName: true, lastName: true, email: true, phone: true },
          },
        },
        orderBy: { isPrimary: 'desc' },
      }),
    ]);

    const teacher = classTeacherAssignment?.teacher;
    const classTeacher = teacher
      ? {
          id: teacher.id,
          name: [teacher.firstName, teacher.middleName, teacher.lastName].filter(Boolean).join(' '),
          email: teacher.email || null,
          phone: teacher.phone || null,
          photoUrl: teacher.photoUrl || null,
          photoAssetId: teacher.photoAssetId || null,
          specialization: teacher.specialization || null,
          designation: classTeacherAssignment?.designation || 'CLASS_TEACHER',
        }
      : null;

    const guardian = guardianLink?.guardian
      ? {
          id: guardianLink.guardian.id,
          name: `${guardianLink.guardian.firstName} ${guardianLink.guardian.lastName}`.trim(),
          relation: guardianLink.relation,
          isPrimary: guardianLink.isPrimary,
          phone: guardianLink.guardian.phone || null,
          email: guardianLink.guardian.email || null,
        }
      : null;

    const completionItems = [
      { key: 'photoUrl', label: 'Profile photo', completed: Boolean(student.photoUrl || student.photoAssetId), editable: true, note: 'You can replace this from your profile.' },
      { key: 'fullName', label: 'Full name', completed: Boolean(student.firstName && student.lastName), editable: false, note: 'Official record managed by your school.' },
      { key: 'studentNumber', label: 'Student ID', completed: Boolean(student.studentNumber), editable: false, note: 'Official record managed by your school.' },
      { key: 'dateOfBirth', label: 'Date of birth', completed: Boolean(student.dateOfBirth), editable: false, note: 'Official record managed by your school.' },
      { key: 'gender', label: 'Gender', completed: Boolean(student.gender), editable: false, note: 'Official record managed by your school.' },
      { key: 'contactPhone', label: 'Contact phone', completed: Boolean(student.contactPhone), editable: true },
      { key: 'contactEmail', label: 'Contact email', completed: Boolean(student.contactEmail), editable: true },
      { key: 'address', label: 'Home address', completed: Boolean(student.address), editable: true },
      { key: 'enrollment', label: 'Class placement', completed: Boolean(enrollment), editable: false, note: 'Managed by your school office.' },
      { key: 'guardian', label: 'Linked guardian', completed: Boolean(guardian), editable: false, note: 'Managed by your school office.' },
    ];
    const completedCount = completionItems.filter((item) => item.completed).length;
    const profileCompletion = {
      percentage: Math.round((completedCount / completionItems.length) * 100),
      completedCount,
      totalCount: completionItems.length,
      items: completionItems,
      missing: completionItems.filter((item) => !item.completed).map((item) => item.label),
    };

    return {
      school,
      classTeacher,
      guardian,
      profileCompletion,
      editableFields: ['contactPhone', 'contactEmail', 'address'],
      enrollmentSummary: enrollment
        ? {
            classId: enrollment.classId,
            sectionId: enrollment.sectionId || null,
            className: enrollment.class?.name || null,
            sectionName: enrollment.section?.name || null,
            academicYearId: enrollment.academicYearId,
            academicYearName: enrollment.academicYear?.name || null,
            termId: enrollment.termId || null,
            termName: enrollment.term?.name || null,
          }
        : null,
    };
  }

  async updateProfile(userId: string, schoolId: string, dto: any) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const allowed = ['contactPhone', 'contactEmail', 'address'];
    const provided = Object.keys(dto || {}).filter((key) => dto[key] !== undefined);
    const disallowed = provided.filter((key) => !allowed.includes(key));
    if (disallowed.length > 0) {
      throw new BadRequestException(
        `${disallowed.join(', ')} ${disallowed.length === 1 ? 'is an official school record' : 'are official school records'} and can only be updated by your school.`,
      );
    }
    const data: any = {};
    if (dto.contactPhone !== undefined) {
      const value = String(dto.contactPhone ?? '').trim();
      if (value && !/^[0-9+()\-\s]{7,20}$/.test(value)) {
        throw new BadRequestException('Enter a valid contact phone number (7-20 digits).');
      }
      data.contactPhone = value || null;
    }
    if (dto.contactEmail !== undefined) {
      const value = String(dto.contactEmail ?? '').trim();
      if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        throw new BadRequestException('Enter a valid contact email address.');
      }
      data.contactEmail = value || null;
    }
    if (dto.address !== undefined) {
      const value = String(dto.address ?? '').trim();
      if (value.length > 300) throw new BadRequestException('Home address must be 300 characters or fewer.');
      data.address = value || null;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Provide at least one personal field to update.');
    }
    await this.prisma.student.update({ where: { id: student.id }, data });
    await this.audit.log({
      userId,
      schoolId,
      action: 'STUDENT_PROFILE_UPDATED',
      module: 'STUDENT_PORTAL',
      resourceId: student.id,
      metadata: { fields: Object.keys(data) },
    });
    return this.getProfile(userId, schoolId);
  }

  async getProfile(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const extras = await this.getProfileExtras(student, schoolId);
    return { ...student, ...extras };
  }

  async updateProfilePhoto(userId: string, schoolId: string, input: string | null | { photoUrl?: string | null; photoAssetId?: string | null }) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const raw = typeof input === 'string' || input == null ? { photoUrl: input, photoAssetId: null } : input;
    const value = typeof raw.photoUrl === 'string' ? raw.photoUrl.trim() : '';
    if (value.toLowerCase().startsWith('data:')) {
      throw new BadRequestException('Inline image data is not accepted. Upload the photo to storage first.');
    }
    if (value && !/^https?:\/\//i.test(value)) {
      throw new BadRequestException('Photo must be a hosted image URL or an uploaded asset id.');
    }
    if (value.length > 2_500_000) {
      throw new BadRequestException('That photo is too large. Please use one under 2 MB.');
    }
    const photoAssetId = raw.photoAssetId ? String(raw.photoAssetId).trim() : '';
    if (photoAssetId) await this.storage.bindAsset(schoolId, photoAssetId, 'STUDENT_PHOTO', { id: userId });
    const previous = (await this.prisma.student.findFirst({ where: { id: student.id, schoolId }, select: { photoAssetId: true } }))?.photoAssetId;

    const updated = await this.prisma.student.update({
      where: { id: student.id },
      data: photoAssetId ? { photoAssetId, photoUrl: null } : { photoAssetId: null, photoUrl: value || null },
      select: { id: true, photoUrl: true, photoAssetId: true },
    });
    if (previous && previous !== updated.photoAssetId) {
      await this.storage.retireIfUnreferenced(schoolId, previous);
    }

    await this.audit.log({
      userId,
      schoolId,
      action: 'STUDENT_PHOTO_UPDATED',
      module: 'STUDENT_PORTAL',
      resourceId: student.id,
    });

    return updated;
  }

  async getClassesAndSubjects(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) return [];

    return this.prisma.classSubject.findMany({
      where: { classId: enrollment.classId, sectionId: enrollment.sectionId, schoolId },
      include: {
        class: true,
        section: true,
        subject: {
          include: {
            teacherAssignments: {
              where: {
                sectionId: enrollment.sectionId || '',
                status: 'ACTIVE',
                section: { class: { schoolId } },
              },
              include: { teacher: true },
            },
          },
        },
      },
    });
  }

  async getTimetable(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) return [];

    return this.prisma.timetableEntry.findMany({
      where: {
        classId: enrollment.classId,
        sectionId: enrollment.sectionId,
        schoolId,
        status: 'PUBLISHED',
      },
      include: { subject: true, teacher: true, room: true, period: true },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });
  }

  async getAttendance(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.prisma.studentAttendance.findMany({
      where: { studentId: student.id, schoolId },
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
  }

  async getAttendanceSummary(userId: string, schoolId: string, filters: any = {}) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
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
        studentId: student.id,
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
    return {
      student: {
        id: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        studentNumber: student.studentNumber,
      },
      summary: summarizeAttendanceRecords(records),
      records,
    };
  }

  async getAssessments(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) return [];

    return this.prisma.assessment.findMany({
      where: {
        classId: enrollment.classId,
        OR: this.sectionScope(enrollment),
        status: 'PUBLISHED',
        schoolId,
      },
      include: { subject: true, assessmentType: true },
      orderBy: { startDate: 'desc' },
    });
  }

  async getAssignments(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) return [];

    return this.prisma.classAssignment.findMany({
      where: {
        classId: enrollment.classId,
        OR: this.sectionScope(enrollment),
        status: 'PUBLISHED',
        schoolId,
      },
      include: { subject: true, teacher: true, submissions: { where: { studentId: student.id } } },
      orderBy: { dueDate: 'desc' },
    });
  }

  async submitAssignment(userId: string, schoolId: string, assignmentId: string, fileUrl: string, content: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) {
      throw new ForbiddenException('You need an active class placement before you can submit work.');
    }

    // The assignment must belong to the student's own class (and either their
    // section or the whole class), otherwise any published assignment in the
    // school could be submitted to.
    const assignment = await this.prisma.classAssignment.findFirst({
      where: {
        id: assignmentId,
        schoolId,
        status: 'PUBLISHED',
        classId: enrollment.classId,
        OR: this.sectionScope(enrollment),
      },
    });

    if (!assignment) {
      throw new NotFoundException('Assignment not found or closed.');
    }

    const submissionContent = typeof content === 'string' ? content.trim() : '';
    const submissionUrl = typeof fileUrl === 'string' ? fileUrl.trim() : '';

    if (!submissionContent && !submissionUrl) {
      throw new BadRequestException('Add a link to your work or write your answer before submitting.');
    }
    if (submissionContent.length > 20000) {
      throw new BadRequestException('Your answer must be 20,000 characters or fewer.');
    }
    if (submissionUrl) {
      if (submissionUrl.length > 2048) {
        throw new BadRequestException('The submission link is too long.');
      }
      let parsed: URL;
      try {
        parsed = new URL(submissionUrl);
      } catch {
        throw new BadRequestException('Enter a valid http(s) link to your work.');
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new BadRequestException('Only http(s) links are allowed.');
      }
    }

    const existingSubmission = await this.prisma.classAssignmentSubmission.findFirst({
      where: { assignmentId, studentId: student.id },
    });

    let submission;
    const isLate = new Date() > assignment.dueDate;
    if (existingSubmission) {
      submission = await this.prisma.classAssignmentSubmission.update({
        where: { id: existingSubmission.id },
        data: {
          fileUrl: submissionUrl || null,
          content: submissionContent || null,
          submittedAt: new Date(),
          status: isLate ? 'LATE' : 'SUBMITTED',
        },
      });
    } else {
      submission = await this.prisma.classAssignmentSubmission.create({
        data: {
          assignmentId,
          studentId: student.id,
          fileUrl: submissionUrl || null,
          content: submissionContent || null,
          status: isLate ? 'LATE' : 'SUBMITTED',
        },
      });
    }

    await this.audit.log({
      userId,
      schoolId,
      action: 'STUDENT_SUBMISSION_SUBMITTED',
      module: 'ACADEMICS',
      resourceId: submission.id,
      metadata: { assignmentId, resubmission: Boolean(existingSubmission) },
    });

    return submission;
  }

  async getResults(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const [subjectResults, overallResults] = await Promise.all([
      this.prisma.subjectResult.findMany({
        where: { studentId: student.id, schoolId, status: 'PUBLISHED' },
        include: { subject: true, academicYear: true, term: true },
        orderBy: { publishedAt: 'desc' },
      }),
      this.prisma.overallResult.findMany({
        where: { studentId: student.id, schoolId, status: 'PUBLISHED' },
        include: { academicYear: true, term: true, class: true },
        orderBy: { publishedAt: 'desc' },
      }),
    ]);

    return { subjectResults, overallResults };
  }

  async getReportCards(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.prisma.reportCard.findMany({
      where: { studentId: student.id, schoolId, status: { in: ['PUBLISHED', 'LOCKED'] } },
      include: { academicYear: true, term: true, class: true },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async getReportCardPdf(userId: string, schoolId: string, reportCardId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    // Ownership is verified here because the shared renderer only applies staff
    // access checks when an actor is supplied.
    const card = await this.prisma.reportCard.findFirst({
      where: {
        id: reportCardId,
        schoolId,
        studentId: student.id,
        status: { in: ['PUBLISHED', 'LOCKED'] },
      },
      select: { id: true },
    });
    if (!card) throw new NotFoundException('Report card not found');

    await this.audit.log({
      userId,
      schoolId,
      action: 'STUDENT_REPORT_CARD_DOWNLOADED',
      module: 'STUDENT_PORTAL',
      resourceId: card.id,
    });

    return this.reportCards.renderSinglePdf(schoolId, card.id);
  }

  async getReceiptPdf(userId: string, schoolId: string, receiptId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const receipt = await this.prisma.receipt.findFirst({
      where: { id: receiptId, schoolId, studentId: student.id },
      include: {
        school: {
          select: {
            id: true,
            name: true,
            address: true,
            phone: true,
            email: true,
            logo: true,
            logoAssetId: true,
            stampUrl: true,
            stampAssetId: true,
            signatureAssetId: true,
            primaryColor: true,
          },
        },
        payment: {
          select: {
            paymentReference: true,
            status: true,
            allocations: {
              select: { amount: true, invoice: { select: { invoiceNumber: true } } },
            },
          },
        },
      },
    });
    if (!receipt) throw new NotFoundException('Receipt not found');

    const issuer = receipt.issuedBy
      ? await this.prisma.user.findUnique({
          where: { id: receipt.issuedBy },
          select: { firstName: true, lastName: true },
        })
      : null;

    await this.audit.log({
      userId,
      schoolId,
      action: 'STUDENT_RECEIPT_DOWNLOADED',
      module: 'STUDENT_PORTAL',
      resourceId: receipt.id,
    });

    const buffer = await this.pdf.renderReceiptPdf({
      school: receipt.school,
      receipt: {
        receiptNumber: receipt.receiptNumber,
        amount: receipt.amount,
        currency: receipt.currency,
        paymentMethod: receipt.paymentMethod,
        paymentDate: receipt.paymentDate,
      },
      payment: receipt.payment,
      student: {
        name: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
        studentNumber: student.studentNumber,
        admissionNumber: student.admissionNumber,
      },
      allocations: (receipt.payment?.allocations ?? []).map((allocation) => ({
        invoiceNumber: allocation.invoice.invoiceNumber,
        amount: allocation.amount,
      })),
      issuedBy: issuer ? `${issuer.firstName} ${issuer.lastName}`.trim() : null,
      generatedAt: new Date(),
    });

    const filename = `receipt-${receipt.receiptNumber.replace(/[^A-Za-z0-9-_]/g, '-')}.pdf`;
    return { buffer, filename };
  }

  async getFeesAndInvoices(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const [invoices, payments, receipts, summary] = await Promise.all([
      this.prisma.invoice.findMany({
        where: {
          studentId: student.id,
          schoolId,
          status: { notIn: ['DRAFT', 'VOID', 'CANCELLED'] },
        },
        include: { items: true, academicYear: true, term: true },
        orderBy: { issueDate: 'desc' },
      }),
      this.prisma.payment.findMany({
        where: { studentId: student.id, schoolId },
        orderBy: { paymentDate: 'desc' },
      }),
      this.prisma.receipt.findMany({
        where: { studentId: student.id, schoolId },
        orderBy: { createdAt: 'desc' },
      }),
      this.getFinanceSummary(student.id, schoolId),
    ]);

    return { invoices, payments, receipts, summary };
  }

  async getLibraryLoans(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { currency: true },
    });
    const currency = school?.currency ?? null;
    if (!student.userId) return { loans: [], reservations: [], fines: [], currency };

    const membership = await this.prisma.libraryMembership.findUnique({
      where: { schoolId_userId: { schoolId, userId: student.userId } },
    });

    if (!membership) return { loans: [], reservations: [], fines: [], currency };

    const [loans, reservations, fines] = await Promise.all([
      this.prisma.libraryLoan.findMany({
        where: { membershipId: membership.id, schoolId },
        include: { bookCopy: { include: { book: true } } },
        orderBy: { loanDate: 'desc' },
      }),
      this.prisma.libraryReservation.findMany({
        where: { membershipId: membership.id, schoolId },
        include: { book: true },
        orderBy: { requestDate: 'desc' },
      }),
      this.prisma.libraryFine.findMany({
        where: { membershipId: membership.id, schoolId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return { loans, reservations, fines, currency };
  }

  async getTransportAssignment(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.prisma.transportAssignment.findMany({
      where: { studentId: student.id, schoolId, status: 'ACTIVE' },
      include: {
        route: true,
        pickupStop: true,
        dropoffStop: true,
        Vehicle: {
          select: {
            id: true,
            registrationNumber: true,
            make: true,
            model: true,
            type: true,
            seatingCapacity: true,
          },
        },
      },
      orderBy: { effectiveDate: 'desc' },
    });
  }

  async getAnnouncements(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0] ?? null;

    return this.prisma.announcement.findMany({
      where: this.announcementWhere(student, enrollment, schoolId),
      include: { author: { select: { firstName: true, lastName: true } } },
      orderBy: [{ publishAt: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async getTeachers(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment?.sectionId) return [];

    return this.prisma.teacherAssignment.findMany({
      where: {
        sectionId: enrollment.sectionId,
        status: 'ACTIVE',
        section: { class: { schoolId } },
      },
      include: { teacher: true, subject: true },
      orderBy: { subject: { name: 'asc' } },
    });
  }

  async getExaminations(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    return this.getStudentExaminations(student, enrollment, schoolId);
  }

  async getSchoolInfo(userId: string, schoolId: string) {
    return this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        code: true,
        logo: true,
        logoAssetId: true,
        address: true,
        phone: true,
        email: true,
        timezone: true,
        currency: true,
      },
    });
  }
  async getProgress(userId: string, schoolId: string, filters: ProgressFilters = {}) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.progress.getProgress(schoolId, student.id, filters, 'student', student);
  }

  async getDevelopment(userId: string, schoolId: string, filters: ProgressFilters = {}) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.progress.getDevelopment(schoolId, student.id, filters, 'student', student);
  }

  async getGoals(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const progress = await this.progress.getProgress(schoolId, student.id, {}, 'student', student);
    return progress.goals;
  }

  async createGoal(userId: string, schoolId: string, dto: any) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.progress.createGoal(schoolId, student.id, userId, dto);
  }

  async updateGoal(userId: string, schoolId: string, goalId: string, dto: any) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.progress.updateGoal(schoolId, student.id, goalId, userId, dto);
  }

  async deleteGoal(userId: string, schoolId: string, goalId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.progress.deleteGoal(schoolId, student.id, goalId, userId);
  }

  private async getResourceScope(studentId: string, schoolId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId, schoolId },
      select: { classId: true, sectionId: true, academicYearId: true },
    });

    return {
      classIds: Array.from(new Set(enrollments.map((enrollment) => enrollment.classId))),
      sectionIds: Array.from(
        new Set(
          enrollments
            .map((enrollment) => enrollment.sectionId)
            .filter((id): id is string => Boolean(id)),
        ),
      ),
      academicYearIds: Array.from(new Set(enrollments.map((enrollment) => enrollment.academicYearId))),
    };
  }

  private resourceEntitlementWhere(
    scope: { classIds: string[]; sectionIds: string[]; academicYearIds: string[] },
    schoolId: string,
  ) {
    return {
      schoolId,
      status: 'PUBLISHED',
      AND: [
        { OR: [{ classId: null }, { classId: { in: scope.classIds } }] },
        { OR: [{ sectionId: null }, { sectionId: { in: scope.sectionIds } }] },
        { OR: [{ academicYearId: null }, { academicYearId: { in: scope.academicYearIds } }] },
      ],
    } as any;
  }

  private mapResource(
    resource: any,
    yearNames: Map<string, string>,
    termNames: Map<string, string>,
  ) {
    let previewType: 'pdf' | 'image' | null = null;
    try {
      const pathname = new URL(resource.url).pathname.toLowerCase();
      if (pathname.endsWith('.pdf')) previewType = 'pdf';
      else if (RESOURCE_PREVIEWABLE_EXTENSIONS.some((ext) => ext !== '.pdf' && pathname.endsWith(ext))) {
        previewType = 'image';
      }
    } catch {
      previewType = null;
    }

    return {
      id: resource.id,
      title: resource.title,
      description: resource.description,
      type: resource.type,
      url: resource.url,
      available: Boolean(resource.url),
      previewType,
      subjectId: resource.subjectId,
      subjectName: resource.subject?.name ?? null,
      subjectCode: resource.subject?.code ?? null,
      teacherName: resource.teacher
        ? [resource.teacher.firstName, resource.teacher.middleName, resource.teacher.lastName]
            .filter(Boolean)
            .join(' ')
        : null,
      classId: resource.classId,
      sectionId: resource.sectionId,
      academicYearId: resource.academicYearId,
      academicYearName: resource.academicYearId ? yearNames.get(resource.academicYearId) ?? null : null,
      termId: resource.termId,
      termName: resource.termId ? termNames.get(resource.termId) ?? null : null,
      createdAt: resource.createdAt,
    };
  }

  async getResources(userId: string, schoolId: string, filters: any = {}) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const scope = await this.getResourceScope(student.id, schoolId);
    const entitlement = this.resourceEntitlementWhere(scope, schoolId);

    const page = Math.max(1, Number.parseInt(String(filters?.page ?? '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(1, Number.parseInt(String(filters?.pageSize ?? '12'), 10) || 12));
    const search = typeof filters?.search === 'string' ? filters.search.trim() : '';

    const extra: any[] = [];
    for (const key of ['subjectId', 'academicYearId', 'termId', 'type'] as const) {
      const value = filters?.[key];
      if (typeof value === 'string' && value.trim()) extra.push({ [key]: value.trim() });
    }
    if (search) {
      extra.push({
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
          { subject: { name: { contains: search, mode: 'insensitive' } } },
        ],
      });
    }

    const where = { ...entitlement, AND: [...entitlement.AND, ...extra] };

    const [total, rows, optionRows] = await Promise.all([
      this.prisma.learningResource.count({ where }),
      this.prisma.learningResource.findMany({
        where,
        include: { subject: true, teacher: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.learningResource.findMany({
        where: entitlement,
        select: { subjectId: true, academicYearId: true, termId: true, type: true },
        take: 500,
      }),
    ]);

    const subjectIds = Array.from(new Set(optionRows.map((row) => row.subjectId).filter((id): id is string => Boolean(id))));
    const yearIds = Array.from(
      new Set(optionRows.map((row) => row.academicYearId).filter((id): id is string => Boolean(id))),
    );
    const termIds = Array.from(new Set(optionRows.map((row) => row.termId).filter((id): id is string => Boolean(id))));
    const types = Array.from(new Set(optionRows.map((row) => row.type).filter(Boolean))).sort();

    const [subjects, academicYears, terms] = await Promise.all([
      subjectIds.length
        ? this.prisma.subject.findMany({
            where: { id: { in: subjectIds }, schoolId },
            select: { id: true, name: true, code: true },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      yearIds.length
        ? this.prisma.academicYear.findMany({
            where: { id: { in: yearIds }, schoolId },
            select: { id: true, name: true },
            orderBy: { startDate: 'desc' },
          })
        : Promise.resolve([]),
      termIds.length
        ? this.prisma.term.findMany({
            where: { id: { in: termIds }, academicYear: { schoolId } },
            select: { id: true, name: true },
            orderBy: { startDate: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    const yearNames = new Map(academicYears.map((year) => [year.id, year.name]));
    const termNames = new Map(terms.map((term) => [term.id, term.name]));

    return {
      items: rows.map((row) => this.mapResource(row, yearNames, termNames)),
      total,
      page,
      pageSize,
      options: { subjects, academicYears, terms, types },
    };
  }

  private async findEntitledResource(userId: string, schoolId: string, resourceId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const scope = await this.getResourceScope(student.id, schoolId);
    const entitlement = this.resourceEntitlementWhere(scope, schoolId);

    const resource = await this.prisma.learningResource.findFirst({
      where: { ...entitlement, id: resourceId, AND: [...entitlement.AND, { id: resourceId }] },
      include: { subject: true, teacher: true },
    });
    if (!resource) throw new NotFoundException('Resource not found');

    const [year, term] = await Promise.all([
      resource.academicYearId
        ? this.prisma.academicYear.findFirst({
            where: { id: resource.academicYearId, schoolId },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
      resource.termId
        ? this.prisma.term.findFirst({
            where: { id: resource.termId, academicYear: { schoolId } },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
    ]);

    return {
      student,
      resource: this.mapResource(
        resource,
        new Map(year ? [[year.id, year.name]] : []),
        new Map(term ? [[term.id, term.name]] : []),
      ),
    };
  }

  async getResource(userId: string, schoolId: string, resourceId: string) {
    const { resource } = await this.findEntitledResource(userId, schoolId, resourceId);
    return resource;
  }

  async downloadResource(userId: string, schoolId: string, resourceId: string) {
    const { student, resource } = await this.findEntitledResource(userId, schoolId, resourceId);

    await this.audit.log({
      userId,
      schoolId,
      action: 'STUDENT_RESOURCE_DOWNLOADED',
      module: 'STUDENT_PORTAL',
      resourceId: resource.id,
      metadata: { type: resource.type },
    });

    return { url: resource.url, title: resource.title, type: resource.type };
  }
}
