import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { AiConfigurationService, ResolvedAiExecution } from '../configuration/ai-configuration.service';
import { AiEntitlementService } from '../entitlement/ai-entitlement.service';
import { AiUsageService } from '../usage/ai-usage.service';
import { AiRateLimitService } from './ai-rate-limit.service';
import { AiChatMessage, AiCompletionResult, AiProviderError } from '../providers/types';

export interface AiInvokeInput {
  schoolId: string;
  userId: string;
  roles: string[];
  taskKey: string;
  messages: AiChatMessage[];
  maxTokens?: number;
  temperature?: number;
  runKind?: string;
  meta?: Record<string, unknown>;
}

export interface AiInvokeResult {
  text: string;
  runId: string;
  usageRecordId: string;
  model: string;
  providerLabel: string;
  isMock: boolean;
  usage: { inputTokens: number; outputTokens: number; costMicros: number };
}

@Injectable()
export class AiGatewayService {
  private readonly logger = new Logger(AiGatewayService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AiConfigurationService,
    private readonly entitlement: AiEntitlementService,
    private readonly usage: AiUsageService,
    private readonly rateLimit: AiRateLimitService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The single funnel every AI feature must use: entitlement -> rate limit ->
   * routed provider call -> usage ledger -> audit. No feature talks to a
   * provider adapter directly.
   */
  async invoke(input: AiInvokeInput): Promise<AiInvokeResult> {
    const decision = await this.entitlement.canUse(input.schoolId, input.roles, input.taskKey);
    if (!decision.allowed) {
      await this.audit.log({
        schoolId: input.schoolId,
        userId: input.userId,
        action: 'AI_ACCESS_DENIED',
        module: 'AI',
        metadata: { taskKey: input.taskKey, code: decision.code },
      });
      if (decision.code === 'not-configured' || decision.code === 'platform-disabled') {
        throw new ServiceUnavailableException(decision.reason);
      }
      throw new ForbiddenException(decision.reason);
    }

    const limits = this.limitsFor(decision.route, decision.schoolConfig);
    const schoolHit = await this.rateLimit.hit(this.rateLimit.schoolKey(input.schoolId), limits.schoolPerMinute, 60_000);
    if (!schoolHit.allowed) {
      throw new HttpException('The school has reached its AI requests-per-minute limit. Please wait a moment.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const userHit = await this.rateLimit.hit(this.rateLimit.userKey(input.schoolId, input.userId), limits.userPerMinute, 60_000);
    if (!userHit.allowed) {
      throw new HttpException('You are sending AI requests too quickly. Please wait a moment.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const primary = await this.config.resolveExecution(input.taskKey);
    if (!primary) {
      throw new ServiceUnavailableException('No AI model is configured for this task.');
    }

    const timeoutMs =
      decision.route.timeoutMs ||
      (await this.config.getPlatformSettings()).requestTimeoutMs ||
      Number(process.env.AI_REQUEST_TIMEOUT_MS || 45_000);

    const run = await this.prisma.aiRun.create({
      data: {
        schoolId: input.schoolId,
        userId: input.userId,
        taskKey: input.taskKey,
        status: 'RUNNING',
        modelId: primary.model.id,
        providerConfigId: primary.provider.id,
        meta: { ...(input.meta || {}), runKind: input.runKind || 'invoke' },
      },
    });

    const startedAt = Date.now();
    let result: AiCompletionResult;
    let execution = primary;
    let usageRecord = await this.usage.reserve({
      schoolId: input.schoolId,
      userId: input.userId,
      runId: run.id,
      taskKey: input.taskKey,
      modelId: primary.model.id,
      providerConfigId: primary.provider.id,
      providerModelId: primary.model.providerModelId,
      meta: { timeoutMs },
    });

    try {
      try {
        result = await this.config.complete(execution, {
          messages: input.messages,
          maxTokens: input.maxTokens ?? decision.route.maxOutputTokens ?? undefined,
          temperature: input.temperature ?? decision.route.temperature ?? undefined,
          timeoutMs,
        });
      } catch (error) {
        const fallback = await this.config.resolveFallback(input.taskKey);
        const retryable = error instanceof AiProviderError && error.retryable;
        if (!fallback || !retryable) throw error;
        this.logger.warn(
          `AI task ${input.taskKey}: primary model ${execution.model.providerModelId} failed (${error.message}); trying fallback ${fallback.model.providerModelId}`,
        );
        execution = fallback;
        usageRecord = await this.usage.markFailed(usageRecord.id, `primary failed: ${error.message}`).then(() =>
          this.usage.reserve({
            schoolId: input.schoolId,
            userId: input.userId,
            runId: run.id,
            taskKey: input.taskKey,
            modelId: fallback.model.id,
            providerConfigId: fallback.provider.id,
            providerModelId: fallback.model.providerModelId,
            meta: { timeoutMs, fallback: true },
          }),
        );
        result = await this.config.complete(fallback, {
          messages: input.messages,
          maxTokens: input.maxTokens ?? decision.route.maxOutputTokens ?? undefined,
          temperature: input.temperature ?? decision.route.temperature ?? undefined,
          timeoutMs,
        });
      }
    } catch (error: any) {
      const latencyMs = Date.now() - startedAt;
      const safeMessage = this.safeErrorText(error);
      await this.usage.markFailed(usageRecord.id, safeMessage);
      await this.prisma.aiRun.update({
        where: { id: run.id },
        data: { status: 'FAILED', errorMessage: safeMessage.slice(0, 400), latencyMs, finishedAt: new Date() },
      });
      await this.recordProviderFailure(execution);
      await this.audit.log({
        schoolId: input.schoolId,
        userId: input.userId,
        action: 'AI_RUN_FAILED',
        module: 'AI',
        resourceId: run.id,
        metadata: { taskKey: input.taskKey, error: safeMessage.slice(0, 200) },
      });
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'The AI service could not complete this request. Please try again shortly.',
      );
    }

    const latencyMs = Date.now() - startedAt;
    const reconciled = await this.usage.reconcile(
      usageRecord.id,
      { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens },
      execution.model,
      latencyMs,
    );
    await this.prisma.aiRun.update({
      where: { id: run.id },
      data: {
        status: 'SUCCEEDED',
        modelId: execution.model.id,
        providerConfigId: execution.provider.id,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        costMicros: reconciled.costMicros,
        latencyMs,
        finishedAt: new Date(),
      },
    });
    await this.prisma.aiProviderConfig
      .update({ where: { id: execution.provider.id }, data: { consecutiveFailures: 0 } })
      .catch(() => undefined);
    await this.audit.log({
      schoolId: input.schoolId,
      userId: input.userId,
      action: 'AI_RUN_COMPLETED',
      module: 'AI',
      resourceId: run.id,
      metadata: {
        taskKey: input.taskKey,
        model: result.model,
        provider: execution.provider.label,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        costMicros: reconciled.costMicros,
        latencyMs,
        isMock: execution.isMock,
      },
    });

    return {
      text: result.text,
      runId: run.id,
      usageRecordId: usageRecord.id,
      model: result.model,
      providerLabel: execution.provider.label,
      isMock: execution.isMock,
      usage: {
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        costMicros: reconciled.costMicros,
      },
    };
  }

  private limitsFor(route: any, schoolConfig: any) {
    const routeLimits = route?.limits && typeof route.limits === 'object' ? route.limits : {};
    return {
      schoolPerMinute: Number(
        schoolConfig?.extraOptions?.requestsPerMinute ??
          routeLimits.schoolPerMinute ??
          Number(process.env.AI_SCHOOL_RATE_PER_MINUTE || 20),
      ),
      userPerMinute: Number(
        routeLimits.userPerMinute ?? Number(process.env.AI_USER_RATE_PER_MINUTE || 8),
      ),
    };
  }

  private async recordProviderFailure(execution: ResolvedAiExecution) {
    await this.prisma.aiProviderConfig
      .update({
        where: { id: execution.provider.id },
        data: { consecutiveFailures: { increment: 1 } },
      })
      .catch(() => undefined);
  }

  private safeErrorText(error: any): string {
    if (error instanceof AiProviderError) return error.message;
    if (error instanceof HttpException) return error.message;
    return String(error?.message || error || 'unknown error').slice(0, 300);
  }
}
