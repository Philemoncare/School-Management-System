require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const real = ['3b54b802-d46b-4fd8-85de-892030c9ff83', '45100607-eb89-483f-a4e1-47881e556325']; // Greenwood, HSO
  const testSchools = await p.school.findMany({ where: { NOT: { id: { in: [...real, 'b0cd1f16-9c39-4158-ba2d-e59ca1e85891'] } }, OR: [{ code: { startsWith: 'TRA-' } }, { code: { startsWith: 'TRB-' } }, { code: { startsWith: 'PA-' } }, { code: { startsWith: 'PB-' } }] }, select: { id: true, name: true } });
  const ids = testSchools.map(s => s.id);
  const [members, users, ann, notes, enroll, secEv, sessions] = await Promise.all([
    p.schoolMembership.count({ where: { schoolId: { in: ids } } }),
    p.user.count(),
    p.announcement.count({ where: { schoolId: { in: ids } } }),
    p.notification.count({ where: { schoolId: { in: ids } } }),
    p.enrollment.count({ where: { schoolId: { in: ids } } }),
    p.securityEvent.count({ where: { schoolId: { in: ids } } }),
    p.userSession.count(),
  ]);
  const demo = await p.school.findMany({ where: { id: { in: [...real, 'b0cd1f16-9c39-4158-ba2d-e59ca1e85891'] } }, select: { name: true, code: true } });
  const junkUsers = await p.user.findMany({ where: { email: { contains: 'verify' } }, select: { email: true } });
  console.log(JSON.stringify({ testSchools: testSchools.length, sample: testSchools.slice(0, 3).map(s => s.name), junkRowsInTestSchools: { members, announcements: ann, notifications: notes, enrollments: enroll, securityEvents: secEv }, totalUsers: users, verifyEmailUsers: junkUsers.slice(0, 8).map(u => u.email), verifyEmailUserCount: junkUsers.length, liveSessions: sessions, keptSchools: demo }, null, 1));
  await p.$disconnect();
})().catch(e => { console.log('ERR ' + e.message); process.exit(1); });
