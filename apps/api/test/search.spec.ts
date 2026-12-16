import { SearchService } from '../src/search/search.service';

function searchHarness(overrides: Record<string, any> = {}) {
  const prisma: any = {
    searchIndex: { findMany: jest.fn().mockResolvedValue([]) },
    searchHistory: { create: jest.fn().mockResolvedValue({}) },
    announcement: { findMany: jest.fn().mockResolvedValue([]) },
    conversationParticipant: { findMany: jest.fn().mockResolvedValue([]) },
    enrollment: { findMany: jest.fn().mockResolvedValue([]) },
    assessment: { findMany: jest.fn().mockResolvedValue([]) },
    student: { findFirst: jest.fn().mockResolvedValue(null) },
    ...overrides,
  };
  const access: any = {
    resolve: jest.fn().mockResolvedValue({
      unrestricted: false,
      sectionIds: [],
      classIds: [],
      subjectIds: [],
    }),
  };
  const service = new SearchService(prisma, access);
  return { service, prisma, access };
}

describe('SearchService advanced search filters', () => {
  it('filters on the indexed status column instead of the metadata JSON', async () => {
    const { service, prisma } = searchHarness();

    await service.advancedSearch('school-1', 'user-1', ['SCHOOL_ADMIN'], {
      entity: 'STUDENT',
      filters: { status: 'ACTIVE' },
      sortBy: 'updatedAt',
      sortOrder: 'desc',
    } as any);

    const call = prisma.searchIndex.findMany.mock.calls[0][0];
    expect(call.where).toMatchObject({ schoolId: 'school-1', entityType: 'STUDENT', status: 'ACTIVE' });
    expect(call.where.AND).toBeUndefined();
  });

  it('still applies other filter keys against record metadata', async () => {
    const { service, prisma } = searchHarness();

    await service.advancedSearch('school-1', 'user-1', ['SCHOOL_ADMIN'], {
      entity: 'STUDENT',
      filters: { status: 'ACTIVE', classId: 'class-1' },
    } as any);

    const call = prisma.searchIndex.findMany.mock.calls[0][0];
    expect(call.where.status).toBe('ACTIVE');
    expect(call.where.AND).toEqual([{ metadata: { path: ['classId'], equals: 'class-1' } }]);
  });

  it('ignores blank filter values', async () => {
    const { service, prisma } = searchHarness();

    await service.advancedSearch('school-1', 'user-1', ['SCHOOL_ADMIN'], {
      entity: 'STUDENT',
      filters: { status: '' },
    } as any);

    const call = prisma.searchIndex.findMany.mock.calls[0][0];
    expect(call.where.status).toBeUndefined();
    expect(call.where.AND).toBeUndefined();
  });
});

describe('SearchService result routes', () => {
  const routeFor = (type: string, id = 'record-1') => (searchHarness().service as any).getRoute(type, id);

  it('links to detail screens that exist', () => {
    expect(routeFor('STUDENT')).toBe('/dashboard/students/record-1');
    expect(routeFor('TEACHER')).toBe('/dashboard/teachers/record-1');
    expect(routeFor('STAFF')).toBe('/dashboard/hr/staff/record-1');
    expect(routeFor('GUARDIAN')).toBe('/dashboard/guardians/record-1');
    expect(routeFor('ADMISSION_APPLICATION')).toBe('/dashboard/admissions/applications/record-1');
    expect(routeFor('ASSESSMENT')).toBe('/dashboard/assessments/record-1/scores');
    expect(routeFor('WORKFLOW')).toBe('/dashboard/operations/workflows/record-1');
    expect(routeFor('HEALTH_PROFILE')).toBe('/health/students/record-1');
  });

  it('falls back to the module list screen when no detail screen exists', () => {
    expect(routeFor('CLASS')).toBe('/dashboard/academics/classes');
    expect(routeFor('SUBJECT')).toBe('/dashboard/academics/subjects');
    expect(routeFor('INVOICE')).toBe('/dashboard/finance/invoices');
    expect(routeFor('PAYMENT')).toBe('/dashboard/finance/payments');
    expect(routeFor('LIBRARY_BOOK')).toBe('/dashboard/library');
    expect(routeFor('TRANSPORT_ROUTE')).toBe('/dashboard/transport');
    expect(routeFor('ANNOUNCEMENT')).toBe('/dashboard/announcements');
    expect(routeFor('USER')).toBe('/dashboard/users');
  });

  it('returns no link for records without a screen of their own', () => {
    expect(routeFor('DOCUMENT')).toBe('#');
  });
});

describe('SearchService permission filtering', () => {
  const row = (entityType: string, entityId: string, metadata?: any) =>
    ({ entityType, entityId, metadata } as any);

  const filter = (service: any, roles: string[], results: any[]) =>
    service.filterByPermissions('school-1', 'user-1', roles, results);

  it('only returns announcements addressed to a non-manager', async () => {
    const { service, prisma } = searchHarness({
      announcement: { findMany: jest.fn().mockResolvedValue([{ id: 'a1' }]) },
    });

    const visible = await filter(
      service,
      ['TEACHER'],
      [row('ANNOUNCEMENT', 'a1'), row('ANNOUNCEMENT', 'a2')],
    );

    expect(visible.map((item: any) => item.entityId)).toEqual(['a1']);
    const where = prisma.announcement.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('PUBLISHED');
    expect(where.audiences.some.OR[0]).toEqual({
      audienceType: { in: ['ALL', 'TEACHERS', 'STAFF'] },
    });
  });

  it('only returns conversations the caller participates in', async () => {
    const { service } = searchHarness({
      conversationParticipant: { findMany: jest.fn().mockResolvedValue([{ conversationId: 'c1' }]) },
    });

    const visible = await filter(
      service,
      ['TEACHER'],
      [row('CONVERSATION', 'c1'), row('CONVERSATION', 'c2')],
    );

    expect(visible.map((item: any) => item.entityId)).toEqual(['c1']);
  });

  it('restricts a teacher to students, results and assessments in their assignments', async () => {
    const { service, prisma, access } = searchHarness({
      enrollment: { findMany: jest.fn().mockResolvedValue([{ studentId: 'st1' }]) },
      assessment: { findMany: jest.fn().mockResolvedValue([{ id: 'as1' }]) },
    });
    access.resolve.mockResolvedValue({
      unrestricted: false,
      sectionIds: ['s1'],
      classIds: ['c1'],
      subjectIds: ['sub1'],
    });

    const visible = await filter(service, ['TEACHER'], [
      row('STUDENT', 'st1'),
      row('STUDENT', 'st2'),
      row('RESULT', 'r1', { studentId: 'st1' }),
      row('RESULT', 'r2', { studentId: 'st2' }),
      row('ASSESSMENT', 'as1'),
      row('ASSESSMENT', 'as2'),
      row('DOCUMENT', 'd1'),
      row('SUBJECT', 'sub1'),
    ]);

    expect(visible.map((item: any) => item.entityId)).toEqual(['st1', 'r1', 'as1', 'sub1']);
    expect(prisma.enrollment.findMany.mock.calls[0][0].where).toMatchObject({
      schoolId: 'school-1',
      sectionId: { in: ['s1'] },
    });
  });

  it('keeps staff documents out of teacher and nurse results', async () => {
    const { service } = searchHarness({
      announcement: { findMany: jest.fn().mockResolvedValue([]) },
    });

    const teacher = await filter(service, ['TEACHER'], [row('DOCUMENT', 'd1')]);
    const nurse = await filter(service, ['NURSE'], [row('DOCUMENT', 'd1')]);

    expect(teacher).toEqual([]);
    expect(nurse).toEqual([]);
  });

  it('leaves a teacher with whole-school access unscoped', async () => {
    const { service, access } = searchHarness();
    access.resolve.mockResolvedValue({
      unrestricted: true,
      sectionIds: [],
      classIds: [],
      subjectIds: [],
    });

    const visible = await filter(service, ['TEACHER'], [row('STUDENT', 'st9'), row('DOCUMENT', 'd1')]);

    expect(visible.map((item: any) => item.entityId)).toEqual(['st9']);
  });

  it('returns everything to a school admin without narrowing', async () => {
    const { service, prisma } = searchHarness();

    const visible = await filter(service, ['SCHOOL_ADMIN'], [row('DOCUMENT', 'd1'), row('CONVERSATION', 'c9')]);

    expect(visible).toHaveLength(2);
    expect(prisma.announcement.findMany).not.toHaveBeenCalled();
  });
});
