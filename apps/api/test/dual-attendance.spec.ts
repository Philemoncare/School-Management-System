import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AttendanceService } from '../src/attendance/attendance.service';
import { ATTENDANCE_REASON_OPTIONS } from '../src/attendance/attendance-reasons';
import { AttendancePolicyService } from '../src/attendance/attendance-policy.service';
import { BiometricService } from '../src/attendance/biometric.service';
import { BiometricIngestController } from '../src/attendance/biometric-ingest.controller';
import { BiometricAdmsController } from '../src/attendance/biometric-adms.controller';

const POLICY = {
  timezone: 'Africa/Accra',
  openingTime: '07:00',
  startTime: '07:30',
  closingTime: '15:00',
  deadlineTime: '10:00',
  lateGraceMinutes: 15,
  requireClockIn: true,
  requireClockOut: false,
  requireBiometricClockOut: false,
  autoAbsentEnabled: false,
  teacherCanCorrectBiometric: true,
  notifyGuardians: false,
  notifyOnAbsent: false,
  notifyOnLate: false,
  notifySms: false,
  notifyEmail: false,
  biometricDataRetentionDays: 365,
  academicYearId: 'year-1',
};

function attendanceHarness(options?: { teacherCanCorrectBiometric?: boolean; manager?: boolean }) {
  const teacherPolicy = {
    ...POLICY,
    teacherCanCorrectBiometric: options?.teacherCanCorrectBiometric ?? true,
  };
  const tx: any = {
    enrollment: { findFirst: jest.fn().mockResolvedValue({ id: 'enrollment-1' }) },
    studentAttendance: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(async ({ data }: any) => ({ id: 'attendance-1', ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'attendance-1', ...data })),
    },
    attendanceRecordHistory: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma: any = {
    enrollment: { findFirst: jest.fn().mockResolvedValue({ id: 'enrollment-1' }) },
    attendanceSession: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'session-1',
        schoolId: 'school-1',
        academicYearId: 'year-1',
        classId: 'class-1',
        sectionId: 'section-1',
        subjectId: null,
        status: 'OPEN',
        date: new Date('2026-12-15T00:00:00.000Z'),
      }),
    },
    $transaction: jest.fn(async (callback: any) => callback(tx)),
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const comms = { sendNotification: jest.fn() };
  const gateway = { broadcastToSchool: jest.fn() };
  const access = {
    resolve: jest.fn().mockResolvedValue(
      options?.manager
        ? {
            unrestricted: true,
            isManager: true,
            teacherId: null,
            roleNames: ['SCHOOL_ADMIN'],
            sectionIds: [],
          }
        : {
            unrestricted: false,
            isManager: false,
            teacherId: 'teacher-1',
            roleNames: ['TEACHER'],
            sectionIds: ['section-1'],
          },
    ),
    assertCovers: jest.fn(),
  };
  const policy = { getPolicy: jest.fn().mockResolvedValue(teacherPolicy) };
  const service = new AttendanceService(
    prisma as any,
    audit as any,
    comms as any,
    gateway as any,
    access as any,
    policy as any,
  );
  return { service, prisma, tx, audit, gateway, access, policy };
}

const BIOMETRIC_EXISTING = {
  id: 'attendance-1',
  schoolId: 'school-1',
  studentId: 'student-1',
  status: 'PRESENT',
  source: 'BIOMETRIC',
  checkInTime: new Date('2026-12-15T07:40:00.000Z'),
  checkOutTime: null,
  minutesLate: null,
  reason: null,
  remarks: null,
  manualOverride: false,
  correctionReason: null,
};

describe('School attendance policy settings', () => {
  let prisma: any;
  let audit: any;
  let service: AttendancePolicyService;

  beforeEach(() => {
    prisma = {
      school: {
        findFirst: jest.fn().mockResolvedValue({
          timezone: 'Africa/Accra',
          attendanceStartTime: '08:00',
          attendanceLateGraceMinutes: 180,
          attendanceClosingTime: '15:30',
          attendanceAutoAbsentEnabled: true,
          attendanceTeacherCanCorrectBiometric: true,
          biometricDataRetentionDays: 30,
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      academicYear: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new AttendancePolicyService(prisma as any, audit as any);
  });

  it('returns safe school-specific defaults', async () => {
    const policy = await service.getPolicy('school-1');
    expect(policy).toMatchObject({
      timezone: 'Africa/Accra',
      startTime: '08:00',
      lateGraceMinutes: 180,
      autoAbsentEnabled: true,
      teacherCanCorrectBiometric: true,
      biometricDataRetentionDays: 30,
      openingTime: '07:00',
      deadlineTime: '10:00',
    });
  });

  it('validates time format and clamps grace and retention ranges', async () => {
    await expect(
      service.updatePolicy('school-1', { startTime: '25:00' }, 'admin-1'),
    ).rejects.toBeInstanceOf(BadRequestException);

    const updated = await service.updatePolicy(
      'school-1',
      {
        startTime: '08:00',
        closingTime: '15:30',
        lateGraceMinutes: 999,
        biometricDataRetentionDays: 5,
        autoAbsentEnabled: true,
        teacherCanCorrectBiometric: true,
      },
      'admin-1',
    );
    expect(prisma.school.update).toHaveBeenCalledWith({
      where: { id: 'school-1' },
      data: expect.objectContaining({
        attendanceStartTime: '08:00',
        attendanceClosingTime: '15:30',
        attendanceLateGraceMinutes: 180,
        biometricDataRetentionDays: 30,
        attendanceAutoAbsentEnabled: true,
        attendanceTeacherCanCorrectBiometric: true,
      }),
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ATTENDANCE_SETTINGS_UPDATED', schoolId: 'school-1' }),
    );
    expect(updated.startTime).toBe('08:00');
  });
});

describe('Manual attendance corrections and permissions', () => {
  const actor = { id: 'teacher-1', roles: ['TEACHER'] };

  it('marks manual attendance without any device dependency', async () => {
    const { service, tx } = attendanceHarness();
    const result = await service.markAttendance(
      'school-1',
      'session-1',
      { studentId: 'student-1', status: 'PRESENT' },
      actor,
    );
    expect(result).toMatchObject({ source: 'MANUAL', status: 'PRESENT' });
    expect(tx.studentAttendance.create.mock.calls[0][0].data).toMatchObject({
      source: 'MANUAL',
      status: 'PRESENT',
      markedBy: 'teacher-1',
    });
  });

  it('requires a reason when correcting an existing biometric record', async () => {
    const { service, tx } = attendanceHarness();
    tx.studentAttendance.findUnique.mockResolvedValue(BIOMETRIC_EXISTING);

    await expect(
      service.markAttendance(
        'school-1',
        'session-1',
        { studentId: 'student-1', status: 'ABSENT' },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.studentAttendance.update).not.toHaveBeenCalled();
  });

  it('stores the correction reason, protects the row and writes audit history', async () => {
    const { service, tx, audit } = attendanceHarness();
    tx.studentAttendance.findUnique.mockResolvedValue(BIOMETRIC_EXISTING);
    tx.studentAttendance.update.mockImplementation(async ({ data }: any) => ({
      ...BIOMETRIC_EXISTING,
      ...data,
    }));

    const result = await service.markAttendance(
      'school-1',
      'session-1',
      {
        studentId: 'student-1',
        status: 'ABSENT',
        correctionReason: 'Guardian confirmed sickness',
      },
      actor,
    );

    expect(tx.studentAttendance.update).toHaveBeenCalledWith({
      where: { id: 'attendance-1' },
      data: expect.objectContaining({
        status: 'ABSENT',
        source: 'MANUAL',
        manualOverride: true,
        correctedBy: 'teacher-1',
        correctionReason: 'Guardian confirmed sickness',
      }),
    });
    expect(tx.attendanceRecordHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'CORRECTED',
        source: 'MANUAL',
        actorId: 'teacher-1',
        reason: 'Guardian confirmed sickness',
        before: expect.objectContaining({ status: 'PRESENT', source: 'BIOMETRIC' }),
        after: expect.objectContaining({
          status: 'ABSENT',
          source: 'MANUAL',
          manualOverride: true,
        }),
      }),
    });
    expect(audit.log.mock.calls[0][0]).toMatchObject({
      action: 'ATTENDANCE_CORRECTED',
      resourceId: 'attendance-1',
    });
    expect(result).toMatchObject({ manualOverride: true });
  });

  it('blocks teachers from correcting biometric records when school policy disallows it', async () => {
    const { service, tx } = attendanceHarness({ teacherCanCorrectBiometric: false });
    tx.studentAttendance.findUnique.mockResolvedValue(BIOMETRIC_EXISTING);

    await expect(
      service.markAttendance(
        'school-1',
        'session-1',
        { studentId: 'student-1', status: 'ABSENT', correctionReason: 'Typo' },
        actor,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.studentAttendance.update).not.toHaveBeenCalled();
  });

  it('ignores an unchanged biometric row sent by a restricted teacher', async () => {
    const { service, tx } = attendanceHarness({ teacherCanCorrectBiometric: false });
    tx.studentAttendance.findUnique.mockResolvedValue(BIOMETRIC_EXISTING);

    const result = await service.markAttendance(
      'school-1',
      'session-1',
      { studentId: 'student-1', status: 'PRESENT' },
      actor,
    );
    expect(result).toBe(BIOMETRIC_EXISTING);
    expect(tx.studentAttendance.update).not.toHaveBeenCalled();
  });

  it('allows a school administrator to correct even when teachers are blocked', async () => {
    const { service, tx } = attendanceHarness({
      teacherCanCorrectBiometric: false,
      manager: true,
    });
    tx.studentAttendance.findUnique.mockResolvedValue(BIOMETRIC_EXISTING);
    tx.studentAttendance.update.mockImplementation(async ({ data }: any) => ({
      ...BIOMETRIC_EXISTING,
      ...data,
    }));

    const result = await service.markAttendance(
      'school-1',
      'session-1',
      { studentId: 'student-1', status: 'ABSENT', correctionReason: 'Admin review' },
      { id: 'admin-1', roles: ['SCHOOL_ADMIN'] },
    );
    expect(result).toMatchObject({ status: 'ABSENT', manualOverride: true });
  });

  it('requires and accepts a reason for a new excused absence', async () => {
    const { service, tx } = attendanceHarness();

    await expect(
      service.markAttendance(
        'school-1',
        'session-1',
        { studentId: 'student-1', status: 'EXCUSED' },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    const created = await service.markAttendance(
      'school-1',
      'session-1',
      { studentId: 'student-1', status: 'EXCUSED', correctionReason: 'Medical appointment' },
      actor,
    );
    expect(tx.studentAttendance.create.mock.calls[0][0].data).toMatchObject({
      status: 'EXCUSED',
      reason: 'Medical appointment',
      source: 'MANUAL',
    });
    expect(created.status).toBe('EXCUSED');
  });

  it('offers the exact reason option lists and rejects a literal Other reason without explanation', async () => {
    const { service, tx } = attendanceHarness();
    expect(ATTENDANCE_REASON_OPTIONS).toEqual({
      PRESENT: ['Regular attendance', 'Arrived before class', 'Arrived after permission', 'Returned from an authorized activity', 'Other'],
      ABSENT: ['Sick', 'Medical appointment', 'Family matter', 'Permission granted', 'School-approved activity', 'No explanation provided', 'Other'],
      LATE: ['Transport delay', 'Medical reason', 'Family-related delay', 'Other'],
      EXCUSED: ['Medical reasons', 'Official school activity', 'Approved personal reason', 'Other'],
    });

    await expect(
      service.markAttendance(
        'school-1',
        'session-1',
        { studentId: 'student-1', status: 'PRESENT', reason: 'Other' },
        actor,
      ),
    ).rejects.toThrow('Provide a short explanation for the "Other" reason.');

    const created = await service.markAttendance(
      'school-1',
      'session-1',
      { studentId: 'student-1', status: 'LATE', reason: 'Transport delay' },
      actor,
    );
    expect(tx.studentAttendance.create.mock.calls[0][0].data).toMatchObject({
      status: 'LATE',
      reason: 'Transport delay',
      source: 'MANUAL',
    });
    expect(created.status).toBe('LATE');
  });
});

function biometricHarness() {
  const prisma: any = {
    school: {
      findUnique: jest.fn().mockResolvedValue({
        timezone: 'Africa/Accra',
        attendanceStartTime: '07:30',
        attendanceLateGraceMinutes: 15,
        biometricDataRetentionDays: 365,
      }),
    },
    academicYear: { findFirst: jest.fn().mockResolvedValue({ id: 'year-1' }) },
    biometricPunch: {
      create: jest.fn().mockResolvedValue({ id: 'punch-1' }),
      update: jest.fn().mockResolvedValue({}),
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
    },
    biometricDevice: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    biometricEnrollment: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'bio-enrollment-1',
        studentId: 'student-1',
        student: { id: 'student-1' },
      }),
      upsert: jest.fn(),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    enrollment: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'enrollment-1',
        classId: 'class-1',
        sectionId: 'section-1',
        academicYearId: 'year-1',
        termId: null,
      }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    attendanceSession: {
      findFirst: jest.fn().mockResolvedValue({ id: 'session-1', status: 'OPEN' }),
      create: jest.fn(),
    },
    studentAttendance: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => ({ id: 'attendance-1', ...data })),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
      update: jest.fn(async ({ data }: any) => ({ id: 'attendance-1', ...data })),
    },
    student: { findFirst: jest.fn() },
    attendanceRecordHistory: { create: jest.fn().mockResolvedValue({}) },
    biometricSyncLog: {
      create: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
    },
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const gateway = { broadcastToSchool: jest.fn() };
  const service = new BiometricService(prisma as any, audit as any, gateway as any);
  const device = {
    id: 'device-1',
    schoolId: 'school-1',
    name: 'Gate Reader',
    serialNumber: 'SN1',
    apiToken: 'secret-token',
    status: 'ACTIVE',
    admsEnabled: true,
    lateAfterMinutes: null,
  };
  return { service, prisma, audit, gateway, device };
}

describe('Biometric reconciliation and device mapping', () => {
  it('never lets a later device punch overwrite an authorised manual correction', async () => {
    const { service, prisma, device } = biometricHarness();
    const protectedRecord = {
      id: 'attendance-1',
      status: 'ABSENT',
      source: 'MANUAL',
      checkInTime: null,
      checkOutTime: null,
      manualOverride: true,
      correctionReason: 'Authorised absent',
    };
    prisma.studentAttendance.findUnique.mockResolvedValue(protectedRecord);

    const result = await service.ingest(
      device,
      [{ deviceUserId: '1001', punchedAt: '2026-12-15 07:40:00' }],
      { transport: 'adms' },
    );

    expect(result.ignored).toBe(1);
    expect(result.processed).toBe(0);
    expect(prisma.studentAttendance.update).not.toHaveBeenCalled();
    expect(prisma.biometricPunch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'punch-1' },
        data: expect.objectContaining({
          status: 'IGNORED',
          message: expect.stringMatching(/protects this record/i),
        }),
      }),
    );
  });

  it('retains unmatched device events when no student mapping exists', async () => {
    const { service, prisma, device } = biometricHarness();
    prisma.biometricEnrollment.findFirst.mockResolvedValue(null);

    const result = await service.ingest(
      device,
      [{ deviceUserId: '9999', punchedAt: '2026-12-15 07:40:00' }],
      { transport: 'json' },
    );

    expect(result.unmatched).toBe(1);
    expect(prisma.biometricPunch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'UNMATCHED' }),
      }),
    );
    expect(prisma.studentAttendance.create).not.toHaveBeenCalled();
    expect(prisma.biometricEnrollment.create).toBeUndefined();
  });

  it('retries an unmatched event after mapping and processes it with the original timestamp', async () => {
    const { service, prisma, audit, device } = biometricHarness();
    prisma.biometricPunch.findFirst.mockResolvedValue({
      id: 'punch-old',
      schoolId: 'school-1',
      deviceId: 'device-1',
      deviceUserId: '1001',
      punchedAt: new Date('2026-12-15T07:40:00.000Z'),
      direction: 'AUTO',
      verifyType: 1,
      rawPayload: {},
      status: 'UNMATCHED',
      device,
    });

    const outcome = await service.retryPunch('school-1', 'punch-old', { id: 'admin-1' });
    expect(outcome.status).toBe('PROCESSED');
    expect(prisma.biometricPunch.create).not.toHaveBeenCalled();
    expect(prisma.studentAttendance.create.mock.calls[0][0].data).toMatchObject({
      source: 'BIOMETRIC',
      status: 'PRESENT',
      checkInTime: new Date('2026-12-15T07:40:00.000Z'),
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'BIOMETRIC_PUNCH_RETRIED' }),
    );
  });

  it('scopes event retries to the requesting school', async () => {
    const { service, prisma } = biometricHarness();
    prisma.biometricPunch.findFirst.mockImplementation(async ({ where }: any) =>
      where.schoolId === 'school-1'
        ? { id: 'punch-old', schoolId: 'school-1', device: { id: 'device-1' } }
        : null,
    );

    await expect(
      service.retryPunch('school-2', 'punch-old', { id: 'admin-2' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.studentAttendance.create).not.toHaveBeenCalled();
  });

  it('requires explicit consent and a per-school student before mapping', async () => {
    const { service, prisma, device } = biometricHarness();
    prisma.biometricDevice.findFirst.mockResolvedValue({
      ...device,
      _count: { enrollments: 0, punches: 0 },
    });
    prisma.student.findFirst.mockResolvedValue(null);

    await expect(
      service.enrollStudent(
        'school-1',
        'device-1',
        { studentId: 'student-1', deviceUserId: '1001' } as any,
        'admin-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.enrollStudent(
        'school-1',
        'device-1',
        {
          studentId: 'student-1',
          deviceUserId: '1001',
          consentConfirmed: true,
          consentReference: 'CONSENT-1',
          consentConfirmedBy: 'Guardian A',
        } as any,
        'admin-1',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.biometricEnrollment.upsert).not.toHaveBeenCalled();
  });

  it('stores consent and retention when mapping a student', async () => {
    const { service, prisma, audit, device } = biometricHarness();
    prisma.biometricDevice.findFirst.mockResolvedValue({
      ...device,
      _count: { enrollments: 0, punches: 0 },
    });
    prisma.student.findFirst.mockResolvedValue({
      id: 'student-1',
      firstName: 'Ama',
      lastName: 'Mensah',
      studentNumber: 'STU001',
    });
    prisma.biometricEnrollment.upsert.mockResolvedValue({
      id: 'bio-1',
      deviceUserId: '1001',
      student: { id: 'student-1' },
    });

    const enrollment = await service.enrollStudent(
      'school-1',
      'device-1',
      {
        studentId: 'student-1',
        deviceUserId: '1001',
        consentConfirmed: true,
        consentReference: 'CONSENT-2026-01',
        consentConfirmedBy: 'Guardian Ama',
        retentionUntil: '2027-12-31',
      } as any,
      'admin-1',
    );

    expect(enrollment.id).toBe('bio-1');
    const upsert = prisma.biometricEnrollment.upsert.mock.calls[0][0];
    expect(upsert.where.deviceId_studentId).toEqual({
      deviceId: 'device-1',
      studentId: 'student-1',
    });
    expect(upsert.create).toMatchObject({
      schoolId: 'school-1',
      deviceId: 'device-1',
      studentId: 'student-1',
      deviceUserId: '1001',
      consentReference: 'CONSENT-2026-01',
      consentConfirmedBy: 'Guardian Ama',
    });
    expect(upsert.create.consentConfirmedAt).toBeInstanceOf(Date);
    expect(upsert.create.retentionUntil).toBeInstanceOf(Date);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'BIOMETRIC_STUDENT_ENROLLED',
        metadata: expect.objectContaining({ consentReference: 'CONSENT-2026-01' }),
      }),
    );
  });

  it('auto-marks missing students absent as SYSTEM for the day', async () => {
    const { service, prisma, gateway } = biometricHarness();
    prisma.academicYear.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'year-1' });
    prisma.enrollment.findMany.mockResolvedValue([
      {
        id: 'enrollment-1',
        studentId: 'student-1',
        classId: 'class-1',
        sectionId: 'section-1',
        termId: null,
        academicYearId: 'year-1',
      },
      {
        id: 'enrollment-2',
        studentId: 'student-2',
        classId: 'class-1',
        sectionId: 'section-1',
        termId: null,
        academicYearId: 'year-1',
      },
    ]);
    prisma.attendanceSession.findFirst.mockResolvedValue(null);
    prisma.attendanceSession.create.mockResolvedValue({ id: 'session-1', status: 'OPEN' });
    prisma.studentAttendance.findMany
      .mockResolvedValueOnce([{ studentId: 'student-2' }])
      .mockResolvedValueOnce([{ id: 'att-1', studentId: 'student-1' }]);
    prisma.studentAttendance.createMany.mockResolvedValue({ count: 1 });

    const result = await service.finalizeDay(
      'school-1',
      { date: '2026-12-15' },
      { id: 'system', roles: ['SYSTEM'] },
    );

    expect(result.absentCreated).toBe(1);
    expect(prisma.studentAttendance.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          studentId: 'student-1',
          status: 'ABSENT',
          source: 'SYSTEM',
        }),
      ],
      skipDuplicates: true,
    });
    expect(prisma.attendanceRecordHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'AUTO_ABSENT',
        source: 'SYSTEM',
        studentId: 'student-1',
      }),
    });
    expect(gateway.broadcastToSchool).toHaveBeenCalledWith(
      'school-1',
      'ATTENDANCE_UPDATED',
      expect.objectContaining({ source: 'FINALIZE' }),
    );
  });

  it('purges expired punches, sync logs and mappings scoped to the school', async () => {
    const { service, prisma, audit } = biometricHarness();
    const summary = await service.purgeExpiredBiometricData('school-1', { id: 'admin-1' });
    expect(summary).toMatchObject({
      retentionDays: 365,
      deletedPunches: 2,
      deletedSyncLogs: 3,
      deletedEnrollments: 1,
    });
    expect(prisma.biometricPunch.deleteMany.mock.calls[0][0].where.schoolId).toBe('school-1');
    expect(prisma.biometricEnrollment.deleteMany.mock.calls[0][0].where.schoolId).toBe('school-1');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'BIOMETRIC_DATA_PURGED', schoolId: 'school-1' }),
    );
  });
});

describe('Device authentication and protocol endpoints', () => {
  const originalSerialOnly = process.env.BIOMETRIC_ADMS_ALLOW_SERIAL_ONLY;

  afterEach(() => {
    if (originalSerialOnly === undefined) delete process.env.BIOMETRIC_ADMS_ALLOW_SERIAL_ONLY;
    else process.env.BIOMETRIC_ADMS_ALLOW_SERIAL_ONLY = originalSerialOnly;
  });

  it('rejects missing, invalid and inactive device tokens', async () => {
    const { service, prisma, device } = biometricHarness();
    await expect(service.resolveDeviceByToken('')).rejects.toBeInstanceOf(UnauthorizedException);

    prisma.biometricDevice.findUnique.mockResolvedValue({ ...device, status: 'DISABLED' });
    await expect(service.resolveDeviceByToken('secret-token')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    prisma.biometricDevice.findUnique.mockResolvedValue(device);
    await expect(service.resolveDeviceByToken('secret-token')).resolves.toMatchObject({
      id: 'device-1',
      schoolId: 'school-1',
    });
  });

  it('requires a per-device token for ADMS unless the serial-only fallback is explicitly enabled', async () => {
    const { service, prisma, device } = biometricHarness();
    prisma.biometricDevice.findUnique.mockResolvedValue(device);
    process.env.BIOMETRIC_ADMS_ALLOW_SERIAL_ONLY = 'false';

    await expect(service.resolveDeviceBySerial('sn1', undefined)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.resolveDeviceBySerial('sn1', 'wrong-token')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.resolveDeviceBySerial('sn1', 'secret-token')).resolves.toMatchObject({
      id: 'device-1',
    });

    process.env.BIOMETRIC_ADMS_ALLOW_SERIAL_ONLY = 'true';
    await expect(service.resolveDeviceBySerial('sn1', undefined)).resolves.toMatchObject({
      id: 'device-1',
    });
  });

  it('logs unauthorized device probes against the registered device without exposing secrets', async () => {
    const { service, prisma } = biometricHarness();
    prisma.biometricDevice.findUnique.mockResolvedValue({
      id: 'device-1',
      schoolId: 'school-1',
    });

    await service.logUnauthorizedDeviceAttempt('sn1', '203.0.113.9', 'adms');

    expect(prisma.biometricSyncLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        schoolId: 'school-1',
        deviceId: 'device-1',
        event: 'UNAUTHORIZED_REQUEST',
        status: 'FAILED',
        transport: 'adms',
        ipAddress: '203.0.113.9',
      }),
    });
    expect(prisma.biometricDevice.update).toHaveBeenCalledWith({
      where: { id: 'device-1' },
      data: expect.objectContaining({
        lastError: expect.stringMatching(/unauthorized/i),
      }),
    });
  });

  it('JSON ingest endpoint rejects an unknown token and logs the attempt', async () => {
    const biometrics: any = {
      resolveDeviceByToken: jest.fn().mockRejectedValue(new UnauthorizedException()),
      logUnauthorizedDeviceAttempt: jest.fn().mockResolvedValue(undefined),
      ingest: jest.fn(),
    };
    const controller = new BiometricIngestController(biometrics);

    await expect(
      controller.ingest(
        undefined,
        'SN1',
        { deviceUserId: '1001', punchedAt: '2026-12-15 07:40:00' },
        { ip: '198.51.100.4' },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(biometrics.logUnauthorizedDeviceAttempt).toHaveBeenCalledWith(
      'SN1',
      '198.51.100.4',
      'json',
    );
    expect(biometrics.ingest).not.toHaveBeenCalled();
  });

  it('JSON ingest endpoint rejects a serial mismatch for a valid token', async () => {
    const biometrics: any = {
      resolveDeviceByToken: jest.fn().mockResolvedValue({
        id: 'device-1',
        schoolId: 'school-1',
        serialNumber: 'SN1',
      }),
      logUnauthorizedDeviceAttempt: jest.fn().mockResolvedValue(undefined),
      ingest: jest.fn(),
    };
    const controller = new BiometricIngestController(biometrics);

    await expect(
      controller.ingest(
        'secret-token',
        'OTHER-SN',
        { punches: [{ deviceUserId: '1001' }] },
        { ip: '198.51.100.5' },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(biometrics.logUnauthorizedDeviceAttempt).toHaveBeenCalledWith(
      'OTHER-SN',
      '198.51.100.5',
      'json',
    );
    expect(biometrics.ingest).not.toHaveBeenCalled();
  });

  it('ADMS endpoint returns the ZKTeco error line and logs unauthorized requests', async () => {
    const biometrics: any = {
      resolveDeviceBySerial: jest.fn().mockRejectedValue(new UnauthorizedException()),
      logUnauthorizedDeviceAttempt: jest.fn().mockResolvedValue(undefined),
      touchDevice: jest.fn(),
      ingest: jest.fn(),
    };
    const controller = new BiometricAdmsController(biometrics);
    const res: any = {
      type: jest.fn().mockReturnThis(),
      status: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };

    await controller.push({ SN: 'sn1', table: 'ATTLOG' }, '', { ip: '192.0.2.10' }, res);

    expect(biometrics.logUnauthorizedDeviceAttempt).toHaveBeenCalledWith(
      'sn1',
      '192.0.2.10',
      'adms',
    );
    expect(res.send).toHaveBeenCalledWith('ERROR: DEVICE_NOT_REGISTERED');
    expect(biometrics.ingest).not.toHaveBeenCalled();
  });

  it('ADMS endpoint ingests ATTLOG rows for an authenticated device', async () => {
    const device = { id: 'device-1', schoolId: 'school-1', serialNumber: 'SN1' };
    const biometrics: any = {
      resolveDeviceBySerial: jest.fn().mockResolvedValue(device),
      logUnauthorizedDeviceAttempt: jest.fn(),
      touchDevice: jest.fn().mockResolvedValue(undefined),
      ingest: jest.fn().mockResolvedValue({ received: 1 }),
    };
    const controller = new BiometricAdmsController(biometrics);
    const res: any = {
      type: jest.fn().mockReturnThis(),
      status: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };

    await controller.push(
      { SN: 'SN1', table: 'ATTLOG' },
      'ATTLOG\n1001\t2026-12-15 07:42:10\t0\t1\n',
      { ip: '192.0.2.11' },
      res,
    );

    expect(biometrics.resolveDeviceBySerial).toHaveBeenCalledWith('SN1', undefined);
    expect(biometrics.ingest).toHaveBeenCalledWith(
      device,
      [expect.objectContaining({ deviceUserId: '1001', direction: 'IN' })],
      expect.objectContaining({ transport: 'adms', ipAddress: '192.0.2.11' }),
    );
    expect(res.send).toHaveBeenCalledWith('OK: 1');
  });
});

describe('Attendance reports', () => {
  it('summarises manual and biometric counts by period and class', async () => {
    const prisma: any = {
      studentAttendance: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'a1',
            status: 'PRESENT',
            source: 'MANUAL',
            checkInTime: null,
            checkOutTime: null,
            minutesLate: null,
            reason: null,
            remarks: null,
            correctionReason: null,
            student: {
              id: 'student-1',
              firstName: 'Ama',
              lastName: 'Mensah',
              studentNumber: 'STU001',
            },
            device: null,
            session: {
              id: 's1',
              date: new Date('2026-12-15T00:00:00.000Z'),
              termId: null,
              class: { id: 'class-1', name: 'JHS 1' },
              section: { id: 'section-1', name: 'A' },
              subject: null,
              term: null,
            },
          },
          {
            id: 'a2',
            status: 'ABSENT',
            source: 'BIOMETRIC',
            checkInTime: null,
            checkOutTime: null,
            minutesLate: null,
            reason: null,
            remarks: null,
            correctionReason: null,
            student: {
              id: 'student-2',
              firstName: 'Kofi',
              lastName: 'Owusu',
              studentNumber: 'STU002',
            },
            device: { id: 'device-1', name: 'Gate Reader', serialNumber: 'SN1' },
            session: {
              id: 's1',
              date: new Date('2026-12-15T00:00:00.000Z'),
              termId: null,
              class: { id: 'class-1', name: 'JHS 1' },
              section: { id: 'section-1', name: 'A' },
              subject: null,
              term: null,
            },
          },
          {
            id: 'a3',
            status: 'LATE',
            source: 'BIOMETRIC',
            checkInTime: new Date('2026-12-15T08:01:00.000Z'),
            checkOutTime: null,
            minutesLate: 31,
            reason: null,
            remarks: null,
            correctionReason: null,
            student: {
              id: 'student-3',
              firstName: 'Esi',
              lastName: 'Boateng',
              studentNumber: 'STU003',
            },
            device: { id: 'device-1', name: 'Gate Reader', serialNumber: 'SN1' },
            session: {
              id: 's1',
              date: new Date('2026-12-15T00:00:00.000Z'),
              termId: null,
              class: { id: 'class-1', name: 'JHS 1' },
              section: { id: 'section-1', name: 'A' },
              subject: null,
              term: null,
            },
          },
        ]),
      },
    };
    const service = new AttendanceService(
      prisma as any,
      { log: jest.fn() } as any,
      { sendNotification: jest.fn() } as any,
      { broadcastToSchool: jest.fn() } as any,
      {
        resolve: jest.fn().mockResolvedValue({
          unrestricted: true,
          isManager: true,
          teacherId: null,
          roleNames: ['SCHOOL_ADMIN'],
          sectionIds: [],
        }),
        assertCovers: jest.fn(),
      } as any,
      {
        getPolicy: jest.fn().mockResolvedValue({
          ...POLICY,
          academicYearId: null,
        }),
      } as any,
    );

    const report = await service.getReport(
      'school-1',
      { period: 'daily', startDate: '2026-12-15', endDate: '2026-12-15' },
      { id: 'admin-1', roles: ['SCHOOL_ADMIN'] },
    );

    expect(prisma.studentAttendance.findMany.mock.calls[0][0].where).toMatchObject({
      schoolId: 'school-1',
    });
    expect(report.summary).toMatchObject({
      totalRecords: 3,
      present: 1,
      absent: 1,
      late: 1,
      excused: 0,
      manual: 1,
      biometric: 2,
      system: 0,
      missingClockOut: 1,
      attendanceRate: 66.7,
    });
    expect(report.summary.source).toEqual({ MANUAL: 1, BIOMETRIC: 2, SYSTEM: 0 });
    expect(report.breakdown[0]).toMatchObject({
      key: '2026-12-15',
      total: 3,
      manual: 1,
      biometric: 2,
    });
    expect(report.classBreakdown[0]).toMatchObject({
      classId: 'class-1',
      className: 'JHS 1',
      total: 3,
    });
    expect(report.records[1]).toMatchObject({
      className: 'JHS 1',
      deviceName: 'Gate Reader',
    });
  });
});
