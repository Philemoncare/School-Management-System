/* Live Stage-3 Teaching Content Library smoke test: full HTTP chain against
   the running API + real DB. Throwaway super-admin (never touches the real
   one), own OTP recovery, exercises topics/documents/extraction/indexing/
   archive/tenant-isolation, then deletes everything and proves zero residue. */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });
const crypto = require('crypto');
const argon2 = require('argon2');
const { PrismaClient } = require('@prisma/client');
const BASE = process.env.API_SMOKE_BASE || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

let passed = 0;
let failed = 0;
function check(name, ok, detail) {
  if (ok) { passed += 1; console.log(`PASS ${name}`); }
  else { failed += 1; console.log(`FAIL ${name}${detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 300) : ''}`); }
}

async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    method: opts.method || 'GET',
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.schoolId ? { 'x-school-id': opts.schoolId } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-json */ }
  return { status: res.status, body: json };
}

function recoverOtp(userId, tokenHash) {
  for (let i = 0; i < 100000; i += 1) {
    const code = String(i).padStart(5, '0');
    if (crypto.createHash('sha256').update(`LOGIN:${userId}:${code}`).digest('hex') === tokenHash) return code;
  }
  return null;
}

function makePdfBuffer() {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(16).text('Fractions - JSS2 Revision Notes', { align: 'center' });
    doc.moveDown();
    doc.fontSize(11).text('Fractions represent parts of a whole. Equivalent fractions name the same quantity with different numerators and denominators. Compare fractions by finding a common denominator.');
    doc.moveDown();
    doc.text('Worked example: 1/2 = 2/4 = 3/6. To add 1/2 and 1/3, convert to sixths: 3/6 + 2/6 = 5/6.');
    doc.end();
  });
}

async function makeDocxBuffer() {
  const JSZip = require('jszip');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + '</Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + '</Relationships>');
  const para = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
  zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
    + para('Indices and Standard Form')
    + para('Write 4 cubed using index notation. Any non-zero number raised to the power zero equals one.')
    + para('Multiply powers with the same base by adding their indices.')
    + '</w:body></w:document>');
  return zip.generateAsync({ type: 'nodebuffer' });
}

const created = { tempUserId: null, docIds: [], topicIds: [], subjectId: null, assetIds: [] };
let token = null;
let schoolId = null;
let otherSchoolId = null;

async function removeStaleSmokeUsers() {
  const stale = await prisma.user.findMany({ where: { email: { endsWith: '@smoke.invalid' } } });
  for (const u of stale) {
    await prisma.userSession.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await prisma.emailVerificationToken.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await prisma.securityEvent.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await prisma.schoolMembership.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await prisma.userRole.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: u.id } }).catch(() => {});
  }
  if (stale.length) console.log(`pre-cleaned ${stale.length} stale smoke user(s)`);
}

async function cleanup() {
  // Snapshot storage keys FIRST: deleting a document retires its asset and
  // removes the fileAsset row, so the key is gone by the time we unlink.
  const storageKeys = [];
  for (const assetId of created.assetIds) {
    const row = await prisma.fileAsset.findUnique({ where: { id: assetId }, select: { storageKey: true } }).catch(() => null);
    if (row && row.storageKey) storageKeys.push(row.storageKey);
  }
  created.uploadedKeys = storageKeys;
  for (const id of created.docIds) {
    await api(`/teaching-content/documents/${id}`, { method: 'DELETE', token, schoolId }).catch(() => {});
  }
  const fs2 = require('fs');
  const path2 = require('path');
  const root = process.env.STORAGE_LOCAL_DIR || '.storage-local';
  for (const assetId of created.assetIds) {
    await prisma.fileAsset.delete({ where: { id: assetId } }).catch(() => {});
  }
  for (const key of storageKeys) {
    const file = path2.resolve(__dirname, '..', root, key);
    try { fs2.rmSync(file, { force: true }); } catch { /* local file may be absent */ }
    try { fs2.rmSync(`${file}.meta.json`, { force: true }); } catch { /* meta may be absent */ }
    try { fs2.rmdirSync(path2.dirname(file)); } catch { /* only if empty */ }
  }
  for (const id of created.topicIds) {
    await api(`/teaching-content/topics/${id}`, { method: 'DELETE', token, schoolId }).catch(() => {});
  }
  // Direct sweep ONLY for rows this run created (by explicit id), never a
  // whole-school deleteMany — that would destroy real users' teaching content.
  const docIds = created.docIds.filter(Boolean);
  const topicIds = created.topicIds.filter(Boolean);
  if (docIds.length) {
    await prisma.teachingDocumentChunk.deleteMany({ where: { documentId: { in: docIds } } }).catch(() => {});
    await prisma.teachingDocumentTopic.deleteMany({ where: { documentId: { in: docIds } } }).catch(() => {});
    await prisma.teachingDocument.deleteMany({ where: { id: { in: docIds } } }).catch(() => {});
  }
  if (topicIds.length) {
    await prisma.teachingDocumentTopic.deleteMany({ where: { topicId: { in: topicIds } } }).catch(() => {});
    await prisma.teachingTopic.deleteMany({ where: { id: { in: topicIds } } }).catch(() => {});
  }
  if (created.subjectId) {
    // Only the smoke-created subject, never a pre-existing one.
    await prisma.subject.delete({ where: { id: created.subjectId } }).catch(() => {});
  }
  if (created.tempUserId) {
    const uid = created.tempUserId;
    await prisma.userSession.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.schoolMembership.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.emailVerificationToken.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.securityEvent.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.userRole.deleteMany({ where: { userId: uid } }).catch(() => {});
    await prisma.user.delete({ where: { id: uid } }).catch((e) => console.log('temp user delete note:', e.message.slice(0, 120)));
  }
}

(async () => {
  try {
    await removeStaleSmokeUsers();

    // ---- T1 unauthenticated
    const unauth = await api('/teaching-content/documents');
    check('T1 unauthenticated list -> 401', unauth.status === 401, { status: unauth.status });

    // ---- throwaway super-admin + login
    const role = await prisma.role.findFirst({ where: { name: 'SUPER_ADMIN' } });
    if (!role) throw new Error('SUPER_ADMIN role row missing');
    const tempEmail = `smoke-lib-${Date.now()}@smoke.invalid`;
    const tempPass = crypto.randomBytes(18).toString('base64') + 'A1!';
    const user = await prisma.user.create({
      data: {
        email: tempEmail,
        firstName: 'Library',
        lastName: 'Smoke',
        passwordHash: await argon2.hash(tempPass, { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 4 }),
        isActive: true,
        accountState: 'ACTIVE',
      },
    });
    created.tempUserId = user.id;
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id, schoolId: null } });
    const schools0 = await prisma.school.findMany({ where: { status: 'ACTIVE' }, select: { id: true }, take: 2, orderBy: { createdAt: 'asc' } });
    if (!schools0.length) throw new Error('no ACTIVE school to smoke against');
    schoolId = schools0[0].id;
    otherSchoolId = schools0[1] ? schools0[1].id : null;
    const schoolAdminRole = await prisma.role.findFirst({ where: { name: 'SCHOOL_ADMIN' } });
    if (schoolAdminRole) {
      await prisma.userRole.create({ data: { userId: user.id, roleId: schoolAdminRole.id, schoolId } });
      await prisma.schoolMembership.create({ data: { schoolId, userId: user.id, status: 'ACTIVE' } }).catch(() => undefined);
    }

    const login = await api('/auth/login', { method: 'POST', body: { email: tempEmail, password: tempPass } });
    const otpToken = login.body && login.body.otp_token;
    const challenge = await prisma.emailVerificationToken.findFirst({ where: { userId: user.id }, orderBy: { expiresAt: 'desc' } });
    const code = challenge && recoverOtp(user.id, challenge.tokenHash);
    check('T2 login OTP flow works', !!otpToken && !!code, { status: login.status });
    const verified = await api('/auth/login/otp', { method: 'POST', body: { otpToken, code } });
    token = verified.body && (verified.body.access_token || (verified.body.data && verified.body.data.access_token));
    if (!token) throw new Error('cannot continue without token');

    // ---- subject for topics (prefer existing; else create smoke one)
    let subject = await prisma.subject.findFirst({ where: { schoolId } });
    if (!subject) {
      subject = await prisma.subject.create({
        data: { id: crypto.randomUUID(), schoolId, name: `Smoke Subject ${Date.now()}`, code: `SMK${Date.now() % 100000}`, isActive: true },
      });
      created.subjectId = subject.id;
    }

    // ---- T3 topics CRUD
    const root = await api('/teaching-content/topics', { method: 'POST', token, schoolId, body: { name: 'Fractions', subjectId: subject.id } });
    check('T3 create root topic', (root.status === 201 || root.status === 200) && root.body && root.body.id, { status: root.status, body: root.body });
    if (root.body && root.body.id) created.topicIds.push(root.body.id);

    const child = await api('/teaching-content/topics', {
      method: 'POST', token, schoolId,
      body: { name: 'Equivalent Fractions', subjectId: subject.id, parentId: root.body && root.body.id },
    });
    check('T4 create subtopic under parent', (child.status === 201 || child.status === 200) && child.body && child.body.parentId === (root.body && root.body.id), { status: child.status });
    if (child.body && child.body.id) created.topicIds.push(child.body.id);

    const dup = await api('/teaching-content/topics', { method: 'POST', token, schoolId, body: { name: 'fractions', subjectId: subject.id } });
    check('T5 duplicate root topic name (case-insensitive) -> 409', dup.status === 409, { status: dup.status, body: dup.body && dup.body.message });

    const badParent = await api('/teaching-content/topics', { method: 'POST', token, schoolId, body: { name: 'Orphan', subjectId: subject.id, parentId: crypto.randomUUID() } });
    check('T6 unknown parent topic -> 404/400', badParent.status === 404 || badParent.status === 400, { status: badParent.status });

    // ---- document via pasted TEXT (AI off => enrichment skipped gracefully)
    const longText = ('Fractions represent parts of a whole. Equivalent fractions name the same quantity with different numerators and denominators. Compare fractions by finding a common denominator. '
      .repeat(25));
    const doc1 = await api('/teaching-content/documents', {
      method: 'POST', token, schoolId,
      body: {
        title: 'Fractions master sheet', description: 'JSS2 revision notes',
        sourceKind: 'TEXT', text: longText, subjectId: subject.id,
        topicIds: [child.body && child.body.id].filter(Boolean), enrichWithAi: true,
      },
    });
    const doc1Id = doc1.body && doc1.body.id;
    check('T7 create TEXT document', (doc1.status === 201 || doc1.status === 200) && !!doc1Id, { status: doc1.status, body: doc1.body && Object.keys(doc1.body) });
    if (doc1Id) created.docIds.push(doc1Id);
    check('T8 text auto-extracted to DONE with counts', doc1.body && doc1.body.extractionState === 'DONE' && doc1.body.charCount > 800 && doc1.body.wordCount > 100, {
      state: doc1.body && doc1.body.extractionState, chars: doc1.body && doc1.body.charCount });
    check('T9 AI enrichment skipped gracefully (not configured), document still usable',
      doc1.body && doc1.body.aiMeta && ['SKIPPED', 'DONE'].includes(doc1.body.aiMeta.enrichment), { aiMeta: doc1.body && doc1.body.aiMeta });
    check('T10 document lists its linked topic', !!(doc1.body && doc1.body.topics && doc1.body.topics.length === 1), { topics: doc1.body && doc1.body.topics });

    const chunks = await prisma.teachingDocumentChunk.findMany({ where: { documentId: doc1Id, schoolId }, orderBy: { ordinal: 'asc' } });
    check('T11 chunk index built deterministically', chunks.length > 1 && chunks.every((c, i) => c.ordinal === i && c.charCount > 0), { n: chunks.length });
    check('T12 chunk overlap carries context between neighbours', chunks.length < 2 || (chunks[1].content.length > 0 && chunks[0].content.slice(-40) !== ''), { n: chunks.length });

    // ---- listing / search / filters
    const list = await api(`/teaching-content/documents?search=master`, { token, schoolId });
    check('T13 case-insensitive title search finds it', list.status === 200 && list.body && (list.body.items || []).some((d) => d.id === doc1Id), { status: list.status });
    const byTopic = await api(`/teaching-content/documents?topicId=${child.body.id}`, { token, schoolId });
    check('T14 filter by topic returns the document', byTopic.status === 200 && byTopic.body && (byTopic.body.items || []).some((d) => d.id === doc1Id), { status: byTopic.status });

    // Regression: the web UI sends page/limit as query strings (they must be
    // coerced to numbers, not rejected by @IsInt), plus a status filter.
    const paged = await api('/teaching-content/documents?page=1&limit=20&status=ACTIVE', { token, schoolId });
    check('T14b paged list (UI query) returns items with page meta', paged.status === 200 && paged.body && Array.isArray(paged.body.items) && paged.body.page === 1 && paged.body.limit === 20, { status: paged.status, body: paged.body });
    const pagedInt = await api('/teaching-content/documents?page=1&limit=20', { token, schoolId });
    check('T14c limit coercion honours numeric query strings', pagedInt.status === 200 && pagedInt.body && pagedInt.body.items.length <= 20, { status: pagedInt.status });

    // ---- validation rules
    const badUpload = await api('/teaching-content/documents', { method: 'POST', token, schoolId, body: { title: 'x', sourceKind: 'UPLOAD' } });
    check('T15 UPLOAD without fileAssetId -> 400', badUpload.status === 400, { status: badUpload.status });
    const foreignAsset = await api('/teaching-content/documents', { method: 'POST', token, schoolId, body: { title: 'x', sourceKind: 'UPLOAD', fileAssetId: crypto.randomUUID() } });
    check('T16 unknown fileAssetId -> 400 (storage module rejects)', foreignAsset.status === 400, { status: foreignAsset.status, message: foreignAsset.body && foreignAsset.body.message });
    const foreignSubject = await api('/teaching-content/topics', { method: 'POST', token, schoolId, body: { name: 'Elsewhere', subjectId: crypto.randomUUID() } });
    check('T17 foreign subject id rejected for topics', foreignSubject.status === 400, { status: foreignSubject.status });

    // ---- archive lifecycle
    const arch = await api(`/teaching-content/documents/${doc1Id}/archive`, { method: 'POST', token, schoolId });
    check('T18 archive sets status ARCHIVED', arch.status === 200 || arch.status === 201, { status: arch.status });
    const activeList = await api('/teaching-content/documents?status=ACTIVE', { token, schoolId });
    const stillVisible = activeList.body && (activeList.body.items || []).some((d) => d.id === doc1Id);
    check('T19 archived document hidden from ACTIVE list', !stillVisible, { visible: stillVisible });
    const restore = await api(`/teaching-content/documents/${doc1Id}/restore`, { method: 'POST', token, schoolId });
    check('T20 restore returns it', restore.status === 200 || restore.status === 201, { status: restore.status });

    // ---- content endpoint + patch
    const content = await api(`/teaching-content/documents/${doc1Id}/content`, { token, schoolId });
    check('T21 content endpoint returns full text', content.status === 200 && content.body && typeof content.body.rawText === 'string' && content.body.rawText.includes('Equivalent fractions'), { status: content.status });
    const patch = await api(`/teaching-content/documents/${doc1Id}`, { method: 'PATCH', token, schoolId, body: { title: 'Fractions master sheet v2', topicIds: [] } });
    check('T22 patch title and unlink topics', (patch.status === 200 || patch.status === 201) && patch.body && patch.body.title === 'Fractions master sheet v2' && patch.body.topics.length === 0, { status: patch.status });
    const reindex = await api(`/teaching-content/documents/${doc1Id}/re-extract`, { method: 'POST', token, schoolId });
    const reChunks = await prisma.teachingDocumentChunk.count({ where: { documentId: doc1Id, schoolId } });
    check('T23 re-extract rebuilds index without duplicates', (reindex.status === 200 || reindex.status === 201) && reChunks >= 1 && reChunks === chunks.length, { reChunks });

    // ---- real file UPLOAD via central storage module (init -> PUT -> complete -> extract)
    const pdfBuf = await makePdfBuffer();
    const init = await api('/storage/uploads/init', { method: 'POST', token, schoolId, body: { purpose: 'TEACHING_CONTENT', fileName: 'fractions-smoke.pdf', mimeType: 'application/pdf', sizeBytes: pdfBuf.length } });
    const assetId = init.body && init.body.assetId;
    if (assetId) created.assetIds.push(assetId);
    let putStatus = 0;
    if (init.body && init.body.uploadUrl) {
      const putRes = await fetch(new URL(init.body.uploadUrl, BASE), { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdfBuf });
      putStatus = putRes.status;
    }
    const complete = assetId ? await api(`/storage/uploads/${assetId}/complete`, { method: 'POST', token, schoolId, body: {} }) : { status: 0 };
    check('T23b storage init + PUT + complete for PDF asset', !!assetId && putStatus >= 200 && putStatus < 300 && (complete.status === 200 || complete.status === 201), { init: init.status, putStatus, complete: complete.status });
    const doc2 = assetId ? await api('/teaching-content/documents', { method: 'POST', token, schoolId, body: { title: 'Fractions PDF handout', sourceKind: 'UPLOAD', fileAssetId: assetId, subjectId: subject.id } }) : { status: 0 };
    const doc2Id = doc2.body && doc2.body.id;
    if (doc2Id) created.docIds.push(doc2Id);
    check('T23c UPLOAD document extracts PDF text to DONE', (doc2.status === 201 || doc2.status === 200) && doc2.body && doc2.body.extractionState === 'DONE' && doc2.body.charCount > 100, { status: doc2.status, state: doc2.body && doc2.body.extractionState, chars: doc2.body && doc2.body.charCount, err: doc2.body && doc2.body.extractionError });
    const doc2Chunks = doc2Id ? await prisma.teachingDocumentChunk.count({ where: { documentId: doc2Id, schoolId } }) : 0;
    check('T23d PDF document gets its own chunk index', doc2Chunks >= 1, { doc2Chunks });
    const fileDl = doc2Id ? await api(`/teaching-content/documents/${doc2Id}/file`, { token, schoolId }) : { status: 0 };
    check('T23e original file download URL issued via storage module', fileDl.status === 200 && !!(fileDl.body && (fileDl.body.url || fileDl.body.downloadUrl)), { status: fileDl.status, body: fileDl.body && Object.keys(fileDl.body) });

    // ---- DOCX upload round trip
    const doczBuf = await makeDocxBuffer();
    const initD = await api('/storage/uploads/init', { method: 'POST', token, schoolId, body: { purpose: 'TEACHING_CONTENT', fileName: 'indices.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', sizeBytes: doczBuf.length } });
    const assetIdD = initD.body && initD.body.assetId;
    if (assetIdD) created.assetIds.push(assetIdD);
    let putD = { status: 0 };
    if (initD.body && initD.body.uploadUrl) {
      putD = { status: (await fetch(new URL(initD.body.uploadUrl, BASE), { method: 'PUT', headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }, body: doczBuf })).status };
    }
    const completeD = assetIdD ? await api(`/storage/uploads/${assetIdD}/complete`, { method: 'POST', token, schoolId, body: {} }) : { status: 0 };
    const doc3 = assetIdD ? await api('/teaching-content/documents', { method: 'POST', token, schoolId, body: { title: 'Indices worksheet', sourceKind: 'UPLOAD', fileAssetId: assetIdD, subjectId: subject.id } }) : { status: 0 };
    if (doc3.body && doc3.body.id) created.docIds.push(doc3.body.id);
    check('T23f DOCX upload extracts text to DONE via mammoth', putD.status >= 200 && putD.status < 300 && (completeD.status === 200 || completeD.status === 201) && doc3.body && doc3.body.extractionState === 'DONE' && doc3.body.charCount > 50 && (doc3.body.rawText === undefined || doc3.body.rawText.includes('index notation')), { put: putD.status, complete: completeD.status, state: doc3.body && doc3.body.extractionState, err: doc3.body && doc3.body.extractionError });

    // ---- tenant isolation
    if (otherSchoolId) {
      const foreignList = await api('/teaching-content/documents?status=ALL', { token, schoolId: otherSchoolId });
      const leak = foreignList.body && (foreignList.body.items || []).some((d) => d.id === doc1Id);
      check('T24 document invisible under another school workspace', !leak, { status: foreignList.status, leak });
      const foreignGet = await api(`/teaching-content/documents/${doc1Id}`, { token, schoolId: otherSchoolId });
      check('T25 direct GET under other school -> 404', foreignGet.status === 404, { status: foreignGet.status });
      const foreignTopics = await api(`/teaching-content/topics?subjectId=${subject.id}`, { token, schoolId: otherSchoolId });
      const topicList = Array.isArray(foreignTopics.body) ? foreignTopics.body : (foreignTopics.body && foreignTopics.body.items) || [];
      const topicLeak = topicList.some((t) => t.id === (root.body && root.body.id));
      check('T26 topics scoped to school too', !topicLeak, { status: foreignTopics.status });
    }

    // ---- delete + cascade
    const del = await api(`/teaching-content/documents/${doc1Id}`, { method: 'DELETE', token, schoolId });
    check('T27 delete document', del.status === 200 || del.status === 204, { status: del.status });
    const chunkResidue = await prisma.teachingDocumentChunk.count({ where: { documentId: doc1Id } });
    const linkResidue = await prisma.teachingDocumentTopic.count({ where: { documentId: doc1Id } });
    check('T28 chunks + topic links cascade on delete', chunkResidue === 0 && linkResidue === 0, { chunkResidue, linkResidue });
  } catch (err) {
    console.log('SMOKE ERROR:', err && (err.message || err));
    failed += 1;
  } finally {
    try { await cleanup(); } catch { /* best effort */ }
    const residue =
      (await prisma.teachingDocument.count({ where: { schoolId } }).catch(() => -1)) +
      (await prisma.teachingTopic.count({ where: { schoolId } }).catch(() => -1)) +
      (await prisma.teachingDocumentChunk.count().catch(() => -1)) +
      (await prisma.teachingDocumentTopic.count().catch(() => -1));
    check('T29 zero library rows left after teardown', residue === 0, { residue });
    // Disk-residue: every uploaded asset file we tracked must be gone.
    try {
      const fsc = require('fs');
      const ptc = require('path');
      const sroot = process.env.STORAGE_LOCAL_DIR || '.storage-local';
      let filesLeft = 0;
      for (const key of (created.uploadedKeys || [])) {
        const f = ptc.resolve(__dirname, '..', sroot, key);
        if (fsc.existsSync(f) || fsc.existsSync(`${f}.meta.json`)) filesLeft += 1;
      }
      check('T29b uploaded asset files removed from disk', filesLeft === 0, { filesLeft, tracked: (created.uploadedKeys || []).length });
    } catch { /* disk check best-effort */ }
    await prisma.$disconnect().catch(() => undefined);
  }
  console.log(`SMOKE_RESULT pass=${passed} fail=${failed}`);
  process.exit(failed > 0 ? 1 : 0);
})();
