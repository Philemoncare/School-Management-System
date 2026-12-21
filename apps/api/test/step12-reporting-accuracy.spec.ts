import { BadRequestException, GoneException, NotFoundException } from '@nestjs/common';
import { AttendanceStatus, PlatformPaymentStatus, SubscriptionStatus } from '@prisma/client';
import {
  endOfDayInTimeZone,
  lastNMonthsInTimeZone,
  monthKeyInTimeZone,
  startOfDayForDateKey,
  startOfDayInTimeZone,
} from '../src/common/utils/localization';
import {
  gradeForPercentage,
  inferPassThreshold,
  inferTopPerformerThreshold,
  loadGradingRuleSet,
} from '../src/common/utils/grading';
import {
  isAllowedDatasetModel,
  isDatasetFieldValidForModel,
  validateReportParameters,
} from '../src/reporting/report-utils';
import { fetchReportData, projectReportData } from '../src/reporting/report-data';
import { renderReportExport } from '../src/reporting/report-file';
import { FinanceDashboardService } from '../src/finance/finance-dashboard.service';
import { SchoolDashboardService } from '../src/schools/school-dashboard.service';
import { LibraryService } from '../src/library/library.service';
import { AnalyticsService } from '../src/reporting/analytics.service';
import { ReportProcessor } from '../src/reporting/processors/report.processor';
import { ReportsService } from '../src/reporting/reports.service';
import { ReportingController } from '../src/reporting/reporting.controller';

describe('Step 12 reporting accuracy, security and exports', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('timezone-safe reporting boundaries', () => {
    it('computes local day and date-key boundaries in a positive-offset timezone', () => {
      const instant = new Date('2026-03-10T09:30:00.000Z');
      expect(startOfDayInTimeZone(instant, 'Pacific/Kiritimati').toISOString()).toBe(
        '2026-03-09T10:00:00.000Z',
      );
      expect(endOfDayInTimeZone(instant, 'Pacific/Kiritimati').toISOString()).toBe(
        '2026-03-10T09:59:59.999Z',
      );
      expect(startOfDayForDateKey('2026-03-10', 'Pacific/Kiritimati').toISOString()).toBe(
        '2026-03-09T10:00:00.000Z',
      );
    });

    it('groups months in the school timezone rather than the server timezone', () => {
      const instant = new Date('2026-03-31T23:30:00.000Z');
      expect(monthKeyInTimeZone(instant, 'Pacific/Kiritimati')).toBe('2026-04');
      expect(monthKeyInTimeZone(instant, 'UTC')).toBe('2026-03');
      const months = lastNMonthsInTimeZone(new Date('2026-03-15T12:00:00.000Z'), 'UTC', 3);
      expect(months.map((m) => m.key)).toEqual(['2026-01', '2026-02', '2026-03']);
    });
  });

  describe('shared grading rules', () => {
    it('derives pass and top-performer thresholds from configured grade bands and policy rules', async () => {
      const prisma: any = {
        gradingPolicy: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'policy-non-default',
              name: 'A Policy',
              isDefault: false,
              calculationRules: null,
              scales: [
                {
                  id: 'scale-other',
                  name: 'Other',
                  status: true,
                  gradeBands: [{ minimumPercentage: 0, grade: 'F', remark: 'Fail', gradePoint: 0 }],
                },
              ],
            },
            {
              id: 'policy-default',
              name: 'Default Policy',
              isDefault: true,
              calculationRules: { passMark: 45, topPerformerPercentage: 75 },
              scales: [
                {
                  id: 'scale-default',
                  name: 'Default Scale',
                  status: true,
                  gradeBands: [
                    { minimumPercentage: 0, maximumPercentage: 44.99, grade: 'F', remark: 'Fail', gradePoint: 0 },
                    { minimumPercentage: 45, maximumPercentage: 59.99, grade: 'D', remark: 'Pass', gradePoint: 1 },
                    { minimumPercentage: 60, maximumPercentage: 74.99, grade: 'C', remark: 'Credit', gradePoint: 2 },
                    { minimumPercentage: 75, maximumPercentage: 100, grade: 'A', remark: 'Excellent', gradePoint: 4 },
                  ],
                },
              ],
            },
          ]),
        },
      };

      const rules = await loadGradingRuleSet(prisma, 'school-1');
      expect(rules.policyId).toBe('policy-default');
      expect(rules.scaleId).toBe('scale-default');
      expect(rules.passThreshold).toBe(45);
      expect(rules.topPerformerThreshold).toBe(75);
      expect(rules.source).toBe('grading-policy');
      expect(gradeForPercentage(rules.bands, 80)).toMatchObject({ grade: 'A', gradePoint: 4 });
      expect(gradeForPercentage(rules.bands, 44)).toMatchObject({ grade: 'F' });
      expect(gradeForPercentage([], 80)).toMatchObject({ grade: 'F', gradePoint: 0 });
    });

    it('only uses the 50/70 fallback when no configured bands exist', async () => {
      const prisma: any = {
        gradingPolicy: { findMany: jest.fn().mockResolvedValue([]) },
        gradingScale: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const rules = await loadGradingRuleSet(prisma, 'school-1');
      expect(rules.source).toBe('fallback');
      expect(rules.passThreshold).toBe(50);
      expect(rules.topPerformerThreshold).toBe(70);
      expect(
        inferPassThreshold([
          { minimumPercentage: 40, maximumPercentage: 100, grade: 'C', gradePoint: 2, remark: 'Pass', sequence: 1 },
        ]),
      ).toBe(40);
      expect(
        inferTopPerformerThreshold(
          [{ minimumPercentage: 80, maximumPercentage: 100, grade: 'A', gradePoint: 4, remark: 'Excellent', sequence: 1 }],
          null,
          40,
        ),
      ).toBe(80);
    });
  });

  describe('report parameter and dataset security', () => {
    it('rejects tenant override, unknown operators and nested relation injection', () => {
      expect(() =>
        validateReportParameters({ schoolId: 'other-school' }, { category: 'STUDENTS' }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateReportParameters(
          { status: { equals: 'ACTIVE', unknownOp: 'x' } },
          { category: 'STUDENTS' },
        ),
      ).toThrow(BadRequestException);
      expect(() =>
        validateReportParameters(
          { enrollments: { some: { classId: 'class-1', schoolId: 'other-school' } } },
          { category: 'STUDENTS' },
        ),
      ).toThrow(BadRequestException);
      expect(() =>
        validateReportParameters(JSON.parse('{"__proto__":{"polluted":true}}'), {
          category: 'STUDENTS',
        }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateReportParameters({ status: 'ACTIVE' }, { category: 'CUSTOM' }),
      ).toThrow(BadRequestException);
    });

    it('keeps safe filters and normalises shorthand values', () => {
      expect(
        validateReportParameters(
          {
            status: { in: ['ACTIVE', 'SUSPENDED'] },
            enrollments: { some: { classId: 'class-1' } },
            studentNumber: 'S001',
          },
          { category: 'STUDENTS' },
        ),
      ).toEqual({
        status: { in: ['ACTIVE', 'SUSPENDED'] },
        enrollments: { some: { classId: 'class-1' } },
        studentNumber: 'S001',
      });
      expect(
        validateReportParameters(
          { status: 'ACTIVE', session: { is: { classId: 'class-1' } } },
          { category: 'ATTENDANCE' },
        ),
      ).toEqual({ status: 'ACTIVE', session: { is: { classId: 'class-1' } } });
    });

    it('only allows school-scoped dataset models and their scalar columns', () => {
      expect(isAllowedDatasetModel('Student')).toBe(true);
      expect(isAllowedDatasetModel('Guardian')).toBe(false);
      expect(isAllowedDatasetModel('Section')).toBe(false);
      expect(isDatasetFieldValidForModel('Student', 'firstName')).toBe(true);
      expect(isDatasetFieldValidForModel('Student', 'contactEmail')).toBe(true);
      expect(isDatasetFieldValidForModel('Student', 'email')).toBe(false);
      expect(isDatasetFieldValidForModel('Student', 'user')).toBe(false);
      expect(isDatasetFieldValidForModel('Student', 'passwordHash')).toBe(false);
      expect(isDatasetFieldValidForModel('Guardian', 'firstName')).toBe(false);
    });
  });

  describe('sensitive-field exclusion and dataset loading', () => {
    it('drops credentials, tenant ids and sensitive dataset columns during projection', () => {
      const projected = projectReportData(
        [
          {
            firstName: 'Ama',
            lastName: 'Mensah',
            schoolId: 'school-1',
            passwordHash: 'hash',
            status: 'ACTIVE',
            createdAt: new Date('2026-02-01T00:00:00.000Z'),
            user: { email: 'ama@example.com', passwordHash: 'nested-hash', apiToken: 'tok' },
          },
        ],
        { columns: ['firstName', 'schoolId', 'passwordHash', 'user.email', 'createdAt'] },
        { datasetFields: [{ code: 'email', isSensitive: true }] },
      );
      expect(projected.columns.map((column) => column.key)).toEqual(['firstName', 'createdAt']);
      expect(projected.rows).toEqual([{ firstName: 'Ama', createdAt: '2026-02-01T00:00:00.000Z' }]);
      expect(JSON.stringify(projected)).not.toContain('hash');
      expect(JSON.stringify(projected)).not.toContain('school-1');
    });

    it('always scopes fetched report data to the execution school and blocks overrides', async () => {
      const prisma: any = {
        student: { findMany: jest.fn().mockResolvedValue([{ firstName: 'Kofi' }]) },
      };
      await expect(
        fetchReportData(prisma, {
          schoolId: 'school-1',
          reportDefinition: { category: 'STUDENTS', dataset: null },
          reportVersion: { config: {} },
          parameters: { schoolId: 'school-2' },
        }),
      ).rejects.toThrow(BadRequestException);

      await fetchReportData(prisma, {
        schoolId: 'school-1',
        reportDefinition: { category: 'STUDENTS', dataset: null },
        reportVersion: { config: { columns: ['firstName'] } },
        parameters: { status: 'ACTIVE' },
      });
      expect(prisma.student.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: 'ACTIVE', schoolId: 'school-1' } }),
      );
    });

    it('selects only allowlisted scalar, non-sensitive dataset fields', async () => {
      const prisma: any = {
        student: { findMany: jest.fn().mockResolvedValue([{ firstName: 'Yaw', lastName: 'Owusu' }]) },
      };
      await fetchReportData(prisma, {
        schoolId: 'school-1',
        reportDefinition: {
          category: 'CUSTOM',
          dataset: {
            baseModel: 'Student',
            fields: [
              { code: 'status', isSensitive: false },
              { code: 'firstName', isSensitive: false },
              { code: 'lastName', isSensitive: false },
              { code: 'contactEmail', isSensitive: true },
              { code: 'user' },
            ],
          },
        },
        reportVersion: { config: { columns: ['firstName', 'lastName', 'contactEmail', 'schoolId'] } },
        parameters: { status: 'ACTIVE' },
      });
      const query = prisma.student.findMany.mock.calls[0][0];
      expect(query.where).toEqual({ status: 'ACTIVE', schoolId: 'school-1' });
      expect(query.select).toEqual({ firstName: true, lastName: true });
    });
  });

  describe('real export bytes, filenames and content types', () => {
    const data = {
      columns: [
        { key: 'name', label: 'Student Name' },
        { key: 'amount', label: 'Amount' },
      ],
      rows: [
        { name: '=SUM(A1)', amount: 12.5 },
        { name: 'Ama', amount: 0 },
      ],
    };

    it('renders real XLSX bytes with the expected MIME type and filename', async () => {
      const file = await renderReportExport({
        title: 'Term 1 Finance / Report',
        schoolName: 'Greenwood',
        format: 'EXCEL',
        data,
        generatedAt: new Date('2026-03-10T00:00:00.000Z'),
      });
      expect(file.buffer.subarray(0, 2).toString('binary')).toBe('PK');
      expect(file.contentType).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      expect(file.filename).toBe('term-1-finance-report-2026-03-10.xlsx');
    });

    it('renders CSV with a BOM, quoting and formula-injection protection', async () => {
      const file = await renderReportExport({
        title: 'Student List',
        format: 'CSV',
        data,
        generatedAt: new Date('2026-03-10T00:00:00.000Z'),
      });
      expect(file.buffer[0]).toBe(0xef);
      expect(file.buffer[1]).toBe(0xbb);
      expect(file.buffer[2]).toBe(0xbf);
      const csv = file.buffer.toString('utf8');
      expect(csv).toContain('"Student Name","Amount"');
      expect(csv).toContain('"\'=SUM(A1)"');
      expect(file.contentType).toContain('text/csv');
      expect(file.filename).toBe('student-list-2026-03-10.csv');
    });

    it('renders JSON and PDF exports with safe metadata', async () => {
      const json = await renderReportExport({
        title: 'Empty Report',
        format: 'JSON',
        data: { columns: [], rows: [] },
        generatedAt: new Date('2026-03-10T00:00:00.000Z'),
      });
      const payload = JSON.parse(json.buffer.toString('utf8'));
      expect(payload.count).toBe(0);
      expect(payload.rows).toEqual([]);
      expect(json.filename).toBe('empty-report-2026-03-10.json');

      const pdfService: any = {
        renderTabularReportPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4')),
      };
      const pdf = await renderReportExport(
        {
          title: 'Student List',
          schoolName: 'Greenwood',
          format: 'PDF',
          data,
          generatedAt: new Date('2026-03-10T00:00:00.000Z'),
        },
        pdfService,
      );
      expect(pdf.contentType).toBe('application/pdf');
      expect(pdf.filename).toBe('student-list-2026-03-10.pdf');
      expect(pdf.buffer.toString()).toBe('%PDF-1.4');
      expect(pdfService.renderTabularReportPdf).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Student List', schoolName: 'Greenwood' }),
      );
      await expect(
        renderReportExport({ title: 'No PDF', format: 'PDF', data }),
      ).rejects.toThrow(/PDF renderer is unavailable/);
    });
  });

  describe('finance, school and library dashboard timezone boundaries', () => {
    it('marks overdue invoices at local midnight in the school timezone', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-03-10T09:30:00.000Z'));
      const prisma: any = { invoice: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) } };
      const service = new FinanceDashboardService(prisma);
      await (service as any).markOverdueInvoices('school-1', 'Pacific/Kiritimati');
      const update = prisma.invoice.updateMany.mock.calls[0][0];
      expect(update.where.dueDate.lt.toISOString()).toBe('2026-03-09T10:00:00.000Z');
      expect(update.where.schoolId).toBe('school-1');
    });

    it('uses school-local day bounds and treats LEFT_EARLY as attended on the school dashboard', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-03-10T09:30:00.000Z'));
      const prisma: any = {
        school: {
          findUnique: jest.fn().mockResolvedValue({ timezone: 'Pacific/Kiritimati' }),
        },
        student: { count: jest.fn().mockResolvedValue(10) },
        teacher: { count: jest.fn().mockResolvedValue(2) },
        staff: { count: jest.fn().mockResolvedValue(3) },
        class: { count: jest.fn().mockResolvedValue(4) },
        studentAttendance: {
          groupBy: jest.fn().mockResolvedValue([
            { status: AttendanceStatus.PRESENT, _count: 3 },
            { status: AttendanceStatus.LEFT_EARLY, _count: 1 },
            { status: AttendanceStatus.ABSENT, _count: 4 },
          ]),
        },
        invoice: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { balance: 500, totalAmount: 1000 } }),
        },
        auditLog: { findMany: jest.fn().mockResolvedValue([]) },
        announcement: { findMany: jest.fn().mockResolvedValue([]) },
        academicYear: {
          findFirst: jest.fn().mockResolvedValue({ name: '2026', terms: [{ name: 'Term 1' }] }),
        },
      };
      const service = new SchoolDashboardService(prisma);
      const result: any = await service.getDashboardMetrics('school-1');
      expect(result.stats.attendanceRate).toBe('50.0%');
      expect(result.stats.outstandingFees).toBe(500);
      const attendanceQuery = prisma.studentAttendance.groupBy.mock.calls[0][0];
      expect(attendanceQuery.where.createdAt.gte.toISOString()).toBe('2026-03-09T10:00:00.000Z');
      expect(attendanceQuery.where.createdAt.lte.toISOString()).toBe('2026-03-10T09:59:59.999Z');
    });

    it('computes library overdue loans at local midnight and returns the local date key', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-03-10T09:30:00.000Z'));
      const prisma: any = {
        school: { findUnique: jest.fn().mockResolvedValue({ timezone: 'Pacific/Kiritimati' }) },
        book: { count: jest.fn().mockResolvedValue(10) },
        bookCopy: { count: jest.fn().mockResolvedValue(20) },
        libraryLoan: { count: jest.fn().mockResolvedValue(2) },
        libraryMembership: { count: jest.fn().mockResolvedValue(5) },
      };
      const service = new LibraryService(prisma, {} as any, {} as any, {} as any);
      const result: any = await service.getDashboardMetrics('school-1');
      expect(result.metrics.todayDateKey).toBe('2026-03-10');
      expect(result.metrics.overdueLoans).toBe(2);
      const loanCount = prisma.libraryLoan.count.mock.calls[0][0];
      expect(loanCount.where.dueDate.lt.toISOString()).toBe('2026-03-09T10:00:00.000Z');
    });
  });

  describe('platform analytics canonical pesewa accounting', () => {
    it('distinguishes payments received, pending/failed transactions and outstanding invoices', async () => {
      const prisma: any = {
        school: {
          count: jest.fn().mockResolvedValue(3),
          groupBy: jest.fn().mockResolvedValue([]),
        },
        schoolSubscription: {
          count: jest.fn().mockResolvedValue(2),
          groupBy: jest.fn().mockResolvedValue([]),
          findMany: jest.fn().mockResolvedValue([
            { status: SubscriptionStatus.ACTIVE, pricing: { amountPesewas: 12000, amount: 120, interval: 'MONTHLY' } },
            { status: SubscriptionStatus.ACTIVE, pricing: { amountPesewas: 120000, amount: 1200, interval: 'ANNUAL' } },
            { status: SubscriptionStatus.PAST_DUE, pricing: { amountPesewas: null, amount: 60, interval: 'QUARTERLY' } },
          ]),
        },
        platformPayment: {
          aggregate: jest.fn().mockResolvedValue({
            _sum: { amountPesewas: null, amount: 250 },
            _count: { _all: 2 },
          }),
          groupBy: jest
            .fn()
            .mockResolvedValueOnce([
              {
                status: PlatformPaymentStatus.SUCCESS,
                _count: { _all: 2 },
                _sum: { amountPesewas: 25000, amount: 250 },
              },
              {
                status: PlatformPaymentStatus.PENDING,
                _count: { _all: 1 },
                _sum: { amountPesewas: 5000, amount: 50 },
              },
              {
                status: PlatformPaymentStatus.PROCESSING,
                _count: { _all: 1 },
                _sum: { amountPesewas: null, amount: 20 },
              },
              {
                status: PlatformPaymentStatus.FAILED,
                _count: { _all: 1 },
                _sum: { amountPesewas: 1000, amount: 10 },
              },
            ])
            .mockResolvedValueOnce([
              { schoolId: 'school-1', _sum: { amountPesewas: null, amount: 100 } },
            ]),
        },
        platformInvoice: {
          findMany: jest.fn().mockResolvedValue([
            { totalPesewas: null, paidPesewas: null, total: 100, paid: 40 },
            { totalPesewas: 20000, paidPesewas: 15000, total: 200, paid: 150 },
          ]),
        },
      };
      const service = new AnalyticsService(prisma);
      const result: any = await service.getPlatformAnalytics();
      expect(result.totalRevenue).toBe(250);
      expect(result.totalRevenuePesewas).toBe(25000);
      expect(result.mrrPesewas).toBe(24000);
      expect(result.mrr).toBe(240);
      expect(result.arrPesewas).toBe(288000);
      expect(result.pendingTransactions).toMatchObject({ count: 2, amountPesewas: 7000, amount: 70 });
      expect(result.failedTransactions).toMatchObject({ count: 1, amountPesewas: 1000, amount: 10 });
      expect(result.outstandingInvoicesPesewas).toBe(15000);
      expect(result.outstandingInvoices).toBe(150);
      expect(result.topSchoolsByRevenue[0]).toMatchObject({
        schoolId: 'school-1',
        amountPesewas: 10000,
        amount: 100,
      });
    });
  });

  describe('report execution processor and export download', () => {
    const execution = {
      id: 'exec-1',
      schoolId: 'school-1',
      status: 'PENDING',
      format: 'JSON',
      parameters: { status: 'ACTIVE' },
      reportDefinition: { name: 'Student List', category: 'STUDENTS', dataset: null },
      reportVersion: { config: { columns: ['firstName'] } },
      school: { name: 'Greenwood', timezone: 'UTC' },
    };

    it('atomically claims PENDING work, stores an internal download URL and never exposes fake storage URLs', async () => {
      const prisma: any = {
        reportExecution: {
          findUnique: jest.fn().mockResolvedValue(execution),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn().mockResolvedValue({}),
        },
        student: {
          findMany: jest.fn().mockResolvedValue([{ firstName: 'Ama', passwordHash: 'secret' }]),
        },
      };
      const processor = new ReportProcessor(prisma, {} as any);
      const result: any = await processor.process({
        name: 'process-report',
        data: { executionId: 'exec-1' },
      } as any);
      expect(result).toMatchObject({ executionId: 'exec-1', status: 'COMPLETED', rows: 1 });
      expect(prisma.reportExecution.updateMany).toHaveBeenCalledWith({
        where: { id: 'exec-1', status: 'PENDING' },
        data: { status: 'PROCESSING', error: null },
      });
      const update = prisma.reportExecution.update.mock.calls[0][0];
      expect(update.where).toEqual({ id: 'exec-1' });
      expect(update.data).toMatchObject({
        status: 'COMPLETED',
        fileUrl: '/reporting/executions/exec-1/download',
        error: null,
      });
      expect(JSON.stringify(update)).not.toContain('storage.schoolerp.com');
      expect(prisma.student.findMany.mock.calls[0][0].where).toEqual({
        status: 'ACTIVE',
        schoolId: 'school-1',
      });
    });

    it('skips completed executions and loses cleanly when another worker owns the claim', async () => {
      const prisma: any = {
        reportExecution: {
          findUnique: jest.fn().mockResolvedValue({ ...execution, status: 'COMPLETED' }),
          updateMany: jest.fn(),
        },
      };
      const processor = new ReportProcessor(prisma, {} as any);
      await expect(
        processor.process({ data: { executionId: 'exec-1' } } as any),
      ).resolves.toBeUndefined();
      expect(prisma.reportExecution.updateMany).not.toHaveBeenCalled();

      prisma.reportExecution.findUnique.mockResolvedValue(execution);
      prisma.reportExecution.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        processor.process({ data: { executionId: 'exec-1' } } as any),
      ).resolves.toBeUndefined();
    });

    it('records FAILED without fetching data when stored parameters contain a tenant override', async () => {
      const prisma: any = {
        reportExecution: {
          findUnique: jest.fn().mockResolvedValue({
            ...execution,
            parameters: { schoolId: 'other-school' },
          }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn(),
        },
        student: { findMany: jest.fn() },
      };
      const processor = new ReportProcessor(prisma, {} as any);
      const result: any = await processor.process({ data: { executionId: 'exec-1' } } as any);
      expect(result.status).toBe('FAILED');
      expect(prisma.student.findMany).not.toHaveBeenCalled();
      expect(prisma.reportExecution.updateMany).toHaveBeenLastCalledWith({
        where: { id: 'exec-1', status: 'PROCESSING' },
        data: { status: 'FAILED', error: expect.stringContaining('Unsupported report filter') },
      });
    });

    it('deduplicates scheduled report runs within the frequency window and validates ownership', async () => {
      const prisma: any = {
        reportSchedule: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'schedule-1',
            schoolId: 'school-1',
            isActive: true,
            frequency: 'WEEKLY',
            format: 'JSON',
            parameters: { status: 'ACTIVE' },
            createdById: 'admin-1',
            reportDefinitionId: 'def-1',
            reportDefinition: {
              id: 'def-1',
              schoolId: null,
              status: 'ACTIVE',
              category: 'STUDENTS',
              dataset: null,
              versions: [{ id: 'ver-1' }],
            },
          }),
        },
        reportExecution: {
          findFirst: jest.fn().mockResolvedValue({ id: 'exec-old' }),
          create: jest.fn(),
        },
      };
      const processor = new ReportProcessor(prisma, {} as any);
      const result: any = await processor.process({
        name: 'scheduled-report',
        data: { scheduleId: 'schedule-1' },
      } as any);
      expect(result).toEqual({ executionId: 'exec-old', deduplicated: true });
      expect(prisma.reportExecution.create).not.toHaveBeenCalled();
      const lookup = prisma.reportExecution.findFirst.mock.calls[0][0].where;
      expect(lookup).toMatchObject({
        schoolId: 'school-1',
        reportDefinitionId: 'def-1',
        format: 'JSON',
        parameters: { equals: { status: 'ACTIVE' } },
        status: { in: ['PENDING', 'PROCESSING', 'COMPLETED'] },
      });
      expect(lookup.createdAt.gte).toBeInstanceOf(Date);

      prisma.reportSchedule.findUnique.mockResolvedValue({
        id: 'schedule-2',
        schoolId: 'school-1',
        isActive: true,
        frequency: 'WEEKLY',
        format: 'JSON',
        parameters: {},
        createdById: 'admin-1',
        reportDefinitionId: 'def-2',
        reportDefinition: {
          id: 'def-2',
          schoolId: 'other-school',
          status: 'ACTIVE',
          category: 'STUDENTS',
          dataset: null,
          versions: [{ id: 'ver-1' }],
        },
      });
      prisma.reportExecution.findFirst.mockClear();
      await expect(
        processor.process({ data: { scheduleId: 'schedule-2' } } as any),
      ).resolves.toBeUndefined();
      expect(prisma.reportExecution.findFirst).not.toHaveBeenCalled();
      expect(prisma.reportExecution.create).not.toHaveBeenCalled();
    });

    it('rejects invalid schedules and platform-default edits in ReportsService', async () => {
      const prisma: any = {
        reportDefinition: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'def-default',
            schoolId: null,
            status: 'ACTIVE',
            category: 'STUDENTS',
            dataset: null,
            versions: [{ id: 'ver-1', version: 1 }],
          }),
          update: jest.fn(),
        },
        reportSchedule: { create: jest.fn() },
      };
      const service = new ReportsService(prisma, {} as any, undefined);
      await expect(
        service.updateDefinition('school-1', 'def-default', { name: 'Hijacked' }, 'actor-1'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.reportDefinition.update).not.toHaveBeenCalled();

      await expect(
        service.createSchedule(
          'school-1',
          {
            reportDefinitionId: 'def-1',
            frequency: 'DAILY' as any,
            time: '08:00',
            timezone: 'Not/A_Real_Zone',
            parameters: {},
            recipients: [],
          },
          'actor-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.reportSchedule.create).not.toHaveBeenCalled();

      await expect(
        service.createSchedule(
          'school-1',
          {
            reportDefinitionId: 'def-1',
            frequency: 'MONTHLY' as any,
            time: '08:00',
            parameters: {},
            recipients: [],
          },
          'actor-1',
        ),
      ).rejects.toThrow(/dayOfMonth is required/);

      prisma.reportDefinition.findFirst.mockResolvedValue({
        id: 'def-1',
        schoolId: null,
        status: 'ACTIVE',
        category: 'STUDENTS',
        dataset: null,
      });
      await expect(
        service.createSchedule(
          'school-1',
          {
            reportDefinitionId: 'def-1',
            frequency: 'MONTHLY' as any,
            time: '08:00',
            dayOfMonth: 1,
            parameters: { schoolId: 'other-school' },
            recipients: [],
          },
          'actor-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.reportSchedule.create).not.toHaveBeenCalled();
    });

    it('validates filters before execution and rejects disallowed dataset models/columns', async () => {
      const prisma: any = {
        reportDefinition: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'def-1',
            schoolId: 'school-1',
            status: 'ACTIVE',
            category: 'STUDENTS',
            dataset: null,
            versions: [{ id: 'ver-1' }],
          }),
        },
        reportExecution: {
          create: jest.fn().mockResolvedValue({ id: 'exec-1' }),
          update: jest.fn(),
        },
        reportDataset: { create: jest.fn(), findUnique: jest.fn() },
        reportField: { findFirst: jest.fn(), create: jest.fn() },
      };
      const queue: any = { add: jest.fn().mockResolvedValue({ id: 'job-1' }) };
      const service = new ReportsService(prisma, queue, undefined);
      await expect(
        service.executeReport('school-1', 'def-1', { parameters: { schoolId: 'other' } }, 'actor-1'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.reportExecution.create).not.toHaveBeenCalled();

      await service.executeReport('school-1', 'def-1', { parameters: { status: 'ACTIVE' } }, 'actor-1');
      expect(prisma.reportExecution.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            schoolId: 'school-1',
            parameters: { status: 'ACTIVE' },
          }),
        }),
      );
      expect(queue.add).toHaveBeenCalledWith('process-report', { executionId: 'exec-1' });

      await expect(
        service.createDataset({
          name: 'Guardians',
          code: 'guardians',
          category: 'STUDENTS' as any,
          baseModel: 'Guardian',
        }),
      ).rejects.toThrow(BadRequestException);
      prisma.reportDataset.findUnique.mockResolvedValue({ id: 'dataset-1', baseModel: 'Student' });
      await expect(
        service.addFieldToDataset('dataset-1', {
          name: 'User relation',
          code: 'user',
          dataType: 'STRING',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.reportField.create).not.toHaveBeenCalled();
    });

    it('downloads completed exports through authenticated regeneration and enforces expiry/status checks', async () => {
      const prisma: any = {
        reportExecution: {
          findFirst: jest.fn(),
          update: jest.fn().mockResolvedValue({}),
        },
        student: {
          findMany: jest.fn().mockResolvedValue([{ firstName: 'Ama', passwordHash: 'secret' }]),
        },
      };
      const service = new ReportsService(prisma, {} as any, {
        renderTabularReportPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-test')),
      } as any);
      const baseExecution = {
        id: 'exec-1',
        schoolId: 'school-1',
        status: 'COMPLETED',
        format: 'JSON',
        parameters: { status: 'ACTIVE' },
        expiresAt: new Date(Date.now() + 60_000),
        reportDefinition: {
          id: 'def-1',
          schoolId: 'school-1',
          name: 'Student List',
          category: 'STUDENTS',
          dataset: null,
        },
        reportVersion: { config: { columns: ['firstName', 'passwordHash'] } },
        school: { name: 'Greenwood', timezone: 'UTC' },
      };

      prisma.reportExecution.findFirst.mockResolvedValueOnce({
        ...baseExecution,
        expiresAt: new Date(Date.now() - 60_000),
      });
      await expect(service.downloadExecution('school-1', 'exec-1')).rejects.toThrow(GoneException);
      expect(prisma.reportExecution.update).toHaveBeenCalledWith({
        where: { id: 'exec-1' },
        data: { status: 'EXPIRED' },
      });

      prisma.reportExecution.findFirst.mockResolvedValueOnce({
        ...baseExecution,
        reportDefinition: { ...baseExecution.reportDefinition, schoolId: 'other-school' },
      });
      await expect(service.downloadExecution('school-1', 'exec-1')).rejects.toThrow(NotFoundException);

      prisma.reportExecution.findFirst.mockResolvedValueOnce({ ...baseExecution, status: 'PENDING' });
      await expect(service.downloadExecution('school-1', 'exec-1')).rejects.toThrow(BadRequestException);

      prisma.reportExecution.findFirst.mockResolvedValueOnce(baseExecution);
      const jsonFile: any = await service.downloadExecution('school-1', 'exec-1');
      expect(jsonFile.contentType).toBe('application/json; charset=utf-8');
      expect(jsonFile.filename).toBe(
        `student-list-${new Date().toISOString().slice(0, 10)}.json`,
      );
      const payload = JSON.parse(jsonFile.buffer.toString('utf8'));
      expect(payload.rows).toEqual([{ firstName: 'Ama' }]);
      expect(prisma.student.findMany.mock.calls[0][0].where).toEqual({
        status: 'ACTIVE',
        schoolId: 'school-1',
      });

      prisma.reportExecution.findFirst.mockResolvedValueOnce({ ...baseExecution, format: 'PDF' });
      const pdfFile: any = await service.downloadExecution('school-1', 'exec-1');
      expect(pdfFile.contentType).toBe('application/pdf');
      expect(pdfFile.buffer.toString()).toBe('%PDF-test');
    });

    it('sets safe download headers on the authenticated controller route', async () => {
      const reportsService: any = {
        downloadExecution: jest.fn().mockResolvedValue({
          buffer: Buffer.from('{}'),
          contentType: 'application/json; charset=utf-8',
          filename: 'report "safe"\\name.json',
        }),
      };
      const controller = new ReportingController(reportsService, {} as any);
      const res: any = { setHeader: jest.fn(), send: jest.fn() };
      await controller.downloadExecution('school-1', 'exec-1', res);
      expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/json; charset=utf-8');
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="report _safe__name.json"',
      );
      expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
      expect(res.setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
      expect(res.send).toHaveBeenCalledWith(Buffer.from('{}'));
    });
  });
});
