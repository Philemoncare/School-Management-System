/* API-level portal smoke for every real role account: mints a short dev
   session per (user, school, role) and hits the endpoints each portal shell
   loads. Read-only checks; sessions deleted at the end. */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });
const { createHmac, randomBytes } = require('crypto');
const { PrismaClient } = require('@prisma/client');
const BASE = process.env.VERIFY_API_BASE || 'http://localhost:4000/api/v1';
const p = new PrismaClient();
const b64u = (buf) => Buffer.from(buf).toString('base64url');

function sign({ sub, sid, email, roles }) {
  const secret = process.env.JWT_SECRET || 'development-only-insecure-secret';
  const iat = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64u(JSON.stringify({ email, sub, sid, roles, iat, exp: iat + 1200 }));
  const sig = createHmac('sha256', secret).update(`${head}.${payload}`).digest();
  return `${head}.${payload}.${b64u(sig)}`;
}

async function get(path, token, schoolId) {
  const res = await fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${token}`, 'x-school-id': schoolId || '' } });
  let brief = '';
  try { const j = await res.json(); brief = JSON.stringify(j).slice(0, 90); } catch { /* */ }
  return { status: res.status, brief };
}

(async () => {
  const GREENWOOD = '3b54b802-d46b-4fd8-85de-892030c9ff83';
  const OBSERVER = '45100607-eb89-483f-a4e1-47881e556325';
  const plans = [
    { email: 'philemonmelabah0@gmail.com', role: 'SCHOOL_ADMIN', school: OBSERVER, paths: ['/schools/me', '/students?page=1&limit=5', '/teaching-content/documents?page=1&limit=20&status=ACTIVE', '/subjects', '/notifications', '/announcements'] },
    { email: 'admin@greenwood.com', role: 'SCHOOL_ADMIN', school: GREENWOOD, paths: ['/schools/me', '/students?page=1&limit=5', '/teaching-content/documents?page=1&limit=20&status=ACTIVE', '/notifications'] },
    { email: 'teacher@greenwood.com', role: 'TEACHER', school: GREENWOOD, paths: ['/auth/me', '/teaching-content/documents?page=1&limit=20&status=ACTIVE', '/students?page=1&limit=5', '/notifications'] },
    { email: 'student@example.com', role: 'STUDENT', school: GREENWOOD, paths: ['/auth/me', '/student/dashboard', '/student/subjects', '/student/timetable'] },
    { email: 'favmoms440@gmail.com', role: 'PLATFORM_SUPER_ADMIN', school: null, paths: ['/auth/me', '/super-admin/dashboard', '/super-admin/ai/overview', '/super-admin/ai/providers'] },
    { email: 'favmoms440@gmail.com', role: 'LIBRARIAN', school: OBSERVER, paths: ['/auth/me', '/library/books?page=1&limit=5', '/notifications'] },
  ];
  const sessions = [];
  let bad = 0;
  for (const plan of plans) {
    const user = await p.user.findUnique({ where: { email: plan.email }, select: { id: true } });
    if (!user) { console.log(`MISSING_USER ${plan.email} (${plan.role})`); bad++; continue; }
    const s = await p.userSession.create({ data: { userId: user.id, tokenHash: randomBytes(32).toString('hex'), ipAddress: '127.0.0.1', userAgent: 'portal-smoke', expiresAt: new Date(Date.now() + 10 * 60 * 1000) } });
    sessions.push(s.id);
    const token = sign({ sub: user.id, sid: s.id, email: plan.email, roles: [plan.role] });
    for (const path of plan.paths) {
      const r = await get(path, token, plan.school);
      const ok = r.status === 200 || r.status === 201;
      // 404 on an optional endpoint (e.g. no announcements route) is a note, not a portal failure; 403/500 is a failure.
      const verdict = ok ? 'ok' : r.status === 404 ? 'route-missing' : 'FAIL';
      if (verdict === 'FAIL') bad++;
      console.log(`${verdict.toUpperCase()} ${plan.role}${plan.school ? '@' + plan.school.slice(0, 4) : ''} ${r.status} ${path}${verdict === 'ok' ? '' : ' | ' + r.brief.replace(/\s+/g, ' ').slice(0, 80)}`);
    }
  }
  await p.userSession.deleteMany({ where: { id: { in: sessions } } }).catch(() => {});
  await p.$disconnect();
  console.log(`PORTAL_SMOKE done failures=${bad}`);
})().catch((e) => { console.log('ERR ' + e.message); process.exit(1); });
