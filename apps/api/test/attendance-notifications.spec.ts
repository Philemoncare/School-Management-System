import { AttendanceNotificationService } from '../src/attendance/attendance-notification.service';

const BASE_POLICY: any = {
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
  notifyGuardians: true,
  notifyOnAbsent: true,
  notifyOnLate: true,
  notifyOnClockIn: true,
  notifyOnClockOut: true,
  notifyOnCorrection: true,
  notifyInApp: true,
  notifySms: true,
  notifyEmail: true,
  notifyMode: 'IMMEDIATE',
  notifyBatchTime: '16:00',
  notifyLanguage: 'en',
  notifyMultipleGuardians: true,
  biometricDataRetentionDays: 365,
  academicYearId: 'year-1',
};

function guardian(overrides: any = {}) {
  const { user, ...rest } = overrides;
  return {
    id: 'guardian-1',
    firstName: 'Ama',
    lastName: 'Mensah',
    phone: '+233241234567',
    email: 'ama@example.com',
    preferredLanguage: null,
    smsAlertsEnabled: true,
    emailAlertsEnabled: true,
    inAppAlertsEnabled: true,
    userId: 'user-g1',
    user: {
      id: 'user-g1',
      phone: null,
      email: null,
      notificationPrefs: [],
      ...(user || {}),
    },
    ...rest,
  };
}

function recordWith(guardians: any[]) {
  return {
    id: 'attendance-1',
    schoolId: 'school-1',
    studentId: 'student-1',
    status: 'LATE',
    source: 'BIOMETRIC',
    checkInTime: new Date('2026-12-15T07:45:00.000Z'),
    checkOutTime: null,
    minutesLate: 15,
    reason: null,
    correctionReason: null,
    updatedAt: new Date('2026-12-15T07:45:00.000Z'),
    student: {
      id: 'student-1',
      firstName: 'Kwame',
      lastName: 'Osei',
      studentNumber: 'STU-001',
      guardians: guardians.map((g, index) => ({
        relation: index === 0 ? 'Father' : 'Mother',
        isPrimary: index === 0,
        guardian: g,
      })),
    },
    session: {
      date: new Date('2026-12-15T00:00:00.000Z'),
      class: { name: 'JHS 1' },
      section: { name: 'A' },
    },
  };
}

function harness(options: {
  policy?: Partial<any>;
  guardians?: any[];
  failsNextRecipient?: boolean;
  dueRecipients?: any[];
  failedRecipient?: any;
} = {}) {
  const policy = { ...BASE_POLICY, ...(options.policy || {}) };
  const createdMessages: any[] = [];
  const createdRecipients: any[] = [];
  const dedupKeys = new Set<string>();
  let messageSeq = 0;
  let recipientSeq = 0;
  let throwDuplicate = false;

  const prisma: any = {
    studentAttendance: {
      findFirst: jest.fn().mockResolvedValue(recordWith(options.guardians ?? [guardian()])),
    },
    school: { findUnique: jest.fn().mockResolvedValue({ name: 'Sunrise Academy', timezone: 'Africa/Accra' }) },
    user: { findUnique: jest.fn().mockResolvedValue({ id: 'actor-1' }) },
    schoolMembership: { findFirst: jest.fn().mockResolvedValue({ userId: 'owner-1' }) },
    guardian: { findFirst: jest.fn().mockResolvedValue({ userId: 'owner-1' }) },
    notificationTemplate: { findFirst: jest.fn().mockResolvedValue(null) },
    guardianMessage: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `msg-${++messageSeq}`, ...data };
        createdMessages.push(row);
        return row;
      }),
    },
    guardianMessageRecipient: {
      create: jest.fn(async ({ data }: any) => {
        if (options.failsNextRecipient || throwDuplicate) throw new Error('boom');
        if (dedupKeys.has(data.dedupKey)) {
          const err: any = new Error('Unique constraint');
          err.code = 'P2002';
          throw err;
        }
        dedupKeys.add(data.dedupKey);
        const row = { id: `rec-${++recipientSeq}`, ...data };
        createdRecipients.push(row);
        return { id: row.id, status: data.status };
      }),
      findMany: jest.fn().mockResolvedValue(options.dueRecipients ?? []),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findFirst: jest.fn().mockResolvedValue(options.failedRecipient ?? null),
      update: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockResolvedValue({ id: 'rec-1', status: 'QUEUED' }),
      count: jest.fn().mockResolvedValue(0),
      groupBy: jest.fn().mockResolvedValue([]),
      aggregate: jest.fn().mockResolvedValue({ _sum: { smsCreditsCost: 0 } }),
    },
    platformSetting: { findUnique: jest.fn() },
    enrollment: { findMany: jest.fn().mockResolvedValue([{ studentId: 'student-1' }]) },
    student: { findMany: jest.fn().mockResolvedValue([]) },
  };

  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const access = {
    resolve: jest.fn().mockResolvedValue({ unrestricted: true, sectionIds: [], roleNames: ['SCHOOL_ADMIN'] }),
    assertStudentAccess: jest.fn().mockResolvedValue(undefined),
  };
  const policyService = { getPolicy: jest.fn().mockResolvedValue(policy) };
  const delivery = { deliver: jest.fn().mockResolvedValue(undefined) };
  const queue = {
    waitUntilReady: jest.fn().mockRejectedValue(new Error('redis offline')),
    add: jest.fn().mockResolvedValue(undefined),
  };

  const service = new AttendanceNotificationService(
    prisma as any,
    audit as any,
    access as any,
    policyService as any,
    delivery as any,
    queue as any,
  );

  return {
    service,
    prisma,
    audit,
    access,
    policyService,
    delivery,
    queue,
    createdMessages,
    createdRecipients,
    dedupKeys,
    setThrowDuplicate: (value: boolean) => {
      throwDuplicate = value;
    },
  };
}

describe('AttendanceNotificationService', () => {
  it('notifies multiple guardians across enabled channels and skips duplicate events', async () => {
    const primary = guardian({ id: 'guardian-1', userId: 'user-g1' });
    const second = guardian({
      id: 'guardian-2',
      firstName: 'Kofi',
      lastName: 'Osei',
      phone: '+233201112223',
      email: 'kofi@example.com',
      userId: 'user-g2',
      user: { id: 'user-g2', phone: null, email: null, notificationPrefs: [] },
    });
    const h = harness({ guardians: [primary, second] });

    const first = await h.service.notifyAttendanceEvent('school-1', 'attendance-1', 'LATE', {
      actorId: 'actor-1',
      source: 'BIOMETRIC',
    });

    expect(first.created).toBe(6);
    expect(first.duplicates).toBe(0);
    expect(h.createdRecipients).toHaveLength(6);
    expect(h.createdRecipients.every((row) => row.attendanceId === 'attendance-1')).toBe(true);
    expect(h.createdRecipients.filter((row) => row.channel === 'SMS')).toHaveLength(2);
    expect(h.delivery.deliver).toHaveBeenCalledTimes(6);
    expect(h.createdMessages[0].content).toContain('Kwame Osei');
    expect(h.createdMessages[0].audienceMeta.source).toBe('BIOMETRIC');

    const duplicate = await h.service.notifyAttendanceEvent('school-1', 'attendance-1', 'LATE', {
      actorId: 'actor-1',
      source: 'MANUAL',
    });
    expect(duplicate.created).toBe(0);
    expect(duplicate.duplicates).toBe(6);
    expect(h.delivery.deliver).toHaveBeenCalledTimes(6);
  });

  it('records an invalid guardian phone as a failed notification without dispatching it', async () => {
    const invalid = guardian({ phone: '12', email: null });
    const h = harness({
      guardians: [invalid],
      policy: { notifyInApp: false, notifyEmail: false, notifySms: true },
    });

    const result = await h.service.notifyAttendanceEvent('school-1', 'attendance-1', 'CLOCK_IN', {
      actorId: 'actor-1',
    });

    expect(result.failed).toBe(1);
    expect(result.created).toBe(0);
    expect(h.createdRecipients).toHaveLength(1);
    expect(h.createdRecipients[0].status).toBe('FAILED');
    expect(h.createdRecipients[0].errorCode).toBe('INVALID_PHONE_NUMBER');
    expect(h.delivery.deliver).not.toHaveBeenCalled();
  });

  it('schedules batched notifications and only dispatches them after the batch is flushed', async () => {
    const h = harness({
      policy: {
        notifyMode: 'BATCHED',
        notifyBatchTime: '16:00',
        notifyInApp: true,
        notifyEmail: false,
        notifySms: true,
      },
      dueRecipients: [{ id: 'rec-1' }],
    });

    const result = await h.service.notifyAttendanceEvent('school-1', 'attendance-1', 'CLOCK_IN', {
      actorId: 'actor-1',
    });

    expect(result.created).toBe(2);
    expect(result.scheduled).toBe(2);
    expect((result as any).scheduledFor).toBeTruthy();
    expect(h.createdRecipients.every((row) => row.scheduledFor instanceof Date)).toBe(true);
    expect(h.delivery.deliver).not.toHaveBeenCalled();

    const flushed = await h.service.flushDueBatches(new Date(Date.now() + 24 * 60 * 60 * 1000));
    expect(flushed).toEqual({ due: 1, dispatched: 1 });
    expect(h.delivery.deliver).toHaveBeenCalledWith('rec-1');
  });

  it('respects school policy when notifications are disabled or multiple guardians are limited', async () => {
    const disabled = harness({ policy: { notifyGuardians: false } });
    const skipped = await disabled.service.notifyAttendanceEvent('school-1', 'attendance-1', 'ABSENT', {
      actorId: 'actor-1',
    });
    expect((skipped as any).skipped).toBe(1);
    expect(disabled.prisma.guardianMessage.create).not.toHaveBeenCalled();

    const limited = harness({
      policy: { notifyMultipleGuardians: false, notifyEmail: false, notifyInApp: false, notifySms: true },
      guardians: [
        guardian({ id: 'guardian-1', isPrimary: true }),
        guardian({ id: 'guardian-2', userId: 'user-g2' }),
      ],
    });
    const result = await limited.service.notifyAttendanceEvent('school-1', 'attendance-1', 'CLOCK_IN', {
      actorId: 'actor-1',
    });
    expect(result.created).toBe(1);
    expect(limited.createdRecipients).toHaveLength(1);
    expect(limited.createdRecipients[0].guardianId).toBe('guardian-1');
  });

  it('uses guardian preferred language and respects channel preferences', async () => {
    const french = guardian({
      preferredLanguage: 'fr',
      smsAlertsEnabled: false,
      emailAlertsEnabled: false,
      inAppAlertsEnabled: true,
    });
    const h = harness({ guardians: [french] });
    const result = await h.service.notifyAttendanceEvent('school-1', 'attendance-1', 'LATE', {
      actorId: 'actor-1',
    });
    expect(result.created).toBe(1);
    expect((result as any).skipped).toBe(2);
    expect(h.createdRecipients[0].channel).toBe('IN_APP');
    expect(h.createdMessages[0].content).toContain('Bonjour');
  });

  it('respects the generic ATTENDANCE notification preference from the profile page', async () => {
    const muted = guardian({
      user: {
        notificationPrefs: [
          { notificationType: 'ATTENDANCE', channel: 'SMS', isEnabled: false },
        ],
      },
    });
    const h = harness({
      guardians: [muted],
      policy: { notifyInApp: false, notifyEmail: false, notifySms: true },
    });

    const result = await h.service.notifyAttendanceEvent('school-1', 'attendance-1', 'CLOCK_IN', {
      actorId: 'actor-1',
    });

    expect(result.created).toBe(0);
    expect((result as any).skipped).toBe(1);
    expect(h.createdRecipients).toHaveLength(0);
    expect(h.delivery.deliver).not.toHaveBeenCalled();
  });

  it('retries only temporary failures and rejects permanent failures', async () => {
    const failed = {
      id: 'rec-1',
      studentId: 'student-1',
      attendanceId: 'attendance-1',
      attendanceEvent: 'CLOCK_IN',
      channel: 'SMS',
      status: 'FAILED',
      sentAt: null,
      errorCode: 'PROVIDER_TIMEOUT',
      errorMessage: 'Timed out',
      message: { schoolId: 'school-1' },
    };
    const h = harness({ failedRecipient: failed });
    const retried = await h.service.retryNotification('school-1', 'rec-1', {
      id: 'admin-1',
      roles: ['SCHOOL_ADMIN'],
    });
    expect(h.prisma.guardianMessageRecipient.update).toHaveBeenCalled();
    expect(h.delivery.deliver).toHaveBeenCalledWith('rec-1');
    expect(retried.status).toBe('QUEUED');

    const permanent = harness({
      failedRecipient: { ...failed, errorCode: 'INVALID_PHONE_NUMBER' },
    });
    await expect(
      permanent.service.retryNotification('school-1', 'rec-1', {
        id: 'admin-1',
        roles: ['SCHOOL_ADMIN'],
      }),
    ).rejects.toThrow(/not temporary/i);
  });

  it('scopes notification history to the tenant and teacher sections', async () => {
    const h = harness();
    h.access.resolve.mockResolvedValue({
      unrestricted: false,
      sectionIds: ['section-1'],
      classIds: ['class-1'],
      subjectIds: [],
      isManager: false,
    });

    await h.service.listHistory('school-1', { event: 'clock_in' }, { id: 'teacher-1', roles: ['TEACHER'] });

    const where = h.prisma.guardianMessageRecipient.findMany.mock.calls[0][0].where;
    expect(where.message.schoolId).toBe('school-1');
    expect(where.attendanceId).toEqual({ not: null });
    expect(where.attendanceEvent).toBe('CLOCK_IN');
    expect(where.studentId).toEqual({ in: ['student-1'] });
    expect(h.prisma.enrollment.findMany).toHaveBeenCalledWith({
      where: { schoolId: 'school-1', status: 'ACTIVE', sectionId: { in: ['section-1'] } },
      select: { studentId: true },
    });

    const outside = await h.service.listHistory(
      'school-1',
      { studentId: 'student-2' },
      { id: 'teacher-1', roles: ['TEACHER'] },
    );
    expect(outside.items).toEqual([]);
    expect(outside.total).toBe(0);
    expect(h.prisma.guardianMessageRecipient.findMany).toHaveBeenCalledTimes(1);
  });

  it('only sends excused absence alerts when the school enables notifyOnExcused', async () => {
    const off = harness({
      policy: { notifyOnExcused: false, notifyInApp: true, notifySms: false, notifyEmail: false },
    });
    const skipped = await off.service.notifyAttendanceEvent('school-1', 'attendance-1', 'EXCUSED', {
      actorId: 'actor-1',
    });
    expect((skipped as any).skipped).toBe(1);
    expect(off.prisma.guardianMessage.create).not.toHaveBeenCalled();

    const on = harness({
      policy: { notifyOnExcused: true, notifyInApp: true, notifySms: false, notifyEmail: false },
    });
    const sent = await on.service.notifyAttendanceEvent('school-1', 'attendance-1', 'EXCUSED', {
      actorId: 'actor-1',
    });
    expect(sent.created).toBe(1);
    expect(on.createdRecipients[0].attendanceEvent).toBe('EXCUSED');
  });

  it('does not fail attendance writes when notification persistence errors', async () => {
    const h = harness({ policy: { notifyInApp: true, notifySms: false, notifyEmail: false } });
    h.setThrowDuplicate(false);
    h.prisma.guardianMessage.create.mockRejectedValue(new Error('database unavailable'));
    await expect(
      h.service.notifyAttendanceEvent('school-1', 'attendance-1', 'CLOCK_IN', { actorId: 'actor-1' }),
    ).resolves.toEqual({ created: 0, duplicates: 0, failed: 0, scheduled: 0 });
  });
});
