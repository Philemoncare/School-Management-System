import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import * as argon2 from 'argon2';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { EmailProvider } from '../src/communication/providers/email.provider';
import { EmailOtpService } from '../src/auth/email-otp.service';

const DATA_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const intl = (local: string) => `+233${local.slice(1)}`;
const spacedLocal = (local: string) =>
  `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
const spacedIntl = (local: string) => {
  const digits = `233${local.slice(1)}`;
  return `+${digits.slice(0, 3)} ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
};

describe('Teacher Access, Unique Phones, Report Cards & ID Cards (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;

  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const stamp7 = String(Date.now()).slice(-7);
  const password = 'Teacher@Pass123!';

  const emailProviderMock = {
    send: jest.fn().mockResolvedValue({ success: true, reference: 'test-email' }),
  };

  const state: any = {
    guardianIds: [],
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
    patch: (path: string) =>
      request(app.getHttpServer())
        .patch(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-school-id', schoolId),
  });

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

    const passwordHash = await argon2.hash(password);

    const schoolA = await prisma.school.create({
      data: {
        name: `Achimota Heights Academy ${unique}`,
        code: `TRA-${unique}`,
        slug: `tra-${unique}`,
        logo: DATA_PNG,
        address: '12 School Road, Accra',
        phone: '+233302111111',
        email: `info.${unique}@achimota.test`,
        motto: 'Knowledge is Power',
        principalName: 'Dr. Ama Mensah',
        signatureUrl: DATA_PNG,
        stampUrl: DATA_PNG,
        currency: 'GHS',
        status: 'ACTIVE',
      },
    });
    const schoolB = await prisma.school.create({
      data: {
        name: `Cape Coast Heritage School ${unique}`,
        code: `TRB-${unique}`,
        slug: `trb-${unique}`,
        logo: DATA_PNG,
        address: '5 Castle Road, Cape Coast',
        phone: '+233332222222',
        email: `info.${unique}@heritage.test`,
        motto: 'Truth and Service',
        principalName: 'Mr. Baffour Head',
        signatureUrl: DATA_PNG,
        stampUrl: DATA_PNG,
        currency: 'GHS',
        status: 'ACTIVE',
      },
    });

    const roleAdminA = await prisma.role.create({
      data: { name: 'SCHOOL_ADMIN', schoolId: schoolA.id, isSystem: true },
    });
    const roleTeacherA = await prisma.role.create({
      data: { name: 'TEACHER', schoolId: schoolA.id, isSystem: true },
    });
    const roleAdminB = await prisma.role.create({
      data: { name: 'SCHOOL_ADMIN', schoolId: schoolB.id, isSystem: true },
    });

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
          passwordHash,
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

    const emails = {
      adminA: `admin.a.${unique}@schoola.test`,
      teacherA1: `teacher.a1.${unique}@schoola.test`,
      teacherA2: `teacher.a2.${unique}@schoola.test`,
      adminB: `admin.b.${unique}@schoolb.test`,
    };

    const adminARes = await createUserWithSession(
      emails.adminA,
      'Adwoa',
      'Admin',
      schoolA.id,
      roleAdminA.id,
      'SCHOOL_ADMIN',
    );
    const teacherA1Res = await createUserWithSession(
      emails.teacherA1,
      'Kwame',
      'Mensah',
      schoolA.id,
      roleTeacherA.id,
      'TEACHER',
    );
    const teacherA2Res = await createUserWithSession(
      emails.teacherA2,
      'Akosua',
      'Boateng',
      schoolA.id,
      roleTeacherA.id,
      'TEACHER',
    );
    const adminBRes = await createUserWithSession(
      emails.adminB,
      'Ekow',
      'Admin',
      schoolB.id,
      roleAdminB.id,
      'SCHOOL_ADMIN',
    );

    const phones = {
      teacherA1: `024${stamp7}`,
      teacherA2: `055${stamp7}`,
      apiTeacher: `053${stamp7}`,
      secondTeacher: `050${stamp7}`,
      secondTeacherNew: `057${stamp7}`,
      guardianA: `020${stamp7}`,
      guardianB: `027${stamp7}`,
      guardianBNew: `028${stamp7}`,
    };

    const teacherA1 = await prisma.teacher.create({
      data: {
        schoolId: schoolA.id,
        userId: teacherA1Res.user.id,
        firstName: 'Kwame',
        lastName: 'Mensah',
        email: emails.teacherA1,
        phone: intl(phones.teacherA1),
        employeeId: `EMP-A1-${stamp7}`,
        status: 'ACTIVE',
      },
    });
    const teacherA2 = await prisma.teacher.create({
      data: {
        schoolId: schoolA.id,
        userId: teacherA2Res.user.id,
        firstName: 'Akosua',
        lastName: 'Boateng',
        email: emails.teacherA2,
        phone: intl(phones.teacherA2),
        employeeId: `EMP-A2-${stamp7}`,
        status: 'ACTIVE',
      },
    });

    const yearA = await prisma.academicYear.create({
      data: {
        schoolId: schoolA.id,
        name: '2025/2026 Academic Year',
        code: '2025-2026',
        startDate: new Date('2025-09-01'),
        endDate: new Date('2026-07-31'),
        isCurrent: true,
        status: 'ACTIVE',
      },
    });
    const termA = await prisma.term.create({
      data: {
        academicYearId: yearA.id,
        name: 'Term 1',
        code: 'T1',
        sequence: 1,
        startDate: new Date('2025-09-10'),
        endDate: new Date('2025-12-15'),
        status: 'ACTIVE',
      },
    });
    const classA = await prisma.class.create({
      data: { schoolId: schoolA.id, name: 'JHS 1 Gold', code: 'JHS1', level: 1 },
    });
    const classOther = await prisma.class.create({
      data: { schoolId: schoolA.id, name: 'JHS 2 Navy', code: 'JHS2', level: 2 },
    });
    const secA = await prisma.section.create({
      data: { classId: classA.id, name: 'Gold', code: 'A' },
    });
    const secOther = await prisma.section.create({
      data: { classId: classOther.id, name: 'Navy', code: 'A' },
    });
    const mathA = await prisma.subject.create({
      data: { schoolId: schoolA.id, name: 'Mathematics', code: 'MATH' },
    });
    await prisma.classSubject.create({
      data: { schoolId: schoolA.id, classId: classA.id, subjectId: mathA.id },
    });
    await prisma.classSubject.create({
      data: { schoolId: schoolA.id, classId: classOther.id, subjectId: mathA.id },
    });

    await prisma.teacherAssignment.create({
      data: {
        teacherId: teacherA1.id,
        subjectId: mathA.id,
        sectionId: secA.id,
        academicYearId: yearA.id,
        termId: termA.id,
        designation: 'CLASS_TEACHER',
        status: 'ACTIVE',
      },
    });
    await prisma.teacherAssignment.create({
      data: {
        teacherId: teacherA2.id,
        subjectId: mathA.id,
        sectionId: secOther.id,
        academicYearId: yearA.id,
        termId: termA.id,
        designation: 'SUBJECT_TEACHER',
        status: 'ACTIVE',
      },
    });

    await prisma.gradingScale.create({
      data: {
        schoolId: schoolA.id,
        name: 'Standard Grading',
        code: 'STD',
        status: true,
        gradeBands: {
          create: [
            { grade: 'A', gradePoint: 4.0, minimumPercentage: 80, maximumPercentage: 100, remark: 'Excellent', sequence: 1 },
            { grade: 'B', gradePoint: 3.0, minimumPercentage: 70, maximumPercentage: 79.99, remark: 'Very Good', sequence: 2 },
            { grade: 'C', gradePoint: 2.0, minimumPercentage: 60, maximumPercentage: 69.99, remark: 'Credit', sequence: 3 },
            { grade: 'D', gradePoint: 1.0, minimumPercentage: 50, maximumPercentage: 59.99, remark: 'Pass', sequence: 4 },
            { grade: 'F', gradePoint: 0.0, minimumPercentage: 0, maximumPercentage: 49.99, remark: 'Fail', sequence: 5 },
          ],
        },
      },
    });

    const quizTypeA = await prisma.assessmentType.create({
      data: {
        schoolId: schoolA.id,
        name: 'Class Quiz',
        code: 'QUIZ',
        category: 'QUIZ',
        isActive: true,
      },
    });
    const examTypeA = await prisma.assessmentType.create({
      data: {
        schoolId: schoolA.id,
        name: 'Final Examination',
        code: 'EXAM',
        category: 'FINAL_EXAM',
        isActive: true,
      },
    });

    const makeStudent = async (
      schoolId: string,
      firstName: string,
      lastName: string,
      studentNumber: string,
      classId: string,
      sectionId: string,
      yearId: string,
      termId: string,
    ) => {
      const student = await prisma.student.create({
        data: {
          schoolId,
          firstName,
          lastName,
          studentNumber,
          admissionDate: new Date('2024-09-01'),
          dateOfBirth: new Date('2013-05-10'),
          photoUrl: DATA_PNG,
          status: 'ACTIVE',
        },
      });
      const enrollment = await prisma.enrollment.create({
        data: {
          schoolId,
          studentId: student.id,
          academicYearId: yearId,
          termId,
          classId,
          sectionId,
          status: 'ACTIVE',
        },
      });
      return { student, enrollment };
    };

    const ama = await makeStudent(
      schoolA.id,
      'Ama',
      'Serwaa',
      `STU-A1-${unique}`,
      classA.id,
      secA.id,
      yearA.id,
      termA.id,
    );
    const kofi = await makeStudent(
      schoolA.id,
      'Kofi',
      'Boateng',
      `STU-A2-${unique}`,
      classA.id,
      secA.id,
      yearA.id,
      termA.id,
    );
    const kweku = await makeStudent(
      schoolA.id,
      'Kweku',
      'Owusu',
      `STU-A3-${unique}`,
      classOther.id,
      secOther.id,
      yearA.id,
      termA.id,
    );
    const esi = await makeStudent(
      schoolA.id,
      'Esi',
      'Asante',
      `STU-A4-${unique}`,
      classOther.id,
      secOther.id,
      yearA.id,
      termA.id,
    );

    const attSession1 = await prisma.attendanceSession.create({
      data: {
        schoolId: schoolA.id,
        academicYearId: yearA.id,
        termId: termA.id,
        date: new Date('2026-02-02'),
        classId: classA.id,
        sectionId: secA.id,
        teacherId: teacherA1.id,
      },
    });
    const attSession2 = await prisma.attendanceSession.create({
      data: {
        schoolId: schoolA.id,
        academicYearId: yearA.id,
        termId: termA.id,
        date: new Date('2026-02-03'),
        classId: classA.id,
        sectionId: secA.id,
        teacherId: teacherA1.id,
      },
    });
    await prisma.studentAttendance.createMany({
      data: [
        {
          schoolId: schoolA.id,
          attendanceSessionId: attSession1.id,
          studentId: ama.student.id,
          enrollmentId: ama.enrollment.id,
          status: 'PRESENT',
        },
        {
          schoolId: schoolA.id,
          attendanceSessionId: attSession1.id,
          studentId: kofi.student.id,
          enrollmentId: kofi.enrollment.id,
          status: 'PRESENT',
        },
        {
          schoolId: schoolA.id,
          attendanceSessionId: attSession2.id,
          studentId: ama.student.id,
          enrollmentId: ama.enrollment.id,
          status: 'ABSENT',
        },
        {
          schoolId: schoolA.id,
          attendanceSessionId: attSession2.id,
          studentId: kofi.student.id,
          enrollmentId: kofi.enrollment.id,
          status: 'PRESENT',
        },
      ],
    });

    await prisma.invoice.create({
      data: {
        schoolId: schoolA.id,
        studentId: ama.student.id,
        enrollmentId: ama.enrollment.id,
        academicYearId: yearA.id,
        termId: termA.id,
        classId: classA.id,
        sectionId: secA.id,
        invoiceNumber: `INV-${unique}`,
        dueDate: new Date('2026-03-01'),
        currency: 'GHS',
        subtotal: 500,
        totalAmount: 500,
        balance: 500,
        status: 'ISSUED',
        createdBy: adminARes.user.id,
      },
    });

    const yearB = await prisma.academicYear.create({
      data: {
        schoolId: schoolB.id,
        name: '2025/2026 Academic Year',
        code: '2025-2026',
        startDate: new Date('2025-09-01'),
        endDate: new Date('2026-07-31'),
        isCurrent: true,
        status: 'ACTIVE',
      },
    });
    const termB = await prisma.term.create({
      data: {
        academicYearId: yearB.id,
        name: 'Term 1',
        code: 'T1',
        sequence: 1,
        startDate: new Date('2025-09-10'),
        endDate: new Date('2025-12-15'),
        status: 'ACTIVE',
      },
    });
    const classB = await prisma.class.create({
      data: { schoolId: schoolB.id, name: 'Basic 1', code: 'B1', level: 1 },
    });
    const secB = await prisma.section.create({
      data: { classId: classB.id, name: 'Blue', code: 'B' },
    });
    const yaw = await makeStudent(
      schoolB.id,
      'Yaw',
      'Adjei',
      `STU-B1-${unique}`,
      classB.id,
      secB.id,
      yearB.id,
      termB.id,
    );

    // Real teacher login through password + emailed OTP challenge.
    const otpService = app.get(EmailOtpService);
    jest
      .spyOn(otpService, 'sendLoginCode')
      .mockImplementation(async (_user: any, code: string) => {
        state.otpCode = code;
        return { emailSent: true, emailDelivery: 'sent' } as any;
      });

    const loginStart = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: emails.teacherA1, password });
    if (loginStart.status !== 201) {
      throw new Error(
        `Teacher password login failed (${loginStart.status}): ${JSON.stringify(loginStart.body)}`,
      );
    }
    state.loginStartBody = loginStart.body;
    if (!/^\d{5}$/.test(String(state.otpCode || ''))) {
      throw new Error(`Login OTP was not issued: ${JSON.stringify(state.otpCode)}`);
    }
    const loginOtp = await request(app.getHttpServer())
      .post('/auth/login/otp')
      .send({ otpToken: loginStart.body.otp_token, code: state.otpCode });
    if (loginOtp.status !== 201) {
      throw new Error(
        `Teacher OTP login failed (${loginOtp.status}): ${JSON.stringify(loginOtp.body)}`,
      );
    }
    state.loginOtpBody = loginOtp.body;

    state.schoolA = schoolA;
    state.schoolB = schoolB;
    state.emails = emails;
    state.phones = phones;
    state.password = password;
    state.users = {
      adminA: adminARes.user,
      teacherA1: teacherA1Res.user,
      teacherA2: teacherA2Res.user,
      adminB: adminBRes.user,
    };
    state.tokens = {
      adminA: adminARes.token,
      teacherA1: loginOtp.body.access_token,
      teacherA2: teacherA2Res.token,
      adminB: adminBRes.token,
    };
    state.teachers = { teacherA1, teacherA2 };
    state.academic = {
      yearA,
      termA,
      classA,
      classOther,
      secA,
      secOther,
      mathA,
      quizTypeA,
      examTypeA,
    };
    state.students = { ama, kofi, kweku, esi, yaw };
    state.schoolBData = { yearB, termB, classB, secB };
    state.clients = {
      adminA: makeClient(adminARes.token, schoolA.id),
      adminB: makeClient(adminBRes.token, schoolB.id),
      teacherA1: makeClient(loginOtp.body.access_token, schoolA.id),
      teacherA2: makeClient(teacherA2Res.token, schoolA.id),
    };
  });

  it('1. rejects duplicate teacher phone numbers on create, update and at the database level', async () => {
    const { adminA } = state.clients;

    const createRes = await adminA.post('/teachers').send({
      firstName: 'Yaw',
      lastName: 'Api',
      email: `api.teacher.${unique}@schoola.test`,
      phone: spacedLocal(state.phones.apiTeacher),
      employeeId: `EMP-API-${stamp7}`,
    });
    expect(createRes.status).toBe(201);
    expect(createRes.body.teacher.phone).toBe(intl(state.phones.apiTeacher));
    expect(createRes.body.teacher.schoolId).toBe(state.schoolA.id);

    const duplicateRes = await adminA.post('/teachers').send({
      firstName: 'Duplicate',
      lastName: 'Teacher',
      email: `dup.teacher.${unique}@schoola.test`,
      phone: spacedIntl(state.phones.apiTeacher),
      employeeId: `EMP-DUP-${stamp7}`,
    });
    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.message).toMatch(/already registered to Yaw Api/);
    expect(duplicateRes.body.message).toMatch(/Every teacher needs a unique number/);

    const invalidRes = await adminA.post('/teachers').send({
      firstName: 'Invalid',
      lastName: 'Phone',
      email: `invalid.teacher.${unique}@schoola.test`,
      phone: '12',
      employeeId: `EMP-BAD-${stamp7}`,
    });
    expect(invalidRes.status).toBe(400);

    const secondTeacher = await prisma.teacher.create({
      data: {
        schoolId: state.schoolA.id,
        firstName: 'Kojo',
        lastName: 'Second',
        email: `second.teacher.${unique}@schoola.test`,
        phone: intl(state.phones.secondTeacher),
        employeeId: `EMP-S2-${stamp7}`,
        status: 'ACTIVE',
      },
    });

    const updateDup = await adminA
      .patch(`/teachers/${secondTeacher.id}`)
      .send({ phone: spacedLocal(state.phones.apiTeacher) });
    expect(updateDup.status).toBe(409);
    expect(updateDup.body.message).toMatch(/already registered to Yaw Api/);
    expect(updateDup.body.message).toMatch(/Every teacher needs a unique number/);

    const updateInvalid = await adminA
      .patch(`/teachers/${secondTeacher.id}`)
      .send({ phone: '12' });
    expect(updateInvalid.status).toBe(400);

    const updateValid = await adminA
      .patch(`/teachers/${secondTeacher.id}`)
      .send({ phone: spacedLocal(state.phones.secondTeacherNew) });
    expect(updateValid.status).toBe(200);
    expect(updateValid.body.phone).toBe(intl(state.phones.secondTeacherNew));

    await expect(
      prisma.teacher.create({
        data: {
          schoolId: state.schoolA.id,
          firstName: 'Database',
          lastName: 'Duplicate',
          email: `db.dup.teacher.${unique}@schoola.test`,
          phone: intl(state.phones.apiTeacher),
          employeeId: `EMP-RAW-${stamp7}`,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const audit = await prisma.auditLog.findFirst({
      where: { schoolId: state.schoolA.id, action: 'TEACHER_CREATED' },
    });
    expect(audit).toBeTruthy();
  });

  it('2. rejects duplicate guardian phone numbers on create, update and at the database level', async () => {
    const { adminA } = state.clients;

    const guardianARes = await adminA.post('/guardians').send({
      firstName: 'Esi',
      lastName: 'Parent',
      email: `parent.${unique}@schoola.test`,
      phone: spacedLocal(state.phones.guardianA),
    });
    expect(guardianARes.status).toBe(201);
    expect(guardianARes.body.phone).toBe(intl(state.phones.guardianA));
    const guardianA = guardianARes.body;
    state.guardianIds.push(guardianA.id);

    const duplicateRes = await adminA.post('/guardians').send({
      firstName: 'Other',
      lastName: 'Guardian',
      email: `parent.dup.${unique}@schoola.test`,
      phone: spacedIntl(state.phones.guardianA),
    });
    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.message).toMatch(/already registered to Esi Parent/);
    expect(duplicateRes.body.message).toMatch(/Every guardian needs a unique number/);

    const invalidRes = await adminA.post('/guardians').send({
      firstName: 'Invalid',
      lastName: 'Guardian',
      email: `parent.invalid.${unique}@schoola.test`,
      phone: '12',
    });
    expect(invalidRes.status).toBe(400);

    await expect(
      prisma.guardian.create({
        data: {
          firstName: 'Database',
          lastName: 'Duplicate',
          phone: intl(state.phones.guardianA),
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const linkA = await adminA
      .post(`/guardians/link/${state.students.ama.student.id}`)
      .send({ guardianId: guardianA.id, relation: 'Mother', isPrimary: true });
    expect(linkA.status).toBe(201);

    const guardianB = await prisma.guardian.create({
      data: {
        firstName: 'Kwesi',
        lastName: 'Parent',
        email: `father.${unique}@schoola.test`,
        phone: intl(state.phones.guardianB),
      },
    });
    state.guardianIds.push(guardianB.id);

    const linkB = await adminA
      .post(`/guardians/link/${state.students.ama.student.id}`)
      .send({ guardianId: guardianB.id, relation: 'Father', isPrimary: false });
    expect(linkB.status).toBe(201);

    const updateDup = await adminA
      .patch(`/guardians/${guardianB.id}`)
      .send({ phone: spacedLocal(state.phones.guardianA) });
    expect(updateDup.status).toBe(409);
    expect(updateDup.body.message).toMatch(/already registered to Esi Parent/);
    expect(updateDup.body.message).toMatch(/Every guardian needs a unique number/);

    const updateInvalid = await adminA
      .patch(`/guardians/${guardianB.id}`)
      .send({ phone: '12' });
    expect(updateInvalid.status).toBe(400);

    const updateValid = await adminA
      .patch(`/guardians/${guardianB.id}`)
      .send({ phone: spacedLocal(state.phones.guardianBNew) });
    expect(updateValid.status).toBe(200);
    expect(updateValid.body.phone).toBe(intl(state.phones.guardianBNew));

    const audit = await prisma.auditLog.findFirst({
      where: { schoolId: state.schoolA.id, action: 'GUARDIAN_CREATED' },
    });
    expect(audit).toBeTruthy();
  });

  it('3. lets a teacher log in with assigned credentials and access only assigned classes and tasks', async () => {
    expect(state.loginStartBody.otpRequired).toBe(true);
    expect(state.loginStartBody.otp_token).toBeTruthy();
    expect(state.loginOtpBody.access_token).toBeTruthy();
    expect(state.loginOtpBody.user.email).toBe(state.emails.teacherA1);
    expect(state.loginOtpBody.user.roles).toContain('TEACHER');

    const { teacherA1, adminA } = state.clients;

    const dashboard = await teacherA1.get('/teacher-portal/dashboard');
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.stats.myClasses).toBe(1);
    expect(dashboard.body.stats.myStudents).toBe(2);

    const assignments = await teacherA1.get('/teacher-portal/assignments');
    expect(assignments.status).toBe(200);
    expect(assignments.body).toHaveLength(1);
    expect(assignments.body[0].subject.name).toBe('Mathematics');
    expect(assignments.body[0].sectionId).toBe(state.academic.secA.id);
    expect(assignments.body[0].section.class.id).toBe(state.academic.classA.id);
    expect(assignments.body[0].designation).toBe('CLASS_TEACHER');

    const portalStudents = await teacherA1.get('/teacher-portal/students');
    expect(portalStudents.status).toBe(200);
    expect(portalStudents.body).toHaveLength(2);
    expect(portalStudents.body.map((e: any) => e.student.firstName).sort()).toEqual([
      'Ama',
      'Kofi',
    ]);

    const studentsList = await teacherA1.get('/students');
    expect(studentsList.status).toBe(200);
    expect(studentsList.body.meta.total).toBe(2);
    expect(studentsList.body.items.map((s: any) => s.firstName).sort()).toEqual(['Ama', 'Kofi']);

    const amaView = await teacherA1.get(`/students/${state.students.ama.student.id}`);
    expect(amaView.status).toBe(200);
    expect(amaView.body.firstName).toBe('Ama');

    const teacherOverview = await teacherA1.get(
      `/students/${state.students.ama.student.id}/overview`,
    );
    expect(teacherOverview.status).toBe(200);
    expect(teacherOverview.body.finance).toMatchObject({
      currency: null,
      invoiceCount: 0,
      invoiceTotal: 0,
      invoiceBalance: 0,
      invoices: [],
    });

    const adminOverview = await adminA.get(
      `/students/${state.students.ama.student.id}/overview`,
    );
    expect(adminOverview.status).toBe(200);
    expect(adminOverview.body.finance.invoiceCount).toBe(1);
    expect(adminOverview.body.finance.invoiceTotal).toBe(500);
    expect(adminOverview.body.finance.currency).toBe('GHS');

    const teacherClasses = await teacherA1.get('/classes');
    expect(teacherClasses.status).toBe(200);
    expect(teacherClasses.body).toHaveLength(1);
    expect(teacherClasses.body[0].id).toBe(state.academic.classA.id);

    const task1Res = await adminA.post('/teacher-tasks').send({
      title: 'Submit lesson notes',
      description: 'Weekly lesson notes for Mathematics',
      category: 'ACADEMIC',
      priority: 'HIGH',
      assignedToId: state.users.teacherA1.id,
      startDate: '2026-02-01T08:00:00.000Z',
      dueDate: '2026-02-10T17:00:00.000Z',
    });
    expect(task1Res.status).toBe(201);
    expect(task1Res.body.status).toBe('ASSIGNED');
    const task1 = task1Res.body;

    const task2Res = await adminA.post('/teacher-tasks').send({
      title: 'Prepare JHS 2 quiz',
      category: 'ACADEMIC',
      assignedToId: state.users.teacherA2.id,
      startDate: '2026-02-01T08:00:00.000Z',
      dueDate: '2026-02-12T17:00:00.000Z',
    });
    expect(task2Res.status).toBe(201);
    const task2 = task2Res.body;

    const myTasks = await teacherA1.get('/teacher-tasks');
    expect(myTasks.status).toBe(200);
    expect(myTasks.body.items).toHaveLength(1);
    expect(myTasks.body.items[0].id).toBe(task1.id);

    const myTasksForOther = await teacherA1.get(
      `/teacher-tasks?assignedToId=${state.users.teacherA2.id}`,
    );
    expect(myTasksForOther.status).toBe(200);
    expect(myTasksForOther.body.items).toHaveLength(1);
    expect(myTasksForOther.body.items[0].id).toBe(task1.id);

    const otherTask = await teacherA1.get(`/teacher-tasks/${task2.id}`);
    expect(otherTask.status).toBe(403);

    const updateTask = await teacherA1
      .patch(`/teacher-tasks/${task1.id}`)
      .send({ status: 'ACKNOWLEDGED' });
    expect(updateTask.status).toBe(200);
    expect(updateTask.body.status).toBe('ACKNOWLEDGED');

    const ownSummary = await teacherA1.get(
      `/teacher-tasks/teacher/${state.teachers.teacherA1.id}/summary`,
    );
    expect(ownSummary.status).toBe(200);
    expect(ownSummary.body.stats.total).toBe(1);

    const otherSummary = await teacherA1.get(
      `/teacher-tasks/teacher/${state.teachers.teacherA2.id}/summary`,
    );
    expect(otherSummary.status).toBe(403);

    const adminSummary = await adminA.get(
      `/teacher-tasks/teacher/${state.teachers.teacherA1.id}/summary`,
    );
    expect(adminSummary.status).toBe(200);
    expect(adminSummary.body.stats.total).toBe(1);

    state.tasks = { task1, task2 };
  });

  it('4. blocks a teacher from unauthorized classes, student records, finance and admin features', async () => {
    const { teacherA1 } = state.clients;

    const kwekuView = await teacherA1.get(
      `/students/${state.students.kweku.student.id}`,
    );
    expect(kwekuView.status).toBe(403);

    const kwekuOverview = await teacherA1.get(
      `/students/${state.students.kweku.student.id}/overview`,
    );
    expect(kwekuOverview.status).toBe(403);

    const searchKweku = await teacherA1.get('/students?search=Kweku');
    expect(searchKweku.status).toBe(200);
    expect(searchKweku.body.items).toEqual([]);
    expect(searchKweku.body.meta.total).toBe(0);

    const otherClass = await teacherA1.get(
      `/classes/${state.academic.classOther.id}`,
    );
    expect(otherClass.status).toBe(403);

    const finance = await teacherA1.get('/finance/dashboard');
    expect(finance.status).toBe(403);

    const createGuardian = await teacherA1.post('/guardians').send({
      firstName: 'Nope',
      lastName: 'Teacher',
      phone: `029${stamp7}`,
    });
    expect(createGuardian.status).toBe(403);

    const reportCards = await teacherA1.get('/results/report-cards');
    expect(reportCards.status).toBe(403);

    const template = await teacherA1.get('/results/report-cards/template');
    expect(template.status).toBe(403);

    const generateCards = await teacherA1
      .post('/id-cards/cards/generate')
      .send({ scope: 'SCHOOL' });
    expect(generateCards.status).toBe(403);

    const listCards = await teacherA1.get('/id-cards/cards');
    expect(listCards.status).toBe(403);

    const settings = await teacherA1
      .patch('/schools/me/settings')
      .send({ motto: 'Hacked' });
    expect(settings.status).toBe(403);
  });

  it('5. lets a teacher enter assessments and scores for assigned students and submit them for admin approval', async () => {
    const { teacherA1, adminA } = state.clients;
    const { yearA, termA, classA, classOther, secA, secOther, mathA, quizTypeA, examTypeA } =
      state.academic;
    const { ama, kofi, kweku } = state.students;

    const quizRes = await teacherA1.post('/assessments').send({
      academicYearId: yearA.id,
      termId: termA.id,
      assessmentTypeId: quizTypeA.id,
      name: 'Mathematics Class Exercise',
      code: `QZ-${unique}`,
      classId: classA.id,
      sectionId: secA.id,
      subjectId: mathA.id,
      totalMarks: 20,
      weight: 0.4,
    });
    expect(quizRes.status).toBe(201);
    const quiz = quizRes.body;

    const forbiddenCreate = await teacherA1.post('/assessments').send({
      academicYearId: yearA.id,
      termId: termA.id,
      assessmentTypeId: quizTypeA.id,
      name: 'Unauthorized Class Exercise',
      code: `NO-${unique}`,
      classId: classOther.id,
      sectionId: secOther.id,
      subjectId: mathA.id,
      totalMarks: 20,
      weight: 0.4,
    });
    expect(forbiddenCreate.status).toBe(403);

    const examRes = await teacherA1.post('/assessments').send({
      academicYearId: yearA.id,
      termId: termA.id,
      assessmentTypeId: examTypeA.id,
      name: 'Mathematics Final Examination',
      code: `EX-${unique}`,
      classId: classA.id,
      sectionId: secA.id,
      subjectId: mathA.id,
      totalMarks: 100,
      weight: 0.6,
    });
    expect(examRes.status).toBe(201);
    const exam = examRes.body;

    const otherAssessmentRes = await adminA.post('/assessments').send({
      academicYearId: yearA.id,
      termId: termA.id,
      assessmentTypeId: quizTypeA.id,
      name: 'JHS 2 Mathematics Exercise',
      code: `OT-${unique}`,
      classId: classOther.id,
      sectionId: secOther.id,
      subjectId: mathA.id,
      totalMarks: 10,
      weight: 1,
    });
    expect(otherAssessmentRes.status).toBe(201);
    const otherAssessment = otherAssessmentRes.body;

    const forbiddenView = await teacherA1.get(
      `/assessments/${otherAssessment.id}`,
    );
    expect(forbiddenView.status).toBe(403);

    const listRes = await teacherA1.get('/assessments');
    expect(listRes.status).toBe(200);
    const listedIds = listRes.body.map((a: any) => a.id);
    expect(listedIds).toContain(quiz.id);
    expect(listedIds).toContain(exam.id);
    expect(listedIds).not.toContain(otherAssessment.id);

    // An entry for a student outside the assessment's class/section must
    // reject the whole sheet rather than silently dropping that row.
    const unmatchedBulk = await teacherA1
      .post(`/assessments/${quiz.id}/bulk-mark`)
      .send({
        scores: [
          { studentId: ama.student.id, rawScore: 18 },
          { studentId: kweku.student.id, rawScore: 10 },
        ],
      });
    expect(unmatchedBulk.status).toBe(400);
    expect(unmatchedBulk.body.message).toMatch(/No active enrollment matches/i);
    expect(
      await prisma.studentAssessmentScore.count({ where: { assessmentId: quiz.id } }),
    ).toBe(0);

    const quizBulk = await teacherA1
      .post(`/assessments/${quiz.id}/bulk-mark`)
      .send({
        scores: [
          { studentId: ama.student.id, rawScore: 18 },
          { studentId: kofi.student.id, rawScore: 14 },
        ],
      });
    expect(quizBulk.status).toBe(201);
    expect(quizBulk.body).toHaveLength(2);
    const quizScores = await prisma.studentAssessmentScore.findMany({
      where: { assessmentId: quiz.id },
    });
    expect(quizScores).toHaveLength(2);
    expect(quizScores.some((s) => s.studentId === kweku.student.id)).toBe(false);

    const examBulk = await teacherA1
      .post(`/assessments/${exam.id}/bulk-mark`)
      .send({
        scores: [
          { studentId: ama.student.id, rawScore: 82 },
          { studentId: kofi.student.id, rawScore: 65 },
        ],
      });
    expect(examBulk.status).toBe(201);
    expect(examBulk.body).toHaveLength(2);

    const scoresRes = await teacherA1.get(`/assessments/${quiz.id}/scores`);
    expect(scoresRes.status).toBe(200);
    expect(scoresRes.body.scores).toHaveLength(2);
    expect(scoresRes.body.students).toHaveLength(2);
    expect(
      scoresRes.body.scores.find((s: any) => s.studentId === ama.student.id)
        .percentage,
    ).toBe(90);

    const teacherPublish = await teacherA1
      .patch(`/assessments/${quiz.id}/status`)
      .send({ status: 'PUBLISHED' });
    expect(teacherPublish.status).toBe(403);

    const quizSubmit = await teacherA1.post(`/assessments/${quiz.id}/submit`);
    expect(quizSubmit.status).toBe(201);
    expect(quizSubmit.body.status).toBe('SUBMITTED');

    const lockedBulk = await teacherA1
      .post(`/assessments/${quiz.id}/bulk-mark`)
      .send({ scores: [{ studentId: ama.student.id, rawScore: 19 }] });
    expect(lockedBulk.status).toBe(403);

    const examSubmit = await teacherA1.post(`/assessments/${exam.id}/submit`);
    expect(examSubmit.status).toBe(201);
    expect(examSubmit.body.status).toBe('SUBMITTED');

    const quizReview = await adminA
      .patch(`/assessments/${quiz.id}/status`)
      .send({ status: 'UNDER_REVIEW' });
    expect(quizReview.status).toBe(200);
    expect(quizReview.body.status).toBe('UNDER_REVIEW');

    const quizApprove = await adminA
      .patch(`/assessments/${quiz.id}/status`)
      .send({ status: 'APPROVED' });
    expect(quizApprove.status).toBe(200);
    expect(quizApprove.body.status).toBe('APPROVED');

    const quizPublish = await adminA.post(`/assessments/${quiz.id}/publish`);
    expect(quizPublish.status).toBe(201);
    expect(quizPublish.body.status).toBe('PUBLISHED');

    const examReview = await adminA
      .patch(`/assessments/${exam.id}/status`)
      .send({ status: 'UNDER_REVIEW' });
    expect(examReview.status).toBe(200);
    expect(examReview.body.status).toBe('UNDER_REVIEW');

    const examApprove = await adminA
      .patch(`/assessments/${exam.id}/status`)
      .send({ status: 'APPROVED' });
    expect(examApprove.status).toBe(200);

    const examPublish = await adminA.post(`/assessments/${exam.id}/publish`);
    expect(examPublish.status).toBe(201);
    expect(examPublish.body.status).toBe('PUBLISHED');

    const dbStatuses = await prisma.assessment.findMany({
      where: { id: { in: [quiz.id, exam.id] } },
      select: { id: true, status: true },
    });
    expect(dbStatuses.every((a) => a.status === 'PUBLISHED')).toBe(true);

    const auditActions = (
      await prisma.auditLog.findMany({
        where: { schoolId: state.schoolA.id },
        select: { action: true },
      })
    ).map((a) => a.action);
    expect(auditActions).toEqual(
      expect.arrayContaining([
        'SCORES_BULK_ENTERED',
        'ASSESSMENT_SUBMITTED',
        'ASSESSMENT_REVIEW_STARTED',
        'ASSESSMENT_APPROVED',
        'ASSESSMENT_PUBLISHED',
      ]),
    );

    state.assessments = { quiz, exam, otherAssessment };
  });

  it('6. approves results, generates branded report cards, restricts edits and publishes/locks report cards', async () => {
    const { adminA, teacherA1 } = state.clients;
    const { yearA, termA, classA, mathA } = state.academic;
    const { ama, kofi, kweku } = state.students;

    const calcRes = await adminA.post('/results/calculate').send({
      classId: classA.id,
      academicYearId: yearA.id,
      termId: termA.id,
    });
    expect(calcRes.status).toBe(201);
    expect(calcRes.body.message).toMatch(/Results calculated for 2 students/);

    // Results must pass the explicit workflow: submit → review → approve →
    // publish. Publishing directly from CALCULATED is refused.
    const prematurePublish = await adminA.post('/results/publish').send({
      classId: classA.id,
      academicYearId: yearA.id,
      termId: termA.id,
    });
    expect(prematurePublish.status).toBe(201);
    expect(prematurePublish.body.published).toBe(0);

    const submitRes = await adminA.post('/results/workflow/submit').send({
      classId: classA.id,
      academicYearId: yearA.id,
      termId: termA.id,
    });
    expect(submitRes.status).toBe(201);
    expect(submitRes.body.subjectResults).toBe(2);

    const reviewRes = await adminA.post('/results/workflow/review').send({
      classId: classA.id,
      academicYearId: yearA.id,
      termId: termA.id,
    });
    expect(reviewRes.status).toBe(201);
    expect(reviewRes.body.subjectResults).toBe(2);

    const approveRes = await adminA.post('/results/workflow/approve').send({
      classId: classA.id,
      academicYearId: yearA.id,
      termId: termA.id,
    });
    expect(approveRes.status).toBe(201);
    expect(approveRes.body.subjectResults).toBe(2);

    const publishRes = await adminA.post('/results/publish').send({
      classId: classA.id,
      academicYearId: yearA.id,
      termId: termA.id,
    });
    expect(publishRes.status).toBe(201);
    expect(publishRes.body.message).toMatch(/published/i);
    expect(publishRes.body.published).toBe(4);

    const amaOverall = await prisma.overallResult.findFirst({
      where: {
        schoolId: state.schoolA.id,
        studentId: ama.student.id,
        academicYearId: yearA.id,
        termId: termA.id,
      },
    });
    expect(amaOverall).toBeTruthy();
    expect(amaOverall.averagePercentage).toBeCloseTo(86, 2);
    expect(amaOverall.position).toBe(1);
    expect(amaOverall.totalStudents).toBe(2);
    expect(amaOverall.status).toBe('PUBLISHED');

    const kofiOverall = await prisma.overallResult.findFirst({
      where: {
        schoolId: state.schoolA.id,
        studentId: kofi.student.id,
        academicYearId: yearA.id,
        termId: termA.id,
      },
    });
    expect(kofiOverall.averagePercentage).toBeCloseTo(67.5, 2);
    expect(kofiOverall.position).toBe(2);
    expect(kofiOverall.totalStudents).toBe(2);
    expect(kofiOverall.status).toBe('PUBLISHED');

    const amaSubject = await prisma.subjectResult.findFirst({
      where: {
        schoolId: state.schoolA.id,
        studentId: ama.student.id,
        subjectId: mathA.id,
        academicYearId: yearA.id,
        termId: termA.id,
      },
    });
    expect(amaSubject.grade).toBe('A');
    expect(amaSubject.gradePoint).toBe(4);
    expect(amaSubject.percentage).toBeCloseTo(86, 2);
    expect(amaSubject.status).toBe('PUBLISHED');

    const templateRes = await adminA
      .patch('/results/report-cards/template')
      .send({
        layout: 'MODERN',
        primaryColor: '#0F4C5C',
        accentColor: '#E36414',
        footerNote: 'Achimota Heights Academy official report card',
        promotionThreshold: 70,
        showStamp: true,
        showStudentPhoto: true,
      });
    expect(templateRes.status).toBe(200);
    expect(templateRes.body.layout).toBe('MODERN');
    expect(templateRes.body.config).toMatchObject({ promotionThreshold: 70 });

    const preview = await adminA.get(
      `/results/report-cards/preview?studentId=${ama.student.id}&academicYearId=${yearA.id}&termId=${termA.id}`,
    );
    expect(preview.status).toBe(200);
    expect(preview.body.school).toMatchObject({
      id: state.schoolA.id,
      name: state.schoolA.name,
      logo: DATA_PNG,
      address: state.schoolA.address,
      phone: state.schoolA.phone,
      email: state.schoolA.email,
      motto: 'Knowledge is Power',
      principalName: 'Dr. Ama Mensah',
      signatureUrl: DATA_PNG,
      stampUrl: DATA_PNG,
    });
    expect(preview.body.template.layout).toBe('MODERN');
    expect(preview.body.template.primaryColor).toBe('#0F4C5C');
    expect(preview.body.template.accentColor).toBe('#E36414');
    expect(preview.body.template.footerNote).toBe(
      'Achimota Heights Academy official report card',
    );
    expect(preview.body.student.photoUrl).toBe(DATA_PNG);
    expect(preview.body.student.studentNumber).toBe(ama.student.studentNumber);
    expect(preview.body.className).toBe('JHS 1 Gold');
    expect(preview.body.sectionName).toBe('Gold');
    expect(preview.body.classTeacherName).toBe('Kwame Mensah');
    expect(preview.body.headTeacherName).toBe('Dr. Ama Mensah');
    expect(preview.body.averagePercentage).toBeCloseTo(86, 2);
    expect(preview.body.overallScore).toBeCloseTo(86, 2);
    expect(preview.body.gpa).toBeCloseTo(4, 2);
    expect(preview.body.rank).toBe(1);
    expect(preview.body.totalStudents).toBe(2);
    expect(preview.body.attendanceDays).toBe(1);
    expect(preview.body.totalTeachingDays).toBe(2);
    expect(preview.body.promotionStatus).toBe('PROMOTED');
    expect(preview.body.gradingKey).toHaveLength(5);
    expect(preview.body.subjectSnapshots).toHaveLength(1);
    expect(preview.body.subjectSnapshots[0]).toMatchObject({
      subjectId: mathA.id,
      subjectName: 'Mathematics',
      classExerciseScore: 90,
      examScore: 82,
      grade: 'A',
      gradePoint: 4,
    });
    expect(preview.body.subjectSnapshots[0].score).toBeCloseTo(86, 2);
    expect(preview.body.subjectSnapshots[0].totalScore).toBeCloseTo(86, 2);

    const teacherPreview = await teacherA1.get(
      `/results/report-cards/preview?studentId=${ama.student.id}&academicYearId=${yearA.id}&termId=${termA.id}`,
    );
    expect(teacherPreview.status).toBe(200);

    const teacherForbiddenPreview = await teacherA1.get(
      `/results/report-cards/preview?studentId=${kweku.student.id}&academicYearId=${yearA.id}&termId=${termA.id}`,
    );
    expect(teacherForbiddenPreview.status).toBe(403);

    const generateRes = await adminA
      .post('/results/report-cards/generate')
      .send({
        classId: classA.id,
        academicYearId: yearA.id,
        termId: termA.id,
      });
    expect(generateRes.status).toBe(201);
    expect(generateRes.body.generated).toBe(2);
    expect(generateRes.body.skipped).toBe(0);
    expect(generateRes.body.total).toBe(2);

    const cardsRes = await adminA.get(
      `/results/report-cards?classId=${classA.id}&academicYearId=${yearA.id}&termId=${termA.id}`,
    );
    expect(cardsRes.status).toBe(200);
    expect(cardsRes.body).toHaveLength(2);
    const amaCard = cardsRes.body.find((c: any) => c.studentId === ama.student.id);
    const kofiCard = cardsRes.body.find((c: any) => c.studentId === kofi.student.id);
    expect(amaCard).toBeTruthy();
    expect(kofiCard).toBeTruthy();
    state.amaCard = amaCard;
    state.kofiCard = kofiCard;

    expect(amaCard.status).toBe('GENERATED');
    expect(amaCard.student.photoUrl).toBe(DATA_PNG);
    expect(amaCard.student.studentNumber).toBe(ama.student.studentNumber);
    expect(amaCard.classId).toBe(classA.id);
    expect(amaCard.rank).toBe(1);
    expect(amaCard.averagePercentage).toBeCloseTo(86, 2);
    expect(amaCard.gpa).toBeCloseTo(4, 2);
    expect(amaCard.classTeacherName).toBe('Kwame Mensah');
    expect(amaCard.headTeacherName).toBe('Dr. Ama Mensah');
    expect(amaCard.attendanceDays).toBe(1);
    expect(amaCard.totalTeachingDays).toBe(2);
    expect(amaCard.promotionStatus).toBe('PROMOTED');
    expect(amaCard.schoolSnapshot).toMatchObject({
      id: state.schoolA.id,
      name: state.schoolA.name,
      code: state.schoolA.code,
      logo: DATA_PNG,
      address: state.schoolA.address,
      phone: state.schoolA.phone,
      email: state.schoolA.email,
      motto: 'Knowledge is Power',
      principalName: 'Dr. Ama Mensah',
      signatureUrl: DATA_PNG,
      stampUrl: DATA_PNG,
    });
    expect(amaCard.schoolSnapshot.gradingKey).toHaveLength(5);
    expect(amaCard.templateSnapshot).toMatchObject({
      layout: 'MODERN',
      primaryColor: '#0F4C5C',
      accentColor: '#E36414',
      footerNote: 'Achimota Heights Academy official report card',
      showStamp: true,
      showStudentPhoto: true,
    });
    expect(amaCard.subjectSnapshots).toHaveLength(1);
    const amaSnapshot = amaCard.subjectSnapshots[0];
    expect(amaSnapshot).toMatchObject({
      subjectId: mathA.id,
      classExerciseScore: 90,
      examScore: 82,
      grade: 'A',
      gradePoint: 4,
    });
    expect(amaSnapshot.subject.name).toBe('Mathematics');
    expect(amaSnapshot.score).toBeCloseTo(86, 2);
    expect(amaSnapshot.totalScore).toBeCloseTo(86, 2);

    expect(kofiCard.rank).toBe(2);
    expect(kofiCard.averagePercentage).toBeCloseTo(67.5, 2);
    expect(kofiCard.promotionStatus).toBe('NOT PROMOTED');
    expect(kofiCard.subjectSnapshots[0].classExerciseScore).toBe(70);
    expect(kofiCard.subjectSnapshots[0].examScore).toBe(65);
    expect(kofiCard.subjectSnapshots[0].grade).toBe('C');

    const teacherPrincipalEdit = await teacherA1
      .patch(`/results/report-cards/${amaCard.id}`)
      .send({ principalComment: 'Should fail' });
    expect(teacherPrincipalEdit.status).toBe(403);

    const teacherWrongSubject = await teacherA1
      .patch(`/results/report-cards/${amaCard.id}`)
      .send({
        subjectRemarks: [
          {
            subjectId: '00000000-0000-4000-8000-000000000000',
            teacherComment: 'No access',
          },
        ],
      });
    expect(teacherWrongSubject.status).toBe(403);

    const teacherRemark = await teacherA1
      .patch(`/results/report-cards/${amaCard.id}`)
      .send({
        teacherComment: 'Ama is consistent and hardworking.',
        subjectRemarks: [
          { subjectId: mathA.id, teacherComment: 'Strong algebra skills' },
        ],
      });
    expect(teacherRemark.status).toBe(200);
    expect(teacherRemark.body.teacherComment).toBe(
      'Ama is consistent and hardworking.',
    );
    expect(
      teacherRemark.body.subjectSnapshots.find(
        (s: any) => s.subjectId === mathA.id,
      ).teacherComment,
    ).toBe('Strong algebra skills');

    const adminPrincipalEdit = await adminA
      .patch(`/results/report-cards/${amaCard.id}`)
      .send({ principalComment: 'Excellent result. Keep it up.' });
    expect(adminPrincipalEdit.status).toBe(200);
    expect(adminPrincipalEdit.body.principalComment).toBe(
      'Excellent result. Keep it up.',
    );

    const publishCards = await adminA
      .patch('/results/report-cards/publish')
      .send({
        classId: classA.id,
        academicYearId: yearA.id,
        termId: termA.id,
      });
    expect(publishCards.status).toBe(200);
    expect(publishCards.body.published).toBe(2);

    const publishedAma = await prisma.reportCard.findUnique({
      where: { id: amaCard.id },
    });
    const publishedKofi = await prisma.reportCard.findUnique({
      where: { id: kofiCard.id },
    });
    expect(publishedAma.status).toBe('PUBLISHED');
    expect(publishedKofi.status).toBe('PUBLISHED');
    expect(publishedAma.approvedById).toBe(state.users.adminA.id);
    expect(publishedAma.approvedAt).toBeTruthy();
    expect(publishedAma.publishedAt).toBeTruthy();
    expect(publishedAma.issueDate).toBeTruthy();
    expect((publishedAma.schoolSnapshot as any).gradingKey).toHaveLength(5);

    const publishedList = await adminA.get(
      `/results/report-cards?status=PUBLISHED&academicYearId=${yearA.id}&termId=${termA.id}`,
    );
    expect(publishedList.status).toBe(200);
    expect(publishedList.body).toHaveLength(2);

    const editPublished = await adminA
      .patch(`/results/report-cards/${amaCard.id}`)
      .send({ principalComment: 'Changed after approval' });
    expect(editPublished.status).toBe(403);
    expect(editPublished.body.message).toMatch(
      /Approved report cards cannot be modified/,
    );

    const lockKofi = await adminA.patch(
      `/results/report-cards/${kofiCard.id}/lock`,
    );
    expect(lockKofi.status).toBe(200);
    expect(lockKofi.body.status).toBe('LOCKED');
    expect(lockKofi.body.lockedAt).toBeTruthy();

    const editLocked = await adminA
      .patch(`/results/report-cards/${kofiCard.id}`)
      .send({ principalComment: 'Changed after lock' });
    expect(editLocked.status).toBe(403);

    const archive = await adminA.get(
      `/results/report-cards?academicYearId=${yearA.id}&termId=${termA.id}`,
    );
    expect(archive.status).toBe(200);
    expect(archive.body).toHaveLength(2);

    const searchAma = await adminA.get(
      `/results/report-cards?search=Ama&academicYearId=${yearA.id}`,
    );
    expect(searchAma.status).toBe(200);
    expect(searchAma.body).toHaveLength(1);
    expect(searchAma.body[0].studentId).toBe(ama.student.id);
  });

  it('7. isolates report cards, templates, students and branding between schools', async () => {
    const { adminA, adminB } = state.clients;
    const { yearA } = state.academic;

    const crossStudent = await adminB.get(
      `/students/${state.students.ama.student.id}`,
    );
    expect(crossStudent.status).toBe(404);

    const crossCards = await adminB.get(
      `/results/report-cards?academicYearId=${yearA.id}`,
    );
    expect(crossCards.status).toBe(200);
    expect(crossCards.body).toEqual([]);

    const crossEdit = await adminB
      .patch(`/results/report-cards/${state.amaCard.id}`)
      .send({ principalComment: 'Cross-tenant edit' });
    expect(crossEdit.status).toBe(404);

    const crossPreview = await adminB.get(
      `/results/report-cards/preview?studentId=${state.students.ama.student.id}&academicYearId=${yearA.id}`,
    );
    expect(crossPreview.status).toBe(404);

    const templateB = await adminB
      .patch('/results/report-cards/template')
      .send({
        layout: 'CLASSIC',
        primaryColor: '#111111',
        accentColor: '#222222',
      });
    expect(templateB.status).toBe(200);

    const templateA = await adminA.get('/results/report-cards/template');
    expect(templateA.status).toBe(200);
    expect(templateA.body.layout).toBe('MODERN');
    expect(templateA.body.primaryColor).toBe('#0F4C5C');

    const templateAGetOwn = await request(app.getHttpServer())
      .get('/results/report-cards/template')
      .set('Authorization', `Bearer ${state.tokens.adminB}`)
      .set('x-school-id', state.schoolA.id);
    expect(templateAGetOwn.status).toBe(403);

    const wrongTenant = await request(app.getHttpServer())
      .get('/results/report-cards/template')
      .set('Authorization', `Bearer ${state.tokens.adminA}`)
      .set('x-school-id', state.schoolB.id);
    expect(wrongTenant.status).toBe(403);

    const studentsB = await adminB.get('/students');
    expect(studentsB.status).toBe(200);
    expect(studentsB.body.items).toHaveLength(1);
    expect(studentsB.body.items[0].firstName).toBe('Yaw');
  });

  it('8. generates student ID cards individually, for a class and for the whole school', async () => {
    const { adminA } = state.clients;
    const { yearA, classA, classOther } = state.academic;
    const { ama, kofi, kweku } = state.students;

    expect(
      await prisma.studentIdCard.count({ where: { schoolId: state.schoolA.id } }),
    ).toBe(0);

    const singleRes = await adminA.post('/id-cards/cards/generate').send({
      scope: 'STUDENT',
      studentIds: [kweku.student.id],
    });
    expect(singleRes.status).toBe(201);
    expect(singleRes.body.created).toBe(1);
    expect(singleRes.body.total).toBe(1);

    const classRes = await adminA.post('/id-cards/cards/generate').send({
      scope: 'CLASS',
      classId: classA.id,
    });
    expect(classRes.status).toBe(201);
    expect(classRes.body.created).toBe(2);
    expect(classRes.body.total).toBe(2);

    const schoolRes = await adminA.post('/id-cards/cards/generate').send({
      scope: 'SCHOOL',
    });
    expect(schoolRes.status).toBe(201);
    expect(schoolRes.body.created).toBe(1);
    expect(schoolRes.body.total).toBe(4);

    const repeatSchool = await adminA.post('/id-cards/cards/generate').send({
      scope: 'SCHOOL',
    });
    expect(repeatSchool.status).toBe(201);
    expect(repeatSchool.body.created).toBe(0);
    expect(repeatSchool.body.total).toBe(4);

    const listRes = await adminA.get(
      `/id-cards/cards?academicYearId=${yearA.id}`,
    );
    expect(listRes.status).toBe(200);
    expect(listRes.body.cards).toHaveLength(4);
    expect(listRes.body.totals).toEqual({
      total: 4,
      active: 4,
      expired: 0,
      revoked: 0,
    });
    expect(listRes.body.template.orientation).toBe('PORTRAIT');
    expect(listRes.body.template.theme).toBe('FOREST');

    const cardNumbers = listRes.body.cards.map((c: any) => c.cardNumber);
    expect(new Set(cardNumbers).size).toBe(4);
    for (const card of listRes.body.cards) {
      expect(card.cardNumber).toMatch(/^ID-2025-2026-\d{4}$/);
      expect(card.verificationToken).toMatch(/^[0-9a-f]{48}$/);
      expect(card.verifyUrl).toMatch(
        new RegExp(`/verify/student-card/${card.verificationToken}$`),
      );
      expect(card.status).toBe('ACTIVE');
      expect(card.reprintCount).toBe(0);
      expect(card.student.photoUrl).toBe(DATA_PNG);
    }

    const amaCard = listRes.body.cards.find(
      (c: any) => c.student.id === ama.student.id,
    );
    const kofiCard = listRes.body.cards.find(
      (c: any) => c.student.id === kofi.student.id,
    );
    const kwekuCard = listRes.body.cards.find(
      (c: any) => c.student.id === kweku.student.id,
    );
    expect(amaCard).toBeTruthy();
    expect(kofiCard).toBeTruthy();
    expect(kwekuCard).toBeTruthy();
    expect(amaCard.enrollment).toMatchObject({
      classId: classA.id,
      className: 'JHS 1 Gold',
      sectionId: state.academic.secA.id,
      sectionName: 'Gold',
    });
    expect(amaCard.student).toMatchObject({
      firstName: 'Ama',
      lastName: 'Serwaa',
      fullName: 'Ama Serwaa',
      studentNumber: ama.student.studentNumber,
    });
    expect(kwekuCard.enrollment).toMatchObject({
      classId: classOther.id,
      className: 'JHS 2 Navy',
      sectionId: state.academic.secOther.id,
      sectionName: 'Navy',
    });

    state.idCards = { amaCard, kofiCard, kwekuCard };

    const searchRes = await adminA.get(
      `/id-cards/cards?academicYearId=${yearA.id}&search=Ama`,
    );
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.cards).toHaveLength(1);
    expect(searchRes.body.cards[0].student.id).toBe(ama.student.id);

    const classFilter = await adminA.get(
      `/id-cards/cards?academicYearId=${yearA.id}&classId=${classA.id}`,
    );
    expect(classFilter.status).toBe(200);
    expect(classFilter.body.cards).toHaveLength(2);
    expect(
      classFilter.body.cards.map((c: any) => c.student.id).sort(),
    ).toEqual([ama.student.id, kofi.student.id].sort());
  });

  it('9. customizes ID cards, reprints with a rotated verification token, revokes, and verifies publicly without exposing confidential data', async () => {
    const { adminA } = state.clients;
    const { amaCard, kofiCard } = state.idCards;

    const templateRes = await adminA.patch('/id-cards/template').send({
      orientation: 'LANDSCAPE',
      theme: 'OCEAN',
      signatoryName: 'Dr. Ama Mensah',
      expiryEnabled: true,
      expiryMonths: 24,
      backNote: 'Property of Achimota Heights Academy',
    });
    expect(templateRes.status).toBe(200);
    expect(templateRes.body).toMatchObject({
      orientation: 'LANDSCAPE',
      theme: 'OCEAN',
      signatoryName: 'Dr. Ama Mensah',
      expiryEnabled: true,
      expiryMonths: 24,
      backNote: 'Property of Achimota Heights Academy',
    });

    const oldToken = amaCard.verificationToken;
    const reprintRes = await adminA
      .post(`/id-cards/cards/${amaCard.id}/reprint`)
      .send({ reason: 'Water damage on the card' });
    expect(reprintRes.status).toBe(201);
    expect(reprintRes.body.reprintCount).toBe(1);
    expect(reprintRes.body.status).toBe('ACTIVE');
    expect(reprintRes.body.lastReprintReason).toBe('Water damage on the card');
    expect(reprintRes.body.verificationToken).toMatch(/^[0-9a-f]{48}$/);
    expect(reprintRes.body.verificationToken).not.toBe(oldToken);
    expect(reprintRes.body.verifyUrl).toMatch(
      new RegExp(`/verify/student-card/${reprintRes.body.verificationToken}$`),
    );
    expect(reprintRes.body.issueDate).toBeTruthy();
    expect(reprintRes.body.expiryDate).toBeTruthy();
    expect(new Date(reprintRes.body.expiryDate).getTime()).toBeGreaterThan(
      Date.now() + 700 * 24 * 60 * 60 * 1000,
    );

    const reprints = await prisma.studentIdCardReprint.findMany({
      where: { cardId: amaCard.id },
    });
    expect(reprints).toHaveLength(1);
    expect(reprints[0]).toMatchObject({
      schoolId: state.schoolA.id,
      reason: 'Water damage on the card',
      requestedById: state.users.adminA.id,
    });

    const storedCard = await prisma.studentIdCard.findUnique({
      where: { id: amaCard.id },
    });
    expect((storedCard.templateSnapshot as any).orientation).toBe('LANDSCAPE');
    expect((storedCard.templateSnapshot as any).theme).toBe('OCEAN');

    const oldVerify = await request(app.getHttpServer()).get(
      `/public/id-cards/verify/${oldToken}`,
    );
    expect(oldVerify.status).toBe(404);

    const newVerify = await request(app.getHttpServer()).get(
      `/public/id-cards/verify/${reprintRes.body.verificationToken}`,
    );
    expect(newVerify.status).toBe(200);
    expect(newVerify.body.verified).toBe(true);
    expect(newVerify.body.reason).toBeNull();
    expect(newVerify.body.card).toMatchObject({
      cardNumber: amaCard.cardNumber,
      status: 'ACTIVE',
      academicYear: '2025/2026 Academic Year',
    });
    expect(Object.keys(newVerify.body).sort()).toEqual([
      'card',
      'reason',
      'school',
      'student',
      'verified',
    ]);
    expect(Object.keys(newVerify.body.student).sort()).toEqual([
      'academicYear',
      'className',
      'fullName',
      'gender',
      'photoUrl',
      'sectionName',
      'studentNumber',
    ]);
    expect(newVerify.body.student).toEqual({
      fullName: 'Ama Serwaa',
      studentNumber: state.students.ama.student.studentNumber,
      className: 'JHS 1 Gold',
      sectionName: 'Gold',
      photoUrl: DATA_PNG,
      gender: state.students.ama.student.gender,
      academicYear: '2025/2026 Academic Year',
    });
    expect(newVerify.body.school).toEqual({
      id: state.schoolA.id,
      name: state.schoolA.name,
      logo: DATA_PNG,
      logoAssetId: null,
      address: state.schoolA.address,
      phone: state.schoolA.phone,
      email: state.schoolA.email,
      motto: 'Knowledge is Power',
    });

    const shortReason = await adminA
      .post(`/id-cards/cards/${amaCard.id}/reprint`)
      .send({ reason: 'x' });
    expect(shortReason.status).toBe(400);

    const revokeRes = await adminA
      .patch(`/id-cards/cards/${kofiCard.id}/revoke`)
      .send({ reason: 'Reported lost' });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.status).toBe('REVOKED');

    const revokedVerify = await request(app.getHttpServer()).get(
      `/public/id-cards/verify/${kofiCard.verificationToken}`,
    );
    expect(revokedVerify.status).toBe(200);
    expect(revokedVerify.body.verified).toBe(false);
    expect(revokedVerify.body.reason).toMatch(/revoked/i);
    expect(revokedVerify.body.card.status).toBe('REVOKED');

    const auditActions = (
      await prisma.auditLog.findMany({
        where: { schoolId: state.schoolA.id },
        select: { action: true },
      })
    ).map((a) => a.action);
    expect(auditActions).toEqual(
      expect.arrayContaining([
        'ID_CARDS_GENERATED',
        'ID_CARD_TEMPLATE_UPDATED',
        'ID_CARD_REPRINTED',
        'ID_CARD_REVOKED',
      ]),
    );
  });

  it('10. keeps ID card numbering, templates, cards and public verification isolated per school', async () => {
    const { adminA, adminB } = state.clients;
    const { yearA, yearB } = {
      yearA: state.academic.yearA,
      yearB: state.schoolBData.yearB,
    };
    const { amaCard, kofiCard } = state.idCards;
    const { yaw } = state.students;

    expect(
      await prisma.studentIdCard.count({ where: { schoolId: state.schoolB.id } }),
    ).toBe(0);

    const generateB = await adminB
      .post('/id-cards/cards/generate')
      .send({ scope: 'SCHOOL' });
    expect(generateB.status).toBe(201);
    expect(generateB.body.created).toBe(1);
    expect(generateB.body.total).toBe(1);

    const listB = await adminB.get(
      `/id-cards/cards?academicYearId=${yearB.id}`,
    );
    expect(listB.status).toBe(200);
    expect(listB.body.cards).toHaveLength(1);
    expect(listB.body.cards[0].student.id).toBe(yaw.student.id);
    expect(listB.body.cards[0].cardNumber).toBe('ID-2025-2026-0001');
    expect(listB.body.template.orientation).toBe('PORTRAIT');
    const yawCard = listB.body.cards[0];

    const crossYearList = await adminB.get(
      `/id-cards/cards?academicYearId=${yearA.id}`,
    );
    expect(crossYearList.status).toBe(404);

    const crossReprint = await adminB
      .post(`/id-cards/cards/${amaCard.id}/reprint`)
      .send({ reason: 'Cross-school reprint test' });
    expect(crossReprint.status).toBe(404);

    const crossRevoke = await adminB
      .patch(`/id-cards/cards/${kofiCard.id}/revoke`)
      .send({ reason: 'Cross-school revoke test' });
    expect(crossRevoke.status).toBe(404);

    const crossPdf = await adminB.get(`/id-cards/cards/${amaCard.id}/pdf`);
    expect(crossPdf.status).toBe(404);

    const templateB = await adminB.patch('/id-cards/template').send({
      orientation: 'PORTRAIT',
      theme: 'ROYAL',
      signatoryName: 'B Head',
    });
    expect(templateB.status).toBe(200);

    const templateA = await adminA.get('/id-cards/template');
    expect(templateA.status).toBe(200);
    expect(templateA.body).toMatchObject({
      orientation: 'LANDSCAPE',
      theme: 'OCEAN',
      signatoryName: 'Dr. Ama Mensah',
    });

    const listA = await adminA.get(
      `/id-cards/cards?academicYearId=${yearA.id}`,
    );
    expect(listA.status).toBe(200);
    expect(listA.body.cards).toHaveLength(4);
    expect(
      listA.body.cards.some((c: any) => c.student.id === yaw.student.id),
    ).toBe(false);

    const verifyB = await request(app.getHttpServer()).get(
      `/public/id-cards/verify/${yawCard.verificationToken}`,
    );
    expect(verifyB.status).toBe(200);
    expect(verifyB.body.verified).toBe(true);
    expect(verifyB.body.school.id).toBe(state.schoolB.id);
    expect(verifyB.body.school.name).toBe(state.schoolB.name);
    expect(verifyB.body.student).toEqual({
      fullName: 'Yaw Adjei',
      studentNumber: yaw.student.studentNumber,
      className: 'Basic 1',
      sectionName: 'Blue',
      photoUrl: DATA_PNG,
      gender: null,
      academicYear: '2025/2026 Academic Year',
    });
    expect(Object.keys(verifyB.body.student).sort()).toEqual([
      'academicYear',
      'className',
      'fullName',
      'gender',
      'photoUrl',
      'sectionName',
      'studentNumber',
    ]);

    const auditActions = (
      await prisma.auditLog.findMany({
        where: { schoolId: state.schoolA.id },
        select: { action: true },
      })
    ).map((a) => a.action);
    expect(auditActions).toEqual(
      expect.arrayContaining([
        'TEACHER_CREATED',
        'TEACHER_UPDATED',
        'GUARDIAN_CREATED',
        'GUARDIAN_LINKED',
        'TEACHER_TASK_CREATED',
        'TEACHER_TASK_UPDATED',
        'ASSESSMENT_CREATED',
        'SCORES_BULK_ENTERED',
        'ASSESSMENT_SUBMITTED',
        'ASSESSMENT_REVIEW_STARTED',
        'ASSESSMENT_APPROVED',
        'ASSESSMENT_PUBLISHED',
        'RESULTS_SUBMITTED',
        'RESULTS_UNDER_REVIEW',
        'RESULTS_APPROVED',
        'RESULTS_PUBLISHED',
        'REPORT_CARD_TEMPLATE_UPDATED',
        'REPORT_CARDS_GENERATED',
        'REPORT_CARD_UPDATED',
        'REPORT_CARDS_PUBLISHED',
        'REPORT_CARD_LOCKED',
        'ID_CARDS_GENERATED',
        'ID_CARD_TEMPLATE_UPDATED',
        'ID_CARD_REPRINTED',
        'ID_CARD_REVOKED',
      ]),
    );
  });

  it('11. hardens CA/result/report-card workflows: creation status, year/term scope, section isolation, absent CA resolution and remark scope', async () => {
    const { adminA, teacherA1, teacherA2 } = state.clients;
    const { yearA, termA, classA, classOther, secA, secOther, mathA, quizTypeA } = state.academic;
    const { ama, kofi, kweku } = state.students;
    const { schoolA } = state;

    // A second term in the same year and a separate academic year let us prove
    // that teacher assignments are enforced per year/term, not just per section.
    const termA2 = await prisma.term.create({
      data: {
        academicYearId: yearA.id,
        name: 'Term 2',
        code: 'T2',
        sequence: 2,
        startDate: new Date('2026-01-10'),
        endDate: new Date('2026-04-05'),
        status: 'ACTIVE',
      },
    });
    const yearA2 = await prisma.academicYear.create({
      data: {
        schoolId: schoolA.id,
        name: '2026/2027 Academic Year',
        code: `2026-2027-${stamp7}`,
        startDate: new Date('2026-09-01'),
        endDate: new Date('2027-07-31'),
        isCurrent: false,
        status: 'ACTIVE',
      },
    });

    const baseAssessment = {
      academicYearId: yearA.id,
      termId: termA.id,
      assessmentTypeId: quizTypeA.id,
      classId: classA.id,
      sectionId: secA.id,
      subjectId: mathA.id,
      totalMarks: 20,
    };

    // Teachers cannot create an assessment already in an approved/published
    // workflow state, and managers cannot skip straight to published either.
    const teacherApproved = await teacherA1.post('/assessments').send({
      ...baseAssessment,
      name: 'Status Bypass By Teacher',
      code: `SB-T-${unique}`,
      status: 'APPROVED',
    });
    expect(teacherApproved.status).toBe(403);

    const adminPublished = await adminA.post('/assessments').send({
      ...baseAssessment,
      name: 'Status Bypass By Admin',
      code: `SB-A-${unique}`,
      status: 'PUBLISHED',
    });
    expect(adminPublished.status).toBe(400);

    const adminOpen = await adminA.post('/assessments').send({
      ...baseAssessment,
      name: 'Open Assessment',
      code: `SB-O-${unique}`,
      status: 'OPEN',
    });
    expect(adminOpen.status).toBe(201);
    expect(adminOpen.body.status).toBe('OPEN');

    // Teacher assignment for yearA/termA only: other terms and years are out of scope.
    const teacherOtherTerm = await teacherA1.post('/assessments').send({
      ...baseAssessment,
      termId: termA2.id,
      name: 'Other Term Assessment',
      code: `OT-T-${unique}`,
    });
    expect(teacherOtherTerm.status).toBe(403);

    const teacherOtherYear = await teacherA1.post('/assessments').send({
      ...baseAssessment,
      academicYearId: yearA2.id,
      termId: undefined,
      name: 'Other Year Assessment',
      code: `OY-T-${unique}`,
    });
    expect(teacherOtherYear.status).toBe(403);

    // Scores entered through the API enforce the same year/term scope.
    const term2AssessmentForScope = await prisma.assessment.create({
      data: {
        schoolId: schoolA.id,
        academicYearId: yearA.id,
        termId: termA2.id,
        assessmentTypeId: quizTypeA.id,
        name: 'Term 2 Scope Check',
        code: `T2S-${unique}`,
        classId: classA.id,
        sectionId: secA.id,
        subjectId: mathA.id,
        totalMarks: 20,
        status: 'OPEN',
      },
    });
    const teacherOtherTermScores = await teacherA1
      .post(`/assessments/${term2AssessmentForScope.id}/bulk-mark`)
      .send({ scores: [{ studentId: ama.student.id, rawScore: 10 }] });
    expect(teacherOtherTermScores.status).toBe(403);

    // CA compilation: ABSENT/EXCUSED/EXEMPTED entries are explicitly resolved
    // (COMPLETE) but never counted as zero in the weighted CA percentage.
    // Use a dedicated subject so earlier published assessments in this shared
    // fixture don't leak into the compilation for this test.
    const caSubject = await prisma.subject.create({
      data: { schoolId: schoolA.id, name: `Science ${unique}`, code: `SCI-${stamp7}` },
    });
    await prisma.classSubject.create({
      data: { schoolId: schoolA.id, classId: classA.id, subjectId: caSubject.id },
    });
    await prisma.teacherAssignment.create({
      data: {
        teacherId: state.teachers.teacherA1.id,
        subjectId: caSubject.id,
        sectionId: secA.id,
        academicYearId: yearA.id,
        termId: termA.id,
        designation: 'SUBJECT_TEACHER',
        status: 'ACTIVE',
      },
    });
    const caAbsent = await prisma.assessment.create({
      data: {
        schoolId: schoolA.id,
        academicYearId: yearA.id,
        termId: termA.id,
        assessmentTypeId: quizTypeA.id,
        name: 'CA Absence Check',
        code: `CA-AB-${unique}`,
        classId: classA.id,
        sectionId: secA.id,
        subjectId: caSubject.id,
        totalMarks: 10,
        weight: 1,
        status: 'PUBLISHED',
        createdBy: state.users.adminA.id,
      },
    });
    const caNumeric = await prisma.assessment.create({
      data: {
        schoolId: schoolA.id,
        academicYearId: yearA.id,
        termId: termA.id,
        assessmentTypeId: quizTypeA.id,
        name: 'CA Numeric Check',
        code: `CA-NM-${unique}`,
        classId: classA.id,
        sectionId: secA.id,
        subjectId: caSubject.id,
        totalMarks: 20,
        weight: 1,
        status: 'PUBLISHED',
        createdBy: state.users.adminA.id,
      },
    });
    await prisma.studentAssessmentScore.createMany({
      data: [
        {
          schoolId: schoolA.id,
          assessmentId: caAbsent.id,
          studentId: ama.student.id,
          enrollmentId: ama.enrollment.id,
          rawScore: null,
          maximumScore: 10,
          percentage: null,
          status: 'ABSENT',
          enteredBy: state.users.teacherA1.id,
          enteredAt: new Date(),
        },
        {
          schoolId: schoolA.id,
          assessmentId: caNumeric.id,
          studentId: ama.student.id,
          enrollmentId: ama.enrollment.id,
          rawScore: 18,
          maximumScore: 20,
          percentage: 90,
          status: 'SUBMITTED',
          enteredBy: state.users.teacherA1.id,
          enteredAt: new Date(),
        },
        {
          schoolId: schoolA.id,
          assessmentId: caNumeric.id,
          studentId: kofi.student.id,
          enrollmentId: kofi.enrollment.id,
          rawScore: 14,
          maximumScore: 20,
          percentage: 70,
          status: 'SUBMITTED',
          enteredBy: state.users.teacherA1.id,
          enteredAt: new Date(),
        },
      ],
    });

    const caRes = await teacherA1.get(
      `/assessments/ca-compilation?academicYearId=${yearA.id}&termId=${termA.id}&classId=${classA.id}&sectionId=${secA.id}&subjectId=${caSubject.id}`,
    );
    expect(caRes.status).toBe(200);
    const amaCa = caRes.body.students.find((s: any) => s.studentId === ama.student.id);
    const kofiCa = caRes.body.students.find((s: any) => s.studentId === kofi.student.id);
    expect(amaCa.summary.completionStatus).toBe('COMPLETE');
    expect(amaCa.summary.completed).toBe(1);
    expect(amaCa.summary.absent).toBe(1);
    expect(amaCa.summary.missing).toBe(0);
    expect(amaCa.summary.caPercentage).toBe(90);
    expect(kofiCa.summary.completionStatus).toBe('INCOMPLETE');
    expect(kofiCa.summary.completed).toBe(1);
    expect(kofiCa.summary.missing).toBe(1);
    expect(kofiCa.summary.caPercentage).toBe(70);

    const caOtherTerm = await teacherA1.get(
      `/assessments/ca-compilation?academicYearId=${yearA.id}&termId=${termA2.id}&classId=${classA.id}&subjectId=${caSubject.id}`,
    );
    expect(caOtherTerm.status).toBe(403);
    const caOtherClass = await teacherA1.get(
      `/assessments/ca-compilation?academicYearId=${yearA.id}&termId=${termA.id}&classId=${classOther.id}&subjectId=${caSubject.id}`,
    );
    expect(caOtherClass.status).toBe(403);

    // Result calculation must only include assessments for the student's
    // section (plus class-wide assessments), never another section's papers.
    const secA2 = await prisma.section.create({
      data: { classId: classA.id, name: 'Silver', code: 'B' },
    });
    const makeTerm2Student = async (
      firstName: string,
      studentNumber: string,
      sectionId: string,
    ) => {
      const student = await prisma.student.create({
        data: {
          schoolId: schoolA.id,
          firstName,
          lastName: 'TermTwo',
          studentNumber,
          admissionDate: new Date('2024-09-01'),
          dateOfBirth: new Date('2013-06-11'),
          status: 'ACTIVE',
        },
      });
      const enrollment = await prisma.enrollment.create({
        data: {
          schoolId: schoolA.id,
          studentId: student.id,
          academicYearId: yearA.id,
          termId: termA2.id,
          classId: classA.id,
          sectionId,
          status: 'ACTIVE',
        },
      });
      return { student, enrollment };
    };
    const t2A = await makeTerm2Student('Adjoa', `STU-A5-${unique}`, secA.id);
    const abena = await makeTerm2Student('Abena', `STU-A6-${unique}`, secA2.id);

    const makePublished = async (
      code: string,
      sectionId: string | null,
      totalMarks: number,
    ) =>
      prisma.assessment.create({
        data: {
          schoolId: schoolA.id,
          academicYearId: yearA.id,
          termId: termA2.id,
          assessmentTypeId: quizTypeA.id,
          name: `Term 2 ${code}`,
          code,
          classId: classA.id,
          sectionId,
          subjectId: mathA.id,
          totalMarks,
          weight: 1,
          status: 'PUBLISHED',
          createdBy: state.users.adminA.id,
        },
      });

    const secAPaper = await makePublished(`T2-SA-${unique}`, secA.id, 100);
    const secA2Paper = await makePublished(`T2-SB-${unique}`, secA2.id, 100);
    const wholeClassPaper = await makePublished(`T2-ALL-${unique}`, null, 100);

    const addScore = (
      assessmentId: string,
      studentId: string,
      enrollmentId: string,
      rawScore: number,
    ) =>
      prisma.studentAssessmentScore.create({
        data: {
          schoolId: schoolA.id,
          assessmentId,
          studentId,
          enrollmentId,
          rawScore,
          maximumScore: 100,
          percentage: rawScore,
          status: 'SUBMITTED',
          enteredBy: state.users.adminA.id,
          enteredAt: new Date(),
        },
      });
    await addScore(secAPaper.id, t2A.student.id, t2A.enrollment.id, 80);
    await addScore(secA2Paper.id, abena.student.id, abena.enrollment.id, 100);
    await addScore(wholeClassPaper.id, t2A.student.id, t2A.enrollment.id, 50);
    await addScore(wholeClassPaper.id, abena.student.id, abena.enrollment.id, 50);

    const calcTerm2 = await adminA.post('/results/calculate').send({
      classId: classA.id,
      academicYearId: yearA.id,
      termId: termA2.id,
    });
    expect(calcTerm2.status).toBe(201);
    expect(calcTerm2.body.message).toMatch(/Results calculated for 2 students/);
    const t2AResult = await prisma.subjectResult.findFirst({
      where: {
        schoolId: schoolA.id,
        studentId: t2A.student.id,
        subjectId: mathA.id,
        academicYearId: yearA.id,
        termId: termA2.id,
      },
    });
    expect(t2AResult).toBeTruthy();
    expect(t2AResult!.percentage).toBeCloseTo(65, 2);
    const abenaTerm2Result = await prisma.subjectResult.findFirst({
      where: {
        schoolId: schoolA.id,
        studentId: abena.student.id,
        subjectId: mathA.id,
        academicYearId: yearA.id,
        termId: termA2.id,
      },
    });
    expect(abenaTerm2Result).toBeTruthy();
    expect(abenaTerm2Result!.percentage).toBeCloseTo(75, 2);
    expect(t2AResult!.sectionId).toBe(secA.id);
    expect(abenaTerm2Result!.sectionId).toBe(secA2.id);

    // Teachers can only submit results for their assigned classes/periods.
    const teacherSubmitOtherClass = await teacherA1.post('/results/workflow/submit').send({
      classId: classOther.id,
      academicYearId: yearA.id,
      termId: termA.id,
    });
    expect(teacherSubmitOtherClass.status).toBe(403);
    const teacherSubmitOtherTerm = await teacherA1.post('/results/workflow/submit').send({
      classId: classA.id,
      academicYearId: yearA.id,
      termId: termA2.id,
    });
    expect(teacherSubmitOtherTerm.status).toBe(403);
    const teacherSubmitOtherYear = await teacherA1.post('/results/workflow/submit').send({
      classId: classA.id,
      academicYearId: yearA2.id,
      termId: termA.id,
    });
    expect(teacherSubmitOtherYear.status).toBe(403);
    const teacherSubmitOwn = await teacherA1.post('/results/workflow/submit').send({
      classId: classA.id,
      academicYearId: yearA.id,
      termId: termA.id,
    });
    expect(teacherSubmitOwn.status).toBe(201);

    // Report card remarks and edits follow the same class/subject/year/term scope.
    const amaTerm2Card = await prisma.reportCard.create({
      data: {
        schoolId: schoolA.id,
        studentId: ama.student.id,
        academicYearId: yearA.id,
        termId: termA2.id,
        classId: classA.id,
        status: 'GENERATED',
      },
    });
    const teacherOtherTermCardEdit = await teacherA1
      .patch(`/results/report-cards/${amaTerm2Card.id}`)
      .send({ teacherComment: 'Out of term remark' });
    expect(teacherOtherTermCardEdit.status).toBe(403);
    const adminCardEdit = await adminA
      .patch(`/results/report-cards/${amaTerm2Card.id}`)
      .send({ teacherComment: 'Approved by admin' });
    expect(adminCardEdit.status).toBe(200);

    const kwekuCard = await prisma.reportCard.create({
      data: {
        schoolId: schoolA.id,
        studentId: kweku.student.id,
        academicYearId: yearA.id,
        termId: termA.id,
        classId: classOther.id,
        status: 'GENERATED',
        subjectSnapshots: {
          create: [
            {
              subjectId: mathA.id,
              score: 80,
              totalScore: 80,
              grade: 'A',
              gradePoint: 4,
            },
          ],
        },
      },
    });
    const teacherWrongClassCard = await teacherA1
      .patch(`/results/report-cards/${kwekuCard.id}`)
      .send({
        subjectRemarks: [{ subjectId: mathA.id, teacherComment: 'Should not apply' }],
      });
    expect(teacherWrongClassCard.status).toBe(403);

    const teacherOwnCard = await teacherA2
      .patch(`/results/report-cards/${kwekuCard.id}`)
      .send({
        subjectRemarks: [{ subjectId: mathA.id, teacherComment: 'Good progress' }],
      });
    expect(teacherOwnCard.status).toBe(200);
    expect(teacherOwnCard.body.subjectSnapshots[0].teacherComment).toBe('Good progress');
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
      const userIds = [
        state.users?.adminA?.id,
        state.users?.teacherA1?.id,
        state.users?.teacherA2?.id,
        state.users?.adminB?.id,
      ].filter(Boolean);
      const teacherIdsFromDb = await prisma.teacher
        .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
        .catch(() => [] as any[]);
      const teacherIds = [
        state.teachers?.teacherA1?.id,
        state.teachers?.teacherA2?.id,
        ...teacherIdsFromDb.map((t) => t.id),
      ].filter(Boolean);
      const classIds = (
        await prisma.class
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((c) => c.id);
      const yearIds = (
        await prisma.academicYear
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((y) => y.id);
      const scaleIds = (
        await prisma.gradingScale
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((s) => s.id);
      const reportCardIds = (
        await prisma.reportCard
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((r) => r.id);
      const studentIds = (
        await prisma.student
          .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
          .catch(() => [] as any[])
      ).map((s) => s.id);
      const guardianIds = state.guardianIds || [];

      await safe('reportCardSubjectSnapshot', () =>
        prisma.reportCardSubjectResultSnapshot.deleteMany({
          where: { reportCardId: { in: reportCardIds } },
        }),
      );
      await safe('studentIdCardReprint', () =>
        prisma.studentIdCardReprint.deleteMany({
          where: { schoolId: { in: schoolIds } },
        }),
      );
      await safe('studentIdCard', () =>
        prisma.studentIdCard.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('reportCardTemplate', () =>
        prisma.reportCardTemplate.deleteMany({
          where: { schoolId: { in: schoolIds } },
        }),
      );
      await safe('studentIdCardTemplate', () =>
        prisma.studentIdCardTemplate.deleteMany({
          where: { schoolId: { in: schoolIds } },
        }),
      );
      await safe('reportCard', () =>
        prisma.reportCard.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('invoice', () =>
        prisma.invoice.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('overallResult', () =>
        prisma.overallResult.deleteMany({
          where: { schoolId: { in: schoolIds } },
        }),
      );
      await safe('subjectResult', () =>
        prisma.subjectResult.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('studentAssessmentScore', () =>
        prisma.studentAssessmentScore.deleteMany({
          where: { schoolId: { in: schoolIds } },
        }),
      );
      await safe('assessment', () =>
        prisma.assessment.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('assessmentType', () =>
        prisma.assessmentType.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('studentAttendance', () =>
        prisma.studentAttendance.deleteMany({
          where: { schoolId: { in: schoolIds } },
        }),
      );
      await safe('attendanceSession', () =>
        prisma.attendanceSession.deleteMany({
          where: { schoolId: { in: schoolIds } },
        }),
      );
      await safe('teacherTask', () =>
        prisma.teacherTask.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('teacherAssignment', () =>
        prisma.teacherAssignment.deleteMany({
          where: { teacherId: { in: teacherIds } },
        }),
      );
      await safe('classSubject', () =>
        prisma.classSubject.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('studentGuardian', () =>
        prisma.studentGuardian.deleteMany({
          where: {
            OR: [
              { studentId: { in: studentIds } },
              { guardianId: { in: guardianIds } },
            ],
          },
        }),
      );
      await safe('enrollment', () =>
        prisma.enrollment.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('student', () =>
        prisma.student.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('guardian', () =>
        prisma.guardian.deleteMany({ where: { id: { in: guardianIds } } }),
      );
      await safe('teacher', () =>
        prisma.teacher.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('section', () =>
        prisma.section.deleteMany({ where: { classId: { in: classIds } } }),
      );
      await safe('subject', () =>
        prisma.subject.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('class', () =>
        prisma.class.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('gradeBand', () =>
        prisma.gradeBand.deleteMany({
          where: { gradingScaleId: { in: scaleIds } },
        }),
      );
      await safe('gradingScale', () =>
        prisma.gradingScale.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('term', () =>
        prisma.term.deleteMany({ where: { academicYearId: { in: yearIds } } }),
      );
      await safe('academicYear', () =>
        prisma.academicYear.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('invitation', () =>
        prisma.invitation.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('notification', () =>
        prisma.notification.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('outboxEvent', () =>
        prisma.outboxEvent.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('auditLog', () =>
        prisma.auditLog.deleteMany({
          where: {
            OR: [{ schoolId: { in: schoolIds } }, { userId: { in: userIds } }],
          },
        }),
      );
      await safe('securityEvent', () =>
        prisma.securityEvent.deleteMany({
          where: {
            OR: [{ schoolId: { in: schoolIds } }, { userId: { in: userIds } }],
          },
        }),
      );
      await safe('emailVerificationToken', () =>
        prisma.emailVerificationToken.deleteMany({
          where: { userId: { in: userIds } },
        }),
      );
      await safe('passwordResetToken', () =>
        prisma.passwordResetToken.deleteMany({ where: { userId: { in: userIds } } }),
      );
      await safe('userDevice', () =>
        prisma.userDevice.deleteMany({ where: { userId: { in: userIds } } }),
      );
      await safe('userSession', () =>
        prisma.userSession.deleteMany({
          where: {
            OR: [{ userId: { in: userIds } }, { schoolId: { in: schoolIds } }],
          },
        }),
      );
      await safe('userRole', () =>
        prisma.userRole.deleteMany({
          where: {
            OR: [{ userId: { in: userIds } }, { schoolId: { in: schoolIds } }],
          },
        }),
      );
      await safe('schoolMembership', () =>
        prisma.schoolMembership.deleteMany({
          where: {
            OR: [{ userId: { in: userIds } }, { schoolId: { in: schoolIds } }],
          },
        }),
      );
      await safe('role', () =>
        prisma.role.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('schoolSetting', () =>
        prisma.schoolSetting.deleteMany({ where: { schoolId: { in: schoolIds } } }),
      );
      await safe('user', () =>
        prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      );
      await safe('school', () =>
        prisma.school.deleteMany({ where: { id: { in: schoolIds } } }),
      );
    }
    jest.restoreAllMocks();
    await app.close();
  });
});
