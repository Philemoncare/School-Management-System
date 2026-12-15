import {
  calculateLateness,
  parseDeviceTimestamp,
  schoolDateKey,
} from '../src/attendance/biometric.utils';
import { BiometricService } from '../src/attendance/biometric.service';
import { parseAdmsAttendance } from '../src/attendance/biometric-adms.controller';

describe('Biometric attendance time handling', () => {
  it('treats device wall-clock timestamps as school-local time', () => {
    const accra = parseDeviceTimestamp('2026-12-15 07:40:00', 'Africa/Accra');
    expect(accra.toISOString()).toBe('2026-12-15T07:40:00.000Z');
    expect(schoolDateKey(accra, 'Africa/Accra')).toBe('2026-12-15');

    // In a UTC+5:30 zone the same wall time is 02:10 UTC.
    const india = parseDeviceTimestamp('2026-12-15 07:40:00', 'Asia/Kolkata');
    expect(india.toISOString()).toBe('2026-12-15T02:10:00.000Z');
  });

  it('marks a scan late only after the school grace window', () => {
    const onTime = calculateLateness(new Date('2026-12-15T07:44:00.000Z'), {
      timeZone: 'Africa/Accra',
      startTime: '07:30',
      graceMinutes: 15,
    });
    expect(onTime.late).toBe(false);

    const late = calculateLateness(new Date('2026-12-15T08:01:00.000Z'), {
      timeZone: 'Africa/Accra',
      startTime: '07:30',
      graceMinutes: 15,
    });
    expect(late.late).toBe(true);
    expect(late.minutesLate).toBe(31);
  });

  it('parses ZKTeco ATTLOG rows with check-in and check-out status', () => {
    const punches = parseAdmsAttendance(
      [
        'ATTLOG',
        '1001\t2026-12-15 07:42:10\t0\t1',
        '1002\t2026-12-15 13:05:00\t1\t1',
        '',
      ].join('\n'),
    );

    expect(punches).toHaveLength(2);
    expect(punches[0]).toMatchObject({
      deviceUserId: '1001',
      punchedAt: '2026-12-15 07:42:10',
      direction: 'IN',
      verifyType: 1,
    });
    expect(punches[1].direction).toBe('OUT');
  });
});

describe('BiometricService reconciliation (unit)', () => {
  let prisma: any;
  let audit: any;
  let gateway: any;
  let service: BiometricService;

  const device = { id: 'device-1', schoolId: 'school-1', lateAfterMinutes: null };

  beforeEach(() => {
    prisma = {
      school: {
        findUnique: jest.fn().mockResolvedValue({
          timezone: 'Africa/Accra',
          attendanceStartTime: '07:30',
          attendanceLateGraceMinutes: 15,
        }),
      },
      academicYear: {
        findFirst: jest.fn().mockResolvedValue({ id: 'year-1' }),
      },
      biometricPunch: {
        create: jest.fn().mockResolvedValue({ id: 'punch-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
      biometricEnrollment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'bio-enrollment-1',
          studentId: 'student-1',
          student: { id: 'student-1' },
        }),
        create: jest.fn(),
      },
      enrollment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'enrollment-1',
          classId: 'class-1',
          sectionId: 'section-1',
          academicYearId: 'year-1',
          termId: null,
        }),
      },
      attendanceSession: {
        findFirst: jest.fn().mockResolvedValue({ id: 'session-1', status: 'OPEN' }),
        create: jest.fn(),
      },
      studentAttendance: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        update: jest.fn(),
      },
      biometricDevice: {
        update: jest.fn().mockResolvedValue({}),
      },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    gateway = { broadcastToSchool: jest.fn() };
    service = new BiometricService(prisma, audit, gateway);
  });

  it('creates a biometric attendance row and marks a late scan', async () => {
    prisma.studentAttendance.create.mockImplementation(async ({ data }: any) => ({
      id: 'attendance-1',
      ...data,
    }));

    const result = await service.ingest(
      device,
      [{ deviceUserId: '1001', punchedAt: '2026-12-15 08:01:00' }],
      { transport: 'adms' },
    );

    expect(result.processed).toBe(1);
    const data = prisma.studentAttendance.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      studentId: 'student-1',
      enrollmentId: 'enrollment-1',
      attendanceSessionId: 'session-1',
      source: 'BIOMETRIC',
      status: 'LATE',
      minutesLate: 31,
    });
    expect(data.checkInTime.toISOString()).toBe('2026-12-15T08:01:00.000Z');
    expect(gateway.broadcastToSchool).toHaveBeenCalledWith(
      'school-1',
      'ATTENDANCE_UPDATED',
      expect.objectContaining({ source: 'BIOMETRIC' }),
    );
  });

  it('reconciles a fingerprint scan with an existing manual record instead of duplicating it', async () => {
    prisma.studentAttendance.findUnique.mockResolvedValue({
      id: 'attendance-manual',
      status: 'PRESENT',
      source: 'MANUAL',
      checkInTime: null,
      checkOutTime: null,
    });
    prisma.studentAttendance.update.mockImplementation(async ({ data }: any) => ({
      id: 'attendance-manual',
      ...data,
    }));

    const result = await service.ingest(
      device,
      [{ deviceUserId: '1001', punchedAt: '2026-12-15 07:40:00' }],
      { transport: 'json' },
    );

    expect(prisma.studentAttendance.create).not.toHaveBeenCalled();
    expect(prisma.studentAttendance.update).toHaveBeenCalledWith({
      where: { id: 'attendance-manual' },
      data: expect.objectContaining({
        source: 'BIOMETRIC',
        status: 'PRESENT',
        checkInTime: new Date('2026-12-15T07:40:00.000Z'),
        biometricDeviceId: 'device-1',
        biometricUserId: '1001',
      }),
    });
    expect(result.results[0]).toMatchObject({
      status: 'PROCESSED',
      attendanceId: 'attendance-manual',
    });
  });

  it('records a clock-out on the same row when the student scans again later', async () => {
    prisma.studentAttendance.findUnique.mockResolvedValue({
      id: 'attendance-1',
      status: 'PRESENT',
      source: 'BIOMETRIC',
      checkInTime: new Date('2026-12-15T07:40:00.000Z'),
      checkOutTime: null,
    });
    prisma.studentAttendance.update.mockImplementation(async ({ data }: any) => ({
      id: 'attendance-1',
      ...data,
    }));

    const result = await service.ingest(
      device,
      [{ deviceUserId: '1001', punchedAt: '2026-12-15 13:05:00' }],
      { transport: 'adms' },
    );

    expect(prisma.studentAttendance.create).not.toHaveBeenCalled();
    expect(prisma.studentAttendance.update.mock.calls[0][0].data.checkOutTime).toEqual(
      new Date('2026-12-15T13:05:00.000Z'),
    );
    expect(result.results[0].status).toBe('PROCESSED');
  });

  it('treats a replayed device log as a duplicate', async () => {
    const uniqueError: any = new Error('Unique constraint failed');
    uniqueError.code = 'P2002';
    prisma.biometricPunch.create.mockRejectedValue(uniqueError);

    const result = await service.ingest(
      device,
      [{ deviceUserId: '1001', punchedAt: '2026-12-15 07:40:00' }],
      { transport: 'adms' },
    );

    expect(result.duplicates).toBe(1);
    expect(prisma.biometricEnrollment.findFirst).not.toHaveBeenCalled();
    expect(prisma.studentAttendance.create).not.toHaveBeenCalled();
  });

  it('does not alter a locked attendance day', async () => {
    prisma.attendanceSession.findFirst.mockResolvedValue({
      id: 'session-1',
      status: 'LOCKED',
    });

    const result = await service.ingest(
      device,
      [{ deviceUserId: '1001', punchedAt: '2026-12-15 07:40:00' }],
      { transport: 'adms' },
    );

    expect(result.ignored).toBe(1);
    expect(prisma.studentAttendance.create).not.toHaveBeenCalled();
    expect(prisma.studentAttendance.update).not.toHaveBeenCalled();
    expect(prisma.biometricPunch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'punch-1' },
        data: expect.objectContaining({ status: 'IGNORED' }),
      }),
    );
  });
});
