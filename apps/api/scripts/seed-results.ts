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
    { name: 'Term 1', code: 'T1', sequence: 1, start: '2026-09-01', end: '2026-12-20' },
    { name: 'Term 2', code: 'T2', sequence: 2, start: '2027-01-10', end: '2027-04-20' },
    { name: 'Term 3', code: 'T3', sequence: 3, start: '2027-05-05', end: '2027-07-31' },
  ];

  for (const t of termData) {
    const term = await prisma.term.upsert({
      where: { academicYearId_code: { academicYearId: academicYear.id, code: t.code } },
      update: {},
      create: {
        academicYearId: academicYear.id,
        name: t.name,
        code: t.code,
        sequence: t.sequence,
        startDate: new Date(t.start),
        endDate: new Date(t.end),
        status: t.sequence === 1 ? TermStatus.ACTIVE : TermStatus.UPCOMING,
      },
    });
    terms.push(term);
  }
  console.log(`✓ Terms: ${terms.map((t) => t.name).join(', ')}`);

  // 3. Create Classes
  const classes = [];
  const classNames = ['Class 1', 'Class 2', 'Class 3'];
  for (const name of classNames) {
    const code = name.replace(' ', '').toUpperCase();
    const klass = await prisma.class.upsert({
      where: { schoolId_code: { schoolId: school.id, code } },
      update: {},
      create: {
        schoolId: school.id,
        name,
        code,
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
    const code = name.substring(0, 3).toUpperCase();
    const subject = await prisma.subject.upsert({
      where: { schoolId_code: { schoolId: school.id, code } },
      update: {},
      create: {
        schoolId: school.id,
        name,
        code,
        subjectType: 'CORE',
      },
    });
    subjects.push(subject);
  }
  console.log(`✓ Subjects: ${subjects.map((s) => s.name).join(', ')}`);

  // 5. Create Sections for Class 1
  const section = await prisma.section.create({
    data: {
      classId: classes[0].id,
      name: 'A',
      code: 'A',
    },
  });
  console.log(`✓ Section: ${section.name} for ${classes[0].name}`);

  // 6. Link subjects to classes (via ClassSubject)
  for (const subject of subjects) {
    await prisma.classSubject.upsert({
      where: { classId_sectionId_subjectId: { classId: classes[0].id, sectionId: section.id, subjectId: subject.id } },
      update: {},
      create: {
        classId: classes[0].id,
        sectionId: section.id,
        subjectId: subject.id,
        schoolId: school.id,
      },
    });
  }
  console.log(`✓ Linked subjects to ${classes[0].name}`);

  // 7. Create Assessment Types
  const assessmentTypes = [];
  const typeData = [
    { name: 'Class Test', code: 'CT', category: 'CONTINUOUS_ASSESSMENT' },
    { name: 'Mid-Term Exam', code: 'MT', category: 'EXAMINATION' },
    { name: 'Final Exam', code: 'FE', category: 'EXAMINATION' },
  ];

  for (const t of typeData) {
    const type = await prisma.assessmentType.upsert({
      where: { schoolId_code: { schoolId: school.id, code: t.code } },
      update: {},
      create: {
        schoolId: school.id,
        name: t.name,
        code: t.code,
        category: t.category as any,
      },
    });
    assessmentTypes.push(type);
  }
  console.log(`✓ Assessment Types: ${assessmentTypes.map((t) => t.name).join(', ')}`);

  // 8. Create Students and Enrollments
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
    await prisma.enrollment.create({
      data: {
        schoolId: school.id,
        studentId: student.id,
        academicYearId: academicYear.id,
        classId: classes[0].id,
        sectionId: section.id,
        status: 'ACTIVE',
      },
    });
  }
  console.log(`✓ Students: ${students.map((s) => `${s.firstName} ${s.lastName}`).join(', ')}`);
  console.log(`✓ Enrolled ${students.length} students in ${classes[0].name}`);

  // 9. Create Assessments with Scores
  const assessmentConfigs = [
    { name: 'Class Test 1', typeIndex: 0, weight: 20, totalMarks: 20 },
    { name: 'Mid-Term Exam', typeIndex: 1, weight: 30, totalMarks: 50 },
    { name: 'Final Exam', typeIndex: 2, weight: 50, totalMarks: 100 },
  ];

  for (const subject of subjects) {
    for (const config of assessmentConfigs) {
      const assessment = await prisma.assessment.create({
        data: {
          schoolId: school.id,
          academicYearId: academicYear.id,
          termId: terms[0].id,
          assessmentTypeId: assessmentTypes[config.typeIndex].id,
          name: `${subject.name} - ${config.name}`,
          code: `${subject.code}-${config.typeIndex + 1}`,
          classId: classes[0].id,
          sectionId: section.id,
          subjectId: subject.id,
          totalMarks: config.totalMarks,
          weight: config.weight,
          status: AssessmentStatus.PUBLISHED,
        },
      });

      // Create scores for each student
      for (const student of students) {
        // Find the enrollment for this student
        const enrollment = await prisma.enrollment.findFirst({
          where: {
            schoolId: school.id,
            studentId: student.id,
            academicYearId: academicYear.id,
            classId: classes[0].id,
          },
        });

        if (enrollment) {
          const rawScore = Math.floor(Math.random() * config.totalMarks * 0.4) + Math.floor(config.totalMarks * 0.6);
          await prisma.studentAssessmentScore.create({
            data: {
              schoolId: school.id,
              assessmentId: assessment.id,
              studentId: student.id,
              enrollmentId: enrollment.id,
              rawScore,
              maximumScore: config.totalMarks,
              percentage: (rawScore / config.totalMarks) * 100,
              status: ScoreStatus.APPROVED,
            },
          });
        }
      }
    }
  }
  console.log(`✓ Created assessments with scores for ${students.length} students`);

  console.log('\n✅ Seed complete!');
  console.log('\n📋 Next steps:');
  console.log('1. Open the Results page in the School Admin portal');
  console.log('2. Select "Academic Year 2026/2027", "Term 1", and "Class 1"');
  console.log('3. Click "Calculate results" to generate subject results');
  console.log('4. Click "Publish results" to make them visible to students');
}

seed()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
