import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { PerformanceService } from '../src/results/performance.service';

describe('Guardian Performance Report Scheduling (Integration)', () => {
  let prisma: PrismaService;
  let service: PerformanceService;
  let auditCalls: any[];
  let messagingCalls: { preview: any[]; send: any[] };

  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let schoolId: string;
  let adminUserId: string;
  let studentWithDataId: string;
  let studentWithoutDataId: string;
  let classId: string;
  let academicYearId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();

    auditCalls = [];
    const auditMock = {
      log: jest.fn(async (entry: any) => {
        auditCalls.push(entry);
        return undefined as any;
      }),
    };

    messagingCalls = { preview: [], send: [] };
    const messagingMock = {
      preview: jest.fn(async (_schoolId: string, input: any) => {
        messagingCalls.preview.push(input);
        return { guardians: 1, withPhone: 1, withEmail: 1, smsSegments: 1, smsCreditsRequired: 1 };
      }),
      send: jest.fn(async (_schoolId: string, _authorId: string, input: any) => {
        messagingCalls.send.push(input);
        return {
          id: `msg-${Math.random().toString(36).slice(2)}`,
          recipients: 1,
          smsRecipients: 1,
          smsCreditsRequired: 1,
          skipped: { sms: 0, email: 0, inApp: 0 },
          channels: input.channels,
        };
      }),
    };
    const accessMock = { resolve: jest.fn(), assertStudentAccess: jest.fn() };
    const pdfMock = { renderPerformanceSummaryPdf: jest.fn() };
    const storageMock = { resolvePublicUrlForCapability: jest.fn(async () => null) };

    service = new PerformanceService(
      prisma,
      auditMock as any,
      accessMock as any,
      messagingMock as any,
      pdfMock as any,
      storageMock as any,
    );

    const school = await prisma.school.create({
      data: {
        name: `Report Schedule Academy ${unique}`,
        code: `PRS-${unique}`,
        slug: `prs-${unique}`,
        address: '1 Test Road',
        phone: '+233300000002',
        email: `info.${unique}@schedule.test`,
        currency: 'GHS',
        status: 'ACTIVE',
      },
    });
    schoolId = school.id;

    const role = await prisma.role.create({ data: { name: 'SCHOOL_ADMIN', schoolId } });
    const adminUser = await prisma.user.create({
      data: {
        email: `admin-${unique}@schedule.test`,
        passwordHash: 'not-a-real-hash',
        firstName: 'School',
        lastName: 'Admin',
      },
    });
    adminUserId = adminUser.id;
    await prisma.userRole.create({ data: { userId: adminUserId, roleId: role.id, schoolId } });

    const academicYear = await prisma.academicYear.create({
      data: {
        schoolId,
        name: `2025/2026 ${unique}`,
        code: `AY-${unique}`,
        startDate: new Date('2025-09-01'),
        endDate: new Date('2026-07-31'),
        isCurrent: true,
      },
    });
    academicYearId = academicYear.id;

    const klass = await prisma.class.create({
      data: { schoolId, name: `Class A ${unique}`, code: `CA-${unique}` },
    });
    classId = klass.id;

    const studentWithData = await prisma.student.create({
      data: {
        schoolId,
        firstName: 'Ama',
        lastName: 'Scheduled',
        studentNumber: `PRS-STD-1-${unique}`,
        admissionDate: new Date('2025-09-01'),
        dateOfBirth: new Date('2010-05-05'),
      },
    });
    studentWithDataId = studentWithData.id;

    const studentWithoutData = await prisma.student.create({
      data: {
        schoolId,
        firstName: 'Kofi',
        lastName: 'Empty',
        studentNumber: `PRS-STD-2-${unique}`,
        admissionDate: new Date('2025-09-01'),
        dateOfBirth: new Date('2011-06-06'),
      },
    });
    studentWithoutDataId = studentWithoutData.id;

    const enrollmentWithData = await prisma.enrollment.create({
      data: { schoolId, studentId: studentWithDataId, academicYearId, classId, status: 'ACTIVE' },
    });
    await prisma.enrollment.create({
      data: { schoolId, studentId: studentWithoutDataId, academicYearId, classId, status: 'ACTIVE' },
    });

    const session = await prisma.attendanceSession.create({
      data: { schoolId, academicYearId, classId, date: new Date(), status: 'COMPLETED' },
    });
    await prisma.studentAttendance.create({
      data: {
        schoolId,
        attendanceSessionId: session.id,
        studentId: studentWithDataId,
        enrollmentId: enrollmentWithData.id,
        status: 'PRESENT',
      },
    });
  });

  afterAll(async () => {
    if (schoolId) {
      await prisma.studentAttendance.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.attendanceSession.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.enrollment.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.reportShare.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.student.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.class.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.academicYear.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.userRole.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.role.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.schoolSetting.deleteMany({ where: { schoolId } }).catch(() => undefined);
      await prisma.school.deleteMany({ where: { id: schoolId } }).catch(() => undefined);
    }
    if (adminUserId) {
      await prisma.user.deleteMany({ where: { id: adminUserId } }).catch(() => undefined);
    }
    await prisma?.$disconnect();
  });

  it('returns a disabled schedule by default', async () => {
    const config = await service.getReportSchedule(schoolId);
    expect(config.enabled).toBe(false);
    expect(config.frequency).toBe('WEEKLY');
    expect(config.classIds).toEqual([]);
  });

  it('rejects class ids that do not belong to the school', async () => {
    await expect(
      service.updateReportSchedule(
        schoolId,
        {
          enabled: true,
          frequency: 'WEEKLY',
          classIds: ['00000000-0000-4000-8000-000000000000'],
        },
        adminUserId,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('saves an enabled weekly schedule scoped to one class', async () => {
    const saved = await service.updateReportSchedule(
      schoolId,
      { enabled: true, frequency: 'WEEKLY', channels: ['EMAIL'], expiresInDays: 7, classIds: [classId] },
      adminUserId,
    );
    expect(saved.enabled).toBe(true);
    expect(saved.frequency).toBe('WEEKLY');
    expect(saved.channels).toEqual(['EMAIL']);
    expect(saved.classIds).toEqual([classId]);

    const fetched = await service.getReportSchedule(schoolId);
    expect(fetched.enabled).toBe(true);
    expect(fetched.classIds).toEqual([classId]);

    const auditEntry = auditCalls.find((entry) => entry.action === 'PERFORMANCE_REPORT_SCHEDULE_UPDATED');
    expect(auditEntry).toBeTruthy();
    expect(auditEntry.userId).toBe(adminUserId);
  });

  it('sends reports only for students with academic data', async () => {
    const result = await service.runScheduledPerformanceReports();
    expect(result.schoolsTriggered).toBe(1);
    expect(result.sharesCreated).toBe(1);
    expect(result.skippedNoData).toBe(1);
    expect(result.errors).toBe(0);
    expect(messagingCalls.send).toHaveLength(1);

    const shares = await prisma.reportShare.findMany({ where: { schoolId } });
    expect(shares).toHaveLength(1);
    expect(shares[0].studentId).toBe(studentWithDataId);
    expect(shares[0].period).toBe('WEEKLY');
  });

  it('does not run twice within the same weekly window', async () => {
    messagingCalls.send.length = 0;
    const result = await service.runScheduledPerformanceReports();
    expect(result.schoolsTriggered).toBe(0);
    expect(result.sharesCreated).toBe(0);
    expect(messagingCalls.send).toHaveLength(0);

    const shares = await prisma.reportShare.findMany({ where: { schoolId } });
    expect(shares).toHaveLength(1);
  });

  it('does not duplicate a share for a student already sent one in the current window', async () => {
    const setting = await prisma.schoolSetting.findUnique({
      where: { schoolId_key: { schoolId, key: 'performanceReportSchedule' } },
    });
    const value = (setting?.value || {}) as any;
    await prisma.schoolSetting.update({
      where: { schoolId_key: { schoolId, key: 'performanceReportSchedule' } },
      data: {
        value: {
          ...value,
          lastRunAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
        } as any,
      },
    });

    messagingCalls.send.length = 0;
    const result = await service.runScheduledPerformanceReports();
    expect(result.sharesCreated).toBe(0);
    expect(result.skippedDuplicate).toBeGreaterThanOrEqual(1);
    expect(messagingCalls.send).toHaveLength(0);

    const shares = await prisma.reportShare.findMany({ where: { schoolId } });
    expect(shares).toHaveLength(1);
  });
});
