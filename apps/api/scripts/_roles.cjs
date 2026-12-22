require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const schools = await p.school.findMany({ select: { id: true, name: true } });
  const out = [];
  for (const r of await p.role.findMany({ select: { id: true, name: true, schoolId: true } })) {
    const urs = await p.userRole.findMany({ where: { roleId: r.id }, take: 3, select: { userId: true } });
    for (const ur of urs) {
      const u = await p.user.findUnique({ where: { id: ur.userId }, select: { email: true, firstName: true, lastName: true, isActive: true } });
      if (u) out.push({ role: r.name, school: r.schoolId ? (schools.find((s) => s.id === r.schoolId) || {}).name : 'PLATFORM', email: u.email, name: (u.firstName + ' ' + u.lastName).trim(), status: u.isActive ? 'active' : 'inactive' });
    }
  }
  const counts = {};
  for (const row of out) counts[row.role] = (counts[row.role] || 0) + 1;
  console.log('RESULT=' + JSON.stringify({ schools: schools.map((s) => s.name), sample: out, counts }));
  await p.$disconnect();
})().catch((e) => { console.log('ERR ' + e.message); process.exit(1); });
