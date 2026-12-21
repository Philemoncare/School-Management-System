import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import {
  AttendanceSessionStatus,
  AttendanceSessionType,
  AttendanceSource,
  AttendanceStatus,
  BiometricDeviceStatus,
  BiometricEnrollmentStatus,
  BiometricPunchDirection,
  BiometricPunchStatus,
  EnrollmentStatus,
  Prisma,
  StudentStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CommunicationGateway } from '../communication/gateways/communication.gateway';
import { AttendanceNotificationService } from './attendance-notification.service';
import { isUniqueViolation } from '../common/utils/prisma-errors';
import {
  calculateLateness,
  parseDateKey,
  parseDeviceTimestamp,
  schoolDateOnly,
  schoolDayRange,
} from './biometric.utils';
import {
  CreateBiometricDeviceDto,
  EnrollBiometricStudentDto,
  FinalizeAttendanceDayDto,
  UpdateBiometricDeviceDto,
} from './dto/biometric.dto';

export interface DevicePunchInput {
  deviceUserId?: string;
  userId?: string;
  pin?: string;
  studentNumber?: string;
  punchedAt?: string | number | Date;
  timestamp?: string | number | Date;
  time?: string | number | Date;
  direction?: BiometricPunchDirection | string;
  verifyType?: number | string;
}

export interface IngestMeta {
  transport: 'json' | 'adms' | 'retry';
  ipAddress?: string;
}

export type PunchOutcome =
  | 'PROCESSED'
  | 'UNMATCHED'
  | 'IGNORED'
  | 'DUPLICATE'
  | 'FAILED';

export interface PunchResult {
  deviceUserId: string;
  punchedAt: string | null;
  status: PunchOutcome;
  message?: string;
  studentId?: string;
  attendanceId?: string;
}

const MIN_CHECKOUT_GAP_MS = 30 * 60 * 1000;
const ONLINE_WINDOW_MS = 15 * 60 * 1000;

interface SchoolPolicy {
  timezone: string;
  openingTime: string;
  startTime: string | null;
  closingTime: string;
  deadlineTime: string;
  graceMinutes: number | null;
  requireClockIn: boolean;
  requireClockOut: boolean;
  requireBiometricClockOut: boolean;
  autoAbsentEnabled: boolean;
  teacherCanCorrectBiometric: boolean;
  notifyGuardians: boolean;
  notifyOnAbsent: boolean;
  notifyOnLate: boolean;
  notifySms: boolean;
  notifyEmail: boolean;
  retentionDays: number;
  academicYearId: string | null;
}

@Injectable()
export class BiometricService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gateway: CommunicationGateway,
    @Optional() private readonly notifications?: AttendanceNotificationService,
  ) {}

  // -------------------------------------------------------------------------
  // Device authentication
  // -------------------------------------------------------------------------

  async resolveDeviceByToken(rawToken?: string | null) {
    const token = String(rawToken ?? '').trim();
    if (!token) throw new UnauthorizedException('Device token is missing');

    const device = await this.prisma.biometricDevice.findUnique({
      where: { apiToken: token },
    });
    if (!device || device.status !== BiometricDeviceStatus.ACTIVE) {
      throw new UnauthorizedException('Device token is not valid or the device is inactive');
    }
    return device;
  }

  async resolveDeviceBySerial(rawSerial?: string | null, rawToken?: string | null) {
    const serial = String(rawSerial ?? '').trim().toUpperCase();
    if (!serial) throw new UnauthorizedException('Device serial number is missing');

    const device = await this.prisma.biometricDevice.findUnique({
      where: { serialNumber: serial },
    });
    if (!device || device.status !== BiometricDeviceStatus.ACTIVE || !device.admsEnabled) {
      throw new UnauthorizedException('This serial number is not an active ADMS device');
    }

    // A serial number is printed on the unit and is not a secret on its own.
    // Deployments should include the per-device token as `?token=` (or the
    // `x-device-token` header). Serial-only mode is an explicit, documented
    // fallback for firmware that cannot append a query token and must only be
    // enabled behind a network allowlist.
    const token = String(rawToken ?? '').trim();
    const allowSerialOnly = String(process.env.BIOMETRIC_ADMS_ALLOW_SERIAL_ONLY || '').toLowerCase() === 'true';
    if (!token) {
      if (!allowSerialOnly) {
        throw new UnauthorizedException('Device token is missing');
      }
    } else if (token !== device.apiToken) {
      throw new UnauthorizedException('Device token is not valid');
    }
    return device;
  }

  async logUnauthorizedDeviceAttempt(rawSerial: string | undefined, ipAddress: string | undefined, transport: string) {
    const serial = String(rawSerial ?? '').trim().toUpperCase();
    if (!serial) return;
    try {
      const device = await this.prisma.biometricDevice.findUnique({
        where: { serialNumber: serial },
        select: { id: true, schoolId: true },
      });
      if (!device) return;
      const message = 'Rejected an unauthorized device request.';
      await (this.prisma as any).biometricSyncLog?.create({
        data: {
          schoolId: device.schoolId,
          deviceId: device.id,
          event: 'UNAUTHORIZED_REQUEST',
          status: 'FAILED',
          transport,
          message,
          ipAddress: ipAddress || null,
        },
      });
      await this.prisma.biometricDevice.update({
        where: { id: device.id },
        data: { lastError: message, lastErrorAt: new Date() },
      });
    } catch {
      // Never leak or fail on logging an unauthorised probe.
    }
  }

  private async writeHistory(data: {
    schoolId: string;
    attendanceId: string;
    sessionId: string;
    studentId: string;
    action: string;
    source: AttendanceSource;
    actorId?: string | null;
    actorRole?: string | null;
    reason?: string | null;
    before?: any;
    after?: any;
    deviceId?: string | null;
    punchId?: string | null;
  }) {
    const delegate = (this.prisma as any).attendanceRecordHistory;
    if (!delegate?.create) return;
    try {
      await delegate.create({
        data: {
          schoolId: data.schoolId,
          attendanceId: data.attendanceId,
          sessionId: data.sessionId,
          studentId: data.studentId,
          action: data.action,
          source: data.source,
          actorId: data.actorId ?? null,
          actorRole: data.actorRole ?? null,
          reason: data.reason ?? null,
          before: data.before ?? undefined,
          after: data.after ?? undefined,
          deviceId: data.deviceId ?? null,
          punchId: data.punchId ?? null,
        },
      });
    } catch {
      // History is best-effort inside hot device ingestion; audit still records.
    }
  }

  private snapshot(record: any) {
    if (!record) return null;
    return {
      status: record.status,
      source: record.source,
      checkInTime: record.checkInTime ? new Date(record.checkInTime).toISOString() : null,
      checkOutTime: record.checkOutTime ? new Date(record.checkOutTime).toISOString() : null,
      minutesLate: record.minutesLate ?? null,
      manualOverride: Boolean(record.manualOverride),
      correctionReason: record.correctionReason ?? null,
    };
  }

  async touchDevice(deviceId: string) {
    return this.prisma.biometricDevice
      .update({ where: { id: deviceId }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  }

  // -------------------------------------------------------------------------
  // Punch ingestion and reconciliation
  // -------------------------------------------------------------------------

  async ingest(
    device: { id: string; schoolId: string; lateAfterMinutes: number | null },
    rawPunches: DevicePunchInput[],
    meta: IngestMeta,
    existingPunchId?: string,
  ) {
    const policy = await this.getSchoolPolicy(device.schoolId);
    const punches = rawPunches.slice(0, 500);
    const results: PunchResult[] = [];
    const syncStartedAt = new Date();

    await this.prisma.biometricDevice
      .update({
        where: { id: device.id },
        data: { lastSeenAt: syncStartedAt, lastSyncAt: syncStartedAt, lastSyncStatus: 'SYNCING' },
      })
      .catch(() => undefined);

    for (const punch of punches) {
      try {
        results.push(
          await this.ingestOne(
            device,
            punch,
            policy,
            meta,
            punches.length === 1 ? existingPunchId : undefined,
          ),
        );
      } catch (error: any) {
        results.push({
          deviceUserId: String(punch?.deviceUserId ?? punch?.userId ?? punch?.pin ?? '').trim(),
          punchedAt: null,
          status: 'FAILED',
          message: error?.message || 'Could not process this punch',
        });
      }
    }

    const processed = results.filter((result) => result.status === 'PROCESSED').length;
    const unmatched = results.filter((result) => result.status === 'UNMATCHED').length;
    const ignored = results.filter((result) => result.status === 'IGNORED').length;
    const duplicates = results.filter((result) => result.status === 'DUPLICATE').length;
    const failed = results.filter((result) => result.status === 'FAILED').length;
    const latestPunch = results
      .filter((result) => result.status === 'PROCESSED' && result.punchedAt)
      .map((result) => new Date(result.punchedAt as string).getTime())
      .sort((a, b) => b - a)[0];

    const completedAt = new Date();
    const syncError = failed > 0
      ? `${failed} punch${failed === 1 ? '' : 'es'} failed to process.`
      : null;
    await this.prisma.biometricDevice
      .update({
        where: { id: device.id },
        data: {
          lastSeenAt: completedAt,
          lastSyncAt: completedAt,
          lastSyncStatus: failed > 0 ? 'ERROR' : 'IDLE',
          ...(latestPunch ? { lastPunchAt: new Date(latestPunch) } : {}),
          ...(syncError
            ? { lastError: syncError, lastErrorAt: completedAt }
            : { lastError: null }),
        },
      })
      .catch(() => undefined);

    const summary = {
      received: punches.length,
      processed,
      unmatched,
      ignored,
      duplicates,
      failed,
      results: results.slice(0, 50),
    };

    const syncStatus =
      failed > 0 || (unmatched > 0 && processed === 0)
        ? 'FAILED'
        : processed + duplicates + ignored < punches.length || unmatched > 0
          ? 'PARTIAL'
          : 'SUCCESS';
    await (this.prisma as any).biometricSyncLog?.create({
      data: {
        schoolId: device.schoolId,
        deviceId: device.id,
        event: meta.transport === 'retry' ? 'ATTENDANCE_RETRY' : 'ATTENDANCE_SYNC',
        status: syncStatus,
        transport: meta.transport,
        received: summary.received,
        processed,
        unmatched,
        ignored,
        duplicates,
        failed,
        message:
          failed + unmatched > 0
            ? results.find((entry) => entry.status === 'FAILED' || entry.status === 'UNMATCHED')?.message?.slice(0, 400) ||
              `${unmatched} unmatched, ${failed} failed.`
            : null,
        ipAddress: meta.ipAddress || null,
      },
    }).catch(() => undefined);

    await this.audit
      .log({
        schoolId: device.schoolId,
        action: 'ATTENDANCE_BIOMETRIC_INGESTED',
        module: 'ATTENDANCE',
        resourceId: device.id,
        metadata: {
          transport: meta.transport,
          received: summary.received,
          processed: summary.processed,
          unmatched: summary.unmatched,
          ignored: summary.ignored,
          duplicates: summary.duplicates,
          failed: summary.failed,
          ipAddress: meta.ipAddress,
        },
      })
      .catch(() => undefined);

    return summary;
  }

  private async ingestOne(
    device: { id: string; schoolId: string; lateAfterMinutes: number | null },
    punch: DevicePunchInput,
    policy: SchoolPolicy,
    meta: IngestMeta,
    existingPunchId?: string,
  ): Promise<PunchResult> {
    const deviceUserId = String(
      punch?.deviceUserId ?? punch?.userId ?? punch?.pin ?? punch?.studentNumber ?? '',
    )
      .trim()
      .slice(0, 64);
    if (!deviceUserId) {
      throw new BadRequestException('Every punch needs a device user ID');
    }

    const punchedAt = parseDeviceTimestamp(
      punch?.punchedAt ?? punch?.timestamp ?? punch?.time ?? new Date(),
      policy.timezone,
    );

    const requestedDirection = String(punch?.direction ?? 'AUTO').toUpperCase();
    const direction =
      requestedDirection === 'IN' || requestedDirection === 'OUT'
        ? (requestedDirection as BiometricPunchDirection)
        : BiometricPunchDirection.AUTO;
    const verifyType = Number.isFinite(Number(punch?.verifyType))
      ? Number(punch?.verifyType)
      : null;

    // The unique key (device, user, timestamp) makes device replays harmless.
    let punchLog: { id: string };
    if (existingPunchId) {
      punchLog = { id: existingPunchId };
    } else {
      try {
        punchLog = await this.prisma.biometricPunch.create({
          data: {
            schoolId: device.schoolId,
            deviceId: device.id,
            deviceUserId,
            punchedAt,
            direction,
            verifyType,
            rawPayload: JSON.parse(JSON.stringify(punch ?? {})),
            status: BiometricPunchStatus.PROCESSED,
          },
          select: { id: true },
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          return {
            deviceUserId,
            punchedAt: punchedAt.toISOString(),
            status: 'DUPLICATE',
            message: 'This punch was already received from the device.',
          };
        }
        throw error;
      }
    }

    let enrollment = await this.prisma.biometricEnrollment.findFirst({
      where: {
        deviceId: device.id,
        deviceUserId,
        status: BiometricEnrollmentStatus.ACTIVE,
      },
      include: { student: true },
    });

    if (!enrollment) {
      await this.finishPunch(
        punchLog.id,
        BiometricPunchStatus.UNMATCHED,
        'No student is enrolled with this device user ID.',
      );
      return {
        deviceUserId,
        punchedAt: punchedAt.toISOString(),
        status: 'UNMATCHED',
        message: 'No student is enrolled with this device user ID.',
      };
    }

    const academicEnrollment = await this.findActiveEnrollment(
      device.schoolId,
      enrollment.studentId,
      policy.academicYearId,
    );
    if (!academicEnrollment) {
      await this.finishPunch(
        punchLog.id,
        BiometricPunchStatus.UNMATCHED,
        'The student has no active class enrollment.',
      );
      return {
        deviceUserId,
        punchedAt: punchedAt.toISOString(),
        status: 'UNMATCHED',
        studentId: enrollment.studentId,
        message: 'The student has no active class enrollment.',
      };
    }

    const sessionDate = schoolDateOnly(punchedAt, policy.timezone);
    const session = await this.findOrCreateDailySession(
      device.schoolId,
      academicEnrollment,
      sessionDate,
      policy,
    );

    if (
      session.status === AttendanceSessionStatus.LOCKED ||
      session.status === AttendanceSessionStatus.CANCELLED
    ) {
      await this.finishPunch(
        punchLog.id,
        BiometricPunchStatus.IGNORED,
        `Attendance for this day is ${session.status.toLowerCase()}.`,
      );
      return {
        deviceUserId,
        punchedAt: punchedAt.toISOString(),
        status: 'IGNORED',
        studentId: enrollment.studentId,
        message: `Attendance for this day is ${session.status.toLowerCase()}.`,
      };
    }

    const lateness = calculateLateness(punchedAt, {
      timeZone: policy.timezone,
      startTime: policy.startTime,
      graceMinutes: policy.graceMinutes,
      deviceGraceMinutes: device.lateAfterMinutes,
    });

    const recordKey = {
      attendanceSessionId_studentId: {
        attendanceSessionId: session.id,
        studentId: enrollment.studentId,
      },
    };

    let record = await this.prisma.studentAttendance.findUnique({ where: recordKey });
    let created = false;

    if (!record) {
      try {
        record = await this.prisma.studentAttendance.create({
          data: {
            schoolId: device.schoolId,
            attendanceSessionId: session.id,
            studentId: enrollment.studentId,
            enrollmentId: academicEnrollment.id,
            status: lateness.late ? AttendanceStatus.LATE : AttendanceStatus.PRESENT,
            source: AttendanceSource.BIOMETRIC,
            minutesLate: lateness.late ? lateness.minutesLate : null,
            checkInTime: punchedAt,
            biometricDeviceId: device.id,
            biometricUserId: deviceUserId,
            biometricVerifiedAt: punchedAt,
            markedAt: new Date(),
            remarks: 'Recorded by fingerprint device.',
          },
        });
        created = true;
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        record = await this.prisma.studentAttendance.findUnique({ where: recordKey });
      }
    }

    if (!record) {
      await this.finishPunch(
        punchLog.id,
        BiometricPunchStatus.FAILED,
        'Could not create or find the attendance record.',
      );
      return {
        deviceUserId,
        punchedAt: punchedAt.toISOString(),
        status: 'FAILED',
        studentId: enrollment.studentId,
        message: 'Could not create or find the attendance record.',
      };
    }

    let reconcileMessage = 'Attendance recorded from the fingerprint device.';

    if (!created) {
      const reconciled = await this.reconcileExistingRecord(
        record,
        punchedAt,
        direction,
        lateness,
        device.id,
        deviceUserId,
        {
          schoolId: device.schoolId,
          sessionId: session.id,
          studentId: enrollment.studentId,
          punchId: punchLog.id,
        },
      );

      if (!reconciled.changed) {
        await this.finishPunch(punchLog.id, BiometricPunchStatus.IGNORED, reconciled.message);
        return {
          deviceUserId,
          punchedAt: punchedAt.toISOString(),
          status: 'IGNORED',
          studentId: enrollment.studentId,
          attendanceId: record.id,
          message: reconciled.message,
        };
      }

      record = reconciled.record;
      reconcileMessage = reconciled.message;
      await this.finishPunch(
        punchLog.id,
        BiometricPunchStatus.PROCESSED,
        reconciled.message,
        record.id,
        reconciled.effectiveDirection,
      );
      await this.notifications?.notifyAttendanceEvent(
        device.schoolId,
        record.id,
        reconciled.effectiveDirection === BiometricPunchDirection.OUT
          ? 'CLOCK_OUT'
          : record.status === AttendanceStatus.LATE
            ? 'LATE'
            : 'CLOCK_IN',
        { source: 'BIOMETRIC' },
      );
    } else {
      await this.writeHistory({
        schoolId: device.schoolId,
        attendanceId: record.id,
        sessionId: session.id,
        studentId: enrollment.studentId,
        action: 'BIOMETRIC_CLOCK_IN',
        source: AttendanceSource.BIOMETRIC,
        reason: 'Recorded by fingerprint device.',
        after: this.snapshot(record),
        deviceId: device.id,
        punchId: punchLog.id,
      });
      await this.finishPunch(
        punchLog.id,
        BiometricPunchStatus.PROCESSED,
        'Attendance recorded from the fingerprint device.',
        record.id,
        BiometricPunchDirection.IN,
      );
      await this.notifications?.notifyAttendanceEvent(
        device.schoolId,
        record.id,
        record.status === AttendanceStatus.LATE ? 'LATE' : 'CLOCK_IN',
        { source: 'BIOMETRIC' },
      );
    }

    this.gateway.broadcastToSchool(device.schoolId, 'ATTENDANCE_UPDATED', {
      sessionId: session.id,
      studentId: enrollment.studentId,
      source: AttendanceSource.BIOMETRIC,
    });

    return {
      deviceUserId,
      punchedAt: punchedAt.toISOString(),
      status: 'PROCESSED',
      studentId: enrollment.studentId,
      attendanceId: record.id,
      message: created
        ? 'Attendance recorded from the fingerprint device.'
        : reconcileMessage,
    };
  }

  /**
   * Reconciles a fingerprint scan with a register that a teacher may already
   * have marked. The same row is updated; a second attendance entry is never
   * created for the same session and student.
   */
  private async reconcileExistingRecord(
    record: any,
    punchedAt: Date,
    direction: BiometricPunchDirection,
    lateness: ReturnType<typeof calculateLateness>,
    deviceId: string,
    deviceUserId: string,
    context: { schoolId: string; sessionId: string; studentId: string; punchId: string },
  ): Promise<{
    changed: boolean;
    message: string;
    record: any;
    effectiveDirection: BiometricPunchDirection;
  }> {
    // An authorised manual correction is protected from later device events;
    // the raw punch is still retained and audited as ignored.
    if (record.manualOverride) {
      return {
        changed: false,
        message: 'An authorised manual correction protects this record; the device punch was not applied.',
        record,
        effectiveDirection: direction,
      };
    }

    const before = this.snapshot(record);
    const updates: Prisma.StudentAttendanceUncheckedUpdateInput = {
      biometricDeviceId: deviceId,
      biometricUserId: deviceUserId,
      biometricVerifiedAt: punchedAt,
    };

    let effectiveDirection = direction;

    if (direction === BiometricPunchDirection.AUTO) {
      effectiveDirection =
        record.checkInTime &&
        punchedAt.getTime() - new Date(record.checkInTime).getTime() >= MIN_CHECKOUT_GAP_MS
          ? BiometricPunchDirection.OUT
          : BiometricPunchDirection.IN;
    }

    if (effectiveDirection === BiometricPunchDirection.OUT) {
      if (record.checkOutTime && new Date(record.checkOutTime) >= punchedAt) {
        return {
          changed: false,
          message: 'A later clock-out already exists for this student.',
          record,
          effectiveDirection,
        };
      }
      updates.checkOutTime = punchedAt;
      const updated = await this.prisma.studentAttendance.update({
        where: { id: record.id },
        data: updates,
      });
      await this.writeHistory({
        schoolId: context.schoolId,
        attendanceId: record.id,
        sessionId: context.sessionId,
        studentId: context.studentId,
        action: 'BIOMETRIC_CLOCK_OUT',
        source: AttendanceSource.BIOMETRIC,
        reason: 'Clock-out recorded from the fingerprint device.',
        before,
        after: this.snapshot(updated),
        deviceId,
        punchId: context.punchId,
      });
      return {
        changed: true,
        message: 'Clock-out recorded from the fingerprint device.',
        record: updated,
        effectiveDirection,
      };
    }

    // Clock-in / correction.
    const existingCheckIn = record.checkInTime ? new Date(record.checkInTime) : null;
    const establishesCheckIn = !existingCheckIn;
    const earlierCorrection = Boolean(existingCheckIn && punchedAt < existingCheckIn);

    if (!establishesCheckIn && !earlierCorrection) {
      return {
        changed: false,
        message: 'This student had already clocked in; the attendance record was left unchanged.',
        record,
        effectiveDirection,
      };
    }

    updates.checkInTime = punchedAt;
    updates.minutesLate = lateness.late ? lateness.minutesLate : null;
    updates.source = AttendanceSource.BIOMETRIC;

    // A scan proves presence, so replace an automatically recorded absence.
    // Authorised absences and excused records keep their status.
    if (
      record.status === AttendanceStatus.ABSENT ||
      record.status === AttendanceStatus.PRESENT ||
      record.status === AttendanceStatus.LATE
    ) {
      updates.status = lateness.late ? AttendanceStatus.LATE : AttendanceStatus.PRESENT;
    }

    const updated = await this.prisma.studentAttendance.update({
      where: { id: record.id },
      data: updates,
    });

    const message = earlierCorrection
      ? 'Earlier clock-in corrected from the fingerprint device.'
      : 'Fingerprint clock-in reconciled with the manual record.';
    await this.writeHistory({
      schoolId: context.schoolId,
      attendanceId: record.id,
      sessionId: context.sessionId,
      studentId: context.studentId,
      action: earlierCorrection ? 'BIOMETRIC_CLOCK_IN_CORRECTED' : 'BIOMETRIC_RECONCILED',
      source: AttendanceSource.BIOMETRIC,
      reason: message,
      before,
      after: this.snapshot(updated),
      deviceId,
      punchId: context.punchId,
    });

    return {
      changed: true,
      message,
      record: updated,
      effectiveDirection,
    };
  }

  private async finishPunch(
    punchId: string,
    status: BiometricPunchStatus,
    message?: string,
    attendanceRecordId?: string,
    direction?: BiometricPunchDirection,
  ) {
    return this.prisma.biometricPunch
      .update({
        where: { id: punchId },
        data: {
          status,
          message: message ? message.slice(0, 500) : null,
          ...(attendanceRecordId ? { attendanceRecordId } : {}),
          ...(direction ? { direction } : {}),
        },
      })
      .catch(() => undefined);
  }

  private async getSchoolPolicy(schoolId: string): Promise<SchoolPolicy> {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        timezone: true,
        attendanceOpeningTime: true,
        attendanceStartTime: true,
        attendanceClosingTime: true,
        attendanceDeadlineTime: true,
        attendanceLateGraceMinutes: true,
        attendanceRequireClockIn: true,
        attendanceRequireClockOut: true,
        attendanceRequireBiometricClockOut: true,
        attendanceAutoAbsentEnabled: true,
        attendanceTeacherCanCorrectBiometric: true,
        attendanceNotifyGuardians: true,
        attendanceNotifyOnAbsent: true,
        attendanceNotifyOnLate: true,
        attendanceNotifySms: true,
        attendanceNotifyEmail: true,
        biometricDataRetentionDays: true,
      },
    });
    if (!school) throw new NotFoundException('School not found');

    const year =
      (await this.prisma.academicYear.findFirst({
        where: { schoolId, isCurrent: true },
        orderBy: { startDate: 'desc' },
      })) ??
      (await this.prisma.academicYear.findFirst({
        where: { schoolId, status: 'ACTIVE' },
        orderBy: { startDate: 'desc' },
      }));

    const row = school as any;
    return {
      timezone: row.timezone || 'UTC',
      openingTime: row.attendanceOpeningTime || '07:00',
      startTime: row.attendanceStartTime || '07:30',
      closingTime: row.attendanceClosingTime || '15:00',
      deadlineTime: row.attendanceDeadlineTime || '10:00',
      graceMinutes: row.attendanceLateGraceMinutes ?? 15,
      requireClockIn: row.attendanceRequireClockIn ?? true,
      requireClockOut: row.attendanceRequireClockOut ?? false,
      requireBiometricClockOut: row.attendanceRequireBiometricClockOut ?? false,
      autoAbsentEnabled: row.attendanceAutoAbsentEnabled ?? false,
      teacherCanCorrectBiometric: row.attendanceTeacherCanCorrectBiometric ?? false,
      notifyGuardians: row.attendanceNotifyGuardians ?? true,
      notifyOnAbsent: row.attendanceNotifyOnAbsent ?? true,
      notifyOnLate: row.attendanceNotifyOnLate ?? false,
      notifySms: row.attendanceNotifySms ?? false,
      notifyEmail: row.attendanceNotifyEmail ?? false,
      retentionDays: row.biometricDataRetentionDays ?? 365,
      academicYearId: year?.id ?? null,
    };
  }

  private async findActiveEnrollment(
    schoolId: string,
    studentId: string,
    academicYearId: string | null,
  ) {
    const base = {
      schoolId,
      studentId,
      status: EnrollmentStatus.ACTIVE,
    } as const;

    if (academicYearId) {
      const current = await this.prisma.enrollment.findFirst({
        where: { ...base, academicYearId },
        orderBy: { createdAt: 'desc' },
      });
      if (current) return current;
    }

    return this.prisma.enrollment.findFirst({
      where: base,
      orderBy: { createdAt: 'desc' },
    });
  }

  private async findOrCreateDailySession(
    schoolId: string,
    enrollment: { classId: string; sectionId: string | null; academicYearId: string; termId: string | null },
    sessionDate: Date,
    policy: SchoolPolicy,
  ) {
    const where = {
      schoolId,
      date: sessionDate,
      classId: enrollment.classId,
      sectionId: enrollment.sectionId,
      subjectId: null,
      sessionType: AttendanceSessionType.DAILY,
    } as const;

    const existing = await this.prisma.attendanceSession.findFirst({ where });
    if (existing) return existing;

    const startClock = /^\d{1,2}:\d{2}$/.test(String(policy.startTime ?? ''))
      ? String(policy.startTime)
      : '07:30';
    let startTime: Date | null = null;
    try {
      startTime = parseDeviceTimestamp(
        `${sessionDate.toISOString().slice(0, 10)} ${startClock}:00`,
        policy.timezone,
      );
    } catch {
      startTime = null;
    }

    try {
      return await this.prisma.attendanceSession.create({
        data: {
          schoolId,
          academicYearId: enrollment.academicYearId,
          termId: enrollment.termId,
          date: sessionDate,
          sessionType: AttendanceSessionType.DAILY,
          classId: enrollment.classId,
          sectionId: enrollment.sectionId,
          startTime,
          status: AttendanceSessionStatus.OPEN,
        },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.prisma.attendanceSession.findFirst({ where });
      if (raced) return raced;
      throw error;
    }
  }

  // -------------------------------------------------------------------------
  // Device management (school staff)
  // -------------------------------------------------------------------------

  async overview(schoolId: string) {
    const policy = await this.getSchoolPolicy(schoolId);
    const { key: todayKey, start: today, end: tomorrow } = schoolDayRange(
      new Date(),
      policy.timezone,
    );

    const [devices, enrollments, todayPunches, biometricRecords, unmatched, lastPunch] =
      await Promise.all([
        this.prisma.biometricDevice.findMany({
          where: { schoolId },
          select: { id: true, status: true, lastSeenAt: true, lastPunchAt: true },
        }),
        this.prisma.biometricEnrollment.count({
          where: { schoolId, status: BiometricEnrollmentStatus.ACTIVE },
        }),
        this.prisma.biometricPunch.count({
          where: { schoolId, punchedAt: { gte: today, lt: tomorrow } },
        }),
        this.prisma.studentAttendance.count({
          where: {
            schoolId,
            source: AttendanceSource.BIOMETRIC,
            checkInTime: { gte: today, lt: tomorrow },
          },
        }),
        this.prisma.biometricPunch.count({
          where: {
            schoolId,
            status: BiometricPunchStatus.UNMATCHED,
            punchedAt: { gte: today, lt: tomorrow },
          },
        }),
        this.prisma.biometricPunch.findFirst({
          where: { schoolId },
          orderBy: { punchedAt: 'desc' },
          select: { punchedAt: true },
        }),
      ]);

    const onlineSince = Date.now() - ONLINE_WINDOW_MS;
    const online = devices.filter(
      (device) =>
        device.status === BiometricDeviceStatus.ACTIVE &&
        device.lastSeenAt &&
        new Date(device.lastSeenAt).getTime() >= onlineSince,
    ).length;
    const [failedPunches, syncErrors] = await Promise.all([
      this.prisma.biometricPunch.count({
        where: {
          schoolId,
          status: BiometricPunchStatus.FAILED,
          punchedAt: { gte: today, lt: tomorrow },
        },
      }),
      (this.prisma as any).biometricSyncLog?.count
        ? (this.prisma as any).biometricSyncLog
            .count({
              where: {
                schoolId,
                status: { in: ['FAILED', 'PARTIAL'] },
                createdAt: { gte: today, lt: tomorrow },
              },
            })
            .catch(() => 0)
        : Promise.resolve(0),
    ]);

    return {
      date: todayKey,
      timezone: policy.timezone,
      attendanceStartTime: policy.startTime || '07:30',
      lateGraceMinutes: policy.graceMinutes ?? 15,
      devices: {
        total: devices.length,
        active: devices.filter((device) => device.status === BiometricDeviceStatus.ACTIVE).length,
        online,
      },
      enrollments,
      todayPunches,
      todayBiometricRecords: biometricRecords,
      unmatchedPunches: unmatched,
      failedPunches,
      syncErrors,
      lastPunchAt: lastPunch?.punchedAt ?? null,
    };
  }

  async listDevices(schoolId: string) {
    const policy = await this.getSchoolPolicy(schoolId);
    const { start: today, end: tomorrow } = schoolDayRange(new Date(), policy.timezone);

    const devices = await this.prisma.biometricDevice.findMany({
      where: { schoolId },
      include: { _count: { select: { enrollments: true } } },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
    });

    const punchCounts = await this.prisma.biometricPunch.groupBy({
      by: ['deviceId'],
      where: { schoolId, punchedAt: { gte: today, lt: tomorrow } },
      _count: { _all: true },
    });
    const punchMap = new Map(punchCounts.map((row) => [row.deviceId, row._count._all]));
    const statusCounts = await this.prisma.biometricPunch.groupBy({
      by: ['deviceId', 'status'],
      where: { schoolId, punchedAt: { gte: today, lt: tomorrow } },
      _count: { _all: true },
    });
    const statusMap = new Map<string, Record<string, number>>();
    for (const row of statusCounts) {
      const entry = statusMap.get(row.deviceId) ?? {};
      entry[row.status] = row._count._all;
      statusMap.set(row.deviceId, entry);
    }
    const onlineSince = Date.now() - ONLINE_WINDOW_MS;

    return devices.map(({ _count, apiToken, ...device }) => {
      const online = Boolean(
        device.status === BiometricDeviceStatus.ACTIVE &&
          device.lastSeenAt &&
          new Date(device.lastSeenAt).getTime() >= onlineSince,
      );
      const connectivity =
        device.status !== BiometricDeviceStatus.ACTIVE
          ? 'DISABLED'
          : device.lastSyncStatus === 'SYNCING'
            ? 'SYNCHRONIZING'
            : online
              ? 'ONLINE'
              : 'OFFLINE';
      const counts = statusMap.get(device.id) ?? {};
      return {
        ...device,
        enrollmentCount: _count.enrollments,
        todayPunches: punchMap.get(device.id) ?? 0,
        todayFailed: counts.FAILED ?? 0,
        todayUnmatched: counts.UNMATCHED ?? 0,
        todayIgnored: counts.IGNORED ?? 0,
        online,
        connectivity,
        // The token is only returned once, at creation or rotation. Existing
        // devices show a masked hint so a lost token cannot be recovered casually.
        tokenHint: `${apiToken.slice(0, 4)}…${apiToken.slice(-4)}`,
      };
    });
  }

  async getDevice(schoolId: string, id: string) {
    const device = await this.prisma.biometricDevice.findFirst({
      where: { id, schoolId },
      include: { _count: { select: { enrollments: true, punches: true } } },
    });
    if (!device) throw new NotFoundException('Biometric device not found');
    const { apiToken, ...safe } = device as any;
    return {
      ...safe,
      tokenHint: `${String(apiToken ?? '').slice(0, 4)}…${String(apiToken ?? '').slice(-4)}`,
    };
  }

  async createDevice(schoolId: string, dto: CreateBiometricDeviceDto, actorId: string) {
    const serialNumber = dto.serialNumber.trim().toUpperCase();
    const existing = await this.prisma.biometricDevice.findUnique({ where: { serialNumber } });
    if (existing) {
      throw new ConflictException('A device with this serial number is already registered.');
    }

    try {
      const device = await this.prisma.biometricDevice.create({
        data: {
          schoolId,
          name: dto.name.trim(),
          serialNumber,
          model: dto.model?.trim() || null,
          location: dto.location?.trim() || null,
          notes: dto.notes?.trim() || null,
          apiToken: randomBytes(24).toString('hex'),
          lateAfterMinutes: dto.lateAfterMinutes ?? null,
          admsEnabled: dto.admsEnabled ?? true,
          createdBy: actorId,
        },
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'BIOMETRIC_DEVICE_CREATED',
        module: 'ATTENDANCE',
        resourceId: device.id,
        metadata: { name: device.name, serialNumber, model: device.model },
      });

      return device;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('A device with this serial number is already registered.');
      }
      throw error;
    }
  }

  async updateDevice(schoolId: string, id: string, dto: UpdateBiometricDeviceDto, actorId: string) {
    await this.getDevice(schoolId, id);

    const device = await this.prisma.biometricDevice.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.model !== undefined ? { model: dto.model?.trim() || null } : {}),
        ...(dto.location !== undefined ? { location: dto.location?.trim() || null } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        ...(dto.lateAfterMinutes !== undefined
          ? { lateAfterMinutes: dto.lateAfterMinutes }
          : {}),
        ...(dto.admsEnabled !== undefined ? { admsEnabled: dto.admsEnabled } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'BIOMETRIC_DEVICE_UPDATED',
      module: 'ATTENDANCE',
      resourceId: id,
      metadata: dto,
    });

    return device;
  }

  async rotateDeviceToken(schoolId: string, id: string, actorId: string) {
    await this.getDevice(schoolId, id);
    const device = await this.prisma.biometricDevice.update({
      where: { id },
      data: { apiToken: randomBytes(24).toString('hex') },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'BIOMETRIC_DEVICE_TOKEN_ROTATED',
      module: 'ATTENDANCE',
      resourceId: id,
    });

    return device;
  }

  async deleteDevice(schoolId: string, id: string, actorId: string) {
    const device = await this.getDevice(schoolId, id);
    await this.prisma.biometricDevice.delete({ where: { id } });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'BIOMETRIC_DEVICE_DELETED',
      module: 'ATTENDANCE',
      resourceId: id,
      metadata: { name: device.name, serialNumber: device.serialNumber },
    });

    return { deleted: true };
  }

  async listEnrollments(schoolId: string, deviceId: string) {
    await this.getDevice(schoolId, deviceId);
    return this.prisma.biometricEnrollment.findMany({
      where: { schoolId, deviceId },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            studentNumber: true,
            photoUrl: true, photoAssetId: true,
            status: true,
          },
        },
      },
      orderBy: [{ status: 'asc' }, { student: { lastName: 'asc' } }],
    });
  }

  async enrollStudent(
    schoolId: string,
    deviceId: string,
    dto: EnrollBiometricStudentDto,
    actorId: string,
  ) {
    if (dto.consentConfirmed !== true) {
      throw new BadRequestException(
        'Guardian or student consent must be confirmed before linking a fingerprint identity.',
      );
    }

    const device = await this.getDevice(schoolId, deviceId);
    const student = await this.prisma.student.findFirst({
      where: { id: dto.studentId, schoolId },
      select: { id: true, firstName: true, lastName: true, studentNumber: true },
    });
    if (!student) throw new NotFoundException('Student not found in this school');

    const policy = await this.getSchoolPolicy(schoolId);
    let retentionUntil: Date;
    if (dto.retentionUntil) {
      try {
        retentionUntil = parseDeviceTimestamp(dto.retentionUntil, policy.timezone);
      } catch {
        throw new BadRequestException('Retention date must be a valid date.');
      }
    } else {
      retentionUntil = new Date(Date.now() + policy.retentionDays * 24 * 60 * 60 * 1000);
    }
    const consentConfirmedBy = dto.consentConfirmedBy?.trim() || null;
    const consentReference = dto.consentReference?.trim() || null;
    const consentConfirmedAt = new Date();

    const deviceUserId = (dto.deviceUserId?.trim() || student.studentNumber).trim();

    try {
      const enrollment = await this.prisma.biometricEnrollment.upsert({
        where: {
          deviceId_studentId: { deviceId: device.id, studentId: student.id },
        },
        update: {
          deviceUserId,
          status: BiometricEnrollmentStatus.ACTIVE,
          consentConfirmedAt,
          consentConfirmedBy,
          consentReference,
          retentionUntil,
          ...(dto.fingerprintCount !== undefined
            ? { fingerprintCount: dto.fingerprintCount }
            : {}),
        },
        create: {
          schoolId,
          deviceId: device.id,
          studentId: student.id,
          deviceUserId,
          fingerprintCount: dto.fingerprintCount ?? 1,
          status: BiometricEnrollmentStatus.ACTIVE,
          consentConfirmedAt,
          consentConfirmedBy,
          consentReference,
          retentionUntil,
        },
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              studentNumber: true,
              photoUrl: true, photoAssetId: true,
            },
          },
        },
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'BIOMETRIC_STUDENT_ENROLLED',
        module: 'ATTENDANCE',
        resourceId: enrollment.id,
        metadata: {
          deviceId,
          studentId: student.id,
          deviceUserId,
          consentReference,
          consentConfirmedBy,
          retentionUntil: retentionUntil.toISOString(),
        },
      });

      return enrollment;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'That device user ID is already assigned to another student on this device.',
        );
      }
      throw error;
    }
  }

  async removeEnrollment(schoolId: string, enrollmentId: string, actorId: string) {
    const enrollment = await this.prisma.biometricEnrollment.findFirst({
      where: { id: enrollmentId, schoolId },
    });
    if (!enrollment) throw new NotFoundException('Biometric enrollment not found');

    await this.prisma.biometricEnrollment.delete({ where: { id: enrollmentId } });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'BIOMETRIC_STUDENT_UNENROLLED',
      module: 'ATTENDANCE',
      resourceId: enrollmentId,
      metadata: { deviceId: enrollment.deviceId, studentId: enrollment.studentId },
    });

    return { deleted: true };
  }

  async listPunches(
    schoolId: string,
    filters: { deviceId?: string; status?: string; studentId?: string; take?: string },
  ) {
    const take = Math.min(200, Math.max(1, Number(filters.take) || 50));
    return this.prisma.biometricPunch.findMany({
      where: {
        schoolId,
        deviceId: filters.deviceId?.trim() || undefined,
        studentId: filters.studentId?.trim() || undefined,
        status: Object.values(BiometricPunchStatus).includes(
          String(filters.status ?? '').toUpperCase() as BiometricPunchStatus,
        )
          ? (String(filters.status).toUpperCase() as BiometricPunchStatus)
          : undefined,
      },
      include: {
        device: { select: { id: true, name: true, location: true, serialNumber: true } },
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            studentNumber: true,
            photoUrl: true, photoAssetId: true,
          },
        },
      },
      orderBy: { punchedAt: 'desc' },
      take,
    });
  }

  async retryPunch(schoolId: string, punchId: string, actor: { id: string }) {
    const punch = await this.prisma.biometricPunch.findFirst({
      where: { id: punchId, schoolId },
      include: { device: true },
    });
    if (!punch) throw new NotFoundException('Device event not found');
    if (!punch.device) {
      throw new BadRequestException('This device event has no registered device to retry with.');
    }

    const raw =
      punch.rawPayload && typeof punch.rawPayload === 'object' && !Array.isArray(punch.rawPayload)
        ? (punch.rawPayload as Record<string, any>)
        : {};
    const input: DevicePunchInput = {
      ...raw,
      deviceUserId: punch.deviceUserId,
      punchedAt: punch.punchedAt,
      direction: raw.direction ?? raw.status ?? punch.direction ?? 'AUTO',
      verifyType: raw.verifyType ?? punch.verifyType ?? undefined,
    };

    const summary = await this.ingest(
      punch.device as any,
      [input],
      { transport: 'retry' },
      punch.id,
    );
    const result = summary.results[0];

    await this.audit
      .log({
        userId: actor.id,
        schoolId,
        action: 'BIOMETRIC_PUNCH_RETRIED',
        module: 'ATTENDANCE',
        resourceId: punchId,
        metadata: { status: result?.status, message: result?.message },
      })
      .catch(() => undefined);

    return {
      punchId,
      status: result?.status ?? 'FAILED',
      message: result?.message,
      result,
      summary,
    };
  }

  async retryFailedPunches(schoolId: string, actor: { id: string }) {
    const punches = await this.prisma.biometricPunch.findMany({
      where: {
        schoolId,
        status: { in: [BiometricPunchStatus.UNMATCHED, BiometricPunchStatus.FAILED] },
      },
      orderBy: { punchedAt: 'asc' },
      take: 100,
      select: { id: true },
    });

    const results: Array<{ punchId: string; status: string; message?: string }> = [];
    for (const punch of punches) {
      try {
        const outcome = await this.retryPunch(schoolId, punch.id, actor);
        results.push({
          punchId: outcome.punchId,
          status: outcome.status,
          message: outcome.message,
        });
      } catch (error: any) {
        results.push({
          punchId: punch.id,
          status: 'FAILED',
          message: error?.message || 'Retry failed',
        });
      }
    }

    return {
      attempted: results.length,
      processed: results.filter((entry) => entry.status === 'PROCESSED').length,
      unmatched: results.filter((entry) => entry.status === 'UNMATCHED').length,
      ignored: results.filter((entry) => entry.status === 'IGNORED').length,
      failed: results.filter((entry) => entry.status === 'FAILED').length,
      results,
    };
  }

  async listSyncLogs(
    schoolId: string,
    filters: { deviceId?: string; status?: string; event?: string; take?: string },
  ) {
    const delegate = (this.prisma as any).biometricSyncLog;
    if (!delegate?.findMany) return [];
    const take = Math.min(200, Math.max(1, Number(filters.take) || 50));
    return delegate.findMany({
      where: {
        schoolId,
        deviceId: filters.deviceId?.trim() || undefined,
        status: filters.status?.trim() ? filters.status.trim().toUpperCase() : undefined,
        event: filters.event?.trim() ? filters.event.trim().toUpperCase() : undefined,
      },
      include: {
        device: { select: { id: true, name: true, serialNumber: true, location: true } },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  async purgeExpiredBiometricData(schoolId: string, actor: { id: string }) {
    const policy = await this.getSchoolPolicy(schoolId);
    const cutoff = new Date(Date.now() - policy.retentionDays * 24 * 60 * 60 * 1000);
    const now = new Date();

    const [punches, logs, enrollments] = await Promise.all([
      this.prisma.biometricPunch.deleteMany({
        where: { schoolId, punchedAt: { lt: cutoff } },
      }),
      (this.prisma as any).biometricSyncLog?.deleteMany
        ? (this.prisma as any).biometricSyncLog
            .deleteMany({ where: { schoolId, createdAt: { lt: cutoff } } })
            .catch(() => ({ count: 0 }))
        : Promise.resolve({ count: 0 }),
      this.prisma.biometricEnrollment.deleteMany({
        where: { schoolId, retentionUntil: { lt: now } },
      }),
    ]);

    const summary = {
      retentionDays: policy.retentionDays,
      cutoff: cutoff.toISOString(),
      deletedPunches: punches.count,
      deletedSyncLogs: logs.count,
      deletedEnrollments: enrollments.count,
    };

    await this.audit
      .log({
        userId: actor.id,
        schoolId,
        action: 'BIOMETRIC_DATA_PURGED',
        module: 'ATTENDANCE',
        resourceId: schoolId,
        metadata: summary,
      })
      .catch(() => undefined);

    return summary;
  }

  /**
   * Marks every actively enrolled student without a record as ABSENT for the
   * day. Safe to re-run; existing manual and biometric records are untouched.
   */
  async finalizeDay(
    schoolId: string,
    dto: FinalizeAttendanceDayDto,
    actor: { id: string; roles?: string[] },
  ) {
    const policy = await this.getSchoolPolicy(schoolId);
    const sessionDate = dto.date
      ? parseDateKey(dto.date, policy.timezone)
      : schoolDateOnly(new Date(), policy.timezone);
    // Session dates are stored as UTC midnight, so read them back as UTC rather
    // than converting again and shifting the day for negative-offset schools.
    const dateKey = sessionDate.toISOString().slice(0, 10);

    const academicYearId = dto.academicYearId?.trim() || policy.academicYearId;
    if (!academicYearId) {
      throw new BadRequestException(
        'No active academic year. Create and activate an academic year first.',
      );
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        schoolId,
        academicYearId,
        status: EnrollmentStatus.ACTIVE,
        ...(dto.classId?.trim() ? { classId: dto.classId.trim() } : {}),
        ...(dto.sectionId?.trim() ? { sectionId: dto.sectionId.trim() } : {}),
      },
      select: {
        id: true,
        studentId: true,
        classId: true,
        sectionId: true,
        termId: true,
        academicYearId: true,
      },
    });

    const groups = new Map<
      string,
      {
        classId: string;
        sectionId: string | null;
        termId: string | null;
        academicYearId: string;
        enrollments: typeof enrollments;
      }
    >();

    for (const enrollment of enrollments) {
      const key = `${enrollment.classId}::${enrollment.sectionId ?? ''}`;
      const group = groups.get(key) ?? {
        classId: enrollment.classId,
        sectionId: enrollment.sectionId,
        termId: enrollment.termId,
        academicYearId: enrollment.academicYearId,
        enrollments: [],
      };
      group.enrollments.push(enrollment);
      groups.set(key, group);
    }

    let created = 0;
    let alreadyRecorded = 0;
    let lockedSessions = 0;

    for (const group of groups.values()) {
      const session = await this.findOrCreateDailySession(
        schoolId,
        {
          classId: group.classId,
          sectionId: group.sectionId,
          academicYearId: group.academicYearId,
          termId: group.termId,
        },
        sessionDate,
        policy,
      );

      if (
        session.status === AttendanceSessionStatus.LOCKED ||
        session.status === AttendanceSessionStatus.CANCELLED
      ) {
        lockedSessions += 1;
        continue;
      }

      // Check the whole school day, not just this session: if a teacher
      // already recorded the student in another session today, do not create a
      // second automatic ABSENT entry for the same student and day.
      const recorded = await this.prisma.studentAttendance.findMany({
        where: {
          schoolId,
          studentId: { in: group.enrollments.map((row) => row.studentId) },
          session: { schoolId, date: sessionDate },
        },
        select: { studentId: true },
      });
      const recordedIds = new Set(recorded.map((row) => row.studentId));
      const missing = group.enrollments.filter((row) => !recordedIds.has(row.studentId));
      alreadyRecorded += group.enrollments.length - missing.length;

      if (missing.length) {
        const result = await this.prisma.studentAttendance.createMany({
          data: missing.map((row) => ({
            schoolId,
            attendanceSessionId: session.id,
            studentId: row.studentId,
            enrollmentId: row.id,
            status: AttendanceStatus.ABSENT,
            source: AttendanceSource.SYSTEM,
            markedBy: actor.id || null,
            markedAt: new Date(),
            remarks: 'Marked absent after the attendance cutoff.',
          })),
          skipDuplicates: true,
        });
        created += result.count;
        const createdRows = await this.prisma.studentAttendance
          .findMany({
            where: {
              attendanceSessionId: session.id,
              studentId: { in: missing.map((row) => row.studentId) },
              source: AttendanceSource.SYSTEM,
            },
            select: { id: true, studentId: true },
          })
          .catch(() => []);
        for (const row of createdRows) {
          await this.writeHistory({
            schoolId,
            attendanceId: row.id,
            sessionId: session.id,
            studentId: row.studentId,
            action: 'AUTO_ABSENT',
            source: AttendanceSource.SYSTEM,
            reason: 'Marked absent after the attendance cutoff.',
            after: { status: AttendanceStatus.ABSENT, source: AttendanceSource.SYSTEM },
          });
          await this.notifications?.notifyAttendanceEvent(schoolId, row.id, 'ABSENT', {
            actorId: actor.id && actor.id !== 'system' ? actor.id : undefined,
            source: 'SYSTEM',
          });
        }
      }
    }

    await this.audit.log({
      userId: actor.id,
      schoolId,
      action: 'ATTENDANCE_DAY_FINALIZED',
      module: 'ATTENDANCE',
      metadata: {
        date: dateKey,
        classes: groups.size,
        created,
        alreadyRecorded,
        lockedSessions,
      },
    });

    this.gateway.broadcastToSchool(schoolId, 'ATTENDANCE_UPDATED', {
      date: dateKey,
      source: 'FINALIZE',
    });

    return {
      date: dateKey,
      classes: groups.size,
      absentCreated: created,
      alreadyRecorded,
      lockedSessions,
    };
  }
}
