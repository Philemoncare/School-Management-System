const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const bands = await p.gradeBand.findMany({ where: { gradingScale: { schoolId: '45100607-eb89-483f-a4e1-47881e556325' } }, orderBy: { minimumPercentage: 'desc' } });
  console.log(JSON.stringify(bands.map(b => ({min:b.minimumPercentage,max:b.maximumPercentage,grade:b.grade,gp:b.gradePoint,remark:b.remark,seq:b.sequence})), null, 1));
  const schools = await p.school.findMany({ select: { id: true, name: true, code: true } });
  console.log(schools);
  const settings = await p.schoolSetting.findMany({ where: { key: { in: ['school_type','school_level'] } }, select: { schoolId: true, key: true, value: true } });
  console.log(settings);
  const yr = await p.academicYear.findMany({ select: { id: true, schoolId: true, name: true, isCurrent: true, status: true } });
  console.log(yr);
  await p.$disconnect();
})().catch(async e => { console.error(e.message); await p.$disconnect(); process.exit(1); });
