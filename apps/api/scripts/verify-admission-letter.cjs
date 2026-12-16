/* Standalone admission-letter PDF endpoint verification. Run from apps/api:
 * node -r ts-node/register/transpile-only scripts/verify-admission-letter.cjs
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
        name: `Admission Letter Academy ${unique}`,
        code: `ADL-${unique}`,
        slug: `adl-${unique}`,
        address: '9 Letter Road, Accra',
        phone: '+233300000002',
        email: `info.${unique}@admission.test`,
        motto: 'Learn and Serve',
        principalName: 'Mrs. Grace Owusu',
        currency: 'GHS',
        status: 'ACTIVE',
      },
    });
    state.school = school;

    const role = await prisma.role.create({
      data: { name: 'ADMISSIONS_OFFICER', schoolId: school.id, isSystem: true },
    });
    const user = await prisma.user.create({
      data: {
        email: `admissions.${unique}@school.test`,
        passwordHash: 'not-used-for-admission-letter-script',
        firstName: 'Admissions',
        lastName: 'Officer',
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
        tokenHash: `admission-letter-session-${unique}`,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    const token = jwt.sign({
      sub: user.id,
      email: user.email,
      sid: session.id,
      roles: ['ADMISSIONS_OFFICER'],
    });

    const academicYear = await prisma.academicYear.create({
      data: {
        schoolId: school.id,
        name: '2025/2026',
        code: `AY-${unique}`,
        startDate: new Date('2025-09-01'),
        endDate: new Date('2026-08-31'),
      },
    });
    const klass = await prisma.class.create({
      data: { schoolId: school.id, name: 'JHS 1A', code: `JHS1A-${unique}` },
    });
    const campaign = await prisma.admissionCampaign.create({
      data: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        name: `2025 Intake ${unique}`,
        slug: `intake-${unique}`,
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        applicationOpenDate: new Date('2025-01-01'),
        applicationCloseDate: new Date('2025-06-30'),
      },
    });
    const application = await prisma.admissionApplication.create({
      data: {
        schoolId: school.id,
        campaignId: campaign.id,
        reference: `APP-1-${unique}`,
        firstName: 'Adwoa',
        middleName: 'Serwaa',
        lastName: 'Mensah',
        dateOfBirth: new Date('2012-03-04'),
        gender: 'FEMALE',
        academicYearId: academicYear.id,
        classId: klass.id,
        status: 'ACCEPTED',
      },
    });
    await prisma.admissionApplicationGuardian.create({
      data: {
        applicationId: application.id,
        firstName: 'Kwame',
        lastName: 'Mensah',
        relationship: 'Father',
        email: `guardian.${unique}@admission.test`,
        phone: '+233201234567',
        address: '12 Family House, Accra',
        isPrimary: true,
      },
    });
    await prisma.admissionOffer.create({
      data: {
        applicationId: application.id,
        schoolId: school.id,
        reference: `OFFER-1-${unique}`,
        academicYearId: academicYear.id,
        classId: klass.id,
        offerDate: new Date('2025-05-01'),
        expiryDate: new Date('2025-06-01'),
        status: 'ACCEPTED',
        acceptanceDate: new Date('2025-05-10'),
        conditions: 'Payment of the full first-term fees before the first day of school.',
      },
    });

    const applicationWithoutOffer = await prisma.admissionApplication.create({
      data: {
        schoolId: school.id,
        campaignId: campaign.id,
        reference: `APP-2-${unique}`,
        firstName: 'No',
        lastName: 'Offer',
        dateOfBirth: new Date('2013-01-01'),
        academicYearId: academicYear.id,
        classId: klass.id,
        status: 'SUBMITTED',
      },
    });

    const server = app.getHttpServer();
    const adminGetBinary = (path) =>
      request(server)
        .get(path)
        .set('Authorization', `Bearer ${token}`)
        .set('x-school-id', school.id)
        .buffer(true)
        .parse(collectBinary);

    const letter = assertPdf(
      'admission letter PDF',
      await adminGetBinary(`/admissions/applications/${application.id}/admission-letter`),
      'admission-letter-Adwoa-Mensah.pdf',
    );
    if (letter.pages < 1) {
      throw new Error('admission letter PDF should have at least one page');
    }

    const rejected = await adminGetBinary(
      `/admissions/applications/${applicationWithoutOffer.id}/admission-letter`,
    );
    if (rejected.status !== 400) {
      throw new Error(
        `expected HTTP 400 for an application without an offer, got ${rejected.status}`,
      );
    }
    console.log('PASS admission letter rejects applications without an issued offer (HTTP 400).');

    console.log('All admission letter PDF verifications passed.');
  } finally {
    const safe = async (label, fn) => {
      try {
        await fn();
      } catch (error) {
        console.warn(`[admission-letter-cleanup] ${label}: ${error.message}`);
      }
    };
    if (school) {
      const schoolId = school.id;
      const userId = state.user?.id;
      await safe('admissionOffer', () => prisma.admissionOffer.deleteMany({ where: { schoolId } }));
      await safe('admissionApplicationGuardian', () =>
        prisma.admissionApplicationGuardian.deleteMany({ where: { application: { schoolId } } }),
      );
      await safe('admissionApplication', () =>
        prisma.admissionApplication.deleteMany({ where: { schoolId } }),
      );
      await safe('admissionCampaign', () => prisma.admissionCampaign.deleteMany({ where: { schoolId } }));
      await safe('class', () => prisma.class.deleteMany({ where: { schoolId } }));
      await safe('academicYear', () => prisma.academicYear.deleteMany({ where: { schoolId } }));
      await safe('audit', () => prisma.auditLog.deleteMany({ where: { schoolId } }));
      await safe('session', () => prisma.userSession.deleteMany({ where: { schoolId } }));
      await safe('userRole', () => prisma.userRole.deleteMany({ where: { schoolId } }));
      await safe('membership', () => prisma.schoolMembership.deleteMany({ where: { schoolId } }));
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
  console.error('Admission letter verification FAILED:', error);
  process.exit(1);
});
