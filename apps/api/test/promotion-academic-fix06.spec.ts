import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { EmailProvider } from '../src/communication/providers/email.provider';

const DATA_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const CLOSED_YEAR = 'COMPLETED';

describe('ACADEMIC FIX 06: Student Promotion, Repetition and Class Progression (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;

  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = 'Teacher@Pass123!';
  const emailProviderMock = {
    send: jest.fn().mockResolvedValue({ success: true, reference: 'test-email' }),
  };
  const state: any = {
    students: {},
    records: {},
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
  });

  const createStudent = async (
    label: string,
    overrides: Record<string, any> = {},
    schoolId = state.schoolA.id,
  ) => {
    return prisma.student.create({
      data: {
        schoolId,
        firstName: label,
        lastName: 'Learner',
        studentNumber: `STU-${label}-${unique}`,
        admissionNumber: `ADM-${label}-${unique}`,
        admissionDate: new Date('2024-09-01'),
        dateOfBirth: new Date('2012-05-10'),
        status: 'ACTIVE',
        ...overrides,
      },
    });
  };

  const createEnrollment = async (
    studentId: string,
    academicYearId: string,
    classId: string,
    sectionId: string | null,
    schoolId = state.schoolA.id,
    status: 'ACTIVE' | 'PENDING' = 'ACTIVE',
  ) => {
    return prisma.enrollment.create({
      data: {
        schoolId,
        studentId,
        academicYearId,
        classId,
        sectionId,
        status,
      },
    });
  };

  const createReportCard = async (
    studentId: string,
    options: {
      schoolId?: string;
      academicYearId?: string;
      classId?: string;
      status?: 'DRAFT' | 'GENERATED' | 'PUBLISHED' | 'LOCKED';
      averagePercentage?: number | null;
      isIncomplete?: boolean;
      promotionStatus?: string | null;
    } = {},
  ) => {
    const status = options.status ?? 'PUBLISHED';
    return prisma.reportCard.create({
      data: {
        schoolId: options.schoolId ?? state.schoolA.id,
        studentId,
        academicYearId: options.academicYearId ?? state.academic.yearA.id,
        classId: options.classId ?? state.academic.class1.id,
        status,
        averagePercentage: options.averagePercentage ?? 80,
        isIncomplete: options.isIncomplete ?? false,
        promotionStatus: options.promotionStatus ?? 'PROMOTED',
        publishedAt:
          status === 'PUBLISHED' || status === 'LOCKED' ? new Date() : null,
      },
    });
  };

  const makeReadyStudent = async (
    label: string,
    options: {
      classId?: string;
      sectionId?: string | null;
      average?: number;
      promotionStatus?: string;
      reportCard?: boolean;
      yearId?: string;
      sourceSchool?: string;
    } = {},
  ) => {
    const classId = options.classId ?? state.academic.class1.id;
    const sectionId =
      options.sectionId === undefined ? state.academic.sec1A.id : options.sectionId;
    const student = await createStudent(label);
    const enrollment = await createEnrollment(
      student.id,
      options.yearId ?? state.academic.yearA.id,
      classId,
      sectionId,
    );
    const reportCard =
      options.reportCard === false
        ? null
        : await createReportCard(student.id, {
            classId,
            averagePercentage: options.average ?? 80,
            promotionStatus: options.promotionStatus ?? 'PROMOTED',
          });
    return { student, enrollment, reportCard };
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
        name: `Promotion Academy A ${unique}`,
        code: `PA-${unique}`,
        slug: `pa-${unique}`,
        logo: DATA_PNG,
        address: '1 Promotion Way, Accra',
        phone: '+233302333333',
        email: `promo.a.${unique}@school.test`,
        motto: 'Progress',
        principalName: 'Principal A',
        signatureUrl: DATA_PNG,
        stampUrl: DATA_PNG,
        currency: 'GHS',
        status: 'ACTIVE',
      },
    });
    const schoolB = await prisma.school.create({
      data: {
        name: `Promotion Academy B ${unique}`,
        code: `PB-${unique}`,
        slug: `pb-${unique}`,
        logo: DATA_PNG,
        address: '2 Promotion Way, Kumasi',
        phone: '+233322444444',
        email: `promo.b.${unique}@school.test`,
        motto: 'Progress',
        principalName: 'Principal B',
        signatureUrl: DATA_PNG,
        stampUrl: DATA_PNG,
        currency: 'GHS',
        status: 'ACTIVE',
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
      await prisma.userRole.create({
        data: { userId: user.id, roleId, schoolId },
      });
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
      `admin.a.${unique}@promo.test`,
      'Admin',
      'A',
      schoolA.id,
      adminRoleA.id,
      'SCHOOL_ADMIN',
    );
    const teacherA = await createUserWithSession(
      `teacher.a.${unique}@promo.test`,
      'Teacher',
      'A',
      schoolA.id,
      teacherRoleA.id,
      'TEACHER',
    );
    const adminB = await createUserWithSession(
      `admin.b.${unique}@promo.test`,
      'Admin',
      'B',
      schoolB.id,
      adminRoleB.id,
      'SCHOOL_ADMIN',
    );
    const portalUser = await createUserWithSession(
      `student.portal.${unique}@promo.test`,
      'Portal',
      'Student',
      schoolA.id,
      studentRoleA.id,
      'STUDENT',
    );
    const parentUser = await createUserWithSession(
      `parent.portal.${unique}@promo.test`,
      'Portal',
      'Parent',
      schoolA.id,
      parentRoleA.id,
      'PARENT',
    );
    state.users = { adminA, teacherA, adminB, portalUser, parentUser };
    state.clients = {
      adminA: makeClient(adminA.token, schoolA.id),
      teacherA: makeClient(teacherA.token, schoolA.id),
      adminB: makeClient(adminB.token, schoolB.id),
      portal: makeClient(portalUser.token, schoolA.id),
      parent: makeClient(parentUser.token, schoolA.id),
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
    const yearB = await prisma.academicYear.create({
      data: {
        schoolId: schoolA.id,
        name: '2026/2027 Academic Year',
        code: `2026-2027-${unique}`,
        startDate: new Date('2026-09-01'),
        endDate: new Date('2027-07-31'),
        isCurrent: false,
        status: 'UPCOMING',
      },
    });
    const yearClosed = await prisma.academicYear.create({
      data: {
        schoolId: schoolA.id,
        name: '2024/2025 Academic Year',
        code: `2024-2025-${unique}`,
        startDate: new Date('2024-09-01'),
        endDate: new Date('2025-07-31'),
        isCurrent: false,
        status: CLOSED_YEAR as any,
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
    const yearB2 = await prisma.academicYear.create({
      data: {
        schoolId: schoolB.id,
        name: '2026/2027 Academic Year',
        code: `B-2026-2027-${unique}`,
        startDate: new Date('2026-09-01'),
        endDate: new Date('2027-07-31'),
        isCurrent: false,
        status: 'UPCOMING',
      },
    });

    const class1 = await prisma.class.create({
      data: { schoolId: schoolA.id, name: 'JHS 1', code: `JHS1-${unique}`, level: 1 },
    });
    const class2 = await prisma.class.create({
      data: { schoolId: schoolA.id, name: 'JHS 2', code: `JHS2-${unique}`, level: 2 },
    });
    const class3 = await prisma.class.create({
      data: { schoolId: schoolA.id, name: 'JHS 3', code: `JHS3-${unique}`, level: 3 },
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
    const sec3A = await prisma.section.create({
      data: { classId: class3.id, name: 'Gold', code: 'A' },
    });
    const subjectA = await prisma.subject.create({
      data: { schoolId: schoolA.id, name: 'Mathematics', code: `MATH-${unique}` },
    });

    const classB1 = await prisma.class.create({
      data: { schoolId: schoolB.id, name: 'Basic 1', code: `B1-${unique}`, level: 1 },
    });
    const classB2 = await prisma.class.create({
      data: { schoolId: schoolB.id, name: 'Basic 2', code: `B2-${unique}`, level: 2 },
    });
    const secB1 = await prisma.section.create({
      data: { classId: classB1.id, name: 'Blue', code: 'A' },
    });
    const secB2 = await prisma.section.create({
      data: { classId: classB2.id, name: 'Blue', code: 'A' },
    });

    state.academic = {
      yearA,
      yearB,
      yearClosed,
      yearB1,
      yearB2,
      class1,
      class2,
      class3,
      sec1A,
      sec1B,
      sec2A,
      sec3A,
      subjectA,
      classB1,
      classB2,
      secB1,
      secB2,
    };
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
      const reportCardIds = (
        await prisma.reportCard
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((card) => card.id);
      const classIds = (
        await prisma.class
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((item) => item.id);
      const studentIds = (
        await prisma.student
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((item) => item.id);

      const guardianIds: string[] = (state.guardianIds || []).filter(Boolean);
      await safe('studentPromotion', () =>
        prisma.studentPromotion.deleteMany({ where: { schoolId: { in: schoolIds } } }),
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
      await safe('reportCardSubjectSnapshot', () =>
        prisma.reportCardSubjectResultSnapshot.deleteMany({
          where: { reportCardId: { in: reportCardIds } },
        }),
      );
      await safe('reportCard', () =>
        prisma.reportCard.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('subjectResult', () =>
        prisma.subjectResult.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('overallResult', () =>
        prisma.overallResult.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('enrollment', () =>
        prisma.enrollment.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('student', () =>
        prisma.student.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('promotionPolicy', () =>
        prisma.promotionPolicy.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('section', () =>
        prisma.section.deleteMany({ where: { classId: { in: classIds } } }),
      );
      await safe('class', () =>
        prisma.class.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('subject', () =>
        prisma.subject.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('academicYear', () =>
        prisma.academicYear.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('outboxEvent', () =>
        prisma.outboxEvent.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('auditLog', () =>
        prisma.auditLog.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('notification', () =>
        prisma.notification.deleteMany({ where: { schoolId: { in: schoolIds } } }),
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
      await safe('unexpectedStudents', () =>
        studentIds.length
          ? prisma.student.deleteMany({ where: { id: { in: studentIds } } })
          : Promise.resolve(),
      );
    }
    jest.restoreAllMocks();
    await app.close();
  });

  it('1. previews eligibility and blocks incomplete/unavailable academic records by default', async () => {
    const { adminA, teacherA } = state.clients;
    const { yearA, yearB, yearClosed, class1, class2, sec1A } = state.academic;

    const ready = await makeReadyStudent('Ready');
    const noCard = await makeReadyStudent('NoCard', { reportCard: false });
    const incompleteStudent = await createStudent('Incomplete');
    await createEnrollment(
      incompleteStudent.id,
      yearA.id,
      class1.id,
      sec1A.id,
    );
    await createReportCard(incompleteStudent.id, {
      status: 'PUBLISHED',
      averagePercentage: 70,
      isIncomplete: true,
    });
    const draftStudent = await createStudent('Draft');
    await createEnrollment(draftStudent.id, yearA.id, class1.id, sec1A.id);
    await createReportCard(draftStudent.id, {
      status: 'DRAFT',
      averagePercentage: 75,
      promotionStatus: 'PROMOTED',
    });
    const notPromoted = await makeReadyStudent('NotPromoted', {
      average: 45,
      promotionStatus: 'NOT PROMOTED',
    });
    state.students.ready = ready;
    state.students.noCard = noCard;
    state.students.incomplete = {
      student: incompleteStudent,
      enrollment: await prisma.enrollment.findFirst({
        where: { studentId: incompleteStudent.id },
      }),
    };
    state.students.draft = {
      student: draftStudent,
      enrollment: await prisma.enrollment.findFirst({
        where: { studentId: draftStudent.id },
      }),
    };
    state.students.notPromoted = notPromoted;

    const res = await adminA.get(
      `/promotions/preview?fromAcademicYearId=${yearA.id}&toAcademicYearId=${yearB.id}&fromClassId=${class1.id}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({
      total: 5,
      eligible: 1,
      blocked: 4,
    });
    const byId = new Map<string, any>(
      res.body.students.map((item: any) => [item.studentId, item]),
    );
    const readyPreview = byId.get(ready.student.id)!;
    expect(readyPreview.eligibility.status).toBe('ELIGIBLE');
    expect(readyPreview.eligibility.recommendedOutcome).toBe('PROMOTED');
    expect(readyPreview.suggestedClassId).toBe(class2.id);
    expect(readyPreview.reportCard.averagePercentage).toBe(80);

    const noCardPreview = byId.get(noCard.student.id)!;
    expect(noCardPreview.eligibility.status).toBe('BLOCKED');
    expect(noCardPreview.eligibility.blockers.join(' ')).toMatch(/No academic report card/i);

    const incompletePreview = byId.get(incompleteStudent.id)!;
    expect(incompletePreview.eligibility.status).toBe('BLOCKED');
    expect(incompletePreview.eligibility.blockers.join(' ')).toMatch(/incomplete/i);

    const draftPreview = byId.get(draftStudent.id)!;
    expect(draftPreview.eligibility.status).toBe('BLOCKED');
    expect(draftPreview.eligibility.blockers.join(' ')).toMatch(/not been published/i);

    const notPromotedPreview = byId.get(notPromoted.student.id)!;
    expect(notPromotedPreview.eligibility.status).toBe('BLOCKED');
    expect(notPromotedPreview.eligibility.blockers.join(' ')).toMatch(/NOT PROMOTED/i);
    expect(notPromotedPreview.eligibility.byOutcome.REPEATED.eligible).toBe(true);

    const closedYearRes = await adminA.get(
      `/promotions/preview?fromAcademicYearId=${yearA.id}&toAcademicYearId=${yearClosed.id}&fromClassId=${class1.id}`,
    );
    expect(closedYearRes.status).toBe(400);

    const forbiddenPreview = await teacherA.get(
      `/promotions/preview?fromAcademicYearId=${yearA.id}&toAcademicYearId=${yearB.id}&fromClassId=${class1.id}`,
    );
    expect(forbiddenPreview.status).toBe(403);
  });

  it('2. promotes an eligible student with destination class/section and prevents duplicates', async () => {
    const { adminA } = state.clients;
    const { yearA, yearB, class1, class2, sec1A, sec2A } = state.academic;
    const ready = state.students.ready;

    const sameClassRes = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: ready.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class1.id,
      });
    expect(sameClassRes.status).toBe(400);

    const wrongSectionRes = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: ready.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec1A.id,
      });
    expect(wrongSectionRes.status).toBe(400);
    expect(
      await prisma.studentPromotion.count({
        where: { studentId: ready.student.id },
      }),
    ).toBe(0);

    const promoteRes = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: ready.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(promoteRes.status).toBe(201);
    expect(promoteRes.body.outcome).toBe('PROMOTED');
    expect(promoteRes.body.enrollment).toMatchObject({
      academicYearId: yearB.id,
      classId: class2.id,
      sectionId: sec2A.id,
      status: 'ACTIVE',
    });

    const oldEnrollment = await prisma.enrollment.findUnique({
      where: { id: ready.enrollment.id },
    });
    expect(oldEnrollment!.status).toBe('PROMOTED');
    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: ready.student.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(enrollments).toHaveLength(2);
    expect(enrollments[0].id).toBe(ready.enrollment.id);
    expect(enrollments[1].status).toBe('ACTIVE');
    expect(enrollments[1].academicYearId).toBe(yearB.id);

    const record = await prisma.studentPromotion.findFirst({
      where: { studentId: ready.student.id },
    });
    expect(record).toMatchObject({
      outcome: 'PROMOTED',
      status: 'COMPLETED',
      fromClassId: class1.id,
      toClassId: class2.id,
      toSectionId: sec2A.id,
      fromEnrollmentId: ready.enrollment.id,
      reportCardId: ready.reportCard.id,
      processedById: state.users.adminA.user.id,
    });
    state.records.ready = record;
    expect(record!.toEnrollmentId).toBe(enrollments[1].id);

    const student = await prisma.student.findUnique({ where: { id: ready.student.id } });
    expect(student!.status).toBe('ACTIVE');

    const audit = await prisma.auditLog.findFirst({
      where: {
        schoolId: state.schoolA.id,
        action: 'STUDENT_PROMOTED',
        resourceId: ready.student.id,
      },
    });
    expect(audit).toBeTruthy();
    expect((audit!.metadata as any).outcome).toBe('PROMOTED');

    const outbox = await prisma.outboxEvent.findFirst({
      where: {
        schoolId: state.schoolA.id,
        eventType: 'STUDENT_PROMOTED',
        payload: { path: ['studentId'], equals: ready.student.id },
      },
    });
    expect(outbox).toBeTruthy();
    expect((outbox!.payload as any).newEnrollmentId).toBe(enrollments[1].id);

    const duplicateRes = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: ready.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(duplicateRes.status).toBe(409);

    expect(
      await prisma.studentPromotion.count({ where: { studentId: ready.student.id } }),
    ).toBe(1);
    expect(
      await prisma.enrollment.count({
        where: { studentId: ready.student.id, academicYearId: yearB.id },
      }),
    ).toBe(1);
  });

  it('3. records repetition in the next year in the same class with a required reason', async () => {
    const { adminA } = state.clients;
    const { yearA, yearB, class1, class2, sec1B } = state.academic;
    const repeated = await makeReadyStudent('Repeater', {
      average: 42,
      promotionStatus: 'NOT PROMOTED',
    });

    const missingReason = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: repeated.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'REPEATED',
        toClassId: class1.id,
      });
    expect(missingReason.status).toBe(400);

    const wrongClass = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: repeated.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'REPEATED',
        toClassId: class2.id,
        reason: 'Trying the wrong class',
      });
    expect(wrongClass.status).toBe(400);

    const repeatRes = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: repeated.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'REPEATED',
        toClassId: class1.id,
        toSectionId: sec1B.id,
        reason: 'Did not meet promotion requirements',
      });
    expect(repeatRes.status).toBe(201);
    expect(repeatRes.body.outcome).toBe('REPEATED');
    expect(repeatRes.body.promotion.reason).toBe('Did not meet promotion requirements');
    expect(repeatRes.body.enrollment).toMatchObject({
      academicYearId: yearB.id,
      classId: class1.id,
      sectionId: sec1B.id,
      status: 'ACTIVE',
    });

    const oldEnrollment = await prisma.enrollment.findUnique({
      where: { id: repeated.enrollment.id },
    });
    expect(oldEnrollment!.status).toBe('COMPLETED');
    const created = await prisma.enrollment.findUnique({
      where: { id: repeatRes.body.enrollment.id },
    });
    expect(created!.status).toBe('ACTIVE');
    const record = await prisma.studentPromotion.findFirst({
      where: { studentId: repeated.student.id },
    });
    expect(record).toMatchObject({
      outcome: 'REPEATED',
      reason: 'Did not meet promotion requirements',
      fromClassId: class1.id,
      toClassId: class1.id,
    });
    state.students.repeater = repeated;
    state.records.repeater = record;
  });

  it('4. graduates only final-class students with complete academic records', async () => {
    const { adminA } = state.clients;
    const { yearA, yearB, class1, class3 } = state.academic;
    const grad = await makeReadyStudent('Graduate', {
      classId: class3.id,
      sectionId: state.academic.sec3A.id,
      average: 88,
    });
    const lowClass = await makeReadyStudent('NotFinal', {
      classId: class1.id,
      sectionId: state.academic.sec1A.id,
      average: 80,
    });
    const noCard = await makeReadyStudent('GradNoCard', {
      classId: class3.id,
      sectionId: state.academic.sec3A.id,
      reportCard: false,
    });

    const notFinalRes = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: lowClass.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'GRADUATED',
      });
    expect(notFinalRes.status).toBe(400);
    expect(notFinalRes.body.message).toMatch(/final class/i);

    const noCardRes = await adminA
      .post(`/classes/${class3.id}/promote`)
      .send({
        studentId: noCard.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'GRADUATED',
      });
    expect(noCardRes.status).toBe(400);

    const gradRes = await adminA
      .post(`/classes/${class3.id}/promote`)
      .send({
        studentId: grad.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'GRADUATED',
      });
    expect(gradRes.status).toBe(201);
    expect(gradRes.body.outcome).toBe('GRADUATED');
    expect(gradRes.body.enrollment).toBeNull();

    const oldEnrollment = await prisma.enrollment.findUnique({
      where: { id: grad.enrollment.id },
    });
    expect(oldEnrollment!.status).toBe('COMPLETED');
    const student = await prisma.student.findUnique({ where: { id: grad.student.id } });
    expect(student!.status).toBe('GRADUATED');
    expect(
      await prisma.enrollment.count({
        where: { studentId: grad.student.id, academicYearId: yearB.id },
      }),
    ).toBe(0);
    const record = await prisma.studentPromotion.findFirst({
      where: { studentId: grad.student.id },
    });
    expect(record).toMatchObject({
      outcome: 'GRADUATED',
      status: 'COMPLETED',
      toClassId: null,
      toEnrollmentId: null,
    });
    state.students.grad = grad;
    state.records.grad = record;
  });

  it('5. records withdrawal, transfer and pending review with reasons, then finalizes pending review', async () => {
    const { adminA } = state.clients;
    const { yearA, yearB, class1, class2, sec2A } = state.academic;

    const withdrawn = await makeReadyStudent('Withdrawn');
    const withdrawMissing = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: withdrawn.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'WITHDRAWN',
      });
    expect(withdrawMissing.status).toBe(400);
    const withdrawRes = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: withdrawn.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'WITHDRAWN',
        reason: 'Family relocated',
      });
    expect(withdrawRes.status).toBe(201);
    expect(
      (await prisma.enrollment.findUnique({ where: { id: withdrawn.enrollment.id } }))!.status,
    ).toBe('WITHDRAWN');
    expect(
      (await prisma.student.findUnique({ where: { id: withdrawn.student.id } }))!.status,
    ).toBe('WITHDRAWN');
    expect(
      await prisma.enrollment.count({
        where: { studentId: withdrawn.student.id, academicYearId: yearB.id },
      }),
    ).toBe(0);
    expect(
      (await prisma.studentPromotion.findFirst({
        where: { studentId: withdrawn.student.id },
      }))!.reason,
    ).toBe('Family relocated');

    const transferred = await makeReadyStudent('Transferred');
    const transferMissing = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: transferred.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'TRANSFERRED',
      });
    expect(transferMissing.status).toBe(400);
    const transferRes = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: transferred.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'TRANSFERRED',
        reason: 'Transferred to another school',
      });
    expect(transferRes.status).toBe(201);
    expect(
      (await prisma.enrollment.findUnique({ where: { id: transferred.enrollment.id } })!.catch(
        () => null,
      )) ?? (await prisma.enrollment.findUnique({ where: { id: transferred.enrollment.id } })),
    ).toBeTruthy();
    expect(
      (await prisma.enrollment.findUnique({ where: { id: transferred.enrollment.id } }))!.status,
    ).toBe('TRANSFERRED');
    expect(
      (await prisma.student.findUnique({ where: { id: transferred.student.id } }))!.status,
    ).toBe('TRANSFERRED');

    const pending = await makeReadyStudent('Pending', { reportCard: false });
    const pendingMissing = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: pending.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PENDING_REVIEW',
      });
    expect(pendingMissing.status).toBe(400);
    const pendingRes = await adminA
      .post(`/classes/${class1.id}/promote`)
      .send({
        studentId: pending.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PENDING_REVIEW',
        reason: 'Awaiting missing term results',
      });
    expect(pendingRes.status).toBe(201);
    expect(pendingRes.body.promotion.status).toBe('PENDING');
    expect(
      (await prisma.enrollment.findUnique({ where: { id: pending.enrollment.id } }))!.status,
    ).toBe('ACTIVE');
    expect(
      (await prisma.student.findUnique({ where: { id: pending.student.id } }))!.status,
    ).toBe('ACTIVE');
    const pendingRecord = await prisma.studentPromotion.findFirst({
      where: { studentId: pending.student.id },
    });
    expect(pendingRecord).toMatchObject({
      outcome: 'PENDING_REVIEW',
      status: 'PENDING',
      toEnrollmentId: null,
    });

    const previewPending = await adminA.get(
      `/promotions/preview?fromAcademicYearId=${yearA.id}&toAcademicYearId=${yearB.id}&fromClassId=${class1.id}`,
    );
    const pendingPreview = previewPending.body.students.find(
      (item: any) => item.studentId === pending.student.id,
    );
    expect(pendingPreview.eligibility.status).toBe('PENDING');
    expect(pendingPreview.existingPromotion.outcome).toBe('PENDING_REVIEW');

    await createReportCard(pending.student.id, {
      status: 'PUBLISHED',
      averagePercentage: 76,
      promotionStatus: 'PROMOTED',
    });
    const finalizeRes = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: pending.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(finalizeRes.status).toBe(201);
    const records = await prisma.studentPromotion.findMany({
      where: { studentId: pending.student.id },
    });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      id: pendingRecord!.id,
      outcome: 'PROMOTED',
      status: 'COMPLETED',
    });
    expect(records[0].toEnrollmentId).toBe(finalizeRes.body.enrollment.id);
    expect(
      (await prisma.enrollment.findUnique({ where: { id: pending.enrollment.id } }))!.status,
    ).toBe('PROMOTED');
  });

  it('6. runs bulk promotion in a transaction, promotes eligible students and reports excluded students with reasons', async () => {
    const { adminA } = state.clients;
    const { yearA, yearB, class1, class2, sec2A } = state.academic;
    const bulk1 = await makeReadyStudent('BulkOne');
    const bulk2 = await makeReadyStudent('BulkTwo');
    const bulkRepeat = await makeReadyStudent('BulkRepeat', {
      average: 40,
      promotionStatus: 'NOT PROMOTED',
    });
    const { draft, incomplete, noCard } = state.students;

    const duplicateBatch = await adminA.post('/classes/promote-bulk').send({
      students: [
        {
          studentId: draft.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
        {
          studentId: draft.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
      ],
    });
    expect(duplicateBatch.status).toBe(400);

    const res = await adminA.post('/classes/promote-bulk').send({
      students: [
        {
          studentId: bulk1.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
          toSectionId: sec2A.id,
        },
        {
          studentId: bulk2.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
        {
          studentId: draft.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
        {
          studentId: incomplete.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
        {
          studentId: noCard.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
        {
          studentId: bulkRepeat.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'REPEATED',
          toClassId: class1.id,
        },
      ],
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      total: 6,
      promoted: 2,
      repeated: 0,
      graduated: 0,
      withdrawn: 0,
      transferred: 0,
      pending: 0,
    });
    expect(res.body.excluded).toHaveLength(4);
    const excludedByStudent = new Map<string, any>(
      res.body.excluded.map((item: any) => [item.studentId, item]),
    );
    expect(excludedByStudent.get(draft.student.id).codes).toContain('UNPUBLISHED_RECORDS');
    expect(excludedByStudent.get(incomplete.student.id).codes).toContain('INCOMPLETE_RECORDS');
    expect(excludedByStudent.get(noCard.student.id).codes).toContain('MISSING_RECORDS');
    expect(excludedByStudent.get(bulkRepeat.student.id).codes).toContain('REASON_REQUIRED');

    for (const entry of [bulk1, bulk2]) {
      expect(
        (await prisma.enrollment.findUnique({ where: { id: entry.enrollment.id } }))!.status,
      ).toBe('PROMOTED');
      expect(
        await prisma.enrollment.count({
          where: { studentId: entry.student.id, academicYearId: yearB.id, status: 'ACTIVE' },
        }),
      ).toBe(1);
    }
    expect(
      (await prisma.enrollment.findUnique({ where: { id: draft.enrollment.id } }))!.status,
    ).toBe('ACTIVE');
    expect(
      await prisma.enrollment.count({
        where: { studentId: draft.student.id, academicYearId: yearB.id },
      }),
    ).toBe(0);
    const excludedRecord = await prisma.studentPromotion.findFirst({
      where: { studentId: draft.student.id },
    });
    expect(excludedRecord).toMatchObject({
      outcome: 'PROMOTED',
      status: 'EXCLUDED',
      fromEnrollmentId: draft.enrollment.id,
    });
    expect(excludedRecord!.reason).toMatch(/not been published/i);
    const repeatExcluded = await prisma.studentPromotion.findFirst({
      where: { studentId: bulkRepeat.student.id },
    });
    expect(repeatExcluded).toMatchObject({
      outcome: 'REPEATED',
      status: 'EXCLUDED',
    });
    expect(repeatExcluded!.reason).toMatch(/reason is required/i);
    const excludedHistory = await adminA.get('/promotions/records?status=EXCLUDED');
    expect(excludedHistory.status).toBe(200);
    expect(excludedHistory.body).toHaveLength(4);
    expect(
      excludedHistory.body.every(
        (item: any) =>
          item.status === 'EXCLUDED' &&
          item.fromAcademicYearId === yearA.id &&
          item.toAcademicYearId === yearB.id,
      ),
    ).toBe(true);
    state.students.bulkRepeat = bulkRepeat;
  });

  it('7. enforces configurable promotion policy for minimum average, incomplete records and overrides', async () => {
    const { adminA, teacherA } = state.clients;
    const { yearA, yearB, class2, sec2A } = state.academic;
    const low = await makeReadyStudent('LowAverage', { average: 55 });
    const policyNoCard = await makeReadyStudent('PolicyNoCard', { reportCard: false });
    const override = await makeReadyStudent('Override', {
      average: 80,
      promotionStatus: 'NOT PROMOTED',
    });

    const policyRes = await adminA.get('/promotions/policy');
    expect(policyRes.status).toBe(200);
    expect(policyRes.body.config).toMatchObject({
      minimumAverage: null,
      requirePublishedReportCard: true,
      allowIncompleteRecords: false,
      allowNotPromotedOverride: false,
    });

    const teacherPolicy = await teacherA.put('/promotions/policy').send({
      allowIncompleteRecords: true,
    });
    expect(teacherPolicy.status).toBe(403);

    const updateMin = await adminA.put('/promotions/policy').send({
      name: 'Strict progression policy',
      description: 'Require 60% average and published results',
      minimumAverage: 60,
      requirePublishedReportCard: true,
      allowIncompleteRecords: false,
      allowNotPromotedOverride: false,
    });
    expect(updateMin.status).toBe(200);
    expect(updateMin.body.config.minimumAverage).toBe(60);
    expect(
      updateMin.body.rules.some(
        (rule: any) => rule.criterion === 'minimum_average' && rule.value === '60',
      ),
    ).toBe(true);

    const belowMin = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: low.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(belowMin.status).toBe(400);
    expect(belowMin.body.message).toMatch(/below the promotion policy minimum/i);
    expect(
      await prisma.studentPromotion.count({ where: { studentId: low.student.id } }),
    ).toBe(0);

    const noCardBlocked = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: policyNoCard.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(noCardBlocked.status).toBe(400);

    const allowIncomplete = await adminA.put('/promotions/policy').send({
      minimumAverage: null,
      requirePublishedReportCard: true,
      allowIncompleteRecords: true,
      allowNotPromotedOverride: false,
    });
    expect(allowIncomplete.status).toBe(200);
    const noCardAllowed = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: policyNoCard.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(noCardAllowed.status).toBe(201);

    const notPromotedBlocked = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: override.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(notPromotedBlocked.status).toBe(400);
    expect(notPromotedBlocked.body.message).toMatch(/NOT PROMOTED/i);

    const allowOverride = await adminA.put('/promotions/policy').send({
      minimumAverage: null,
      requirePublishedReportCard: true,
      allowIncompleteRecords: true,
      allowNotPromotedOverride: true,
    });
    expect(allowOverride.status).toBe(200);
    const overrideRes = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: override.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(overrideRes.status).toBe(201);

    const resetPolicy = await adminA.put('/promotions/policy').send({
      name: 'Default promotion policy',
      description: '',
      minimumAverage: null,
      requirePublishedReportCard: true,
      allowIncompleteRecords: false,
      allowNotPromotedOverride: false,
    });
    expect(resetPolicy.status).toBe(200);
    expect(resetPolicy.body.config.allowIncompleteRecords).toBe(false);
  });

  it('8. preserves enrollment history, results and report cards and exposes promotion history', async () => {
    const { adminA } = state.clients;
    const { yearA, yearB, class1, class2, sec1A, sec2A, subjectA } = state.academic;
    const history = await makeReadyStudent('History', { average: 78 });
    const subjectResult = await prisma.subjectResult.create({
      data: {
        schoolId: state.schoolA.id,
        academicYearId: yearA.id,
        enrollmentId: history.enrollment.id,
        studentId: history.student.id,
        subjectId: subjectA.id,
        classId: class1.id,
        sectionId: sec1A.id,
        weightedScore: 78,
        percentage: 78,
        grade: 'B',
        gradePoint: 3,
        status: 'PUBLISHED',
        publishedAt: new Date(),
      },
    });
    const overallResult = await prisma.overallResult.create({
      data: {
        schoolId: state.schoolA.id,
        academicYearId: yearA.id,
        enrollmentId: history.enrollment.id,
        studentId: history.student.id,
        classId: class1.id,
        sectionId: sec1A.id,
        totalScore: 78,
        averagePercentage: 78,
        averageGradePoint: 3,
        position: 1,
        totalStudents: 1,
        status: 'PUBLISHED',
        publishedAt: new Date(),
      },
    });
    await prisma.reportCardSubjectResultSnapshot.create({
      data: {
        reportCardId: history.reportCard!.id,
        subjectId: subjectA.id,
        score: 78,
        totalScore: 78,
        grade: 'B',
        gradePoint: 3,
      },
    });

    const promote = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: history.student.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(promote.status).toBe(201);

    const savedSubject = await prisma.subjectResult.findUnique({
      where: { id: subjectResult.id },
    });
    expect(savedSubject).toMatchObject({
      enrollmentId: history.enrollment.id,
      percentage: 78,
      status: 'PUBLISHED',
    });
    const savedOverall = await prisma.overallResult.findUnique({
      where: { id: overallResult.id },
    });
    expect(savedOverall).toMatchObject({
      enrollmentId: history.enrollment.id,
      averagePercentage: 78,
      status: 'PUBLISHED',
    });
    const savedCard = await prisma.reportCard.findUnique({
      where: { id: history.reportCard!.id },
      include: { subjectSnapshots: true },
    });
    expect(savedCard).toMatchObject({
      status: 'PUBLISHED',
      averagePercentage: 78,
    });
    expect(savedCard!.subjectSnapshots).toHaveLength(1);
    expect(savedCard!.subjectSnapshots[0]).toMatchObject({
      subjectId: subjectA.id,
      score: 78,
    });

    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: history.student.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(enrollments).toHaveLength(2);
    expect(enrollments.map((item) => item.status)).toEqual(['PROMOTED', 'ACTIVE']);

    const recordsRes = await adminA.get(`/promotions/records?studentId=${history.student.id}`);
    expect(recordsRes.status).toBe(200);
    expect(recordsRes.body).toHaveLength(1);
    expect(recordsRes.body[0]).toMatchObject({
      studentId: history.student.id,
      outcome: 'PROMOTED',
      reportCardId: history.reportCard!.id,
      reportCardStatus: 'PUBLISHED',
      fromClassName: 'JHS 1',
      toClassName: 'JHS 2',
      fromAcademicYearName: yearA.name,
      toAcademicYearName: yearB.name,
    });

    const repeatedRes = await adminA.get('/promotions/records?outcome=REPEATED');
    expect(repeatedRes.status).toBe(200);
    expect(
      repeatedRes.body.some((item: any) => item.studentId === state.students.repeater.student.id),
    ).toBe(true);

    const filteredRes = await adminA.get(
      `/promotions/records?fromAcademicYearId=${yearA.id}&toAcademicYearId=${yearB.id}`,
    );
    expect(filteredRes.status).toBe(200);
    expect(
      filteredRes.body.some((item: any) => item.studentId === state.students.ready.student.id),
    ).toBe(true);
    expect(
      filteredRes.body.every(
        (item: any) =>
          item.fromAcademicYearId === yearA.id && item.toAcademicYearId === yearB.id,
      ),
    ).toBe(true);
  });

  it('9. isolates promotions, histories and policies between schools', async () => {
    const { adminA, adminB } = state.clients;
    const { yearA, yearB, class1, class2, yearB1, yearB2, classB1, classB2, secB1 } =
      state.academic;

    const studentB = await createStudent('SchoolB', {}, state.schoolB.id);
    await createEnrollment(
      studentB.id,
      yearB1.id,
      classB1.id,
      secB1.id,
      state.schoolB.id,
    );
    await createReportCard(studentB.id, {
      schoolId: state.schoolB.id,
      academicYearId: yearB1.id,
      classId: classB1.id,
      status: 'PUBLISHED',
      averagePercentage: 82,
    });
    state.students.schoolB = { student: studentB };

    const crossPreview = await adminB.get(
      `/promotions/preview?fromAcademicYearId=${yearA.id}&toAcademicYearId=${yearB.id}&fromClassId=${class1.id}`,
    );
    expect(crossPreview.status).toBe(404);

    const crossStudentPromote = await adminB
      .post(`/classes/${classB2.id}/promote`)
      .send({
        studentId: state.students.ready.student.id,
        fromAcademicYearId: yearB1.id,
        toAcademicYearId: yearB2.id,
        outcome: 'PROMOTED',
        toClassId: classB2.id,
      });
    expect(crossStudentPromote.status).toBe(404);

    const ownPreview = await adminB.get(
      `/promotions/preview?fromAcademicYearId=${yearB1.id}&toAcademicYearId=${yearB2.id}&fromClassId=${classB1.id}`,
    );
    expect(ownPreview.status).toBe(200);
    expect(ownPreview.body.students.some((item: any) => item.studentId === studentB.id)).toBe(true);
    expect(
      ownPreview.body.students.some(
        (item: any) => item.studentId === state.students.ready.student.id,
      ),
    ).toBe(false);

    const schoolBRecords = await adminB.get('/promotions/records');
    expect(schoolBRecords.status).toBe(200);
    expect(Array.isArray(schoolBRecords.body)).toBe(true);
    expect(
      schoolBRecords.body.some(
        (item: any) => item.studentId === state.students.ready.student.id,
      ),
    ).toBe(false);

    const schoolBPolicy = await adminB.put('/promotions/policy').send({
      name: 'School B policy',
      allowIncompleteRecords: true,
    });
    expect(schoolBPolicy.status).toBe(200);
    const schoolAPolicy = await adminA.get('/promotions/policy');
    expect(schoolAPolicy.status).toBe(200);
    expect(schoolAPolicy.body.config.allowIncompleteRecords).toBe(false);

    const crossTenantHeader = await request(app.getHttpServer())
      .get('/promotions/records')
      .set('Authorization', `Bearer ${state.users.adminB.token}`)
      .set('x-school-id', state.schoolA.id);
    expect(crossTenantHeader.status).toBe(403);

    const schoolBPromote = await adminB
      .post(`/classes/${classB2.id}/promote`)
      .send({
        studentId: studentB.id,
        fromAcademicYearId: yearB1.id,
        toAcademicYearId: yearB2.id,
        outcome: 'PROMOTED',
        toClassId: classB2.id,
      });
    expect(schoolBPromote.status).toBe(201);
    const savedB = await prisma.studentPromotion.findFirst({
      where: { studentId: studentB.id },
    });
    expect(savedB).toBeTruthy();
    expect(savedB!.schoolId).toBe(state.schoolB.id);
  });

  it('10. rolls back the whole bulk transaction when an entry fails unexpectedly', async () => {
    const { adminA } = state.clients;
    const { yearA, yearB, class2 } = state.academic;
    const rollback = await makeReadyStudent('Rollback');
    const studentB = state.students.schoolB.student;

    const res = await adminA.post('/classes/promote-bulk').send({
      students: [
        {
          studentId: rollback.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
        {
          studentId: studentB.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
      ],
    });
    expect(res.status).toBe(404);

    const original = await prisma.enrollment.findUnique({
      where: { id: rollback.enrollment.id },
    });
    expect(original!.status).toBe('ACTIVE');
    expect(
      await prisma.enrollment.count({
        where: { studentId: rollback.student.id, academicYearId: yearB.id },
      }),
    ).toBe(0);
    const failedRecord = await prisma.studentPromotion.findFirst({
      where: { studentId: rollback.student.id },
    });
    expect(failedRecord).toMatchObject({
      outcome: 'PROMOTED',
      status: 'FAILED',
      fromEnrollmentId: rollback.enrollment.id,
    });
    expect(failedRecord!.reason).toMatch(/rolled back/i);
    const failedHistory = await adminA.get('/promotions/records?status=FAILED');
    expect(failedHistory.status).toBe(200);
    expect(
      failedHistory.body.some((item: any) => item.studentId === rollback.student.id),
    ).toBe(true);
    expect(
      await prisma.outboxEvent.count({
        where: {
          schoolId: state.schoolA.id,
          payload: { path: ['studentId'], equals: rollback.student.id },
        },
      }),
    ).toBe(0);
    const promotedAudit = await prisma.auditLog.findFirst({
      where: {
        schoolId: state.schoolA.id,
        action: 'STUDENT_PROMOTED',
        resourceId: rollback.student.id,
      },
    });
    expect(promotedAudit).toBeNull();
    const failedAudit = await prisma.auditLog.findFirst({
      where: {
        schoolId: state.schoolA.id,
        action: 'STUDENT_PROMOTION_BATCH_FAILED',
      },
    });
    expect(failedAudit).toBeTruthy();

    // Retrying after correcting the batch recovers the failed record instead of
    // creating a duplicate promotion or enrollment.
    const retry = await adminA.post('/classes/promote-bulk').send({
      students: [
        {
          studentId: rollback.student.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
      ],
    });
    expect(retry.status).toBe(201);
    expect(retry.body).toMatchObject({ promoted: 1, excluded: [] });
    const recoveredRecords = await prisma.studentPromotion.findMany({
      where: { studentId: rollback.student.id },
    });
    expect(recoveredRecords).toHaveLength(1);
    expect(recoveredRecords[0]).toMatchObject({
      id: failedRecord!.id,
      outcome: 'PROMOTED',
      status: 'COMPLETED',
      toClassId: class2.id,
    });
    expect(recoveredRecords[0].toEnrollmentId).toBeTruthy();
    expect(
      (await prisma.enrollment.findUnique({ where: { id: rollback.enrollment.id } }))!.status,
    ).toBe('PROMOTED');
  });

  it('11. updates student and guardian portals with the new class while preserving historical results and report cards', async () => {
    const { adminA, portal, parent } = state.clients;
    const { yearA, yearB, class1, class2, sec1A, sec2A, subjectA } = state.academic;
    const portalStudent = await createStudent('PortalStudent', {
      userId: state.users.portalUser.user.id,
    });
    const enrollment = await createEnrollment(
      portalStudent.id,
      yearA.id,
      class1.id,
      sec1A.id,
    );
    const portalReportCard = await createReportCard(portalStudent.id, {
      classId: class1.id,
      averagePercentage: 85,
      status: 'PUBLISHED',
    });
    const portalResult = await prisma.subjectResult.create({
      data: {
        schoolId: state.schoolA.id,
        academicYearId: yearA.id,
        enrollmentId: enrollment.id,
        studentId: portalStudent.id,
        subjectId: subjectA.id,
        classId: class1.id,
        sectionId: sec1A.id,
        weightedScore: 85,
        percentage: 85,
        grade: 'A',
        gradePoint: 4,
        status: 'PUBLISHED',
        publishedAt: new Date(),
      },
    });
    const guardian = await prisma.guardian.create({
      data: {
        userId: state.users.parentUser.user.id,
        firstName: 'Portal',
        lastName: 'Parent',
        email: `parent.guardian.${unique}@promo.test`,
        phone: `+23355${Math.floor(1000000 + Math.random() * 9000000)}`,
      },
    });
    state.guardianIds = [...(state.guardianIds || []), guardian.id];
    await prisma.studentGuardian.create({
      data: {
        studentId: portalStudent.id,
        guardianId: guardian.id,
        relation: 'Mother',
        isPrimary: true,
      },
    });

    const before = await portal.get('/student/profile');
    expect(before.status).toBe(200);
    expect(before.body.enrollments).toHaveLength(1);
    expect(before.body.enrollments[0]).toMatchObject({
      classId: class1.id,
      sectionId: sec1A.id,
      academicYearId: yearA.id,
      status: 'ACTIVE',
    });
    const parentBefore = await parent.get(`/parent/children/${portalStudent.id}/profile`);
    expect(parentBefore.status).toBe(200);
    expect(parentBefore.body.enrollments).toHaveLength(1);
    expect(parentBefore.body.enrollments[0]).toMatchObject({
      classId: class1.id,
      academicYearId: yearA.id,
      status: 'ACTIVE',
    });

    const promote = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: portalStudent.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
        toSectionId: sec2A.id,
      });
    expect(promote.status).toBe(201);

    const after = await portal.get('/student/profile');
    expect(after.status).toBe(200);
    expect(after.body.enrollments).toHaveLength(1);
    expect(after.body.enrollments[0]).toMatchObject({
      classId: class2.id,
      sectionId: sec2A.id,
      academicYearId: yearB.id,
      status: 'ACTIVE',
    });
    expect(after.body.enrollments[0].class.name).toBe('JHS 2');
    expect(after.body.promotions).toBeUndefined();

    const parentAfter = await parent.get(`/parent/children/${portalStudent.id}/profile`);
    expect(parentAfter.status).toBe(200);
    expect(parentAfter.body.enrollments).toHaveLength(1);
    expect(parentAfter.body.enrollments[0]).toMatchObject({
      classId: class2.id,
      sectionId: sec2A.id,
      academicYearId: yearB.id,
      status: 'ACTIVE',
    });
    expect(parentAfter.body.enrollments[0].class.name).toBe('JHS 2');
    expect(parentAfter.body.promotions).toBeUndefined();

    const parentAcademics = await parent.get(
      `/parent/children/${portalStudent.id}/academics`,
    );
    expect(parentAcademics.status).toBe(200);
    expect(parentAcademics.body.enrollment).toMatchObject({
      classId: class2.id,
      sectionId: sec2A.id,
      academicYearId: yearB.id,
      status: 'ACTIVE',
    });

    const studentResults = await portal.get('/student/results');
    expect(studentResults.status).toBe(200);
    expect(
      studentResults.body.subjectResults.some(
        (item: any) => item.id === portalResult.id && item.academicYearId === yearA.id,
      ),
    ).toBe(true);
    const studentCards = await portal.get('/student/report-cards');
    expect(studentCards.status).toBe(200);
    expect(
      studentCards.body.some(
        (item: any) => item.id === portalReportCard.id && item.classId === class1.id,
      ),
    ).toBe(true);

    const parentResults = await parent.get(`/parent/children/${portalStudent.id}/results`);
    expect(parentResults.status).toBe(200);
    expect(
      parentResults.body.some(
        (item: any) => item.id === portalResult.id && item.academicYearId === yearA.id,
      ),
    ).toBe(true);
    const parentCards = await parent.get(
      `/parent/children/${portalStudent.id}/report-cards`,
    );
    expect(parentCards.status).toBe(200);
    expect(
      parentCards.body.some(
        (item: any) => item.id === portalReportCard.id && item.classId === class1.id,
      ),
    ).toBe(true);

    const allEnrollments = await prisma.enrollment.findMany({
      where: { studentId: portalStudent.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(allEnrollments).toHaveLength(2);
    expect(allEnrollments.map((item) => item.status)).toEqual(['PROMOTED', 'ACTIVE']);
    expect(allEnrollments[0].id).toBe(enrollment.id);
  });

  it('12. enforces permissions and rejects invalid promotion requests', async () => {
    const { adminA, teacherA } = state.clients;
    const { yearA, yearB, yearClosed, class1, class2 } = state.academic;
    const ready = state.students.ready;
    const anyStudent = state.students.notPromoted.student;

    const teacherRecords = await teacherA.get('/promotions/records');
    expect(teacherRecords.status).toBe(403);
    const teacherPolicy = await teacherA.get('/promotions/policy');
    expect(teacherPolicy.status).toBe(403);
    const teacherPromote = await teacherA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: anyStudent.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
      });
    expect(teacherPromote.status).toBe(403);
    const teacherBulk = await teacherA.post('/classes/promote-bulk').send({
      students: [
        {
          studentId: anyStudent.id,
          fromAcademicYearId: yearA.id,
          toAcademicYearId: yearB.id,
          outcome: 'PROMOTED',
          toClassId: class2.id,
        },
      ],
    });
    expect(teacherBulk.status).toBe(403);

    const invalidOutcome = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: anyStudent.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED_NOW',
        toClassId: class2.id,
      });
    expect(invalidOutcome.status).toBe(400);

    const missingYears = await adminA.post(`/classes/${class2.id}/promote`).send({
      studentId: anyStudent.id,
      outcome: 'PROMOTED',
    });
    expect(missingYears.status).toBe(400);

    const closedYear = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: anyStudent.id,
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearClosed.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
      });
    expect(closedYear.status).toBe(400);

    const previewMissing = await adminA.get('/promotions/preview');
    expect(previewMissing.status).toBe(400);

    const invalidHistoryFilter = await adminA.get('/promotions/records?outcome=NOPE');
    expect(invalidHistoryFilter.status).toBe(400);

    const unknownStudent = await adminA
      .post(`/classes/${class2.id}/promote`)
      .send({
        studentId: '00000000-0000-4000-8000-000000000000',
        fromAcademicYearId: yearA.id,
        toAcademicYearId: yearB.id,
        outcome: 'PROMOTED',
        toClassId: class2.id,
      });
    expect(unknownStudent.status).toBe(404);

    // Verify the earlier successful promotion remains the single history record.
    expect(
      await prisma.studentPromotion.count({ where: { studentId: ready.student.id } }),
    ).toBe(1);
    expect(
      await prisma.studentPromotion.count({ where: { studentId: anyStudent.id } }),
    ).toBe(0);
    expect(class1.id).toBeTruthy();
  });
});
