import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
  AttendanceStatus,
  CommunicationChannel,
  DeliveryStatus,
  NotificationPriority,
  NotificationStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TeacherAccessService } from '../common/access/teacher-access.service';
import { GuardianDeliveryService } from '../communication/guardian-delivery.service';
import { toMsisdn, resolveArkeselConfig } from '../common/utils/sms-gateway';
import { smsSegmentCount } from '../common/utils/sms-segments';
import { isQueueReady } from '../redis/redis-connection';
import {
  AttendancePolicy,
  AttendancePolicyService,
  SUPPORTED_NOTIFICATION_LANGUAGES,
} from './attendance-policy.service';
import { parseDateKey, schoolDateKey } from './biometric.utils';

export type AttendanceNotificationEvent =
  | 'CLOCK_IN'
  | 'LATE'
  | 'ABSENT'
  | 'EXCUSED'
  | 'CLOCK_OUT'
  | 'CORRECTED'
  | 'REPEATED_ABSENCE';

export const ATTENDANCE_NOTIFICATION_EVENTS: AttendanceNotificationEvent[] = [
  'CLOCK_IN',
  'LATE',
  'ABSENT',
  'EXCUSED',
  'CLOCK_OUT',
  'CORRECTED',
  'REPEATED_ABSENCE',
];

export const ATTENDANCE_TEMPLATE_TYPES: Record<AttendanceNotificationEvent, string> = {
  CLOCK_IN: 'STUDENT_CLOCK_IN',
  LATE: 'STUDENT_LATE',
  ABSENT: 'STUDENT_ABSENT',
  EXCUSED: 'STUDENT_EXCUSED',
  CLOCK_OUT: 'STUDENT_CLOCK_OUT',
  CORRECTED: 'ATTENDANCE_CORRECTED',
  REPEATED_ABSENCE: 'STUDENT_REPEATED_ABSENCE',
};

export const REPEATED_ABSENCE_WINDOW_DAYS = 30;
export const REPEATED_ABSENCE_THRESHOLD = 3;

const ALERT_AUDIENCE = 'ATTENDANCE_ALERT';
const ALERT_CHANNELS = [
  CommunicationChannel.SMS,
  CommunicationChannel.EMAIL,
  CommunicationChannel.IN_APP,
] as const;
type AlertChannel = (typeof ALERT_CHANNELS)[number];

const PERMANENT_ERROR_CODES = new Set([
  'INVALID_PHONE_NUMBER',
  'INVALID_EMAIL',
  'MISSING_PHONE',
  'MISSING_EMAIL',
  'MISSING_RECIPIENT_ADDRESS',
  'NO_PORTAL_ACCOUNT',
  'UNSUBSCRIBED',
]);
const MAX_MANUAL_RETRY_ATTEMPTS = 5;

type LocalizedTemplates = Record<
  string,
  Record<AttendanceNotificationEvent, { subject: string; body: string }>
>;

const DEFAULT_TEMPLATES: LocalizedTemplates = {
  en: {
    CLOCK_IN: {
      subject: 'Attendance update: {{student_name}} is present',
      body: 'Dear Parent/Guardian, your child {{student_name}} has been marked present at {{school_name}} on {{date}} at {{time}}. Thank you.',
    },
    LATE: {
      subject: 'Late arrival: {{student_name}}',
      body: 'Hello {{guardian_name}}, {{student_name}} arrived late at {{school_name}} on {{date}} at {{time}} ({{minutes_late}} minutes late).',
    },
    ABSENT: {
      subject: 'Absence notice: {{student_name}}',
      body: 'Hello {{guardian_name}}, {{student_name}} was marked absent at {{school_name}} on {{date}}.',
    },
    EXCUSED: {
      subject: 'Attendance update: {{student_name}} is excused',
      body: 'Hello {{guardian_name}}, {{student_name}} was marked excused at {{school_name}} on {{date}}. Reason: {{reason}}.',
    },
    CLOCK_OUT: {
      subject: 'Attendance update: {{student_name}} clocked out',
      body: 'Hello {{guardian_name}}, {{student_name}} clocked out from {{school_name}} on {{date}} at {{time}}.',
    },
    CORRECTED: {
      subject: 'Attendance corrected: {{student_name}}',
      body: 'Hello {{guardian_name}}, the attendance record for {{student_name}} at {{school_name}} on {{date}} was corrected to {{status}}.',
    },
    REPEATED_ABSENCE: {
      subject: 'Attendance concern: repeated absences for {{student_name}}',
      body: 'Hello {{guardian_name}}, {{student_name}} has {{recent_absences}} recorded absence days at {{school_name}} in the last 30 days. Please contact the school so we can support regular attendance.',
    },
  },
  fr: {
    CLOCK_IN: {
      subject: 'Présence : {{student_name}} est arrivé',
      body: 'Bonjour {{guardian_name}}, {{student_name}} a pointé à {{school_name}} le {{date}} à {{time}}.',
    },
    LATE: {
      subject: 'Retard : {{student_name}}',
      body: 'Bonjour {{guardian_name}}, {{student_name}} est arrivé en retard à {{school_name}} le {{date}} à {{time}} ({{minutes_late}} minutes de retard).',
    },
    ABSENT: {
      subject: 'Absence : {{student_name}}',
      body: 'Bonjour {{guardian_name}}, {{student_name}} a été marqué absent à {{school_name}} le {{date}}.',
    },
    EXCUSED: {
      subject: 'Présence : {{student_name}} est excusé',
      body: 'Bonjour {{guardian_name}}, {{student_name}} a été marqué excusé à {{school_name}} le {{date}}. Motif : {{reason}}.',
    },
    CLOCK_OUT: {
      subject: 'Présence : {{student_name}} est sorti',
      body: 'Bonjour {{guardian_name}}, {{student_name}} a quitté {{school_name}} le {{date}} à {{time}}.',
    },
    CORRECTED: {
      subject: 'Présence corrigée : {{student_name}}',
      body: 'Bonjour {{guardian_name}}, la présence de {{student_name}} à {{school_name}} le {{date}} a été corrigée en {{status}}.',
    },
    REPEATED_ABSENCE: {
      subject: 'Préoccupation : absences répétées de {{student_name}}',
      body: 'Bonjour {{guardian_name}}, {{student_name}} compte {{recent_absences}} jours d’absence enregistrés à {{school_name}} au cours des 30 derniers jours. Merci de contacter l’école pour favoriser une présence régulière.',
    },
  },
  es: {
    CLOCK_IN: {
      subject: 'Asistencia: {{student_name}} registró entrada',
      body: 'Hola {{guardian_name}}, {{student_name}} registró entrada en {{school_name}} el {{date}} a las {{time}}.',
    },
    LATE: {
      subject: 'Llegada tarde: {{student_name}}',
      body: 'Hola {{guardian_name}}, {{student_name}} llegó tarde a {{school_name}} el {{date}} a las {{time}} ({{minutes_late}} minutos tarde).',
    },
    ABSENT: {
      subject: 'Ausencia: {{student_name}}',
      body: 'Hola {{guardian_name}}, {{student_name}} fue marcado ausente en {{school_name}} el {{date}}.',
    },
    EXCUSED: {
      subject: 'Asistencia: {{student_name}} está excusado',
      body: 'Hola {{guardian_name}}, {{student_name}} fue marcado excusado en {{school_name}} el {{date}}. Motivo: {{reason}}.',
    },
    CLOCK_OUT: {
      subject: 'Asistencia: {{student_name}} registró salida',
      body: 'Hola {{guardian_name}}, {{student_name}} registró salida de {{school_name}} el {{date}} a las {{time}}.',
    },
    CORRECTED: {
      subject: 'Asistencia corregida: {{student_name}}',
      body: 'Hola {{guardian_name}}, el registro de asistencia de {{student_name}} en {{school_name}} el {{date}} se corrigió a {{status}}.',
    },
    REPEATED_ABSENCE: {
      subject: 'Aviso de asistencia: ausencias repetidas de {{student_name}}',
      body: 'Hola {{guardian_name}}, {{student_name}} tiene {{recent_absences}} días de ausencia registrados en {{school_name}} en los últimos 30 días. Por favor contacte a la escuela para apoyar la asistencia regular.',
    },
  },
};

function render(template: string, variables: Record<string, string>) {
  return String(template || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) =>
    variables[key] !== undefined ? variables[key] : '',
  );
}

function localTime(now: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone || 'UTC',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
  };
}

function nextBatchAt(now: Date, timezone: string, batchTime: string) {
  const [hour, minute] = String(batchTime || '16:00')
    .split(':')
    .map((value) => Number(value));
  const local = localTime(now, timezone);
  const nowMinutes = local.hour * 60 + local.minute;
  const targetMinutes = (Number.isFinite(hour) ? hour : 16) * 60 + (Number.isFinite(minute) ? minute : 0);
  let diff = targetMinutes - nowMinutes;
  if (diff <= 0) diff += 24 * 60;
  return new Date(now.getTime() + diff * 60_000);
}

function eventEnabled(policy: AttendancePolicy, event: AttendanceNotificationEvent) {
  if (!policy.notifyGuardians) return false;
  if (event === 'CLOCK_IN') return policy.notifyOnClockIn;
  if (event === 'LATE') return policy.notifyOnLate;
  if (event === 'ABSENT') return policy.notifyOnAbsent;
  if (event === 'EXCUSED') return policy.notifyOnExcused;
  if (event === 'CLOCK_OUT') return policy.notifyOnClockOut;
  if (event === 'CORRECTED') return policy.notifyOnCorrection;
  if (event === 'REPEATED_ABSENCE') return policy.notifyOnAbsent;
  return false;
}

function eventPriority(event: AttendanceNotificationEvent) {
  if (event === 'ABSENT' || event === 'REPEATED_ABSENCE') return NotificationPriority.HIGH;
  if (event === 'LATE' || event === 'CLOCK_OUT') return NotificationPriority.NORMAL;
  return NotificationPriority.NORMAL;
}

function normalizeEmail(value?: string | null) {
  const email = String(value ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export interface AttendanceNotificationOptions {
  actorId?: string;
  correctionKey?: string;
  source?: string;
  extraVariables?: Record<string, string>;
}

@Injectable()
export class AttendanceNotificationService {
  private readonly logger = new Logger(AttendanceNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: TeacherAccessService,
    private readonly policyService: AttendancePolicyService,
    private readonly delivery: GuardianDeliveryService,
    @InjectQueue('notifications') private readonly notificationQueue: Queue,
  ) {}

  /** Entry point used by manual roll call, biometrics and day finalization. */
  async notifyAttendanceEvent(
    schoolId: string,
    attendanceId: string,
    event: AttendanceNotificationEvent,
    options: AttendanceNotificationOptions = {},
  ) {
    try {
      const result = await this.notifyAttendanceEventUnsafe(schoolId, attendanceId, event, options);
      if (event === 'ABSENT') {
        await this.notifyRepeatedAbsenceUnsafe(schoolId, attendanceId, options);
      }
      return result;
    } catch (error: any) {
      // Notification failure must never fail the attendance write that triggered it.
      this.logger.warn(
        `Attendance notification (${event}) for record ${attendanceId} failed: ${error?.message ?? error}`,
      );
      await this.logAudit(schoolId, options.actorId, 'ATTENDANCE_NOTIFICATION_FAILED', attendanceId, {
        event,
        reason: error?.message ?? String(error),
      });
      return { created: 0, duplicates: 0, failed: 0, scheduled: 0 };
    }
  }

  private async notifyAttendanceEventUnsafe(
    schoolId: string,
    attendanceId: string,
    event: AttendanceNotificationEvent,
    options: AttendanceNotificationOptions,
  ) {
    const policy = await this.policyService.getPolicy(schoolId);
    if (!eventEnabled(policy, event)) {
      await this.logAudit(schoolId, options.actorId, 'ATTENDANCE_NOTIFICATION_SKIPPED', attendanceId, {
        event,
        reason: 'disabled_by_school_policy',
      });
      return { created: 0, duplicates: 0, failed: 0, skipped: 1, scheduled: 0 };
    }

    const record = await this.prisma.studentAttendance.findFirst({
      where: { id: attendanceId, schoolId },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            studentNumber: true,
            guardians: {
              include: {
                guardian: {
                  include: {
                    user: {
                      select: {
                        id: true,
                        phone: true,
                        email: true,
                        notificationPrefs: true,
                      },
                    },
                  },
                },
              },
              orderBy: [{ isPrimary: 'desc' }, { relation: 'asc' }],
            },
          },
        },
        session: {
          include: {
            class: { select: { name: true } },
            section: { select: { name: true } },
          },
        },
      },
    });
    if (!record) return { created: 0, duplicates: 0, failed: 0, skipped: 1, scheduled: 0 };

    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { name: true, timezone: true },
    });
    const authorId = await this.resolveAuthorId(schoolId, options.actorId);
    if (!authorId) {
      this.logger.warn(`No school user available as author for attendance alert ${attendanceId}`);
      return { created: 0, duplicates: 0, failed: 0, skipped: 1, scheduled: 0 };
    }

    let guardianLinks = record.student.guardians.filter((link) => link.guardian);
    if (!policy.notifyMultipleGuardians && guardianLinks.length > 1) {
      const primary = guardianLinks.find((link) => link.isPrimary) ?? guardianLinks[0];
      guardianLinks = [primary];
    }

    const channels: AlertChannel[] = [];
    if (policy.notifyInApp) channels.push(CommunicationChannel.IN_APP);
    if (policy.notifySms) channels.push(CommunicationChannel.SMS);
    if (policy.notifyEmail) channels.push(CommunicationChannel.EMAIL);
    if (channels.length === 0 || guardianLinks.length === 0) {
      await this.logAudit(schoolId, options.actorId, 'ATTENDANCE_NOTIFICATION_SKIPPED', attendanceId, {
        event,
        reason: channels.length === 0 ? 'no_channels_enabled' : 'no_linked_guardians',
      });
      return { created: 0, duplicates: 0, failed: 0, skipped: 1, scheduled: 0 };
    }

    const studentName = `${record.student.firstName} ${record.student.lastName}`.trim();
    const className = [record.session.class?.name, record.session.section?.name]
      .filter(Boolean)
      .join(' ');
    const dateKey = schoolDateKey(new Date(record.session.date), school?.timezone || policy.timezone);
    const scheduledFor =
      policy.notifyMode === 'BATCHED'
        ? nextBatchAt(new Date(), policy.timezone, policy.notifyBatchTime)
        : null;

    const createdIds: string[] = [];
    let duplicates = 0;
    let failed = 0;
    let skipped = 0;

    for (const link of guardianLinks) {
      const guardian = link.guardian;
      const guardianName = `${guardian.firstName} ${guardian.lastName}`.trim() || 'Guardian';
      const language = String(guardian.preferredLanguage || policy.notifyLanguage || 'en').toLowerCase();
      const prefs = guardian.user?.notificationPrefs ?? [];
      const prefDisabled = (channel: AlertChannel) =>
        prefs.some(
          (pref) =>
            (String(pref.notificationType).toUpperCase() === ATTENDANCE_TEMPLATE_TYPES[event] ||
              String(pref.notificationType).toUpperCase() === 'ATTENDANCE') &&
            pref.channel === channel &&
            pref.isEnabled === false,
        );

      for (const channel of channels) {
        if (channel === CommunicationChannel.SMS && !guardian.smsAlertsEnabled) {
          skipped += 1;
          continue;
        }
        if (channel === CommunicationChannel.EMAIL && !guardian.emailAlertsEnabled) {
          skipped += 1;
          continue;
        }
        if (channel === CommunicationChannel.IN_APP && !guardian.inAppAlertsEnabled) {
          skipped += 1;
          continue;
        }
        if (prefDisabled(channel)) {
          skipped += 1;
          continue;
        }

        let smsPhone: string | null = null;
        let invalidPhone: string | null = null;
        let email: string | null = null;
        if (channel === CommunicationChannel.SMS) {
          const rawPhone = guardian.phone || guardian.user?.phone || '';
          if (!rawPhone.trim()) {
            skipped += 1;
            continue;
          }
          const msisdn = toMsisdn(rawPhone, resolveArkeselConfig().countryCode);
          if (!msisdn) {
            invalidPhone = rawPhone;
          } else {
            smsPhone = `+${msisdn}`;
          }
        } else if (channel === CommunicationChannel.EMAIL) {
          email = normalizeEmail(guardian.email || guardian.user?.email);
          if (!email) {
            skipped += 1;
            continue;
          }
        } else if (!guardian.userId) {
          skipped += 1;
          continue;
        }

        const dedupeEvent = event === 'CLOCK_IN' || event === 'LATE' ? 'ARRIVAL' : event;
        // Repeated-absence concerns are deduplicated per student and threshold
        // bucket, not per triggering attendance row, so the same concern is not
        // re-sent for every subsequent absent day in the same bucket.
        const dedupeRecordId =
          event === 'REPEATED_ABSENCE' && options.correctionKey
            ? `student:${record.student.id}:${options.correctionKey}`
            : attendanceId;
        const dedupKey = [
          dedupeRecordId,
          dedupeEvent,
          guardian.id,
          channel,
          options.correctionKey || '',
        ]
          .filter((part) => part !== '')
          .join(':');
        const template = await this.resolveTemplate(
          schoolId,
          event,
          channel,
          language,
          {
            guardian_name: guardianName,
            student_name: studentName,
            student_number: record.student.studentNumber || '',
            school_name: school?.name || 'School',
            date: dateKey,
            time: this.formatTime(record, event, policy.timezone),
            status: this.humanStatus(record.status),
            minutes_late: String(record.minutesLate ?? 0),
            class_name: className || '',
            reason: record.correctionReason || record.reason || '',
            attendance_status: String(record.status),
            ...(options.extraVariables || {}),
          },
        );

        try {
          const message = await this.prisma.guardianMessage.create({
            data: {
              schoolId,
              authorId,
              subject: template.subject,
              content: template.body,
              audienceType: ALERT_AUDIENCE,
              audienceMeta: {
                attendanceId,
                event,
                studentId: record.student.id,
                studentName,
                guardianId: guardian.id,
                channel,
                status: record.status,
                source: options.source || record.source,
              } as Prisma.InputJsonValue,
              totalJobs: 1,
            },
          });
          const recipient = await this.prisma.guardianMessageRecipient.create({
            data: {
              messageId: message.id,
              guardianId: guardian.id,
              userId: guardian.userId ?? null,
              recipientName: guardianName,
              phone: smsPhone ?? invalidPhone,
              email,
              channel,
              status: invalidPhone ? DeliveryStatus.FAILED : DeliveryStatus.PENDING,
              errorCode: invalidPhone ? 'INVALID_PHONE_NUMBER' : null,
              errorMessage: invalidPhone
                ? `Invalid phone number on guardian record: ${invalidPhone}`
                : null,
              failedAt: invalidPhone ? new Date() : null,
              studentId: record.student.id,
              attendanceId,
              attendanceEvent: event,
              dedupKey,
              scheduledFor: invalidPhone ? null : scheduledFor,
              ...(channel === CommunicationChannel.SMS && smsPhone
                ? { smsSegments: smsSegmentCount(template.body).segments }
                : {}),
            },
            select: { id: true, status: true },
          });
          if (invalidPhone) {
            failed += 1;
          } else {
            createdIds.push(recipient.id);
          }
        } catch (error) {
          if ((error as any)?.code === 'P2002') {
            duplicates += 1;
            continue;
          }
          throw error;
        }
      }
    }

    if (scheduledFor) {
      await this.logAudit(schoolId, options.actorId, 'ATTENDANCE_NOTIFICATION_SCHEDULED', attendanceId, {
        event,
        created: createdIds.length,
        duplicates,
        failed,
        scheduledFor: scheduledFor.toISOString(),
      });
    } else if (createdIds.length > 0) {
      await this.dispatch(createdIds);
      await this.logAudit(schoolId, options.actorId, 'ATTENDANCE_NOTIFICATION_DISPATCHED', attendanceId, {
        event,
        recipients: createdIds.length,
        duplicates,
        failed,
      });
    } else if (duplicates > 0) {
      await this.logAudit(schoolId, options.actorId, 'ATTENDANCE_NOTIFICATION_DEDUPLICATED', attendanceId, {
        event,
        duplicates,
      });
    }

    return {
      created: createdIds.length,
      duplicates,
      failed,
      skipped,
      scheduled: scheduledFor ? createdIds.length : 0,
      scheduledFor: scheduledFor ? scheduledFor.toISOString() : null,
    };
  }

  /**
   * Counts distinct absent days for the student in the 30-day window ending on
   * the triggering absence date and raises one attendance-concern alert per
   * threshold bucket (3, 6, 9...). Never throws into the attendance write path.
   */
  private async notifyRepeatedAbsenceUnsafe(
    schoolId: string,
    attendanceId: string,
    options: AttendanceNotificationOptions,
  ) {
    const record = await this.prisma.studentAttendance.findFirst({
      where: { id: attendanceId, schoolId },
      select: {
        id: true,
        studentId: true,
        status: true,
        session: { select: { date: true } },
      },
    });
    if (!record || record.status !== AttendanceStatus.ABSENT) {
      return { created: 0, duplicates: 0, failed: 0, skipped: 1, scheduled: 0 };
    }
    const end = new Date(record.session.date);
    const start = new Date(end.getTime() - REPEATED_ABSENCE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const absences = await this.prisma.studentAttendance.findMany({
      where: {
        schoolId,
        studentId: record.studentId,
        status: AttendanceStatus.ABSENT,
        session: { schoolId, date: { gte: start, lte: end } },
      },
      select: { session: { select: { date: true } } },
    });
    const distinctDays = new Set(
      absences.map((row) => new Date(row.session.date).toISOString().slice(0, 10)),
    );
    const count = distinctDays.size;
    if (count < REPEATED_ABSENCE_THRESHOLD) {
      return { created: 0, duplicates: 0, failed: 0, skipped: 1, scheduled: 0 };
    }
    const bucket = Math.floor(count / REPEATED_ABSENCE_THRESHOLD);
    return this.notifyAttendanceEventUnsafe(schoolId, attendanceId, 'REPEATED_ABSENCE', {
      ...options,
      correctionKey: `concern-${bucket}`,
      extraVariables: {
        ...(options.extraVariables || {}),
        recent_absences: String(count),
      },
    });
  }

  private formatTime(
    record: { checkInTime: Date | null; checkOutTime: Date | null; updatedAt: Date },
    event: AttendanceNotificationEvent,
    timezone: string,
  ) {
    const target =
      event === 'CLOCK_OUT'
        ? record.checkOutTime
        : event === 'CLOCK_IN' || event === 'LATE'
          ? record.checkInTime
          : null;
    if (!target) return '';
    const local = localTime(new Date(target), timezone || 'UTC');
    return `${String(local.hour).padStart(2, '0')}:${String(local.minute).padStart(2, '0')}`;
  }

  private humanStatus(status: AttendanceStatus) {
    return String(status).replace(/_/g, ' ').toLowerCase();
  }

  private async resolveAuthorId(schoolId: string, candidate?: string) {
    if (candidate && candidate !== 'system') {
      const user = await this.prisma.user.findUnique({
        where: { id: candidate },
        select: { id: true },
      });
      if (user) return user.id;
    }
    const membership = await this.prisma.schoolMembership.findFirst({
      where: { schoolId, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      select: { userId: true },
    });
    if (membership?.userId) return membership.userId;
    const guardianUser = await this.prisma.guardian.findFirst({
      where: { students: { some: { student: { schoolId } } }, userId: { not: null } },
      select: { userId: true },
    });
    return guardianUser?.userId || null;
  }

  async dispatch(recipientIds: string[]) {
    if (recipientIds.length === 0) return;
    try {
      const ready = await isQueueReady(this.notificationQueue);
      if (ready) {
        for (const recipientId of recipientIds) {
          await this.notificationQueue.add(
            'guardian-message-recipient',
            { recipientId },
            { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
          );
        }
        return;
      }
    } catch (error: any) {
      this.logger.warn(`Notification queue unavailable, delivering inline: ${error?.message}`);
    }
    for (const recipientId of recipientIds) {
      try {
        await this.delivery.deliver(recipientId);
      } catch (error: any) {
        this.logger.error(`Inline attendance delivery ${recipientId} failed: ${error?.message}`);
      }
    }
  }

  /** Sends batched alerts whose scheduled time has arrived. */
  async flushDueBatches(now = new Date(), schoolId?: string) {
    const due = await this.prisma.guardianMessageRecipient.findMany({
      where: {
        attendanceId: { not: null },
        scheduledFor: { lte: now },
        status: { in: [DeliveryStatus.PENDING, DeliveryStatus.QUEUED] },
        sentAt: null,
        message: {
          audienceType: ALERT_AUDIENCE,
          ...(schoolId ? { schoolId } : {}),
        },
      },
      select: { id: true },
      take: 500,
      orderBy: { scheduledFor: 'asc' },
    });
    const claimed: string[] = [];
    for (const row of due) {
      const claim = await this.prisma.guardianMessageRecipient.updateMany({
        where: {
          id: row.id,
          status: { in: [DeliveryStatus.PENDING, DeliveryStatus.QUEUED] },
          sentAt: null,
        },
        data: { status: DeliveryStatus.QUEUED, scheduledFor: null },
      });
      if (claim.count === 1) claimed.push(row.id);
    }
    if (claimed.length) await this.dispatch(claimed);
    return { due: due.length, dispatched: claimed.length };
  }

  private async resolveTemplate(
    schoolId: string,
    event: AttendanceNotificationEvent,
    channel: AlertChannel,
    language: string,
    variables: Record<string, string>,
  ) {
    const notificationType = ATTENDANCE_TEMPLATE_TYPES[event];
    const custom = await this.prisma.notificationTemplate.findFirst({
      where: { schoolId, notificationType, channel, isActive: true },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    });
    const version = custom?.versions?.[0];
    if (version?.body) {
      return {
        subject: version.subject ? render(version.subject, variables) : render(this.defaultTemplate(event, language).subject, variables),
        body: render(version.body, variables),
        custom: true,
      };
    }
    const base = this.defaultTemplate(event, language);
    return {
      subject: render(base.subject, variables),
      body: render(base.body, variables),
      custom: false,
    };
  }

  private defaultTemplate(event: AttendanceNotificationEvent, language: string) {
    const lang = String(language || 'en').toLowerCase();
    return DEFAULT_TEMPLATES[lang]?.[event] || DEFAULT_TEMPLATES.en[event];
  }

  /** Admin view of built-in + school-authored attendance templates. */
  async listTemplates(schoolId: string) {
    const custom = await this.prisma.notificationTemplate.findMany({
      where: { schoolId, notificationType: { in: Object.values(ATTENDANCE_TEMPLATE_TYPES) } },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    });
    const customMap = new Map(
      custom.map((row) => [`${row.notificationType}:${row.channel}`, row]),
    );
    const languages = [...SUPPORTED_NOTIFICATION_LANGUAGES];
    return {
      languages,
      events: ATTENDANCE_NOTIFICATION_EVENTS,
      channels: [...ALERT_CHANNELS],
      variables: [
        'guardian_name',
        'student_name',
        'student_number',
        'school_name',
        'date',
        'time',
        'status',
        'minutes_late',
        'class_name',
        'reason',
        'recent_absences',
      ],
      templates: ATTENDANCE_NOTIFICATION_EVENTS.flatMap((event) =>
        ALERT_CHANNELS.map((channel) => {
          const key = `${ATTENDANCE_TEMPLATE_TYPES[event]}:${channel}`;
          const row = customMap.get(key);
          const version = row?.versions?.[0];
          return {
            event,
            notificationType: ATTENDANCE_TEMPLATE_TYPES[event],
            channel,
            isCustom: Boolean(version?.body),
            isActive: row?.isActive ?? false,
            subject: version?.subject ?? DEFAULT_TEMPLATES.en[event].subject,
            body: version?.body ?? DEFAULT_TEMPLATES.en[event].body,
            defaults: languages.reduce(
              (acc, lang) => {
                acc[lang] = DEFAULT_TEMPLATES[lang]?.[event] || DEFAULT_TEMPLATES.en[event];
                return acc;
              },
              {} as Record<string, { subject: string; body: string }>,
            ),
            updatedAt: version?.createdAt ?? null,
            version: version?.version ?? 0,
          };
        }),
      ),
    };
  }

  async saveTemplate(
    schoolId: string,
    eventRaw: string,
    channelRaw: string,
    body: { subject?: string; body?: string },
    actorId: string,
  ) {
    const event = String(eventRaw || '').toUpperCase() as AttendanceNotificationEvent;
    if (!ATTENDANCE_NOTIFICATION_EVENTS.includes(event)) {
      throw new BadRequestException('Unknown attendance notification event.');
    }
    const channel = String(channelRaw || '').toUpperCase() as AlertChannel;
    if (!ALERT_CHANNELS.includes(channel)) {
      throw new BadRequestException('Template channel must be SMS, EMAIL or IN_APP.');
    }
    const text = String(body?.body ?? '').trim();
    if (!text) throw new BadRequestException('Template message body is required.');
    if (text.length > 2000) throw new BadRequestException('Keep template text under 2000 characters.');
    const subject = String(body?.subject ?? '').trim().slice(0, 200) || null;
    const notificationType = ATTENDANCE_TEMPLATE_TYPES[event];

    const saved = await this.prisma.$transaction(async (tx) => {
      let template = await tx.notificationTemplate.findFirst({
        where: { schoolId, notificationType, channel },
        include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
      });
      if (!template) {
        template = await tx.notificationTemplate.create({
          data: { schoolId, notificationType, channel, isActive: true },
          include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
        });
      } else if (!template.isActive) {
        await tx.notificationTemplate.update({ where: { id: template.id }, data: { isActive: true } });
      }
      const nextVersion = (template.versions?.[0]?.version ?? 0) + 1;
      await tx.notificationTemplateVersion.create({
        data: {
          templateId: template.id,
          version: nextVersion,
          subject,
          body: text,
          createdBy: actorId,
          variables: { variables: true } as Prisma.InputJsonValue,
        },
      });
      return { templateId: template.id, version: nextVersion };
    });

    await this.logAudit(schoolId, actorId, 'ATTENDANCE_TEMPLATE_UPDATED', saved.templateId, {
      event,
      channel,
      version: saved.version,
    });
    return { ...saved, event, channel, notificationType, subject, body: text };
  }

  async deleteTemplate(
    schoolId: string,
    eventRaw: string,
    channelRaw: string,
    actorId: string,
  ) {
    const event = String(eventRaw || '').toUpperCase() as AttendanceNotificationEvent;
    const channel = String(channelRaw || '').toUpperCase() as AlertChannel;
    if (!ATTENDANCE_NOTIFICATION_EVENTS.includes(event) || !ALERT_CHANNELS.includes(channel)) {
      throw new BadRequestException('Unknown attendance template.');
    }
    const notificationType = ATTENDANCE_TEMPLATE_TYPES[event];
    const template = await this.prisma.notificationTemplate.findFirst({
      where: { schoolId, notificationType, channel },
    });
    if (!template) return { removed: false };
    await this.prisma.$transaction([
      this.prisma.notificationTemplate.update({
        where: { id: template.id },
        data: { isActive: false },
      }),
      this.prisma.notificationTemplateVersion.deleteMany({ where: { templateId: template.id } }),
    ]);
    await this.logAudit(schoolId, actorId, 'ATTENDANCE_TEMPLATE_RESET', template.id, {
      event,
      channel,
    });
    return { removed: true };
  }

  async listHistory(
    schoolId: string,
    filters: any = {},
    actor?: { id: string; roles?: string[] },
  ) {
    const page = Math.max(1, Number(filters?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters?.limit) || 20));
    const where: Prisma.GuardianMessageRecipientWhereInput = {
      attendanceId: { not: null },
      message: { schoolId, audienceType: ALERT_AUDIENCE },
    };
    if (filters?.studentId) where.studentId = String(filters.studentId);
    if (filters?.attendanceId) where.attendanceId = String(filters.attendanceId);
    if (filters?.event) {
      where.attendanceEvent = String(filters.event).toUpperCase();
    }
    if (filters?.channel) {
      where.channel = String(filters.channel).toUpperCase() as CommunicationChannel;
    }
    if (filters?.status) {
      where.status = String(filters.status).toUpperCase() as DeliveryStatus;
    }
    if (filters?.guardianId) where.guardianId = String(filters.guardianId);
    if (filters?.startDate || filters?.endDate) {
      const createdAt: any = {};
      if (filters.startDate) {
        const start = parseDateKey(filters.startDate);
        if (!Number.isNaN(start.getTime())) createdAt.gte = start;
      }
      if (filters.endDate) {
        const end = parseDateKey(filters.endDate);
        if (!Number.isNaN(end.getTime())) {
          end.setHours(23, 59, 59, 999);
          createdAt.lte = end;
        }
      }
      if (Object.keys(createdAt).length) where.createdAt = createdAt;
    }
    if (filters?.search) {
      const search = String(filters.search).trim();
      where.OR = [
        { recipientName: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { message: { content: { contains: search, mode: 'insensitive' } } },
      ];
    }

    // Teachers only see alerts for students in their assigned sections.
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) {
        if (scope.sectionIds.length === 0) {
          return { items: [], total: 0, page, limit, summary: this.emptySummary() };
        }
        const enrollments = await this.prisma.enrollment.findMany({
          where: { schoolId, status: 'ACTIVE', sectionId: { in: scope.sectionIds } },
          select: { studentId: true },
        });
        const allowedIds = enrollments.map((row) => row.studentId);
        if (filters?.studentId) {
          if (!allowedIds.includes(String(filters.studentId))) {
            return { items: [], total: 0, page, limit, summary: this.emptySummary() };
          }
          where.studentId = String(filters.studentId);
        } else {
          where.studentId = { in: allowedIds };
        }
      }
    }

    const [rows, total] = await Promise.all([
      this.prisma.guardianMessageRecipient.findMany({
        where,
        include: {
          message: {
            select: { id: true, subject: true, content: true, createdAt: true, audienceMeta: true },
          },
          guardian: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.guardianMessageRecipient.count({ where }),
    ]);

    const studentIds = Array.from(
      new Set(rows.map((row) => row.studentId).filter((id): id is string => Boolean(id))),
    );
    const students = studentIds.length
      ? await this.prisma.student.findMany({
          where: { id: { in: studentIds }, schoolId },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            studentNumber: true,
          },
        })
      : [];
    const studentMap = new Map(students.map((student) => [student.id, student]));

    const items = rows.map((row) => {
      const student = row.studentId ? studentMap.get(row.studentId) : null;
      const meta: any = row.message.audienceMeta || {};
      const retryable =
        row.status === DeliveryStatus.FAILED &&
        !PERMANENT_ERROR_CODES.has(String(row.errorCode || '')) &&
        Number(row.attemptCount || 0) < MAX_MANUAL_RETRY_ATTEMPTS;
      return {
        id: row.id,
        student: student
          ? {
              id: student.id,
              firstName: student.firstName,
              lastName: student.lastName,
              fullName: `${student.firstName} ${student.lastName}`.trim(),
              studentNumber: student.studentNumber,
            }
          : null,
        guardian: {
          id: row.guardianId,
          name: row.recipientName,
        },
        recipientName: row.recipientName,
        phone: row.phone,
        email: row.email,
        channel: row.channel,
        event: row.attendanceEvent,
        notificationType: row.attendanceEvent
          ? ATTENDANCE_TEMPLATE_TYPES[row.attendanceEvent as AttendanceNotificationEvent] ||
            row.attendanceEvent
          : 'ATTENDANCE_UPDATE',
        subject: row.message.subject,
        message: row.message.content,
        status: row.status,
        providerRef: row.providerRef,
        failureReason: row.errorMessage,
        errorCode: row.errorCode,
        attemptCount: row.attemptCount,
        retryable,
        scheduledFor: row.scheduledFor,
        createdAt: row.createdAt,
        sentAt: row.sentAt,
        deliveredAt: row.deliveredAt,
        failedAt: row.failedAt,
        attendanceId: row.attendanceId,
        source: meta.source || null,
        smsSegments: row.smsSegments,
        smsCreditsCost: row.smsCreditsCost,
        smsSenderId: row.smsSenderId,
        providerResponse: row.providerResponse,
      };
    });

    const summary = await this.historySummary(where);
    return { items, total, page, limit, summary };
  }

  private async historySummary(where: Prisma.GuardianMessageRecipientWhereInput) {
    const [statusRows, eventRows, channelRows, credits] = await Promise.all([
      this.prisma.guardianMessageRecipient.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
      this.prisma.guardianMessageRecipient.groupBy({
        by: ['attendanceEvent'],
        where,
        _count: { _all: true },
      }),
      this.prisma.guardianMessageRecipient.groupBy({
        by: ['channel'],
        where,
        _count: { _all: true },
      }),
      this.prisma.guardianMessageRecipient.aggregate({
        where,
        _sum: { smsCreditsCost: true },
      }),
    ]);
    return {
      byStatus: Object.fromEntries(statusRows.map((row) => [row.status, row._count._all])),
      byEvent: Object.fromEntries(
        eventRows.map((row) => [row.attendanceEvent || 'UNKNOWN', row._count._all]),
      ),
      byChannel: Object.fromEntries(channelRows.map((row) => [row.channel, row._count._all])),
      smsCreditsUsed: Number(credits._sum.smsCreditsCost || 0),
      pendingScheduled: await this.prisma.guardianMessageRecipient.count({
        where: { ...where, scheduledFor: { not: null } },
      }),
    };
  }

  private emptySummary() {
    return { byStatus: {}, byEvent: {}, byChannel: {}, smsCreditsUsed: 0, pendingScheduled: 0 };
  }

  async retryNotification(
    schoolId: string,
    recipientId: string,
    actor?: { id: string; roles?: string[] },
  ) {
    const recipient = await this.prisma.guardianMessageRecipient.findFirst({
      where: {
        id: recipientId,
        attendanceId: { not: null },
        message: { schoolId, audienceType: ALERT_AUDIENCE },
      },
      include: { message: { select: { schoolId: true } } },
    });
    if (!recipient) throw new NotFoundException('Attendance notification not found.');

    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) {
        if (!recipient.studentId) {
          throw new BadRequestException('You cannot retry this notification.');
        }
        await this.access.assertStudentAccess(schoolId, scope, recipient.studentId);
      }
    }

    if (recipient.status !== DeliveryStatus.FAILED) {
      throw new BadRequestException('Only failed notifications can be retried.');
    }
    if (PERMANENT_ERROR_CODES.has(String(recipient.errorCode || ''))) {
      throw new BadRequestException(
        `This failure is not temporary (${recipient.errorCode}). Fix the guardian contact details before sending again.`,
      );
    }
    if (Number(recipient.attemptCount || 0) >= MAX_MANUAL_RETRY_ATTEMPTS) {
      throw new BadRequestException(
        'This notification has reached the maximum number of retry attempts. Review the provider response and contact support before trying again.',
      );
    }

    await this.prisma.guardianMessageRecipient.update({
      where: { id: recipient.id },
      data: {
        status: DeliveryStatus.QUEUED,
        errorCode: null,
        errorMessage: null,
        failedAt: null,
        sentAt: null,
        deliveredAt: null,
        providerRef: null,
        scheduledFor: null,
      },
    });
    await this.dispatch([recipient.id]);
    await this.logAudit(schoolId, actor?.id, 'ATTENDANCE_NOTIFICATION_RETRIED', recipient.id, {
      attendanceId: recipient.attendanceId,
      channel: recipient.channel,
    });
    const updated = await this.prisma.guardianMessageRecipient.findUnique({
      where: { id: recipient.id },
      select: {
        id: true,
        status: true,
        attemptCount: true,
        providerRef: true,
        errorCode: true,
        errorMessage: true,
      },
    });
    return updated;
  }

  /** Summary used by admin, teacher, guardian and platform dashboards. */
  async getSummary(
    schoolId: string,
    filters: {
      studentIds?: string[];
      guardianId?: string;
      userId?: string;
      actor?: { id: string; roles?: string[] };
      days?: number;
    } = {},
  ) {
    const days = Math.min(365, Math.max(1, Number(filters.days) || 30));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    let studentIds = filters.studentIds;

    if (filters.userId && !filters.guardianId) {
      const guardian = await this.prisma.guardian.findUnique({
        where: { userId: filters.userId },
        select: { id: true },
      });
      filters.guardianId = guardian?.id;
    }

    if (filters.actor) {
      const scope = await this.access.resolve(schoolId, filters.actor);
      if (!scope.unrestricted) {
        if (scope.sectionIds.length === 0) return this.summaryShape(0, [], 0);
        const enrollments = await this.prisma.enrollment.findMany({
          where: { schoolId, status: 'ACTIVE', sectionId: { in: scope.sectionIds } },
          select: { studentId: true },
        });
        const scopedIds = enrollments.map((row) => row.studentId);
        studentIds = studentIds
          ? studentIds.filter((id) => scopedIds.includes(id))
          : scopedIds;
      }
    }

    if (studentIds && studentIds.length === 0) return this.summaryShape(0, [], 0);

    const where: Prisma.GuardianMessageRecipientWhereInput = {
      attendanceId: { not: null },
      createdAt: { gte: since },
      message: { schoolId, audienceType: ALERT_AUDIENCE },
      ...(studentIds ? { studentId: { in: studentIds } } : {}),
      ...(filters.guardianId ? { guardianId: filters.guardianId } : {}),
    };

    const [summary, recent, todayCount, school] = await Promise.all([
      this.historySummary(where),
      this.prisma.guardianMessageRecipient.findMany({
        where,
        include: {
          message: { select: { content: true, subject: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      this.prisma.guardianMessageRecipient.count({
        where: {
          ...where,
          createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
        },
      }),
      this.prisma.school.findUnique({
        where: { id: schoolId },
        select: { smsCreditBalance: true },
      }),
    ]);

    const studentIdsInRecent = Array.from(
      new Set(recent.map((row) => row.studentId).filter((id): id is string => Boolean(id))),
    );
    const students = studentIdsInRecent.length
      ? await this.prisma.student.findMany({
          where: { id: { in: studentIdsInRecent }, schoolId },
          select: { id: true, firstName: true, lastName: true },
        })
      : [];
    const studentMap = new Map(students.map((student) => [student.id, student]));
    return this.summaryShape(todayCount, recent, Number(school?.smsCreditBalance || 0), summary, studentMap);
  }

  private summaryShape(
    todayCount: number,
    recent: any[],
    smsBalance: number,
    summary: any = this.emptySummary(),
    studentMap = new Map<string, { firstName: string; lastName: string }>(),
  ) {
    return {
      ...summary,
      todayCount,
      smsBalance,
      recent: recent.map((row) => {
        const student = row.studentId ? studentMap.get(row.studentId) : null;
        return {
          id: row.id,
          studentName: student ? `${student.firstName} ${student.lastName}`.trim() : null,
          guardianName: row.recipientName,
          channel: row.channel,
          event: row.attendanceEvent,
          status: row.status,
          failureReason: row.errorMessage,
          createdAt: row.createdAt,
          message: row.message?.content,
        };
      }),
    };
  }

  /** Platform-wide attendance alert monitoring for Super Admin. */
  async getPlatformMonitoring(days = 30) {
    const windowDays = Math.min(365, Math.max(1, Number(days) || 30));
    const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const [statusRows, eventRows, channelRows, schoolRows, credits, balances, recentFailures] =
      await Promise.all([
        this.prisma.guardianMessageRecipient.groupBy({
          by: ['status'],
          where: { attendanceId: { not: null }, createdAt: { gte: since } },
          _count: { _all: true },
        }),
        this.prisma.guardianMessageRecipient.groupBy({
          by: ['attendanceEvent'],
          where: { attendanceId: { not: null }, createdAt: { gte: since } },
          _count: { _all: true },
        }),
        this.prisma.guardianMessageRecipient.groupBy({
          by: ['channel'],
          where: { attendanceId: { not: null }, createdAt: { gte: since } },
          _count: { _all: true },
        }),
        this.prisma.guardianMessageRecipient.findMany({
          where: { attendanceId: { not: null }, createdAt: { gte: since } },
          select: {
            status: true,
            channel: true,
            smsCreditsCost: true,
            message: { select: { schoolId: true, school: { select: { id: true, name: true, code: true } } } },
          },
        }),
        this.prisma.guardianMessageRecipient.aggregate({
          where: { attendanceId: { not: null }, createdAt: { gte: since } },
          _sum: { smsCreditsCost: true },
        }),
        this.prisma.school.findMany({
          select: { id: true, name: true, code: true, smsCreditBalance: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.guardianMessageRecipient.findMany({
          where: {
            attendanceId: { not: null },
            status: DeliveryStatus.FAILED,
            createdAt: { gte: since },
          },
          include: {
            message: { select: { school: { select: { id: true, name: true, code: true } } } },
          },
          orderBy: { failedAt: 'desc' },
          take: 15,
        }),
      ]);

    const bySchool = new Map<
      string,
      {
        schoolId: string;
        schoolName: string;
        schoolCode: string;
        total: number;
        sent: number;
        delivered: number;
        failed: number;
        sms: number;
        smsCreditsUsed: number;
      }
    >();
    for (const row of schoolRows) {
      const school = row.message?.school;
      if (!school) continue;
      const entry = bySchool.get(school.id) ?? {
        schoolId: school.id,
        schoolName: school.name,
        schoolCode: school.code,
        total: 0,
        sent: 0,
        delivered: 0,
        failed: 0,
        sms: 0,
        smsCreditsUsed: 0,
      };
      entry.total += 1;
      if (row.status === 'SENT') entry.sent += 1;
      if (row.status === 'DELIVERED') entry.delivered += 1;
      if (row.status === 'FAILED') entry.failed += 1;
      if (row.channel === CommunicationChannel.SMS) entry.sms += 1;
      entry.smsCreditsUsed += Number(row.smsCreditsCost || 0);
      bySchool.set(school.id, entry);
    }

    const toMap = (rows: any[], key: string) =>
      Object.fromEntries(rows.map((row) => [row[key] || 'UNKNOWN', row._count._all]));

    return {
      windowDays,
      generatedAt: new Date().toISOString(),
      totals: {
        notifications: statusRows.reduce((sum, row) => sum + row._count._all, 0),
        byStatus: toMap(statusRows, 'status'),
        byEvent: toMap(eventRows, 'attendanceEvent'),
        byChannel: toMap(channelRows, 'channel'),
        smsCreditsUsed: Number(credits._sum.smsCreditsCost || 0),
      },
      schoolsWithAlerts: Array.from(bySchool.values()).sort((a, b) =>
        a.schoolName.localeCompare(b.schoolName),
      ),
      smsBalances: balances.map((school) => ({
        ...school,
        smsCreditBalance: Number(school.smsCreditBalance),
      })),
      recentFailures: recentFailures.map((row) => ({
        id: row.id,
        school: row.message?.school,
        recipientName: row.recipientName,
        channel: row.channel,
        event: row.attendanceEvent,
        failureReason: row.errorMessage,
        failedAt: row.failedAt,
      })),
    };
  }

  private async logAudit(
    schoolId: string,
    actorId: string | undefined,
    action: string,
    resourceId: string,
    metadata: Record<string, any>,
  ) {
    try {
      await this.audit.log({
        userId: actorId && actorId !== 'system' ? actorId : undefined,
        schoolId,
        action,
        module: 'ATTENDANCE_NOTIFICATIONS',
        resourceId,
        metadata,
      });
    } catch (error: any) {
      this.logger.debug(`Audit log failed for ${action}: ${error?.message}`);
    }
  }
}
