import { Injectable, Optional, ConflictException, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CommunicationGateway } from '../communication/gateways/communication.gateway';
import { AttendanceNotificationService } from './attendance-notification.service';
import { PdfService } from '../common/pdf/pdf.service';
import { PythonClientService } from '../common/python/python-client.service';
import { buildXlsx } from '../common/utils/xlsx';
import { CreateAttendanceSessionDto } from './dto/attendance-session.dto';
import { MarkAttendanceDto, BulkMarkAttendanceDto } from './dto/student-attendance.dto';
import {
  AttendanceSessionStatus,
  AttendanceSessionType,
  AttendanceSource,
  AttendanceStatus,
  Prisma,
} from '@prisma/client';
import { TeacherAccessService, TeacherScope } from '../common/access/teacher-access.service';
import { AttendancePolicy, AttendancePolicyService } from './attendance-policy.service';
import { ATTENDANCE_REASON_OPTIONS } from './attendance-reasons';
import { parseDateKey, schoolDateKey, schoolDateOnly } from './biometric.utils';
import { collapseDailyAttendance, summarizeAttendanceRecords } from './attendance-summary';

const ATTENDANCE_STATUSES = Object.values(AttendanceStatus);

export interface ManualWriteResult {
  record: any;
  created: boolean;
  changed: boolean;
  previousStatus: AttendanceStatus | null;
  previousCheckOutTime?: Date | null;
}

@Injectable()
export class AttendanceService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    @Optional() private comms: CommunicationGateway,
    private gateway: CommunicationGateway,
    private access: TeacherAccessService,
    private policy: AttendancePolicyService,
    @Optional() private notifications?: AttendanceNotificationService,
    @Optional() private pdf?: PdfService,
    @Optional() private python?: PythonClientService,
  ) {}

  private assertSessionAccess(
    scope: TeacherScope,
    session: {
      classId: string;
      sectionId?: string | null;
      subjectId?: string | null;
      academicYearId?: string | null;
      termId?: string | null;
    },
  ) {
    this.access.assertCovers(
      scope,
      {
        classId: session.classId,
        sectionId: session.sectionId || undefined,
        subjectId: session.subjectId || undefined,
        academicYearId: session.academicYearId || undefined,
        termId: session.termId || undefined,
      },
      'You can only manage attendance for classes and subjects assigned to you.',
    );
  }

  private isManager(scope: TeacherScope) {
    return scope.isManager;
  }

  private actorRole(scope: TeacherScope) {
    return scope.roleNames.join(',') || 'UNKNOWN';
  }

  private normalizeText(value: unknown): string | null {
    if (value === undefined || value === null) return null;
    const text = String(value).trim();
    return text.length ? text : null;
  }

  private dateValue(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    const date = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date.getTime();
  }

  private snapshot(record: any) {
    if (!record) return null;
    return {
      status: record.status,
      source: record.source,
      checkInTime: record.checkInTime ? new Date(record.checkInTime).toISOString() : null,
      checkOutTime: record.checkOutTime ? new Date(record.checkOutTime).toISOString() : null,
      minutesLate: record.minutesLate ?? null,
      reason: record.reason ?? null,
      remarks: record.remarks ?? null,
      manualOverride: Boolean(record.manualOverride),
      correctionReason: record.correctionReason ?? null,
      biometricDeviceId: record.biometricDeviceId ?? null,
      biometricUserId: record.biometricUserId ?? null,
    };
  }

  private async writeHistory(tx: any, data: {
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
    const delegate = tx?.attendanceRecordHistory;
    if (!delegate?.create) return;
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
  }

  private manualChangeExists(existing: any, dto: MarkAttendanceDto): boolean {
    if (existing.status !== dto.status) return true;
    if (dto.checkInTime !== undefined && this.dateValue(existing.checkInTime) !== this.dateValue(dto.checkInTime)) {
      return true;
    }
    if (dto.checkOutTime !== undefined && this.dateValue(existing.checkOutTime) !== this.dateValue(dto.checkOutTime)) {
      return true;
    }
    if (dto.minutesLate !== undefined && (existing.minutesLate ?? null) !== (dto.minutesLate ?? null)) {
      return true;
    }
    if (dto.reason !== undefined && this.normalizeText(existing.reason) !== this.normalizeText(dto.reason)) {
      return true;
    }
    if (dto.remarks !== undefined && this.normalizeText(existing.remarks) !== this.normalizeText(dto.remarks)) {
      return true;
    }
    return false;
  }

  private validateReasonChoice(status: AttendanceStatus, reason: string, required: boolean) {
    if (!reason) {
      if (required) {
        throw new BadRequestException('Select a reason for this attendance status.');
      }
      return;
    }
    if (reason.length > 200) {
      throw new BadRequestException('Attendance reason must be 200 characters or fewer.');
    }
    if (reason.trim().toLowerCase() === 'other') {
      throw new BadRequestException('Provide a short explanation for the "Other" reason.');
    }
  }

  private async writeManualRecord(
    client: any,
    session: any,
    scope: TeacherScope,
    policy: AttendancePolicy,
    enrollmentId: string,
    dto: MarkAttendanceDto,
    existing: any,
    actorId: string,
    fallbackCorrectionReason?: string,
  ): Promise<ManualWriteResult> {
    const now = new Date();
    const role = this.actorRole(scope);
    const reasonText = this.normalizeText(dto.reason);
    const correctionText =
      this.normalizeText(dto.correctionReason) || this.normalizeText(fallbackCorrectionReason) || '';

    if (existing) {
      if (session.status === AttendanceSessionStatus.LOCKED && !this.isManager(scope)) {
        throw new ForbiddenException('Attendance session is locked. Only an administrator can correct it.');
      }
      if (!this.manualChangeExists(existing, dto)) {
        return {
          record: existing,
          created: false,
          changed: false,
          previousStatus: existing.status,
        };
      }
      if (
        existing.source === AttendanceSource.BIOMETRIC &&
        !this.isManager(scope) &&
        !policy.teacherCanCorrectBiometric
      ) {
        throw new ForbiddenException(
          'School policy does not allow teachers to correct biometric attendance. Ask an administrator.',
        );
      }

      const correctionReason = correctionText || reasonText;
      if (!correctionReason) {
        throw new BadRequestException(
          'Provide a reason whenever you correct an existing attendance record.',
        );
      }
      this.validateReasonChoice(dto.status, correctionReason, Boolean(policy.requireReason) || dto.status === AttendanceStatus.EXCUSED);
      if (dto.status === AttendanceStatus.EXCUSED && !reasonText && !correctionText) {
        throw new BadRequestException('Provide a reason when marking a student excused.');
      }

      const update: Prisma.StudentAttendanceUncheckedUpdateInput = {
        status: dto.status,
        source: AttendanceSource.MANUAL,
        updatedBy: actorId,
        manualOverride: true,
        correctedAt: now,
        correctedBy: actorId,
        correctionReason,
      };
      if (dto.checkInTime !== undefined) update.checkInTime = dto.checkInTime;
      if (dto.checkOutTime !== undefined) update.checkOutTime = dto.checkOutTime;
      if (dto.minutesLate !== undefined) update.minutesLate = dto.minutesLate;
      if (dto.reason !== undefined) update.reason = reasonText;
      if (dto.remarks !== undefined) update.remarks = this.normalizeText(dto.remarks);

      const updated = await client.studentAttendance.update({
        where: { id: existing.id },
        data: update,
      });

      await this.writeHistory(client, {
        schoolId: session.schoolId,
        attendanceId: updated.id,
        sessionId: session.id,
        studentId: dto.studentId,
        action: 'CORRECTED',
        source: AttendanceSource.MANUAL,
        actorId,
        actorRole: role,
        reason: correctionReason,
        before: this.snapshot(existing),
        after: this.snapshot(updated),
      });

      return {
        record: updated,
        created: false,
        changed: true,
        previousStatus: existing.status,
        previousCheckOutTime: existing.checkOutTime ?? null,
      };
    }

    if (session.status === AttendanceSessionStatus.LOCKED && !this.isManager(scope)) {
      throw new ForbiddenException('Attendance session is locked');
    }
    if (dto.status === AttendanceStatus.EXCUSED && !reasonText && !correctionText) {
      throw new BadRequestException('Provide a reason when marking a student excused.');
    }
    this.validateReasonChoice(
      dto.status,
      reasonText || (dto.status === AttendanceStatus.EXCUSED ? correctionText : ''),
      Boolean(policy.requireReason) || dto.status === AttendanceStatus.EXCUSED,
    );

    const created = await client.studentAttendance.create({
      data: {
        schoolId: session.schoolId,
        attendanceSessionId: session.id,
        studentId: dto.studentId,
        enrollmentId,
        status: dto.status,
        source: AttendanceSource.MANUAL,
        checkInTime: dto.checkInTime ?? null,
        checkOutTime: dto.checkOutTime ?? null,
        minutesLate: dto.minutesLate ?? null,
        reason:
          reasonText ||
          (dto.status === AttendanceStatus.EXCUSED ? correctionText : ''),
        remarks: this.normalizeText(dto.remarks),
        markedBy: actorId,
        markedAt: now,
        updatedBy: actorId,
      },
    });

    await this.writeHistory(client, {
      schoolId: session.schoolId,
      attendanceId: created.id,
      sessionId: session.id,
      studentId: dto.studentId,
      action: 'CREATED',
      source: AttendanceSource.MANUAL,
      actorId,
      actorRole: role,
      reason: reasonText,
      after: this.snapshot(created),
    });

    return {
      record: created,
      created: true,
      changed: true,
      previousStatus: null,
    };
  }

  private buildScopeSessionWhere(scope?: TeacherScope | null): Prisma.AttendanceSessionWhereInput | null {
    if (!scope || scope.unrestricted) return null;
    if (!scope.assignments.length) return { id: { in: [] } };
    const conditions = scope.assignments.map((assignment) => ({
      classId: assignment.classId,
      sectionId: assignment.sectionId,
      academicYearId: assignment.academicYearId,
      AND: [
        {
          OR: [
            { subjectId: null },
            { subjectId: assignment.subjectId },
          ],
        },
        ...(assignment.termId
          ? [{ OR: [{ termId: null }, { termId: assignment.termId }] }]
          : []),
      ],
    }));
    return { OR: conditions };
  }

  async createSession(schoolId: string, dto: CreateAttendanceSessionDto, actor: { id: string; roles?: string[] }) {
    const actorId = actor.id;
    const scope = await this.access.resolve(schoolId, actor);
    this.access.assertCovers(
      scope,
      {
        classId: dto.classId,
        sectionId: dto.sectionId || undefined,
        subjectId: dto.subjectId || undefined,
        academicYearId: dto.academicYearId,
        termId: dto.termId || undefined,
      },
      'You can only record attendance for classes and subjects assigned to you.',
    );
    if (!scope.unrestricted && !dto.sectionId) {
      throw new BadRequestException('Select a section assigned to you when recording attendance.');
    }

    const sessionDate = parseDateKey(dto.date);
    if (Number.isNaN(sessionDate.getTime())) {
      throw new BadRequestException('Attendance date is invalid.');
    }
    const sessionType = dto.sessionType || AttendanceSessionType.DAILY;
    if (dto.startTime && dto.endTime && new Date(dto.startTime) >= new Date(dto.endTime)) {
      throw new BadRequestException('Session end time must be after the start time.');
    }

    const academicYear = await this.prisma.academicYear.findFirst({ where: { id: dto.academicYearId, schoolId } });
    if (!academicYear) throw new NotFoundException('Academic year not found');
    const yearStart = parseDateKey(academicYear.startDate);
    const yearEnd = parseDateKey(academicYear.endDate);
    if (sessionDate < yearStart || sessionDate > yearEnd) {
      throw new BadRequestException('Attendance date is outside the selected academic year.');
    }

    const clazz = await this.prisma.class.findFirst({ where: { id: dto.classId, schoolId } });
    if (!clazz) throw new NotFoundException('Class not found');

    if (dto.sectionId) {
      const section = await this.prisma.section.findFirst({ where: { id: dto.sectionId, classId: dto.classId } });
      if (!section) throw new NotFoundException('Section not found in this class');
    }

    if (dto.subjectId) {
      const subject = await this.prisma.subject.findFirst({ where: { id: dto.subjectId, schoolId } });
      if (!subject) throw new NotFoundException('Subject not found');
    }

    let termId: string | null = dto.termId || null;
    if (termId) {
      const term = await this.prisma.term.findFirst({
        where: { id: termId, academicYearId: dto.academicYearId, academicYear: { schoolId } },
      });
      if (!term) throw new NotFoundException('Term not found in this academic year');
      if (sessionDate < parseDateKey(term.startDate) || sessionDate > parseDateKey(term.endDate)) {
        throw new BadRequestException('Attendance date is outside the selected term.');
      }
    } else {
      // Link the register to the matching school term automatically when the
      // caller did not choose one, so term reports bucket the session correctly.
      const matchingTerm = await this.prisma.term.findFirst({
        where: {
          academicYearId: dto.academicYearId,
          academicYear: { schoolId },
          startDate: { lte: sessionDate },
          endDate: { gte: sessionDate },
        },
        orderBy: { sequence: 'asc' },
        select: { id: true },
      });
      termId = matchingTerm?.id ?? null;
    }
    if (!scope.unrestricted) {
      this.access.assertCovers(
        scope,
        {
          classId: dto.classId,
          sectionId: dto.sectionId || undefined,
          subjectId: dto.subjectId || undefined,
          academicYearId: dto.academicYearId,
          termId: termId || undefined,
        },
        'You can only record attendance for classes and subjects assigned to you.',
      );
    }

    let teacherId: string | null = scope.unrestricted ? dto.teacherId || null : scope.teacherId;
    if (teacherId) {
      const teacher = await this.prisma.teacher.findFirst({ where: { id: teacherId, schoolId } });
      if (!teacher) throw new NotFoundException('Teacher not found in this school');
    } else if (!scope.unrestricted) {
      throw new BadRequestException('Select a section assigned to you when recording attendance.');
    }

    const existing = await this.prisma.attendanceSession.findFirst({
      where: {
        schoolId,
        date: sessionDate,
        classId: dto.classId,
        sectionId: dto.sectionId || null,
        subjectId: dto.subjectId || null,
        sessionType,
      },
    });

    if (existing) throw new ConflictException('Attendance session already exists for this period');

    let session: any;
    try {
      session = await this.prisma.attendanceSession.create({
        data: {
          schoolId,
          academicYearId: dto.academicYearId,
          termId,
          date: sessionDate,
          sessionType,
          classId: dto.classId,
          sectionId: dto.sectionId || null,
          subjectId: dto.subjectId || null,
          teacherId,
          startTime: dto.startTime ?? null,
          endTime: dto.endTime ?? null,
          createdBy: actorId,
        },
      });
    } catch (error) {
      if ((error as any)?.code === 'P2002') {
        throw new ConflictException('Attendance session already exists for this period');
      }
      throw error;
    }

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ATTENDANCE_SESSION_CREATED',
      module: 'ATTENDANCE',
      resourceId: session.id,
      metadata: {
        academicYearId: dto.academicYearId,
        termId,
        date: sessionDate.toISOString().slice(0, 10),
        sessionType,
        classId: dto.classId,
        sectionId: dto.sectionId || null,
        subjectId: dto.subjectId || null,
        teacherId,
      },
    });

    return session;
  }

  async getEligibleStudentsForClass(
    schoolId: string,
    classId: string,
    sectionId?: string,
    academicYearId?: string,
    actor?: { id: string; roles?: string[] },
  ) {
    if (!classId) throw new BadRequestException('classId is required');

    const clazz = await this.prisma.class.findFirst({ where: { id: classId, schoolId } });
    if (!clazz) throw new NotFoundException('Class not found');

    const scope = actor ? await this.access.resolve(schoolId, actor) : null;
    if (scope && !scope.unrestricted) {
      this.access.assertCovers(
        scope,
        { classId, sectionId: sectionId || undefined },
        'You can only view attendance lists for classes assigned to you.',
      );
    }

    let yearId = academicYearId;
    if (!yearId) {
      const activeYear = await this.prisma.academicYear.findFirst({
        where: { schoolId, status: 'ACTIVE' },
        orderBy: { startDate: 'desc' },
      });
      yearId = activeYear?.id;
      if (!yearId) {
        const latestEnrollment = await this.prisma.enrollment.findFirst({
          where: { schoolId, classId, status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
        });
        yearId = latestEnrollment?.academicYearId;
      }
    }
    if (!yearId) {
      throw new BadRequestException(
        'No active academic year. Create and activate an academic year first.',
      );
    }
    if (scope && !scope.unrestricted) {
      this.access.assertCovers(
        scope,
        { classId, sectionId: sectionId || undefined, academicYearId: yearId },
        'You can only view attendance lists for classes assigned to you.',
      );
    }

    return this.prisma.enrollment.findMany({
      where: {
        schoolId,
        academicYearId: yearId,
        classId,
        sectionId: sectionId || (scope && !scope.unrestricted ? { in: scope.sectionIds } : undefined),
        status: 'ACTIVE',
      },
      include: {
        student: true,
        section: true,
        class: true,
        academicYear: true,
      },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
    });
  }

  async getEligibleStudents(schoolId: string, sessionId: string, actor?: { id: string; roles?: string[] }) {
    const session = await this.prisma.attendanceSession.findFirst({
      where: { id: sessionId, schoolId },
    });
    if (!session) throw new NotFoundException('Attendance session not found');

    const scope = actor ? await this.access.resolve(schoolId, actor) : null;
    if (scope && !scope.unrestricted) this.assertSessionAccess(scope, session);

    return this.prisma.enrollment.findMany({
      where: {
        schoolId,
        academicYearId: session.academicYearId,
        classId: session.classId,
        sectionId:
          session.sectionId || (scope && !scope.unrestricted ? { in: scope.sectionIds } : undefined),
        status: 'ACTIVE',
      },
      include: {
        student: true,
      },
    });
  }

  async markAttendance(schoolId: string, sessionId: string, dto: MarkAttendanceDto, actor: { id: string; roles?: string[] }) {
    const actorId = actor.id;
    const session = await this.prisma.attendanceSession.findFirst({
      where: { id: sessionId, schoolId },
    });
    if (!session) throw new NotFoundException('Attendance session not found');

    const scope = await this.access.resolve(schoolId, actor);
    if (!scope.unrestricted) this.assertSessionAccess(scope, session);

    const policy = await this.policy.getPolicy(schoolId);
    if (session.status === AttendanceSessionStatus.CANCELLED) {
      throw new BadRequestException('Attendance session has been cancelled.');
    }
    if (session.status === AttendanceSessionStatus.LOCKED && !this.isManager(scope)) {
      throw new ForbiddenException('Attendance session is locked. Only an administrator can correct it.');
    }

    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId: dto.studentId,
        academicYearId: session.academicYearId,
        schoolId,
        classId: session.classId,
        sectionId:
          session.sectionId || (!scope.unrestricted ? { in: scope.sectionIds } : undefined),
        status: 'ACTIVE',
      },
    });

    if (!enrollment) throw new BadRequestException('Student not enrolled for this session');

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.studentAttendance.findUnique({
        where: {
          attendanceSessionId_studentId: {
            attendanceSessionId: sessionId,
            studentId: dto.studentId,
          },
        },
      });
      const written = await this.writeManualRecord(
        tx,
        session,
        scope,
        policy,
        enrollment.id,
        dto,
        existing,
        actorId,
      );

      await this.audit.log(
        {
          userId: actorId,
          schoolId,
          action: written.created
            ? 'ATTENDANCE_MARKED'
            : written.changed
              ? 'ATTENDANCE_CORRECTED'
              : 'ATTENDANCE_UNCHANGED',
          module: 'ATTENDANCE',
          resourceId: written.record.id,
          metadata: {
            studentId: dto.studentId,
            status: dto.status,
            previousStatus: written.previousStatus,
            correctionReason: written.changed && !written.created ? this.normalizeText(dto.correctionReason) : undefined,
          },
        },
        tx,
      );
      return written;
    });

    await this.dispatchManualNotifications(schoolId, result, actorId);

    this.gateway.broadcastToSchool(schoolId, 'ATTENDANCE_UPDATED', result.record);

    return result.record;
  }

  /**
   * Translates a manual write into attendance alert events. New records notify
   * the outcome (clock-in/late/absent); edits notify a correction. Event-level
   * dedup keys make a later biometric reconciliation of the same record a
   * no-op instead of a second message.
   */
  private async dispatchManualNotifications(
    schoolId: string,
    result: ManualWriteResult,
    actorId: string,
  ) {
    const record = result.record;
    if (!record?.id || !result.changed || !this.notifications) return;
    if (result.created) {
      const event =
        record.status === AttendanceStatus.PRESENT
          ? 'CLOCK_IN'
          : record.status === AttendanceStatus.LATE
            ? 'LATE'
            : record.status === AttendanceStatus.ABSENT
              ? 'ABSENT'
              : record.status === AttendanceStatus.EXCUSED
                ? 'EXCUSED'
                : null;
      if (event) {
        await this.notifications.notifyAttendanceEvent(schoolId, record.id, event, {
          actorId,
          source: 'MANUAL',
        });
      }
      if (record.checkOutTime) {
        await this.notifications.notifyAttendanceEvent(schoolId, record.id, 'CLOCK_OUT', {
          actorId,
          source: 'MANUAL',
        });
      }
      return;
    }

    const correctionKey = record.updatedAt
      ? new Date(record.updatedAt).toISOString()
      : undefined;
    await this.notifications.notifyAttendanceEvent(schoolId, record.id, 'CORRECTED', {
      actorId,
      source: 'MANUAL',
      correctionKey,
    });
    const checkOutAdded =
      record.checkOutTime && !result.previousCheckOutTime;
    if (checkOutAdded) {
      await this.notifications.notifyAttendanceEvent(schoolId, record.id, 'CLOCK_OUT', {
        actorId,
        source: 'MANUAL',
      });
    }
  }

  async bulkMarkAttendance(schoolId: string, sessionId: string, dto: BulkMarkAttendanceDto, actor: { id: string; roles?: string[] }) {
    const actorId = actor.id;
    const session = await this.prisma.attendanceSession.findFirst({
      where: { id: sessionId, schoolId },
    });
    if (!session) throw new NotFoundException('Attendance session not found');

    const scope = await this.access.resolve(schoolId, actor);
    if (!scope.unrestricted) this.assertSessionAccess(scope, session);

    if (!Array.isArray(dto.records) || dto.records.length === 0) {
      throw new BadRequestException('At least one attendance record is required.');
    }
    const studentIds = dto.records.map((record) => record.studentId);
    if (new Set(studentIds).size !== studentIds.length) {
      throw new BadRequestException('Duplicate student entries are not allowed in one attendance submission.');
    }
    if (session.status === AttendanceSessionStatus.CANCELLED) {
      throw new BadRequestException('Attendance session has been cancelled.');
    }
    if (session.status === AttendanceSessionStatus.LOCKED && !this.isManager(scope)) {
      throw new ForbiddenException('Attendance session is locked. Only an administrator can correct it.');
    }

    const policy = await this.policy.getPolicy(schoolId);

    const results = await this.prisma.$transaction(async (tx) => {
      const enrollmentMap = new Map<string, any>();
      const missingStudentIds: string[] = [];
      for (const record of dto.records) {
        const enrollment = await tx.enrollment.findFirst({
          where: {
            studentId: record.studentId,
            academicYearId: session.academicYearId,
            schoolId,
            classId: session.classId,
            sectionId:
              session.sectionId || (!scope.unrestricted ? { in: scope.sectionIds } : undefined),
            status: 'ACTIVE',
          },
        });
        if (!enrollment) missingStudentIds.push(record.studentId);
        else enrollmentMap.set(record.studentId, enrollment);
      }
      if (missingStudentIds.length > 0) {
        throw new BadRequestException(
          `Student${missingStudentIds.length === 1 ? '' : 's'} not enrolled for this class/session: ${missingStudentIds.join(', ')}`,
        );
      }

      const writtenRecords: ManualWriteResult[] = [];
      for (const record of dto.records) {
        const enrollment = enrollmentMap.get(record.studentId);

        const existing = await tx.studentAttendance.findUnique({
          where: {
            attendanceSessionId_studentId: {
              attendanceSessionId: sessionId,
              studentId: record.studentId,
            },
          },
        });

        const written = await this.writeManualRecord(
          tx,
          session,
          scope,
          policy,
          enrollment.id,
          record,
          existing,
          actorId,
          dto.correctionReason,
        );
        writtenRecords.push(written);
      }

      await this.audit.log(
        {
          userId: actorId,
          schoolId,
          action: 'ATTENDANCE_BULK_MARKED',
          module: 'ATTENDANCE',
          resourceId: sessionId,
          metadata: {
            count: dto.records.length,
            changed: writtenRecords.filter((entry) => entry.changed).length,
            created: writtenRecords.filter((entry) => entry.created).length,
            corrected: writtenRecords.filter((entry) => entry.changed && !entry.created).length,
          },
        },
        tx,
      );

      return writtenRecords;
    });

    for (const written of results) {
      await this.dispatchManualNotifications(schoolId, written, actorId);
    }

    this.gateway.broadcastToSchool(schoolId, 'ATTENDANCE_UPDATED', { sessionId });

    return results.map((entry) => entry.record);
  }

  async updateSessionStatus(schoolId: string, id: string, status: AttendanceSessionStatus, actor: { id: string; roles?: string[] }) {
    const actorId = actor.id;
    const session = await this.prisma.attendanceSession.findFirst({
      where: { id, schoolId },
    });
    if (!session) throw new NotFoundException('Session not found');

    const scope = await this.access.resolve(schoolId, actor);
    if (!scope.unrestricted) this.assertSessionAccess(scope, session);

    const updated = await this.prisma.attendanceSession.update({
      where: { id },
      data: { status },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: `ATTENDANCE_SESSION_${status}`,
      module: 'ATTENDANCE',
      resourceId: id,
    });

    return updated;
  }

  private buildRecordWhere(schoolId: string, filters: any = {}, scope?: TeacherScope | null): Prisma.StudentAttendanceWhereInput {
    const {
      search,
      status,
      classId,
      sectionId,
      subjectId,
      studentId,
      startDate,
      endDate,
      date,
      source,
      academicYearId,
      termId,
    } = filters || {};
    const dateFilter: any = {};
    const exactDate = typeof date === 'string' && date.trim() ? parseDateKey(date) : null;
    if (exactDate && !Number.isNaN(exactDate.getTime())) {
      dateFilter.gte = exactDate;
      dateFilter.lte = exactDate;
    }
    if (startDate) {
      const start = parseDateKey(startDate);
      if (!Number.isNaN(start.getTime())) dateFilter.gte = start;
    }
    if (endDate) {
      const end = parseDateKey(endDate);
      if (!Number.isNaN(end.getTime())) dateFilter.lte = end;
    }
    const normalizedSource = Object.values(AttendanceSource).includes(
      String(source ?? '').toUpperCase() as AttendanceSource,
    )
      ? (String(source).toUpperCase() as AttendanceSource)
      : undefined;
    const normalizedStatus = ATTENDANCE_STATUSES.includes(
      String(status ?? '').toUpperCase() as AttendanceStatus,
    )
      ? (String(status).toUpperCase() as AttendanceStatus)
      : undefined;

    const sessionWhere: Prisma.AttendanceSessionWhereInput = {
      schoolId,
      classId: classId || undefined,
      sectionId: sectionId || undefined,
      subjectId: subjectId || undefined,
      academicYearId: academicYearId || undefined,
      termId: termId || undefined,
      date: Object.keys(dateFilter).length ? dateFilter : undefined,
    };
    const scopeSession = this.buildScopeSessionWhere(scope);
    if (scopeSession) {
      sessionWhere.AND = [scopeSession];
    }

    return {
      schoolId,
      status: normalizedStatus,
      source: normalizedSource,
      studentId: typeof studentId === 'string' && studentId.trim() ? studentId.trim() : undefined,
      student: search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { studentNumber: { contains: search, mode: 'insensitive' } },
            ],
          }
        : undefined,
      session: sessionWhere,
    };
  }

  async findRecords(schoolId: string, filters: any = {}, actor?: { id: string; roles?: string[] }) {
    const scope = actor ? await this.access.resolve(schoolId, actor) : null;

    return this.prisma.studentAttendance.findMany({
      where: this.buildRecordWhere(schoolId, filters, scope),
      include: {
        student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } },
        device: { select: { id: true, name: true, location: true, serialNumber: true } },
        session: {
          include: {
            class: { select: { id: true, name: true } },
            section: { select: { id: true, name: true } },
            subject: { select: { id: true, name: true, code: true } },
          },
        },
      },
      orderBy: [{ session: { date: 'desc' } }, { student: { lastName: 'asc' } }],
      take: 1000,
    });
  }

  async getRecordHistory(schoolId: string, attendanceId: string, actor: { id: string; roles?: string[] }) {
    const record = await this.prisma.studentAttendance.findFirst({
      where: { id: attendanceId, schoolId },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } },
        session: {
          select: {
            id: true,
            date: true,
            academicYearId: true,
            termId: true,
            class: { select: { id: true, name: true } },
            section: { select: { id: true, name: true } },
            subject: { select: { id: true, name: true } },
          },
        },
        device: { select: { id: true, name: true, serialNumber: true } },
      },
    });
    if (!record) throw new NotFoundException('Attendance record not found');

    const scope = await this.access.resolve(schoolId, actor);
    if (!scope.unrestricted) {
      this.assertSessionAccess(scope, {
        classId: (record.session as any).class.id,
        sectionId: (record.session as any).section?.id ?? null,
        subjectId: (record.session as any).subject?.id ?? null,
        academicYearId: (record.session as any).academicYearId ?? null,
        termId: (record.session as any).termId ?? null,
      });
    }

    const history = await this.prisma.attendanceRecordHistory.findMany({
      where: { schoolId, attendanceId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { record, history };
  }

  async findSessions(schoolId: string, filters: any = {}, actor?: { id: string; roles?: string[] }) {
    const where: any = { schoolId };
    for (const key of ['classId', 'sectionId', 'subjectId', 'academicYearId', 'termId', 'status'] as const) {
      const value = filters?.[key];
      if (typeof value === 'string' && value.trim()) where[key] = value.trim();
    }
    const scope = actor ? await this.access.resolve(schoolId, actor) : null;
    const scopeSession = this.buildScopeSessionWhere(scope);
    if (scopeSession) {
      where.AND = [scopeSession];
    }

    const date = typeof filters?.date === 'string' ? filters.date.trim() : '';
    if (date) {
      const start = parseDateKey(date);
      if (!Number.isNaN(start.getTime())) {
        where.date = start;
      }
    }

    return this.prisma.attendanceSession.findMany({
      where,
      include: {
        class: true,
        section: true,
        subject: true,
        // Teacher and academic-period linkage must be visible in the UI so an
        // operator can confirm which teacher and period a register belongs to.
        teacher: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
        academicYear: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
        _count: {
          select: { records: true },
        },
      },
      orderBy: { date: 'desc' },
      take: Math.min(500, Math.max(1, Number(filters?.take) || 200)),
    });
  }

  async getSessionWithRecords(schoolId: string, id: string, actor?: { id: string; roles?: string[] }) {
    const session = await this.prisma.attendanceSession.findFirst({
      where: { id, schoolId },
      include: {
        class: true,
        section: true,
        subject: true,
        teacher: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
        academicYear: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
        records: {
          include: {
            student: true,
            device: { select: { id: true, name: true } },
            history: {
              orderBy: { createdAt: 'desc' },
              take: 20,
            },
          },
        },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) this.assertSessionAccess(scope, session);
    }
    return session;
  }

  async getPolicyForSchool(schoolId: string) {
    return this.policy.getPolicy(schoolId);
  }

  async updatePolicyForSchool(schoolId: string, body: any, actorId: string) {
    return this.policy.updatePolicy(schoolId, body, actorId);
  }

  private bucketKey(record: any, period: string, timezone: string): { key: string; label: string } {
    const date = new Date(record.session.date);
    const keyDate = Number.isNaN(date.getTime()) ? String(record.session.date) : date.toISOString().slice(0, 10);
    if (period === 'weekly') {
      const d = new Date(`${keyDate}T00:00:00.000Z`);
      const day = d.getUTCDay() || 7;
      d.setUTCDate(d.getUTCDate() - day + 1);
      const weekKey = d.toISOString().slice(0, 10);
      return { key: `week-${weekKey}`, label: `Week of ${weekKey}` };
    }
    if (period === 'monthly') {
      const month = keyDate.slice(0, 7);
      return { key: month, label: month };
    }
    if (period === 'term') {
      const term = record.session.term;
      if (term?.id) {
        return {
          key: term.id,
          label: term.name || `${String(term.startDate ?? '').slice(0, 10)} - ${String(term.endDate ?? '').slice(0, 10)}`,
        };
      }
      return { key: 'unassigned-term', label: 'Unassigned term' };
    }
    return { key: keyDate, label: keyDate };
  }

  async getReport(
    schoolId: string,
    filters: any = {},
    actor?: { id: string; roles?: string[] },
    options: { allRecords?: boolean } = {},
  ) {
    const scope = actor ? await this.access.resolve(schoolId, actor) : null;
    const policy = await this.policy.getPolicy(schoolId);
    const periodRaw = String(filters?.period ?? 'daily').toLowerCase();
    const period = ['daily', 'weekly', 'monthly', 'term'].includes(periodRaw) ? periodRaw : 'daily';
    // Audit reports must cover the whole filtered range; the old 5000-row cap
    // silently dropped records for larger schools and distorted every total.
    const records = await this.prisma.studentAttendance.findMany({
      where: this.buildRecordWhere(schoolId, filters, scope),
      select: {
        id: true,
        status: true,
        source: true,
        checkInTime: true,
        checkOutTime: true,
        minutesLate: true,
        reason: true,
        remarks: true,
        correctionReason: true,
        studentId: true,
        student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } },
        device: { select: { id: true, name: true, serialNumber: true } },
        session: {
          select: {
            id: true,
            date: true,
            termId: true,
            classId: true,
            sectionId: true,
            subjectId: true,
            class: { select: { id: true, name: true } },
            section: { select: { id: true, name: true } },
            subject: { select: { id: true, name: true } },
            term: { select: { id: true, name: true, startDate: true, endDate: true } },
          },
        },
      },
      orderBy: [{ session: { date: 'desc' } }, { student: { lastName: 'asc' } }],
    });
    const { effective: effectiveRecords, dataQuality } = collapseDailyAttendance(records);
    const computedSummary = summarizeAttendanceRecords(records);

    const summary: any = {
      totalRecords: effectiveRecords.length,
      rawRecords: records.length,
      present: 0,
      absent: 0,
      late: 0,
      excused: 0,
      leftEarly: 0,
      authorizedAbsence: 0,
      other: 0,
      attendanceRate: 0,
      absenceRate: 0,
      rates: computedSummary.rates,
      denominator: computedSummary.denominator,
      rateRule: computedSummary.rateRule,
      source: { MANUAL: 0, BIOMETRIC: 0, SYSTEM: 0 } as Record<string, number>,
      manual: 0,
      biometric: 0,
      system: 0,
      missingClockOut: 0,
    };
    const buckets = new Map<string, { key: string; label: string; present: number; absent: number; late: number; excused: number; leftEarly: number; authorizedAbsence: number; total: number; manual: number; biometric: number; system: number }>();
    const classMap = new Map<string, { classId: string; className: string; present: number; absent: number; late: number; excused: number; leftEarly: number; authorizedAbsence: number; total: number; manual: number; biometric: number }>();

    for (const record of effectiveRecords) {
      const status = String(record.status);
      if (status === 'PRESENT') summary.present += 1;
      else if (status === 'ABSENT') summary.absent += 1;
      else if (status === 'LATE') summary.late += 1;
      else if (status === 'EXCUSED') summary.excused += 1;
      else if (status === 'LEFT_EARLY') summary.leftEarly += 1;
      else if (status === 'AUTHORIZED_ABSENCE') summary.authorizedAbsence += 1;
      else summary.other += 1;

      const source = String(record.source);
      summary.source[source] = (summary.source[source] ?? 0) + 1;
      if (source === 'MANUAL') summary.manual += 1;
      if (source === 'BIOMETRIC') summary.biometric += 1;
      if (source === 'SYSTEM') summary.system += 1;
      if (record.checkInTime && !record.checkOutTime) summary.missingClockOut += 1;

      const bucket = this.bucketKey(record, period, policy.timezone);
      const row = buckets.get(bucket.key) ?? {
        key: bucket.key,
        label: bucket.label,
        present: 0,
        absent: 0,
        late: 0,
        excused: 0,
        leftEarly: 0,
        authorizedAbsence: 0,
        total: 0,
        manual: 0,
        biometric: 0,
        system: 0,
      };
      row.total += 1;
      if (status === 'PRESENT') row.present += 1;
      else if (status === 'ABSENT') row.absent += 1;
      else if (status === 'LATE') row.late += 1;
      else if (status === 'EXCUSED') row.excused += 1;
      else if (status === 'LEFT_EARLY') row.leftEarly += 1;
      else if (status === 'AUTHORIZED_ABSENCE') row.authorizedAbsence += 1;
      if (source === 'MANUAL') row.manual += 1;
      if (source === 'BIOMETRIC') row.biometric += 1;
      if (source === 'SYSTEM') row.system += 1;
      buckets.set(bucket.key, row);

      const classInfo = record.session.class;
      const classRow = classMap.get(classInfo.id) ?? {
        classId: classInfo.id,
        className: classInfo.name,
        present: 0,
        absent: 0,
        late: 0,
        excused: 0,
        leftEarly: 0,
        authorizedAbsence: 0,
        total: 0,
        manual: 0,
        biometric: 0,
      };
      classRow.total += 1;
      if (status === 'PRESENT') classRow.present += 1;
      else if (status === 'ABSENT') classRow.absent += 1;
      else if (status === 'LATE') classRow.late += 1;
      else if (status === 'EXCUSED') classRow.excused += 1;
      else if (status === 'LEFT_EARLY') classRow.leftEarly += 1;
      else if (status === 'AUTHORIZED_ABSENCE') classRow.authorizedAbsence += 1;
      if (source === 'MANUAL') classRow.manual += 1;
      if (source === 'BIOMETRIC') classRow.biometric += 1;
      classMap.set(classInfo.id, classRow);
    }

    summary.attendanceRate = computedSummary.attendanceRate;
    summary.absenceRate = computedSummary.absenceRate;

    const breakdown = Array.from(buckets.values())
      .map((row) => ({
        ...row,
        attendanceRate: row.total
          ? Number((((row.present + row.late + row.leftEarly) / row.total) * 100).toFixed(1))
          : 0,
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
    const classBreakdown = Array.from(classMap.values())
      .map((row) => ({
        ...row,
        attendanceRate: row.total ? Number((((row.present + row.late + row.leftEarly) / row.total) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => a.className.localeCompare(b.className));

    const targetDateKey =
      (typeof filters?.date === 'string' && filters.date.trim()) ||
      (typeof filters?.endDate === 'string' && filters.endDate.trim()) ||
      schoolDateKey(new Date(), policy.timezone);
    const targetDate = parseDateKey(targetDateKey);
    const academicYearId = filters?.academicYearId || policy.academicYearId;
    let notClockedIn: { date: string; count: number; items: any[] } = { date: targetDateKey, count: 0, items: [] };
    let missingAttendance: { date: string; count: number; items: any[] } = { date: targetDateKey, count: 0, items: [] };
    if (academicYearId) {
      // Restricted teachers must never receive enrollment lists for classes or
      // sections outside their assignments, even when they pass an explicit
      // classId/sectionId filter that names another section.
      const enrollmentScope =
        scope && !scope.unrestricted
          ? {
              OR: scope.assignments.map((assignment) => ({
                classId: assignment.classId,
                sectionId: assignment.sectionId,
                academicYearId: assignment.academicYearId,
              })),
            }
          : null;
      const enrollments = await this.prisma.enrollment.findMany({
        where: {
          schoolId,
          academicYearId,
          status: 'ACTIVE',
          classId: filters?.classId || undefined,
          sectionId:
            filters?.sectionId ||
            (scope && !scope.unrestricted ? { in: scope.sectionIds } : undefined),
          ...(enrollmentScope ? { AND: [enrollmentScope] } : {}),
        },
        select: {
          studentId: true,
          student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } },
          class: { select: { id: true, name: true } },
          section: { select: { id: true, name: true } },
        },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      });
      const dayScope = this.buildScopeSessionWhere(scope);
      const dayRecords = enrollments.length
        ? await this.prisma.studentAttendance.findMany({
            where: {
              schoolId,
              studentId: { in: enrollments.map((row) => row.studentId) },
              session: {
                schoolId,
                date: targetDate,
                academicYearId,
                ...(dayScope ? { AND: [dayScope] } : {}),
              },
            },
            select: { studentId: true, status: true, checkInTime: true },
          })
        : [];
      const clockedStudentIds = new Set(
        dayRecords
          .filter((row) => row.status === AttendanceStatus.PRESENT || row.status === AttendanceStatus.LATE)
          .map((row) => row.studentId),
      );
      const recordedStudentIds = new Set(dayRecords.map((row) => row.studentId));
      const mapItem = (row: (typeof enrollments)[number]) => ({
        studentId: row.studentId,
        student: row.student,
        className: row.class.name,
        sectionName: row.section?.name ?? null,
      });
      const unclocked = enrollments.filter((row) => !clockedStudentIds.has(row.studentId));
      const unrecorded = enrollments.filter((row) => !recordedStudentIds.has(row.studentId));
      notClockedIn = {
        date: targetDateKey,
        count: unclocked.length,
        items: unclocked.slice(0, 200).map(mapItem),
      };
      missingAttendance = {
        date: targetDateKey,
        count: unrecorded.length,
        items: unrecorded.slice(0, 200).map(mapItem),
      };
    }

    const studentHistory = filters?.studentId
      ? effectiveRecords.map((record) => ({
          id: record.id,
          date: record.session.date,
          status: record.status,
          source: record.source,
          checkInTime: record.checkInTime,
          checkOutTime: record.checkOutTime,
          minutesLate: record.minutesLate,
          reason: record.reason,
          correctionReason: record.correctionReason,
          className: record.session.class.name,
          sectionName: record.session.section?.name ?? null,
        }))
      : undefined;

    const buildPeriodBuckets = (bucketPeriod: 'daily' | 'weekly' | 'monthly') => {
      const map = new Map<string, { key: string; label: string; present: number; absent: number; late: number; excused: number; leftEarly: number; authorizedAbsence: number; total: number; manual: number; biometric: number; system: number }>();
      for (const record of effectiveRecords) {
        const bucket = this.bucketKey(record, bucketPeriod, policy.timezone);
        const row = map.get(bucket.key) ?? {
          key: bucket.key,
          label: bucket.label,
          present: 0,
          absent: 0,
          late: 0,
          excused: 0,
          leftEarly: 0,
          authorizedAbsence: 0,
          total: 0,
          manual: 0,
          biometric: 0,
          system: 0,
        };
        const status = String(record.status);
        row.total += 1;
        if (status === 'PRESENT') row.present += 1;
        else if (status === 'ABSENT') row.absent += 1;
        else if (status === 'LATE') row.late += 1;
        else if (status === 'EXCUSED') row.excused += 1;
        else if (status === 'LEFT_EARLY') row.leftEarly += 1;
        else if (status === 'AUTHORIZED_ABSENCE') row.authorizedAbsence += 1;
        const source = String(record.source);
        if (source === 'MANUAL') row.manual += 1;
        if (source === 'BIOMETRIC') row.biometric += 1;
        if (source === 'SYSTEM') row.system += 1;
        map.set(bucket.key, row);
      }
      return Array.from(map.values())
        .map((row) => ({
          ...row,
          attendanceRate: row.total ? Number((((row.present + row.late + row.leftEarly) / row.total) * 100).toFixed(1)) : 0,
        }))
        .sort((a, b) => a.key.localeCompare(b.key));
    };

    const dailyTrend = buildPeriodBuckets('daily');
    const weeklyTrend = buildPeriodBuckets('weekly');
    const monthlyTrend = buildPeriodBuckets('monthly');

    const SOURCES = ['MANUAL', 'BIOMETRIC', 'SYSTEM'];
    const sourceStats = SOURCES.map((sourceName) => {
      const scoped = effectiveRecords.filter((record) => String(record.source) === sourceName);
      const count = (statusName: string) =>
        scoped.filter((record) => String(record.status) === statusName).length;
      const present = count('PRESENT');
      const late = count('LATE');
      return {
        source: sourceName,
        total: scoped.length,
        present,
        late,
        absent: count('ABSENT'),
        excused: count('EXCUSED'),
        leftEarly: count('LEFT_EARLY'),
        authorizedAbsence: count('AUTHORIZED_ABSENCE'),
        attendanceRate: scoped.length
          ? Number((((present + late + count('LEFT_EARLY')) / scoped.length) * 100).toFixed(1))
          : 0,
      };
    });
    const biometricStats = sourceStats.find((row) => row.source === 'BIOMETRIC')!;
    const manualStats = sourceStats.find((row) => row.source === 'MANUAL')!;

    const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const lateWeekdays = weekdayNames.map((name) => ({
      weekday: name,
      count: 0,
      totalMinutesLate: 0,
      averageMinutesLate: 0,
    }));
    const lateStudentMap = new Map<string, { studentId: string; studentName: string; className: string; lateCount: number; totalMinutesLate: number }>();
    let totalLateMinutes = 0;
    const lateRecords = effectiveRecords.filter((record) => String(record.status) === 'LATE');
    for (const record of lateRecords) {
      const minutes = Number(record.minutesLate || 0);
      totalLateMinutes += minutes;
      const day = record.session.date instanceof Date ? record.session.date.getUTCDay() : new Date(record.session.date).getUTCDay();
      const dayRow = lateWeekdays[day];
      if (dayRow) {
        dayRow.count += 1;
        dayRow.totalMinutesLate += minutes;
      }
      const student = record.student;
      const existing = lateStudentMap.get(student.id) ?? {
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`.trim(),
        className: record.session.class.name,
        lateCount: 0,
        totalMinutesLate: 0,
      };
      existing.lateCount += 1;
      existing.totalMinutesLate += minutes;
      lateStudentMap.set(student.id, existing);
    }
    lateWeekdays.forEach((row) => {
      row.averageMinutesLate = row.count ? Number((row.totalMinutesLate / row.count).toFixed(1)) : 0;
    });
    const latePatterns = {
      totalLate: lateRecords.length,
      averageMinutesLate: lateRecords.length
        ? Number((totalLateMinutes / lateRecords.length).toFixed(1))
        : 0,
      byWeekday: lateWeekdays,
      topStudents: Array.from(lateStudentMap.values())
        .map((row) => ({
          ...row,
          averageMinutesLate: row.lateCount
            ? Number((row.totalMinutesLate / row.lateCount).toFixed(1))
            : 0,
        }))
        .sort((a, b) => b.lateCount - a.lateCount || a.studentName.localeCompare(b.studentName))
        .slice(0, 10),
    };

    const absenceStudentMap = new Map<
      string,
      { studentId: string; studentName: string; className: string; studentNumber: string; totalRecords: number; absences: number; late: number; present: number }
    >();
    for (const record of effectiveRecords) {
      const student = record.student;
      const row = absenceStudentMap.get(student.id) ?? {
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`.trim(),
        className: record.session.class.name,
        studentNumber: student.studentNumber,
        totalRecords: 0,
        absences: 0,
        late: 0,
        present: 0,
      };
      row.totalRecords += 1;
      const status = String(record.status);
      if (status === 'ABSENT') row.absences += 1;
      if (status === 'LATE') row.late += 1;
      if (status === 'PRESENT') row.present += 1;
      absenceStudentMap.set(student.id, row);
    }
    const absenceFrequency = Array.from(absenceStudentMap.values())
      .map((row) => ({
        ...row,
        absenceRate: row.totalRecords
          ? Number(((row.absences / row.totalRecords) * 100).toFixed(1))
          : 0,
        chronic: row.absences >= 3,
      }))
      .filter((row) => row.absences > 0)
      .sort((a, b) => b.absences - a.absences || b.absenceRate - a.absenceRate || a.studentName.localeCompare(b.studentName))
      .slice(0, 100);

    const report: any = {
      generatedAt: new Date().toISOString(),
      period,
      filters: {
        startDate: filters?.startDate || null,
        endDate: filters?.endDate || null,
        date: filters?.date || null,
        academicYearId: filters?.academicYearId || null,
        termId: filters?.termId || null,
        classId: filters?.classId || null,
        sectionId: filters?.sectionId || null,
        subjectId: filters?.subjectId || null,
        studentId: filters?.studentId || null,
        source: filters?.source || null,
      },
      policy: {
        timezone: policy.timezone,
        startTime: policy.startTime,
        openingTime: policy.openingTime,
        closingTime: policy.closingTime,
        deadlineTime: policy.deadlineTime,
        lateGraceMinutes: policy.lateGraceMinutes,
        requireClockOut: policy.requireClockOut || policy.requireBiometricClockOut,
      },
      summary,
      dataQuality,
      breakdown,
      classBreakdown,
      daily: dailyTrend,
      weekly: weeklyTrend,
      monthly: monthlyTrend,
      classComparison: classBreakdown,
      latePatterns,
      absenceFrequency,
      sourceStats,
      biometricVsManual: {
        manual: manualStats,
        biometric: biometricStats,
        system: sourceStats.find((row) => row.source === 'SYSTEM'),
        biometricShare:
          summary.biometric + summary.manual
            ? Number(((summary.biometric / (summary.biometric + summary.manual)) * 100).toFixed(1))
            : 0,
      },
      notClockedIn,
      missingAttendance,
      studentHistory,
      records: effectiveRecords.slice(0, 1000).map((record) => ({
        id: record.id,
        date: record.session.date,
        status: record.status,
        source: record.source,
        checkInTime: record.checkInTime,
        checkOutTime: record.checkOutTime,
        minutesLate: record.minutesLate,
        remarks: record.remarks,
        correctionReason: record.correctionReason,
        student: record.student,
        className: record.session.class.name,
        sectionName: record.session.section?.name ?? null,
        subjectName: record.session.subject?.name ?? null,
        deviceName: record.device?.name ?? null,
      })),
    };

    if (options.allRecords) {
      report.records = effectiveRecords.map((record) => ({
        id: record.id,
        date: record.session.date,
        status: record.status,
        source: record.source,
        checkInTime: record.checkInTime,
        checkOutTime: record.checkOutTime,
        minutesLate: record.minutesLate,
        remarks: record.remarks,
        correctionReason: record.correctionReason,
        student: record.student,
        className: record.session.class.name,
        sectionName: record.session.section?.name ?? null,
        subjectName: record.session.subject?.name ?? null,
        deviceName: record.device?.name ?? null,
      }));
    }

    // Attendance analytics and charts are computed by the Python sidecar
    // (pandas + numpy + matplotlib). If it is offline the report is still
    // returned with an explicit warning instead of pretending analytics ran.
    report.analyticsEngine = 'unavailable';
    report.analytics = null;
    report.analyticsWarning = null;
    if (this.python) {
      const school = await this.prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } });
      const analytics = await this.python.analyzeAttendance({
        schoolName: school?.name || 'School',
        period,
        timezone: policy.timezone,
        filters: report.filters,
        dataQuality,
        records: effectiveRecords.map((record) => ({
          date: this.bucketKey(record, 'daily', policy.timezone).key,
          status: String(record.status),
          source: String(record.source),
          minutesLate: record.minutesLate ?? 0,
          className: record.session.class.name,
          sectionName: record.session.section?.name ?? null,
          subjectName: record.session.subject?.name ?? null,
          studentId: record.student.id,
          studentName: `${record.student.firstName} ${record.student.lastName}`.trim(),
          studentNumber: record.student.studentNumber,
          checkInTime: record.checkInTime ? new Date(record.checkInTime).toISOString() : null,
          checkOutTime: record.checkOutTime ? new Date(record.checkOutTime).toISOString() : null,
        })),
      });
      if (analytics) {
        report.analytics = analytics;
        report.analyticsEngine = 'python';
      } else {
        report.analyticsWarning =
          'The Python analytics service is unavailable, so charts and Python analysis could not be generated. Start python-services and reload.';
      }
    } else {
      report.analyticsWarning = 'The Python analytics service is not configured.';
    }

    return report;
  }

  private reportCsv(report: any) {
    const rows: any[][] = [
      ['Date', 'Student', 'Student Number', 'Class', 'Section', 'Subject', 'Status', 'Source', 'Clock In', 'Clock Out', 'Minutes Late', 'Correction Reason', 'Remarks'],
      ...report.records.map((record: any) => [
        String(record.date).slice(0, 10),
        `${record.student.firstName} ${record.student.lastName}`,
        record.student.studentNumber,
        record.className,
        record.sectionName || '',
        record.subjectName || '',
        record.status,
        record.source,
        record.checkInTime ? new Date(record.checkInTime).toLocaleString() : '',
        record.checkOutTime ? new Date(record.checkOutTime).toLocaleString() : '',
        record.minutesLate ?? '',
        record.correctionReason || '',
        record.remarks || '',
      ]),
    ];
    return rows
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
  }

  async exportReportCsv(schoolId: string, filters: any = {}, actor?: { id: string; roles?: string[] }) {
    const report = await this.getReport(schoolId, { ...filters, period: 'daily' }, actor, { allRecords: true });
    return {
      filename: `attendance-report-${report.filters.startDate || 'all'}-${report.filters.endDate || 'all'}.csv`,
      csv: this.reportCsv(report),
    };
  }

  async exportReportExcel(schoolId: string, filters: any = {}, actor?: { id: string; roles?: string[] }) {
    const report = await this.getReport(schoolId, { ...filters, period: 'daily' }, actor, { allRecords: true });
    const s = report.summary;
    const summaryRows: any[][] = [
      ['Metric', 'Value'],
      ['Generated At', report.generatedAt],
      ['Total Records', s.totalRecords],
      ['Present', s.present],
      ['Late', s.late],
      ['Absent', s.absent],
      ['Excused', s.excused],
      ['Left Early', s.leftEarly ?? 0],
      ['Authorized Absence', s.authorizedAbsence ?? 0],
      ['Attendance Rate (%)', s.attendanceRate],
      ['Absence Rate (%)', s.absenceRate ?? 0],
      ['Manual Records', s.manual],
      ['Biometric Records', s.biometric],
      ['System Records', s.system],
      ['Biometric Share (%)', report.biometricVsManual.biometricShare],
      ['Late Arrivals', report.latePatterns.totalLate],
      ['Average Minutes Late', report.latePatterns.averageMinutesLate],
    ];
    const periodSheet = (rows: any[]) => [
      ['Period', 'Total', 'Present', 'Late', 'Absent', 'Excused', 'Attendance Rate (%)', 'Manual', 'Biometric', 'System'],
      ...rows.map((row) => [row.label, row.total, row.present, row.late, row.absent, row.excused, row.attendanceRate, row.manual, row.biometric, row.system]),
    ];
    const classRows: any[][] = [
      ['Class', 'Total', 'Present', 'Late', 'Absent', 'Excused', 'Attendance Rate (%)', 'Manual', 'Biometric'],
      ...report.classComparison.map((row: any) => [row.className, row.total, row.present, row.late, row.absent, row.excused, row.attendanceRate, row.manual, row.biometric]),
    ];
    const sourceRows: any[][] = [
      ['Source', 'Total', 'Present', 'Late', 'Absent', 'Excused', 'Attendance Rate (%)'],
      ...report.sourceStats.map((row: any) => [row.source, row.total, row.present, row.late, row.absent, row.excused, row.attendanceRate]),
    ];
    const lateRows: any[][] = [
      ['Weekday', 'Late Count', 'Total Minutes Late', 'Average Minutes Late'],
      ...report.latePatterns.byWeekday.map((row: any) => [row.weekday, row.count, row.totalMinutesLate, row.averageMinutesLate]),
      [],
      ['Student', 'Class', 'Late Count', 'Total Minutes Late', 'Average Minutes Late'],
      ...report.latePatterns.topStudents.map((row: any) => [row.studentName, row.className, row.lateCount, row.totalMinutesLate, row.averageMinutesLate]),
    ];
    const absenceRows: any[][] = [
      ['Student', 'Student Number', 'Class', 'Total Records', 'Absences', 'Late', 'Absence Rate (%)', 'Chronic'],
      ...report.absenceFrequency.map((row: any) => [row.studentName, row.studentNumber, row.className, row.totalRecords, row.absences, row.late, row.absenceRate, row.chronic ? 'YES' : 'NO']),
    ];
    const recordRows: any[][] = [
      ['Date', 'Student', 'Student Number', 'Class', 'Section', 'Subject', 'Status', 'Source', 'Clock In', 'Clock Out', 'Minutes Late', 'Correction Reason', 'Remarks'],
      ...report.records.map((record: any) => [
        String(record.date).slice(0, 10),
        `${record.student.firstName} ${record.student.lastName}`,
        record.student.studentNumber,
        record.className,
        record.sectionName || '',
        record.subjectName || '',
        record.status,
        record.source,
        record.checkInTime ? new Date(record.checkInTime).toISOString() : '',
        record.checkOutTime ? new Date(record.checkOutTime).toISOString() : '',
        record.minutesLate ?? '',
        record.correctionReason || '',
        record.remarks || '',
      ]),
    ];
    const buffer = buildXlsx([
      { name: 'Summary', rows: summaryRows },
      { name: 'Daily', rows: periodSheet(report.daily) },
      { name: 'Weekly', rows: periodSheet(report.weekly) },
      { name: 'Monthly', rows: periodSheet(report.monthly) },
      { name: 'Class Comparison', rows: classRows },
      { name: 'Manual vs Biometric', rows: sourceRows },
      { name: 'Late Patterns', rows: lateRows },
      { name: 'Absence Frequency', rows: absenceRows },
      { name: 'Records', rows: recordRows },
    ]);
    return {
      filename: `attendance-report-${report.filters.startDate || 'all'}-${report.filters.endDate || 'all'}.xlsx`,
      buffer,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  async exportReportPdf(schoolId: string, filters: any = {}, actor?: { id: string; roles?: string[] }) {
    const report = await this.getReport(schoolId, { ...filters, period: 'daily' }, actor, { allRecords: true });
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { name: true },
    });
    const pdfService = this.pdf ?? new PdfService();
    const buffer = await pdfService.renderAttendanceReportPdf(report, school?.name || 'School');
    return {
      filename: `attendance-report-${report.filters.startDate || 'all'}-${report.filters.endDate || 'all'}.pdf`,
      buffer,
      contentType: 'application/pdf',
    };
  }
}
