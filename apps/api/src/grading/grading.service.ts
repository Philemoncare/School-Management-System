import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  ApplyGradingPresetDto,
  CreateGradingPolicyDto,
  CreateGradingScaleDto,
  PreviewGradingPolicyDto,
  UpdateGradePointConfigDto,
  UpdateGradingPolicyDto,
  UpdateGradingScaleDto,
  UpdatePresetDto,
} from '../results/dto/grading.dto';
import {
  GHANAIAN_GRADING_PRESETS,
  getPresetDefinition,
  structureComponentsFromPreset,
} from './grading-presets';
import {
  buildPolicySnapshot,
  gradeForPercentage,
  normaliseEducationLevel,
  resolveGradingPolicy,
  type GradingPolicyContext,
} from '../common/utils/grading';

interface BandInput {
  minimumPercentage: number;
  maximumPercentage: number;
  grade: string;
  gradePoint?: number | null;
  remark?: string | null;
  description?: string | null;
  classification?: string | null;
  isPass?: boolean | null;
  sequence?: number;
}

const MISSING_POLICIES = ['INCOMPLETE', 'TREAT_AS_ZERO', 'EXCLUDE'];
const EXEMPT_POLICIES = ['INCOMPLETE', 'EXCLUDE', 'TREAT_AS_ZERO'];
const ASSESSMENT_WEIGHTINGS = [
  'WEIGHTED_AVERAGE',
  'EQUAL_AVERAGE',
  'TOTAL_PERCENTAGE_AVERAGE',
];
const OVERALL_WEIGHTINGS = ['SIMPLE_AVERAGE', 'CREDIT_WEIGHTED'];
const DEFAULT_SAMPLE_PERCENTAGES = [100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40, 30, 20, 10, 0];

function normaliseClassificationThresholds(input: any[]) {
  if (!Array.isArray(input)) return [];
  const labels = new Set<string>();
  return input.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new BadRequestException('Classification thresholds must be objects.');
    }
    const label = String(item.label ?? '').trim();
    if (!label) throw new BadRequestException('Every classification threshold needs a label.');
    if (labels.has(label.toLowerCase())) {
      throw new BadRequestException(`Classification "${label}" appears more than once.`);
    }
    labels.add(label.toLowerCase());
    const hasPercentage = item.minPercentage !== undefined && item.minPercentage !== null;
    const hasGpa = item.minGpa !== undefined && item.minGpa !== null;
    if (!hasPercentage && !hasGpa) {
      throw new BadRequestException(`Classification "${label}" needs a minimum percentage or GPA.`);
    }
    const result: Record<string, any> = { label };
    if (hasPercentage) {
      const value = Number(item.minPercentage);
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        throw new BadRequestException(`Classification "${label}" minimum percentage must be between 0 and 100.`);
      }
      result.minPercentage = value;
    }
    if (hasGpa) {
      const value = Number(item.minGpa);
      if (!Number.isFinite(value) || value < 0 || value > 10) {
        throw new BadRequestException(`Classification "${label}" minimum GPA must be between 0 and 10.`);
      }
      result.minGpa = value;
    }
    return result;
  });
}

@Injectable()
export class GradingService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /**
   * Grade bands are the source of truth for every calculated result. Reject
   * duplicates, inverted or overlapping ranges, missing boundaries, and
   * invalid grade points instead of silently producing a wrong grade.
   */
  validateBands(
    bands: BandInput[],
    options: { requireCoverage?: boolean } = {},
  ) {
    if (!Array.isArray(bands) || bands.length === 0) {
      throw new BadRequestException('A grading scale needs at least one grade band.');
    }
    const seen = new Set<string>();
    const normalised = bands.map((band, index) => {
      if (!band || !band.grade || !String(band.grade).trim()) {
        throw new BadRequestException('Every grade band needs a grade label.');
      }
      const minimum = Number(band.minimumPercentage);
      const maximum = Number(band.maximumPercentage);
      if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) {
        throw new BadRequestException(`Grade ${band.grade} needs numeric minimum and maximum percentages.`);
      }
      if (minimum > maximum) {
        throw new BadRequestException(`Grade ${band.grade} has a minimum above its maximum percentage.`);
      }
      if (minimum < 0 || maximum > 100) {
        throw new BadRequestException('Grade band percentages must be between 0 and 100.');
      }
      const grade = String(band.grade).trim().toUpperCase();
      if (seen.has(grade)) {
        throw new BadRequestException(`Grade ${band.grade} appears more than once.`);
      }
      seen.add(grade);

      let gradePoint: number | null = null;
      if (
        band.gradePoint !== undefined &&
        band.gradePoint !== null &&
        (band.gradePoint as any) !== ''
      ) {
        gradePoint = Number(band.gradePoint);
        if (!Number.isFinite(gradePoint) || gradePoint < 0 || gradePoint > 10) {
          throw new BadRequestException(
            `Grade ${band.grade} has an invalid grade point. Grade points must be between 0 and 10.`,
          );
        }
      }
      const sequence =
        band.sequence === undefined || band.sequence === null ? index : Number(band.sequence);
      if (!Number.isFinite(sequence) || sequence < 0) {
        throw new BadRequestException(`Grade ${band.grade} has an invalid sequence.`);
      }
      return {
        minimumPercentage: minimum,
        maximumPercentage: maximum,
        grade,
        gradePoint,
        remark: band.remark?.trim() || null,
        description: band.description?.trim() || null,
        classification: band.classification?.trim() || null,
        isPass: Boolean(band.isPass),
        sequence,
      };
    });

    const sorted = [...normalised].sort((a, b) => a.minimumPercentage - b.minimumPercentage);
    for (let index = 1; index < sorted.length; index += 1) {
      const previous = sorted[index - 1];
      const current = sorted[index];
      if (current.minimumPercentage <= previous.maximumPercentage + 0.0001) {
        throw new BadRequestException(
          `Grade bands ${previous.grade} and ${current.grade} overlap. Ranges must be exclusive.`,
        );
      }
      if (
        options.requireCoverage !== false &&
        current.minimumPercentage - previous.maximumPercentage > 0.011
      ) {
        throw new BadRequestException(
          `Grade bands ${previous.grade} and ${current.grade} leave a gap between ${previous.maximumPercentage}% and ${current.minimumPercentage}%. Every percentage from 0 to 100 must be covered.`,
        );
      }
    }
    if (options.requireCoverage !== false) {
      if (sorted[0].minimumPercentage > 0.011) {
        throw new BadRequestException('Grade bands must cover down to 0%.');
      }
      if (sorted[sorted.length - 1].maximumPercentage < 99.989) {
        throw new BadRequestException('Grade bands must cover up to 100%.');
      }
    }
    return sorted.sort((a, b) => a.sequence - b.sequence);
  }

  validateCalculationRules(input: any): Record<string, any> | null {
    if (input === undefined || input === null) return null;
    if (typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Calculation rules must be an object.');
    }
    const raw = input as Record<string, any>;
    const passMark = raw.passMark === undefined ? 50 : Number(raw.passMark);
    if (!Number.isFinite(passMark) || passMark < 0 || passMark > 100) {
      throw new BadRequestException('Pass mark must be between 0 and 100.');
    }

    let categories: any[] = [];
    if (raw.categories !== undefined) {
      if (!Array.isArray(raw.categories) || raw.categories.length === 0) {
        throw new BadRequestException('Assessment categories must be a non-empty list when provided.');
      }
      const keys = new Set<string>();
      const allocated = new Map<string, string>();
      categories = raw.categories.map((category: any) => {
        if (!category || typeof category !== 'object') {
          throw new BadRequestException('Every assessment category must be an object.');
        }
        const key = String(category.key ?? category.id ?? '').trim().toLowerCase();
        if (!key) throw new BadRequestException('Every assessment category needs a key.');
        if (!/^[a-z0-9_-]+$/.test(key)) {
          throw new BadRequestException(
            `Category key "${key}" may only contain letters, numbers, hyphens and underscores.`,
          );
        }
        if (keys.has(key)) {
          throw new BadRequestException(`Category key "${key}" appears more than once.`);
        }
        keys.add(key);
        const label = String(category.label ?? category.name ?? key).trim() || key;
        const weight = Number(category.weight);
        if (!Number.isFinite(weight) || weight <= 0 || weight > 100) {
          throw new BadRequestException(
            `Category "${label}" weight must be greater than 0 and at most 100.`,
          );
        }
        const rawCategories = category.categories ?? category.assessmentCategories ?? [];
        if (!Array.isArray(rawCategories) || rawCategories.length === 0) {
          throw new BadRequestException(
            `Category "${label}" must map to at least one assessment type category.`,
          );
        }
        const mapped = rawCategories.map((cat: any) => {
          const upper = String(cat ?? '').trim().toUpperCase();
          if (!upper) {
            throw new BadRequestException(`Category "${label}" contains an empty assessment category.`);
          }
          if (allocated.has(upper)) {
            throw new BadRequestException(
              `Assessment category "${upper}" is assigned to both "${allocated.get(upper)}" and "${label}". A category cannot be double weighted.`,
            );
          }
          allocated.set(upper, label);
          return upper;
        });
        return {
          key,
          label,
          weight,
          categories: mapped,
          required:
            category.required !== undefined
              ? Boolean(category.required)
              : category.compulsory !== undefined
                ? Boolean(category.compulsory)
                : true,
        };
      });
      const total = categories.reduce((sum, category) => sum + category.weight, 0);
      if (Math.abs(total - 100) > 0.01) {
        throw new BadRequestException(
          `Assessment category weights must total 100%. They currently total ${Math.round(total * 100) / 100}%.`,
        );
      }
    }

    const pickEnum = (key: string, allowed: string[], fallback: string) => {
      if (raw[key] === undefined || raw[key] === null) return fallback;
      const value = String(raw[key]).toUpperCase();
      if (!allowed.includes(value)) {
        throw new BadRequestException(`${key} must be one of ${allowed.join(', ')}.`);
      }
      return value;
    };

    const roundingRaw = raw.rounding && typeof raw.rounding === 'object' ? raw.rounding : {};
    const clampDecimals = (value: any, fallback: number, label: string) => {
      if (value === undefined || value === null) return fallback;
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 4) {
        throw new BadRequestException(`${label} must be an integer between 0 and 4.`);
      }
      return parsed;
    };

    const gpaRaw = raw.gpa && typeof raw.gpa === 'object' ? raw.gpa : {};
    const defaultCredits = gpaRaw.defaultCredits === undefined ? 1 : Number(gpaRaw.defaultCredits);
    if (!Number.isFinite(defaultCredits) || defaultCredits <= 0 || defaultCredits > 100) {
      throw new BadRequestException('Default credits must be greater than 0 and at most 100.');
    }
    const gpaBasis = String(gpaRaw.basis ?? raw.classificationBasis ?? 'PERCENTAGE').toUpperCase();
    if (!['PERCENTAGE', 'GPA'].includes(gpaBasis)) {
      throw new BadRequestException('GPA basis must be PERCENTAGE or GPA.');
    }
    const gpaClassification = normaliseClassificationThresholds(gpaRaw.classification ?? []);
    const thresholds = normaliseClassificationThresholds(raw.classificationThresholds ?? []);
    const assessmentWeighting = pickEnum(
      'assessmentWeighting',
      ASSESSMENT_WEIGHTINGS,
      'WEIGHTED_AVERAGE',
    );

    return {
      version: Number.isFinite(Number(raw.version)) ? Math.max(1, Math.trunc(Number(raw.version))) : 1,
      passMark,
      categories,
      requireAllCategories: raw.requireAllCategories === undefined ? true : Boolean(raw.requireAllCategories),
      missingPolicy: pickEnum('missingPolicy', MISSING_POLICIES, 'INCOMPLETE'),
      absentPolicy: pickEnum('absentPolicy', MISSING_POLICIES, 'INCOMPLETE'),
      excusedPolicy: pickEnum('excusedPolicy', MISSING_POLICIES, 'INCOMPLETE'),
      exemptPolicy: pickEnum('exemptPolicy', EXEMPT_POLICIES, 'EXCLUDE'),
      assessmentWeighting:
        assessmentWeighting === 'TOTAL_PERCENTAGE_AVERAGE' ? 'WEIGHTED_AVERAGE' : assessmentWeighting,
      overallWeighting: pickEnum('overallWeighting', OVERALL_WEIGHTINGS, 'SIMPLE_AVERAGE'),
      rounding: {
        percentageDecimals: clampDecimals(roundingRaw.percentageDecimals, 2, 'Percentage rounding decimals'),
        gradePointDecimals: clampDecimals(roundingRaw.gradePointDecimals, 2, 'Grade point rounding decimals'),
      },
      gpa: {
        enabled: gpaRaw.enabled === undefined ? false : Boolean(gpaRaw.enabled),
        useCredits: gpaRaw.useCredits === undefined ? true : Boolean(gpaRaw.useCredits),
        defaultCredits,
        basis: gpaBasis,
        classification: gpaClassification,
      },
      allowSupplementary: raw.allowSupplementary === undefined ? true : Boolean(raw.allowSupplementary),
      allowCorrectionWorkflow:
        raw.allowCorrectionWorkflow === undefined ? true : Boolean(raw.allowCorrectionWorkflow),
      classificationBasis: pickEnum(
        'classificationBasis',
        ['PERCENTAGE', 'GPA'],
        gpaBasis === 'GPA' ? 'GPA' : 'PERCENTAGE',
      ),
      classificationThresholds: thresholds.length ? thresholds : gpaClassification,
    };
  }

  /**
   * Assessment structures define the weighted coursework/exam categories once.
   * They are validated exactly like policy categories so a category cannot be
   * counted in two components and the weights must total 100%.
   */
  validateStructureComponents(input: any[]) {
    const normalised = this.validateCalculationRules({ categories: input })?.categories ?? [];
    return normalised.map((component: any, index: number) => ({
      key: component.key,
      name: component.label,
      label: component.label,
      weight: component.weight,
      categories: component.categories,
      compulsory: component.required,
      required: component.required,
      sequence: index,
    }));
  }

  private normaliseBands(bands: BandInput[] = []) {
    return bands.map((band, index) => ({
      minimumPercentage: Number(band.minimumPercentage),
      maximumPercentage: Number(band.maximumPercentage),
      grade: String(band.grade).trim().toUpperCase(),
      gradePoint: band.gradePoint == null ? null : Number(band.gradePoint),
      remark: band.remark?.trim() || null,
      description: band.description?.trim() || null,
      classification: band.classification?.trim() || null,
      isPass: Boolean(band.isPass),
      sequence: band.sequence == null ? index : Number(band.sequence),
    }));
  }

  private async assertScopeEntities(schoolId: string, scope: Record<string, any>) {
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

  // ---------- Grading scales ----------

  async createScale(schoolId: string, dto: CreateGradingScaleDto, actorId: string) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.gradingScale.findFirst({ where: { schoolId, code } });
    if (existing) throw new ConflictException('A grading scale with this code already exists.');

    const bands = this.validateBands(this.normaliseBands(dto.gradeBands));
    if (dto.policyId) {
      const policy = await this.prisma.gradingPolicy.findFirst({
        where: { id: dto.policyId, schoolId },
        select: { id: true },
      });
      if (!policy) throw new NotFoundException('Grading policy not found in this school.');
    }

    const scale = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.gradingScale.updateMany({ where: { schoolId }, data: { isDefault: false } });
      }
      return tx.gradingScale.create({
        data: {
          schoolId,
          name: dto.name.trim(),
          code,
          description: dto.description?.trim() || null,
          policyId: dto.policyId || null,
          educationLevel: dto.educationLevel ? dto.educationLevel.trim().toUpperCase() : null,
          programme: dto.programme?.trim() || null,
          isDefault: Boolean(dto.isDefault),
          status: dto.status ?? true,
          gradeBands: { create: bands },
        },
        include: { gradeBands: { orderBy: { sequence: 'asc' } } },
      });
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GRADING_SCALE_CREATED',
      module: 'GRADING',
      resourceId: scale.id,
      metadata: { code: scale.code, bands: bands.length },
    });
    return scale;
  }

  async updateScale(schoolId: string, id: string, dto: UpdateGradingScaleDto, actorId: string) {
    const scale = await this.prisma.gradingScale.findFirst({ where: { id, schoolId } });
    if (!scale) throw new NotFoundException('Grading scale not found');

    const code = dto.code ? dto.code.trim().toUpperCase() : undefined;
    if (code && code !== scale.code) {
      const duplicate = await this.prisma.gradingScale.findFirst({
        where: { schoolId, code, NOT: { id } },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException('A grading scale with this code already exists.');
    }
    if (dto.policyId) {
      const policy = await this.prisma.gradingPolicy.findFirst({
        where: { id: dto.policyId, schoolId },
        select: { id: true },
      });
      if (!policy) throw new NotFoundException('Grading policy not found in this school.');
    }

    const bands =
      dto.gradeBands !== undefined
        ? this.validateBands(this.normaliseBands(dto.gradeBands))
        : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.gradingScale.updateMany({ where: { schoolId, NOT: { id } }, data: { isDefault: false } });
      }
      if (bands) {
        await tx.gradeBand.deleteMany({ where: { gradingScaleId: id } });
      }
      return tx.gradingScale.update({
        where: { id },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(code ? { code } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.policyId !== undefined ? { policyId: dto.policyId || null } : {}),
          ...(dto.educationLevel !== undefined
            ? { educationLevel: dto.educationLevel ? dto.educationLevel.trim().toUpperCase() : null }
            : {}),
          ...(dto.programme !== undefined ? { programme: dto.programme?.trim() || null } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(bands ? { gradeBands: { create: bands } } : {}),
        },
        include: { gradeBands: { orderBy: { sequence: 'asc' } } },
      });
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GRADING_SCALE_UPDATED',
      module: 'GRADING',
      resourceId: id,
      metadata: { code: updated.code, bands: updated.gradeBands.length },
    });
    return updated;
  }

  async calculateGrade(schoolId: string, scaleId: string, percentage: number) {
    const scale = await this.prisma.gradingScale.findFirst({
      where: { id: scaleId, schoolId },
      select: { id: true },
    });
    if (!scale) throw new NotFoundException('Grading scale not found');
    const bands = await this.prisma.gradeBand.findMany({
      where: { gradingScaleId: scaleId },
      orderBy: { minimumPercentage: 'desc' },
    });
    const pct = Number(percentage);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw new BadRequestException('Percentage must be between 0 and 100.');
    }
    return bands.find((b) => pct >= b.minimumPercentage && pct <= b.maximumPercentage) || null;
  }

  async findAllScales(schoolId: string) {
    return this.prisma.gradingScale.findMany({
      where: { schoolId },
      include: {
        gradeBands: { orderBy: { sequence: 'asc' } },
        policy: { select: { id: true, name: true, educationLevel: true, isDefault: true } },
      },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  async findOne(schoolId: string, id: string) {
    const scale = await this.prisma.gradingScale.findFirst({
      where: { id, schoolId },
      include: { gradeBands: { orderBy: { sequence: 'asc' } }, policy: true },
    });
    if (!scale) throw new NotFoundException('Grading scale not found');
    return scale;
  }

  // ---------- Grading policies ----------

  async listPolicies(schoolId: string) {
    return this.prisma.gradingPolicy.findMany({
      where: { schoolId },
      include: {
        scales: {
          include: { gradeBands: { orderBy: { sequence: 'asc' } } },
          orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        },
      },
      orderBy: [{ isDefault: 'desc' }, { educationLevel: 'asc' }, { name: 'asc' }],
    });
  }

  async getPolicy(schoolId: string, id: string) {
    const policy = await this.prisma.gradingPolicy.findFirst({
      where: { id, schoolId },
      include: { scales: { include: { gradeBands: { orderBy: { sequence: 'asc' } } } } },
    });
    if (!policy) throw new NotFoundException('Grading policy not found');
    return policy;
  }

  private async preparePolicyData(
    schoolId: string,
    dto: Partial<CreateGradingPolicyDto> & { calculationRules?: any },
  ) {
    const scope = {
      classId: dto.classId ?? null,
      subjectId: dto.subjectId ?? null,
      academicYearId: dto.academicYearId ?? null,
      termId: dto.termId ?? null,
    };
    await this.assertScopeEntities(schoolId, scope);
    const educationLevel = dto.educationLevel
      ? dto.educationLevel.trim().toUpperCase()
      : null;
    if (educationLevel && !normaliseEducationLevel(educationLevel) && educationLevel !== 'BASIC') {
      throw new BadRequestException('Education level must be PRIMARY, JHS, BASIC, SHS, TVET or TERTIARY.');
    }
    const rules =
      dto.calculationRules !== undefined
        ? this.validateCalculationRules(dto.calculationRules)
        : undefined;
    return {
      name: dto.name?.trim(),
      description: dto.description === undefined ? undefined : dto.description?.trim() || null,
      framework: dto.framework === undefined ? undefined : dto.framework?.trim() || null,
      presetCode: dto.presetCode === undefined ? undefined : dto.presetCode?.trim() || null,
      educationLevel,
      programme: dto.programme === undefined ? undefined : dto.programme?.trim() || null,
      ...scope,
      ...(rules !== undefined ? { calculationRules: rules } : {}),
    };
  }

  async createPolicy(schoolId: string, dto: CreateGradingPolicyDto, actorId: string) {
    if (!dto.name?.trim()) throw new BadRequestException('A grading policy name is required.');
    const data = await this.preparePolicyData(schoolId, dto);
    const policy = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.gradingPolicy.updateMany({
          where: { schoolId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.gradingPolicy.create({
        data: {
          schoolId,
          name: data.name!,
          description: data.description ?? null,
          framework: data.framework ?? null,
          presetCode: data.presetCode ?? null,
          educationLevel: data.educationLevel,
          programme: data.programme ?? null,
          classId: data.classId,
          subjectId: data.subjectId,
          academicYearId: data.academicYearId,
          termId: data.termId,
          isDefault: Boolean(dto.isDefault),
          status: dto.status ?? true,
          calculationRules: (data.calculationRules ?? null) as any,
          updatedBy: actorId,
        },
        include: { scales: { include: { gradeBands: true } } },
      });
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GRADING_POLICY_CREATED',
      module: 'GRADING',
      resourceId: policy.id,
      metadata: { name: policy.name, educationLevel: policy.educationLevel, isDefault: policy.isDefault },
    });
    return policy;
  }

  async updatePolicy(schoolId: string, id: string, dto: UpdateGradingPolicyDto, actorId: string) {
    const existing = await this.prisma.gradingPolicy.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Grading policy not found');
    if (dto.name !== undefined && !dto.name?.trim()) {
      throw new BadRequestException('A grading policy name is required.');
    }
    const data = await this.preparePolicyData(schoolId, dto);
    for (const field of ['classId', 'subjectId', 'academicYearId', 'termId'] as const) {
      if ((dto as any)[field] === null) (data as any)[field] = null;
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.gradingPolicy.updateMany({
          where: { schoolId, isDefault: true, NOT: { id } },
          data: { isDefault: false },
        });
      }
      return tx.gradingPolicy.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(data.framework !== undefined ? { framework: data.framework } : {}),
          ...(data.presetCode !== undefined ? { presetCode: data.presetCode } : {}),
          ...(dto.educationLevel !== undefined ? { educationLevel: data.educationLevel } : {}),
          ...(dto.programme !== undefined ? { programme: data.programme ?? null } : {}),
          ...(dto.classId !== undefined ? { classId: dto.classId ?? null } : {}),
          ...(dto.subjectId !== undefined ? { subjectId: dto.subjectId ?? null } : {}),
          ...(dto.academicYearId !== undefined ? { academicYearId: dto.academicYearId ?? null } : {}),
          ...(dto.termId !== undefined ? { termId: dto.termId ?? null } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.calculationRules !== undefined
            ? { calculationRules: data.calculationRules as any }
            : {}),
          version: { increment: 1 },
          updatedBy: actorId,
        },
        include: { scales: { include: { gradeBands: true } } },
      });
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GRADING_POLICY_UPDATED',
      module: 'GRADING',
      resourceId: id,
      metadata: {
        changedFields: Object.keys(dto).filter((key) => (dto as any)[key] !== undefined),
        version: updated.version,
      },
    });
    return updated;
  }

  async togglePolicyStatus(schoolId: string, id: string, status: boolean, actorId: string) {
    const existing = await this.prisma.gradingPolicy.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Grading policy not found');
    const updated = await this.prisma.gradingPolicy.update({
      where: { id },
      data: { status, version: { increment: 1 }, updatedBy: actorId },
    });
    await this.audit.log({
      userId: actorId,
      schoolId,
      action: status ? 'GRADING_POLICY_ACTIVATED' : 'GRADING_POLICY_DEACTIVATED',
      module: 'GRADING',
      resourceId: id,
      metadata: { name: updated.name },
    });
    return updated;
  }

  async previewPolicy(schoolId: string, id: string, dto: PreviewGradingPolicyDto = {}) {
    const policy = await this.getPolicy(schoolId, id);
    const scales = [...(policy.scales || [])]
      .filter((scale) => scale.status !== false && Array.isArray(scale.gradeBands) && scale.gradeBands.length > 0)
      .sort(
        (a, b) =>
          Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) ||
          String(a.name).localeCompare(String(b.name)),
      );
    const chosen = dto.scaleCode
      ? scales.find((scale) => scale.code.toUpperCase() === dto.scaleCode!.toUpperCase())
      : scales[0];
    if (!chosen) throw new BadRequestException('This policy has no active grading scale with grade bands.');
    const bands = [...chosen.gradeBands].sort((a, b) => b.minimumPercentage - a.minimumPercentage);
    const percentages =
      Array.isArray(dto.percentages) && dto.percentages.length
        ? dto.percentages
        : DEFAULT_SAMPLE_PERCENTAGES;
    const rules = this.validateCalculationRules(policy.calculationRules ?? {}) || {};
    const thresholds = rules.classificationThresholds || [];
    const classificationFor = (percentage: number, gpa: number | null) => {
      const basis = rules.classificationBasis || 'PERCENTAGE';
      const relevant = thresholds
        .filter((item: any) => (basis === 'GPA' ? item.minGpa !== undefined : item.minPercentage !== undefined))
        .sort(
          (a: any, b: any) =>
            Number(basis === 'GPA' ? b.minGpa : b.minPercentage) -
            Number(basis === 'GPA' ? a.minGpa : a.minPercentage),
        );
      if (basis === 'GPA' && gpa === null) return null;
      const value = basis === 'GPA' ? gpa! : percentage;
      return (
        relevant.find((item: any) => value >= Number(basis === 'GPA' ? item.minGpa : item.minPercentage))
          ?.label ?? null
      );
    };
    const sample = percentages
      .filter((p) => Number.isFinite(Number(p)) && Number(p) >= 0 && Number(p) <= 100)
      .map((p) => {
        const percentage = Number(p);
        const matched = gradeForPercentage(bands as any, percentage);
        return {
          percentage,
          grade: matched.grade,
          gradePoint: matched.gradePoint,
          remark: matched.remark,
          classification: classificationFor(percentage, matched.gradePoint),
          isPass: matched.isPass ?? percentage >= Number(rules.passMark ?? 50),
        };
      });
    return {
      policy: {
        id: policy.id,
        name: policy.name,
        educationLevel: policy.educationLevel,
        version: policy.version,
      },
      scale: { id: chosen.id, name: chosen.name, code: chosen.code },
      calculationRules: rules,
      bands,
      sample,
    };
  }

  async effectivePolicy(schoolId: string, query: Record<string, any> = {}) {
    const context: GradingPolicyContext = {
      educationLevel: query.educationLevel ?? null,
      programme: query.programme ?? null,
      classId: query.classId ?? null,
      subjectId: query.subjectId ?? null,
      academicYearId: query.academicYearId ?? null,
      termId: query.termId ?? null,
    };
    if (context.classId) {
      const klass: any = await this.prisma.class.findFirst({
        where: { id: context.classId, schoolId },
        select: { id: true, name: true, code: true, level: true },
      });
      if (!klass) throw new NotFoundException('Class not found in this school.');
      context.className = klass.name;
      context.classCode = klass.code;
      context.classLevel = klass.level;
    }
    try {
      const levelSetting = await this.prisma.schoolSetting.findFirst({
        where: { schoolId, key: 'school_level' },
        select: { value: true },
      });
      if (levelSetting?.value) context.schoolLevel = String(levelSetting.value);
    } catch {
      // Optional enrichment only.
    }
    const resolved = await resolveGradingPolicy(this.prisma, schoolId, context);
    return {
      policyId: resolved.policyId,
      policyName: resolved.policyName,
      scaleId: resolved.scaleId,
      scaleName: resolved.scaleName,
      source: resolved.source,
      educationLevel: resolved.educationLevel,
      passThreshold: resolved.passThreshold,
      topPerformerThreshold: resolved.topPerformerThreshold,
      bands: resolved.bands,
      calculationRules: resolved.calculationRules,
      snapshot: buildPolicySnapshot(resolved),
    };
  }

  // ---------- Grade point configuration ----------

  async getGradePointConfig(schoolId: string, scaleId?: string) {
    const scales = await this.prisma.gradingScale.findMany({
      where: { schoolId, ...(scaleId ? { id: scaleId } : {}) },
      include: { gradeBands: { orderBy: { sequence: 'asc' } }, policy: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    if (scaleId && scales.length === 0) throw new NotFoundException('Grading scale not found');
    return scales.map((scale) => {
      const rules = scale.policy?.calculationRules as any;
      return {
        scaleId: scale.id,
        scaleName: scale.name,
        scaleCode: scale.code,
        educationLevel: scale.educationLevel ?? scale.policy?.educationLevel ?? null,
        policyId: scale.policyId,
        policyName: scale.policy?.name ?? null,
        gpaEnabled: Boolean(rules?.gpa?.enabled),
        gpaConfig: rules?.gpa ?? null,
        classificationBasis: rules?.classificationBasis ?? rules?.gpa?.basis ?? null,
        classificationThresholds:
          rules?.classificationThresholds ?? rules?.gpa?.classification ?? [],
        gradePoints: (scale.gradeBands || []).map((band) => ({
          grade: band.grade,
          minimumPercentage: band.minimumPercentage,
          maximumPercentage: band.maximumPercentage,
          gradePoint: band.gradePoint,
          isPass: band.isPass,
        })),
      };
    });
  }

  async updateGradePointConfig(
    schoolId: string,
    scaleId: string,
    dto: UpdateGradePointConfigDto,
    actorId: string,
  ) {
    const scale = await this.prisma.gradingScale.findFirst({
      where: { id: scaleId, schoolId },
      include: { gradeBands: true, policy: true },
    });
    if (!scale) throw new NotFoundException('Grading scale not found');

    const updates: Array<{ id: string; gradePoint: number | null }> = [];
    if (dto.gradePoints !== undefined) {
      if (!Array.isArray(dto.gradePoints)) {
        throw new BadRequestException('gradePoints must be a list of grade/gradePoint pairs.');
      }
      const seen = new Set<string>();
      for (const item of dto.gradePoints) {
        const grade = String(item?.grade ?? '').trim().toUpperCase();
        if (!grade) throw new BadRequestException('Each grade point update needs a grade label.');
        if (seen.has(grade)) throw new BadRequestException(`Grade ${grade} appears more than once.`);
        seen.add(grade);
        const band = scale.gradeBands.find((candidate) => candidate.grade.toUpperCase() === grade);
        if (!band) throw new BadRequestException(`Grade ${grade} does not exist on scale ${scale.name}.`);
        let point: number | null = null;
        if (
          item.gradePoint !== null &&
          item.gradePoint !== undefined &&
          (item.gradePoint as any) !== ''
        ) {
          point = Number(item.gradePoint);
          if (!Number.isFinite(point) || point < 0 || point > 10) {
            throw new BadRequestException(`Grade ${grade} grade point must be between 0 and 10.`);
          }
        }
        updates.push({ id: band.id, gradePoint: point });
      }
    }
    if (dto.gpa !== undefined && (typeof dto.gpa !== 'object' || Array.isArray(dto.gpa))) {
      throw new BadRequestException('gpa configuration must be an object.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      for (const item of updates) {
        await tx.gradeBand.update({ where: { id: item.id }, data: { gradePoint: item.gradePoint } });
      }

      let policyId = scale.policyId;
      if (!policyId && (dto.gpa !== undefined || dto.enabled !== undefined)) {
        const rules = this.validateCalculationRules({ gpa: { ...(dto.gpa || {}), enabled: dto.enabled ?? true } });
        const created = await tx.gradingPolicy.create({
          data: {
            schoolId,
            name: `${scale.name} Policy`,
            educationLevel: scale.educationLevel,
            programme: scale.programme,
            status: true,
            calculationRules: rules as any,
            updatedBy: actorId,
          },
        });
        policyId = created.id;
        await tx.gradingScale.update({ where: { id: scaleId }, data: { policyId } });
      } else if (policyId && (dto.gpa !== undefined || dto.enabled !== undefined)) {
        const policy = await tx.gradingPolicy.findUnique({ where: { id: policyId } });
        if (policy) {
          const existingRules = (policy.calculationRules as any) || {};
          const gpa = { ...(existingRules.gpa || {}), ...(dto.gpa || {}) };
          if (dto.enabled !== undefined) gpa.enabled = dto.enabled;
          const merged = this.validateCalculationRules({
            ...existingRules,
            gpa,
            ...(dto.gpa?.classification
              ? { classificationThresholds: dto.gpa.classification }
              : {}),
          });
          await tx.gradingPolicy.update({
            where: { id: policyId },
            data: { calculationRules: merged as any, version: { increment: 1 }, updatedBy: actorId },
          });
        }
      }

      return tx.gradingScale.findFirst({
        where: { id: scaleId },
        include: { gradeBands: { orderBy: { sequence: 'asc' } }, policy: true },
      });
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GRADE_POINTS_UPDATED',
      module: 'GRADING',
      resourceId: scaleId,
      metadata: {
        updatedGrades: updates.map((item) => item.id),
        gpaUpdated: dto.gpa !== undefined || dto.enabled !== undefined,
      },
    });
    return updated;
  }

  // ---------- Platform Ghanaian presets ----------

  private platformPresetRowToDefinition(row: any) {
    const fallback = getPresetDefinition(row.code);
    return {
      code: row.code,
      name: row.name,
      educationLevel: row.educationLevel,
      framework: row.framework || fallback?.framework || '',
      country: row.country || 'GH',
      description: row.description || fallback?.description || '',
      gradeBands: row.gradeBands,
      calculationRules: row.calculationRules,
      isActive: row.isActive !== false,
      version: row.version ?? 1,
    };
  }

  async listPlatformPresets(includeInactive = true) {
    let rows: any[] = [];
    try {
      rows = await this.prisma.gradingPreset.findMany({
        where: includeInactive ? {} : { isActive: true },
        orderBy: [{ educationLevel: 'asc' }, { name: 'asc' }],
      });
    } catch {
      rows = [];
    }
    if (rows.length > 0) {
      return rows.map((row) => this.platformPresetRowToDefinition(row));
    }
    return GHANAIAN_GRADING_PRESETS.map((preset) => ({
      ...getPresetDefinition(preset.code)!,
      isActive: true,
      version: 1,
    })).filter((preset) => includeInactive || preset.code.length > 0);
  }

  async seedPlatformPresets(actorId: string) {
    const results = [];
    for (const preset of GHANAIAN_GRADING_PRESETS) {
      const definition = getPresetDefinition(preset.code)!;
      this.validateBands(definition.gradeBands as any[]);
      const rules = this.validateCalculationRules(definition.calculationRules);
      const row = await this.prisma.gradingPreset.upsert({
        where: { code: definition.code },
        update: {
          name: definition.name,
          educationLevel: definition.educationLevel,
          framework: definition.framework,
          country: definition.country,
          description: definition.description,
          gradeBands: definition.gradeBands as any,
          calculationRules: rules as any,
          updatedBy: actorId,
        },
        create: {
          code: definition.code,
          name: definition.name,
          educationLevel: definition.educationLevel,
          framework: definition.framework,
          country: definition.country,
          description: definition.description,
          gradeBands: definition.gradeBands as any,
          calculationRules: rules as any,
          createdBy: actorId,
          updatedBy: actorId,
        },
      });
      results.push(row);
    }
    await this.audit.log({
      userId: actorId,
      action: 'GRADING_PRESETS_SEEDED',
      module: 'GRADING',
      metadata: { count: results.length },
    });
    return results;
  }

  async updatePlatformPreset(identifier: string, dto: UpdatePresetDto, actorId: string) {
    let row: any = null;
    try {
      row =
        (await this.prisma.gradingPreset.findFirst({ where: { id: identifier } })) ||
        (await this.prisma.gradingPreset.findUnique({
          where: { code: identifier.toUpperCase() },
        }));
    } catch {
      row = null;
    }
    if (!row) {
      // Allow editing a not-yet-materialised built-in preset by seeding it.
      const definition = getPresetDefinition(identifier);
      if (!definition) throw new NotFoundException('Grading preset not found.');
      await this.seedPlatformPresets(actorId);
      row = await this.prisma.gradingPreset.findUnique({ where: { code: definition.code } });
    }
    if (!row) throw new NotFoundException('Grading preset not found.');

    const bands =
      dto.gradeBands !== undefined
        ? this.validateBands(
            dto.gradeBands.map((band: any, index: number) => ({
              ...band,
              sequence: band.sequence ?? index,
            })),
          )
        : undefined;
    const rules =
      dto.calculationRules !== undefined
        ? this.validateCalculationRules(dto.calculationRules)
        : undefined;
    const updated = await this.prisma.gradingPreset.update({
      where: { id: row.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
        ...(dto.framework !== undefined ? { framework: dto.framework.trim() || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(bands ? { gradeBands: bands as any } : {}),
        ...(rules ? { calculationRules: rules as any } : {}),
        version: { increment: 1 },
        updatedBy: actorId,
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'GRADING_PRESET_UPDATED',
      module: 'GRADING',
      resourceId: updated.id,
      metadata: {
        code: updated.code,
        version: updated.version,
        changedFields: Object.keys(dto).filter((key) => (dto as any)[key] !== undefined),
      },
    });
    return updated;
  }

  async previewPlatformPreset(code: string, percentage?: number) {
    const normalisedCode = String(code || '').trim().toUpperCase();
    let definition: any = null;
    try {
      const row = await this.prisma.gradingPreset.findUnique({ where: { code: normalisedCode } });
      if (row) definition = this.platformPresetRowToDefinition(row);
    } catch {
      definition = null;
    }
    if (!definition) definition = getPresetDefinition(normalisedCode);
    if (!definition) throw new NotFoundException('Grading preset not found.');
    const bands = this.validateBands(definition.gradeBands as any[]);
    const pct = percentage === undefined ? null : Number(percentage);
    if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100)) {
      throw new BadRequestException('Percentage must be between 0 and 100.');
    }
    return {
      preset: definition,
      bands,
      sample: pct === null ? null : gradeForPercentage(bands as any, pct),
    };
  }

  async applyPreset(schoolId: string, code: string, dto: ApplyGradingPresetDto, actorId: string) {
    const normalisedCode = String(code || '').trim().toUpperCase();
    let platformRow: any = null;
    try {
      platformRow = await this.prisma.gradingPreset.findUnique({
        where: { code: normalisedCode },
      });
    } catch {
      platformRow = null;
    }
    const definition = platformRow
      ? this.platformPresetRowToDefinition(platformRow)
      : getPresetDefinition(normalisedCode);
    if (!definition) throw new NotFoundException('Grading preset not found.');
    if (platformRow && platformRow.isActive === false) {
      throw new BadRequestException(
        'This grading preset has been retired by the platform administrator.',
      );
    }
    const bands = this.validateBands(
      (definition.gradeBands || []).map((band: any, index: number) => ({
        ...band,
        sequence: band.sequence ?? index,
      })) as any[],
    );
    const rules = this.validateCalculationRules(definition.calculationRules);
    await this.assertScopeEntities(schoolId, {
      classId: dto.classId ?? null,
      subjectId: dto.subjectId ?? null,
      academicYearId: dto.academicYearId ?? null,
      termId: dto.termId ?? null,
    });

    const educationLevel = (dto.educationLevel || definition.educationLevel || '').toUpperCase();
    const existing = await this.prisma.gradingPolicy.findFirst({
      where: {
        schoolId,
        presetCode: normalisedCode,
        classId: dto.classId ?? null,
        subjectId: dto.subjectId ?? null,
        educationLevel,
      },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(
        'This preset is already applied at this scope. Edit the existing policy or its grade scale instead.',
      );
    }

    const applied = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault !== false) {
        await tx.gradingPolicy.updateMany({
          where: { schoolId, isDefault: true },
          data: { isDefault: false },
        });
      }
      const policy = await tx.gradingPolicy.create({
        data: {
          schoolId,
          name: dto.name?.trim() || definition.name,
          description: definition.description,
          framework: definition.framework,
          presetCode: normalisedCode,
          educationLevel,
          programme: dto.programme?.trim() || null,
          classId: dto.classId ?? null,
          subjectId: dto.subjectId ?? null,
          academicYearId: dto.academicYearId ?? null,
          termId: dto.termId ?? null,
          isDefault: dto.isDefault !== false,
          status: true,
          calculationRules: rules as any,
          updatedBy: actorId,
        },
      });

      let scaleCode = `${normalisedCode}-SCALE`;
      const duplicateScale = await tx.gradingScale.findFirst({
        where: { schoolId, code: scaleCode },
        select: { id: true },
      });
      if (duplicateScale) scaleCode = `${scaleCode}-${Date.now().toString(36).toUpperCase()}`;
      const scale = await tx.gradingScale.create({
        data: {
          schoolId,
          policyId: policy.id,
          name: `${definition.name} Scale`,
          code: scaleCode,
          description: definition.description,
          educationLevel,
          programme: dto.programme?.trim() || null,
          isDefault: dto.makeDefaultScale !== false,
          status: true,
          gradeBands: { create: bands },
        },
        include: { gradeBands: { orderBy: { sequence: 'asc' } } },
      });

      let structure = await tx.assessmentStructure.findFirst({
        where: { schoolId, isDefault: true, isActive: true },
      });
      if (!structure) {
        let structureCode = `${normalisedCode}-STRUCTURE`;
        const duplicateStructure = await tx.assessmentStructure.findFirst({
          where: { schoolId, code: structureCode },
          select: { id: true },
        });
        if (duplicateStructure) {
          structureCode = `${structureCode}-${Date.now().toString(36).toUpperCase()}`;
        }
        const components = structureComponentsFromPreset({
          ...definition,
          educationLevel: educationLevel as any,
          calculationRules: rules as any,
        });
        structure = await tx.assessmentStructure.create({
          data: {
            schoolId,
            name: `${definition.name} Assessment Structure`,
            code: structureCode,
            description: `Default components derived from ${normalisedCode}: continuous assessment and examination allocations.`,
            educationLevel,
            classId: dto.classId ?? null,
            subjectId: dto.subjectId ?? null,
            academicYearId: dto.academicYearId ?? null,
            termId: dto.termId ?? null,
            isDefault: true,
            isActive: true,
            components: components as any,
          },
        });
      }

      const policyResult = await tx.gradingPolicy.findUnique({
        where: { id: policy.id },
        include: { scales: { include: { gradeBands: { orderBy: { sequence: 'asc' } } } } },
      });
      return { policy: policyResult, scale, structure };
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GRADING_PRESET_APPLIED',
      module: 'GRADING',
      resourceId: applied.policy?.id,
      metadata: {
        presetCode: normalisedCode,
        scaleId: applied.scale.id,
        structureId: (applied.structure as any)?.id,
        educationLevel: applied.policy?.educationLevel,
      },
    });
    return applied;
  }
}
