/* Temporary repro: why did T16 (replace -> old RETIRING) fail in verify-storage?
 * Boots the real app with the local provider, runs ONLY the replace flow via
 * direct service calls, logs metadata at each step, tears everything down.
 * Delete this file once diagnosed. Run from apps/api:
 *   node -r ts-node/register/transpile-only scripts/_tmp-repro-replace.cjs
 */
require('reflect-metadata');
require('../src/env-bootstrap');

const NodeModule = require('module');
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
  InjectQueue: (name) => require('@nestjs/common').Inject(queueToken(name)),
  getQueueToken: queueToken,
  BullModule: {
    forRoot: () => ({ module: BullRootModule, global: true }),
    forRootAsync: () => ({ module: BullRootModule, global: true }),
    registerQueue: (options) => {
      const entries = Array.isArray(options) ? options : [options];
      const names = entries.map((e) => e.name);
      return {
        module: BullQueueModule,
        providers: names.map((n) => ({ provide: queueToken(n), useValue: new FakeQueue() })),
        exports: names.map(queueToken),
      };
    },
  },
  Processor: () => () => undefined,
  WorkerHost: class WorkerHost { async process() { return undefined; } },
};
const originalLoad = NodeModule._load;
NodeModule._load = function (request) {
  if (request === '@nestjs/bullmq') return bullStub;
  return originalLoad.apply(this, arguments);
};

const os = require('os');
const path = require('path');
delete process.env.R2_ACCESS_KEY_ID;
delete process.env.R2_ACCOUNT_ID;
delete process.env.STORAGE_PROVIDER;
process.env.STORAGE_LOCAL_DIR = path.join(os.tmpdir(), `schoolma-repro-replace-${Date.now()}`);
process.env.DISABLE_ATTENDANCE_AUTOMATION = 'true';

const { Test } = require('@nestjs/testing');
const sharp = require('sharp');
const { AppModule } = require('../src/app.module');
const { PrismaService } = require('../src/prisma/prisma.service');
const { StorageService } = require('../src/storage/storage.service');
const { StorageConfigService } = require('../src/storage/storage.config');

(async () => {
  const png = await sharp({ create: { width: 640, height: 900, channels: 3, background: '#2266aa' } }).png().toBuffer();
  const jpg = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#aa6622' } }).jpeg().toBuffer();

  console.log('[repro] compiling AppModule...');
  const testing = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = testing.createNestApplication();
  await app.init();
  const prisma = app.get(PrismaService);
  const storage = app.get(StorageService);
  const cfg = app.get(StorageConfigService).get();
  console.log('[repro] provider=', cfg.provider);
  if (cfg.provider !== 'local') throw new Error('expected local provider');

  const unique = `rp${Date.now().toString(36)}`;
  const school = await prisma.school.create({
    data: { name: `Repro ${unique}`, code: `R-${unique}`, slug: `repro-${unique}`, email: `repro.${unique}@school.test`, status: 'ACTIVE' },
  });
  const user = await prisma.user.create({
    data: {
      firstName: 'Repro', lastName: 'User', email: `repro.${unique}@user.test`,
      passwordHash: 'unused', isActive: true, accountState: 'ACTIVE',
      memberships: { create: { schoolId: school.id, status: 'ACTIVE' } },
    },
  });
  const admin = { id: user.id, roles: ['SCHOOL_ADMIN'] };
  const put = async (asset, buffer, contentType) => {
    await storage.provider.putObject({ bucket: asset.bucket, key: asset.storageKey, body: buffer, contentType });
  };

  try {
    const init1 = await storage.initUpload(school.id, admin, {
      purpose: 'STUDENT_PHOTO', fileName: 'a.png', mimeType: 'image/png', sizeBytes: png.length,
    });
    const row1 = await prisma.fileAsset.findUnique({ where: { id: init1.assetId } });
    await put(row1, png, 'image/png');
    await storage.completeUpload(school.id, admin, init1.assetId);
    console.log('[repro] asset1 READY');

    const student = await prisma.student.create({
      data: {
        schoolId: school.id, firstName: 'Re', lastName: 'St', studentNumber: `RNS-${unique}`,
        admissionDate: new Date('2025-01-01'), dateOfBirth: new Date('2010-01-01'), gender: 'FEMALE',
        photoAssetId: init1.assetId,
      },
    });

    const init2 = await storage.initReplacement(school.id, admin, init1.assetId, {
      fileName: 'b.jpg', mimeType: 'image/jpeg', sizeBytes: jpg.length,
    });
    const row2pre = await prisma.fileAsset.findUnique({ where: { id: init2.assetId } });
    console.log('[repro] NEW metadata after init :', JSON.stringify(row2pre.metadata));
    await put(row2pre, jpg, 'image/jpeg');
    const done2 = await storage.completeUpload(school.id, admin, init2.assetId);
    console.log('[repro] NEW status after complete:', done2.status);

    const oldRow = await prisma.fileAsset.findUnique({ where: { id: init1.assetId } });
    console.log('[repro] OLD status :', oldRow.status, '| OLD metadata:', JSON.stringify(oldRow.metadata));
    const newRow = await prisma.fileAsset.findUnique({ where: { id: init2.assetId } });
    console.log('[repro] NEW metadata after complete:', JSON.stringify(newRow.metadata));
    const st = await prisma.student.findUnique({ where: { id: student.id } });
    console.log('[repro] student pointer:', st.photoAssetId === init2.assetId ? 'MOVED to replacement' : `STALE (${st.photoAssetId})`);
    console.log('[repro] VERDICT OLD should be RETIRING ->', oldRow.status === 'RETIRING' ? 'PRODUCT OK (verify script issue)' : 'PRODUCT BUG');
  } finally {
    await prisma.fileAssetVariant.deleteMany({ where: { fileAsset: { schoolId: school.id } } }).catch(() => undefined);
    await prisma.fileAsset.deleteMany({ where: { schoolId: school.id } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { schoolId: school.id } }).catch(() => undefined);
    await prisma.student.deleteMany({ where: { schoolId: school.id } }).catch(() => undefined);
    await prisma.userRole.deleteMany({ where: { userId: user.id } }).catch(() => undefined);
    await prisma.schoolMembership.deleteMany({ where: { userId: user.id } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: user.id } }).catch(() => undefined);
    await prisma.school.deleteMany({ where: { id: school.id } }).catch(() => undefined);
    console.log('[repro] teardown done');
    await app.close();
  }
})().catch((e) => {
  console.error('[repro] FAILED:', e?.message || e);
  process.exit(1);
});
