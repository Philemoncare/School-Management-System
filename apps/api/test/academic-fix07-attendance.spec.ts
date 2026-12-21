import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { EmailProvider } from '../src/communication/providers/email.provider';

const DATA_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('ACADEMIC FIX 07: Student Attendance Management and Reporting (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;

  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const emailProviderMock = {
    send: jest.fn().mockResolvedValue({ success: true, reference: 'test-email' }),
  };
  const state: any = {
    users: {},
    clients: {},
    academic: {},
    students: {},
    records: {},
    sessions: {},
  };

  const makeClient = (token: string, schoolId: string) => ({
    get: (path: string) =>
      request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-school-id', schoolId),
    post: (path: string) =>
      request(app.getHttpServer())
        .post(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-school-id', schoolId),
    put: (path: string) =>
      request(app.getHttpServer())
        .put(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-school-id', schoolId),
    patch: (path: string) =>
      request(app.getHttpServer())
        .patch(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-school-id', schoolId),
    delete: (path: string) =>
      request(app.getHttpServer())
        .delete(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-school-id', schoolId),
  });

  const createStudent = async (
    label: string,
    options: { schoolId?: string; userId?: string } = {},
  ) => {
    return prisma.student.create({
      data: {
        schoolId: options.schoolId ?? state.schoolA.id,
        userId: options.userId ?? null,
        firstName: label,
        lastName: 'Learner',
        studentNumber: `STU-${label}-${unique}`,
        admissionNumber: `ADM-${label}-${unique}`,
        admissionDate: new Date('2024-09-01'),
        dateOfBirth: new Date('2012-05-10'),
        status: 'ACTIVE',
      },
    });
  };

  const createEnrollment = async (
    studentId: string,
    academicYearId: string,
    classId: string,
    sectionId: string | null,
    schoolId = state.schoolA.id,
  ) => {
    return prisma.enrollment.create({
      data: {
        schoolId,
        studentId,
        academicYearId,
        classId,
        sectionId,
        status: 'ACTIVE',
      },
    });
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EmailProvider)
      .useValue(emailProviderMock)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    prisma = app.get<PrismaService>(PrismaService);
    jwt = new JwtService({
      secret: process.env.JWT_SECRET || 'development-only-insecure-secret',
    });
    await app.init();

    const schoolA = await prisma.school.create({
      data: {
        name: `Attendance Academy A ${unique}`,
        code: `AA-${unique}`,
        slug: `aa-${unique}`,
        logo: DATA_PNG,
        address: '1 Attendance Way, Accra',
        phone: '+233302555555',
        email: `attendance.a.${unique}@school.test`,
        currency: 'GHS',
        timezone: 'UTC',
        status: 'ACTIVE',
        attendanceNotifyGuardians: true,
        attendanceNotifyOnAbsent: true,
        attendanceNotifyOnClockIn: false,
        attendanceNotifyOnLate: false,
        attendanceNotifyOnClockOut: false,
        attendanceNotifyOnCorrection: false,
        attendanceNotifyOnExcused: false,
        attendanceNotifySms: false,
        attendanceNotifyEmail: false,
        attendanceNotifyInApp: true,
        attendanceNotifyMode: 'IMMEDIATE',
        attendanceNotifyMultipleGuardians: true,
        attendanceRequireReason: false,
      },
    });
    const schoolB = await prisma.school.create({
      data: {
        name: `Attendance Academy B ${unique}`,
        code: `AB-${unique}`,
        slug: `ab-${unique}`,
        logo: DATA_PNG,
        address: '2 Attendance Way, Kumasi',
        phone: '+233322666666',
        email: `attendance.b.${unique}@school.test`,
        currency: 'GHS',
        timezone: 'UTC',
        status: 'ACTIVE',
        attendanceNotifyGuardians: true,
        attendanceNotifyOnAbsent: true,
        attendanceNotifyOnClockIn: false,
        attendanceNotifyOnLate: false,
        attendanceNotifySms: false,
        attendanceNotifyEmail: false,
        attendanceNotifyInApp: true,
        attendanceNotifyMode: 'IMMEDIATE',
      },
    });
    state.schoolA = schoolA;
    state.schoolB = schoolB;

    const createUserWithSession = async (
      email: string,
      firstName: string,
      lastName: string,
      schoolId: string,
      roleId: string,
      roleName: string,
    ) => {
      const user = await prisma.user.create({
        data: {
          email,
          passwordHash: 'test-password-hash',
          firstName,
          lastName,
          accountState: 'ACTIVE',
          emailVerified: new Date(),
          memberships: { create: { schoolId, status: 'ACTIVE' } },
        },
      });
      await prisma.userRole.create({ data: { userId: user.id, roleId, schoolId } });
      const session = await prisma.userSession.create({
        data: {
          userId: user.id,
          schoolId,
          tokenHash: `session-${roleName}-${email}`,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      const token = jwt.sign({
        sub: user.id,
        email: user.email,
        sid: session.id,
        roles: [roleName],
      });
      return { user, session, token };
    };

    const adminRoleA = await prisma.role.create({
      data: { name: 'SCHOOL_ADMIN', schoolId: schoolA.id, isSystem: true },
    });
    const teacherRoleA = await prisma.role.create({
      data: { name: 'TEACHER', schoolId: schoolA.id, isSystem: true },
    });
    const studentRoleA = await prisma.role.create({
      data: { name: 'STUDENT', schoolId: schoolA.id, isSystem: true },
    });
    const parentRoleA = await prisma.role.create({
      data: { name: 'PARENT', schoolId: schoolA.id, isSystem: true },
    });
    const adminRoleB = await prisma.role.create({
      data: { name: 'SCHOOL_ADMIN', schoolId: schoolB.id, isSystem: true },
    });

    const adminA = await createUserWithSession(
      `admin.a.${unique}@attendance.test`,
      'Admin',
      'A',
      schoolA.id,
      adminRoleA.id,
      'SCHOOL_ADMIN',
    );
    const teacherA = await createUserWithSession(
      `teacher.a.${unique}@attendance.test`,
      'Teacher',
      'A',
      schoolA.id,
      teacherRoleA.id,
      'TEACHER',
    );
    const adminB = await createUserWithSession(
      `admin.b.${unique}@attendance.test`,
      'Admin',
      'B',
      schoolB.id,
      adminRoleB.id,
      'SCHOOL_ADMIN',
    );
    const studentPortalUser = await createUserWithSession(
      `student.portal.${unique}@attendance.test`,
      'Ama',
      'Learner',
      schoolA.id,
      studentRoleA.id,
      'STUDENT',
    );
    const parentPortalUser = await createUserWithSession(
      `parent.portal.${unique}@attendance.test`,
      'Parent',
      'Guardian',
      schoolA.id,
      parentRoleA.id,
      'PARENT',
    );
    state.users = {
      adminA,
      teacherA,
      adminB,
      studentPortalUser,
      parentPortalUser,
    };
    state.clients = {
      adminA: makeClient(adminA.token, schoolA.id),
      teacherA: makeClient(teacherA.token, schoolA.id),
      adminB: makeClient(adminB.token, schoolB.id),
      student: makeClient(studentPortalUser.token, schoolA.id),
      studentInB: makeClient(studentPortalUser.token, schoolB.id),
      parent: makeClient(parentPortalUser.token, schoolA.id),
      parentInB: makeClient(parentPortalUser.token, schoolB.id),
    };

    const yearA = await prisma.academicYear.create({
      data: {
        schoolId: schoolA.id,
        name: '2025/2026 Academic Year',
        code: `2025-2026-${unique}`,
        startDate: new Date('2025-09-01'),
        endDate: new Date('2026-07-31'),
        isCurrent: true,
        status: 'ACTIVE',
      },
    });
    const term1 = await prisma.term.create({
      data: {
        academicYearId: yearA.id,
        name: 'Term 1',
        code: 'T1',
        sequence: 1,
        startDate: new Date('2025-09-01'),
        endDate: new Date('2025-12-15'),
        status: 'ACTIVE',
      },
    });
    const term2 = await prisma.term.create({
      data: {
        academicYearId: yearA.id,
        name: 'Term 2',
        code: 'T2',
        sequence: 2,
        startDate: new Date('2026-01-10'),
        endDate: new Date('2026-04-10'),
        status: 'UPCOMING',
      },
    });
    const yearB1 = await prisma.academicYear.create({
      data: {
        schoolId: schoolB.id,
        name: '2025/2026 Academic Year',
        code: `B-2025-2026-${unique}`,
        startDate: new Date('2025-09-01'),
        endDate: new Date('2026-07-31'),
        isCurrent: true,
        status: 'ACTIVE',
      },
    });
    const class1 = await prisma.class.create({
      data: { schoolId: schoolA.id, name: 'JHS 1', code: `JHS1-${unique}`, level: 1 },
    });
    const class2 = await prisma.class.create({
      data: { schoolId: schoolA.id, name: 'JHS 2', code: `JHS2-${unique}`, level: 2 },
    });
    const sec1A = await prisma.section.create({
      data: { classId: class1.id, name: 'Gold', code: 'A' },
    });
    const sec1B = await prisma.section.create({
      data: { classId: class1.id, name: 'Silver', code: 'B' },
    });
    const sec2A = await prisma.section.create({
      data: { classId: class2.id, name: 'Gold', code: 'A' },
    });
    const subjectA = await prisma.subject.create({
      data: { schoolId: schoolA.id, name: 'Mathematics', code: `MATH-${unique}` },
    });
    const classB1 = await prisma.class.create({
      data: { schoolId: schoolB.id, name: 'Basic 1', code: `B1-${unique}`, level: 1 },
    });
    const secB1 = await prisma.section.create({
      data: { classId: classB1.id, name: 'Blue', code: 'A' },
    });

    const teacherRecord = await prisma.teacher.create({
      data: {
        schoolId: schoolA.id,
        userId: teacherA.user.id,
        firstName: 'Teacher',
        lastName: 'A',
        email: `teacher.record.a.${unique}@attendance.test`,
        employeeId: `EMP-${unique}`,
        status: 'ACTIVE',
      },
    });
    await prisma.teacherAssignment.create({
      data: {
        teacherId: teacherRecord.id,
        subjectId: subjectA.id,
        sectionId: sec1A.id,
        academicYearId: yearA.id,
        termId: term1.id,
        status: 'ACTIVE',
      },
    });

    const st1 = await createStudent('Ama', { userId: studentPortalUser.user.id });
    const st2 = await createStudent('Kofi');
    const st3 = await createStudent('OtherSection');
    const st4 = await createStudent('ReportOne');
    const st5 = await createStudent('ReportTwo');
    const corr = await createStudent('Correction');
    const stB = await createStudent('SchoolB', { schoolId: schoolB.id });

    await createEnrollment(st1.id, yearA.id, class1.id, sec1A.id);
    await createEnrollment(st2.id, yearA.id, class1.id, sec1A.id);
    await createEnrollment(corr.id, yearA.id, class1.id, sec1A.id);
    await createEnrollment(st3.id, yearA.id, class1.id, sec1B.id);
    await createEnrollment(st4.id, yearA.id, class2.id, sec2A.id);
    await createEnrollment(st5.id, yearA.id, class2.id, sec2A.id);
    await createEnrollment(stB.id, yearB1.id, classB1.id, secB1.id, schoolB.id);

    const parentGuardian = await prisma.guardian.create({
      data: {
        userId: parentPortalUser.user.id,
        firstName: 'Parent',
        lastName: 'Guardian',
        email: `parent.guardian.${unique}@attendance.test`,
        phone: `+23324${String(Date.now()).slice(-7)}`,
        preferredLanguage: 'en',
        smsAlertsEnabled: false,
        emailAlertsEnabled: false,
        inAppAlertsEnabled: true,
      },
    });
    await prisma.studentGuardian.create({
      data: {
        studentId: st2.id,
        guardianId: parentGuardian.id,
        relation: 'Parent',
        isPrimary: true,
      },
    });

    state.academic = {
      yearA,
      yearB1,
      term1,
      term2,
      class1,
      class2,
      sec1A,
      sec1B,
      sec2A,
      subjectA,
      classB1,
      secB1,
    };
    state.students = { st1, st2, st3, st4, st5, corr, stB };
    state.teacherRecord = teacherRecord;
    state.parentGuardian = parentGuardian;
  });

  afterAll(async () => {
    if (prisma) {
      const safe = async (label: string, fn: () => Promise<any>) => {
        try {
          await fn();
        } catch (error) {
          console.warn(`[cleanup] ${label}: ${(error as Error).message}`);
        }
      };
      const schoolIds = [state.schoolA?.id, state.schoolB?.id].filter(Boolean);
      const userIds = Object.values(state.users || {})
        .map((entry: any) => entry?.user?.id)
        .filter(Boolean);
      const guardianIds = [state.parentGuardian?.id].filter(Boolean);
      const sessionIds = (
        await prisma.attendanceSession
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((row) => row.id);
      const messageIds = (
        await prisma.guardianMessage
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((row) => row.id);
      const notificationIds = (
        await prisma.notification
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((row) => row.id);
      const templateIds = (
        await prisma.notificationTemplate
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((row) => row.id);
      const classIds = (
        await prisma.class
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((row) => row.id);
      const yearIds = (
        await prisma.academicYear
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((row) => row.id);
      const studentIds = (
        await prisma.student
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((row) => row.id);
      const teacherIds = (
        await prisma.teacher
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((row) => row.id);

      await safe('notificationDelivery', () =>
        notificationIds.length
          ? prisma.notificationDelivery.deleteMany({
              where: { notificationId: { in: notificationIds } },
            })
          : Promise.resolve(),
      );
      await safe('guardianMessageRecipient', () =>
        messageIds.length || guardianIds.length || studentIds.length
          ? prisma.guardianMessageRecipient.deleteMany({
              where: {
                OR: [
                  ...(messageIds.length ? [{ messageId: { in: messageIds } }] : []),
                  ...(sessionIds.length
                    ? [{ attendanceId: { in: sessionIds } }]
                    : []),
                  ...(guardianIds.length ? [{ guardianId: { in: guardianIds } }] : []),
                  ...(studentIds.length ? [{ studentId: { in: studentIds } }] : []),
                ],
              },
            })
          : Promise.resolve(),
      );
      await safe('guardianMessage', () =>
        prisma.guardianMessage.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('notification', () =>
        prisma.notification.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('attendanceRecordHistory', () =>
        prisma.attendanceRecordHistory.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('studentAttendance', () =>
        prisma.studentAttendance.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('attendanceSession', () =>
        prisma.attendanceSession.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('notificationTemplateVersion', () =>
        templateIds.length
          ? prisma.notificationTemplateVersion.deleteMany({
              where: { templateId: { in: templateIds } },
            })
          : Promise.resolve(),
      );
      await safe('notificationTemplate', () =>
        prisma.notificationTemplate.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('teacherAssignment', () =>
        teacherIds.length
          ? prisma.teacherAssignment.deleteMany({
              where: { teacherId: { in: teacherIds } },
            })
          : Promise.resolve(),
      );
      await safe('studentGuardian', () =>
        guardianIds.length || studentIds.length
          ? prisma.studentGuardian.deleteMany({
              where: {
                OR: [
                  ...(guardianIds.length ? [{ guardianId: { in: guardianIds } }] : []),
                  ...(studentIds.length ? [{ studentId: { in: studentIds } }] : []),
                ],
              },
            })
          : Promise.resolve(),
      );
      await safe('guardian', () =>
        guardianIds.length
          ? prisma.guardian.deleteMany({ where: { id: { in: guardianIds } } })
          : Promise.resolve(),
      );
      await safe('teacher', () =>
        prisma.teacher.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('enrollment', () =>
        prisma.enrollment.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('student', () =>
        prisma.student.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('section', () =>
        classIds.length
          ? prisma.section.deleteMany({ where: { classId: { in: classIds } } })
          : Promise.resolve(),
      );
      await safe('class', () =>
        prisma.class.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('subject', () =>
        prisma.subject.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('term', () =>
        yearIds.length
          ? prisma.term.deleteMany({ where: { academicYearId: { in: yearIds } } })
          : Promise.resolve(),
      );
      await safe('academicYear', () =>
        prisma.academicYear.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('auditLog', () =>
        prisma.auditLog.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('outboxEvent', () =>
        prisma.outboxEvent.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('userSession', () =>
        prisma.userSession.deleteMany({
          where: { OR: [{ userId: { in: userIds } }, { schoolId: { in: schoolIds } }] },
        }),
      );
      await safe('userRole', () =>
        prisma.userRole.deleteMany({
          where: { OR: [{ userId: { in: userIds } }, { schoolId: { in: schoolIds } }] },
        }),
      );
      await safe('schoolMembership', () =>
        prisma.schoolMembership.deleteMany({
          where: { OR: [{ userId: { in: userIds } }, { schoolId: { in: schoolIds } }] },
        }),
      );
      await safe('role', () =>
        prisma.role.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('user', () => prisma.user.deleteMany({ where: { id: { in: userIds } } }));
      await safe('school', () => prisma.school.deleteMany({ where: { id: { in: schoolIds } } }));
    }
    jest.restoreAllMocks();
    await app.close();
  });

  it('1. validates sessions, prevents duplicates, links terms and enforces teacher assignment scope', async () => {
    const { adminA, teacherA, adminB } = state.clients;
    const { yearA, yearB1, term1, term2, class1, class2, sec1A, sec1B, sec2A, subjectA } =
      state.academic;
    const { classB1, secB1 } = state.academic;
    const { stB } = state.students;

    const base = (overrides: Record<string, any> = {}) => ({
      academicYearId: yearA.id,
      termId: term1.id,
      date: '2025-09-08',
      classId: class1.id,
      sectionId: sec1A.id,
      ...overrides,
    });

    // Admin creates a daily register without termId; matching term is auto-linked.
    const autoTerm = await adminA
      .post('/attendance/sessions')
      .send({
        academicYearId: yearA.id,
        date: '2025-09-08',
        classId: class1.id,
        sectionId: sec1A.id,
      });
    expect(autoTerm.status).toBe(201);
    expect(autoTerm.body).toMatchObject({
      academicYearId: yearA.id,
      termId: term1.id,
      sessionType: 'DAILY',
      classId: class1.id,
      sectionId: sec1A.id,
      status: 'OPEN',
    });
    state.sessions.sec1A_0908 = autoTerm.body;

    const duplicate = await adminA.post('/attendance/sessions').send(base());
    expect(duplicate.status).toBe(409);

    const outsideYear = await adminA
      .post('/attendance/sessions')
      .send(base({ date: '2024-01-10', termId: undefined }));
    expect(outsideYear.status).toBe(400);

    const outsideTerm = await adminA
      .post('/attendance/sessions')
      .send(base({ date: '2026-02-02', termId: term1.id }));
    expect(outsideTerm.status).toBe(400);

    const badTimes = await adminA.post('/attendance/sessions').send(
      base({
        date: '2025-09-13',
        startTime: '2025-09-13T10:00:00.000Z',
        endTime: '2025-09-13T09:00:00.000Z',
      }),
    );
    expect(badTimes.status).toBe(400);

    // Teacher can create attendance only for their assigned section/subject/year/term.
    const teacherSession = await teacherA.post('/attendance/sessions').send(
      base({
        date: '2025-09-09',
        subjectId: subjectA.id,
        termId: term1.id,
      }),
    );
    expect(teacherSession.status).toBe(201);
    expect(teacherSession.body).toMatchObject({
      termId: term1.id,
      classId: class1.id,
      sectionId: sec1A.id,
      subjectId: subjectA.id,
      teacherId: state.teacherRecord.id,
    });
    state.sessions.sec1A_0909_teacher = teacherSession.body;

    const otherSection = await teacherA
      .post('/attendance/sessions')
      .send(base({ date: '2025-09-10', sectionId: sec1B.id, subjectId: subjectA.id }));
    expect(otherSection.status).toBe(403);

    const otherClass = await teacherA
      .post('/attendance/sessions')
      .send(base({ date: '2025-09-10', classId: class2.id, sectionId: sec2A.id }));
    expect(otherClass.status).toBe(403);

    const otherTerm = await teacherA.post('/attendance/sessions').send(
      base({
        date: '2026-02-02',
        termId: term2.id,
        subjectId: subjectA.id,
      }),
    );
    expect(otherTerm.status).toBe(403);

    const missingSection = await teacherA.post('/attendance/sessions').send({
      academicYearId: yearA.id,
      termId: term1.id,
      date: '2025-09-14',
      classId: class1.id,
      subjectId: subjectA.id,
    });
    expect(missingSection.status).toBe(400);

    const otherSchoolClass = await adminA.post('/attendance/sessions').send({
      academicYearId: yearA.id,
      termId: term1.id,
      date: '2025-09-20',
      classId: classB1.id,
      sectionId: secB1.id,
    });
    expect(otherSchoolClass.status).toBe(404);

    // Admin creates supporting registers.
    const createAdminSession = async (key: string, overrides: Record<string, any>) => {
      const res = await adminA.post('/attendance/sessions').send(base(overrides));
      expect(res.status).toBe(201);
      state.sessions[key] = res.body;
      return res.body;
    };

    await createAdminSession('sec1B_0909', {
      date: '2025-09-09',
      sectionId: sec1B.id,
    });
    await createAdminSession('sec1A_0910', { date: '2025-09-10' });
    await createAdminSession('sec1A_0911', { date: '2025-09-11' });
    await createAdminSession('sec1A_0912', { date: '2025-09-12' });
    await createAdminSession('sec1A_0916', { date: '2025-09-16' });
    await createAdminSession('sec2A_0908', {
      date: '2025-09-08',
      classId: class2.id,
      sectionId: sec2A.id,
    });
    await createAdminSession('sec2A_0908_subject', {
      date: '2025-09-08',
      classId: class2.id,
      sectionId: sec2A.id,
      subjectId: subjectA.id,
      sessionType: 'SUBJECT',
    });
    await createAdminSession('sec2A_0909', {
      date: '2025-09-09',
      classId: class2.id,
      sectionId: sec2A.id,
    });
    await createAdminSession('sec2A_0915', {
      date: '2025-09-15',
      classId: class2.id,
      sectionId: sec2A.id,
    });
    await createAdminSession('sec2A_1006', {
      date: '2025-10-06',
      classId: class2.id,
      sectionId: sec2A.id,
    });

    const schoolBSession = await adminB.post('/attendance/sessions').send({
      academicYearId: yearB1.id,
      date: '2025-09-08',
      classId: classB1.id,
      sectionId: secB1.id,
    });
    expect(schoolBSession.status).toBe(201);
    state.sessions.schoolB_0908 = schoolBSession.body;

    const schoolBMark = await adminB
      .post(`/attendance/sessions/${schoolBSession.body.id}/mark`)
      .send({ studentId: stB.id, status: 'PRESENT' });
    expect(schoolBMark.status).toBe(201);
  });

  it('2. bulk marks attendance, blocks invalid/ineligible/out-of-scope writes, deduplicates and records correction history', async () => {
    const { adminA, teacherA } = state.clients;
    const { st1, st2, st3, corr } = state.students;
    const session0909 = state.sessions.sec1A_0909_teacher;
    const session0910 = state.sessions.sec1A_0910;
    const session0911 = state.sessions.sec1A_0911;
    const session0916 = state.sessions.sec1A_0916;

    const initialBulk = await teacherA
      .post(`/attendance/sessions/${session0909.id}/bulk-mark`)
      .send({
        records: [
          { studentId: st1.id, status: 'PRESENT' },
          { studentId: st2.id, status: 'ABSENT' },
          { studentId: corr.id, status: 'PRESENT' },
        ],
      });
    expect(initialBulk.status).toBe(201);
    expect(initialBulk.body).toHaveLength(3);

    const dbRecords = await prisma.studentAttendance.findMany({
      where: { attendanceSessionId: session0909.id },
      include: { history: { orderBy: { createdAt: 'asc' } } },
    });
    expect(dbRecords).toHaveLength(3);
    const st1Record = dbRecords.find((row) => row.studentId === st1.id)!;
    const st2Record = dbRecords.find((row) => row.studentId === st2.id)!;
    const corrRecord = dbRecords.find((row) => row.studentId === corr.id)!;
    expect(st1Record.history).toHaveLength(1);
    expect(st1Record.history[0].action).toBe('CREATED');
    state.records.corr0909 = corrRecord;
    state.records.st1 = st1Record;
    state.records.st2_0909 = st2Record;

    // Re-submitting identical marks is idempotent: no duplicates, no extra history.
    const repeatBulk = await teacherA
      .post(`/attendance/sessions/${session0909.id}/bulk-mark`)
      .send({
        records: [
          { studentId: st1.id, status: 'PRESENT' },
          { studentId: st2.id, status: 'ABSENT' },
          { studentId: corr.id, status: 'PRESENT' },
        ],
      });
    expect(repeatBulk.status).toBe(201);
    expect(repeatBulk.body).toHaveLength(3);
    expect(
      await prisma.studentAttendance.count({ where: { attendanceSessionId: session0909.id } }),
    ).toBe(3);
    expect(
      await prisma.attendanceRecordHistory.count({ where: { attendanceId: st1Record.id } }),
    ).toBe(1);
    expect(st2Record.status).toBe('ABSENT');

    const badStatus = await teacherA
      .post(`/attendance/sessions/${session0909.id}/bulk-mark`)
      .send({ records: [{ studentId: st1.id, status: 'INVALID_STATUS' }] });
    expect(badStatus.status).toBe(400);

    const emptyBulk = await teacherA
      .post(`/attendance/sessions/${session0909.id}/bulk-mark`)
      .send({ records: [] });
    expect(emptyBulk.status).toBe(400);

    const duplicateEntries = await teacherA
      .post(`/attendance/sessions/${session0909.id}/bulk-mark`)
      .send({
        records: [
          { studentId: st1.id, status: 'PRESENT' },
          { studentId: st1.id, status: 'ABSENT' },
        ],
      });
    expect(duplicateEntries.status).toBe(400);

    // Ineligible student rejects the entire submission (no partial write).
    const ineligible = await teacherA
      .post(`/attendance/sessions/${session0909.id}/bulk-mark`)
      .send({
        records: [
          { studentId: st1.id, status: 'ABSENT' },
          { studentId: st3.id, status: 'ABSENT' },
        ],
      });
    expect(ineligible.status).toBe(400);
    const st1AfterFailedBulk = await prisma.studentAttendance.findUnique({
      where: { id: st1Record.id },
    });
    expect(st1AfterFailedBulk!.status).toBe('PRESENT');
    expect(
      await prisma.studentAttendance.count({ where: { attendanceSessionId: session0909.id } }),
    ).toBe(3);

    // Other-section session and other-section student are rejected for the teacher.
    const forbiddenSessionMark = await teacherA
      .post(`/attendance/sessions/${state.sessions.sec1B_0909.id}/mark`)
      .send({ studentId: st3.id, status: 'PRESENT' });
    expect(forbiddenSessionMark.status).toBe(403);

    const wrongEnrollment = await teacherA
      .post(`/attendance/sessions/${session0909.id}/mark`)
      .send({ studentId: st3.id, status: 'PRESENT' });
    expect(wrongEnrollment.status).toBe(400);

    // Corrections require a reason and keep before/after history.
    const noReasonCorrection = await teacherA
      .post(`/attendance/sessions/${session0909.id}/mark`)
      .send({ studentId: corr.id, status: 'LATE', minutesLate: 12 });
    expect(noReasonCorrection.status).toBe(400);

    const correctedToLate = await teacherA
      .post(`/attendance/sessions/${session0909.id}/mark`)
      .send({
        studentId: corr.id,
        status: 'LATE',
        minutesLate: 12,
        correctionReason: 'Arrived late after bus delay',
      });
    expect(correctedToLate.status).toBe(201);
    expect(correctedToLate.body).toMatchObject({
      id: corrRecord.id,
      status: 'LATE',
      minutesLate: 12,
      correctionReason: 'Arrived late after bus delay',
      manualOverride: true,
    });

    const correctedBack = await teacherA
      .post(`/attendance/sessions/${session0909.id}/mark`)
      .send({
        studentId: corr.id,
        status: 'PRESENT',
        correctionReason: 'Marked late in error',
      });
    expect(correctedBack.status).toBe(201);
    expect(correctedBack.body.status).toBe('PRESENT');

    const history = await teacherA.get(`/attendance/records/${corrRecord.id}/history`);
    expect(history.status).toBe(200);
    expect(history.body.history).toHaveLength(3);
    const [latest, second] = history.body.history;
    expect(latest.action).toBe('CORRECTED');
    expect(latest.reason).toBe('Marked late in error');
    expect(latest.before.status).toBe('LATE');
    expect(latest.after.status).toBe('PRESENT');
    expect(second.before.status).toBe('PRESENT');
    expect(second.after.status).toBe('LATE');

    // Excused status requires a reason; reason is persisted.
    const excusedNoReason = await adminA
      .post(`/attendance/sessions/${session0911.id}/mark`)
      .send({ studentId: corr.id, status: 'EXCUSED' });
    expect(excusedNoReason.status).toBe(400);

    const otherReason = await adminA
      .post(`/attendance/sessions/${session0911.id}/mark`)
      .send({ studentId: corr.id, status: 'EXCUSED', reason: 'Other' });
    expect(otherReason.status).toBe(400);

    const absentS1 = await adminA
      .post(`/attendance/sessions/${session0910.id}/mark`)
      .send({ studentId: st1.id, status: 'ABSENT' });
    expect(absentS1.status).toBe(201);
    expect(absentS1.body.status).toBe('ABSENT');

    const excusedS1 = await adminA
      .post(`/attendance/sessions/${session0911.id}/mark`)
      .send({ studentId: st1.id, status: 'EXCUSED', reason: 'Medical appointment' });
    expect(excusedS1.status).toBe(201);
    expect(excusedS1.body).toMatchObject({
      status: 'EXCUSED',
      reason: 'Medical appointment',
    });

    // Locked sessions block teachers but still allow administrator corrections.
    const locked = await adminA.patch(`/attendance/sessions/${session0916.id}/lock`);
    expect(locked.status).toBe(200);
    expect(locked.body.status).toBe('LOCKED');

    const teacherLockedMark = await teacherA
      .post(`/attendance/sessions/${session0916.id}/mark`)
      .send({ studentId: st1.id, status: 'PRESENT' });
    expect(teacherLockedMark.status).toBe(403);

    const adminLockedMark = await adminA
      .post(`/attendance/sessions/${session0916.id}/mark`)
      .send({ studentId: st1.id, status: 'PRESENT' });
    expect(adminLockedMark.status).toBe(201);
    expect(adminLockedMark.body.status).toBe('PRESENT');
  });

  it('3. admin reports calculate daily/weekly/monthly/term totals, rates, missing attendance and scope correctly', async () => {
    const { adminA, teacherA } = state.clients;
    const { yearA, term1, term2, class2, sec2A } = state.academic;
    const { st4, st5 } = state.students;

    const bulk = async (sessionId: string, records: any[]) => {
      const res = await adminA
        .post(`/attendance/sessions/${sessionId}/bulk-mark`)
        .send({ records });
      expect(res.status).toBe(201);
    };

    await bulk(state.sessions.sec2A_0908.id, [
      { studentId: st4.id, status: 'PRESENT' },
      { studentId: st5.id, status: 'ABSENT' },
    ]);
    // Same student/day subject register: collapse prefers the non-SYSTEM/higher-status record.
    await bulk(state.sessions.sec2A_0908_subject.id, [
      { studentId: st4.id, status: 'ABSENT' },
    ]);
    await bulk(state.sessions.sec2A_0909.id, [
      { studentId: st4.id, status: 'LATE', minutesLate: 15 },
      { studentId: st5.id, status: 'EXCUSED', reason: 'Family emergency' },
    ]);
    await bulk(state.sessions.sec2A_0915.id, [
      { studentId: st4.id, status: 'ABSENT' },
      { studentId: st5.id, status: 'PRESENT' },
    ]);
    await bulk(state.sessions.sec2A_1006.id, [
      { studentId: st4.id, status: 'EXCUSED', reason: 'Approved leave' },
      { studentId: st5.id, status: 'PRESENT' },
    ]);

    state.records.class2 = await prisma.studentAttendance.findMany({
      where: { studentId: { in: [st4.id, st5.id] } },
    });

    const reportQuery =
      `/attendance/reports/summary?classId=${class2.id}&sectionId=${sec2A.id}` +
      `&academicYearId=${yearA.id}&termId=${term1.id}` +
      `&startDate=2025-09-08&endDate=2025-10-10&period=daily`;

    const daily = await adminA.get(reportQuery);
    expect(daily.status).toBe(200);
    expect(daily.body.period).toBe('daily');
    expect(daily.body.filters).toMatchObject({
      academicYearId: yearA.id,
      termId: term1.id,
      classId: class2.id,
      sectionId: sec2A.id,
    });
    expect(daily.body.summary).toMatchObject({
      totalRecords: 8,
      rawRecords: 9,
      present: 3,
      late: 1,
      absent: 2,
      excused: 2,
      attendanceRate: 50,
      absenceRate: 25,
      denominator: 'recorded_student_days',
      rateRule: 'present_plus_late_plus_left_early_over_recorded_student_days',
    });
    expect(daily.body.summary.rates).toMatchObject({
      present: 37.5,
      late: 12.5,
      absent: 25,
      excused: 25,
      leftEarly: 0,
      authorizedAbsence: 0,
    });
    expect(daily.body.dataQuality).toMatchObject({
      rawRecordCount: 9,
      effectiveRecordCount: 8,
      supersededRecordCount: 1,
    });
    expect(daily.body.breakdown).toHaveLength(4);
    expect(daily.body.breakdown.map((row: any) => row.key)).toEqual([
      '2025-09-08',
      '2025-09-09',
      '2025-09-15',
      '2025-10-06',
    ]);
    for (const row of daily.body.breakdown) {
      expect(row.total).toBe(2);
      expect(row.attendanceRate).toBe(50);
    }

    const weekly = await adminA.get(reportQuery.replace('period=daily', 'period=weekly'));
    expect(weekly.status).toBe(200);
    expect(weekly.body.weekly.map((row: any) => row.key)).toEqual([
      'week-2025-09-08',
      'week-2025-09-15',
      'week-2025-10-06',
    ]);
    expect(weekly.body.weekly.map((row: any) => row.total)).toEqual([4, 2, 2]);
    expect(weekly.body.weekly[0]).toMatchObject({
      label: 'Week of 2025-09-08',
      attendanceRate: 50,
    });
    expect(
      weekly.body.weekly.reduce((sum: number, row: any) => sum + row.total, 0),
    ).toBe(8);

    const monthly = await adminA.get(reportQuery.replace('period=daily', 'period=monthly'));
    expect(monthly.status).toBe(200);
    expect(monthly.body.monthly.map((row: any) => row.key)).toEqual(['2025-09', '2025-10']);
    expect(monthly.body.monthly.map((row: any) => row.total)).toEqual([6, 2]);
    expect(monthly.body.monthly.every((row: any) => row.attendanceRate === 50)).toBe(true);

    const term = await adminA.get(reportQuery.replace('period=daily', 'period=term'));
    expect(term.status).toBe(200);
    expect(term.body.period).toBe('term');
    expect(term.body.breakdown).toHaveLength(1);
    expect(term.body.breakdown[0]).toMatchObject({
      key: term1.id,
      label: 'Term 1',
      total: 8,
      attendanceRate: 50,
    });

    const emptyTerm = await adminA.get(
      `/attendance/reports/summary?classId=${class2.id}&sectionId=${sec2A.id}` +
        `&academicYearId=${yearA.id}&termId=${term2.id}` +
        `&startDate=2025-09-08&endDate=2025-10-10&period=daily`,
    );
    expect(emptyTerm.status).toBe(200);
    expect(emptyTerm.body.summary).toMatchObject({
      totalRecords: 0,
      rawRecords: 0,
      attendanceRate: 0,
      absenceRate: 0,
      denominator: 'recorded_student_days',
    });
    expect(emptyTerm.body.summary.rates.present).toBe(0);

    // Unrecorded day (2025-09-10) is missing, not present, and contributes no denominator.
    const missing = await adminA.get(
      `/attendance/reports/summary?classId=${class2.id}&sectionId=${sec2A.id}` +
        `&academicYearId=${yearA.id}&termId=${term1.id}&date=2025-09-10`,
    );
    expect(missing.status).toBe(200);
    expect(missing.body.summary).toMatchObject({
      totalRecords: 0,
      present: 0,
      attendanceRate: 0,
      absenceRate: 0,
    });
    expect(missing.body.missingAttendance).toMatchObject({
      date: '2025-09-10',
      count: 2,
    });
    expect(
      missing.body.missingAttendance.items.map((item: any) => item.studentId).sort(),
    ).toEqual([st4.id, st5.id].sort());

    const recordedDay = await adminA.get(
      `/attendance/reports/summary?classId=${class2.id}&sectionId=${sec2A.id}` +
        `&academicYearId=${yearA.id}&termId=${term1.id}&date=2025-09-08`,
    );
    expect(recordedDay.status).toBe(200);
    expect(recordedDay.body.summary).toMatchObject({
      totalRecords: 2,
      rawRecords: 3,
      present: 1,
      absent: 1,
      attendanceRate: 50,
    });
    expect(recordedDay.body.missingAttendance.count).toBe(0);
    expect(recordedDay.body.notClockedIn).toMatchObject({ count: 1 });
    expect(recordedDay.body.notClockedIn.items[0].studentId).toBe(st5.id);

    // Excused students are not treated as clocked-in; late students are.
    const lateAndExcusedDay = await adminA.get(
      `/attendance/reports/summary?classId=${class2.id}&sectionId=${sec2A.id}` +
        `&academicYearId=${yearA.id}&termId=${term1.id}&date=2025-09-09`,
    );
    expect(lateAndExcusedDay.status).toBe(200);
    expect(lateAndExcusedDay.body.summary).toMatchObject({
      totalRecords: 2,
      late: 1,
      excused: 1,
      present: 0,
      attendanceRate: 50,
    });
    expect(lateAndExcusedDay.body.notClockedIn).toMatchObject({ count: 1 });
    expect(lateAndExcusedDay.body.notClockedIn.items[0].studentId).toBe(st5.id);

    // Teacher report and record queries stay within assigned section/subject/year/term.
    const teacherClass2 = await teacherA.get(
      `/attendance/reports/summary?classId=${class2.id}&sectionId=${sec2A.id}` +
        `&startDate=2025-09-08&endDate=2025-10-10`,
    );
    expect(teacherClass2.status).toBe(200);
    expect(teacherClass2.body.summary.totalRecords).toBe(0);
    expect(teacherClass2.body.records).toEqual([]);
    expect(teacherClass2.body.missingAttendance.count).toBe(0);
    expect(teacherClass2.body.missingAttendance.items).toEqual([]);

    const teacherHistoryLeak = await teacherA.get(
      `/attendance/records/${state.records.class2[0].id}/history`,
    );
    expect(teacherHistoryLeak.status).toBe(403);

    const teacherReport = await teacherA.get(
      `/attendance/reports/summary?startDate=2025-09-08&endDate=2025-09-12&period=daily`,
    );
    expect(teacherReport.status).toBe(200);
    expect(teacherReport.body.summary.totalRecords).toBeGreaterThan(0);
    expect(
      teacherReport.body.records.every(
        (row: any) =>
          row.className === 'JHS 1' &&
          row.sectionName === 'Gold' &&
          row.student.id !== st4.id &&
          row.student.id !== st5.id,
      ),
    ).toBe(true);
    expect(
      teacherReport.body.missingAttendance.items.every(
        (item: any) => item.className === 'JHS 1' && item.sectionName === 'Gold',
      ),
    ).toBe(true);

    const teacherRecords = await teacherA.get(
      `/attendance/records?startDate=2025-09-08&endDate=2025-09-12`,
    );
    expect(teacherRecords.status).toBe(200);
    expect(
      teacherRecords.body.every(
        (row: any) =>
          row.session.class.name === 'JHS 1' &&
          row.session.section?.name === 'Gold' &&
          row.studentId !== st4.id &&
          row.studentId !== st5.id,
      ),
    ).toBe(true);
  });

  it('4. raises repeated-absence alerts through existing guardian channels with threshold-bucket dedupe and template support', async () => {
    const { adminA } = state.clients;
    const { st2 } = state.students;
    const guardian = state.parentGuardian;

    const absentCount = () =>
      prisma.guardianMessageRecipient.count({
        where: {
          studentId: st2.id,
          attendanceEvent: 'ABSENT',
          guardianId: guardian.id,
        },
      });
    const concernRows = () =>
      prisma.guardianMessageRecipient.findMany({
        where: {
          studentId: st2.id,
          attendanceEvent: 'REPEATED_ABSENCE',
          guardianId: guardian.id,
        },
        include: { message: true },
      });

    expect(await absentCount()).toBe(1); // 2025-09-09 absence from test 2
    expect(await concernRows()).toHaveLength(0);

    const secondAbsence = await adminA
      .post(`/attendance/sessions/${state.sessions.sec1A_0910.id}/mark`)
      .send({ studentId: st2.id, status: 'ABSENT' });
    expect(secondAbsence.status).toBe(201);
    expect(await absentCount()).toBe(2);
    expect(await concernRows()).toHaveLength(0);

    const thirdAbsence = await adminA
      .post(`/attendance/sessions/${state.sessions.sec1A_0911.id}/mark`)
      .send({ studentId: st2.id, status: 'ABSENT' });
    expect(thirdAbsence.status).toBe(201);
    expect(await absentCount()).toBe(3);
    const afterThreshold = await concernRows();
    expect(afterThreshold).toHaveLength(1);
    expect(afterThreshold[0]).toMatchObject({
      guardianId: guardian.id,
      channel: 'IN_APP',
    });
    expect(afterThreshold[0].message.subject).toMatch(/Attendance concern/i);
    expect(afterThreshold[0].message.content).toMatch(/3 recorded absence days/i);
    expect(afterThreshold[0].message.content).toContain('Kofi Learner');

    const fourthAbsence = await adminA
      .post(`/attendance/sessions/${state.sessions.sec1A_0912.id}/mark`)
      .send({ studentId: st2.id, status: 'ABSENT' });
    expect(fourthAbsence.status).toBe(201);
    expect(await absentCount()).toBe(4);
    // Same threshold bucket (3-5 absences): no duplicate concern alert.
    expect(await concernRows()).toHaveLength(1);

    const templates = await adminA.get('/attendance/notifications/templates');
    expect(templates.status).toBe(200);
    expect(templates.body.events).toContain('REPEATED_ABSENCE');
    expect(templates.body.variables).toContain('recent_absences');
    const concernTemplate = templates.body.templates.find(
      (row: any) => row.event === 'REPEATED_ABSENCE' && row.channel === 'IN_APP',
    );
    expect(concernTemplate).toMatchObject({
      notificationType: 'STUDENT_REPEATED_ABSENCE',
      isCustom: false,
    });
    expect(concernTemplate.defaults.en.body).toContain('{{recent_absences}}');
    expect(concernTemplate.defaults.fr.body).toContain('{{recent_absences}}');
    expect(concernTemplate.defaults.es.body).toContain('{{recent_absences}}');

    const saved = await adminA
      .put('/attendance/notifications/templates/REPEATED_ABSENCE/IN_APP')
      .send({
        subject: 'Attendance concern for {{student_name}}',
        body: 'Hello {{guardian_name}}, {{recent_absences}} absence days recorded.',
      });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      event: 'REPEATED_ABSENCE',
      channel: 'IN_APP',
      notificationType: 'STUDENT_REPEATED_ABSENCE',
      version: 1,
    });

    const refreshed = await adminA.get('/attendance/notifications/templates');
    const customized = refreshed.body.templates.find(
      (row: any) => row.event === 'REPEATED_ABSENCE' && row.channel === 'IN_APP',
    );
    expect(customized).toMatchObject({
      isCustom: true,
      body: 'Hello {{guardian_name}}, {{recent_absences}} absence days recorded.',
    });

    const reset = await adminA.delete(
      '/attendance/notifications/templates/REPEATED_ABSENCE/IN_APP',
    );
    expect(reset.status).toBe(200);
    expect(reset.body).toMatchObject({ removed: true });

    const afterReset = await adminA.get('/attendance/notifications/templates');
    const reverted = afterReset.body.templates.find(
      (row: any) => row.event === 'REPEATED_ABSENCE' && row.channel === 'IN_APP',
    );
    expect(reverted.isCustom).toBe(false);
  });

  it('5. student and guardian portals expose only own/linked attendance with accurate rate semantics', async () => {
    const { student, studentInB, parent, parentInB, adminA, adminB } = state.clients;
    const { st1, st2, stB } = state.students;

    const summary = await student.get(
      '/student/attendance/summary?startDate=2025-09-08&endDate=2025-09-12',
    );
    expect(summary.status).toBe(200);
    expect(summary.body.student).toMatchObject({
      id: st1.id,
      firstName: 'Ama',
    });
    expect(summary.body.summary).toMatchObject({
      totalRecords: 3,
      present: 1,
      absent: 1,
      excused: 1,
      late: 0,
      attendanceRate: 33.3,
      absenceRate: 33.3,
      denominator: 'recorded_student_days',
      rateRule: 'present_plus_late_plus_left_early_over_recorded_student_days',
    });
    expect(summary.body.summary.rates).toMatchObject({
      present: 33.3,
      absent: 33.3,
      excused: 33.3,
      late: 0,
    });
    expect(summary.body.records).toHaveLength(3);
    expect(summary.body.records.every((row: any) => row.studentId === st1.id)).toBe(true);
    expect(
      summary.body.records.every(
        (row: any) => row.session.class.name === 'JHS 1' && row.session.section.name === 'Gold',
      ),
    ).toBe(true);
    expect(summary.body.records.map((row: any) => row.status).sort()).toEqual([
      'ABSENT',
      'EXCUSED',
      'PRESENT',
    ]);

    // Excused-only day: never counted present, excused percentage still reported.
    const excusedOnly = await student.get(
      '/student/attendance/summary?startDate=2025-09-11&endDate=2025-09-11',
    );
    expect(excusedOnly.status).toBe(200);
    expect(excusedOnly.body.summary).toMatchObject({
      totalRecords: 1,
      present: 0,
      excused: 1,
      attendanceRate: 0,
      absenceRate: 0,
    });
    expect(excusedOnly.body.summary.rates.excused).toBe(100);

    // Unrecorded day for the student contributes no record and no present count.
    const unrecorded = await student.get(
      '/student/attendance/summary?startDate=2025-09-12&endDate=2025-09-12',
    );
    expect(unrecorded.status).toBe(200);
    expect(unrecorded.body.summary.totalRecords).toBe(0);
    expect(unrecorded.body.summary.attendanceRate).toBe(0);
    expect(unrecorded.body.records).toEqual([]);

    const wrongTerm = await student.get(
      `/student/attendance/summary?termId=${state.academic.term2.id}`,
    );
    expect(wrongTerm.status).toBe(200);
    expect(wrongTerm.body.summary.totalRecords).toBe(0);
    expect(wrongTerm.body.records).toEqual([]);

    const studentList = await student.get('/student/attendance');
    expect(studentList.status).toBe(200);
    expect(Array.isArray(studentList.body)).toBe(true);
    expect(studentList.body.length).toBeGreaterThanOrEqual(4);
    expect(studentList.body.every((row: any) => row.studentId === st1.id)).toBe(true);
    expect(studentList.body.every((row: any) => row.session?.class?.name === 'JHS 1')).toBe(true);

    const guardianSummary = await parent.get(
      `/parent/children/${st2.id}/attendance/summary?startDate=2025-09-09&endDate=2025-09-12`,
    );
    expect(guardianSummary.status).toBe(200);
    expect(guardianSummary.body.student).toMatchObject({ id: st2.id });
    expect(guardianSummary.body.summary).toMatchObject({
      totalRecords: 4,
      present: 0,
      absent: 4,
      excused: 0,
      attendanceRate: 0,
      absenceRate: 100,
      denominator: 'recorded_student_days',
    });
    expect(guardianSummary.body.summary.rates.absent).toBe(100);
    expect(guardianSummary.body.records).toHaveLength(4);
    expect(guardianSummary.body.records.every((row: any) => row.studentId === st2.id)).toBe(true);
    expect(
      guardianSummary.body.records.every((row: any) => row.status === 'ABSENT'),
    ).toBe(true);

    const guardianDateFilter = await parent.get(
      `/parent/children/${st2.id}/attendance/summary?startDate=2025-09-11&endDate=2025-09-12`,
    );
    expect(guardianDateFilter.status).toBe(200);
    expect(guardianDateFilter.body.summary.totalRecords).toBe(2);
    expect(guardianDateFilter.body.records).toHaveLength(2);

    const guardianList = await parent.get(`/parent/children/${st2.id}/attendance`);
    expect(guardianList.status).toBe(200);
    expect(Array.isArray(guardianList.body)).toBe(true);
    expect(guardianList.body).toHaveLength(4);
    expect(guardianList.body.every((row: any) => row.studentId === st2.id)).toBe(true);
    expect(guardianList.body.every((row: any) => row.session?.section?.name === 'Gold')).toBe(true);

    // Guardian cannot view an unlinked student's attendance.
    const unlinkedSummary = await parent.get(`/parent/children/${st1.id}/attendance/summary`);
    expect(unlinkedSummary.status).toBe(403);
    const unlinkedList = await parent.get(`/parent/children/${st1.id}/attendance`);
    expect(unlinkedList.status).toBe(403);

    // School-admin accounts without a guardian link are not treated as guardians.
    const adminAsGuardian = await adminA.get(`/parent/children/${st2.id}/attendance/summary`);
    expect(adminAsGuardian.status).toBe(403);
    const adminBAsGuardian = await adminB.get(`/parent/children/${st2.id}/attendance/summary`);
    expect(adminBAsGuardian.status).toBe(403);

    // Cross-school portal requests are rejected as not belonging to the tenant.
    const crossSchoolStudent = await studentInB.get('/student/attendance/summary');
    expect(crossSchoolStudent.status).toBe(403);
    const crossSchoolParent = await parentInB.get(`/parent/children/${stB.id}/attendance/summary`);
    expect(crossSchoolParent.status).toBe(403);
    const unlinkedSchoolBStudent = await parent.get(
      `/parent/children/${stB.id}/attendance/summary`,
    );
    expect(unlinkedSchoolBStudent.status).toBe(403);

    // Students and guardians cannot call admin attendance endpoints.
    expect((await student.get('/attendance/reports/summary')).status).toBe(403);
    expect((await parent.get('/attendance/reports/summary')).status).toBe(403);
    expect((await student.get('/attendance/records')).status).toBe(403);
  });

  it('6. enforces tenant isolation for sessions, records, reports and admin filters', async () => {
    const { adminA, adminB } = state.clients;
    const { yearA, yearB1, term1 } = state.academic;
    const { st1, stB } = state.students;
    const sessionA = state.sessions.sec1A_0908;
    const sessionB = state.sessions.schoolB_0908;

    const crossRead = await adminB.get(`/attendance/sessions/${sessionA.id}`);
    expect(crossRead.status).toBe(404);
    const crossMark = await adminB
      .post(`/attendance/sessions/${sessionA.id}/mark`)
      .send({ studentId: st1.id, status: 'PRESENT' });
    expect(crossMark.status).toBe(404);
    const crossHistory = await adminB.get(
      `/attendance/records/${state.records.corr0909.id}/history`,
    );
    expect(crossHistory.status).toBe(404);
    const reverseRead = await adminA.get(`/attendance/sessions/${sessionB.id}`);
    expect(reverseRead.status).toBe(404);

    const schoolBReport = await adminB.get(
      `/attendance/reports/summary?academicYearId=${yearB1.id}` +
        `&startDate=2025-09-08&endDate=2025-09-12&period=daily`,
    );
    expect(schoolBReport.status).toBe(200);
    expect(schoolBReport.body.summary).toMatchObject({
      totalRecords: 1,
      present: 1,
      attendanceRate: 100,
    });
    expect(schoolBReport.body.records).toHaveLength(1);
    expect(schoolBReport.body.records[0].student.id).toBe(stB.id);

    const crossYearReport = await adminB.get(
      `/attendance/reports/summary?academicYearId=${yearA.id}` +
        `&startDate=2025-09-08&endDate=2025-09-12&period=daily`,
    );
    expect(crossYearReport.status).toBe(200);
    expect(crossYearReport.body.summary.totalRecords).toBe(0);
    expect(crossYearReport.body.records).toEqual([]);

    // School A admin report across the range covers only school A records.
    const schoolAReport = await adminA.get(
      `/attendance/reports/summary?academicYearId=${yearA.id}&termId=${term1.id}` +
        `&startDate=2025-09-08&endDate=2025-09-12&period=daily`,
    );
    expect(schoolAReport.status).toBe(200);
    expect(schoolAReport.body.summary).toMatchObject({
      totalRecords: 12,
      rawRecords: 13,
      present: 3,
      absent: 6,
      late: 1,
      excused: 2,
      attendanceRate: 33.3,
      absenceRate: 50,
    });
    expect(schoolAReport.body.summary.rates).toMatchObject({
      present: 25,
      absent: 50,
      late: 8.3,
      excused: 16.7,
    });
    expect(
      schoolAReport.body.records.every((row: any) => row.student.id !== stB.id),
    ).toBe(true);
  });
});
