import { Injectable, ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateEnrollmentDto, MoveStudentDto } from './dto/enrollment.dto';
import { AcademicYearStatus, EnrollmentStatus } from '@prisma/client';

const CLOSED_YEAR_STATUSES: AcademicYearStatus[] = [
  AcademicYearStatus.COMPLETED,
  AcademicYearStatus.ARCHIVED,
];

const REOPENABLE_STATUSES: EnrollmentStatus[] = [
  EnrollmentStatus.PENDING,
  EnrollmentStatus.TRANSFERRED,
  EnrollmentStatus.WITHDRAWN,
  EnrollmentStatus.CANCELLED,
];

@Injectable()
export class EnrollmentsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async enroll(schoolId: string, dto: CreateEnrollmentDto, actorId: string) {
    // Basic verification
    const student = await this.prisma.student.findFirst({ where: { id: dto.studentId, schoolId } });
    if (!student) throw new NotFoundException('Student not found');

    const year = await this.prisma.academicYear.findFirst({ where: { id: dto.academicYearId, schoolId } });
    if (!year) throw new NotFoundException('Academic year not found');
    if (CLOSED_YEAR_STATUSES.includes(year.status)) {
      throw new BadRequestException(
        `"${year.name}" is ${year.status.toLowerCase()} and its records are closed. Students cannot be enrolled into it.`,
      );
    }

    const clazz = await this.prisma.class.findFirst({ where: { id: dto.classId, schoolId } });
    if (!clazz) throw new NotFoundException('Class not found');

    if (dto.termId) {
      const term = await this.prisma.term.findFirst({
        where: { id: dto.termId, academicYearId: dto.academicYearId },
      });
      if (!term) throw new NotFoundException('Term not found in this academic year');
    }

    if (dto.sectionId) {
      const section = await this.prisma.section.findFirst({ where: { id: dto.sectionId, classId: dto.classId } });
      if (!section) throw new NotFoundException('Section not found in this class');
    }

    // The database allows a single enrollment per student / year / term.
    const existing = await this.prisma.enrollment.findFirst({
      where: {
        studentId: dto.studentId,
        academicYearId: dto.academicYearId,
        termId: dto.termId || null,
      },
    });

    if (existing) {
      if (existing.status === EnrollmentStatus.ACTIVE) {
        throw new ConflictException('Student already has an active enrollment for this period');
      }
      if (!REOPENABLE_STATUSES.includes(existing.status)) {
        throw new ConflictException(
          `This student already has a ${existing.status.toLowerCase()} enrollment for this period. Enroll them into a different academic year or term.`,
        );
      }

      const reopened = await this.prisma.enrollment.update({
        where: { id: existing.id },
        data: {
          classId: dto.classId,
          sectionId: dto.sectionId ?? null,
          status: dto.status ?? EnrollmentStatus.ACTIVE,
        },
      });

      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'STUDENT_ENROLLED',
        module: 'ENROLLMENTS',
        resourceId: reopened.id,
        metadata: { ...dto, previousStatus: existing.status },
      });

      return reopened;
    }

    const enrollment = await this.prisma.enrollment.create({
      data: { ...dto, schoolId, status: dto.status ?? EnrollmentStatus.ACTIVE },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_ENROLLED',
      module: 'ENROLLMENTS',
      resourceId: enrollment.id,
      metadata: dto,
    });

    return enrollment;
  }

  async findBySchool(schoolId: string) {
    return this.prisma.enrollment.findMany({
      where: { academicYear: { schoolId } },
      include: {
        student: true,
        academicYear: true,
        class: true,
        section: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findStudentHistory(schoolId: string, studentId: string) {
    return this.prisma.enrollment.findMany({
      where: { studentId, student: { schoolId } },
      include: {
        academicYear: true,
        term: true,
        class: true,
        section: true,
      },
      orderBy: { academicYear: { startDate: 'desc' } },
    });
  }

  async move(schoolId: string, id: string, dto: MoveStudentDto, actorId: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id, academicYear: { schoolId } },
      include: { academicYear: true },
    });
    if (!enrollment) throw new NotFoundException('Enrollment not found');

    if (
      enrollment.status !== EnrollmentStatus.ACTIVE &&
      enrollment.status !== EnrollmentStatus.PENDING
    ) {
      throw new BadRequestException(
        `Only active enrollments can be moved (this one is ${enrollment.status.toLowerCase()}).`,
      );
    }

    if (CLOSED_YEAR_STATUSES.includes(enrollment.academicYear.status)) {
      throw new BadRequestException(
        `"${enrollment.academicYear.name}" is ${enrollment.academicYear.status.toLowerCase()} and its records are closed.`,
      );
    }

    const newClass = await this.prisma.class.findFirst({
      where: { id: dto.newClassId, schoolId },
    });
    if (!newClass) throw new NotFoundException('Destination class not found');

    if (dto.newSectionId) {
      const section = await this.prisma.section.findFirst({
        where: { id: dto.newSectionId, classId: dto.newClassId },
      });
      if (!section) throw new NotFoundException('Destination section not found in this class');
    }

    const nextSectionId = dto.newSectionId ?? null;
    if (enrollment.classId === dto.newClassId && enrollment.sectionId === nextSectionId) {
      throw new BadRequestException('The student is already enrolled in that class and section.');
    }

    // A student can only hold one enrollment per academic year / term, so the record is
    // re-pointed instead of duplicated; the previous placement is kept in the audit trail.
    const moved = await this.prisma.enrollment.update({
      where: { id },
      data: {
        classId: dto.newClassId,
        sectionId: nextSectionId,
        status: EnrollmentStatus.ACTIVE,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_MOVED',
      module: 'ENROLLMENTS',
      resourceId: moved.id,
      metadata: {
        reason: dto.reason?.trim() || null,
        fromClassId: enrollment.classId,
        fromSectionId: enrollment.sectionId,
        newClassId: dto.newClassId,
        newSectionId: nextSectionId,
      },
    });

    return moved;
  }
}
