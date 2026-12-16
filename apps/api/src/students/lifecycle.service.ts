import { Injectable, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../workflow/events/outbox.service';
import { DomainEvent } from '../workflow/events/domain-event';
import { EnrollmentStatus, StudentStatus } from '@prisma/client';
import { BulkStudentStatusDto } from './dto/bulk-student-status.dto';

const LEAVING_STATUSES: StudentStatus[] = [
  StudentStatus.WITHDRAWN,
  StudentStatus.TRANSFERRED,
  StudentStatus.GRADUATED,
];

const ENROLLMENT_ON_LEAVE: Partial<Record<StudentStatus, EnrollmentStatus>> = {
  WITHDRAWN: EnrollmentStatus.WITHDRAWN,
  TRANSFERRED: EnrollmentStatus.TRANSFERRED,
  GRADUATED: EnrollmentStatus.COMPLETED,
};

@Injectable()
export class LifecycleService {
  private readonly logger = new Logger(LifecycleService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private outbox: OutboxService,
  ) {}

  async updateStatus(
    schoolId: string,
    studentId: string,
    newStatus: StudentStatus,
    reason?: string,
    actorId?: string,
  ) {
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, schoolId },
    });
    if (!student) throw new NotFoundException('Student not found in this school');

    if (student.status === newStatus) return student;

    if (LEAVING_STATUSES.includes(newStatus) && !reason?.trim()) {
      throw new BadRequestException(
        'A reason is required when withdrawing, transferring, or graduating a student.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.student.update({
        where: { id: studentId },
        data: { status: newStatus },
      });

      const enrollmentStatus = ENROLLMENT_ON_LEAVE[newStatus];
      if (enrollmentStatus) {
        await tx.enrollment.updateMany({
          where: { schoolId, studentId, status: EnrollmentStatus.ACTIVE },
          data: { status: enrollmentStatus },
        });
      }

      await this.audit.log(
        {
          userId: actorId || 'SYSTEM',
          schoolId,
          action: `STUDENT_STATUS_${newStatus}`,
          module: 'STUDENTS',
          resourceId: studentId,
          metadata: { from: student.status, to: newStatus, reason },
        },
        tx,
      );

      await this.outbox.dispatch(
        new DomainEvent(
          `STUDENT_${newStatus}`,
          'STUDENT',
          studentId,
          { studentId, oldStatus: student.status, newStatus, reason },
          schoolId,
          actorId,
        ),
        tx,
      );

      return updated;
    });
  }

  /**
   * Applies the same status transition to many students of the active school.
   * Every student is processed independently so a single failure (student not in
   * this school, already in that status, ...) never blocks the rest of the batch.
   */
  async bulkUpdateStatus(
    schoolId: string,
    dto: BulkStudentStatusDto,
    actorId?: string,
  ) {
    const ids = Array.from(new Set(dto.studentIds));
    const reason = dto.reason?.trim() || undefined;

    if (LEAVING_STATUSES.includes(dto.status) && !reason) {
      throw new BadRequestException(
        'A reason is required when withdrawing, transferring, or graduating students.',
      );
    }

    const existing = await this.prisma.student.findMany({
      where: { schoolId, id: { in: ids } },
      select: { id: true, status: true },
    });
    const currentStatus = new Map(existing.map((s) => [s.id, s.status]));

    const results: Array<{
      studentId: string;
      success: boolean;
      unchanged?: boolean;
      message?: string;
    }> = [];

    for (const studentId of ids) {
      if (!currentStatus.has(studentId)) {
        results.push({
          studentId,
          success: false,
          message: 'Student not found in this school',
        });
        continue;
      }

      if (currentStatus.get(studentId) === dto.status) {
        results.push({ studentId, success: true, unchanged: true });
        continue;
      }

      try {
        await this.updateStatus(schoolId, studentId, dto.status, reason, actorId);
        results.push({ studentId, success: true });
      } catch (error: any) {
        const message =
          error?.response?.message ?? error?.message ?? 'Unable to update this student.';
        results.push({
          studentId,
          success: false,
          message: Array.isArray(message) ? message.join(', ') : String(message),
        });
      }
    }

    const updated = results.filter((r) => r.success && !r.unchanged).length;
    const unchanged = results.filter((r) => r.success && r.unchanged).length;
    const failed = results.filter((r) => !r.success).length;

    this.logger.log(
      `Bulk status change to ${dto.status} for school ${schoolId}: ${updated} updated, ${unchanged} unchanged, ${failed} failed`,
    );

    return {
      status: dto.status,
      total: ids.length,
      updated,
      unchanged,
      failed,
      results,
    };
  }
}
