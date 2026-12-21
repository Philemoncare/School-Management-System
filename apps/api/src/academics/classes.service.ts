import { Injectable, ConflictException, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { TeacherAccessService } from '../common/access/teacher-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateClassDto, UpdateClassDto } from './dto/class.dto';
import { nextClassLevel, sortClasses } from './class-order';

@Injectable()
export class ClassesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private access: TeacherAccessService,
  ) {}

  async create(schoolId: string, dto: CreateClassDto, actorId: string) {
    const code = dto.code.trim();
    const name = dto.name.trim();
    if (!code || !name) throw new BadRequestException('Class name and code are required.');

    const existing = await this.prisma.class.findFirst({
      where: { schoolId, code },
    });
    if (existing) {
      throw new ConflictException(`Class code "${code}" is already used by "${existing.name}"`);
    }

    const level =
      dto.level && dto.level > 0
        ? dto.level
        : nextClassLevel(
            await this.prisma.class.findMany({
              where: { schoolId },
              select: { level: true },
            }),
          );

    const clazz = await this.prisma.class.create({
      data: { ...dto, name, code, level, schoolId },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'CLASS_CREATED',
      module: 'ACADEMICS',
      resourceId: clazz.id,
      metadata: { name: clazz.name },
    });

    return clazz;
  }

  async findAll(schoolId: string, actor?: { id: string; roles?: string[] }) {
    let classIds: string[] | undefined;
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) classIds = scope.classIds;
    }
    const classes = await this.prisma.class.findMany({
      where: { schoolId, ...(classIds ? { id: { in: classIds } } : {}) },
      orderBy: [{ level: 'asc' }, { name: 'asc' }],
      include: {
        _count: { select: { sections: true, enrollments: true } },
      },
    });
    return sortClasses(classes);
  }

  async findOne(schoolId: string, id: string, actor?: { id: string; roles?: string[] }) {
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted && !scope.classIds.includes(id)) {
        throw new ForbiddenException('You can only view classes assigned to you.');
      }
    }
    const clazz = await this.prisma.class.findFirst({
      where: { id, schoolId },
      include: {
        sections: true,
        classSubjects: {
          include: { subject: true }
        }
      },
    });
    if (!clazz) throw new NotFoundException('Class not found');
    return clazz;
  }

  async update(schoolId: string, id: string, dto: UpdateClassDto, actorId: string) {
    const current = await this.findOne(schoolId, id);

    if (dto.code !== undefined) {
      const code = dto.code.trim();
      if (!code) throw new BadRequestException('Class code cannot be empty.');
      const duplicate = await this.prisma.class.findFirst({
        where: { schoolId, code, NOT: { id } },
      });
      if (duplicate) {
        throw new ConflictException(`Class code "${code}" is already used by "${duplicate.name}"`);
      }
    }

    // Verify the class belongs to this school before updating
    const verification = await this.prisma.class.findFirst({
      where: { id, schoolId },
    });
    if (!verification) {
      throw new NotFoundException('Class not found in this school');
    }

    const updated = await this.prisma.class.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'CLASS_UPDATED',
      module: 'ACADEMICS',
      resourceId: id,
      metadata: { previousName: current.name, name: updated.name },
    });

    return updated;
  }
}
