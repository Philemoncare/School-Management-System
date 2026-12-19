import { PrismaClient, AcademicYearStatus, TermStatus, StudentStatus, AssessmentStatus, ScoreStatus } from '@prisma/client';

const prisma = new PrismaClient();

async function seed() {
  console.log('🌱 Seeding sample data for results testing...\n');

  // Get the first school
  const schools = await prisma.school.findMany({ select: { id: true, name: true } });
  if (schools.length === 0) {
    console.log('❌ No schools found. Please create a school first.');
    return;
  }
  const school = schools[0];
  console.log(`✓ Using school: ${school.name}`);

  // 1. Create Academic Year
  const academicYear = await prisma.academicYear.upsert({
    where: { schoolId_code: { schoolId: school.id, code: '2026/2027' } },
    update: {},
    create: {
      schoolId: school.id,
      name: 'Academic Year 2026/2027',
      code: '2026/2027',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-07-31'),
      status: AcademicYearStatus.ACTIVE,
      isCurrent: true,
    },
  });
  console.log(`✓ Academic Year: ${academicYear.name}`);

  // 2. Create Terms
  const terms = [];
  const termData = [
    { name: 'Term 1', code: 'T1', start: '2026-09-01', end: '2026-12-20' },
    { name: 'Term 2', code: 'T2', start: '2027-01-10', end: '2027-04-20' },
    { name: 'Term 3', code: 'T3', start: '2027-05-05', end: '2027-07-31' },
  ];

  for (const t of termData) {
    const term = await prisma.term.upsert({
      where: { academicYearId_code: { academicYearId: academicYear.id, code: t.code } },
      update: {},
      create: {
        academicYearId: academicYear.id,
        name: t.name,
        code: t.code,
        startDate: new Date(t.start),
        endDate: new Date(t.end),
        status: t.code === 'T1' ? TermStatus.ACTIVE : TermStatus.INACTIVE,
      },
    });
    terms.push(term);
  }
  console.log(`✓ Terms: ${terms.map((t) => t.name).join(', ')}`);

  // 3. Create Classes
  const classes = [];
  const classNames = ['Class 1', 'Class 2', 'Class 3'];
  for (const name of classNames) {
    const klass = await prisma.class.upsert({
      where: { schoolId_name: { schoolId: school.id, name } },
      update: {},
      create: {
        schoolId: school.id,
        name,
        code: name.replace(' ', '').toUpperCase(),
        level: parseInt(name.split(' ')[1]),
      },
    });
    classes.push(klass);
  }
  console.log(`✓ Classes: ${classes.map((c) => c.name).join(', ')}`);

  // 4. Create Subjects
  const subjects = [];
  const subjectNames = ['Mathematics', 'English', 'Science'];
  for (const name of subjectNames) {
    const subject = await prisma.subject.upsert({
      where: { schoolId_name: { schoolId: school.id, name } },
      update: {},
      create: {
        schoolId: school.id,
        name,
        code: name.substring(0, 3).toUpperCase(),
        subjectType: 'CORE',
      },
    });
    subjects.push(subject);
  }
  console.log(`✓ Subjects: ${subjects.map((s) => s.name).join(', ')}`);

  // 5. Link subjects to classes
  for (const klass of classes) {
    for (const subject of subjects) {
      await prisma.classSubject.upsert({
        where: { classId_subjectId: { classId: klass.id, subjectId: subject.id } },
        update: {},
        create: {
          classId: klass.id,
          subjectId: subject.id,
          schoolId: school.id,
        },
      });
    }
  }
  console.log(`✓ Linked subjects to classes`);

  // 6. Create Students and Enrollments
  const students = [];
  const studentData = [
    { firstName: 'Alice', lastName: 'Anderson', number: 'STD001' },
    { firstName: 'Bob', lastName: 'Brown', number: 'STD002' },
    { firstName: 'Carol', lastName: 'Clark', number: 'STD003' },
    { firstName: 'David', lastName: 'Davis', number: 'STD004' },
    { firstName: 'Eve', lastName: 'Evans', number: 'STD005' },
  ];

  for (const s of studentData) {
    const student = await prisma.student.upsert({
      where: { schoolId_studentNumber: { schoolId: school.id, studentNumber: s.number } },
      update: {},
      create: {
        schoolId: school.id,
        firstName: s.firstName,
        lastName: s.lastName,
        studentNumber: s.number,
        admissionNumber: s.number,
        admissionDate: new Date('2026-09-01'),
        dateOfBirth: new Date('2015-06-15'),
        gender: 'MALE',
        status: StudentStatus.ACTIVE,
      },
    });
    students.push(student);

    // Enroll in Class 1
    await prisma.enrollment.upsert({
      where: {
        schoolId_studentId_academicYearId: {
          schoolId: school.id,
          studentId: student.id,
          academicYearId: academicYear.id,
        },
      },
      update: {},
      create: {
        schoolId: school.id,
        studentId: student.id,
        academicYearId: academicYear.id,
        classId: classes[0].id,
        status: 'ACTIVE',
      },
    });
  }
  console.log(`✓ Students: ${students.map((s) => `${s.firstName} ${s.lastName}`).join(', ')}`);
  console.log(`✓ Enrolled ${students.length} students in ${classes[0].name}`);

  // 7. Create Assessments with Scores
  const assessments = [];
  const assessmentTypes = [
    { name: 'Class Test 1', weight: 20, totalMarks: 20 },
    { name: 'Mid-Term Exam', weight: 30, totalMarks: 50 },
    { name: 'Final Exam', weight: 50, totalMarks: 100 },
  ];

  for (const subject of subjects) {
    for (const at of assessmentTypes) {
      const assessment = await prisma.assessment.create({
        data: {
          schoolId: school.id,
          academicYearId: academicYear.id,
          termId: terms[0].id,
          classId: classes[0].id,
          subjectId: subject.id,
          name: `${subject.name} - ${at.name}`,
          assessmentType: 'TEST',
          totalMarks: at.totalMarks,
          weight: at.weight,
          status: AssessmentStatus.PUBLISHED,
          maxScore: at.totalMarks,
        },
      });
      assessments.push(assessment);

      // Create scores for each student
      for (const student of students) {
        const rawScore = Math.floor(Math.random() * at.totalMarks * 0.4) + Math.floor(at.totalMarks * 0.6);
        await prisma.studentAssessmentScore.create({
          data: {
            assessmentId: assessment.id,
            studentId: student.id,
            schoolId: school.id,
            rawScore,
            status: ScoreStatus.GRADED,
          },
        });
      }
    }
  }
  console.log(`✓ Assessments: ${assessments.length} created with scores for ${students.length} students`);

  // 8. Run calculation
  console.log('\n🧮 Running results calculation...');
  const { ResultsService } = await import('./results/results.service');
  const { AuditService } = await import('./audit/audit.service');

  const auditService = new AuditService(prisma as any);
  const resultsService = new ResultsService(prisma as any, auditService);

  const result = await resultsService.calculateResultsForClass(
    school.id,
    classes[0].id,
    academicYear.id,
    terms[0].id,
    'system',
  );

  console.log(`\n✓ Calculation complete:`);
  console.log(`  - Students: ${result.students}`);
  console.log(`  - Subjects: ${result.subjects}`);
  console.log(`  - Subject Results: ${result.subjectResults}`);
  console.log(`  - Overall Results: ${result.overallResults}`);

  // 9. Publish results
  console.log('\n📢 Publishing results...');
  const publishResult = await resultsService.publishResults(
    school.id,
    classes[0].id,
    academicYear.id,
    terms[0].id,
    'system',
  );

  console.log(`\n✓ Publication complete:`);
  console.log(`  - ${publishResult.message}`);

  console.log('\n✅ Seed complete! You can now view results on the Results page.');
}

seed()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
