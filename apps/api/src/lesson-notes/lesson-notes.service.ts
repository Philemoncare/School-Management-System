import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateLessonNoteDto, UpdateLessonNoteDto } from './dto/lesson-note.dto';

@Injectable()
export class LessonNotesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async findAll(schoolId: string, filters: { teacherId?: string; classId?: string; subjectId?: string; academicYearId?: string; termId?: string; status?: string }) {
    const where: any = { schoolId };
    if (filters.teacherId) where.teacherId = filters.teacherId;
    if (filters.classId) where.classId = filters.classId;
    if (filters.subjectId) where.subjectId = filters.subjectId;
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;
    if (filters.termId) where.termId = filters.termId;
    if (filters.status) where.status = filters.status;

    return this.prisma.lessonNote.findMany({
      where,
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        subject: { select: { id: true, name: true, code: true } },
        class: { select: { id: true, name: true } },
        academicYear: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
      },
      orderBy: [{ date: 'desc' }, { weekNumber: 'asc' }],
    });
  }

  async findOne(schoolId: string, id: string) {
    const note = await this.prisma.lessonNote.findFirst({
      where: { id, schoolId },
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true } },
        subject: { select: { id: true, name: true, code: true } },
        class: { select: { id: true, name: true } },
        academicYear: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
      },
    });
    if (!note) throw new NotFoundException('Lesson note not found.');
    return note;
  }

  async create(schoolId: string, dto: CreateLessonNoteDto, actorId: string) {
    const [teacher, subject, cls, year] = await Promise.all([
      this.prisma.teacher.findFirst({ where: { id: dto.teacherId, schoolId } }),
      this.prisma.subject.findFirst({ where: { id: dto.subjectId, schoolId } }),
      this.prisma.class.findFirst({ where: { id: dto.classId, schoolId } }),
      this.prisma.academicYear.findFirst({ where: { id: dto.academicYearId, schoolId } }),
    ]);

    if (!teacher) throw new NotFoundException('Teacher not found.');
    if (!subject) throw new NotFoundException('Subject not found.');
    if (!cls) throw new NotFoundException('Class not found.');
    if (!year) throw new NotFoundException('Academic year not found.');

    if (dto.termId) {
      const term = await this.prisma.term.findFirst({ where: { id: dto.termId, academicYearId: dto.academicYearId } });
      if (!term) throw new NotFoundException('Term not found.');
    }

    const existing = await this.prisma.lessonNote.findFirst({
      where: {
        schoolId,
        teacherId: dto.teacherId,
        subjectId: dto.subjectId,
        classId: dto.classId,
        academicYearId: dto.academicYearId,
        weekNumber: dto.weekNumber,
      },
    });

    if (existing) {
      throw new BadRequestException('A lesson note already exists for this teacher, subject, class, and week.');
    }

    const note = await this.prisma.lessonNote.create({
      data: {
        schoolId,
        teacherId: dto.teacherId,
        subjectId: dto.subjectId,
        classId: dto.classId,
        academicYearId: dto.academicYearId,
        termId: dto.termId || null,
        weekNumber: dto.weekNumber,
        date: new Date(dto.date),
        topic: dto.topic,
        objectives: dto.objectives || null,
        content: dto.content || null,
        materials: dto.materials || null,
        activities: dto.activities || null,
        assessment: dto.assessment || null,
        homework: dto.homework || null,
        remarks: dto.remarks || null,
        status: 'DRAFT',
      },
    });

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'LESSON_NOTE_CREATE',
      module: 'LessonNotes',
      resourceId: note.id,
      metadata: { topic: dto.topic, weekNumber: dto.weekNumber },
    });

    return note;
  }

  async update(schoolId: string, id: string, dto: UpdateLessonNoteDto, actorId: string) {
    const existing = await this.prisma.lessonNote.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Lesson note not found.');

    if (existing.status === 'APPROVED') {
      throw new BadRequestException('Cannot edit an approved lesson note.');
    }

    const note = await this.prisma.lessonNote.update({
      where: { id },
      data: {
        topic: dto.topic,
        objectives: dto.objectives,
        content: dto.content,
        materials: dto.materials,
        activities: dto.activities,
        assessment: dto.assessment,
        homework: dto.homework,
        remarks: dto.remarks,
        weekNumber: dto.weekNumber,
        date: dto.date ? new Date(dto.date) : undefined,
      },
    });

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'LESSON_NOTE_UPDATE',
      module: 'LessonNotes',
      resourceId: note.id,
      metadata: { topic: dto.topic },
    });

    return note;
  }

  async submit(schoolId: string, id: string, actorId: string) {
    const note = await this.prisma.lessonNote.findFirst({ where: { id, schoolId } });
    if (!note) throw new NotFoundException('Lesson note not found.');
    if (note.status !== 'DRAFT') {
      throw new BadRequestException('Only draft lesson notes can be submitted.');
    }

    const updated = await this.prisma.lessonNote.update({
      where: { id },
      data: { status: 'SUBMITTED', submittedAt: new Date() },
    });

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'LESSON_NOTE_SUBMIT',
      module: 'LessonNotes',
      resourceId: id,
    });

    return updated;
  }

  async approve(schoolId: string, id: string, actorId: string) {
    const note = await this.prisma.lessonNote.findFirst({ where: { id, schoolId } });
    if (!note) throw new NotFoundException('Lesson note not found.');
    if (note.status !== 'SUBMITTED') {
      throw new BadRequestException('Only submitted lesson notes can be approved.');
    }

    const updated = await this.prisma.lessonNote.update({
      where: { id },
      data: { status: 'APPROVED', approvedAt: new Date(), approvedById: actorId },
    });

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'LESSON_NOTE_APPROVE',
      module: 'LessonNotes',
      resourceId: id,
    });

    return updated;
  }

  async reject(schoolId: string, id: string, reason: string, actorId: string) {
    const note = await this.prisma.lessonNote.findFirst({ where: { id, schoolId } });
    if (!note) throw new NotFoundException('Lesson note not found.');
    if (note.status !== 'SUBMITTED') {
      throw new BadRequestException('Only submitted lesson notes can be rejected.');
    }

    const updated = await this.prisma.lessonNote.update({
      where: { id },
      data: {
        status: 'DRAFT',
        remarks: reason ? `Returned for revision: ${reason}` : 'Returned for revision.',
        submittedAt: null,
      },
    });

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'LESSON_NOTE_REJECT',
      module: 'LessonNotes',
      resourceId: id,
      metadata: { reason },
    });

    return updated;
  }

  async remove(schoolId: string, id: string, actorId: string) {
    const note = await this.prisma.lessonNote.findFirst({ where: { id, schoolId } });
    if (!note) throw new NotFoundException('Lesson note not found.');
    if (note.status === 'APPROVED') {
      throw new BadRequestException('Cannot delete an approved lesson note.');
    }

    await this.prisma.lessonNote.delete({ where: { id } });

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'LESSON_NOTE_DELETE',
      module: 'LessonNotes',
      resourceId: id,
    });

    return { deleted: true };
  }

  async exportCsv(schoolId: string, filters: { teacherId?: string; classId?: string; subjectId?: string; academicYearId?: string; termId?: string; status?: string }) {
    const notes = await this.findAll(schoolId, filters);

    const headers = ['Week', 'Date', 'Teacher', 'Subject', 'Class', 'Topic', 'Objectives', 'Content', 'Materials', 'Activities', 'Assessment', 'Homework', 'Remarks', 'Status'];
    const rows = notes.map((note) => [
      note.weekNumber,
      new Date(note.date).toISOString().split('T')[0],
      `${note.teacher.firstName} ${note.teacher.lastName}`,
      note.subject.name,
      note.class.name,
      this.escapeCsv(note.topic),
      this.escapeCsv(note.objectives || ''),
      this.escapeCsv(note.content || ''),
      this.escapeCsv(note.materials || ''),
      this.escapeCsv(note.activities || ''),
      this.escapeCsv(note.assessment || ''),
      this.escapeCsv(note.homework || ''),
      this.escapeCsv(note.remarks || ''),
      note.status,
    ]);

    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    return csv;
  }

  private escapeCsv(value: string): string {
    if (!value) return '';
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }

  async bulkApprove(schoolId: string, ids: string[], actorId: string) {
    if (!ids || ids.length === 0) {
      throw new BadRequestException('No lesson note IDs provided.');
    }

    const notes = await this.prisma.lessonNote.findMany({
      where: { id: { in: ids }, schoolId, status: 'SUBMITTED' },
    });

    if (notes.length === 0) {
      throw new BadRequestException('No submitted lesson notes found for the provided IDs.');
    }

    const approved = await this.prisma.lessonNote.updateMany({
      where: { id: { in: notes.map((n) => n.id) } },
      data: { status: 'APPROVED', approvedAt: new Date(), approvedById: actorId },
    });

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'LESSON_NOTE_BULK_APPROVE',
      module: 'LessonNotes',
      metadata: { count: approved.count, ids: notes.map((n) => n.id) },
    });

    return { approved: approved.count };
  }
}
