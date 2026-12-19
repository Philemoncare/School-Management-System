import { BadRequestException } from '@nestjs/common';
import { ResultCalculationService } from '../src/results/result-calculation.service';
import { ResultsService } from '../src/results/results.service';

describe('Result calculation and publishing scope', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('calculates annual enrollments against the selected term and published assessments', async () => {
    const prisma: any = {
      enrollment: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'enrollment-1',
          schoolId: 'school-1',
          academicYearId: 'year-1',
          termId: null,
          classId: 'class-1',
          studentId: 'student-1',
          student: { id: 'student-1' },
        }),
      },
      assessment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'assessment-1',
            totalMarks: 100,
            weight: 1,
            scores: [{ rawScore: 80, status: 'SUBMITTED' }],
          },
        ]),
      },
      gradingPolicy: { findMany: jest.fn().mockResolvedValue([]) },
      gradingScale: { findMany: jest.fn().mockResolvedValue([]) },
      subjectResult: { upsert: jest.fn().mockResolvedValue({ id: 'result-1' }) },
    };

    const service = new ResultCalculationService(prisma);
    await service.calculateSubjectResult('enrollment-1', 'subject-1', {
      termId: 'term-1',
      academicYearId: 'year-1',
      classId: 'class-1',
    });

    const assessmentQuery = prisma.assessment.findMany.mock.calls[0][0];
    expect(assessmentQuery.where).toMatchObject({
      schoolId: 'school-1',
      academicYearId: 'year-1',
      classId: 'class-1',
      subjectId: 'subject-1',
      termId: 'term-1',
      status: 'PUBLISHED',
    });

    const upsert = prisma.subjectResult.upsert.mock.calls[0][0];
    expect(upsert.update).toMatchObject({ termId: 'term-1', percentage: 80 });
    expect(upsert.create).toMatchObject({
      termId: 'term-1',
      academicYearId: 'year-1',
      classId: 'class-1',
      percentage: 80,
      status: 'CALCULATED',
    });
  });

  it('does not create a zero/F subject result when no published assessment exists', async () => {
    const prisma: any = {
      enrollment: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'enrollment-1',
          schoolId: 'school-1',
          academicYearId: 'year-1',
          termId: null,
          classId: 'class-1',
          studentId: 'student-1',
        }),
      },
      assessment: { findMany: jest.fn().mockResolvedValue([]) },
      gradingPolicy: { findMany: jest.fn().mockResolvedValue([]) },
      gradingScale: { findMany: jest.fn().mockResolvedValue([]) },
      subjectResult: { upsert: jest.fn() },
    };

    const service = new ResultCalculationService(prisma);
    await expect(
      service.calculateSubjectResult('enrollment-1', 'subject-1', { termId: 'term-1' }),
    ).resolves.toBeNull();
    expect(prisma.subjectResult.upsert).not.toHaveBeenCalled();
  });

  it('uses subjects from published assessments when class-subject links are missing', async () => {
    const calculation: any = {
      calculateSubjectResult: jest.fn().mockResolvedValue({ id: 'subject-result-1' }),
      calculateOverallResult: jest.fn().mockResolvedValue({ id: 'overall-result-1' }),
      rankStudents: jest.fn().mockResolvedValue(undefined),
    };
    const prisma: any = {
      class: { findFirst: jest.fn().mockResolvedValue({ id: 'class-1', name: 'Class 1' }) },
      academicYear: {
        findFirst: jest.fn().mockResolvedValue({ id: 'year-1', name: '2026' }),
      },
      enrollment: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'enrollment-1' },
          { id: 'enrollment-2' },
        ]),
      },
      classSubject: { findMany: jest.fn().mockResolvedValue([]) },
      assessment: {
        findMany: jest.fn().mockResolvedValue([{ subjectId: 'subject-1' }]),
      },
    };
    const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new ResultsService(prisma, audit, calculation, {} as any, {} as any);

    const result: any = await service.calculateResultsForClass(
      'school-1',
      'class-1',
      'year-1',
      'term-1',
      'actor-1',
    );

    expect(prisma.enrollment.findMany.mock.calls[0][0].where).toMatchObject({
      schoolId: 'school-1',
      classId: 'class-1',
      academicYearId: 'year-1',
      status: 'ACTIVE',
      OR: [{ termId: 'term-1' }, { termId: null }],
    });
    expect(calculation.calculateSubjectResult).toHaveBeenCalledWith(
      'enrollment-1',
      'subject-1',
      { termId: 'term-1', academicYearId: 'year-1', classId: 'class-1' },
    );
    expect(calculation.calculateOverallResult).toHaveBeenCalledWith(
      'enrollment-1',
      { termId: 'term-1', academicYearId: 'year-1', classId: 'class-1' },
    );
    expect(calculation.rankStudents).toHaveBeenCalledWith(
      'school-1',
      'class-1',
      'year-1',
      'term-1',
    );
    expect(result).toMatchObject({
      students: 2,
      subjects: 1,
      subjectResults: 2,
      overallResults: 2,
    });
  });

  it('publishes only the selected term and explains when nothing is ready', async () => {
    const prisma: any = {
      class: { findFirst: jest.fn().mockResolvedValue({ id: 'class-1' }) },
      academicYear: { findFirst: jest.fn().mockResolvedValue({ id: 'year-1' }) },
      subjectResult: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
      overallResult: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
      $transaction: jest.fn(async (operations: any[]) => Promise.all(operations)),
    };
    const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
    const outbox: any = { dispatch: jest.fn().mockResolvedValue(undefined) };
    const service = new ResultsService(prisma, audit, {} as any, outbox, {} as any);

    const result: any = await service.publishResults(
      'school-1',
      'class-1',
      'year-1',
      'term-1',
      'actor-1',
    );

    expect(prisma.subjectResult.updateMany.mock.calls[0][0].where).toMatchObject({
      schoolId: 'school-1',
      classId: 'class-1',
      academicYearId: 'year-1',
      termId: 'term-1',
    });
    expect(result).toMatchObject({ published: 4, subjectResults: 2, overallResults: 2 });
    expect(outbox.dispatch).toHaveBeenCalled();

    prisma.subjectResult.updateMany.mockResolvedValue({ count: 0 });
    prisma.overallResult.updateMany.mockResolvedValue({ count: 0 });
    const empty: any = await service.publishResults(
      'school-1',
      'class-1',
      'year-1',
      'term-1',
      'actor-1',
    );
    expect(empty.published).toBe(0);
    expect(empty.message).toMatch(/Calculate results first/i);
  });

  it('requires an explicit term when publishing so a missing value cannot widen scope', async () => {
    const service = new ResultsService({} as any, {} as any, {} as any, {} as any, {} as any);
    await expect(
      service.publishResults('school-1', 'class-1', 'year-1', undefined, 'actor-1'),
    ).rejects.toThrow(BadRequestException);
  });
});
