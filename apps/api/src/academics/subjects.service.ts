import { Injectable, ConflictException, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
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
    const code = dto.code.trim();
    const name = dto.name.trim();
    if (!code || !name) throw new BadRequestException('Subject name and code are required.');

    const existing = await this.prisma.subject.findFirst({
      where: { schoolId, code },
    });
    if (existing) {
      throw new ConflictException(`Subject code "${code}" is already used by "${existing.name}"`);
    }

    const subject = await this.prisma.subject.create({
      data: { ...dto, name, code, schoolId },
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
    const current = await this.findOne(schoolId, id);

    if (dto.code !== undefined) {
      const code = dto.code.trim();
      if (!code) throw new BadRequestException('Subject code cannot be empty.');
      const duplicate = await this.prisma.subject.findFirst({
        where: { schoolId, code, NOT: { id } },
      });
      if (duplicate) {
        throw new ConflictException(`Subject code "${code}" is already used by "${duplicate.name}"`);
      }
    }

    const updated = await this.prisma.subject.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
        ...(dto.shortName !== undefined ? { shortName: dto.shortName.trim() } : {}),
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'SUBJECT_UPDATED',
      module: 'ACADEMICS',
      resourceId: id,
      metadata: { previousName: current.name, name: updated.name },
    });

    return updated;
  }
}
