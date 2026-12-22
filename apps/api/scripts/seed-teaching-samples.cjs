/* Seeds clearly-labelled SAMPLE teaching materials into one school through the
   real teaching-content API (extraction + chunking run server-side).
   Idempotent: existing sample titles are skipped. Usage:
     node scripts/seed-teaching-samples.cjs [schoolId]
*/
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });
const { createHmac, randomBytes } = require('crypto');
const { PrismaClient } = require('@prisma/client');

const BASE = process.env.VERIFY_API_BASE || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();
const b64u = (buf) => Buffer.from(buf).toString('base64url');

function signAccessToken({ sub, sid, email, roles }) {
  const secret = process.env.JWT_SECRET || 'development-only-insecure-secret';
  const iat = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64u(JSON.stringify({ email, sub, sid, roles, iat, exp: iat + 2 * 3600 }));
  const sig = createHmac('sha256', secret).update(`${head}.${payload}`).digest();
  return `${head}.${payload}.${b64u(sig)}`;
}

async function api(path, token, schoolId, method = 'GET', body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'x-school-id': schoolId, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-json */ }
  return { status: res.status, body: json };
}

const SAMPLES = [
  {
    tag: 'Sample — ',
    subject: /math/i,
    title: 'Fractions: equivalents and operations',
    text: 'Fractions represent parts of a whole. Two fractions are equivalent when they name the same quantity, e.g. 1/2 = 2/4 = 3/6. To add or subtract fractions with unlike denominators, first find the lowest common denominator. Worked example: 1/2 + 1/3 = 3/6 + 2/6 = 5/6. To multiply fractions, multiply numerators and denominators straight across: 2/3 x 3/4 = 6/12 = 1/2. To divide, multiply by the reciprocal: 1/2 divided by 1/4 = 1/2 x 4/1 = 2. Always simplify the final answer: 6/9 simplifies to 2/3.',
  },
  {
    tag: 'Sample — ',
    subject: /english|language/i,
    title: 'Narrative writing: structure and style',
    text: 'A narrative tells a story and needs five elements: characters, setting, plot, conflict and resolution. Strong openings hook the reader with action, dialogue or a vivid sensory detail instead of weather. Use chronological order or a flashback, but signal time shifts clearly. Show, do not tell: "Kofi clenched his fist" is stronger than "Kofi was angry". Vary sentence length for rhythm. End with a resolution that answers the conflict and leaves the reader with a feeling or a lesson.',
  },
  {
    tag: 'Sample — ',
    subject: /science/i,
    title: 'Photosynthesis: the basics',
    text: 'Photosynthesis is the process by which green plants make their own food. It takes place in the chloroplasts, which contain the green pigment chlorophyll. Plants take in carbon dioxide from the air through stomata and water from the soil through root hair cells. Using light energy, they convert these into glucose and oxygen. The word equation is: carbon dioxide + water -> glucose + oxygen (in the presence of light and chlorophyll). Glucose is used for energy and growth, or stored as starch. The balance of gases in the atmosphere depends heavily on photosynthesis.',
  },
];

(async () => {
  const schoolId = process.argv[2] || '3b54b802-d46b-4fd8-85de-892030c9ff83';
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } });
  if (!school) throw new Error(`school ${schoolId} not found`);

  const admin = await prisma.userRole.findFirst({
    where: { schoolId, role: { name: { in: ['SCHOOL_ADMIN', 'ADMIN'] } } },
    include: { user: { select: { id: true, email: true } } },
  });
  if (!admin) throw new Error('no school admin found for this school');

  const session = await prisma.userSession.create({
    data: { userId: admin.user.id, tokenHash: randomBytes(32).toString('hex'), ipAddress: '127.0.0.1', userAgent: 'seed-script', expiresAt: new Date(Date.now() + 15 * 60 * 1000) },
  });
  const token = signAccessToken({ sub: admin.user.id, sid: session.id, email: admin.user.email, roles: ['SCHOOL_ADMIN'] });

  const subjects = await api('/subjects', token, schoolId);
  const list = Array.isArray(subjects.body) ? subjects.body : (subjects.body && (subjects.body.items || subjects.body.data)) || [];
  console.log(`school=${school.name} admin=${admin.user.email} subjects=${list.length}`);

  let created = 0;
  for (const sample of SAMPLES) {
    const title = `${sample.tag}${sample.title}`;
    const subj = list.find((s) => sample.subject.test(s.name || '')) || list[0];
    if (!subj) { console.log('SKIP (no subject):', title); continue; }
    const existing = await prisma.teachingDocument.findFirst({ where: { schoolId, title } });
    if (existing) { console.log('EXISTS:', title); continue; }
    const res = await api('/teaching-content/documents', token, schoolId, 'POST', {
      title, description: 'Demonstration content — safe to delete.', sourceKind: 'TEXT', text: sample.text, subjectId: subj.id,
    });
    const id = res.body && res.body.id;
    if ((res.status === 200 || res.status === 201) && id) {
      const chunks = await prisma.teachingDocumentChunk.count({ where: { documentId: id } });
      console.log(`CREATED: "${title}" subject=${subj.name} status=${res.status} chunks=${chunks}`);
      created += 1;
    } else {
      console.log(`FAILED: "${title}" status=${res.status} body=${JSON.stringify(res.body && res.body.message)}`);
    }
  }
  await prisma.userSession.delete({ where: { id: session.id } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`SEED_RESULT ok created=${created}`);
})().catch(async (e) => { console.log('SEED_RESULT ERR ' + e.message); await prisma.$disconnect().catch(() => {}); process.exit(1); });
