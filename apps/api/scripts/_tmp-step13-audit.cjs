const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const out = {};
  for (const k of ['school','academicYear','term','class','subject','classSubject','assessmentType','assessment','assessmentComponent','studentAssessmentScore','gradingPolicy','gradingScale','gradeBand','subjectResult','overallResult','reportCard','reportCardSubjectResultSnapshot','enrollment']) {
    out[k] = await p[k].count();
  }
  console.log(JSON.stringify(out, null, 2));
  console.log('assessments', JSON.stringify(await p.assessment.groupBy({ by: ['status'], _count: { _all: true } })));
  console.log('scores', JSON.stringify(await p.studentAssessmentScore.groupBy({ by: ['status'], _count: { _all: true } })));
  console.log('results', JSON.stringify(await p.subjectResult.groupBy({ by: ['status'], _count: { _all: true } })));
  console.log('types', JSON.stringify(await p.assessmentType.findMany({ select: { id: true, schoolId: true, name: true, code: true, category: true } })));
  console.log('scales', JSON.stringify(await p.gradingScale.findMany({ select: { id: true, schoolId: true, name: true, code: true, policyId: true, status: true, _count: { select: { gradeBands: true } } } })));
  console.log('policies', JSON.stringify(await p.gradingPolicy.findMany({ select: { id: true, schoolId: true, name: true, isDefault: true, calculationRules: true } })));
  console.log('classes', JSON.stringify(await p.class.findMany({ select: { id: true, schoolId: true, name: true, code: true, level: true }, take: 40 })));
  console.log('enrollments', JSON.stringify(await p.enrollment.groupBy({ by: ['classId','academicYearId','termId'], _count: { _all: true } })));
  await p.$disconnect();
})().catch(async (e) => { console.error(e.message); await p.$disconnect(); process.exit(1); });
