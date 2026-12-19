import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function diagnose() {
  console.log('=== RESULTS DIAGNOSTIC ===\n');

  // Check schools
  const schools = await prisma.school.findMany({ select: { id: true, name: true, code: true } });
  console.log(`Schools: ${schools.length}`);
  if (schools.length > 0) {
    console.log('  First school:', schools[0].name, `(${schools[0].code})`);
  }

  if (schools.length === 0) {
    console.log('\n❌ No schools found. Create a school first.');
    return;
  }

  const schoolId = schools[0].id;

  // Check academic years
  const years = await prisma.academicYear.findMany({
    where: { schoolId },
    select: { id: true, name: true, isCurrent: true },
  });
  console.log(`\nAcademic Years: ${years.length}`);
  years.forEach((y) => console.log(`  - ${y.name} (current: ${y.isCurrent})`));

  if (years.length === 0) {
    console.log('\n❌ No academic years. Create an academic year first.');
    return;
  }

  const yearId = years.find((y) => y.isCurrent)?.id || years[0].id;

  // Check terms
  const terms = await prisma.term.findMany({
    where: { academicYearId: yearId },
    select: { id: true, name: true, status: true },
  });
  console.log(`\nTerms for ${years.find((y) => y.id === yearId)?.name}: ${terms.length}`);
  terms.forEach((t) => console.log(`  - ${t.name} (${t.status})`));

  // Check classes
  const classes = await prisma.class.findMany({
    where: { schoolId },
    select: { id: true, name: true },
  });
  console.log(`\nClasses: ${classes.length}`);
  classes.forEach((c) => console.log(`  - ${c.name}`));

  if (classes.length === 0) {
    console.log('\n❌ No classes. Create a class first.');
    return;
  }

  const classId = classes[0].id;

  // Check enrollments
  const enrollments = await prisma.enrollment.findMany({
    where: { schoolId, classId, academicYearId: yearId, status: 'ACTIVE' },
    include: { student: { select: { firstName: true, lastName: true } } },
  });
  console.log(`\nActive Enrollments for ${classes[0].name}: ${enrollments.length}`);
  enrollments.slice(0, 5).forEach((e) =>
    console.log(`  - ${e.student.firstName} ${e.student.lastName}`),
  );

  if (enrollments.length === 0) {
    console.log('\n⚠️  No active enrollments. Assign students to classes first.');
  }

  // Check published assessments
  const assessments = await prisma.assessment.findMany({
    where: {
      schoolId,
      classId,
      academicYearId: yearId,
      status: 'PUBLISHED',
      ...(terms.length > 0 ? { termId: terms[0].id } : {}),
    },
    include: {
      subject: { select: { name: true } },
      _count: { select: { scores: true } },
    },
  });
  console.log(`\nPublished Assessments: ${assessments.length}`);
  assessments.forEach((a) =>
    console.log(`  - ${a.subject.name} (${a._count.scores} scores)`),
  );

  if (assessments.length === 0) {
    console.log('\n⚠️  No published assessments. Create and publish assessments first.');
  }

  // Check subject results
  const subjectResults = await prisma.subjectResult.findMany({
    where: {
      schoolId,
      academicYearId: yearId,
      ...(terms.length > 0 ? { termId: terms[0].id } : { termId: null }),
    },
    include: {
      student: { select: { firstName: true, lastName: true } },
      subject: { select: { name: true } },
    },
  });
  console.log(`\nSubject Results: ${subjectResults.length}`);
  subjectResults.slice(0, 5).forEach((r) =>
    console.log(`  - ${r.student.firstName} ${r.student.lastName} - ${r.subject.name}: ${r.percentage}% (${r.status})`),
  );

  console.log('\n=== SUMMARY ===');
  console.log(`School: ${schools.length > 0 ? '✓' : '✗'}`);
  console.log(`Academic Year: ${years.length > 0 ? '✓' : '✗'}`);
  console.log(`Terms: ${terms.length > 0 ? '✓' : '✗'}`);
  console.log(`Classes: ${classes.length > 0 ? '✓' : '✗'}`);
  console.log(`Enrollments: ${enrollments.length > 0 ? '✓' : '✗'}`);
  console.log(`Published Assessments: ${assessments.length > 0 ? '✓' : '✗'}`);
  console.log(`Subject Results: ${subjectResults.length > 0 ? '✓' : '✗'}`);

  if (assessments.length > 0 && subjectResults.length === 0) {
    console.log('\n👉 You need to click "Calculate results" on the Results page to generate subject results from your published assessments.');
  }
}

diagnose()
  .catch((e) => {
    console.error('Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
