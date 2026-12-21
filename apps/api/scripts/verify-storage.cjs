/* Standalone central-storage verification. Run from apps/api:
 *   node -r ts-node/register/transpile-only scripts/verify-storage.cjs
 * Boots the real Nest app against the real database with the local storage
 * provider (same service/controller/presign/authorization code paths that R2
 * uses in production; only the object bytes destination differs). Creates a
 * self-contained two-school fixture, exercises upload/replace/delete/
 * authorization/cleanup, then tears every fixture record down.
 * R2/S3 config-boundary cases run in isolated child processes (T22-T24).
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
      const names = entries.map((entry) => entry.name);
      return {
        module: BullQueueModule,
        providers: names.map((name) => ({ provide: queueToken(name), useValue: new FakeQueue() })),
        exports: names.map(queueToken),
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

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

// Storage env must be pinned before app modules read the environment.
delete process.env.R2_ACCESS_KEY_ID;
delete process.env.R2_ACCOUNT_ID;
delete process.env.STORAGE_PROVIDER;
process.env.STORAGE_LOCAL_DIR = path.join(os.tmpdir(), `schoolma-storage-verify-${Date.now()}`);
process.env.API_PUBLIC_URL = '/api/v1';

const supertestModule = require('supertest');
const request = supertestModule.default || supertestModule;
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const { JwtService } = require('@nestjs/jwt');
const { AppModule } = require('../src/app.module');
const { PrismaService } = require('../src/prisma/prisma.service');
const { StorageService } = require('../src/storage/storage.service');
const { StorageConfigService } = require('../src/storage/storage.config');
const { createLocalStorageToken } = require('../src/storage/providers/local-storage-token');
const sharp = require('sharp');

const CONFIG_CHILD_SOURCE = `
const { StorageConfigService } = require('./src/storage/storage.config');
const svc = new StorageConfigService();
const cfg = svc.config;
let threw = false;
try {
  svc.onModuleInit();
} catch (e) {
  threw = true;
}
console.log(JSON.stringify({
  provider: cfg.provider,
  bucket: cfg.bucket,
  accessKeyId: cfg.accessKeyId,
  region: cfg.region,
  endpoint: cfg.endpoint,
  publicBucket: cfg.publicBucket,
  cdnBaseUrl: cfg.cdnBaseUrl,
  publicCdnEnabled: svc.publicCdnEnabled(),
  threw,
}));
`;

function runConfigChild(envOverrides, nodeEnv = 'development') {
  const cleanEnv = { ...process.env };
  for (const key of Object.keys(cleanEnv)) {
    if (key.startsWith('R2_') || key.startsWith('S3_') || key.startsWith('STORAGE_') || key === 'CDN_BASE_URL') {
      delete cleanEnv[key];
    }
  }
  cleanEnv.NODE_ENV = nodeEnv;
  Object.assign(cleanEnv, envOverrides);
  const child = spawnSync(
    process.execPath,
    ['-r', 'ts-node/register/transpile-only', '-e', CONFIG_CHILD_SOURCE],
    { cwd: path.resolve(__dirname, '..'), env: cleanEnv, encoding: 'utf8', timeout: 120_000 },
  );
  if (child.status !== 0) {
    throw new Error(`config child exited ${child.status}: ${(child.stderr || '').slice(-400)}`);
  }
  return JSON.parse(child.stdout.trim().split('\n').pop());
}

const unique = `st${Date.now().toString(36)}`;
let failures = 0;
const results = [];

async function check(label, fn) {
  try {
    await fn();
    results.push({ label, ok: true });
    console.log(`PASS  ${label}`);
  } catch (error) {
    failures += 1;
    results.push({ label, ok: false, error: error?.message || String(error) });
    console.log(`FAIL  ${label}: ${error?.message || error}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function expectStatus(res, expected, label) {
  assert(
    res.status === expected,
    `${label}: expected HTTP ${expected}, got ${res.status}: ${JSON.stringify(res.body).slice(0, 300)}`,
  );
}

function localFilePath(dir, bucket, key) {
  return path.resolve(dir, bucket, key);
}

const LOCAL_DIR = process.env.STORAGE_LOCAL_DIR;

let PNG_BUFFER;
let JPG_BUFFER;
const PDF_BUFFER = Buffer.from(
  [
    '%PDF-1.4',
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj',
    'trailer<</Root 1 0 R>>',
    '%%EOF',
  ].join('\n'),
  'ascii',
);

async function buildFixtures() {
  const w = 640;
  const h = 900;
  const raw = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    raw[i * 3] = (i * 7) % 256;
    raw[i * 3 + 1] = (i * 13) % 256;
    raw[i * 3 + 2] = (i * 29) % 256;
  }
  const png = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
  const small = raw.subarray(0, 320 * 320 * 3);
  const jpg = await sharp(small, { raw: { width: 320, height: 320, channels: 3 } })
    .jpeg({ quality: 80 })
    .toBuffer();
  return { png, jpg };
}

// Hoisted across checks (var: checks run sequentially inside the IIFE).
var photoAssetId = null;
var logoAssetId = null;
var attachmentAssetId = null;
var replacedInto = null;

(async () => {
  console.log('[boot] building image fixtures...');
  const fixture = await buildFixtures();
  PNG_BUFFER = fixture.png;
  JPG_BUFFER = fixture.jpg;

  console.log('[boot] compiling AppModule (ts-node cold compile can take minutes)...');
  const testing = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = testing.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.setGlobalPrefix('api/v1');
  await app.init();
  console.log('[boot] app initialised');

  const prisma = app.get(PrismaService);
  const jwt = app.get(JwtService);
  const storage = app.get(StorageService);
  const storageConfig = app.get(StorageConfigService);
  const api = request(app.getHttpServer());

  assert(
    storageConfig.get().provider === 'local',
    `expected local provider for runtime tests, got ${storageConfig.get().provider}`,
  );
  const bucket = storageConfig.get().bucket;
  console.log(`[boot] storage provider=${storageConfig.get().provider} bucket=${bucket}; creating fixtures`);

  const createdAssetIds = [];
  const schoolA = await prisma.school.create({
    data: {
      name: `Storage A ${unique}`,
      code: `SA-${unique}`,
      slug: `storage-a-${unique}`,
      email: `storage.a.${unique}@school.test`,
      status: 'ACTIVE',
    },
  });
  const schoolB = await prisma.school.create({
    data: {
      name: `Storage B ${unique}`,
      code: `SB-${unique}`,
      slug: `storage-b-${unique}`,
      email: `storage.b.${unique}@school.test`,
      status: 'ACTIVE',
    },
  });

  async function ensureRole(name) {
    return (
      (await prisma.role.findFirst({ where: { name, schoolId: null } })) ||
      (await prisma.role.create({ data: { name, schoolId: null, isSystem: true } }))
    );
  }
  const rolesByName = {};
  for (const name of ['SCHOOL_ADMIN', 'TEACHER', 'TRANSPORT_OFFICER']) {
    rolesByName[name] = await ensureRole(name);
  }

  async function makeUser(schoolId, userRoles, emailPrefix) {
    const user = await prisma.user.create({
      data: {
        firstName: 'Storage',
        lastName: 'Fixture',
        email: `${emailPrefix}.${unique}@school.test`,
        passwordHash: 'not-used-for-storage-script',
        isActive: true,
        accountState: 'ACTIVE',
        memberships: { create: { schoolId, status: 'ACTIVE' } },
      },
    });
    for (const roleName of userRoles) {
      await prisma.userRole.create({
        data: { userId: user.id, roleId: rolesByName[roleName].id, schoolId },
      });
    }
    const session = await prisma.userSession.create({
      data: {
        userId: user.id,
        schoolId,
        tokenHash: `storage-session-${emailPrefix}-${unique}`,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    const token = jwt.sign({ sub: user.id, email: user.email, sid: session.id, roles: userRoles });
    return { user, token };
  }

  const adminA = await makeUser(schoolA.id, ['SCHOOL_ADMIN'], 'storage.admin.a');
  const adminB = await makeUser(schoolB.id, ['SCHOOL_ADMIN'], 'storage.admin.b');
  const teacherB = await makeUser(schoolB.id, ['TEACHER'], 'storage.teacher.b');
  const ownerC = await makeUser(schoolA.id, ['TEACHER'], 'storage.owner.c');
  const strangerC = await makeUser(schoolA.id, ['TEACHER'], 'storage.stranger.c');
  const officerA = await makeUser(schoolA.id, ['TRANSPORT_OFFICER'], 'storage.officer.a');
  const authA = { Authorization: `Bearer ${adminA.token}`, 'x-school-id': schoolA.id };
  const authB = { Authorization: `Bearer ${adminB.token}`, 'x-school-id': schoolB.id };
  const authTeacherB = { Authorization: `Bearer ${teacherB.token}`, 'x-school-id': schoolB.id };

  const student = await prisma.student.create({
    data: {
      schoolId: schoolA.id,
      firstName: 'Amma',
      lastName: 'Test',
      studentNumber: `SN-${unique}`,
      admissionDate: new Date('2025-09-01'),
      dateOfBirth: new Date('2010-01-01'),
      gender: 'FEMALE',
    },
  });

  async function upload({ headers, purpose, fileName, mimeType, sizeBytes, buffer, contentType }) {
    const init = await api.post('/api/v1/storage/uploads/init').set(headers).send({
      purpose,
      fileName,
      mimeType,
      sizeBytes: sizeBytes ?? (buffer ? buffer.length : 1234),
    });
    expectStatus(init, 201, `${purpose} init`);
    assert(init.body.assetId, 'init returned no assetId');
    assert(init.body.uploadUrl, 'init returned no uploadUrl');
    createdAssetIds.push(init.body.assetId);
    let put = null;
    if (buffer) {
      put = await api
        .put(init.body.uploadUrl.replace(/^\/?api\/v1/, '/api/v1'))
        .set('Content-Type', contentType || mimeType)
        .send(buffer);
    }
    return { init, put, assetId: init.body.assetId };
  }

  function complete(headers, assetId) {
    return api.post(`/api/v1/storage/uploads/${assetId}/complete`).set(headers).send({});
  }

  // ---------- runtime behaviour ----------

  await check('T1 student photo: init -> PUT -> complete, READY with ORIGINAL/DISPLAY/THUMBNAIL', async () => {
    const { init, put, assetId } = await upload({
      headers: authA,
      purpose: 'STUDENT_PHOTO',
      fileName: 'amma.png',
      mimeType: 'image/png',
      buffer: PNG_BUFFER,
    });
    expectStatus(put, 200, 'student photo PUT');
    assert(init.body.asset.storageKey === undefined, 'init response must not leak storageKey');
    const storedRow = await prisma.fileAsset.findUnique({ where: { id: assetId } });
    assert(storedRow.storageKey.includes(`schools/${schoolA.id}/students/photos/`), 'tenant-scoped key');
    assert(init.body.asset.visibility === 'PRIVATE', 'student photo must be PRIVATE');
    assert(init.body.asset.originalFileName === 'amma.png', 'original filename kept');
    const done = await complete(authA, assetId);
    expectStatus(done, 201, 'student photo complete');
    assert(done.body.status === 'READY', `status ${done.body.status}`);
    const variants = done.body.variants.map((v) => v.variant).sort();
    assert(
      JSON.stringify(variants) === JSON.stringify(['DISPLAY', 'ORIGINAL', 'THUMBNAIL']),
      `variants ${variants.join(',')}`,
    );
    const display = done.body.variants.find((v) => v.variant === 'DISPLAY');
    const thumb = done.body.variants.find((v) => v.variant === 'THUMBNAIL');
    assert(display.mimeType === 'image/webp', 'display should be WebP');
    assert(thumb.width === 320, `thumb width ${thumb.width}`);
    assert(display.cacheControl === 'private, max-age=3600', `private cache hint ${display.cacheControl}`);
    assert(done.body.width === 640 && done.body.height === 900, 'original dimensions recorded');
    photoAssetId = assetId;
  });

  await check('T2 serialization never leaks bucket/storageKey to clients', async () => {
    const res = await api.get(`/api/v1/storage/assets/${photoAssetId}`).set(authA);
    expectStatus(res, 200, 'asset GET');
    assert(res.body.storageKey === undefined, 'storageKey leaked in response');
    assert(res.body.bucket === undefined, 'bucket leaked in response');
    for (const variant of res.body.variants) {
      assert(variant.storageKey === undefined && variant.bucket === undefined, 'variant key leaked');
    }
  });

  await check('T3 private download: signed GET returns exact bytes with private cache-control', async () => {
    const dl = await api
      .get(`/api/v1/storage/assets/${photoAssetId}/download-url`)
      .set(authA)
      .query({ disposition: 'attachment' });
    expectStatus(dl, 200, 'download-url');
    assert(dl.body.expiresAt, 'private URL must expire');
    assert(dl.body.isPublic === false, 'must not be public locally');
    const obj = await api
      .get(dl.body.url.replace(/^\/?api\/v1/, '/api/v1'))
      .buffer();
    expectStatus(obj, 200, 'signed object GET');
    const body = Buffer.isBuffer(obj.body) ? obj.body : Buffer.from(obj.text || '');
    assert(Buffer.compare(body, PNG_BUFFER) === 0, 'downloaded bytes differ from original');
    assert(String(obj.headers['cache-control'] || '').includes('private'), 'private cache-control on object');
    assert(obj.headers['x-content-type-options'] === 'nosniff', 'nosniff header');
  });

  await check('T4 school logo: PUBLIC visibility policy', async () => {
    const { put, assetId } = await upload({
      headers: authA,
      purpose: 'SCHOOL_LOGO',
      fileName: 'logo.png',
      mimeType: 'image/png',
      buffer: PNG_BUFFER,
    });
    expectStatus(put, 200, 'logo PUT');
    const done = await complete(authA, assetId);
    expectStatus(done, 201, 'logo complete');
    assert(done.body.visibility === 'PUBLIC', 'logo must be PUBLIC');
    logoAssetId = assetId;
  });

  await check('T5 PDF attachment: allowed, no image variants created', async () => {
    const { put, assetId } = await upload({
      headers: authA,
      purpose: 'MESSAGE_ATTACHMENT',
      fileName: 'notice.pdf',
      mimeType: 'application/pdf',
      buffer: PDF_BUFFER,
    });
    expectStatus(put, 200, 'pdf PUT');
    const done = await complete(authA, assetId);
    expectStatus(done, 201, 'pdf complete');
    assert(done.body.status === 'READY', 'pdf READY');
    assert(done.body.variants.length === 1 && done.body.variants[0].variant === 'ORIGINAL', 'no derivatives for pdf');
    attachmentAssetId = assetId;
  });

  await check('T6 executable upload rejected by MIME allowlist at init', async () => {
    const init = await api.post('/api/v1/storage/uploads/init').set(authA).send({
      purpose: 'MESSAGE_ATTACHMENT',
      fileName: 'payload.exe',
      mimeType: 'application/x-msdownload',
      sizeBytes: 100,
    });
    expectStatus(init, 400, 'exe init');
  });

  await check('T7 magic-byte spoof rejected at complete (declared PNG, GIF bytes)', async () => {
    const gif = Buffer.concat([Buffer.from('GIF89a', 'ascii'), Buffer.alloc(64, 7)]);
    const { put, assetId } = await upload({
      headers: authA,
      purpose: 'STUDENT_PHOTO',
      fileName: 'spoof.png',
      mimeType: 'image/png',
      sizeBytes: gif.length,
      buffer: gif,
      contentType: 'image/png',
    });
    expectStatus(put, 200, 'spoof PUT accepted by transport');
    const done = await complete(authA, assetId);
    expectStatus(done, 400, 'spoof complete');
    const row = await prisma.fileAsset.findUnique({ where: { id: assetId } });
    assert(row.status === 'FAILED', `spoof asset status ${row.status}`);
  });

  await check('T8 declared-size mismatch rejected at complete', async () => {
    const { put, assetId } = await upload({
      headers: authA,
      purpose: 'STUDENT_PHOTO',
      fileName: 'mismatch.png',
      mimeType: 'image/png',
      sizeBytes: PNG_BUFFER.length + 10,
      buffer: PNG_BUFFER,
    });
    expectStatus(put, 200, 'mismatch PUT');
    const done = await complete(authA, assetId);
    expectStatus(done, 400, 'mismatch complete');
  });

  await check('T9 oversize declaration rejected at init (image limit)', async () => {
    const init = await api.post('/api/v1/storage/uploads/init').set(authA).send({
      purpose: 'STUDENT_PHOTO',
      fileName: 'huge.png',
      mimeType: 'image/png',
      sizeBytes: storageConfig.get().maxImageBytes + 1,
    });
    expectStatus(init, 400, 'oversize init');
  });

  await check('T10 complete without uploaded bytes fails safely (FAILED, never READY)', async () => {
    const init = await api.post('/api/v1/storage/uploads/init').set(authA).send({
      purpose: 'STUDENT_PHOTO',
      fileName: 'ghost.png',
      mimeType: 'image/png',
      sizeBytes: 1000,
    });
    expectStatus(init, 201, 'ghost init');
    createdAssetIds.push(init.body.assetId);
    const done = await complete(authA, init.body.assetId);
    expectStatus(done, 400, 'ghost complete');
    const row = await prisma.fileAsset.findUnique({ where: { id: init.body.assetId } });
    assert(row.status === 'FAILED', `ghost status ${row.status}`);
  });

  await check('T11 role policy: teacher cannot upload STAFF_PHOTO, admin can', async () => {
    const forbidden = await api.post('/api/v1/storage/uploads/init').set(authTeacherB).send({
      purpose: 'STAFF_PHOTO',
      fileName: 'nope.png',
      mimeType: 'image/png',
      sizeBytes: PNG_BUFFER.length,
    });
    expectStatus(forbidden, 403, 'teacher staff-photo init');
    const allowed = await upload({
      headers: authB,
      purpose: 'STAFF_PHOTO',
      fileName: 'ok.png',
      mimeType: 'image/png',
      buffer: PNG_BUFFER,
    });
    expectStatus(allowed.put, 200, 'admin staff-photo PUT');
    const done = await complete(authB, allowed.assetId);
    expectStatus(done, 201, 'admin staff-photo complete');
  });

  await check('T12 cross-school isolation: asset invisible to other tenant', async () => {
    const other = await api.get(`/api/v1/storage/assets/${photoAssetId}`).set(authB);
    expectStatus(other, 404, 'school B GET school A asset');
    const otherDl = await api.get(`/api/v1/storage/assets/${photoAssetId}/download-url`).set(authB);
    expectStatus(otherDl, 404, 'school B download-url on school A asset');
    const otherDelete = await api.delete(`/api/v1/storage/assets/${photoAssetId}`).set(authB);
    assert(otherDelete.status === 404 || otherDelete.status === 403, `cross delete ${otherDelete.status}`);
  });

  await check('T13 owner vs stranger read for non-admin users', async () => {
    const authOwner = { Authorization: `Bearer ${ownerC.token}`, 'x-school-id': schoolA.id };
    const authStranger = { Authorization: `Bearer ${strangerC.token}`, 'x-school-id': schoolA.id };
    const stranger = await api.get(`/api/v1/storage/assets/${photoAssetId}`).set(authStranger);
    expectStatus(stranger, 403, 'unrelated teacher reads student photo');
    await prisma.student.update({ where: { id: student.id }, data: { photoAssetId, userId: ownerC.user.id } });
    const ownerView = await api.get(`/api/v1/storage/assets/${photoAssetId}`).set(authOwner);
    expectStatus(ownerView, 200, 'student-user reads own photo record');
  });

  await check('T14 response interceptor maps photoAssetId -> photoUrl on entity endpoints', async () => {
    const res = await api.get(`/api/v1/students/${student.id}`).set(authA);
    expectStatus(res, 200, 'student profile');
    const body = res.body?.student || res.body;
    assert(body.photoAssetId === photoAssetId, 'photoAssetId present');
    assert(
      typeof body.photoUrl === 'string' && body.photoUrl.includes('/api/v1/storage/local/object'),
      `photoUrl injected: ${body.photoUrl}`,
    );
  });

  await check('T15 delete blocked while asset referenced by student record', async () => {
    const del = await api.delete(`/api/v1/storage/assets/${photoAssetId}`).set(authA);
    expectStatus(del, 409, 'delete referenced asset');
    const row = await prisma.fileAsset.findUnique({ where: { id: photoAssetId } });
    assert(row.status === 'READY', 'referenced asset untouched');
  });

  await check('T16 replacement retires old asset and moves the record pointer', async () => {
    const rep = await api
      .post(`/api/v1/storage/assets/${photoAssetId}/replace`)
      .set(authA)
      .send({ fileName: 'amma2.jpg', mimeType: 'image/jpeg', sizeBytes: JPG_BUFFER.length });
    expectStatus(rep, 201, 'replace init');
    createdAssetIds.push(rep.body.assetId);
    const put = await api
      .put(rep.body.uploadUrl.replace(/^\/?api\/v1/, '/api/v1'))
      .set('Content-Type', 'image/jpeg')
      .send(JPG_BUFFER);
    expectStatus(put, 200, 'replace PUT');
    const done = await complete(authA, rep.body.assetId);
    expectStatus(done, 201, 'replace complete');
    console.log(`[dbg T16] photoAssetId=${photoAssetId} newAssetId=${rep.body.assetId} doneStatus=${done.body?.status}`);
    const old = await prisma.fileAsset.findUnique({ where: { id: photoAssetId } });
    assert(old && old.status === 'RETIRING', `old asset status ${old ? old.status : 'ROW MISSING'}`);
    const refreshed = await prisma.student.findUnique({ where: { id: student.id } });
    assert(refreshed.photoAssetId === rep.body.assetId, 'student pointer moved to replacement');
    replacedInto = rep.body.assetId;
  });

  await check('T17 delete after reference cleared purges objects and tombstones row', async () => {
    await prisma.student.update({ where: { id: student.id }, data: { photoAssetId: null } });
    const del = await api.delete(`/api/v1/storage/assets/${attachmentAssetId}`).set(authA);
    expectStatus(del, 200, 'delete unreferenced pdf');
    assert(del.body.status === 'DELETED', 'DELETED status returned');
    const row = await prisma.fileAsset.findUnique({ where: { id: attachmentAssetId } });
    assert(row.status === 'DELETED' && row.deletedAt, 'tombstone with deletedAt');
    const gone = await api.get(`/api/v1/storage/assets/${attachmentAssetId}`).set(authA);
    expectStatus(gone, 404, 'deleted asset GET');
    assert(!fs.existsSync(localFilePath(LOCAL_DIR, row.bucket, row.storageKey)), 'object file left on disk');
  });

  await check('T18 cleanupExpired deletes expired pending uploads and due retiring assets', async () => {
    const init = await api.post('/api/v1/storage/uploads/init').set(authA).send({
      purpose: 'STUDENT_PHOTO',
      fileName: 'abandoned.png',
      mimeType: 'image/png',
      sizeBytes: 5000,
    });
    expectStatus(init, 201, 'abandoned init');
    createdAssetIds.push(init.body.assetId);
    await prisma.fileAsset.update({
      where: { id: init.body.assetId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    console.log(`[dbg T18] photoAssetId=${photoAssetId} pendingAssetId=${init.body.assetId}`);
    const retiringOld = await prisma.fileAsset.findUnique({ where: { id: photoAssetId } });
    assert(retiringOld, `T16 photo asset row missing at T18 (photoAssetId=${photoAssetId})`);
    await prisma.fileAsset.update({
      where: { id: photoAssetId },
      data: { metadata: { ...(retiringOld.metadata || {}), retireAt: new Date(Date.now() - 60_000).toISOString() } },
    });
    const summary = await storage.cleanupExpired();
    assert(summary.removedPending >= 1, `removedPending ${summary.removedPending}`);
    assert(summary.removedRetiring >= 1, `removedRetiring ${summary.removedRetiring}`);
    const gone = await prisma.fileAsset.findUnique({ where: { id: init.body.assetId } });
    assert(gone.status === 'DELETED', 'expired pending tombstoned');
    const retireGone = await prisma.fileAsset.findUnique({ where: { id: photoAssetId } });
    assert(retireGone.status === 'DELETED', 'due retiring asset purged');
  });

  await check('T19 local token security: forged, expired and action-mismatched tokens rejected', async () => {
    const cfg = storageConfig.get();
    const key = `schools/${schoolA.id}/students/photos/forged/original.png`;
    const forged = createLocalStorageToken(
      { action: 'put', bucket, key, exp: Date.now() + 600_000, contentType: 'image/png' },
      'the-wrong-secret',
    );
    const r1 = await api
      .put(`/api/v1/storage/local/upload?token=${encodeURIComponent(forged)}`)
      .set('Content-Type', 'image/png')
      .send(PNG_BUFFER);
    expectStatus(r1, 400, 'forged token PUT');
    const expired = createLocalStorageToken(
      { action: 'put', bucket, key, exp: Date.now() - 600_000, contentType: 'image/png' },
      cfg.localSigningSecret,
    );
    const r2 = await api
      .put(`/api/v1/storage/local/upload?token=${encodeURIComponent(expired)}`)
      .set('Content-Type', 'image/png')
      .send(PNG_BUFFER);
    expectStatus(r2, 400, 'expired token PUT');
    const validPut = createLocalStorageToken(
      { action: 'put', bucket, key, exp: Date.now() + 600_000, contentType: 'image/png' },
      cfg.localSigningSecret,
    );
    const r3 = await api
      .put(`/api/v1/storage/local/upload?token=${encodeURIComponent(validPut)}`)
      .set('Content-Type', 'image/png')
      .send(PNG_BUFFER);
    expectStatus(r3, 200, 'valid token PUT');
    const [payload] = validPut.split('.');
    const tampered = `${payload}.${'A'.repeat(43)}`;
    const r4 = await api.get(`/api/v1/storage/local/object?token=${encodeURIComponent(tampered)}`);
    expectStatus(r4, 400, 'tampered signature GET');
    const asGet = createLocalStorageToken(
      { action: 'get', bucket, key, exp: Date.now() + 600_000, contentType: 'image/png' },
      cfg.localSigningSecret,
    );
    const r5 = await api
      .put(`/api/v1/storage/local/upload?token=${encodeURIComponent(asGet)}`)
      .set('Content-Type', 'image/png')
      .send(PNG_BUFFER);
    expectStatus(r5, 400, 'get-action token cannot PUT (action binding)');
    await fs.promises.rm(localFilePath(LOCAL_DIR, bucket, key), { force: true });
    await fs.promises.rm(`${localFilePath(LOCAL_DIR, bucket, key)}.meta.json`, { force: true });
  });

  await check('T20 unauthenticated storage API access blocked', async () => {
    const init = await api.post('/api/v1/storage/uploads/init').send({
      purpose: 'STUDENT_PHOTO',
      fileName: 'anon.png',
      mimeType: 'image/png',
      sizeBytes: 100,
    });
    assert(init.status === 401 || init.status === 403, `anon init status ${init.status}`);
    const asset = await api.get(`/api/v1/storage/assets/${logoAssetId}`);
    assert(asset.status === 401 || asset.status === 403, `anon asset GET status ${asset.status}`);
  });

  await check('T21 DB stores references only: no binary columns in schema, metadata row shape', async () => {
    const row = await prisma.fileAsset.findUnique({ where: { id: logoAssetId } });
    assert(row.storageKey && row.bucket && row.checksumSha256, 'reference fields present');
    const schema = fs.readFileSync(path.resolve(__dirname, '../prisma/schema.prisma'), 'utf8');
    const bytesFields = schema.split('\n').filter((line) => /^\s*\w+\s+Bytes(\[\])?/.test(line));
    assert(bytesFields.length === 0, `Bytes columns found: ${bytesFields.join(' | ')}`);
  });

  await check('T22 public CDN delivery path + unconfigured-CDN guard (S3 branch)', async () => {
    const cfg = storageConfig.get();
    const original = { ...cfg };
    try {
      cfg.provider = 's3';
      cfg.cdnBaseUrl = null;
      await prisma.fileAssetVariant.updateMany({ where: { fileAssetId: logoAssetId }, data: { isPublic: true } });
      let rejectedAsExpected = false;
      try {
        await storage.getAsset(schoolA.id, { id: adminA.user.id, roles: ['SCHOOL_ADMIN'] }, logoAssetId);
      } catch (error) {
        rejectedAsExpected = error?.constructor?.name === 'BadRequestException';
        if (!rejectedAsExpected) throw error;
      }
      assert(rejectedAsExpected, 'public variant without CDN base must raise BadRequest');
      cfg.cdnBaseUrl = 'https://cdn.example.test';
      const publicVariant = await prisma.fileAssetVariant.findFirst({
        where: { fileAssetId: logoAssetId, isPublic: true, variant: 'DISPLAY' },
      });
      const asset = await storage.getAsset(schoolA.id, { id: adminA.user.id, roles: ['SCHOOL_ADMIN'] }, logoAssetId);
      assert(
        asset.url === `https://cdn.example.test/${publicVariant.storageKey}`,
        `CDN url ${asset.url}`,
      );
      assert(asset.urlExpiresAt === null, 'public CDN URL has no expiry');
    } finally {
      Object.assign(cfg, original);
      await prisma.fileAssetVariant.updateMany({ where: { fileAssetId: logoAssetId }, data: { isPublic: false } });
    }
  });

  // ---------- newly integrated modules ----------

  await check('T26 serverStore: backup-style asset stores, reads back and retires immediately', async () => {
    const payload = Buffer.from('backup-archive-bytes-'.repeat(64), 'utf8');
    const asset = await storage.serverStore(schoolA.id, {
      purpose: 'SCHOOL_BACKUP',
      fileName: 'SA-backup.json.gz.enc',
      mimeType: 'application/octet-stream',
      buffer: payload,
      ownerUserId: adminA.user.id,
    });
    createdAssetIds.push(asset.id);
    assert(asset.status === 'READY' && asset.visibility === 'PRIVATE', 'serverStore row state');
    assert(asset.category === 'backups' && asset.storageKey.includes(`schools/${schoolA.id}/backups/`), 'key layout');
    assert(fs.existsSync(localFilePath(LOCAL_DIR, asset.bucket, asset.storageKey)), 'object written');
    const readBack = await storage.readAssetBufferForServer(schoolA.id, asset.id, 'ORIGINAL');
    assert(Buffer.compare(readBack, payload) === 0, 'read-back mismatch');
    const retired = await storage.retireIfUnreferenced(schoolA.id, asset.id, 0);
    assert(retired === true, 'retire returned false');
    const row = await prisma.fileAsset.findUnique({ where: { id: asset.id } });
    assert(row.status === 'DELETED', `post-retire status ${row.status}`);
    assert(!fs.existsSync(localFilePath(LOCAL_DIR, asset.bucket, asset.storageKey)), 'object left on disk');
  });

  await check('T27 transport vehicle documents: bind, purpose guard, reference-blocked delete, asset cleanup on document delete', async () => {
    const authOfficer = { Authorization: `Bearer ${officerA.token}`, 'x-school-id': schoolA.id };
    const vehicle = await prisma.vehicle.create({
      data: { schoolId: schoolA.id, registrationNumber: `RG-${unique}`, seatingCapacity: 14 },
    });
    const staff = await prisma.staff.create({
      data: {
        schoolId: schoolA.id,
        firstName: 'Kofi',
        lastName: 'Driver',
        userId: officerA.user.id,
        phone: `+233000${Date.now().toString().slice(-7)}`,
      },
    });
    const driver = await prisma.driver.create({
      data: {
        schoolId: schoolA.id,
        staffId: staff.id,
        licenseNumber: `DL-${unique}`,
        licenseClass: 'C',
        licenseExpiry: new Date('2030-01-01'),
      },
    });

    const doc = await upload({
      headers: authOfficer,
      purpose: 'VEHICLE_DOCUMENT',
      fileName: 'insurance.pdf',
      mimeType: 'application/pdf',
      buffer: PDF_BUFFER,
    });
    expectStatus(doc.put, 200, 'vehicle doc PUT');
    const ready = await complete(authOfficer, doc.assetId);
    expectStatus(ready, 201, 'vehicle doc complete');

    const badVehicle = await api
      .post('/api/v1/transport/vehicles/00000000-0000-0000-0000-000000000000/documents')
      .set(authA)
      .send({ type: 'INSURANCE', fileAssetId: doc.assetId });
    expectStatus(badVehicle, 404, 'document for unknown vehicle');

    const created = await api
      .post(`/api/v1/transport/vehicles/${vehicle.id}/documents`)
      .set(authA)
      .send({ type: 'INSURANCE', documentNumber: `INS-${unique}`, fileAssetId: doc.assetId });
    expectStatus(created, 201, 'add vehicle document');
    const row = await prisma.fileAsset.findUnique({ where: { id: doc.assetId } });
    assert(row.purpose === 'VEHICLE_DOCUMENT' && row.status === 'READY', 'asset state');
    assert(created.body.fileUrl && created.body.fileUrl !== row.storageKey, 'response fileUrl resolved from asset');
    assert(created.body.fileAssetId === doc.assetId, 'fileAssetId returned');

    const blockedDelete = await api.delete(`/api/v1/storage/assets/${doc.assetId}`).set(authA);
    expectStatus(blockedDelete, 409, 'delete referenced vehicle doc asset');

    const driverDoc = await api
      .post(`/api/v1/transport/drivers/${driver.id}/documents`)
      .set(authA)
      .send({ type: 'LICENSE', fileAssetId: doc.assetId });
    expectStatus(driverDoc, 400, 'vehicle asset rejected for driver document (purpose mismatch)');

    const listed = await api.get(`/api/v1/transport/vehicles/${vehicle.id}/documents`).set(authOfficer);
    expectStatus(listed, 200, 'list vehicle documents');
    assert(listed.body.length === 1, 'one document listed');

    const removed = await api
      .delete(`/api/v1/transport/vehicle-documents/${created.body.id}`)
      .set(authA);
    expectStatus(removed, 200, 'delete vehicle document');
    const after = await prisma.fileAsset.findUnique({ where: { id: doc.assetId } });
    assert(after.status === 'RETIRING' || after.status === 'DELETED', `asset after doc delete: ${after.status}`);
    assert(!after.uploadedById || after.uploadedById === officerA.user.id, 'uploader recorded');

    await prisma.driver.delete({ where: { id: driver.id } });
    await prisma.staff.delete({ where: { id: staff.id } });
    await prisma.vehicle.delete({ where: { id: vehicle.id } });
  });

  await check('T28 applicant may init ADMISSION_DOCUMENT upload; staff-only attach stays enforced', async () => {
    const authOwner = { Authorization: `Bearer ${ownerC.token}`, 'x-school-id': schoolA.id };
    const init = await api.post('/api/v1/storage/uploads/init').set(authOwner).send({
      purpose: 'ADMISSION_DOCUMENT',
      fileName: 'birth-certificate.pdf',
      mimeType: 'application/pdf',
      sizeBytes: PDF_BUFFER.length,
    });
    expectStatus(init, 201, 'teacher init admission doc (uploadRoles "*")');
    createdAssetIds.push(init.body.assetId);
    const badUuid = '00000000-0000-0000-0000-000000000000';
    const attach = await api
      .post(`/api/v1/admissions/applications/${badUuid}/documents`)
      .set(authA)
      .send({ documentType: 'BIRTH_CERT', title: 'Birth certificate', fileAssetId: init.body.assetId });
    expectStatus(attach, 404, 'attach to unknown application is tenant-checked');
  });

  // ---------- config boundary (isolated child processes) ----------

  await check('T23 R2 config: full credentials resolve provider=r2, region=auto, CDN enabled', async () => {
    const out = runConfigChild({
      STORAGE_PROVIDER: 'r2',
      R2_ACCOUNT_ID: 'acct123',
      R2_ACCESS_KEY_ID: 'ak',
      R2_SECRET_ACCESS_KEY: 'sk',
      R2_BUCKET: 'private-assets',
      R2_PUBLIC_BUCKET: 'public-assets',
      R2_CDN_BASE_URL: 'https://cdn.school.test/',
    });
    assert(out.provider === 'r2', `provider ${out.provider}`);
    assert(out.region === 'auto', `region ${out.region}`);
    assert(out.endpoint === 'https://acct123.r2.cloudflarestorage.com', `endpoint ${out.endpoint}`);
    assert(out.bucket === 'private-assets' && out.publicBucket === 'public-assets', 'buckets');
    assert(out.cdnBaseUrl === 'https://cdn.school.test', `cdn trailing slash ${out.cdnBaseUrl}`);
    assert(out.publicCdnEnabled === true, 'publicCdnEnabled');
  });

  await check('T24 R2 auto-detection without explicit STORAGE_PROVIDER', async () => {
    const out = runConfigChild({
      R2_ACCESS_KEY_ID: 'ak',
      R2_SECRET_ACCESS_KEY: 'sk',
      R2_ACCOUNT_ID: 'acct123',
      R2_BUCKET: 'b',
    });
    assert(out.provider === 'r2', `provider ${out.provider}`);
    assert(out.publicCdnEnabled === false, 'cdn disabled without public bucket');
  });

  await check('T25 missing R2 credentials: dev falls back to local, production boot fails', async () => {
    const dev = runConfigChild({ STORAGE_PROVIDER: 'r2', R2_BUCKET: 'b' }, 'development');
    assert(dev.provider === 'local', `dev provider ${dev.provider}`);
    assert(dev.bucket === 'schoolma-local', `fallback bucket ${dev.bucket}`);
    assert(dev.accessKeyId === null, 'credentials cleared on fallback');
    const prod = runConfigChild({ STORAGE_PROVIDER: 'r2', R2_BUCKET: 'b' }, 'production');
    assert(prod.threw === true, 'production boot must refuse misconfigured provider');
  });

  // ---------- teardown ----------
  console.log('\n--- teardown ---');
  await prisma.student
    .update({ where: { id: student.id }, data: { photoAssetId: null, userId: null } })
    .catch(() => undefined);
  const schoolIds = [schoolA.id, schoolB.id];
  await prisma.fileAssetVariant.deleteMany({ where: { fileAsset: { schoolId: { in: schoolIds } } } });
  await prisma.fileAsset.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.auditLog.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
  const fixtureVehicles = await prisma.vehicle
    .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
    .catch(() => []);
  const fixtureDrivers = await prisma.driver
    .findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })
    .catch(() => []);
  await prisma.vehicleDocument
    .deleteMany({ where: { vehicleId: { in: fixtureVehicles.map((v) => v.id) } } })
    .catch(() => undefined);
  await prisma.driverDocument
    .deleteMany({ where: { driverId: { in: fixtureDrivers.map((d) => d.id) } } })
    .catch(() => undefined);
  await prisma.driver.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
  await prisma.vehicle.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
  await prisma.staff.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
  await prisma.student.deleteMany({ where: { schoolId: { in: schoolIds } } });
  const users = await prisma.user.findMany({
    where: { email: { contains: `.${unique}@school.test` } },
    select: { id: true },
  });
  const userIds = users.map((u) => u.id);
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.schoolMembership.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.school.updateMany({
    where: { id: { in: schoolIds } },
    data: { logoAssetId: null, signatureAssetId: null, stampAssetId: null, backgroundAssetId: null },
  });
  await prisma.school.deleteMany({ where: { id: { in: schoolIds } } });

  const leftoverAssets = await prisma.fileAsset.count({ where: { schoolId: { in: schoolIds } } });
  const leftoverUsers = await prisma.user.count({ where: { id: { in: userIds } } });
  const leftoverSchools = await prisma.school.count({ where: { id: { in: schoolIds } } });
  await prisma.$disconnect();
  await app.close();
  fs.rmSync(LOCAL_DIR, { recursive: true, force: true });

  console.log('\n--- summary ---');
  console.log(`${results.filter((r) => r.ok).length}/${results.length} checks passed`);
  console.log(
    `teardown leftovers: assets=${leftoverAssets} users=${leftoverUsers} schools=${leftoverSchools}`,
  );
  if (failures > 0 || leftoverAssets + leftoverUsers + leftoverSchools > 0) {
    process.exitCode = 1;
  }
})().catch((error) => {
  console.error('SCRIPT ERROR:', error);
  failures += 1;
  process.exitCode = 1;
});
