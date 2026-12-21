import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AiConfigurationService } from '../configuration/ai-configuration.service';

export interface AiAccessDecision {
  allowed: boolean;
  reason: string;
  /** Stable machine code: not-configured | platform-disabled | school-disabled | ... */
  code: string;
  taskKey: string;
  route?: any;
  schoolConfig?: any;
}

const ACTIVE_SUBSCRIPTION_STATUSES = ['ACTIVE', 'TRIALING', 'PAST_DUE'];

@Injectable()
export class AiEntitlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AiConfigurationService,
  ) {}

  /**
   * Default-deny gate. Every layer must explicitly opt in:
   * platform switch -> configured route -> school enablement -> task/role
   * allow-list -> plan feature (when the route demands one) -> quotas.
   */
  async canUse(
    schoolId: string,
    userRoles: string[],
    taskKey: string,
  ): Promise<AiAccessDecision> {
    const deny = (code: string, reason: string, extra: Partial<AiAccessDecision> = {}): AiAccessDecision => ({
      allowed: false,
      code,
      reason,
      taskKey,
      ...extra,
    });

    if (!schoolId) return deny('no-school', 'An active school workspace is required to use AI features.');

    const [settings, route, schoolConfig] = await Promise.all([
      this.config.getPlatformSettings(),
      this.prisma.aiTaskRoute.findUnique({ where: { taskKey } }),
      this.prisma.aiSchoolConfig.findUnique({ where: { schoolId } }),
    ]);

    if (!settings?.platformEnabled) {
      return deny('platform-disabled', 'AI is disabled platform-wide by the Super Admin.', { route, schoolConfig });
    }
    if (!route || !route.enabled) {
      return deny('route-missing', `The AI task "${taskKey}" is not enabled on this platform.`, { schoolConfig });
    }
    const execution = await this.config.resolveExecution(taskKey);
    if (!execution) {
      return deny('not-configured', 'No enabled AI model is configured for this task yet.', { route, schoolConfig });
    }
    if (!schoolConfig || !schoolConfig.enabled) {
      return deny('school-disabled', 'AI is not enabled for your school. Ask your school administrator.', { route });
    }

    const allowedTasks = Array.isArray(schoolConfig.allowedTaskKeys) ? schoolConfig.allowedTaskKeys : null;
    if (allowedTasks && !allowedTasks.includes(taskKey)) {
      return deny('task-disabled', `Your school has not enabled the AI task "${taskKey}".`, { route, schoolConfig });
    }

    const roleGate = (list: unknown): boolean => {
      if (!Array.isArray(list) || list.length === 0) return true;
      return list.some((role) => userRoles.includes(String(role)));
    };
    if (!roleGate(schoolConfig.allowedRoles)) {
      return deny('role-disabled', 'Your role does not have access to the AI assistant.', { route, schoolConfig });
    }
    if (!roleGate(route.allowedRoles)) {
      return deny('role-not-allowed', `The AI task "${taskKey}" is restricted to specific roles.`, { route, schoolConfig });
    }

    if (route.requiredFeature) {
      const enabled = await this.planFeatureEnabled(schoolId, route.requiredFeature);
      if (!enabled) {
        return deny('feature-not-entitled', `Your subscription plan does not include ${route.requiredFeature}.`, {
          route,
          schoolConfig,
        });
      }
    }

    const quota = await this.checkQuotas(schoolId, settings, schoolConfig);
    if (!quota.allowed) return deny(quota.code, quota.reason, { route, schoolConfig });

    return { allowed: true, code: 'ok', reason: '', taskKey, route, schoolConfig };
  }

  /** Explicit opt-in only: a missing plan or missing key means NOT entitled. */
  async planFeatureEnabled(schoolId: string, featureKey: string): Promise<boolean> {
    const subscription = await this.prisma.schoolSubscription.findUnique({
      where: { schoolId },
      select: { status: true, currentPeriodEnd: true, plan: { select: { features: true, status: true } } },
    });
    if (!subscription) return false;
    if (!ACTIVE_SUBSCRIPTION_STATUSES.includes(String(subscription.status))) return false;
    if (subscription.currentPeriodEnd && subscription.currentPeriodEnd < new Date() && subscription.status !== 'PAST_DUE') {
      return false;
    }
    if (subscription.plan?.status && subscription.plan.status !== 'ACTIVE') return false;
    return featureExplicitlyOn(subscription.plan?.features, featureKey);
  }

  private async checkQuotas(schoolId: string, settings: any, schoolConfig: any) {
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const periodKey = this.periodKey(new Date());

    const dailyLimit = schoolConfig.dailyRequestLimit ?? settings.defaultDailyRequestLimit ?? null;
    if (dailyLimit && dailyLimit > 0) {
      const used = await this.prisma.aiUsageRecord.count({
        where: { schoolId, createdAt: { gte: dayStart }, status: { in: ['RESERVED', 'COMPLETED'] } },
      });
      if (used >= dailyLimit) {
        return { allowed: false, code: 'daily-quota', reason: "Today's AI request limit for your school has been reached." };
      }
    }

    const monthlyLimit = schoolConfig.monthlyRequestLimit ?? null;
    const monthlyBudget =
      schoolConfig.monthlyCostBudgetMicros ?? settings.defaultMonthlyCostBudgetMicros ?? null;
    if ((monthlyLimit && monthlyLimit > 0) || (monthlyBudget && monthlyBudget > 0)) {
      const period = await this.prisma.aiUsagePeriod.findUnique({
        where: { schoolId_periodKey: { schoolId, periodKey } },
      });
      if (monthlyLimit && monthlyLimit > 0 && (period?.requestCount ?? 0) >= monthlyLimit) {
        return { allowed: false, code: 'monthly-quota', reason: 'This month\u2019s AI request limit has been reached.' };
      }
      if (monthlyBudget && monthlyBudget > 0 && (period?.costMicros ?? 0) >= monthlyBudget) {
        return { allowed: false, code: 'budget', reason: 'This month\u2019s AI usage budget has been reached.' };
      }
    }
    return { allowed: true as const };
  }

  periodKey(date: Date): string {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }
}

/** features may be {"AI_ASSISTANT": true}, ["AI_ASSISTANT"], or {"features": [...]}. */
export function featureExplicitlyOn(features: unknown, key: string): boolean {
  if (!features || typeof features !== 'object') return false;
  if (Array.isArray(features)) return features.map(String).includes(key);
  const record = features as Record<string, unknown>;
  if (key in record) {
    const value = record[key];
    if (value === true) return true;
    if (typeof value === 'object' && value !== null) {
      const nested = value as Record<string, unknown>;
      if (nested.enabled === true) return true;
      if (typeof nested.monthlyLimit === 'number' && nested.monthlyLimit > 0) return true;
    }
    return false;
  }
  if (Array.isArray(record.features)) {
    return record.features.some((entry: any) =>
      typeof entry === 'string' ? entry === key : entry?.key === key && entry?.enabled !== false,
    );
  }
  return false;
}
