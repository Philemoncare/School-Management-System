import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { StudentPortalService } from '../src/student-portal/student-portal.service';
import { ParentPortalService } from '../src/parent-portal/parent-portal.service';

function studentPortalHarness() {
  const prisma: any = { student: { update: jest.fn().mockResolvedValue({ id: 'student-1' }) } };
  const studentAccess: any = { getStudentProfile: jest.fn().mockResolvedValue({ id: 'student-1', schoolId: 'school-1' }) };
  const audit: any = { log: jest.fn().mockResolvedValue({}) };
  const progress: any = {
    getProgress: jest.fn(),
    getDevelopment: jest.fn(),
    createGoal: jest.fn(),
    updateGoal: jest.fn(),
    deleteGoal: jest.fn(),
  };
  const reportCards: any = { renderSinglePdf: jest.fn() };
  const pdf: any = { renderReceiptPdf: jest.fn() };
  const storage: any = {
    bindAsset: jest.fn(async (_schoolId: string, assetId: string) => ({ id: assetId })),
    retireIfUnreferenced: jest.fn().mockResolvedValue(true),
  };
  const service = new StudentPortalService(prisma, studentAccess, audit, progress, reportCards, pdf, storage);
  return { service, prisma, studentAccess, audit, progress };
}

describe('StudentPortalService profile editing', () => {
  it('rejects edits to official school-controlled fields', async () => {
    const { service, prisma, audit, studentAccess } = studentPortalHarness();

    await expect(service.updateProfile('user-1', 'school-1', { firstName: 'Changed' }))
      .rejects.toThrow('firstName is an official school record and can only be updated by your school.');
    await expect(service.updateProfile('user-1', 'school-1', { contactPhone: '0244123456', studentNumber: 'STU-999', className: 'JHS 2' }))
      .rejects.toThrow('studentNumber, className are official school records and can only be updated by your school.');

    expect(studentAccess.getStudentProfile).toHaveBeenCalledWith('user-1', 'school-1');
    expect(prisma.student.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('validates phone, email and address input', async () => {
    const { service, prisma } = studentPortalHarness();

    await expect(service.updateProfile('user-1', 'school-1', { contactPhone: 'abc' }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateProfile('user-1', 'school-1', { contactEmail: 'not-an-email' }))
      .rejects.toThrow('Enter a valid contact email address.');
    await expect(service.updateProfile('user-1', 'school-1', { address: 'x'.repeat(301) }))
      .rejects.toThrow('Home address must be 300 characters or fewer.');
    await expect(service.updateProfile('user-1', 'school-1', {})).rejects.toThrow('Provide at least one personal field to update.');

    expect(prisma.student.update).not.toHaveBeenCalled();
  });

  it('updates only approved personal fields and records an audit entry', async () => {
    const { service, prisma, audit } = studentPortalHarness();
    jest.spyOn(service, 'getProfile').mockResolvedValue({ id: 'student-1', contactPhone: '+233244123456' } as any);

    const result = await service.updateProfile('user-1', 'school-1', {
      contactPhone: '  +233244123456  ',
      contactEmail: ' kwame@example.com ',
      address: '  12 School Road, Accra ',
    });

    expect(prisma.student.update).toHaveBeenCalledWith({
      where: { id: 'student-1' },
      data: {
        contactPhone: '+233244123456',
        contactEmail: 'kwame@example.com',
        address: '12 School Road, Accra',
      },
    });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1', schoolId: 'school-1', action: 'STUDENT_PROFILE_UPDATED', module: 'STUDENT_PORTAL',
      resourceId: 'student-1', metadata: { fields: ['contactPhone', 'contactEmail', 'address'] },
    }));
    expect(result).toMatchObject({ id: 'student-1' });
  });
});

describe('StudentPortalService progress wrappers', () => {
  it('always derives the student from the signed-in record', async () => {
    const { service, studentAccess, progress } = studentPortalHarness();
    const filters = { termId: 'term-2', subjectId: 'subj-math' };
    progress.getProgress.mockResolvedValue({ summary: { overallAverage: 75 }, goals: [] });
    progress.getDevelopment.mockResolvedValue({ goals: [] });

    await service.getProgress('user-1', 'school-1', filters);
    expect(studentAccess.getStudentProfile).toHaveBeenCalledWith('user-1', 'school-1');
    expect(progress.getProgress).toHaveBeenCalledWith('school-1', 'student-1', filters, 'student', {
      id: 'student-1',
      schoolId: 'school-1',
    });

    await service.getDevelopment('user-1', 'school-1', filters);
    expect(progress.getDevelopment).toHaveBeenCalledWith('school-1', 'student-1', filters, 'student', {
      id: 'student-1',
      schoolId: 'school-1',
    });

    await service.getGoals('user-1', 'school-1');
    expect(progress.getProgress).toHaveBeenLastCalledWith('school-1', 'student-1', {}, 'student', {
      id: 'student-1',
      schoolId: 'school-1',
    });

    await service.createGoal('user-1', 'school-1', { title: 'My goal', category: 'GENERAL' });
    expect(progress.createGoal).toHaveBeenCalledWith('school-1', 'student-1', 'user-1', { title: 'My goal', category: 'GENERAL' });

    await service.updateGoal('user-1', 'school-1', 'goal-1', { status: 'COMPLETED' });
    expect(progress.updateGoal).toHaveBeenCalledWith('school-1', 'student-1', 'goal-1', 'user-1', { status: 'COMPLETED' });

    await service.deleteGoal('user-1', 'school-1', 'goal-1');
    expect(progress.deleteGoal).toHaveBeenCalledWith('school-1', 'student-1', 'goal-1', 'user-1');
  });
});

function parentPortalHarness() {
  const prisma: any = {};
  const guardianAccess: any = { validateStudentAccess: jest.fn().mockResolvedValue(true) };
  const attendanceNotifications: any = {};
  const progress: any = {
    getProgress: jest.fn(),
    getDevelopment: jest.fn(),
  };
  const reportCards: any = {
    renderSinglePdf: jest.fn(),
  };
  const service = new ParentPortalService(prisma, guardianAccess, attendanceNotifications, progress, reportCards);
  return { service, guardianAccess, progress };
}

describe('ParentPortalService child progress access', () => {
  it('denies progress for a student not officially linked to the guardian', async () => {
    const { service, guardianAccess, progress } = parentPortalHarness();
    guardianAccess.validateStudentAccess.mockRejectedValue(new ForbiddenException('You do not have access to this student.'));

    await expect(service.getChildProgress('guardian-user', 'school-1', 'unrelated-student'))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getChildDevelopment('guardian-user', 'school-1', 'unrelated-student'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(progress.getProgress).not.toHaveBeenCalled();
    expect(progress.getDevelopment).not.toHaveBeenCalled();
  });

  it('returns guardian-scoped progress and development without student-owned goals', async () => {
    const { service, guardianAccess, progress } = parentPortalHarness();
    const filters = { termId: 'term-2' };
    progress.getProgress.mockResolvedValue({ summary: { overallAverage: 76.5 }, goals: [{ id: 'goal-1' }] });
    progress.getDevelopment.mockResolvedValue({
      goals: [{ id: 'goal-1' }],
      progress: { summary: { overallAverage: 76.5 }, goals: [{ id: 'goal-1' }] },
      feedback: [{ id: 'feedback-1' }],
    });

    const childProgress: any = await service.getChildProgress('guardian-user', 'school-1', 'student-1', filters);
    expect(guardianAccess.validateStudentAccess).toHaveBeenCalledWith('guardian-user', 'school-1', 'student-1');
    expect(progress.getProgress).toHaveBeenCalledWith('school-1', 'student-1', filters, 'guardian');
    expect(childProgress.goals).toEqual([]);
    expect(childProgress.summary.overallAverage).toBe(76.5);

    const development: any = await service.getChildDevelopment('guardian-user', 'school-1', 'student-1', filters);
    expect(progress.getDevelopment).toHaveBeenCalledWith('school-1', 'student-1', filters, 'guardian');
    expect(development.goals).toEqual([]);
    expect(development.progress.goals).toEqual([]);
    expect(development.feedback).toHaveLength(1);
  });
});
