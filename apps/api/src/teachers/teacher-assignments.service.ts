import { Injectable, ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateTeacherAssignmentDto, UpdateTeacherAssignmentDto, TeacherAssignmentFilterDto } from './dto/teacher-assignment.dto';
import { TeacherAccessService } from '../common/access/teacher-access.service';

@Injectable()
export class TeacherAssignmentsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private access: TeacherAccessService,
  ) {}

  async create(schoolId: string, dto: CreateTeacherAssignmentDto, actorId: string) {
    // Basic verification of all related entities within the school
    const teacher = await this.prisma.teacher.findFirst({ where: { id: dto.teacherId, schoolId } });
    if (!teacher) throw new NotFoundException('Teacher not found');
    if (teacher.status !== 'ACTIVE') {
      throw new BadRequestException('Cannot assign an inactive teacher.');
    }

    const subject = await this.prisma.subject.findFirst({ where: { id: dto.subjectId, schoolId } });
    if (!subject) throw new NotFoundException('Subject not found');

    const section = await this.prisma.section.findFirst({
      where: { id: dto.sectionId, class: { schoolId } },
      include: { class: true },
    });
    if (!section) throw new NotFoundException('Section not found');

    // Validate subject is associated with the class
    const classSubject = await this.prisma.classSubject.findFirst({
      where: {
        classId: section.classId,
        subjectId: dto.subjectId,
      },
    });
    if (!classSubject) {
      throw new BadRequestException('Subject is not associated with this class. Add the subject to the class first.');
    }

    const year = await this.prisma.academicYear.findFirst({ where: { id: dto.academicYearId, schoolId } });
    if (!year) throw new NotFoundException('Academic year not found');

    if (dto.termId) {
      const term = await this.prisma.term.findFirst({
        where: { id: dto.termId, academicYearId: dto.academicYearId },
      });
      if (!term) throw new NotFoundException('Term not found for the selected academic year');
    }

    // Check for duplicates
    const existing = await this.prisma.teacherAssignment.findFirst({
      where: {
        teacherId: dto.teacherId,
        subjectId: dto.subjectId,
        sectionId: dto.sectionId,
        academicYearId: dto.academicYearId,
        termId: dto.termId || null,
      },
    });
    if (existing) throw new ConflictException('Teacher already assigned to this subject/section for this period');

    const assignment = await this.prisma.teacherAssignment.create({
      data: dto,
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'TEACHER_ASSIGNED',
      module: 'ACADEMICS',
      resourceId: assignment.id,
      metadata: dto,
    });

    return assignment;
  }

  async findAll(schoolId: string, filters?: TeacherAssignmentFilterDto, actor?: { id: string; roles?: string[] }) {
    let teacherId: string | undefined;
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) {
        if (!scope.teacherId) return [];
        teacherId = scope.teacherId;
      }
    }

    const where: any = {
      academicYear: { schoolId },
      ...(teacherId ? { teacherId } : {}),
    };

    if (filters) {
      if (filters.teacherId) where.teacherId = filters.teacherId;
      if (filters.subjectId) where.subjectId = filters.subjectId;
      if (filters.sectionId) where.sectionId = filters.sectionId;
      if (filters.academicYearId) where.academicYearId = filters.academicYearId;
      if (filters.termId) where.termId = filters.termId;
      if (filters.status) where.status = filters.status;
      if (filters.classId) {
        where.section = { classId: filters.classId };
      }
    }

    return this.prisma.teacherAssignment.findMany({
      where,
      include: {
        teacher: true,
        subject: true,
        section: { include: { class: true } },
        academicYear: true,
        term: true,
      },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async remove(schoolId: string, id: string, actorId: string) {
    const assignment = await this.prisma.teacherAssignment.findFirst({
      where: { id, academicYear: { schoolId } },
    });
    if (!assignment) throw new NotFoundException('Assignment not found');

    await this.prisma.teacherAssignment.delete({ where: { id } });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'TEACHER_ASSIGNMENT_REMOVED',
      module: 'ACADEMICS',
      resourceId: id,
    });

    return { success: true };
  }

  async update(schoolId: string, id: string, dto: UpdateTeacherAssignmentDto, actorId: string) {
    const assignment = await this.prisma.teacherAssignment.findFirst({
      where: { id, academicYear: { schoolId } },
    });
    if (!assignment) throw new NotFoundException('Assignment not found');

    // Validate teacher if changing
    if (dto.teacherId && dto.teacherId !== assignment.teacherId) {
      const teacher = await this.prisma.teacher.findFirst({ where: { id: dto.teacherId, schoolId } });
      if (!teacher) throw new NotFoundException('Teacher not found');
      if (teacher.status !== 'ACTIVE') {
        throw new BadRequestException('Cannot assign an inactive teacher.');
      }
    }

    // Validate subject if changing
    if (dto.subjectId && dto.subjectId !== assignment.subjectId) {
      const subject = await this.prisma.subject.findFirst({ where: { id: dto.subjectId, schoolId } });
      if (!subject) throw new NotFoundException('Subject not found');
    }

    // Validate section if changing
    if (dto.sectionId && dto.sectionId !== assignment.sectionId) {
      const section = await this.prisma.section.findFirst({
        where: { id: dto.sectionId, class: { schoolId } },
        include: { class: true },
      });
      if (!section) throw new NotFoundException('Section not found');

      // Validate subject-class association
      const subjectId = dto.subjectId || assignment.subjectId;
      const classSubject = await this.prisma.classSubject.findFirst({
        where: { classId: section.classId, subjectId },
      });
      if (!classSubject) {
        throw new BadRequestException('Subject is not associated with this class.');
      }
    }

    // Validate academic year if changing
    if (dto.academicYearId && dto.academicYearId !== assignment.academicYearId) {
      const year = await this.prisma.academicYear.findFirst({ where: { id: dto.academicYearId, schoolId } });
      if (!year) throw new NotFoundException('Academic year not found');
    }

    // Validate term if changing
    if (dto.termId !== undefined) {
      if (dto.termId) {
        const academicYearId = dto.academicYearId || assignment.academicYearId;
        const term = await this.prisma.term.findFirst({
          where: { id: dto.termId, academicYearId },
        });
        if (!term) throw new NotFoundException('Term not found for the selected academic year');
      }
    }

    // Check for duplicates if key fields are changing
    if (dto.teacherId || dto.subjectId || dto.sectionId || dto.academicYearId || dto.termId !== undefined) {
      const newTeacherId = dto.teacherId || assignment.teacherId;
      const newSubjectId = dto.subjectId || assignment.subjectId;
      const newSectionId = dto.sectionId || assignment.sectionId;
      const newAcademicYearId = dto.academicYearId || assignment.academicYearId;
      const newTermId = dto.termId !== undefined ? dto.termId : assignment.termId;

      const existing = await this.prisma.teacherAssignment.findFirst({
        where: {
          id: { not: id },
          teacherId: newTeacherId,
          subjectId: newSubjectId,
          sectionId: newSectionId,
          academicYearId: newAcademicYearId,
          termId: newTermId || null,
        },
      });
      if (existing) throw new ConflictException('Teacher already assigned to this subject/section for this period');
    }

    const updated = await this.prisma.teacherAssignment.update({
      where: { id },
      data: {
        teacherId: dto.teacherId,
        subjectId: dto.subjectId,
        sectionId: dto.sectionId,
        academicYearId: dto.academicYearId,
        termId: dto.termId,
        designation: dto.designation,
        status: dto.status,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'TEACHER_ASSIGNMENT_UPDATED',
      module: 'ACADEMICS',
      resourceId: id,
      metadata: dto,
    });

    return updated;
  }

  async deactivate(schoolId: string, id: string, actorId: string) {
    const assignment = await this.prisma.teacherAssignment.findFirst({
      where: { id, academicYear: { schoolId } },
    });
    if (!assignment) throw new NotFoundException('Assignment not found');

    if (assignment.status === 'INACTIVE') {
      throw new BadRequestException('Assignment is already inactive.');
    }

    const updated = await this.prisma.teacherAssignment.update({
      where: { id },
      data: { status: 'INACTIVE' },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'TEACHER_ASSIGNMENT_DEACTIVATED',
      module: 'ACADEMICS',
      resourceId: id,
    });

    return updated;
  }

  async reactivate(schoolId: string, id: string, actorId: string) {
    const assignment = await this.prisma.teacherAssignment.findFirst({
      where: { id, academicYear: { schoolId } },
    });
    if (!assignment) throw new NotFoundException('Assignment not found');

    if (assignment.status === 'ACTIVE') {
      throw new BadRequestException('Assignment is already active.');
    }

    // Validate teacher is still active
    const teacher = await this.prisma.teacher.findFirst({
      where: { id: assignment.teacherId, schoolId },
    });
    if (!teacher || teacher.status !== 'ACTIVE') {
      throw new BadRequestException('Cannot reactivate: teacher is inactive.');
    }

    const updated = await this.prisma.teacherAssignment.update({
      where: { id },
      data: { status: 'ACTIVE' },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'TEACHER_ASSIGNMENT_REACTIVATED',
      module: 'ACADEMICS',
      resourceId: id,
    });

    return updated;
  }

  async getWorkload(schoolId: string, filters?: { academicYearId?: string; termId?: string }) {
    const where: any = {
      academicYear: { schoolId },
      status: 'ACTIVE',
    };

    if (filters?.academicYearId) where.academicYearId = filters.academicYearId;
    if (filters?.termId) where.termId = filters.termId;

    const assignments = await this.prisma.teacherAssignment.findMany({
      where,
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        subject: { select: { id: true, name: true } },
        section: { include: { class: { select: { id: true, name: true } } } },
      },
    });

    // Group by teacher
    const workloadMap = new Map<string, {
      teacher: { id: string; firstName: string; lastName: string };
      assignments: Array<{
        id: string;
        subject: { id: string; name: string };
        section: { id: string; name: string; class: { id: string; name: string } };
        designation: string | null;
      }>;
      totalSubjects: number;
      totalSections: number;
    }>();

    for (const assignment of assignments) {
      const teacherId = assignment.teacherId;
      if (!workloadMap.has(teacherId)) {
        workloadMap.set(teacherId, {
          teacher: assignment.teacher,
          assignments: [],
          totalSubjects: 0,
          totalSections: 0,
        });
      }

      const entry = workloadMap.get(teacherId)!;
      entry.assignments.push({
        id: assignment.id,
        subject: assignment.subject,
        section: assignment.section,
        designation: assignment.designation,
      });
    }

    // Calculate totals
    for (const entry of workloadMap.values()) {
      const uniqueSubjects = new Set(entry.assignments.map((a) => a.subject.id));
      const uniqueSections = new Set(entry.assignments.map((a) => a.section.id));
      entry.totalSubjects = uniqueSubjects.size;
      entry.totalSections = uniqueSections.size;
    }

    return Array.from(workloadMap.values()).sort((a, b) => a.totalSubjects + a.totalSections - (b.totalSubjects + b.totalSections));
  }
}
