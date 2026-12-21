import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AssessmentStatus, ResultStatus } from '@prisma/client';
import { ResultsService } from '../src/results/results.service';
import { AssessmentsService } from '../src/assessments/assessments.service';

function resultsFixture() {
  const prisma: any = {
    subjectResult: {
      updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      count: jest.fn().mockResolvedValue(0),
    },
    overallResult: {
      updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      count: jest.fn().mockResolvedValue(0),
    },
    class: { findFirst: jest.fn().mockResolvedValue({ id: 'class-1' }) },
    academicYear: { findFirst: jest.fn().mockResolvedValue({ id: 'year-1' }) },
    $transaction: jest.fn().mockImplementation((ops: any[]) => Promise.all(ops)),
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const calculation = {};
  const outbox = { dispatch: jest.fn().mockResolvedValue(undefined) };
  const access = {};
  const service = new ResultsService(
    prisma,
    audit as any,
    calculation as any,
    outbox as any,
    access as any,
  );
  return { service, prisma, audit, outbox };
}

const filters = {
  classId: 'class-1',
  academicYearId: 'year-1',
  termId: 'term-1',
};

describe('Step 13 result workflow and publication gates', () => {
  it('submits calculated results for review and requires a tenant/year/term scope', async () => {
    const { service, prisma, audit } = resultsFixture();
    const result = await service.submitResults('school-1', filters, 'actor-1');
    expect(result.subjectResults).toBe(2);
    expect(result.overallResults).toBe(2);
    expect(prisma.subjectResult.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          schoolId: 'school-1',
          academicYearId: 'year-1',
          termId: 'term-1',
          status: { in: [ResultStatus.DRAFT, ResultStatus.CALCULATED] },
        }),
        data: { status: ResultStatus.SUBMITTED },
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'RESULTS_SUBMITTED', userId: 'actor-1' }),
    );

    await expect(
      service.submitResults('school-1', { classId: 'class-1' }, 'actor-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('moves submitted results under review then approves only complete results', async () => {
    const { service, prisma } = resultsFixture();
    await service.reviewResults('school-1', filters, 'manager-1');
    expect(prisma.overallResult.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: ResultStatus.SUBMITTED }),
        data: expect.objectContaining({
          status: ResultStatus.UNDER_REVIEW,
          reviewedById: 'manager-1',
        }),
      }),
    );

    const approved = await service.approveResults('school-1', filters, 'manager-1');
    expect(approved.subjectResults).toBe(2);
    const approveCall = prisma.subjectResult.updateMany.mock.calls.find(
      (call: any[]) => call[0]?.data?.status === ResultStatus.APPROVED,
    );
    expect(approveCall[0].where).toMatchObject({
      schoolId: 'school-1',
      isIncomplete: false,
      status: ResultStatus.UNDER_REVIEW,
    });
  });

  it('refuses to approve incomplete results', async () => {
    const { service, prisma } = resultsFixture();
    prisma.subjectResult.count.mockResolvedValue(2);
    await expect(
      service.approveResults('school-1', filters, 'manager-1'),
    ).rejects.toThrow(/incomplete results/i);
    expect(prisma.subjectResult.updateMany).not.toHaveBeenCalled();
  });

  it('requires a reason to return results and resets them to CALCULATED', async () => {
    const { service, prisma, audit } = resultsFixture();
    await expect(service.rejectResults('school-1', filters, '', 'manager-1')).rejects.toThrow(
      /reason/i,
    );
    const result = await service.rejectResults(
      'school-1',
      filters,
      'Marks for Basic 4 Maths need correction',
      'manager-1',
    );
    expect(result.subjectResults).toBe(2);
    expect(prisma.subjectResult.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: [ResultStatus.SUBMITTED, ResultStatus.UNDER_REVIEW] },
        }),
        data: expect.objectContaining({
          status: ResultStatus.CALCULATED,
          returnedReason: 'Marks for Basic 4 Maths need correction',
        }),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'RESULTS_REJECTED' }),
    );
  });

  it('publishes only manager-approved complete results', async () => {
    const { service, prisma, audit, outbox } = resultsFixture();
    const result = await service.publishResults(
      'school-1',
      'class-1',
      'year-1',
      'term-1',
      'manager-1',
    );
    expect(result.published).toBe(4);
    const call = prisma.subjectResult.updateMany.mock.calls[0][0];
    expect(call.where).toMatchObject({
      schoolId: 'school-1',
      classId: 'class-1',
      academicYearId: 'year-1',
      termId: 'term-1',
      isIncomplete: false,
      status: { in: [ResultStatus.APPROVED] },
    });
    expect(call.data).toMatchObject({ status: ResultStatus.PUBLISHED });
    expect(outbox.dispatch).toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'RESULTS_PUBLISHED' }),
    );
  });

  it('voids results by scope and protects locked rows', async () => {
    const { service, prisma, audit } = resultsFixture();
    const result = await service.voidResults(
      'school-1',
      { academicYearId: 'year-1', classId: 'class-1', termId: 'term-1', reason: 'Data entry error' },
      'admin-1',
    );
    expect(result.voided).toBe(4);
    const subjectCall = prisma.subjectResult.updateMany.mock.calls[0][0];
    expect(subjectCall.where).toMatchObject({
      schoolId: 'school-1',
      classId: 'class-1',
      academicYearId: 'year-1',
      termId: 'term-1',
      status: { notIn: [ResultStatus.LOCKED, ResultStatus.WITHDRAWN] },
    });
    expect(subjectCall.data).toMatchObject({ status: ResultStatus.WITHDRAWN });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'RESULTS_VOIDED' }),
    );
  });

  it('rejects voiding when locked results are targeted by ID', async () => {
    const { service, prisma } = resultsFixture();
    prisma.subjectResult.count.mockResolvedValue(1);
    await expect(
      service.voidResults(
        'school-1',
        { subjectResultIds: ['sr-1'], reason: 'test' },
        'admin-1',
      ),
    ).rejects.toThrow(/locked/i);
  });

  it('requires a scope or IDs to void', async () => {
    const { service } = resultsFixture();
    await expect(
      service.voidResults('school-1', {}, 'admin-1'),
    ).rejects.toThrow(/select results|academic year/i);
  });
});

function assessmentsFixture(options: {
  status: AssessmentStatus;
  unrestricted?: boolean;
  scores?: any[];
  enrollments?: any[];
}) {
  const assessment: any = {
    id: 'assessment-1',
    schoolId: 'school-1',
    academicYearId: 'year-1',
    termId: 'term-1',
    classId: 'class-1',
    sectionId: null,
    subjectId: 'subject-1',
    status: options.status,
    components: [],
    submittedById: null,
    reviewedById: null,
    approvedById: null,
  };
  const updated: any = { ...assessment };
  const prisma: any = {
    assessment: {
      findFirst: jest.fn().mockResolvedValue(assessment),
      update: jest.fn().mockImplementation(async ({ data }: any) => {
        Object.assign(updated, data);
        return updated;
      }),
    },
    enrollment: {
      findMany: jest.fn().mockResolvedValue(
        options.enrollments ?? [
          { id: 'enrollment-1', studentId: 'student-1', student: { firstName: 'Ama', lastName: 'Mensah' } },
        ],
      ),
    },
    studentAssessmentScore: {
      findMany: jest.fn().mockResolvedValue(options.scores ?? []),
    },
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const access = {
    resolve: jest.fn().mockResolvedValue({
      unrestricted: Boolean(options.unrestricted),
      isTeacher: !options.unrestricted,
      isManager: Boolean(options.unrestricted),
      assignments: [{ classId: 'class-1', subjectId: 'subject-1', sectionId: null }],
      classIds: ['class-1'],
      subjectIds: ['subject-1'],
      sectionIds: [],
      studentIds: [],
    }),
    assertCovers: jest.fn(),
  };
  const service = new AssessmentsService(prisma, audit as any, access as any);
  return { service, prisma, audit, access };
}

describe('Step 13 assessment workflow and completion gates', () => {
  it('allows an assigned teacher to submit only when every expected mark is present', async () => {
    const complete = assessmentsFixture({
      status: AssessmentStatus.DRAFT,
      scores: [
        {
          studentId: 'student-1',
          assessmentComponentId: null,
          rawScore: 50,
          maximumScore: 100,
          status: 'SUBMITTED',
        },
      ],
    });
    const updated: any = await complete.service.submit('school-1', 'assessment-1', {
      id: 'teacher-1',
      roles: ['TEACHER'],
    });
    expect(updated.status).toBe(AssessmentStatus.SUBMITTED);
    expect(complete.prisma.assessment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: AssessmentStatus.SUBMITTED,
          submittedById: 'teacher-1',
        }),
      }),
    );
    expect(complete.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ASSESSMENT_SUBMITTED' }),
    );

    const incomplete = assessmentsFixture({ status: AssessmentStatus.DRAFT, scores: [] });
    await expect(
      incomplete.service.submit('school-1', 'assessment-1', {
        id: 'teacher-1',
        roles: ['TEACHER'],
      }),
    ).rejects.toThrow(/score entry is still missing/i);
    expect(incomplete.prisma.assessment.update).not.toHaveBeenCalled();
  });

  it('blocks teachers from approving or entering manager workflow states', async () => {
    const { service } = assessmentsFixture({
      status: AssessmentStatus.SUBMITTED,
      unrestricted: false,
      scores: [
        { studentId: 'student-1', assessmentComponentId: null, rawScore: 70, maximumScore: 100, status: 'SUBMITTED' },
      ],
    });
    await expect(
      service.updateStatus('school-1', 'assessment-1', AssessmentStatus.APPROVED, {
        id: 'teacher-1',
        roles: ['TEACHER'],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets managers return an assessment with a reason and records reviewer metadata', async () => {
    const { service, prisma, audit } = assessmentsFixture({
      status: AssessmentStatus.SUBMITTED,
      unrestricted: true,
    });
    expect(() =>
      service.reject('school-1', 'assessment-1', '', { id: 'manager-1', roles: ['PRINCIPAL'] }),
    ).toThrow(/reason/i);

    const returned: any = await service.reject(
      'school-1',
      'assessment-1',
      'Quiz marks do not match the mark sheet',
      { id: 'manager-1', roles: ['PRINCIPAL'] },
    );
    expect(returned.status).toBe(AssessmentStatus.SUBMISSION_OPEN);
    expect(prisma.assessment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: AssessmentStatus.SUBMISSION_OPEN,
          returnedReason: 'Quiz marks do not match the mark sheet',
          reviewedById: 'manager-1',
        }),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ASSESSMENT_REJECTED' }),
    );
  });

  it('blocks manager approval when completion is incomplete and records approved metadata when complete', async () => {
    const missing = assessmentsFixture({
      status: AssessmentStatus.UNDER_REVIEW,
      unrestricted: true,
      scores: [],
    });
    await expect(
      missing.service.approve('school-1', 'assessment-1', { id: 'manager-1', roles: ['PRINCIPAL'] }),
    ).rejects.toThrow(/score entry is still missing/i);

    const complete = assessmentsFixture({
      status: AssessmentStatus.UNDER_REVIEW,
      unrestricted: true,
      scores: [
        { studentId: 'student-1', assessmentComponentId: null, rawScore: 82, maximumScore: 100, status: 'SUBMITTED' },
      ],
    });
    const approved: any = await complete.service.approve('school-1', 'assessment-1', {
      id: 'manager-1',
      roles: ['PRINCIPAL'],
    });
    expect(approved.status).toBe(AssessmentStatus.APPROVED);
    expect(approved.approvedById).toBe('manager-1');
    expect(approved.returnedReason).toBeNull();
  });
});
