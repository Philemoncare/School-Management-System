import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AiEntitlementService } from '../entitlement/ai-entitlement.service';

export interface UsageAttribution {
  schoolId: string;
  userId?: string | null;
  runId?: string | null;
  conversationId?: string | null;
  taskKey: string;
  modelId?: string | null;
  providerConfigId?: string | null;
  providerModelId?: string | null;
  meta?: Record<string, unknown>;
}

@Injectable()
export class AiUsageService {
  private readonly logger = new Logger(AiUsageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlement: AiEntitlementService,
  ) {}

  async reserve(attribution: UsageAttribution) {
    return this.prisma.aiUsageRecord.create({
      data: {
        schoolId: attribution.schoolId,
        userId: attribution.userId ?? null,
        runId: attribution.runId ?? null,
        conversationId: attribution.conversationId ?? null,
        taskKey: attribution.taskKey,
        modelId: attribution.modelId ?? null,
        providerConfigId: attribution.providerConfigId ?? null,
        providerModelId: attribution.providerModelId ?? null,
        status: 'RESERVED',
        periodKey: this.entitlement.periodKey(new Date()),
        requestMeta: (attribution.meta ?? null) as any,
      },
    });
  }

  /** Cost = per-1k micro prices applied to real token counts, rounded up. */
  computeCostMicros(model: any, inputTokens: number, outputTokens: number): number {
    if (!model) return 0;
    const inPrice = Number(model.inputCostMicrosPer1k ?? 0);
    const outPrice = Number(model.outputCostMicrosPer1k ?? 0);
    return Math.ceil((inputTokens * inPrice) / 1000) + Math.ceil((outputTokens * outPrice) / 1000);
  }

  async reconcile(
    recordId: string,
    usage: { inputTokens: number; outputTokens: number },
    model: any,
    latencyMs?: number,
  ) {
    const costMicros = this.computeCostMicros(model, usage.inputTokens, usage.outputTokens);
    const record = await this.prisma.aiUsageRecord.update({
      where: { id: recordId },
      data: {
        status: 'COMPLETED',
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costMicros,
        currency: model?.currency || 'GHS',
        latencyMs: latencyMs ?? null,
        reconciledAt: new Date(),
      },
    });
    await this.bumpPeriod(record.schoolId, record.periodKey, usage, costMicros);
    return record;
  }

  private async bumpPeriod(
    schoolId: string,
    periodKey: string,
    usage: { inputTokens: number; outputTokens: number },
    costMicros: number,
  ) {
    const existing = await this.prisma.aiUsagePeriod.findUnique({
      where: { schoolId_periodKey: { schoolId, periodKey } },
    });
    if (existing) {
      await this.prisma.aiUsagePeriod.update({
        where: { id: existing.id },
        data: {
          requestCount: { increment: 1 },
          inputTokens: { increment: usage.inputTokens },
          outputTokens: { increment: usage.outputTokens },
          costMicros: { increment: costMicros },
          lastUsedAt: new Date(),
        },
      });
      return;
    }
    await this.prisma.aiUsagePeriod
      .create({
        data: {
          schoolId,
          periodKey,
          requestCount: 1,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          costMicros,
        },
      })
      .catch(async (error) => {
        // Lost a race against a concurrent request: fall back to increment.
        this.logger.debug(`Period create raced for ${schoolId}/${periodKey}: ${error.message}`);
        await this.bumpPeriod(schoolId, periodKey, usage, costMicros).catch(() => undefined);
      });
  }

  async markFailed(recordId: string, errorMessage: string) {
    const record = await this.prisma.aiUsageRecord
      .findUnique({ where: { id: recordId } })
      .catch(() => null);
    if (!record || record.status !== 'RESERVED') return null;
    return this.prisma.aiUsageRecord.update({
      where: { id: recordId },
      data: { status: 'FAILED', errorMessage: errorMessage.slice(0, 400), reconciledAt: new Date() },
    });
  }

  async schoolUsageSummary(schoolId: string, periodKey?: string) {
    const key = periodKey || this.entitlement.periodKey(new Date());
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const [period, todayCount, recent] = await Promise.all([
      this.prisma.aiUsagePeriod.findUnique({ where: { schoolId_periodKey: { schoolId, periodKey: key } } }),
      this.prisma.aiUsageRecord.count({ where: { schoolId, createdAt: { gte: dayStart } } }),
      this.prisma.aiUsageRecord.findMany({
        where: { schoolId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          taskKey: true,
          status: true,
          inputTokens: true,
          outputTokens: true,
          costMicros: true,
          currency: true,
          providerModelId: true,
          createdAt: true,
          userId: true,
        },
      }),
    ]);
    return {
      periodKey: key,
      month: period
        ? {
            requests: period.requestCount,
            inputTokens: period.inputTokens,
            outputTokens: period.outputTokens,
            costMicros: period.costMicros,
          }
        : { requests: 0, inputTokens: 0, outputTokens: 0, costMicros: 0 },
      todayRequests: todayCount,
      recent: recent.map((r) => ({ ...r, user: undefined })),
    };
  }

  async platformUsage(periodKey: string) {
    const key = periodKey || this.entitlement.periodKey(new Date());
    const periods = await this.prisma.aiUsagePeriod.findMany({
      where: { periodKey: key },
      orderBy: { costMicros: 'desc' },
      take: 200,
    });
    const totals = periods.reduce(
      (acc, p) => ({
        requests: acc.requests + p.requestCount,
        inputTokens: acc.inputTokens + p.inputTokens,
        outputTokens: acc.outputTokens + p.outputTokens,
        costMicros: acc.costMicros + p.costMicros,
      }),
      { requests: 0, inputTokens: 0, outputTokens: 0, costMicros: 0 },
    );
    return { periodKey: key, totals, schools: periods };
  }
}
