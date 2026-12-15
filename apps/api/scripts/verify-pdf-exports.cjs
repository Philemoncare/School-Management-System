/* Standalone PDF endpoint verification. Run from apps/api:
 * node -r ts-node/register/transpile-only scripts/verify-pdf-exports.cjs
 * Jest's CJS VM cannot load pdfkit/fontkit, so this runs outside Jest.
 */
require('reflect-metadata');
require('../src/env-bootstrap');

const NodeModule = require('module');
const { Inject } = require('@nestjs/common');

class FakeQueue {
  add = async () => ({ id: 'mock-job' });
  upsertJobScheduler = async () => ({ id: 'mock-scheduler' });
  getJob = async () => null;
  getJobs = async () => [];
  remove = async () => undefined;
  on = () => undefined;
  off = () => undefined;
  once = () => undefined;
  removeListener = () => undefined;
  waitUntilReady = async () => undefined;
  getClient = async () => ({ closing: false, quit: async () => undefined });
  close = async () => undefined;
  drain = async () => undefined;
}
class BullRootModule {}
class BullQueueModule {}
const queueToken = (name) => `BullQueue_${name}`;
const bullStub = {
  InjectQueue: (name) => Inject(queueToken(name)),
  getQueueToken: queueToken,
  BullModule: {
    forRoot: () => ({ module: BullRootModule, global: true }),
    forRootAsync: () => ({ module: BullRootModule, global: true }),
    registerQueue: (options) => {
      const entries = Array.isArray(options) ? options : [options];
      const names = entries.map((entry) => entry.name);
      return {
        module: BullQueueModule,
        providers: names.map((name) => ({
          provide: queueToken(name),
          useValue: new FakeQueue(),
        })),
        exports: names.map((name) => queueToken(name)),
      };
    },
  },
  Processor: () => () => undefined,
  WorkerHost: class WorkerHost {
    async process() {
      return undefined;
    }
  },
};
const originalLoad = NodeModule._load;
NodeModule._load = function (request, parent, isMain) {
  if (request === '@nestjs/bullmq') return bullStub;
  return originalLoad.apply(this, arguments);
};

const supertestModule = require('supertest');
const request = supertestModule.default || supertestModule;
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const { JwtService } = require('@nestjs/jwt');
const { AppModule } = require('../src/app.module');
const { PrismaService } = require('../src/prisma/prisma.service');
const { EmailProvider } = require('../src/communication/providers/email.provider');

const DATA_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function collectBinary(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => {
    const buffer = Buffer.concat(chunks);
    res.body = buffer;
    callback(null, buffer);
  });
}

function assertPdf(label, res, expectedFilenamePart) {
  const rawBody = Buffer.isBuffer(res.body)
    ? res.body
    : typeof res.body === 'string'
      ? Buffer.from(res.body)
      : Buffer.from(JSON.stringify(res.body || {}));
  if (res.status !== 200) {
    throw new Error(
      `${label}: expected HTTP 200, got ${res.status}: ${rawBody.toString('utf8').slice(0, 400)}`,
    );
  }
  const contentType = String(res.headers['content-type'] || '');
  if (!contentType.toLowerCase().includes('application/pdf')) {
    throw new Error(`${label}: unexpected content-type "${contentType}"`);
  }
  const disposition = String(res.headers['content-disposition'] || '');
  if (!/^attachment; filename=".+\.pdf"$/.test(disposition)) {
    throw new Error(`${label}: unexpected content-disposition "${disposition}"`);
  }
  if (expectedFilenamePart && !disposition.includes(expectedFilenamePart)) {
    throw new Error(
      `${label}: filename "${disposition}" did not include "${expectedFilenamePart}"`,
    );
  }
  if (rawBody.length < 1000) {
    throw new Error(`${label}: PDF response was only ${rawBody.length} bytes`);
  }
  if (rawBody.slice(0, 5).toString('latin1') !== '%PDF-') {
    throw new Error(`${label}: response does not start with %PDF-`);
  }
  const text = rawBody.toString('latin1');
  if (!text.slice(-2048).includes('%%EOF')) {
    throw new Error(`${label}: PDF response is missing %%EOF marker`);
  }
  const pages = (text.match(/\/Type\s*\/Page\b/g) || []).length;
  if (pages < 1) {
    throw new Error(`${label}: PDF has no page objects`);
  }
  console.log(
    `PASS ${label}: ${rawBody.length} bytes, pages=${pages}, content-type=${contentType}, disposition=${disposition}`,
  );
  return { buffer: rawBody, pages, disposition };
}

(async () => {
  const emailProviderMock = {
    send: async () => ({ success: true, reference: 'test-email' }),
  };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EmailProvider)
    .useValue(emailProviderMock)
    .compile();

  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();

  const prisma = app.get(PrismaService);
  const jwt = app.get(JwtService);
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let school;
  const state = {};

  try {
    school = await prisma.school.create({
      data: {
        name: `PDF Verification Academy ${unique}`,
        code: `PDF-${unique}`,
        slug: `pdf-${unique}`,
        logo: DATA_PNG,
        address: '1 Verification Avenue, Accra',
        phone: '+233302333333',
        email: `pdf.${unique}@school.test`,
        motto: 'Learn and Grow',
        principalName: 'Dr. Pdf Principal',
        signatureUrl: DATA_PNG,
        stampUrl: DATA_PNG,
        currency: 'GHS',
        status: 'ACTIVE',
      },
    });
    state.school = school;

    const role = await prisma.role.create({
      data: { name: 'SCHOOL_ADMIN', schoolId: school.id, isSystem: true },
    });
    const user = await prisma.user.create({
      data: {
        email: `pdf.admin.${unique}@school.test`,
        passwordHash: 'not-used-for-pdf-script',
        firstName: 'Pdf',
        lastName: 'Admin',
        accountState: 'ACTIVE',
        emailVerified: new Date(),
        memberships: { create: { schoolId: school.id, status: 'ACTIVE' } },
      },
    });
    state.user = user;
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id, schoolId: school.id },
    });
    const session = await prisma.userSession.create({
      data: {
        userId: user.id,
        schoolId: school.id,
        tokenHash: `pdf-session-${unique}`,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    const token = jwt.sign({
      sub: user.id,
      email: user.email,
      sid: session.id,
      roles: ['SCHOOL_ADMIN'],
    });

    const year = await prisma.academicYear.create({
      data: {
        schoolId: school.id,
        name: '2025/2026 Academic Year',
        code: '2025-2026',
        startDate: new Date('2025-09-01'),
        endDate: new Date('2026-07-31'),
        isCurrent: true,
        status: 'ACTIVE',
      },
    });
    const term = await prisma.term.create({
      data: {
        academicYearId: year.id,
        name: 'Term 1',
        code: 'T1',
        sequence: 1,
        startDate: new Date('2025-09-10'),
        endDate: new Date('2025-12-15'),
        status: 'ACTIVE',
      },
    });
    const classA = await prisma.class.create({
      data: { schoolId: school.id, name: 'JHS 1 Gold', code: 'JHS1', level: 1 },
    });
    const section = await prisma.section.create({
      data: { classId: classA.id, name: 'Gold', code: 'A' },
    });
    const subject = await prisma.subject.create({
      data: { schoolId: school.id, name: 'Mathematics', code: 'MATH' },
    });
    await prisma.classSubject.create({
      data: { schoolId: school.id, classId: classA.id, subjectId: subject.id },
    });
    await prisma.gradingScale.create({
      data: {
        schoolId: school.id,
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
    const quizType = await prisma.assessmentType.create({
      data: {
        schoolId: school.id,
        name: 'Class Quiz',
        code: 'QUIZ',
        category: 'QUIZ',
        isActive: true,
      },
    });
    const examType = await prisma.assessmentType.create({
      data: {
        schoolId: school.id,
        name: 'Final Examination',
        code: 'EXAM',
        category: 'FINAL_EXAM',
        isActive: true,
      },
    });

    const makeStudent = async (firstName, lastName, studentNumber) => {
      const student = await prisma.student.create({
        data: {
          schoolId: school.id,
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
          schoolId: school.id,
          studentId: student.id,
          academicYearId: year.id,
          termId: term.id,
          classId: classA.id,
          sectionId: section.id,
          status: 'ACTIVE',
        },
      });
      return { student, enrollment };
    };
    const ama = await makeStudent('Ama', 'Serwaa', `PDF-A1-${unique}`);
    const kofi = await makeStudent('Kofi', 'Boateng', `PDF-A2-${unique}`);

    const quiz = await prisma.assessment.create({
      data: {
        schoolId: school.id,
        academicYearId: year.id,
        termId: term.id,
        assessmentTypeId: quizType.id,
        name: 'Mathematics Class Exercise',
        code: `QZ-${unique}`,
        classId: classA.id,
        sectionId: section.id,
        subjectId: subject.id,
        totalMarks: 20,
        weight: 0.4,
        status: 'PUBLISHED',
        createdBy: user.id,
      },
    });
    const exam = await prisma.assessment.create({
      data: {
        schoolId: school.id,
        academicYearId: year.id,
        termId: term.id,
        assessmentTypeId: examType.id,
        name: 'Mathematics Final Examination',
        code: `EX-${unique}`,
        classId: classA.id,
        sectionId: section.id,
        subjectId: subject.id,
        totalMarks: 100,
        weight: 0.6,
        status: 'PUBLISHED',
        createdBy: user.id,
      },
    });
    await prisma.studentAssessmentScore.createMany({
      data: [
        { schoolId: school.id, assessmentId: quiz.id, studentId: ama.student.id, enrollmentId: ama.enrollment.id, rawScore: 18, maximumScore: 20, percentage: 90, status: 'SUBMITTED' },
        { schoolId: school.id, assessmentId: quiz.id, studentId: kofi.student.id, enrollmentId: kofi.enrollment.id, rawScore: 14, maximumScore: 20, percentage: 70, status: 'SUBMITTED' },
        { schoolId: school.id, assessmentId: exam.id, studentId: ama.student.id, enrollmentId: ama.enrollment.id, rawScore: 82, maximumScore: 100, percentage: 82, status: 'SUBMITTED' },
        { schoolId: school.id, assessmentId: exam.id, studentId: kofi.student.id, enrollmentId: kofi.enrollment.id, rawScore: 65, maximumScore: 100, percentage: 65, status: 'SUBMITTED' },
      ],
    });

    const session1 = await prisma.attendanceSession.create({
      data: {
        schoolId: school.id,
        academicYearId: year.id,
        termId: term.id,
        date: new Date('2026-02-02'),
        classId: classA.id,
        sectionId: section.id,
      },
    });
    const session2 = await prisma.attendanceSession.create({
      data: {
        schoolId: school.id,
        academicYearId: year.id,
        termId: term.id,
        date: new Date('2026-02-03'),
        classId: classA.id,
        sectionId: section.id,
      },
    });
    await prisma.studentAttendance.createMany({
      data: [
        { schoolId: school.id, attendanceSessionId: session1.id, studentId: ama.student.id, enrollmentId: ama.enrollment.id, status: 'PRESENT' },
        { schoolId: school.id, attendanceSessionId: session1.id, studentId: kofi.student.id, enrollmentId: kofi.enrollment.id, status: 'PRESENT' },
        { schoolId: school.id, attendanceSessionId: session2.id, studentId: ama.student.id, enrollmentId: ama.enrollment.id, status: 'PRESENT' },
        { schoolId: school.id, attendanceSessionId: session2.id, studentId: kofi.student.id, enrollmentId: kofi.enrollment.id, status: 'PRESENT' },
      ],
    });

    const server = app.getHttpServer();
    const adminJson = (method, path) =>
      request(server)[method](path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-school-id', school.id);
    const adminGetBinary = (path) =>
      request(server)
        .get(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-school-id', school.id)
        .buffer(true)
        .parse(collectBinary);

    const calc = await adminJson('post', '/results/calculate').send({
      classId: classA.id,
      academicYearId: year.id,
      termId: term.id,
    });
    if (calc.status !== 201) {
      throw new Error(`calculate failed (${calc.status}): ${JSON.stringify(calc.body)}`);
    }
    const publish = await adminJson('post', '/results/publish').send({
      classId: classA.id,
      academicYearId: year.id,
      termId: term.id,
    });
    if (publish.status !== 201) {
      throw new Error(`publish results failed (${publish.status}): ${JSON.stringify(publish.body)}`);
    }

    const templateRes = await adminJson('patch', '/results/report-cards/template').send({
      layout: 'MODERN',
      primaryColor: '#0F4C5C',
      accentColor: '#E36414',
      footerNote: 'PDF Verification Academy official report card',
      promotionThreshold: 70,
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
    });
    if (templateRes.status !== 200) {
      throw new Error(`report card template failed (${templateRes.status}): ${JSON.stringify(templateRes.body)}`);
    }

    const generateCards = await adminJson('post', '/results/report-cards/generate').send({
      classId: classA.id,
      academicYearId: year.id,
      termId: term.id,
    });
    if (generateCards.status !== 201 || generateCards.body.generated !== 2) {
      throw new Error(
        `report card generate failed (${generateCards.status}): ${JSON.stringify(generateCards.body)}`,
      );
    }
    const publishCards = await adminJson('patch', '/results/report-cards/publish').send({
      classId: classA.id,
      academicYearId: year.id,
      termId: term.id,
    });
    if (publishCards.status !== 200 || publishCards.body.published !== 2) {
      throw new Error(
        `report card publish failed (${publishCards.status}): ${JSON.stringify(publishCards.body)}`,
      );
    }

    const cardsRes = await adminJson('get', '/results/report-cards').query({
      classId: classA.id,
      academicYearId: year.id,
      termId: term.id,
    });
    if (cardsRes.status !== 200 || !Array.isArray(cardsRes.body) || cardsRes.body.length !== 2) {
      throw new Error(`report card list failed (${cardsRes.status}): ${JSON.stringify(cardsRes.body)}`);
    }
    const amaCard = cardsRes.body.find((c) => c.studentId === ama.student.id);
    if (!amaCard) throw new Error('Generated report card for Ama was not found');

    const singleReport = assertPdf(
      'report-card single PDF',
      await adminGetBinary(`/results/report-cards/${amaCard.id}/pdf`),
      'report-card-2025-2026-Ama_Serwaa.pdf',
    );
    const batchReports = assertPdf(
      'report-card batch PDF',
      await adminGetBinary('/results/report-cards/batch/pdf').query({
        classId: classA.id,
        academicYearId: year.id,
        termId: term.id,
      }),
      'report-cards-',
    );
    if (batchReports.pages < 2) {
      throw new Error(`report-card batch PDF expected at least 2 pages, got ${batchReports.pages}`);
    }

    const idGenerate = await adminJson('post', '/id-cards/cards/generate').send({
      scope: 'SCHOOL',
    });
    if (idGenerate.status !== 201 || idGenerate.body.created !== 2) {
      throw new Error(
        `ID card generate failed (${idGenerate.status}): ${JSON.stringify(idGenerate.body)}`,
      );
    }
    const idList = await adminJson('get', '/id-cards/cards').query({
      academicYearId: year.id,
    });
    if (idList.status !== 200 || idList.body.cards.length !== 2) {
      throw new Error(`ID card list failed (${idList.status}): ${JSON.stringify(idList.body)}`);
    }
    const amaIdCard = idList.body.cards.find((c) => c.student.id === ama.student.id);
    if (!amaIdCard) throw new Error('Generated ID card for Ama was not found');

    const singleId = assertPdf(
      'student ID card single PDF',
      await adminGetBinary(`/id-cards/cards/${amaIdCard.id}/pdf?side=both`),
      `id-card-${amaIdCard.cardNumber}.pdf`,
    );
    if (singleId.pages < 2) {
      throw new Error(`student ID card single PDF (both sides) expected 2 pages, got ${singleId.pages}`);
    }
    const batchIds = assertPdf(
      'student ID card batch PDF',
      await adminGetBinary(
        `/id-cards/cards/pdf?academicYearId=${encodeURIComponent(year.id)}&side=both&layout=sheet`,
      ),
      'student-id-cards-',
    );
    if (batchIds.buffer.length < singleId.buffer.length) {
      throw new Error('student ID card batch PDF should be larger than the single-card PDF');
    }
    if (batchReports.buffer.length <= singleReport.buffer.length) {
      throw new Error('report-card batch PDF should be larger than the single report card PDF');
    }

    console.log('All PDF endpoint verifications passed.');
  } finally {
    const safe = async (label, fn) => {
      try {
        await fn();
      } catch (error) {
        console.warn(`[pdf-cleanup] ${label}: ${error.message}`);
      }
    };
    if (school) {
      const schoolId = school.id;
      const userId = state.user?.id;
      const yearIds = (
        await prisma.academicYear
          .findMany({ where: { schoolId }, select: { id: true } })
          .catch(() => [])
      ).map((y) => y.id);
      const classIds = (
        await prisma.class
          .findMany({ where: { schoolId }, select: { id: true } })
          .catch(() => [])
      ).map((c) => c.id);
      const scaleIds = (
        await prisma.gradingScale
          .findMany({ where: { schoolId }, select: { id: true } })
          .catch(() => [])
      ).map((s) => s.id);
      const reportCardIds = (
        await prisma.reportCard
          .findMany({ where: { schoolId }, select: { id: true } })
          .catch(() => [])
      ).map((r) => r.id);

      await safe('reportCardSnapshot', () =>
        prisma.reportCardSubjectResultSnapshot.deleteMany({
          where: { reportCardId: { in: reportCardIds } },
        }),
      );
      await safe('reportCard', () => prisma.reportCard.deleteMany({ where: { schoolId } }));
      await safe('reportCardTemplate', () =>
        prisma.reportCardTemplate.deleteMany({ where: { schoolId } }),
      );
      await safe('idCardReprint', () =>
        prisma.studentIdCardReprint.deleteMany({ where: { schoolId } }),
      );
      await safe('idCard', () => prisma.studentIdCard.deleteMany({ where: { schoolId } }));
      await safe('idCardTemplate', () =>
        prisma.studentIdCardTemplate.deleteMany({ where: { schoolId } }),
      );
      await safe('overallResult', () =>
        prisma.overallResult.deleteMany({ where: { schoolId } }),
      );
      await safe('subjectResult', () =>
        prisma.subjectResult.deleteMany({ where: { schoolId } }),
      );
      await safe('scores', () =>
        prisma.studentAssessmentScore.deleteMany({ where: { schoolId } }),
      );
      await safe('assessment', () => prisma.assessment.deleteMany({ where: { schoolId } }));
      await safe('assessmentType', () =>
        prisma.assessmentType.deleteMany({ where: { schoolId } }),
      );
      await safe('attendance', () =>
        prisma.studentAttendance.deleteMany({ where: { schoolId } }),
      );
      await safe('attendanceSession', () =>
        prisma.attendanceSession.deleteMany({ where: { schoolId } }),
      );
      await safe('classSubject', () =>
        prisma.classSubject.deleteMany({ where: { schoolId } }),
      );
      await safe('enrollment', () => prisma.enrollment.deleteMany({ where: { schoolId } }));
      await safe('student', () => prisma.student.deleteMany({ where: { schoolId } }));
      await safe('section', () =>
        prisma.section.deleteMany({ where: { classId: { in: classIds } } }),
      );
      await safe('subject', () => prisma.subject.deleteMany({ where: { schoolId } }));
      await safe('class', () => prisma.class.deleteMany({ where: { schoolId } }));
      await safe('gradeBand', () =>
        prisma.gradeBand.deleteMany({ where: { gradingScaleId: { in: scaleIds } } }),
      );
      await safe('gradingScale', () =>
        prisma.gradingScale.deleteMany({ where: { schoolId } }),
      );
      await safe('term', () =>
        prisma.term.deleteMany({ where: { academicYearId: { in: yearIds } } }),
      );
      await safe('academicYear', () =>
        prisma.academicYear.deleteMany({ where: { schoolId } }),
      );
      await safe('outbox', () => prisma.outboxEvent.deleteMany({ where: { schoolId } }));
      await safe('audit', () => prisma.auditLog.deleteMany({ where: { schoolId } }));
      await safe('security', () => prisma.securityEvent.deleteMany({ where: { schoolId } }));
      await safe('session', () => prisma.userSession.deleteMany({ where: { schoolId } }));
      await safe('userRole', () => prisma.userRole.deleteMany({ where: { schoolId } }));
      await safe('membership', () =>
        prisma.schoolMembership.deleteMany({ where: { schoolId } }),
      );
      await safe('role', () => prisma.role.deleteMany({ where: { schoolId } }));
      await safe('user', () =>
        userId ? prisma.user.deleteMany({ where: { id: userId } }) : Promise.resolve(),
      );
      await safe('school', () => prisma.school.deleteMany({ where: { id: schoolId } }));
    }
    await app.close();
  }

  process.exit(0);
})().catch((error) => {
  console.error('PDF verification FAILED:', error);
  process.exit(1);
});
