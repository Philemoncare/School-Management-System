require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const email = process.argv[2] || 'teacher@greenwood.com';
  const u = await p.user.findUnique({ where: { email }, select: { id: true } });
  if (!u) throw new Error('no user ' + email);
  const t = await p.emailVerificationToken.findFirst({ where: { userId: u.id }, orderBy: { expiresAt: 'desc' } });
  if (!t) throw new Error('no pending code');
  if (t.expiresAt < new Date()) throw new Error('pending code EXPIRED at ' + t.expiresAt.toISOString() + ' — do the password step again');
  for (let i = 0; i < 100000; i++) {
    const c = String(i).padStart(5, '0');
    if (crypto.createHash('sha256').update(`LOGIN:${u.id}:${c}`).digest('hex') === t.tokenHash) {
      console.log('OTP=' + c + ' valid_until=' + t.expiresAt.toISOString());
      break;
    }
  }
  await p.$disconnect();
})().catch(async (e) => { console.log('ERR ' + e.message); await p.$disconnect().catch(() => {}); });
