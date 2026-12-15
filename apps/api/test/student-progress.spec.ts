import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { StudentProgressService } from '../src/student-progress/student-progress.service';

const YEAR = { id: 'year-1', name: '2025/2026', isCurrent: true, startDate: new Date('2025-09-01'), endDate: new Date('2026-07-31') };
const TERM_1 = { id: 'term-1', name: 'Term 1', sequence: 1, academicYearId: 'year-1', startDate: new Date('2025-09-01'), endDate: new Date('2025-12-15'), academicYear: { name: '2025/2026', startDate: YEAR.startDate } };
const TERM_2 = { id: 'term-2', name: 'Term 2', sequence: 2, academicYearId: 'year-1', startDate: new Date('2026-01-10'), endDate: new Date('2026-04-10'), academicYear: { name: '2025/2026', startDate: YEAR.startDate } };
const MATH = { id: 'subj-math', name: 'Mathematics', code: 'MATH' };
const ENGLISH = { id: 'subj-eng', name: 'English', code: 'ENG' };
const ENROLLMENT = {
  id: 'enrollment-1',
  classId: 'class-1',
  sectionId: 'section-1',
  academicYearId: 'year-1',
  termId: 'term-2',
  status: 'ACTIVE',
  class: { id: 'class-1', name: 'JHS 1' },
  section: { id: 'section-1', name: 'A' },
  academicYear: { id: 'year-1', name: '2025/2026' },
  term: { id: 'term-2', name: 'Term 2' },
};
const STUDENT = {
  id: 'student-1',
  schoolId: 'school-1',
  firstName: 'Kwame',
  middleName: null,
  lastName: 'Osei',
  studentNumber: 'STU-001',
  photoUrl: null,
  enrollments: [ENROLLMENT],
};

function makeService() {
  const prisma: any = {
    student: { findFirst: jest.fn().mockResolvedValue(STUDENT) },
    subjectResult: { findMany: jest.fn().mockResolvedValue([]) },
    studentAssessmentScore: { findMany: jest.fn().mockResolvedValue([]) },
    overallResult: { findMany: jest.fn().mockResolvedValue([]) },
    studentAttendance: { findMany: jest.fn().mockResolvedValue([]) },
    classAssignment: { findMany: jest.fn().mockResolvedValue([]) },
    examinationSession: { findMany: jest.fn().mockResolvedValue([]) },
    studentAchievement: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(async ({ data }: any) => ({ id: 'achievement-1', ...data })),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
      delete: jest.fn().mockResolvedValue({}),
    },
    studentFeedback: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(async ({ data }: any) => ({ id: 'feedback-1', ...data })),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
      delete: jest.fn().mockResolvedValue({}),
    },
    reportCard: { findMany: jest.fn().mockResolvedValue([]) },
    reportCardTemplate: { findUnique: jest.fn().mockResolvedValue({ showPosition: true }) },
    learningResource: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(async ({ data }: any) => ({ id: 'resource-1', ...data })),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
      delete: jest.fn().mockResolvedValue({}),
    },
    studentGoal: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(async ({ data }: any) => ({ id: 'goal-1', ...data })),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
      delete: jest.fn().mockResolvedValue({}),
    },
    academicYear: {
      findMany: jest.fn().mockResolvedValue([YEAR]),
      findFirst: jest.fn().mockResolvedValue(YEAR),
    },
    term: {
      findMany: jest.fn().mockResolvedValue([TERM_1, TERM_2]),
      findFirst: jest.fn().mockResolvedValue(TERM_2),
    },
    academicCalendar: { findMany: jest.fn().mockResolvedValue([]) },
    subject: { findFirst: jest.fn().mockResolvedValue(MATH) },
    class: { findFirst: jest.fn().mockResolvedValue({ id: 'class-1', name: 'JHS 1' }) },
    section: { findFirst: jest.fn().mockResolvedValue({ id: 'section-1', classId: 'class-1' }) },
    announcement: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const audit: any = { log: jest.fn().mockResolvedValue({}) };
  const service = new StudentProgressService(prisma as any, audit as any);
  return { service, prisma, audit };
}

function installRealRecords(prisma: any) {
  prisma.subjectResult.findMany.mockResolvedValue([
    {
      id: 'r-math-1', subjectId: MATH.id, subject: MATH, termId: TERM_1.id, term: TERM_1, academicYearId: YEAR.id, academicYear: YEAR,
      percentage: 60, grade: 'C', status: 'PUBLISHED', publishedAt: new Date('2025-12-01'), remark: null,
    },
    {
      id: 'r-math-2', subjectId: MATH.id, subject: MATH, termId: TERM_2.id, term: TERM_2, academicYearId: YEAR.id, academicYear: YEAR,
      percentage: 75, grade: 'B', status: 'PUBLISHED', publishedAt: new Date('2026-03-20'), remark: null,
    },
    {
      id: 'r-eng-1', subjectId: ENGLISH.id, subject: ENGLISH, termId: TERM_1.id, term: TERM_1, academicYearId: YEAR.id, academicYear: YEAR,
      percentage: 80, grade: 'B', status: 'PUBLISHED', publishedAt: new Date('2025-12-01'), remark: null,
    },
    {
      id: 'r-eng-2', subjectId: ENGLISH.id, subject: ENGLISH, termId: TERM_2.id, term: TERM_2, academicYearId: YEAR.id, academicYear: YEAR,
      percentage: 78, grade: 'B', status: 'PUBLISHED', publishedAt: new Date('2026-03-20'), remark: null,
    },
  ]);
  prisma.overallResult.findMany.mockResolvedValue([
    {
      id: 'overall-1', termId: TERM_1.id, term: TERM_1, academicYearId: YEAR.id, academicYear: YEAR,
      averagePercentage: 70, position: 5, totalStudents: 40, status: 'PUBLISHED', publishedAt: new Date('2025-12-02'),
    },
    {
      id: 'overall-2', termId: TERM_2.id, term: TERM_2, academicYearId: YEAR.id, academicYear: YEAR,
      averagePercentage: 76.5, position: 3, totalStudents: 40, status: 'PUBLISHED', publishedAt: new Date('2026-03-21'),
    },
  ]);
  prisma.studentAttendance.findMany.mockResolvedValue([
    // Term 1: 1 present, 1 absent => 50%
    { id: 'att-1', status: 'PRESENT', session: { id: 's-1', date: new Date('2026-02-10'), termId: TERM_1.id, academicYearId: YEAR.id, status: 'CLOSED', term: TERM_1 } },
    { id: 'att-2', status: 'ABSENT', session: { id: 's-2', date: new Date('2026-02-11'), termId: TERM_1.id, academicYearId: YEAR.id, status: 'CLOSED', term: TERM_1 } },
    // Term 2: 2 present + 1 late + 1 absent => 75%
    { id: 'att-3', status: 'PRESENT', session: { id: 's-3', date: new Date('2026-02-10'), termId: TERM_2.id, academicYearId: YEAR.id, status: 'CLOSED', term: TERM_2 } },
    { id: 'att-4', status: 'LATE', session: { id: 's-4', date: new Date('2026-02-11'), termId: TERM_2.id, academicYearId: YEAR.id, status: 'CLOSED', term: TERM_2 } },
    { id: 'att-5', status: 'ABSENT', session: { id: 's-5', date: new Date('2026-02-12'), termId: TERM_2.id, academicYearId: YEAR.id, status: 'CLOSED', term: TERM_2 } },
    { id: 'att-6', status: 'PRESENT', session: { id: 's-6', date: new Date('2026-02-13'), termId: TERM_2.id, academicYearId: YEAR.id, status: 'CLOSED', term: TERM_2 } },
  ]);
  prisma.classAssignment.findMany.mockResolvedValue([
    {
      id: 'assignment-1', title: 'Algebra worksheet', subjectId: MATH.id, subject: MATH, dueDate: new Date('2026-03-01'),
      termId: TERM_2.id, term: TERM_2, submissions: [{ id: 'sub-1', studentId: STUDENT.id, status: 'SUBMITTED', submittedAt: new Date('2026-02-28'), grade: null, feedback: null }],
    },
    {
      id: 'assignment-2', title: 'Essay draft', subjectId: ENGLISH.id, subject: ENGLISH, dueDate: new Date('2026-12-30'),
      termId: TERM_2.id, term: TERM_2, submissions: [],
    },
  ]);
  prisma.examinationSession.findMany.mockResolvedValue([
    {
      id: 'exam-1', subjectId: MATH.id, subject: MATH, date: new Date('2026-12-20'), startTime: '09:00', endTime: '11:00',
      room: { id: 'room-1', name: 'Hall A' }, period: { id: 'period-1', name: 'End of Term Exams', startDate: new Date('2026-12-18'), endDate: new Date('2026-12-23') }, instructions: 'Bring a calculator',
    },
  ]);
  prisma.studentAchievement.findMany.mockResolvedValue([
    {
      id: 'achievement-1', schoolId: 'school-1', studentId: STUDENT.id, title: 'Science Fair Winner', description: 'First place',
      category: 'ACADEMIC', achievedOn: new Date('2026-03-05'), certificateUrl: 'https://example.com/certificate', status: 'PUBLISHED',
    },
  ]);
  prisma.studentFeedback.findMany.mockResolvedValue([
    {
      id: 'feedback-1', title: 'Great progress', content: 'Consistent effort in Mathematics', category: 'PRAISE', status: 'PUBLISHED',
      visibleToStudent: true, visibleToGuardians: true, publishedAt: new Date('2026-03-10'), createdAt: new Date('2026-03-10'),
      teacher: { id: 'teacher-1', firstName: 'Ama', lastName: 'Mensah' }, subject: MATH, subjectId: MATH.id, term: { id: TERM_2.id, name: 'Term 2' },
    },
  ]);
  prisma.reportCard.findMany.mockResolvedValue([
    {
      id: 'card-1', termId: TERM_2.id, term: TERM_2, averagePercentage: 76.5, rank: 3, teacherComment: 'Keep it up',
      principalComment: null, publishedAt: new Date('2026-03-25'), issueDate: null, fileUrl: null, subjectSnapshots: [],
    },
  ]);
  prisma.studentGoal.findMany.mockResolvedValue([
    {
      id: 'goal-1', schoolId: 'school-1', studentId: STUDENT.id, title: 'Reach 80% in Maths', description: null,
      category: 'ACADEMIC', subjectId: MATH.id, subject: { id: MATH.id, name: MATH.name }, targetValue: 80, targetUnit: '%',
      targetDate: new Date('2026-06-30'), status: 'ACTIVE', completedAt: null, createdAt: new Date('2026-01-05'), updatedAt: new Date('2026-01-05'),
    },
  ]);
  prisma.learningResource.findMany.mockResolvedValue([
    {
      id: 'resource-1', title: 'Fractions revision notes', description: 'Class notes', type: 'NOTE', url: 'https://example.com/notes',
      subjectId: MATH.id, subject: MATH, teacher: { id: 'teacher-1', firstName: 'Ama', lastName: 'Mensah' }, classId: 'class-1', sectionId: null,
      createdAt: new Date('2026-02-01'),
    },
  ]);
}

describe('StudentProgressService analytics from real records', () => {
  it('reports missing data as unavailable instead of fabricating results', async () => {
    const { service, prisma } = makeService();
    prisma.student.findFirst.mockResolvedValue({ ...STUDENT, enrollments: [] });
    prisma.academicYear.findMany.mockResolvedValue([]);
    prisma.term.findMany.mockResolvedValue([]);

    const result: any = await service.getProgress('school-1', 'student-1');

    expect(result.summary.overallAverage).toBeNull();
    expect(result.summary.previousAverage).toBeNull();
    expect(result.summary.change).toBeNull();
    expect(result.summary.trend).toBe('INSUFFICIENT_DATA');
    expect(result.summary.hasAcademicData).toBe(false);
    expect(result.summary.classPosition).toBeNull();
    expect(result.subjectPerformance).toEqual([]);
    expect(result.trendPoints).toEqual([]);
    expect(result.attendance.available).toBe(false);
    expect(result.attendance.rate).toBeNull();
    expect(result.attendance.consistency).toBe('NO_DATA');
    expect(result.attendance.timeline).toEqual([]);
    expect(result.assignments.available).toBe(false);
    expect(result.assignments.completionRate).toBeNull();
    expect(result.achievements).toEqual([]);
    expect(result.feedback).toEqual([]);
    expect(result.resources).toEqual([]);
    expect(result.goals).toEqual([]);
    expect(result.growthIndicators.find((item: any) => item.key === 'academics').available).toBe(false);
    expect(result.growthIndicators.find((item: any) => item.key === 'participation').available).toBe(false);
    expect(result.insights[0].type).toBe('info');
    expect(result.student.fullName).toBe('Kwame Osei');
    expect(prisma.student.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'student-1', schoolId: 'school-1' } }),
    );
  });

  it('computes averages, subject trends, attendance, assignments, exams and goal progress from verified records', async () => {
    const { service, prisma } = makeService();
    installRealRecords(prisma);

    const result: any = await service.getProgress('school-1', 'student-1', { termId: 'term-2' }, 'student');

    expect(result.summary.overallAverage).toBe(76.5);
    expect(result.summary.previousAverage).toBe(70);
    expect(result.summary.change).toBe(6.5);
    expect(result.summary.trend).toBe('IMPROVING');
    expect(result.summary.comparisonBasis).toBe('OVERALL_RESULT');
    expect(result.summary.classPosition).toEqual({ position: 3, totalStudents: 40, termName: 'Term 2' });
    expect(result.summary.positionPolicyEnabled).toBe(true);
    expect(result.summary.bestSubjects.map((item: any) => item.subjectName)).toEqual(['English', 'Mathematics']);
    expect(result.summary.improvementSubjects[0]).toMatchObject({ subjectName: 'Mathematics', change: 15 });
    expect(result.summary.highestResult).toMatchObject({ subjectName: 'English', percentage: 78 });
    expect(result.summary.lowestResult).toMatchObject({ subjectName: 'Mathematics', percentage: 75 });

    const math = result.subjectPerformance.find((item: any) => item.subjectId === MATH.id);
    const english = result.subjectPerformance.find((item: any) => item.subjectId === ENGLISH.id);
    expect(math).toMatchObject({ currentPercentage: 75, previousPercentage: 60, change: 15, trend: 'IMPROVING', source: 'SUBJECT_RESULT' });
    expect(english).toMatchObject({ currentPercentage: 78, previousPercentage: 80, change: -2, trend: 'DECLINING', source: 'SUBJECT_RESULT' });
    expect(math.needsImprovement).toBe(false);

    expect(result.termComparison).toHaveLength(2);
    expect(result.termComparison[1]).toMatchObject({ termName: 'Term 2', average: 76.5, previousAverage: 70, change: 6.5, trend: 'IMPROVING' });

    expect(result.attendance).toMatchObject({
      available: true, totalRecords: 4, present: 2, absent: 1, late: 1, excused: 0,
      rate: 75, previousRate: 50, previousTermName: 'Term 1', change: 25, consistency: 'NEEDS_ATTENTION',
    });
    expect(result.attendance.timeline).toHaveLength(1);
    expect(result.attendance.timeline[0]).toMatchObject({ key: '2026-02', total: 4, rate: 75 });

    expect(result.assignments).toMatchObject({ available: true, total: 2, completed: 1, pending: 1, completionRate: 50 });
    expect(result.assignments.items).toHaveLength(2);
    expect(result.assignments.upcoming).toHaveLength(1);

    expect(result.upcomingExams).toHaveLength(1);
    expect(result.upcomingExams[0]).toMatchObject({ subjectName: 'Mathematics', roomName: 'Hall A', examPeriodName: 'End of Term Exams' });

    expect(result.feedback).toHaveLength(2);
    expect(result.feedback.some((item: any) => item.source === 'REPORT_CARD' && item.content === 'Keep it up')).toBe(true);
    expect(result.achievements).toHaveLength(1);
    expect(result.resources).toHaveLength(1);

    expect(result.goals[0]).toMatchObject({
      title: 'Reach 80% in Maths', progressSupported: true, currentValue: 75, progressPercent: 93.8, supportingLabel: 'Mathematics latest verified score',
    });

    expect(result.activityTimeline.length).toBeGreaterThan(0);
    expect(result.insights.length).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toMatch(/mock|fabricated|lorem ipsum/i);
  });

  it('hides class position when the school report-card policy disables it', async () => {
    const { service, prisma } = makeService();
    installRealRecords(prisma);
    prisma.reportCardTemplate.findUnique.mockResolvedValue({ showPosition: false });

    const result: any = await service.getProgress('school-1', 'student-1', {}, 'student');

    expect(result.summary.positionPolicyEnabled).toBe(false);
    expect(result.summary.classPosition).toBeNull();
    expect(result.reportCards[0].rank).toBeNull();
  });

  it('scopes feedback visibility by audience for students, guardians and staff', async () => {
    const { service, prisma } = makeService();
    installRealRecords(prisma);
    prisma.studentFeedback.findMany.mockResolvedValue([]);

    await service.getProgress('school-1', 'student-1', {}, 'student');
    let where = prisma.studentFeedback.findMany.mock.calls.at(-1)[0].where;
    expect(where).toMatchObject({ schoolId: 'school-1', studentId: 'student-1', status: 'PUBLISHED', visibleToStudent: true });

    await service.getProgress('school-1', 'student-1', {}, 'guardian');
    where = prisma.studentFeedback.findMany.mock.calls.at(-1)[0].where;
    expect(where).toMatchObject({ visibleToGuardians: true });
    expect(where.visibleToStudent).toBeUndefined();

    await service.getProgress('school-1', 'student-1', {}, 'staff');
    where = prisma.studentFeedback.findMany.mock.calls.at(-1)[0].where;
    expect(where.visibleToStudent).toBeUndefined();
    expect(where.visibleToGuardians).toBeUndefined();
  });

  it('returns development data including only published announcements for the student audience', async () => {
    const { service, prisma } = makeService();
    installRealRecords(prisma);
    prisma.announcement.findMany.mockResolvedValue([
      { id: 'ann-1', title: 'Sports day', content: 'Friday', priority: 'NORMAL', createdAt: new Date('2026-03-01'), publishAt: null },
    ]);

    const result: any = await service.getDevelopment('school-1', 'student-1', {}, 'guardian');

    expect(result.goals).toHaveLength(1);
    expect(result.subjectsNeedingAttention).toEqual([]);
    expect(result.upcomingEvents.some((event: any) => event.type === 'EXAMINATION')).toBe(true);
    expect(result.announcements).toHaveLength(1);
    const where = prisma.announcement.findMany.mock.calls.at(-1)[0].where;
    expect(where).toMatchObject({ schoolId: 'school-1', status: 'PUBLISHED' });
    expect(JSON.stringify(where)).toContain('"audienceType":"STUDENTS"');
    expect(JSON.stringify(where)).toContain('"studentId":"student-1"');
    expect(JSON.stringify(where)).toContain('"classId":"class-1"');
  });

  it('builds the teacher growth summary without exposing annual report-card metadata', async () => {
    const { service, prisma } = makeService();
    installRealRecords(prisma);

    const result: any = await service.getStudentGrowthForTeacher('school-1', 'student-1', { termId: 'term-2' });

    expect(result.student.id).toBe('student-1');
    expect(result.summary.overallAverage).toBe(76.5);
    expect(result.subjectPerformance).toHaveLength(2);
    expect(result.upcomingExams).toHaveLength(1);
    expect(result.reportCards).toBeUndefined();
    expect(result.activityTimeline).toBeUndefined();
  });
});

describe('StudentProgressService validation and ownership', () => {
  beforeEach(() => jest.clearAllMocks());

  it('validates goal creation inputs and writes audit metadata', async () => {
    const { service, prisma, audit } = makeService();

    await expect(service.createGoal('school-1', 'student-1', 'user-1', { title: ' ', category: 'ACADEMIC' }))
      .rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.createGoal('school-1', 'student-1', 'user-1', { title: 'Maths target', category: 'ACADEMIC', subjectId: MATH.id, targetValue: 120 }),
    ).rejects.toThrow('Percentage targets cannot be above 100.');

    prisma.subject.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.createGoal('school-1', 'student-1', 'user-1', { title: 'Maths target', category: 'ACADEMIC', subjectId: 'other-school-subject', targetValue: 80 }),
    ).rejects.toThrow('Subject not found in this school.');

    const input = { title: 'Reach 80% in Maths', category: 'ACADEMIC', subjectId: MATH.id, targetValue: 80, targetDate: '2026-06-30', description: 'Stay consistent' };
    const created = await service.createGoal('school-1', 'student-1', 'user-1', input);
    expect(created).toMatchObject({ id: 'goal-1', schoolId: 'school-1', studentId: 'student-1', createdById: 'user-1', status: 'ACTIVE', targetValue: 80, targetUnit: '%' });
    expect(prisma.studentGoal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ schoolId: 'school-1', studentId: 'student-1', subjectId: MATH.id }),
    }));
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1', schoolId: 'school-1', action: 'STUDENT_GOAL_CREATED', resourceId: 'goal-1',
    }));
  });

  it('scopes goal update and delete to the student and school', async () => {
    const { service, prisma, audit } = makeService();

    await expect(service.updateGoal('school-1', 'student-1', 'goal-foreign', 'user-1', { title: 'Updated' }))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.studentGoal.findFirst).toHaveBeenCalledWith({ where: { id: 'goal-foreign', schoolId: 'school-1', studentId: 'student-1' } });
    expect(prisma.studentGoal.update).not.toHaveBeenCalled();

    await expect(service.deleteGoal('school-1', 'student-2', 'goal-1', 'user-2')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.studentGoal.delete).not.toHaveBeenCalled();

    prisma.studentGoal.findFirst.mockResolvedValueOnce({ id: 'goal-1', schoolId: 'school-1', studentId: 'student-1' });
    const updated = await service.updateGoal('school-1', 'student-1', 'goal-1', 'user-1', { status: 'completed', title: 'Done' });
    expect(updated).toMatchObject({ id: 'goal-1', title: 'Done', status: 'COMPLETED' });
    expect(updated.completedAt).toBeInstanceOf(Date);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'STUDENT_GOAL_UPDATED' }));
  });

  it('validates and records staff-managed feedback with visibility defaults', async () => {
    const { service, prisma, audit } = makeService();

    await expect(service.createFeedback('school-1', 'student-1', { id: 'user-1', teacherId: 'teacher-1' }, { content: '  ' }))
      .rejects.toThrow('Feedback comment is required.');
    await expect(service.createFeedback('school-1', 'student-1', { id: 'user-1', teacherId: 'teacher-1' }, { content: 'Good', category: 'UNKNOWN' }))
      .rejects.toThrow('Invalid feedback category.');

    const created = await service.createFeedback('school-1', 'student-1', { id: 'user-1', teacherId: 'teacher-1' }, {
      title: 'Praise', content: 'Excellent participation', category: 'PRAISE', subjectId: MATH.id, termId: TERM_2.id,
    });
    expect(created).toMatchObject({
      schoolId: 'school-1', studentId: 'student-1', teacherId: 'teacher-1', subjectId: MATH.id, termId: TERM_2.id,
      academicYearId: 'year-1', category: 'PRAISE', status: 'PUBLISHED', visibleToStudent: true, visibleToGuardians: true,
    });
    expect(created.publishedAt).toBeInstanceOf(Date);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'STUDENT_FEEDBACK_CREATED' }));

    prisma.studentFeedback.findFirst.mockResolvedValueOnce({ id: 'feedback-9', schoolId: 'school-1', studentId: 'student-1', teacherId: 'teacher-2', createdById: 'user-2' });
    await expect(service.updateFeedback('school-1', 'feedback-9', { id: 'user-1', teacherId: 'teacher-1', manager: false }, { content: 'Changed' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.studentFeedback.update).not.toHaveBeenCalled();

    prisma.studentFeedback.findFirst.mockResolvedValueOnce({ id: 'feedback-9', schoolId: 'school-1', studentId: 'student-1', teacherId: 'teacher-2', createdById: 'user-2' });
    const managerUpdate = await service.updateFeedback('school-1', 'feedback-9', { id: 'admin-1', manager: true }, { visibleToGuardians: false });
    expect(managerUpdate).toMatchObject({ id: 'feedback-9', visibleToGuardians: false });
  });

  it('validates achievement certificate links', async () => {
    const { service, prisma, audit } = makeService();

    await expect(service.createAchievement('school-1', 'student-1', 'user-1', { title: 'Award', certificateUrl: 'javascript:alert(1)' }))
      .rejects.toThrow('Certificate link must start with http:// or https://.');
    expect(prisma.studentAchievement.create).not.toHaveBeenCalled();

    const created = await service.createAchievement('school-1', 'student-1', 'user-1', {
      title: 'Science Fair', category: 'ACADEMIC', certificateUrl: 'https://example.com/cert', status: 'draft',
    });
    expect(created).toMatchObject({ title: 'Science Fair', category: 'ACADEMIC', status: 'DRAFT', createdById: 'user-1' });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'STUDENT_ACHIEVEMENT_CREATED' }));

    prisma.studentAchievement.findFirst.mockResolvedValueOnce({ id: 'achievement-1', schoolId: 'school-1', studentId: 'student-1' });
    await expect(service.updateAchievement('school-1', 'student-1', 'achievement-1', 'user-1', { certificateUrl: 'ftp://example.com/file' }))
      .rejects.toThrow('Certificate link must start with http:// or https://.');
  });

  it('validates resource links and enforces teacher ownership', async () => {
    const { service, prisma, audit } = makeService();

    await expect(service.createResource('school-1', { id: 'user-1', teacherId: 'teacher-1' }, { title: 'Notes', url: 'not-a-url' }))
      .rejects.toThrow('Resource link must start with http:// or https://.');
    await expect(service.createResource('school-1', { id: 'user-1', teacherId: null, manager: false }, { title: 'Notes', url: 'https://example.com/notes', classId: 'class-1' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.learningResource.create).not.toHaveBeenCalled();

    const created = await service.createResource('school-1', { id: 'user-1', teacherId: 'teacher-1' }, {
      title: 'Fractions notes', url: 'https://example.com/notes', type: 'NOTE', classId: 'class-1', subjectId: MATH.id,
    });
    expect(created).toMatchObject({
      schoolId: 'school-1', classId: 'class-1', subjectId: MATH.id, teacherId: 'teacher-1', type: 'NOTE', status: 'PUBLISHED', createdById: 'user-1',
    });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'LEARNING_RESOURCE_CREATED' }));

    prisma.learningResource.findFirst.mockResolvedValueOnce({ id: 'resource-9', schoolId: 'school-1', teacherId: 'teacher-2', createdById: 'user-2' });
    await expect(service.deleteResource('school-1', 'resource-9', { id: 'user-1', teacherId: 'teacher-1', manager: false }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.learningResource.delete).not.toHaveBeenCalled();

    await service.listManagedResources('school-1', { teacherId: 'teacher-1', classId: 'class-1' });
    expect(prisma.learningResource.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { schoolId: 'school-1', teacherId: 'teacher-1', classId: 'class-1' },
    }));
  });
});
