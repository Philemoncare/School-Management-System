import { Injectable, ConflictException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { TeacherAccessService } from '../common/access/teacher-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateSubjectDto, UpdateSubjectDto } from './dto/subject.dto';

@Injectable()
export class SubjectsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private access: TeacherAccessService,
  ) {}

  async create(schoolId: string, dto: CreateSubjectDto, actorId: string) {
    const existing = await this.prisma.subject.findFirst({
      where: { schoolId, code: dto.code },
    });
    if (existing) throw new ConflictException('Subject code already exists');

    const subject = await this.prisma.subject.create({
      data: { ...dto, schoolId },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SUBJECT_CREATED',
      module: 'ACADEMICS',
      resourceId: subject.id,
      metadata: { name: subject.name },
    });

    return subject;
  }

  async findAll(schoolId: string, actor?: { id: string; roles?: string[] }) {
    let subjectIds: string[] | undefined;
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) subjectIds = scope.subjectIds;
    }
    return this.prisma.subject.findMany({
      where: { schoolId, ...(subjectIds ? { id: { in: subjectIds } } : {}) },
      orderBy: { name: 'asc' },
    });
  }

  async findOne(schoolId: string, id: string, actor?: { id: string; roles?: string[] }) {
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted && !scope.subjectIds.includes(id)) {
        throw new ForbiddenException('You can only view subjects assigned to you.');
      }
    }
    const subject = await this.prisma.subject.findFirst({
      where: { id, schoolId },
    });
    if (!subject) throw new NotFoundException('Subject not found');
    return subject;
  }

  async update(schoolId: string, id: string, dto: UpdateSubjectDto, actorId: string) {
    await this.findOne(schoolId, id);

    const updated = await this.prisma.subject.update({
      where: { id },
      data: dto,
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SUBJECT_UPDATED',
      module: 'ACADEMICS',
      resourceId: id,
    });

    return updated;
  }
}
