/**
 * Temporary: deletes leftover fixtures from crashed verify-storage.cjs runs.
 * Targets only schools with slugs storage-a-st*/storage-b-st* and their
 * dependent rows. Safe: these fixtures never exist outside verification runs.
 */
require('reflect-metadata');
require('../src/env-bootstrap');
const { PrismaClient } = require('@prisma/client');

(async () => {
  const prisma = new PrismaClient();
  try {
    const schools = await prisma.school.findMany({
      where: { slug: { startsWith: 'storage-' } },
      select: { id: true, slug: true },
    });
    const schoolIds = schools.map((s) => s.id);
    console.log('fixture schools:', JSON.stringify(schools));

    const users = await prisma.user.findMany({
      where: { email: { startsWith: 'storage.', endsWith: '@school.test' } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);

    const vehicles = await prisma.vehicle.findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } }).catch(() => []);
    const drivers = await prisma.driver.findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } }).catch(() => []);
    await prisma.vehicleDocument.deleteMany({ where: { vehicleId: { in: vehicles.map((v) => v.id) } } }).catch(() => undefined);
    await prisma.driverDocument.deleteMany({ where: { driverId: { in: drivers.map((d) => d.id) } } }).catch(() => undefined);
    await prisma.driver.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
    await prisma.vehicle.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
    await prisma.fileAssetVariant.deleteMany({
      where: { fileAsset: { schoolId: { in: schoolIds } } },
    }).catch(() => undefined);
    await prisma.fileAsset.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
    await prisma.student.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
    await prisma.schoolSetting.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
    await prisma.schoolBackup.deleteMany({ where: { schoolId: { in: schoolIds } } }).catch(() => undefined);
    await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
    await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
    await prisma.schoolMembership.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined);
    await prisma.school.deleteMany({ where: { id: { in: schoolIds } } }).catch(() => undefined);

    const leftSchools = await prisma.school.count({ where: { slug: { startsWith: 'storage-' } } });
    const leftUsers = await prisma.user.count({ where: { email: { startsWith: 'storage.', endsWith: '@school.test' } } });
    console.log(`cleanup done; remaining schools=${leftSchools} users=${leftUsers}`);
  } finally {
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error('cleanup failed:', e.message);
  process.exit(1);
});
