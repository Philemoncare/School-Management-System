import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SubmitElectiveChoiceDto, ReviewElectiveChoiceDto } from './dto/elective.dto';

@Injectable()
export class ElectivesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async findAll(schoolId: string, filters: { studentId?: string; academicYearId?: string; status?: string }) {
    const where: any = { schoolId };
    if (filters.studentId) where.studentId = filters.studentId;
    if (filters.academicYearId) where.academicYearId = filters.academicYearId;
    if (filters.status) where.status = filters.status;

    const choices = await this.prisma.studentElectiveChoice.findMany({
      where,
      include: {
        student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } },
        academicYear: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const subjectIds = new Set<string>();
    for (const c of choices) {
      const arr = c.choices as string[];
      if (Array.isArray(arr)) arr.forEach((id) => subjectIds.add(id));
    }

    const subjects = subjectIds.size > 0
      ? await this.prisma.subject.findMany({
          where: { id: { in: [...subjectIds] }, schoolId },
          select: { id: true, name: true, code: true },
        })
      : [];

    const subjectMap = new Map(subjects.map((s) => [s.id, s]));

    return choices.map((c) => ({
      ...c,
      resolvedChoices: (c.choices as string[]).map((id) => subjectMap.get(id) || { id, name: 'Unknown', code: '?' }),
    }));
  }

  async findMyChoice(schoolId: string, studentId: string, academicYearId?: string) {
    const where: any = { schoolId, studentId };
    if (academicYearId) where.academicYearId = academicYearId;

    const choice = await this.prisma.studentElectiveChoice.findFirst({
      where,
      include: {
        student: { select: { id: true, firstName: true, lastName: true, studentNumber: true } },
        academicYear: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!choice) return null;

    const subjectIds = choice.choices as string[];
    const subjects = subjectIds.length > 0
      ? await this.prisma.subject.findMany({
          where: { id: { in: subjectIds }, schoolId },
          select: { id: true, name: true, code: true },
        })
      : [];

    const subjectMap = new Map(subjects.map((s) => [s.id, s]));

    return {
      ...choice,
      resolvedChoices: subjectIds.map((id) => subjectMap.get(id) || { id, name: 'Unknown', code: '?' }),
    };
  }

  async submit(schoolId: string, dto: SubmitElectiveChoiceDto, actorId: string) {
    const [student, year] = await Promise.all([
      this.prisma.student.findFirst({ where: { id: dto.studentId, schoolId } }),
      this.prisma.academicYear.findFirst({ where: { id: dto.academicYearId, schoolId } }),
    ]);

    if (!student) throw new NotFoundException('Student not found.');
    if (!year) throw new NotFoundException('Academic year not found.');
    if (dto.choices.length === 0) throw new BadRequestException('Select at least one elective subject.');

    const subjects = await this.prisma.subject.findMany({
      where: { id: { in: dto.choices }, schoolId },
    });
    if (subjects.length !== dto.choices.length) {
      throw new BadRequestException('One or more selected subjects are invalid.');
    }

    const existing = await this.prisma.studentElectiveChoice.findFirst({
      where: { schoolId, studentId: dto.studentId, academicYearId: dto.academicYearId },
    });

    if (existing && existing.status === 'APPROVED') {
      throw new BadRequestException('Your elective choices have already been approved and cannot be changed.');
    }

    let choice;
    if (existing) {
      choice = await this.prisma.studentElectiveChoice.update({
        where: { id: existing.id },
        data: { choices: dto.choices, status: 'PENDING', submittedAt: new Date() },
      });
    } else {
      choice = await this.prisma.studentElectiveChoice.create({
        data: {
          schoolId,
          studentId: dto.studentId,
          academicYearId: dto.academicYearId,
          choices: dto.choices,
          status: 'PENDING',
          submittedAt: new Date(),
        },
      });
    }

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'ELECTIVE_CHOICE_SUBMIT',
      module: 'Electives',
      resourceId: choice.id,
      metadata: { choices: dto.choices },
    });

    return choice;
  }

  async review(schoolId: string, id: string, dto: ReviewElectiveChoiceDto, actorId: string) {
    const choice = await this.prisma.studentElectiveChoice.findFirst({ where: { id, schoolId } });
    if (!choice) throw new NotFoundException('Elective choice not found.');
    if (choice.status === 'APPROVED') {
      throw new BadRequestException('This choice has already been approved.');
    }

    const updated = await this.prisma.studentElectiveChoice.update({
      where: { id },
      data: {
        status: dto.status,
        reviewedAt: new Date(),
        reviewedById: actorId,
        reviewNotes: dto.reviewNotes || null,
      },
    });

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'ELECTIVE_CHOICE_REVIEW',
      module: 'Electives',
      resourceId: id,
      metadata: { status: dto.status },
    });

    return updated;
  }

  async getAvailableSubjects(schoolId: string) {
    return this.prisma.subject.findMany({
      where: { schoolId, isActive: true, subjectType: 'ELECTIVE' },
      select: { id: true, name: true, code: true, description: true },
      orderBy: { name: 'asc' },
    });
  }
}
