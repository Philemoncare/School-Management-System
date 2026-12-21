import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  TEACHER_DUTY_DEFINITIONS,
  TEACHER_DUTY_LABELS,
  isTeacherDutyKey,
} from './teacher-duty.constants';

export interface WorkScoreComponent {
  key: 'tasks' | 'onTime' | 'attendance' | 'review';
  label: string;
  /** Percentage 0-100, or null when there is not enough data. */
  value: number | null;
  weight: number;
  detail: string;
}

@Injectable()
export class TeacherDutyService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  private async findTeacher(schoolId: string, teacherId: string) {
    const teacher = await this.prisma.teacher.findFirst({
      where: { id: teacherId, schoolId },
      select: { id: true, userId: true, firstName: true, lastName: true },
    });
    if (!teacher) throw new NotFoundException('Teacher not found');
    return teacher;
  }

  /** All duties for a teacher, newest first, plus the catalogue the UI offers. */
  async listForTeacher(schoolId: string, teacherId: string) {
    const teacher = await this.findTeacher(schoolId, teacherId);
    const duties = await this.prisma.teacherDuty.findMany({
      where: { schoolId, teacherId },
      orderBy: { createdAt: 'asc' },
    });

    return {
      teacherId: teacher.id,
      duties: duties.map((item) => ({
        ...item,
        label: TEACHER_DUTY_LABELS[item.duty] || item.duty,
      })),
      available: TEACHER_DUTY_DEFINITIONS,
    };
  }

  /** Replace the teacher's duty set. Empty array clears every duty. */
  async setForTeacher(
    schoolId: string,
    teacherId: string,
    duties: string[],
    actorId: string,
  ) {
    const teacher = await this.findTeacher(schoolId, teacherId);

    const requested = Array.from(
      new Set((Array.isArray(duties) ? duties : []).map((duty) => String(duty).trim().toUpperCase())),
    ).filter(Boolean);

    const unknown = requested.filter((duty) => !isTeacherDutyKey(duty));
    if (unknown.length) {
      throw new BadRequestException(
        `Unknown duty: ${unknown.join(', ')}. Allowed: ${TEACHER_DUTY_DEFINITIONS.map((d) => d.key).join(', ')}`,
      );
    }

    const current = await this.prisma.teacherDuty.findMany({
      where: { schoolId, teacherId },
      select: { id: true, duty: true },
    });
    const currentKeys = new Set(current.map((item) => item.duty));
    const keep = new Set(requested);

    const removed = current.filter((item) => !keep.has(item.duty));
    const added = requested.filter((duty) => !currentKeys.has(duty));

    await this.prisma.$transaction(async (tx) => {
      if (removed.length) {
        await tx.teacherDuty.deleteMany({
          where: { id: { in: removed.map((item) => item.id) } },
        });
      }
      if (added.length) {
        await tx.teacherDuty.createMany({
          data: added.map((duty) => ({
            schoolId,
            teacherId,
            duty,
            assignedById: actorId,
          })),
        });
      }
      if (added.length || removed.length) {
        await tx.auditLog.create({
          data: {
            userId: actorId,
            schoolId,
            action: 'TEACHER_DUTIES_UPDATED',
            module: 'TEACHERS',
            resourceId: teacherId,
            metadata: {
              added,
              removed: removed.map((item) => item.duty),
              duties: requested,
            },
          },
        });
      }
    });

    return this.listForTeacher(schoolId, teacherId);
  }

  /** Work summary for an overseer looking at one teacher. */
  async getForTeacher(schoolId: string, teacherId: string) {
    const teacher = await this.findTeacher(schoolId, teacherId);
    return this.getWorkSummary(teacher.id, teacher.userId || '', schoolId);
  }

  /** The signed-in teacher's own duties and work summary. */
  async getMyWorkspace(userId: string, schoolId: string) {
    const teacher = await this.prisma.teacher.findFirst({
      where: { userId, schoolId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        middleName: true,
        employeeId: true,
        email: true,
        phone: true,
        specialization: true,
        photoUrl: true,
        status: true,
        dateOfJoining: true,
        department: { select: { id: true, name: true } },
        position: { select: { id: true, name: true } },
      },
    });
    if (!teacher) throw new NotFoundException('Teacher profile not found');

    const [duties, summary] = await Promise.all([
      this.prisma.teacherDuty.findMany({
        where: { schoolId, teacherId: teacher.id },
        orderBy: { createdAt: 'asc' },
      }),
      this.getWorkSummary(teacher.id, userId, schoolId),
    ]);

    return {
      teacher,
      duties: duties.map((item) => ({
        ...item,
        label: TEACHER_DUTY_LABELS[item.duty] || item.duty,
        ...(TEACHER_DUTY_DEFINITIONS.find((def) => def.key === item.duty) || {}),
      })),
      available: TEACHER_DUTY_DEFINITIONS,
      summary,
    };
  }

  /**
   * A transparent 0-100 work score built from things the school can see:
   * task completion, on-time delivery, pupil attendance in the teacher's
   * classes and the latest performance review rating. Components without data
   * are dropped and the remaining weights re-normalised.
   */
  async getWorkSummary(teacherId: string, userId: string, schoolId: string) {
    const [assignments, tasks, sessions, scoresEntered, review] = await Promise.all([
      this.prisma.teacherAssignment.findMany({
        where: { teacherId, status: 'ACTIVE' },
        select: {
          subjectId: true,
          sectionId: true,
          subject: { select: { name: true } },
          section: { select: { id: true, name: true, class: { select: { name: true } } } },
        },
      }),
      this.prisma.teacherTask.findMany({
        where: { schoolId, assignedToId: userId },
        select: { status: true, dueDate: true, completedAt: true },
      }),
      this.prisma.attendanceSession.findMany({
        where: { schoolId, teacherId },
        select: { records: { select: { status: true } } },
      }),
      this.prisma.studentAssessmentScore.count({
        where: { schoolId, enteredBy: userId },
      }),
      this.prisma.performanceReview.findFirst({
        where: { teacherId },
        orderBy: { reviewDate: 'desc' },
        select: { rating: true, reviewPeriod: true, reviewDate: true, status: true },
      }),
    ]);

    const sections = new Map<string, string>();
    for (const item of assignments) {
      if (item.section) {
        const name = [item.section.class?.name, item.section.name].filter(Boolean).join(' · ');
        sections.set(item.section.id, name);
      }
    }
    const subjects = new Set(assignments.map((item) => item.subject?.name).filter(Boolean));

    const relevantTasks = tasks.filter((task) => task.status !== 'CANCELLED');
    const finishedTasks = relevantTasks.filter(
      (task) => task.status === 'COMPLETED' || task.status === 'SUBMITTED_FOR_REVIEW',
    );
    const completedTasks = relevantTasks.filter((task) => task.status === 'COMPLETED');
    const onTimeTasks = completedTasks.filter(
      (task) => task.completedAt && task.dueDate && task.completedAt <= task.dueDate,
    );

    const statuses = sessions.flatMap((session) =>
      session.records.map((record) => record.status),
    );
    const presentLike = statuses.filter(
      (status) => status === 'PRESENT' || status === 'LATE',
    ).length;

    const taskRate = relevantTasks.length
      ? Math.round((finishedTasks.length / relevantTasks.length) * 100)
      : null;
    const onTimeRate = completedTasks.length
      ? Math.round((onTimeTasks.length / completedTasks.length) * 100)
      : null;
    const attendanceRate = statuses.length
      ? Math.round((presentLike / statuses.length) * 100)
      : null;
    const reviewRate =
      review?.rating != null ? Math.round((Number(review.rating) / 5) * 100) : null;

    const components: WorkScoreComponent[] = [
      {
        key: 'tasks',
        label: 'Task completion',
        value: taskRate,
        weight: 30,
        detail: `${finishedTasks.length} of ${relevantTasks.length} assigned tasks finished`,
      },
      {
        key: 'onTime',
        label: 'On-time delivery',
        value: onTimeRate,
        weight: 20,
        detail: `${onTimeTasks.length} of ${completedTasks.length} completed tasks met the deadline`,
      },
      {
        key: 'attendance',
        label: 'Class attendance',
        value: attendanceRate,
        weight: 20,
        detail: `${presentLike} of ${statuses.length} recorded pupils were present or late`,
      },
      {
        key: 'review',
        label: 'Performance review',
        value: reviewRate,
        weight: 30,
        detail: review?.rating != null
          ? `${Number(review.rating).toFixed(1)} / 5${review.reviewPeriod ? ` · ${review.reviewPeriod}` : ''}`
          : 'No review recorded yet',
      },
    ];

    const scored = components.filter((component) => component.value !== null);
    const weightTotal = scored.reduce((sum, component) => sum + component.weight, 0);
    const score = weightTotal
      ? Math.round(
          scored.reduce(
            (sum, component) => sum + (component.value as number) * component.weight,
            0,
          ) / weightTotal,
        )
      : null;

    return {
      score,
      band:
        score === null ? 'NO_DATA' : score >= 85 ? 'EXCELLENT' : score >= 70 ? 'GOOD' : score >= 50 ? 'FAIR' : 'NEEDS_SUPPORT',
      classes: sections.size,
      subjects: subjects.size,
      students: await this.prisma.enrollment.count({
        where: {
          status: 'ACTIVE',
          sectionId: { in: Array.from(sections.keys()) },
        },
      }),
      scoresEntered,
      attendanceSessions: sessions.length,
      tasks: {
        total: relevantTasks.length,
        completed: completedTasks.length,
        onTime: onTimeTasks.length,
        overdue: relevantTasks.filter(
          (task) =>
            task.status !== 'COMPLETED' &&
            task.status !== 'CANCELLED' &&
            task.dueDate < new Date(),
        ).length,
      },
      review: review || null,
      components,
      generatedAt: new Date().toISOString(),
    };
  }
}
