/* Real end-to-end logins for portal UI demo. Writes session JSON to a temp
   file OUTSIDE the repo; prints nothing secret. Usage: node scripts/_portal-session.cjs */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
const BASE = 'http://localhost:4000/api/v1';
const PW = process.env.SEED_ADMIN_PASSWORD;
function recoverOtp(userId, hash) { for (let i = 0; i < 100000; i++) { const c = String(i).padStart(5, '0'); if (crypto.createHash('sha256').update(`LOGIN:${userId}:${c}`).digest('hex') === hash) return c; } return null; }
async function post(ep, body, tok) { const res = await fetch(BASE + ep, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, tok && { Authorization: `Bearer ${tok}` }) , body: JSON.stringify(body) }); let j = {}; try { j = await res.json(); } catch {} return { status: res.status, j }; }
async function login(email, schoolId) {
  const s1 = await post('/auth/login', { email, password: PW }, null);
  const otpToken = s1.j && (s1.j.otp_token || (s1.j.data && s1.j.data.otp_token));
  const u = await p.user.findUnique({ where: { email }, select: { id: true } });
  const t = await p.emailVerificationToken.findFirst({ where: { userId: u.id }, orderBy: { expiresAt: 'desc' }, select: { tokenHash: true } });
  const code = t ? recoverOtp(u.id, t.tokenHash) : null;
  if (!otpToken || !code) throw new Error(`login failed for ${email}`);
  const fin = await post('/auth/login/otp', { otpToken, code }, null);
  const token = fin.j && (fin.j.access_token || (fin.j.data && fin.j.data.access_token));
  if (!token) throw new Error(`no token for ${email}`);
  const out = { token, schoolId: schoolId || '' };
  const me = await fetch(BASE + '/auth/me', { headers: { Authorization: `Bearer ${token}`, 'x-school-id': schoolId || '' } });
  out.meStatus = me.status;
  return out;
}
(async () => {
  const GREENWOOD = '3b54b802-d46b-4fd8-85de-892030c9ff83';
  const result = {
    admin: await login('admin@greenwood.com', GREENWOOD),
    teacher: await login('teacher@greenwood.com', GREENWOOD),
    student: await login('student@example.com', GREENWOOD),
    superadmin: await login('favmoms440@gmail.com', null),
    generatedAt: new Date().toISOString(),
  };
  const file = path.join(os.tmpdir(), 'qoder-portal-sessions.json');
  fs.writeFileSync(file, JSON.stringify(result));
  console.log('SESSIONS_WRITTEN ' + file + ' admin=' + result.admin.meStatus + ' teacher=' + result.teacher.meStatus + ' super=' + result.superadmin.meStatus);
  await p.$disconnect();
})().catch(async (e) => { console.log('ERR ' + e.message); await p.$disconnect().catch(() => {}); process.exit(1); });
