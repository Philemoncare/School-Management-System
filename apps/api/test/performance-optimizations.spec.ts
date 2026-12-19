import { AccountState, InvoiceStatus, SchoolStatus, SessionStatus } from '@prisma/client';
import { SuperAdminService } from '../src/super-admin/super-admin.service';
import { FinanceDashboardService } from '../src/finance/finance-dashboard.service';
import { ReportCardService } from '../src/results/report-card.service';
import { JwtStrategy } from '../src/auth/strategies/jwt.strategy';

describe('Step 9 performance optimisations', () => {
  describe('SuperAdminService school registry list', () => {
    it('omits heavy branding blobs from list rows but keeps registry metadata', async () => {
      const prisma: any = {
        school: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'school-1',
              name: 'Greenwood High',
              code: 'GHS',
              slug: 'greenwood-high',
              status: SchoolStatus.ACTIVE,
              schoolSettings: [{ key: 'region', value: 'Greater Accra' }],
              subscription: null,
              _count: { students: 120, teachers: 12 },
            },
          ]),
          count: jest.fn().mockResolvedValue(1),
        },
      };
      const service = new SuperAdminService(
        prisma,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        undefined as any,
      );

      const result: any = await service.getSchools({ skip: 0, take: 20 });

      const query = prisma.school.findMany.mock.calls[0][0];
      expect(query.select).toEqual(
        expect.objectContaining({
          id: true,
          name: true,
          code: true,
          slug: true,
          status: true,
        }),
      );
      expect(query.select.logo).toBeUndefined();
      expect(query.select.backgroundImage).toBeUndefined();
      expect(query.select.signatureUrl).toBeUndefined();
      expect(query.select.stampUrl).toBeUndefined();
      expect(query.include).toBeUndefined();
      expect(result.total).toBe(1);
      expect(result.items[0]).toMatchObject({
        id: 'school-1',
        name: 'Greenwood High',
        code: 'GHS',
        region: 'Greater Accra',
      });
      expect(result.items[0].logo).toBeUndefined();
      expect(result.items[0].backgroundImage).toBeUndefined();
    });
  });

  describe('FinanceDashboardService financial report', () => {
    it('marks overdue invoices once and aggregates invoice statuses in one grouped query', async () => {
      const prisma: any = {
        invoice: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          groupBy: jest.fn().mockResolvedValue([
            {
              status: InvoiceStatus.ISSUED,
              _sum: { totalAmount: 1000, amountPaid: 200, balance: 800 },
              _count: { _all: 2 },
            },
            {
              status: InvoiceStatus.OVERDUE,
              _sum: { totalAmount: 500, amountPaid: 0, balance: 500 },
              _count: { _all: 1 },
            },
            {
              status: InvoiceStatus.VOID,
              _sum: { totalAmount: 999, amountPaid: 0, balance: 999 },
              _count: { _all: 1 },
            },
          ]),
        },
        payment: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 50 } }),
          findMany: jest.fn().mockResolvedValue([]),
          groupBy: jest.fn().mockResolvedValue([
            { paymentMethod: 'CASH', _sum: { amount: 100 }, _count: { _all: 1 } },
          ]),
        },
        student: {
          count: jest.fn().mockResolvedValue(3),
        },
        invoiceItem: {
          groupBy: jest.fn().mockResolvedValue([]),
        },
      };
      const service = new FinanceDashboardService(prisma);

      const result: any = await service.getFinancialReport('school-1');

      expect(prisma.invoice.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.invoice.groupBy).toHaveBeenCalledTimes(1);
      expect(prisma.invoice.groupBy.mock.calls[0][0]).toMatchObject({
        by: ['status'],
        where: { schoolId: 'school-1' },
      });
      expect(result.metrics).toMatchObject({
        totalBilled: 1500,
        totalCollected: 200,
        outstanding: 1300,
        overdueCount: 1,
        unpaidInvoices: 2,
        partiallyPaidInvoices: 0,
        studentsWithBalance: 3,
        collectionRate: '13.33',
        paymentsToday: 50,
        paymentsWeek: 50,
        paymentsMonth: 50,
      });
      expect(result.collectionsByMethod).toEqual([
        { method: 'CASH', amount: 100, count: 1 },
      ]);
    });
  });

  describe('ReportCardService batch PDF hydration', () => {
    it('loads shared school branding/template/grading once for the whole batch', async () => {
      const cards = ['student-1', 'student-2'].map((studentId, index) => ({
        id: `card-${index + 1}`,
        schoolId: 'school-1',
        status: 'PUBLISHED',
        studentId,
        academicYearId: 'year-1',
        termId: 'term-1',
        classId: 'class-1',
        student: { id: studentId, firstName: 'Student', lastName: `${index + 1}` },
        class: { name: 'Basic 4' },
        academicYear: { name: '2025/2026' },
        term: { name: 'Term 1' },
        subjectSnapshots: [],
        schoolSnapshot: null,
        templateSnapshot: null,
      }));
      const prisma: any = {
        reportCard: {
          findMany: jest.fn().mockResolvedValue(cards),
        },
        school: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'school-1',
            name: 'Greenwood High',
            code: 'GHS',
            logo: null,
            address: null,
            phone: null,
            email: null,
            motto: null,
            principalName: 'Head Teacher',
            signatureUrl: null,
            stampUrl: null,
          }),
        },
        reportCardTemplate: {
          findUnique: jest.fn().mockResolvedValue(null),
        },
        gradingScale: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        enrollment: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'enrollment-1',
            section: { name: 'A' },
          }),
        },
        overallResult: {
          findFirst: jest.fn().mockResolvedValue({ totalStudents: 30 }),
        },
      };
      const pdf: any = {
        renderReportCardsPdf: jest.fn().mockResolvedValue(Buffer.from('pdf')),
      };
      const service = new ReportCardService(
        prisma,
        {} as any,
        pdf,
        {} as any,
        {} as any,
      );

      const result: any = await service.renderBatchPdf('school-1', {});

      expect(result.count).toBe(2);
      expect(prisma.school.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.reportCardTemplate.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.gradingScale.findFirst).toHaveBeenCalledTimes(1);
      expect(prisma.enrollment.findFirst).toHaveBeenCalledTimes(2);
      expect(prisma.overallResult.findFirst).toHaveBeenCalledTimes(2);
      const rendered = pdf.renderReportCardsPdf.mock.calls[0][0];
      expect(rendered.map((card: any) => card.student.id)).toEqual([
        'student-1',
        'student-2',
      ]);
    });
  });

  describe('JwtStrategy validation', () => {
    const previousSecret = process.env.JWT_SECRET;

    beforeAll(() => {
      process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-jwt-strategy';
    });

    afterAll(() => {
      if (previousSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = previousSecret;
    });

    function build() {
      const prisma: any = {
        userSession: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'session-1',
            userId: 'user-1',
            status: SessionStatus.ACTIVE,
            expiresAt: new Date(Date.now() + 60_000),
            user: {
              id: 'user-1',
              email: 'admin@example.com',
              isActive: true,
              accountState: AccountState.ACTIVE,
            },
          }),
        },
        userRole: {
          findMany: jest.fn().mockResolvedValue([
            { role: { name: 'SCHOOL_ADMIN' } },
          ]),
        },
        school: {
          findUnique: jest.fn().mockResolvedValue({ status: SchoolStatus.ACTIVE }),
        },
      };
      return { prisma, strategy: new JwtStrategy(prisma) };
    }

    it('selects only auth fields and still resolves school-scoped roles', async () => {
      const { prisma, strategy } = build();

      const user: any = await strategy.validate(
        { headers: { 'x-school-id': 'school-1' } },
        { sub: 'user-1', sid: 'session-1' },
      );

      const sessionQuery = prisma.userSession.findUnique.mock.calls[0][0];
      expect(sessionQuery.select.user.select).toEqual({
        id: true,
        email: true,
        isActive: true,
        accountState: true,
      });
      expect(sessionQuery.include).toBeUndefined();
      expect(user).toMatchObject({
        id: 'user-1',
        schoolId: 'school-1',
        sessionId: 'session-1',
      });
      expect(user.roles).toEqual(expect.arrayContaining(['SCHOOL_ADMIN', 'ADMIN']));
      expect(prisma.school.findUnique).toHaveBeenCalledWith({
        where: { id: 'school-1' },
        select: { status: true },
      });
    });

    it('still blocks suspended school workspaces for non-platform roles', async () => {
      const { prisma, strategy } = build();
      prisma.school.findUnique.mockResolvedValue({ status: SchoolStatus.SUSPENDED });

      await expect(
        strategy.validate(
          { headers: { 'x-school-id': 'school-1' } },
          { sub: 'user-1', sid: 'session-1' },
        ),
      ).rejects.toThrow('This school workspace is not available');
    });
  });
});
