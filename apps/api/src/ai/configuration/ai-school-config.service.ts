import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { AiEntitlementService } from '../entitlement/ai-entitlement.service';
import { AiUsageService } from '../usage/ai-usage.service';
import { UpdateAiSchoolConfigDto } from '../dto/ai-config.dto';

@Injectable()
export class AiSchoolConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlement: AiEntitlementService,
    private readonly usage: AiUsageService,
  ) {}

  async get(schoolId: string) {
    return this.prisma.aiSchoolConfig.findUnique({ where: { schoolId } });
  }

  async upsert(schoolId: string, actorId: string, dto: UpdateAiSchoolConfigDto) {
    const existing = await this.get(schoolId);
    const data: Record<string, any> = { updatedById: actorId };

    if (dto.enabled !== undefined) data.enabled = Boolean(dto.enabled);

    if (dto.allowedTaskKeys !== undefined) {
      if (Array.isArray(dto.allowedTaskKeys)) {
        const routes = await this.prisma.aiTaskRoute.findMany({ select: { taskKey: true } });
        const known = new Set(routes.map((r) => r.taskKey));
        const unknown = dto.allowedTaskKeys.filter((k) => !known.has(k));
        if (unknown.length) {
          throw new BadRequestException(`Unknown AI task keys: ${unknown.join(', ')}`);
        }
      }
      data.allowedTaskKeys = dto.allowedTaskKeys;
    }

    if (dto.allowedRoles !== undefined) {
      if (Array.isArray(dto.allowedRoles)) {
        for (const role of dto.allowedRoles) {
          if (typeof role !== 'string' || !/^[A-Z][A-Z0-9_]{1,40}$/.test(role)) {
            throw new BadRequestException(`Invalid role name "${role}".`);
          }
        }
      }
      data.allowedRoles = dto.allowedRoles;
    }

    for (const key of ['dailyRequestLimit', 'monthlyRequestLimit', 'monthlyCostBudgetMicros'] as const) {
      if (dto[key] !== undefined) data[key] = dto[key] === null ? null : Math.max(0, Math.trunc(Number(dto[key])));
    }
    if (dto.extraOptions !== undefined) data.extraOptions = dto.extraOptions;

    const config = existing
      ? await this.prisma.aiSchoolConfig.update({ where: { schoolId }, data })
      : await this.prisma.aiSchoolConfig.create({
          data: {
            schoolId,
            enabled: dto.enabled ?? false,
            allowedTaskKeys: dto.allowedTaskKeys ?? null,
            allowedRoles: dto.allowedRoles ?? null,
            dailyRequestLimit: data.dailyRequestLimit ?? null,
            monthlyRequestLimit: data.monthlyRequestLimit ?? null,
            monthlyCostBudgetMicros: data.monthlyCostBudgetMicros ?? null,
            extraOptions: (dto.extraOptions ?? null) as any,
            createdById: actorId,
            updatedById: actorId,
          },
        });

    await this.audit.log({
      schoolId,
      userId: actorId,
      action: 'AI_SCHOOL_CONFIG_UPDATED',
      module: 'AI',
      resourceId: config.id,
      metadata: { changed: Object.keys(data).filter((k) => k !== 'updatedById') },
    });
    return config;
  }

  /** Per-member view: which tasks this user can actually use right now. */
  async statusFor(schoolId: string, roles: string[]) {
    const routes = await this.prisma.aiTaskRoute.findMany({
      where: { enabled: true },
      orderBy: { taskKey: 'asc' },
    });
    const decisions = await Promise.all(
      routes.map(async (route) => ({
        taskKey: route.taskKey,
        label: route.label,
        ...(await this.entitlement.canUse(schoolId, roles, route.taskKey)),
      })),
    );
    const allowed = decisions.filter((d) => d.allowed);
    return {
      anyAllowed: allowed.length > 0,
      tasks: decisions.map(({ allowed: ok, ...rest }) => ({ ...rest, allowed: ok })),
    };
  }
}
