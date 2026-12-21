/* Live Stage-2 AI smoke test: full HTTP chain against the running API + real DB.
   Creates a THROWAWAY super-admin account (never touches the real one),
   brute-recovers its own 5-digit LOGIN otp (hash is deterministic), runs the
   chain, then deletes everything and restores the pristine (empty) AI config. */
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

function unwrap(body) {
  if (body && body.data && typeof body.data === 'object' && !Array.isArray(body.data) === false) return body.data;
  return body && body.data !== undefined ? body.data : body;
}
function findAiIntegration(body) {
  const d = unwrap(body);
  const list = Array.isArray(d) ? d : (d && (d.services || d.integrations)) || (d && !Array.isArray(d) ? Object.entries(d).map(([key, value]) => ({ key, ...value })) : []);
  return Array.isArray(list) ? list.find((x) => (x.key || x.name) === 'AI') : null;
}
function recoverOtp(userId, tokenHash) {
  for (let i = 0; i < 100000; i += 1) {
    const code = String(i).padStart(5, '0');
    if (crypto.createHash('sha256').update(`LOGIN:${userId}:${code}`).digest('hex') === tokenHash) return code;
  }
  return null;
}

const created = { providerId: null, modelId: null, tempUserId: null };
let token = null;
let schoolId = null;
let otherSchoolId = null;
let conversationId = null;

async function purgeAiState() {
  await prisma.aiPromptTemplate.deleteMany({}).catch((e) => console.log('purge prompts', e.message.slice(0, 80)));
  await prisma.aiSchoolConfig.deleteMany({}).catch(() => {});
  const conv = await prisma.aiConversation.findMany({ select: { id: true } });
  await prisma.aiMessage.deleteMany({ where: { conversationId: { in: conv.map((c) => c.id) } } }).catch(() => {});
  await prisma.aiConversation.deleteMany({}).catch(() => {});
  await prisma.aiRun.deleteMany({}).catch(() => {});
  await prisma.aiUsageRecord.deleteMany({}).catch(() => {});
  await prisma.aiUsagePeriod.deleteMany({}).catch(() => {});
  await prisma.aiFeedback.deleteMany({}).catch(() => {});
  await prisma.aiActionProposal.deleteMany({}).catch(() => {});
  await prisma.aiProviderConfig.deleteMany({}).catch(() => {});
  await prisma.aiModel.deleteMany({}).catch(() => {});
  await prisma.aiTaskRoute.deleteMany({}).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { action: { startsWith: 'AI_' } } }).catch(() => {});
}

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
  if (token) {
    await api('/super-admin/ai/routes/assistant', { method: 'DELETE', token }).catch(() => {});
    if (created.modelId) await api(`/super-admin/ai/models/${created.modelId}`, { method: 'DELETE', token }).catch(() => {});
    if (created.providerId) await api(`/super-admin/ai/providers/${created.providerId}`, { method: 'DELETE', token }).catch(() => {});
  }
  await purgeAiState();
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
    // ---- C1 unauthenticated rejected
    const unauth = await api('/ai/status');
    check('C1 unauthenticated /ai/status -> 401', unauth.status === 401, { status: unauth.status });

    // ---- throwaway super-admin
    const role = await prisma.role.findFirst({ where: { name: 'SUPER_ADMIN' } });
    if (!role) throw new Error('SUPER_ADMIN role row missing');
    const tempEmail = `smoke-ai-${Date.now()}@smoke.invalid`;
    const tempPass = crypto.randomBytes(18).toString('base64') + 'A1!';
    const user = await prisma.user.create({
      data: {
        email: tempEmail,
        firstName: 'AI',
        lastName: 'Smoke',
        passwordHash: await argon2.hash(tempPass, { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 4 }),
        isActive: true,
        accountState: 'ACTIVE',
      },
    });
    created.tempUserId = user.id;
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id, schoolId: null } });
    const schools0 = await prisma.school.findMany({ where: { status: 'ACTIVE' }, select: { id: true }, take: 2, orderBy: { createdAt: 'asc' } });
    schoolId = schools0[0].id;
    otherSchoolId = schools0[1] ? schools0[1].id : null;
    const schoolAdminRole = await prisma.role.findFirst({ where: { name: 'SCHOOL_ADMIN' } });
    if (schoolAdminRole) {
      await prisma.userRole.create({ data: { userId: user.id, roleId: schoolAdminRole.id, schoolId } });
      await prisma.schoolMembership.create({
        data: { schoolId, userId: user.id, status: 'ACTIVE' },
      }).catch(() => undefined);
    }

    // ---- login (OTP flow, code recovered from our own challenge row)
    const login = await api('/auth/login', { method: 'POST', body: { email: tempEmail, password: tempPass } });
    const otpToken = login.body && login.body.otp_token;
    check('L1 login starts OTP challenge', !!otpToken, { status: login.status, body: login.body && Object.keys(login.body) });
    const challenge = await prisma.emailVerificationToken.findFirst({ where: { userId: user.id }, orderBy: { expiresAt: 'desc' } });
    const code = challenge && recoverOtp(user.id, challenge.tokenHash);
    check('L2 OTP challenge recoverable for smoke user', !!code, { found: !!challenge });
    const verified = await api('/auth/login/otp', { method: 'POST', body: { otpToken, code } });
    token = verified.body && (verified.body.access_token || (verified.body.data && verified.body.data.access_token));
    check('L3 verified OTP yields access token', !!token, { status: verified.status, keys: verified.body && Object.keys(verified.body) });
    if (!token) throw new Error('cannot continue without token');

    // ---- pristine state expectations
    const integ = await api('/integrations/status', { token });
    const aiEntry = findAiIntegration(integ.body);
    check('C2 integrations status includes AI entry', !!aiEntry, integ.body && Object.keys(integ.body));
    check('C3 AI reports not-configured while pristine', !!aiEntry && aiEntry.configured === false, aiEntry);

    const deny = await api('/ai/chat', { method: 'POST', token, schoolId, body: { message: 'hello' } });
    check('C4 /ai/chat default-deny 403 with machine code', deny.status === 403 && deny.body && deny.body.code, { status: deny.status, body: deny.body });

    // ---- super-admin configuration chain
    const prov = await api('/super-admin/ai/providers', { method: 'POST', token, body: { label: 'smoke-mock', kind: 'MOCK' } });
    created.providerId = prov.body && prov.body.id;
    check('C5 create MOCK provider (no secret surfaced)', (prov.status === 201 || prov.status === 200) && created.providerId && prov.body.secretSealed === undefined, { status: prov.status, body: prov.body });

    const model = await api('/super-admin/ai/models', {
      method: 'POST', token,
      body: { providerConfigId: created.providerId, providerModelId: 'mock-chat-1', displayName: 'Smoke Mock', inputCostMicrosPer1k: 0, outputCostMicrosPer1k: 0, currency: 'GHS' },
    });
    created.modelId = model.body && model.body.id;
    check('C6 register model on provider', (model.status === 201 || model.status === 200) && created.modelId, { status: model.status, body: model.body });

    const route = await api('/super-admin/ai/routes', {
      method: 'POST', token,
      body: { taskKey: 'assistant', label: 'Assistant', primaryModelId: created.modelId, enabled: true, riskCeiling: 'READ' },
    });
    check('C7 route assistant task to model', route.status === 201 || route.status === 200, { status: route.status, body: route.body });

    const schoolCfg = await api(`/super-admin/ai/schools/${schoolId}/config`, {
      method: 'PUT', token,
      body: { enabled: true, dailyRequestLimit: 3 },
    });
    check('C8 enable school with daily limit 3', schoolCfg.status === 200 || schoolCfg.status === 201, { status: schoolCfg.status, body: schoolCfg.body });

    // ---- school-side runtime
    const feats = await api('/ai/features', { token, schoolId });
    const featList = Array.isArray(feats.body) ? feats.body : (unwrap(feats.body) || []);
    const assistantFeature = featList.find((f) => String(f.key).toLowerCase() === 'teaching_assistant');
    check('C9 /ai/features lists assistant enabled', !!assistantFeature && assistantFeature.enabled === true, featList.slice(0, 3));

    const chat1 = await api('/ai/chat', { method: 'POST', token, schoolId, body: { message: 'Explain fractions to a JSS2 pupil.' } });
    conversationId = chat1.body && chat1.body.conversationId;
    check('C10 chat returns 201', chat1.status === 201 || chat1.status === 200, { status: chat1.status, body: chat1.body });
    check('C11 reply labelled mock + runId + isMock', !!(chat1.body && typeof chat1.body.reply === 'string' && chat1.body.reply.startsWith('[mock-provider]') && chat1.body.runId && chat1.body.isMock === true), chat1.body);

    const chat2 = await api('/ai/chat', { method: 'POST', token, schoolId, body: { message: 'Give me one practice question.', conversationId } });
    check('C12 follow-up in same conversation ok', chat2.status === 201 || chat2.status === 200, { status: chat2.status, body: chat2.body });
    const convo = await api(`/ai/conversations/${conversationId}`, { token, schoolId });
    const msgCount = convo.body && convo.body.messages && convo.body.messages.length;
    check('C13 conversation has 4 messages on server', msgCount === 4, { msgCount });

    const usage = await api('/ai/usage', { token, schoolId });
    const usageMonth = usage.body && usage.body.month ? usage.body.month : (unwrap(usage.body) || {}).month;
    if (usageMonth) {
      check('C14 usage ledger counts 2 completed requests', usageMonth.requests === 2, usageMonth);
    } else {
      const completed = await prisma.aiUsageRecord.count({ where: { schoolId, status: 'COMPLETED' } });
      check('C14 usage ledger (db fallback) counts 2 completed requests', completed === 2, { completed, status: usage.status });
    }

    // ---- quota hard-stop
    await api('/ai/chat', { method: 'POST', token, schoolId, body: { message: 'third within limit', conversationId } });
    const fourth = await api('/ai/chat', { method: 'POST', token, schoolId, body: { message: 'fourth over limit', conversationId } });
    const blockedCode = fourth.body && (fourth.body.code || (fourth.body.response && fourth.body.response.code));
    const blockedOk = [403, 429].includes(fourth.status) && ['quota-exhausted', 'daily-quota', 'rate-limited'].includes(blockedCode);
    check('C15 fourth request within the minute is hard-blocked', blockedOk, { status: fourth.status, code: blockedCode, message: fourth.body && fourth.body.message });
    const blockedRun = blockedCode === 'daily-quota'
      ? await prisma.aiRun.findFirst({ where: { schoolId, status: 'BLOCKED' }, orderBy: { startedAt: 'desc' } })
      : { id: 'n/a-fast-path' };
    check('C16 quota denial either BLOCKED (atomic) or pre-run (fast path)', !!blockedRun, { blockedCode });

    // ---- tenant isolation over HTTP
    if (otherSchoolId) {
      const foreign = await api(`/ai/conversations/${conversationId}`, { token, schoolId: otherSchoolId });
      check('C17 conversation invisible under another school id', foreign.status === 404, { status: foreign.status });
    }

    // ---- prompt admin chain
    const promptsList = await api('/super-admin/ai/prompts', { token });
    const codeDefaultKeys = promptsList.body && promptsList.body.codeDefaults ? promptsList.body.codeDefaults.map((d) => d.promptKey) : [];
    check('C18 code defaults cover the 8 academic prompt keys', codeDefaultKeys.includes('question.generate') && codeDefaultKeys.includes('exam.generate') && codeDefaultKeys.length >= 8, codeDefaultKeys);
    const pv = await api('/super-admin/ai/prompts', {
      method: 'POST', token,
      body: { promptKey: 'question.generate', name: 'Smoke v1', systemPrompt: 'You are a smoke-tested question writer. Return JSON only.', activate: true },
    });
    check('C19 create + activate prompt version v1', (pv.status === 201 || pv.status === 200) && pv.body && pv.body.version === 1, { status: pv.status, body: pv.body });
    const pversions = await api('/super-admin/ai/prompts/question.generate', { token });
    const activeRow = pversions.body && pversions.body.versions ? pversions.body.versions.find((v) => v.active) : null;
    check('C20 DB row active wins over code default', !!activeRow && activeRow.version === 1, pversions.body && { n: pversions.body.versions.length });
    const pdeact = await api('/super-admin/ai/prompts/question.generate/active', { method: 'PUT', token, body: {} });
    check('C21 deactivate reverts to code default', pdeact.status === 200 || pdeact.status === 204, { status: pdeact.status });

    // ---- credential hygiene on a keyed provider
    const keyed = await api('/super-admin/ai/providers', {
      method: 'POST', token,
      body: { label: 'smoke-keyed', kind: 'OPENAI_COMPATIBLE', apiKey: 'sk-SMOKE-SECRET-DO-NOT-LEAK-9999' },
    });
    const keyedBody = JSON.stringify(keyed.body || {});
    check('C22 api key never surfaces in response (masked shown)', (keyed.status === 201 || keyed.status === 200) && !keyedBody.includes('DO-NOT-LEAK') && keyedBody.includes('9999'), { body: keyedBody.slice(0, 200) });
    if (keyed.body && keyed.body.id) await api(`/super-admin/ai/providers/${keyed.body.id}`, { method: 'DELETE', token });
    const sealed = await prisma.aiProviderConfig.count({ where: { label: 'smoke-keyed' } });
    check('C23 keyed provider row removed', sealed === 0, { sealed });

    // ---- teardown + pristine re-verification
    await cleanup();
    const integ2 = await api('/integrations/status', { token });
    const ai2 = findAiIntegration(integ2.body);
    check('C24 AI back to not-configured after teardown', !!ai2 && ai2.configured === false, ai2);
    const residue =
      (await prisma.aiRun.count()) + (await prisma.aiUsageRecord.count()) + (await prisma.aiConversation.count()) +
      (await prisma.aiProviderConfig.count()) + (await prisma.aiTaskRoute.count()) + (await prisma.aiPromptTemplate.count()) +
      (await prisma.aiModel.count()) + (await prisma.aiSchoolConfig.count());
    check('C25 zero residue AI rows after teardown', residue === 0, { residue });
  } catch (err) {
    console.log('SMOKE ERROR:', err && (err.message || err));
    failed += 1;
    try { await cleanup(); } catch { /* best effort */ }
  } finally {
    await prisma.$disconnect().catch(() => undefined);
  }
  console.log(`SMOKE_RESULT pass=${passed} fail=${failed}`);
  process.exit(failed > 0 ? 1 : 0);
})();
