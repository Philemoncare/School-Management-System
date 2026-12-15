import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StudentAccessService } from '../students/student-access.service';
import { AuditService } from '../audit/audit.service';
import { StudentProgressService, ProgressFilters } from '../student-progress/student-progress.service';

@Injectable()
export class StudentPortalService {
  constructor(
    private prisma: PrismaService,
    private studentAccess: StudentAccessService,
    private audit: AuditService,
    private progress: StudentProgressService,
  ) {}

  async getDashboard(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    const [extras, development] = await Promise.all([
      this.getProfileExtras(student, schoolId),
      this.progress.getDevelopment(schoolId, student.id, {}, 'student'),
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
      return {
        student,
        timetable: [],
        assessments: [],
        assignments: [],
        announcements: [],
        notifications: [],
        attendance: { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 },
        ...extras,
        progress: dashboardProgress,
        recentAchievements: development.achievements.slice(0, 3),
        upcomingEvents: development.upcomingEvents.slice(0, 5),
        recentActivities: development.activityTimeline.slice(0, 6),
        goals: development.goals.slice(0, 4),
      };
    }

    const dayOfWeek = new Date().getDay();

    const [timetable, assessments, assignments, announcements, notifications, attendanceGroup] = await Promise.all([
      this.prisma.timetableEntry.findMany({
        where: { classId: enrollment.classId, sectionId: enrollment.sectionId, dayOfWeek, schoolId },
        include: { subject: true, teacher: true, room: true, period: true },
        orderBy: { startTime: 'asc' },
      }),
      this.prisma.assessment.findMany({
        where: { classId: enrollment.classId, sectionId: enrollment.sectionId, status: 'PUBLISHED', schoolId },
        include: { subject: true },
        take: 5,
        orderBy: { startDate: 'asc' },
      }),
      this.prisma.classAssignment.findMany({
        where: { classId: enrollment.classId, sectionId: enrollment.sectionId, status: 'PUBLISHED', schoolId },
        include: { subject: true, submissions: { where: { studentId: student.id } } },
        take: 5,
        orderBy: { dueDate: 'asc' },
      }),
      this.prisma.announcement.findMany({
        where: {
          schoolId,
          status: 'PUBLISHED',
          OR: [
            { audiences: { some: { audienceType: 'ALL' } } },
            { audiences: { some: { audienceType: 'STUDENTS' } } },
            { audiences: { some: { studentId: student.id } } },
            { audiences: { some: { classId: enrollment.classId } } },
          ],
        },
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
      { key: 'photoUrl', label: 'Profile photo', completed: Boolean(student.photoUrl), editable: false, note: 'Managed by your school office.' },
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
              where: { sectionId: enrollment.sectionId || '', status: 'ACTIVE' },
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
      where: { classId: enrollment.classId, sectionId: enrollment.sectionId, schoolId },
      include: { subject: true, teacher: true, room: true, period: true },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });
  }

  async getAttendance(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.prisma.studentAttendance.findMany({
      where: { studentId: student.id, schoolId },
      include: { session: { include: { subject: true } } },
      orderBy: { session: { date: 'desc' } },
    });
  }

  async getAssessments(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) return [];

    return this.prisma.assessment.findMany({
      where: { classId: enrollment.classId, sectionId: enrollment.sectionId, status: 'PUBLISHED', schoolId },
      include: { subject: true, assessmentType: true },
      orderBy: { startDate: 'desc' },
    });
  }

  async getAssignments(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) return [];

    return this.prisma.classAssignment.findMany({
      where: { classId: enrollment.classId, sectionId: enrollment.sectionId, status: 'PUBLISHED', schoolId },
      include: { subject: true, teacher: true, submissions: { where: { studentId: student.id } } },
      orderBy: { dueDate: 'desc' },
    });
  }

  async submitAssignment(userId: string, schoolId: string, assignmentId: string, fileUrl: string, content: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const assignment = await this.prisma.classAssignment.findFirst({
      where: { id: assignmentId, schoolId, status: 'PUBLISHED' },
    });

    if (!assignment) {
      throw new NotFoundException('Assignment not found or closed.');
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
          fileUrl,
          content,
          submittedAt: new Date(),
          status: isLate ? 'LATE' : 'SUBMITTED',
        },
      });
    } else {
      submission = await this.prisma.classAssignmentSubmission.create({
        data: {
          assignmentId,
          studentId: student.id,
          fileUrl,
          content,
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
    });

    return submission;
  }

  async getResults(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.prisma.subjectResult.findMany({
      where: { studentId: student.id, schoolId, status: 'PUBLISHED' },
      include: { subject: true, academicYear: true, term: true },
      orderBy: { publishedAt: 'desc' },
    });
  }

  async getFeesAndInvoices(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const [invoices, payments, receipts] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { studentId: student.id, schoolId },
        include: { items: true },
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
    ]);

    return { invoices, payments, receipts };
  }

  async getLibraryLoans(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    if (!student.userId) return { loans: [], reservations: [], fines: [] };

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

  async getTransportAssignment(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.prisma.transportAssignment.findMany({
      where: { studentId: student.id, schoolId, status: 'ACTIVE' },
      include: { route: true, pickupStop: true, dropoffStop: true },
    });
  }

  async getAnnouncements(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) return [];

    return this.prisma.announcement.findMany({
      where: {
        schoolId,
        status: 'PUBLISHED',
        OR: [
          { audiences: { some: { audienceType: 'ALL' } } },
          { audiences: { some: { audienceType: 'STUDENTS' } } },
          { audiences: { some: { classId: enrollment.classId } } },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getTeachers(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) return [];

    return this.prisma.teacherAssignment.findMany({
      where: { sectionId: enrollment.sectionId || '', status: 'ACTIVE' },
      include: { teacher: true, subject: true },
    });
  }

  async getExaminations(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const enrollment = student.enrollments[0];
    if (!enrollment) return [];

    return this.prisma.examinationSession.findMany({
      where: { classId: enrollment.classId, sectionId: enrollment.sectionId },
      include: { subject: true, room: true, period: true },
      orderBy: { date: 'asc' },
    });
  }

  async getSchoolInfo(userId: string, schoolId: string) {
    return this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        id: true,
        name: true,
        code: true,
        logo: true,
        address: true,
        phone: true,
        email: true,
        timezone: true,
      },
    });
  }
  async getProgress(userId: string, schoolId: string, filters: ProgressFilters = {}) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.progress.getProgress(schoolId, student.id, filters, 'student');
  }

  async getDevelopment(userId: string, schoolId: string, filters: ProgressFilters = {}) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    return this.progress.getDevelopment(schoolId, student.id, filters, 'student');
  }

  async getGoals(userId: string, schoolId: string) {
    const student = await this.studentAccess.getStudentProfile(userId, schoolId);
    const progress = await this.progress.getProgress(schoolId, student.id, {}, 'student');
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

}
