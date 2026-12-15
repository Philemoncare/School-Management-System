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

const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function makePng(width, height, pixel) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a = 255] = pixel(x, y);
      const off = y * stride + 1 + x * 4;
      raw[off] = r;
      raw[off + 1] = g;
      raw[off + 2] = b;
      raw[off + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}
const LOGO_PNG = makePng(360, 360, (x, y) => {
  const dx = x - 180;
  const dy = y - 180;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d > 156) return [255, 255, 255, 255];
  if (d > 138) return [201, 162, 39, 255];
  if (d > 132) return [255, 255, 255, 255];
  if (d > 118) return [31, 77, 58, 255];
  const diamond = Math.abs(dx) + Math.abs(dy);
  if (diamond < 96) return [31, 77, 58, 255];
  if (diamond < 82) return [201, 162, 39, 255];
  if (diamond < 60) return [255, 255, 255, 255];
  if (diamond < 44) return [31, 77, 58, 255];
  return [239, 230, 204, 255];
});
const FACE_IMG = makePng(420, 520, (x, y) => {
  const bg = 205 + Math.round((x / 420) * 26 - (y / 520) * 10);
  let col = [bg - 20, bg - 8, bg + 14, 255];
  // shoulders / uniform
  const sh = Math.pow((x - 210) / 205, 2) + Math.pow((y - 560) / 230, 2);
  if (sh < 1) col = [24, 52, 78, 255];
  if (y > 395 && y < 520 && Math.abs(x - 210) < (y - 360) * 0.44) col = [236, 238, 241, 255];
  // neck
  if (y > 300 && y < 385 && Math.abs(x - 210) < 54) col = [142, 91, 62, 255];
  // head
  const hd = Math.pow((x - 210) / 100, 2) + Math.pow((y - 225) / 125, 2);
  if (hd < 1) col = [158, 105, 74, 255];
  // hair
  if (y < 185 + Math.abs(x - 210) * 0.42 && hd < 1.05) col = [38, 27, 23, 255];
  // eyes
  const eyeL = Math.pow((x - 172) / 13, 2) + Math.pow((y - 222) / 8, 2);
  const eyeR = Math.pow((x - 248) / 13, 2) + Math.pow((y - 222) / 8, 2);
  if (eyeL < 1 || eyeR < 1) col = [35, 28, 24, 255];
  // smile
  if (y > 264 && y < 275 && Math.abs(x - 210) < 30 && y > 258 + Math.abs(x - 210) * 0.18) col = [105, 47, 42, 255];
  return col;
});
const SIGNATURE_PNG = makePng(520, 180, (x, y) => {
  const y1 = 96 + Math.sin(x / 34) * 26 * Math.exp(-x / 520) + Math.sin(x / 11) * 9;
  const y2 = 116 - Math.sin(x / 48) * 16;
  const near = Math.abs(y - y1) < 3.4 || Math.abs(y - y2) < 2.2 || (x > 260 && Math.abs(y - (78 + (x - 260) * 0.06)) < 1.8);
  return near ? [27, 57, 120, 255] : [255, 255, 255, 0];
});
const STAMP_PNG = makePng(360, 360, (x, y) => {
  const dx = x - 180;
  const dy = y - 180;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d > 152 || d < 82) return [255, 255, 255, 0];
  if (d > 141 || (d > 124 && d < 131)) return [170, 42, 58, 235];
  if (Math.abs(dy) > 34 && Math.abs(dy) < 41 && Math.abs(dx) < 88) return [170, 42, 58, 220];
  if (d < 96 && d > 90) return [170, 42, 58, 200];
  return [255, 255, 255, 0];
});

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
        name: `Bright Horizon International Academy ${unique.slice(0, 5).toUpperCase()}`,
        code: `PDF-${unique}`,
        slug: `pdf-${unique}`,
        logo: LOGO_PNG,
        address: '12 Independence Avenue, East Legon, Accra, Ghana',
        phone: '+233 30 274 1188',
        email: `office.${unique.slice(0, 8)}@brighthorizon.test`,
        motto: 'Knowledge · Integrity · Service',
        principalName: 'Dr. Evelyn N. Adjei',
        signatureUrl: SIGNATURE_PNG,
        stampUrl: STAMP_PNG,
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
    const subjectDefs = [
      ['Mathematics', 'MATH'],
      ['English Language', 'ENG'],
      ['Integrated Science', 'SCI'],
      ['Social Studies', 'SOC'],
      ['Religious & Moral Education', 'RME'],
      ['Computing / ICT', 'ICT'],
      ['Ghanaian Language', 'GHL'],
      ['French', 'FRE'],
      ['Career Technology', 'CTE'],
      ['Creative Arts & Design', 'CAD'],
      ['Physical Education', 'PHE'],
      ['Citizenship Education', 'CIV'],
      ['Financial Literacy', 'FIN'],
      ['Environmental Studies', 'ENV'],
      ['Literature', 'LIT'],
      ['Geography', 'GEO'],
      ['History', 'HIS'],
      ['Economics', 'ECO'],
      ['Physics', 'PHY'],
      ['Chemistry', 'CHE'],
    ];
    const subjects = [];
    for (const [name, code] of subjectDefs) {
      const createdSubject = await prisma.subject.create({ data: { schoolId: school.id, name, code } });
      await prisma.classSubject.create({
        data: { schoolId: school.id, classId: classA.id, subjectId: createdSubject.id },
      });
      subjects.push(createdSubject);
    }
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
    const typeDefs = [
      ['Class Exercise', 'QUIZ', 'QUIZ'],
      ['Assignment', 'ASSIGN', 'ASSIGNMENT'],
      ['Continuous Assessment', 'CA', 'CONTINUOUS_ASSESSMENT'],
      ['Final Examination', 'EXAM', 'FINAL_EXAM'],
    ];
    const assessmentTypes = {};
    for (const [name, code, category] of typeDefs) {
      assessmentTypes[code] = await prisma.assessmentType.create({
        data: { schoolId: school.id, name, code, category, isActive: true },
      });
    }

    const makeStudent = async (firstName, middleName, lastName, gender, studentNumber) => {
      const student = await prisma.student.create({
        data: {
          schoolId: school.id,
          firstName,
          middleName,
          lastName,
          gender,
          studentNumber,
          admissionDate: new Date('2024-09-01'),
          dateOfBirth: new Date('2013-05-10'),
          photoUrl: FACE_IMG,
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
    const ama = await makeStudent('Adwoa', 'Akosua', 'Mensah-Bonsu', 'FEMALE', `BH-2026-0184-${unique}`);
    const kofi = await makeStudent('Kofi', 'Nana', 'Osei-Tutu', 'MALE', `BH-2026-0185-${unique}`);

    const digits = String(Date.now()).slice(-8);
    for (const [index, person, guardianFirst, guardianLast, relation] of [
      [0, ama, 'Kwame', 'Mensah-Bonsu', 'Father'],
      [1, kofi, 'Abena', 'Osei-Tutu', 'Mother'],
    ]) {
      const guardian = await prisma.guardian.create({
        data: {
          firstName: guardianFirst,
          lastName: guardianLast,
          phone: `+23320${String(index + 1)}${digits}`,
          email: `guardian.${index}.${unique.slice(0, 6)}@example.test`,
        },
      });
      await prisma.studentGuardian.create({
        data: { studentId: person.student.id, guardianId: guardian.id, relation, isPrimary: true },
      });
      state[`guardian${index}`] = guardian;
    }

    const scoreRows = [];
    const plans = [
      { code: 'QUIZ', totalMarks: 20, weight: 15 },
      { code: 'ASSIGN', totalMarks: 20, weight: 15 },
      { code: 'CA', totalMarks: 30, weight: 20 },
      { code: 'EXAM', totalMarks: 100, weight: 50 },
    ];
    for (let sIndex = 0; sIndex < subjects.length; sIndex += 1) {
      const subject = subjects[sIndex];
      for (let pIndex = 0; pIndex < plans.length; pIndex += 1) {
        const plan = plans[pIndex];
        const assessment = await prisma.assessment.create({
          data: {
            schoolId: school.id,
            academicYearId: year.id,
            termId: term.id,
            assessmentTypeId: assessmentTypes[plan.code].id,
            name: `${subject.name} ${assessmentTypes[plan.code].name}`,
            code: `${plan.code}-${sIndex}-${unique}`,
            classId: classA.id,
            sectionId: section.id,
            subjectId: subject.id,
            totalMarks: plan.totalMarks,
            weight: plan.weight,
            status: 'PUBLISHED',
            createdBy: user.id,
          },
        });
        const amaPct = Math.min(98, Math.max(55, 82 + ((sIndex * 7 + pIndex * 5) % 15) - (pIndex === 3 ? 4 : 0)));
        const kofiPct = Math.min(92, Math.max(48, 70 + ((sIndex * 5 + pIndex * 3) % 16) - (pIndex === 3 ? 5 : 0)));
        for (const [person, pct] of [[ama, amaPct], [kofi, kofiPct]]) {
          const rawScore = Math.round((pct / 100) * plan.totalMarks * 10) / 10;
          scoreRows.push({
            schoolId: school.id,
            assessmentId: assessment.id,
            studentId: person.student.id,
            enrollmentId: person.enrollment.id,
            rawScore,
            maximumScore: plan.totalMarks,
            percentage: Math.round((rawScore / plan.totalMarks) * 1000) / 10,
            status: 'SUBMITTED',
          });
        }
      }
    }
    await prisma.studentAssessmentScore.createMany({ data: scoreRows });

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

    const outDir = path.join(__dirname, 'out-premium');
    fs.mkdirSync(outDir, { recursive: true });
    const PdfService = require('../src/common/pdf/pdf.service').PdfService;
    const pdfService = app.get(PdfService);
    const INK = '\x1b[36m[verify]\x1b[0m';

    const baseTemplate = {
      layout: 'EDITORIAL',
      fontFamily: 'MODERN',
      primaryColor: '#1F4D3A',
      accentColor: '#C97B4A',
      footerNote: 'Bright Horizon International Academy · Official academic report card',
      promotionThreshold: 50,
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
    };
    const patchTemplate = async (payload, label) => {
      const res = await adminJson('patch', '/results/report-cards/template').send(payload);
      if (res.status !== 200) {
        throw new Error(`${label} template update failed (${res.status}): ${JSON.stringify(res.body)}`);
      }
      return res.body;
    };
    await patchTemplate(baseTemplate, 'report');

    const reportVariants = [
      { layout: 'EDITORIAL', fontFamily: 'MODERN', primaryColor: '#1F4D3A', accentColor: '#C97B4A' },
      { layout: 'HERITAGE', fontFamily: 'CLASSIC', primaryColor: '#5B2333', accentColor: '#C9A227' },
      { layout: 'MODERN', fontFamily: 'MODERN', primaryColor: '#0F4C5C', accentColor: '#E36414' },
      { layout: 'MINIMAL', fontFamily: 'MODERN', primaryColor: '#1F2937', accentColor: '#B08968' },
    ];
    for (const variant of reportVariants) {
      await patchTemplate({ ...baseTemplate, ...variant }, `report ${variant.layout}`);
      const preview = await adminJson('get', '/results/report-cards/preview').query({
        studentId: ama.student.id,
        academicYearId: year.id,
        termId: term.id,
      });
      if (preview.status !== 200) {
        throw new Error(`report preview ${variant.layout} failed (${preview.status}): ${JSON.stringify(preview.body)}`);
      }
      if (String(preview.body?.template?.layout || '').toUpperCase() !== variant.layout) {
        throw new Error(`report preview ${variant.layout} returned template layout ${preview.body?.template?.layout}`);
      }
      if (!Array.isArray(preview.body?.subjectSnapshots) || preview.body.subjectSnapshots.length !== subjects.length) {
        throw new Error(`report preview ${variant.layout} expected ${subjects.length} subjects, got ${preview.body?.subjectSnapshots?.length}`);
      }
      const buffer = await pdfService.renderReportCardPdf(preview.body);
      const file = path.join(outDir, `report-card-${variant.layout.toLowerCase()}.pdf`);
      fs.writeFileSync(file, buffer);
      const raw = buffer.toString('latin1');
      if (!raw.startsWith('%PDF-') || !raw.slice(-2048).includes('%%EOF')) {
        throw new Error(`report-card ${variant.layout} PDF invalid header/footer`);
      }
      const pages = (raw.match(/\/Type\s*\/Page\b/g) || []).length;
      if (pages < 2) {
        throw new Error(`report-card ${variant.layout} with ${subjects.length} subjects should span multiple pages, got ${pages}`);
      }
      if (!/\/MediaBox\s*\[\s*0\s+0\s+595\.28\s+841\.89\s*\]/.test(raw)) {
        const found = raw.match(/\/MediaBox\s*\[[^\]]+\]/g)?.slice(0, 2);
        throw new Error(`report-card ${variant.layout} expected A4 MediaBox, found ${JSON.stringify(found)}`);
      }
      console.log(`${INK} report ${variant.layout}/${variant.fontFamily}: ${buffer.length} bytes, pages=${pages}, A4 ✓`);
    }

    await patchTemplate(baseTemplate, 'report reset');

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

    const draftCards = await adminJson('get', '/results/report-cards').query({
      classId: classA.id,
      academicYearId: year.id,
      termId: term.id,
    });
    if (draftCards.status !== 200 || !Array.isArray(draftCards.body) || draftCards.body.length !== 2) {
      throw new Error(`report card list failed (${draftCards.status}): ${JSON.stringify(draftCards.body)}`);
    }
    const amaDraft = draftCards.body.find((c) => c.studentId === ama.student.id);
    const kofiDraft = draftCards.body.find((c) => c.studentId === kofi.student.id);
    if (!amaDraft || !kofiDraft) throw new Error('Generated report cards were not found');
    const remarkPatch = await adminJson('patch', `/results/report-cards/${amaDraft.id}`).send({
      teacherComment: 'Adwoa is a thoughtful and consistent learner who engages fully in class discussions. She can strengthen her examination timing in Mathematics.',
      principalComment: 'An excellent term of steady progress. Keep up the discipline and curiosity — we are proud of you.',
      nextClass: 'Basic 8',
      subjectRemarks: subjects.slice(0, 4).map((subject, i) => ({
        subjectId: subject.id,
        teacherComment: ['Excellent analytical work.', 'Strong written expression.', 'Curious and methodical.', 'Very good participation.'][i],
      })),
    });
    if (remarkPatch.status !== 200) {
      throw new Error(`report card remark update failed (${remarkPatch.status}): ${JSON.stringify(remarkPatch.body)}`);
    }
    const kofiRemarkPatch = await adminJson('patch', `/results/report-cards/${kofiDraft.id}`).send({
      teacherComment: 'Kofi contributes positively to group work and is improving steadily. More revision before assessments will lift his grades further.',
      principalComment: 'A commendable effort this term. Focus on consistency and you will continue to grow.',
    });
    if (kofiRemarkPatch.status !== 200) {
      throw new Error(`report card remark update failed (${kofiRemarkPatch.status}): ${JSON.stringify(kofiRemarkPatch.body)}`);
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
      'report-card single PDF (API)',
      await adminGetBinary(`/results/report-cards/${amaCard.id}/pdf`),
      'report-card-2025-2026',
    );
    fs.writeFileSync(path.join(outDir, 'report-card-api-single.pdf'), singleReport.buffer);
    const batchReports = assertPdf(
      'report-card batch PDF (API)',
      await adminGetBinary('/results/report-cards/batch/pdf').query({
        classId: classA.id,
        academicYearId: year.id,
        termId: term.id,
      }),
      'report-cards-',
    );
    fs.writeFileSync(path.join(outDir, 'report-card-api-batch.pdf'), batchReports.buffer);
    if (batchReports.pages < 4) {
      throw new Error(`report-card batch PDF expected at least 4 pages (multi-page cards), got ${batchReports.pages}`);
    }

    const idTemplateBase = {
      theme: 'FOREST',
      primaryColor: '#1F4D3A',
      secondaryColor: '#C97B4A',
      fontFamily: 'MODERN',
      expiryMonths: 12,
      signatoryName: 'Head Teacher',
      backNote: '',
      showLogo: true,
      showMotto: true,
      showPhoto: true,
      showQr: true,
      showBarcode: true,
      showSignature: true,
      showStamp: true,
      showEmergencyContact: true,
      expiryEnabled: true,
    };
    const patchIdTemplate = async (payload, label) => {
      const res = await adminJson('patch', '/id-cards/template').send(payload);
      if (res.status !== 200) {
        throw new Error(`${label} ID template update failed (${res.status}): ${JSON.stringify(res.body)}`);
      }
      return res.body;
    };
    await patchIdTemplate({ ...idTemplateBase, orientation: 'PORTRAIT', layout: 'CREST' }, 'id CREST');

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

    const idVariants = [
      { layout: 'CREST', orientation: 'PORTRAIT', fontFamily: 'MODERN', theme: 'FOREST', primaryColor: '#1F4D3A', secondaryColor: '#C97B4A' },
      { layout: 'CREST', orientation: 'LANDSCAPE', fontFamily: 'MODERN', theme: 'FOREST', primaryColor: '#1F4D3A', secondaryColor: '#C97B4A' },
      { layout: 'LUMEN', orientation: 'PORTRAIT', fontFamily: 'MODERN', theme: 'OCEAN', primaryColor: '#162A4A', secondaryColor: '#C9A227' },
      { layout: 'LUMEN', orientation: 'LANDSCAPE', fontFamily: 'MODERN', theme: 'OCEAN', primaryColor: '#162A4A', secondaryColor: '#C9A227' },
      { layout: 'HERITAGE', orientation: 'PORTRAIT', fontFamily: 'CLASSIC', theme: 'ROYAL', primaryColor: '#5B2333', secondaryColor: '#C9A227' },
      { layout: 'HERITAGE', orientation: 'LANDSCAPE', fontFamily: 'CLASSIC', theme: 'ROYAL', primaryColor: '#5B2333', secondaryColor: '#C9A227' },
      { layout: 'PULSE', orientation: 'PORTRAIT', fontFamily: 'TECH', theme: 'SUNSET', primaryColor: '#0F4C5C', secondaryColor: '#F97316' },
      { layout: 'PULSE', orientation: 'LANDSCAPE', fontFamily: 'TECH', theme: 'SUNSET', primaryColor: '#0F4C5C', secondaryColor: '#F97316' },
    ];
    for (const variant of idVariants) {
      await patchIdTemplate({ ...idTemplateBase, ...variant }, `id ${variant.layout}/${variant.orientation}`);
      const res = await adminGetBinary(`/id-cards/cards/${amaIdCard.id}/pdf?side=both&layout=single`);
      const info = assertPdf(
        `ID card ${variant.layout}/${variant.orientation} single PDF`,
        res,
        `id-card-${amaIdCard.cardNumber}.pdf`,
      );
      fs.writeFileSync(path.join(outDir, `id-card-${variant.layout.toLowerCase()}-${variant.orientation.toLowerCase()}.pdf`), info.buffer);
      const raw = info.buffer.toString('latin1');
      if (info.pages !== 2) {
        throw new Error(`ID card ${variant.layout}/${variant.orientation} both sides expected 2 pages, got ${info.pages}`);
      }
      const expectedW = variant.orientation === 'LANDSCAPE' ? 242.645669 : 153.014173;
      const expectedH = variant.orientation === 'LANDSCAPE' ? 153.014173 : 242.645669;
      const boxes = [...raw.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([0-9.]+)\s+([0-9.]+)\s*\]/g)];
      if (!boxes.length || boxes.some((m) => Math.abs(Number(m[1]) - expectedW) > 0.05 || Math.abs(Number(m[2]) - expectedH) > 0.05)) {
        const found = boxes.map((m) => m[0]).slice(0, 2);
        throw new Error(`ID card ${variant.layout}/${variant.orientation} wrong CR80 MediaBox (expected ${expectedW} x ${expectedH}pt): ${JSON.stringify(found)}`);
      }
      console.log(`${INK} id ${variant.layout}/${variant.orientation}/${variant.fontFamily}: ${info.buffer.length} bytes, 2 pages, CR80 exact ✓`);
    }

    await patchIdTemplate({ ...idTemplateBase, layout: 'CREST', orientation: 'PORTRAIT', fontFamily: 'MODERN' }, 'id sheet');
    const batchIds = assertPdf(
      'student ID card batch sheet PDF',
      await adminGetBinary(
        `/id-cards/cards/pdf?academicYearId=${encodeURIComponent(year.id)}&side=both&layout=sheet`,
      ),
      'student-id-cards-',
    );
    fs.writeFileSync(path.join(outDir, 'id-cards-sheet.pdf'), batchIds.buffer);
    const batchRaw = batchIds.buffer.toString('latin1');
    if (!/\/MediaBox\s*\[\s*0\s+0\s+595\.28\s+841\.89\s*\]/.test(batchRaw)) {
      const found = batchRaw.match(/\/MediaBox\s*\[[^\]]+\]/g)?.slice(0, 2);
      throw new Error(`ID card sheet expected A4 MediaBox, found ${JSON.stringify(found)}`);
    }
    if (batchIds.pages < 2) {
      throw new Error(`ID card sheet both sides expected at least 2 A4 pages, got ${batchIds.pages}`);
    }
    if (batchIds.buffer.length < 1000) {
      throw new Error('student ID card sheet PDF too small');
    }
    console.log(`${INK} id sheet: ${batchIds.buffer.length} bytes, pages=${batchIds.pages}, A4 ✓`);

    console.log('All premium PDF design verifications passed. Outputs in scripts/out-premium');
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
      await safe('studentGuardian', () =>
        prisma.studentGuardian.deleteMany({ where: { student: { schoolId } } }),
      );
      await safe('guardian', () => prisma.guardian.deleteMany({ where: { email: { contains: unique.slice(0, 6) } } }));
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
