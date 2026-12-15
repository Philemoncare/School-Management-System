import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ATTENDANCE_REASON_OPTIONS } from './attendance-reasons';

export interface AttendancePolicy {
  timezone: string;
  openingTime: string;
  startTime: string;
  closingTime: string;
  deadlineTime: string;
  lateGraceMinutes: number;
  requireClockIn: boolean;
  requireClockOut: boolean;
  requireBiometricClockOut: boolean;
  autoAbsentEnabled: boolean;
  teacherCanCorrectBiometric: boolean;
  notifyGuardians: boolean;
  notifyOnAbsent: boolean;
  notifyOnLate: boolean;
  notifyOnClockIn: boolean;
  notifyOnClockOut: boolean;
  notifyOnCorrection: boolean;
  notifyOnExcused: boolean;
  requireReason: boolean;
  notifyInApp: boolean;
  notifySms: boolean;
  notifyEmail: boolean;
  notifyMode: 'IMMEDIATE' | 'BATCHED';
  notifyBatchTime: string;
  notifyLanguage: string;
  notifyMultipleGuardians: boolean;
  biometricDataRetentionDays: number;
  academicYearId: string | null;
  reasonOptions: typeof ATTENDANCE_REASON_OPTIONS;
}

export const SUPPORTED_NOTIFICATION_LANGUAGES = ['en', 'fr', 'es'] as const;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function optionalBoolean(value: any): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (text === 'true' || text === '1') return true;
    if (text === 'false' || text === '0') return false;
  }
  if (typeof value === 'number') return value !== 0;
  return undefined;
}

function timeValue(value: any, label: string): string | undefined {
  if (value === undefined) return undefined;
  const text = String(value ?? '').trim();
  if (!TIME_PATTERN.test(text)) {
    throw new BadRequestException(`${label} must be a 24-hour clock value, e.g. 07:30.`);
  }
  return text;
}

@Injectable()
export class AttendancePolicyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getPolicy(schoolId: string): Promise<AttendancePolicy> {
    const school = await this.prisma.school.findFirst({
      where: { id: schoolId },
      select: {
        timezone: true,
        attendanceStartTime: true,
        attendanceLateGraceMinutes: true,
        attendanceOpeningTime: true,
        attendanceClosingTime: true,
        attendanceDeadlineTime: true,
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
        attendanceNotifyInApp: true,
        attendanceNotifyOnClockIn: true,
        attendanceNotifyOnClockOut: true,
        attendanceNotifyOnCorrection: true,
        attendanceNotifyOnExcused: true,
        attendanceRequireReason: true,
        attendanceNotifyMode: true,
        attendanceNotifyBatchTime: true,
        attendanceNotifyLanguage: true,
        attendanceNotifyMultipleGuardians: true,
        biometricDataRetentionDays: true,
      },
    });
    if (!school) throw new NotFoundException('School not found');

    const year =
      (await this.prisma.academicYear.findFirst({
        where: { schoolId, isCurrent: true },
        orderBy: { startDate: 'desc' },
        select: { id: true },
      })) ??
      (await this.prisma.academicYear.findFirst({
        where: { schoolId, status: 'ACTIVE' },
        orderBy: { startDate: 'desc' },
        select: { id: true },
      }));

    return {
      timezone: school.timezone || 'UTC',
      openingTime: school.attendanceOpeningTime || '07:00',
      startTime: school.attendanceStartTime || '07:30',
      closingTime: school.attendanceClosingTime || '15:00',
      deadlineTime: school.attendanceDeadlineTime || '10:00',
      lateGraceMinutes: school.attendanceLateGraceMinutes ?? 15,
      requireClockIn: school.attendanceRequireClockIn ?? true,
      requireClockOut: school.attendanceRequireClockOut ?? false,
      requireBiometricClockOut: school.attendanceRequireBiometricClockOut ?? false,
      autoAbsentEnabled: school.attendanceAutoAbsentEnabled ?? false,
      teacherCanCorrectBiometric: school.attendanceTeacherCanCorrectBiometric ?? false,
      notifyGuardians: school.attendanceNotifyGuardians ?? true,
      notifyOnAbsent: school.attendanceNotifyOnAbsent ?? true,
      notifyOnLate: school.attendanceNotifyOnLate ?? false,
      notifyOnClockIn: school.attendanceNotifyOnClockIn ?? true,
      notifyOnClockOut: school.attendanceNotifyOnClockOut ?? false,
      notifyOnCorrection: school.attendanceNotifyOnCorrection ?? true,
      notifyOnExcused: school.attendanceNotifyOnExcused ?? false,
      requireReason: school.attendanceRequireReason ?? false,
      notifyInApp: school.attendanceNotifyInApp ?? true,
      notifySms: school.attendanceNotifySms ?? true,
      notifyEmail: school.attendanceNotifyEmail ?? false,
      notifyMode:
        String(school.attendanceNotifyMode || 'IMMEDIATE').toUpperCase() === 'BATCHED'
          ? 'BATCHED'
          : 'IMMEDIATE',
      notifyBatchTime: school.attendanceNotifyBatchTime || '16:00',
      notifyLanguage: String(school.attendanceNotifyLanguage || 'en').toLowerCase(),
      notifyMultipleGuardians: school.attendanceNotifyMultipleGuardians ?? true,
      biometricDataRetentionDays: school.biometricDataRetentionDays ?? 365,
      academicYearId: year?.id ?? null,
      reasonOptions: ATTENDANCE_REASON_OPTIONS,
    };
  }

  async updatePolicy(schoolId: string, body: any, actorId?: string) {
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('Attendance settings payload is required.');
    }

    const startTime = timeValue(body.startTime ?? body.attendanceStartTime, 'Attendance start time');
    const openingTime = timeValue(body.openingTime ?? body.attendanceOpeningTime, 'Opening time');
    const closingTime = timeValue(body.closingTime ?? body.attendanceClosingTime, 'Closing time');
    const deadlineTime = timeValue(body.deadlineTime ?? body.attendanceDeadlineTime, 'Deadline time');

    const graceful = body.lateGraceMinutes ?? body.attendanceLateGraceMinutes;
    const lateGraceMinutes =
      graceful === undefined
        ? undefined
        : Math.min(180, Math.max(0, Math.round(Number(graceful) || 0)));
    if (graceful !== undefined && !Number.isFinite(Number(graceful))) {
      throw new BadRequestException('Late grace minutes must be a number between 0 and 180.');
    }

    const retentionRaw = body.biometricDataRetentionDays ?? body.biometricRetentionDays;
    const biometricDataRetentionDays =
      retentionRaw === undefined
        ? undefined
        : Math.min(3650, Math.max(30, Math.round(Number(retentionRaw) || 365)));

    const batchTime =
      body.notifyBatchTime === undefined
        ? undefined
        : timeValue(body.notifyBatchTime, 'Notification batch time');
    const modeRaw = body.notifyMode;
    let notifyMode: 'IMMEDIATE' | 'BATCHED' | undefined;
    if (modeRaw !== undefined) {
      const value = String(modeRaw).trim().toUpperCase();
      if (!['IMMEDIATE', 'BATCHED'].includes(value)) {
        throw new BadRequestException('Notification mode must be IMMEDIATE or BATCHED.');
      }
      notifyMode = value as 'IMMEDIATE' | 'BATCHED';
    }
    let notifyLanguage: string | undefined;
    if (body.notifyLanguage !== undefined) {
      const value = String(body.notifyLanguage).trim().toLowerCase().slice(0, 5);
      if (!SUPPORTED_NOTIFICATION_LANGUAGES.includes(value as any)) {
        throw new BadRequestException(
          `Notification language must be one of: ${SUPPORTED_NOTIFICATION_LANGUAGES.join(', ')}.`,
        );
      }
      notifyLanguage = value;
    }

    const bool = (camel: string, snake: string) =>
      optionalBoolean(body[camel] !== undefined ? body[camel] : body[snake]);

    const data = {
      ...(startTime !== undefined ? { attendanceStartTime: startTime } : {}),
      ...(openingTime !== undefined ? { attendanceOpeningTime: openingTime } : {}),
      ...(closingTime !== undefined ? { attendanceClosingTime: closingTime } : {}),
      ...(deadlineTime !== undefined ? { attendanceDeadlineTime: deadlineTime } : {}),
      ...(lateGraceMinutes !== undefined ? { attendanceLateGraceMinutes: lateGraceMinutes } : {}),
      ...(biometricDataRetentionDays !== undefined ? { biometricDataRetentionDays } : {}),
      ...(bool('requireClockIn', 'attendanceRequireClockIn') !== undefined
        ? { attendanceRequireClockIn: bool('requireClockIn', 'attendanceRequireClockIn') }
        : {}),
      ...(bool('requireClockOut', 'attendanceRequireClockOut') !== undefined
        ? { attendanceRequireClockOut: bool('requireClockOut', 'attendanceRequireClockOut') }
        : {}),
      ...(bool('requireBiometricClockOut', 'attendanceRequireBiometricClockOut') !== undefined
        ? {
            attendanceRequireBiometricClockOut: bool(
              'requireBiometricClockOut',
              'attendanceRequireBiometricClockOut',
            ),
          }
        : {}),
      ...(bool('autoAbsentEnabled', 'attendanceAutoAbsentEnabled') !== undefined
        ? { attendanceAutoAbsentEnabled: bool('autoAbsentEnabled', 'attendanceAutoAbsentEnabled') }
        : {}),
      ...(bool('teacherCanCorrectBiometric', 'attendanceTeacherCanCorrectBiometric') !== undefined
        ? {
            attendanceTeacherCanCorrectBiometric: bool(
              'teacherCanCorrectBiometric',
              'attendanceTeacherCanCorrectBiometric',
            ),
          }
        : {}),
      ...(bool('notifyGuardians', 'attendanceNotifyGuardians') !== undefined
        ? { attendanceNotifyGuardians: bool('notifyGuardians', 'attendanceNotifyGuardians') }
        : {}),
      ...(bool('notifyOnAbsent', 'attendanceNotifyOnAbsent') !== undefined
        ? { attendanceNotifyOnAbsent: bool('notifyOnAbsent', 'attendanceNotifyOnAbsent') }
        : {}),
      ...(bool('notifyOnLate', 'attendanceNotifyOnLate') !== undefined
        ? { attendanceNotifyOnLate: bool('notifyOnLate', 'attendanceNotifyOnLate') }
        : {}),
      ...(bool('notifySms', 'attendanceNotifySms') !== undefined
        ? { attendanceNotifySms: bool('notifySms', 'attendanceNotifySms') }
        : {}),
      ...(bool('notifyEmail', 'attendanceNotifyEmail') !== undefined
        ? { attendanceNotifyEmail: bool('notifyEmail', 'attendanceNotifyEmail') }
        : {}),
      ...(bool('notifyInApp', 'attendanceNotifyInApp') !== undefined
        ? { attendanceNotifyInApp: bool('notifyInApp', 'attendanceNotifyInApp') }
        : {}),
      ...(bool('notifyOnClockIn', 'attendanceNotifyOnClockIn') !== undefined
        ? { attendanceNotifyOnClockIn: bool('notifyOnClockIn', 'attendanceNotifyOnClockIn') }
        : {}),
      ...(bool('notifyOnClockOut', 'attendanceNotifyOnClockOut') !== undefined
        ? { attendanceNotifyOnClockOut: bool('notifyOnClockOut', 'attendanceNotifyOnClockOut') }
        : {}),
      ...(bool('notifyOnCorrection', 'attendanceNotifyOnCorrection') !== undefined
        ? {
            attendanceNotifyOnCorrection: bool(
              'notifyOnCorrection',
              'attendanceNotifyOnCorrection',
            ),
          }
        : {}),
      ...(bool('notifyOnExcused', 'attendanceNotifyOnExcused') !== undefined
        ? {
            attendanceNotifyOnExcused: bool('notifyOnExcused', 'attendanceNotifyOnExcused'),
          }
        : {}),
      ...(bool('requireReason', 'attendanceRequireReason') !== undefined
        ? { attendanceRequireReason: bool('requireReason', 'attendanceRequireReason') }
        : {}),
      ...(bool('notifyMultipleGuardians', 'attendanceNotifyMultipleGuardians') !== undefined
        ? {
            attendanceNotifyMultipleGuardians: bool(
              'notifyMultipleGuardians',
              'attendanceNotifyMultipleGuardians',
            ),
          }
        : {}),
      ...(notifyMode !== undefined ? { attendanceNotifyMode: notifyMode } : {}),
      ...(batchTime !== undefined ? { attendanceNotifyBatchTime: batchTime } : {}),
      ...(notifyLanguage !== undefined ? { attendanceNotifyLanguage: notifyLanguage } : {}),
    };

    if (Object.keys(data).length) {
      await this.prisma.school.update({ where: { id: schoolId }, data });
      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'ATTENDANCE_SETTINGS_UPDATED',
        module: 'ATTENDANCE',
        resourceId: schoolId,
        metadata: data,
      });
    }

    return this.getPolicy(schoolId);
  }
}
