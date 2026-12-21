import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateAssessmentStructureDto,
  UpdateAssessmentStructureDto,
} from '../results/dto/grading.dto';
import { GradingService } from './grading.service';

@Injectable()
export class AssessmentStructuresService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private grading: GradingService,
  ) {}

  private async assertScope(schoolId: string, scope: any) {
    if (scope.classId) {
      const row = await this.prisma.class.findFirst({
        where: { id: scope.classId, schoolId },
        select: { id: true },
      });
      if (!row) throw new NotFoundException('Class not found in this school.');
    }
    if (scope.subjectId) {
      const row = await this.prisma.subject.findFirst({
        where: { id: scope.subjectId, schoolId },
        select: { id: true },
      });
      if (!row) throw new NotFoundException('Subject not found in this school.');
    }
    if (scope.academicYearId) {
      const row = await this.prisma.academicYear.findFirst({
        where: { id: scope.academicYearId, schoolId },
        select: { id: true },
      });
      if (!row) throw new NotFoundException('Academic year not found in this school.');
    }
    if (scope.termId) {
      const row = await this.prisma.term.findFirst({
        where: {
          id: scope.termId,
          ...(scope.academicYearId ? { academicYearId: scope.academicYearId } : {}),
          academicYear: { schoolId },
        },
        select: { id: true },
      });
      if (!row) throw new NotFoundException('Term not found in this school.');
    }
  }

  async list(schoolId: string, filters: any = {}) {
    const where: any = { schoolId };
    for (const key of [
      'educationLevel',
      'academicYearId',
      'termId',
      'classId',
      'subjectId',
    ] as const) {
      if (typeof filters[key] === 'string' && filters[key].trim()) {
        where[key] = filters[key].trim();
      }
    }
    if (filters.isActive !== undefined) {
      where.isActive = String(filters.isActive) !== 'false';
    }
    return this.prisma.assessmentStructure.findMany({
      where,
      orderBy: [{ isDefault: 'desc' }, { educationLevel: 'asc' }, { name: 'asc' }],
    });
  }

  async findOne(schoolId: string, id: string) {
    const structure = await this.prisma.assessmentStructure.findFirst({
      where: { id, schoolId },
    });
    if (!structure) throw new NotFoundException('Assessment structure not found');
    return structure;
  }

  async create(
    schoolId: string,
    dto: CreateAssessmentStructureDto,
    actorId: string,
  ) {
    const code = dto.code.trim().toUpperCase();
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Assessment structure name is required.');
    if (!code) throw new BadRequestException('Assessment structure code is required.');
    const duplicate = await this.prisma.assessmentStructure.findFirst({
      where: { schoolId, code },
      select: { id: true },
    });
    if (duplicate) throw new ConflictException('An assessment structure with this code already exists.');
    await this.assertScope(schoolId, dto);
    const components = this.grading.validateStructureComponents(dto.components);

    const structure = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.assessmentStructure.updateMany({
          where: { schoolId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.assessmentStructure.create({
        data: {
          schoolId,
          name,
          code,
          description: dto.description?.trim() || null,
          educationLevel: dto.educationLevel?.trim().toUpperCase() || null,
          academicYearId: dto.academicYearId ?? null,
          termId: dto.termId ?? null,
          classId: dto.classId ?? null,
          subjectId: dto.subjectId ?? null,
          isDefault: Boolean(dto.isDefault),
          isActive: dto.isActive ?? true,
          components: components as any,
        },
      });
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ASSESSMENT_STRUCTURE_CREATED',
      module: 'GRADING',
      resourceId: structure.id,
      metadata: { code, components: components.map((c: any) => ({ key: c.key, weight: c.weight })) },
    });
    return structure;
  }

  async update(
    schoolId: string,
    id: string,
    dto: UpdateAssessmentStructureDto,
    actorId: string,
  ) {
    const existing = await this.findOne(schoolId, id);
    const code = dto.code ? dto.code.trim().toUpperCase() : undefined;
    if (code && code !== existing.code) {
      const duplicate = await this.prisma.assessmentStructure.findFirst({
        where: { schoolId, code, NOT: { id } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException('An assessment structure with this code already exists.');
      }
    }
    if (dto.name !== undefined && !dto.name.trim()) {
      throw new BadRequestException('Assessment structure name is required.');
    }
    await this.assertScope(schoolId, {
      classId: dto.classId ?? existing.classId,
      subjectId: dto.subjectId ?? existing.subjectId,
      academicYearId: dto.academicYearId ?? existing.academicYearId,
      termId: dto.termId ?? existing.termId,
    });
    const components =
      dto.components !== undefined
        ? this.grading.validateStructureComponents(dto.components)
        : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.assessmentStructure.updateMany({
          where: { schoolId, isDefault: true, NOT: { id } },
          data: { isDefault: false },
        });
      }
      return tx.assessmentStructure.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(code ? { code } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.educationLevel !== undefined
            ? { educationLevel: dto.educationLevel?.trim().toUpperCase() || null }
            : {}),
          ...(dto.academicYearId !== undefined
            ? { academicYearId: dto.academicYearId ?? null }
            : {}),
          ...(dto.termId !== undefined ? { termId: dto.termId ?? null } : {}),
          ...(dto.classId !== undefined ? { classId: dto.classId ?? null } : {}),
          ...(dto.subjectId !== undefined ? { subjectId: dto.subjectId ?? null } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(components ? { components: components as any } : {}),
        },
      });
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'ASSESSMENT_STRUCTURE_UPDATED',
      module: 'GRADING',
      resourceId: id,
      metadata: {
        code: updated.code,
        changedFields: Object.keys(dto).filter((key) => (dto as any)[key] !== undefined),
      },
    });
    return updated;
  }

  async resolveForContext(schoolId: string, context: any) {
    const structures = await this.prisma.assessmentStructure.findMany({
      where: { schoolId, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    const matches = structures
      .filter((structure) => {
        if (structure.classId && structure.classId !== context.classId) return false;
        if (structure.subjectId && structure.subjectId !== context.subjectId) return false;
        if (structure.academicYearId && structure.academicYearId !== context.academicYearId) {
          return false;
        }
        if (structure.termId && structure.termId !== context.termId) return false;
        if (
          structure.educationLevel &&
          context.educationLevel &&
          structure.educationLevel.toUpperCase() !== String(context.educationLevel).toUpperCase()
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const specificity = (s: any) =>
          [s.subjectId, s.classId, s.termId, s.academicYearId, s.educationLevel].filter(Boolean)
            .length;
        return specificity(b) - specificity(a) || Number(b.isDefault) - Number(a.isDefault);
      });
    return matches[0] ?? null;
  }
}
