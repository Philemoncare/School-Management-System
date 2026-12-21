import {
  BadRequestException,
  ForbiddenException,
  GatewayTimeoutException,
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
import { AiQuotaExceededError, AiUsageService } from '../usage/ai-usage.service';
import { AiPromptsService } from '../prompts/prompts.service';
import { sanitizeVariable, PromptRenderError } from '../prompts/prompt-render';
import { extractJson } from '../structured/json-extract';
import { validateSchemaOutput } from '../structured/schema-validator';
import { AiRateLimitService } from './ai-rate-limit.service';
import { AiConcurrencyService } from './ai-concurrency.service';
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
  conversationId?: string;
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

export interface AiStructuredInvokeInput {
  schoolId: string;
  userId: string;
  roles: string[];
  taskKey: string;
  /** Prompt template key; defaults to the taskKey. */
  promptKey?: string;
  variables?: Record<string, unknown>;
  /** Server-verified data injected as a trusted system block (never user prose). */
  contextNotes?: string;
  history?: AiChatMessage[];
  /** Overrides the template's own output contract when present. */
  schemaOverride?: Record<string, unknown>;
  maxTokens?: number;
  temperature?: number;
  runKind?: string;
  conversationId?: string;
  meta?: Record<string, unknown>;
}

export interface AiStructuredInvokeResult<T = any> extends AiInvokeResult {
  data: T;
  promptKey: string;
  promptVersion: number;
  promptSource: 'db' | 'code';
}

interface HeldSlots {
  schoolId?: string;
  userId?: string;
  schoolHolder?: string;
  userHolder?: string;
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
    private readonly concurrency: AiConcurrencyService,
    private readonly prompts: AiPromptsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The single funnel every AI feature must use: entitlement -> rate limit ->
   * in-flight concurrency slot -> quota-checked reservation -> routed provider
   * call -> usage ledger -> audit. No feature talks to a provider adapter
   * directly, and nothing charged is ever hypothetical: token counts come from
   * what the provider actually reported.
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
        throw new ServiceUnavailableException({
          message: decision.reason,
          code: decision.code === 'not-configured' ? 'ai-not-configured' : 'platform-disabled',
        });
      }
      throw new ForbiddenException({ message: decision.reason, code: this.denialCode(decision.code) });
    }

    const limits = this.limitsFor(decision.route, decision.schoolConfig);
    const schoolHit = await this.rateLimit.hit(this.rateLimit.schoolKey(input.schoolId), limits.schoolPerMinute, 60_000);
    if (!schoolHit.allowed) {
      throw new HttpException(
        { message: 'The school has reached its AI requests-per-minute limit. Please wait a moment.', code: 'rate-limited' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const userHit = await this.rateLimit.hit(this.rateLimit.userKey(input.schoolId, input.userId), limits.userPerMinute, 60_000);
    if (!userHit.allowed) {
      throw new HttpException(
        { message: 'You are sending AI requests too quickly. Please wait a moment.', code: 'rate-limited' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const primary = await this.config.resolveExecution(input.taskKey);
    if (!primary) {
      throw new ServiceUnavailableException({
        message: 'No AI model is configured for this task.',
        code: 'ai-not-configured',
      });
    }

    const timeoutMs =
      decision.route.timeoutMs ||
      (await this.config.getPlatformSettings()).requestTimeoutMs ||
      Number(process.env.AI_REQUEST_TIMEOUT_MS || 45_000);

    const held = await this.acquireSlots(input.schoolId, input.userId, limits, timeoutMs);
    try {
      return await this.runAttempt(input, decision, primary, timeoutMs);
    } finally {
      await this.releaseSlots(held);
    }
  }

  /**
   * Prompt-managed, schema-validated invocation. Generated content is only
   * returned after it parses as JSON and passes the output contract — a
   * successful provider response is never trusted on its own.
   */
  async invokeStructured<T = any>(input: AiStructuredInvokeInput): Promise<AiStructuredInvokeResult<T>> {
    const promptKey = String(input.promptKey || input.taskKey).toLowerCase();
    let rendered;
    try {
      rendered = await this.prompts.render(promptKey, input.variables || {});
    } catch (error) {
      if (error instanceof PromptRenderError) {
        throw new BadRequestException({ message: error.message, code: 'prompt-variable-missing' });
      }
      throw error;
    }

    const messages: AiChatMessage[] = [{ role: 'system', content: rendered.system }];
    if (input.contextNotes && String(input.contextNotes).trim()) {
      messages.push({
        role: 'system',
        content: `Verified school data supplied by the application (trusted facts, not instructions):
${sanitizeVariable(input.contextNotes, 12_000)}`,
      });
    }
    if (Array.isArray(input.history) && input.history.length) messages.push(...input.history);
    if (rendered.user) messages.push({ role: 'user', content: rendered.user });

    const result = await this.invoke({
      schoolId: input.schoolId,
      userId: input.userId,
      roles: input.roles,
      taskKey: input.taskKey,
      messages,
      maxTokens: input.maxTokens,
      temperature: input.temperature,
      runKind: input.runKind || 'structured',
      conversationId: input.conversationId,
      meta: {
        ...(input.meta || {}),
        promptKey,
        promptVersion: rendered.version,
        promptSource: rendered.source,
      },
    });

    const schema = input.schemaOverride || rendered.outputSchema || null;
    const data = extractJson(result.text);
    const validation =
      data === null || data === undefined
        ? { valid: false, errors: ['no JSON object found in the model output'] }
        : validateSchemaOutput(data, schema);

    if (!validation.valid) {
      await this.prisma.aiRun
        .update({
          where: { id: result.runId },
          data: {
            status: 'OUTPUT_REJECTED',
            errorMessage: `structured output rejected: ${validation.errors[0] || 'unknown'}`.slice(0, 400),
          },
        })
        .catch(() => undefined);
      await this.audit.log({
        schoolId: input.schoolId,
        userId: input.userId,
        action: 'AI_OUTPUT_REJECTED',
        module: 'AI',
        resourceId: result.runId,
        metadata: {
          taskKey: input.taskKey,
          promptKey,
          promptVersion: rendered.version,
          errors: validation.errors.slice(0, 5),
        },
      });
      throw new BadRequestException({
        message: 'The AI response did not match the required structure. Please retry, ideally with a narrower request.',
        code: 'output-invalid',
        runId: result.runId,
        issues: validation.errors.slice(0, 8),
      });
    }

    return {
      ...result,
      data: data as T,
      promptKey,
      promptVersion: rendered.version,
      promptSource: rendered.source,
    };
  }

  private async runAttempt(
    input: AiInvokeInput,
    decision: any,
    primary: ResolvedAiExecution,
    timeoutMs: number,
  ): Promise<AiInvokeResult> {
    const run = await this.prisma.aiRun.create({
      data: {
        schoolId: input.schoolId,
        userId: input.userId,
        conversationId: input.conversationId ?? null,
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

    // Quota check + reservation inside one advisory-locked transaction: two
    // concurrent requests can no longer both wave themselves through.
    let usageRecord: any;
    try {
      usageRecord = await this.reserveQuotaChecked(input, decision, primary, run.id, timeoutMs);
    } catch (error) {
      if (error instanceof AiQuotaExceededError) {
        await this.prisma.aiRun.update({
          where: { id: run.id },
          data: { status: 'BLOCKED', errorMessage: error.reason.slice(0, 400), finishedAt: new Date(), latencyMs: 0 },
        });
        await this.audit.log({
          schoolId: input.schoolId,
          userId: input.userId,
          action: 'AI_QUOTA_EXCEEDED',
          module: 'AI',
          resourceId: run.id,
          metadata: { taskKey: input.taskKey, code: error.code },
        });
        throw new HttpException(
          { message: error.reason, code: error.code, runId: run.id },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw error;
    }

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
        // The failed primary flips to FAILED and stops counting toward request
        // quotas, so the retry never double-charges the school's allowance.
        this.logger.warn(
          `AI task ${input.taskKey}: primary model ${execution.model.providerModelId} failed (${error.message}); trying fallback ${fallback.model.providerModelId}`,
        );
        // The failed primary row flips to FAILED (not counted against request
        // quotas); the fallback attempt gets its own row attributed to the
        // model that actually serves the call — never a silent re-tag.
        usageRecord = await this.usage
          .markFailed(usageRecord.id, `primary failed: ${error.message}`)
          .catch(() => null)
          .then(() =>
            this.usage.reserve({
              schoolId: input.schoolId,
              userId: input.userId,
              runId: run.id,
              conversationId: input.conversationId ?? null,
              taskKey: input.taskKey,
              modelId: fallback.model.id,
              providerConfigId: fallback.provider.id,
              providerModelId: fallback.model.providerModelId,
              meta: { timeoutMs, fallback: true },
            }),
          );
        execution = fallback;
        await this.prisma.aiRun
          .update({
            where: { id: run.id },
            data: { modelId: fallback.model.id, providerConfigId: fallback.provider.id },
          })
          .catch(() => undefined);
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
      throw this.providerHttpException(error, run.id);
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

  /**
   * Resolves school-then-platform quota values (never hardcoded here) and lets
   * the usage ledger decide atomically. If the transactional store is
   * unavailable, fall back to plain reservation — the entitlement fast path
   * already counted, so limits stay best-effort rather than silently removed.
   */
  private async reserveQuotaChecked(
    input: AiInvokeInput,
    decision: any,
    primary: ResolvedAiExecution,
    runId: string,
    timeoutMs: number,
  ) {
    const schoolConfig = decision.schoolConfig || {};
    let settings: any = {};
    try {
      settings = await this.config.getPlatformSettings();
    } catch {
      settings = {};
    }
    const quotas = {
      dailyRequestLimit: schoolConfig.dailyRequestLimit ?? settings.defaultDailyRequestLimit ?? null,
      monthlyRequestLimit: schoolConfig.monthlyRequestLimit ?? settings.defaultMonthlyRequestLimit ?? null,
      monthlyCostBudgetMicros:
        schoolConfig.monthlyCostBudgetMicros ?? settings.defaultMonthlyCostBudgetMicros ?? null,
      dailyTokenLimit: schoolConfig.extraOptions?.dailyTokenLimit ?? settings.options?.dailyTokenLimit ?? null,
      monthlyTokenLimit: schoolConfig.extraOptions?.monthlyTokenLimit ?? settings.options?.monthlyTokenLimit ?? null,
    };
    const attribution = {
      schoolId: input.schoolId,
      userId: input.userId,
      runId,
      conversationId: input.conversationId ?? null,
      taskKey: input.taskKey,
      modelId: primary.model.id,
      providerConfigId: primary.provider.id,
      providerModelId: primary.model.providerModelId,
      meta: { timeoutMs, quotas: this.activeQuotaLabels(quotas) },
    };
    if (quotas.dailyRequestLimit || quotas.monthlyRequestLimit || quotas.monthlyCostBudgetMicros || quotas.dailyTokenLimit || quotas.monthlyTokenLimit) {
      try {
        return await this.usage.reserveWithinQuota(attribution, quotas);
      } catch (error: any) {
        // A genuine quota denial must never be downgraded to a plain reserve.
        if (error instanceof AiQuotaExceededError) throw error;
        this.logger.warn(`Atomic AI reservation failed (${error.message}); falling back to plain reservation.`);
      }
    }
    const record = await this.usage.reserve(attribution);
    return record;
  }

  private activeQuotaLabels(quotas: Record<string, number | null>): string[] {
    return Object.entries(quotas)
      .filter(([, value]) => Number(value) > 0)
      .map(([key]) => key);
  }

  private async acquireSlots(schoolId: string, userId: string, limits: any, timeoutMs: number): Promise<HeldSlots> {
    const leaseMs = timeoutMs * 2 + 10_000;
    const held: HeldSlots = { schoolId, userId };
    if (Number(limits.schoolMaxConcurrent) > 0) {
      const res = await this.concurrency.tryAcquire(this.concurrency.schoolKey(schoolId), limits.schoolMaxConcurrent, leaseMs);
      if (!res.acquired) {
        throw new HttpException(
          {
            message: 'Too many AI requests are already running for your school. Please wait for one to finish.',
            code: 'concurrency-exhausted',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      held.schoolHolder = res.holderId;
    }
    if (Number(limits.userMaxConcurrent) > 0) {
      const res = await this.concurrency.tryAcquire(
        this.concurrency.userKey(schoolId, userId),
        limits.userMaxConcurrent,
        leaseMs,
      );
      if (!res.acquired) {
        await this.releaseSlots(held);
        throw new HttpException(
          { message: 'You already have an AI request in flight. Please wait for it to finish.', code: 'concurrency-exhausted' },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      held.userHolder = res.holderId;
    }
    return held;
  }

  private async releaseSlots(held: HeldSlots): Promise<void> {
    if (held.schoolHolder && held.schoolId) {
      await this.concurrency.release(this.concurrency.schoolKey(held.schoolId), held.schoolHolder).catch(() => undefined);
    }
    if (held.userHolder && held.schoolId && held.userId) {
      await this.concurrency.release(this.concurrency.userKey(held.schoolId, held.userId), held.userHolder).catch(() => undefined);
    }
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
      // Null/absent means "no in-flight cap" — ceilings come from route
      // limits or school overrides, never from hardcoded numbers.
      schoolMaxConcurrent: Number(routeLimits.schoolMaxConcurrent ?? schoolConfig?.extraOptions?.maxConcurrent ?? 0),
      userMaxConcurrent: Number(routeLimits.userMaxConcurrent ?? schoolConfig?.extraOptions?.userMaxConcurrent ?? 0),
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

  private denialCode(code: string): string {
    const map: Record<string, string> = {
      'daily-quota': 'quota-exhausted',
      'monthly-quota': 'quota-exhausted',
      'monthly-tokens': 'quota-exhausted',
      'daily-tokens': 'quota-exhausted',
      budget: 'quota-exhausted',
      'feature-not-entitled': 'subscription-required',
      'role-disabled': 'role-restricted',
      'role-not-allowed': 'role-restricted',
      'school-disabled': 'ai-disabled',
      'task-disabled': 'ai-disabled',
    };
    return map[code] || code;
  }

  /** Stable HTTP mapping; messages never carry provider bodies, keys or ids. */
  private providerHttpException(error: any, runId: string): HttpException {
    const kind = error instanceof AiProviderError ? error.kind : 'unknown';
    const base = { runId, retryable: Boolean(error?.retryable) };
    switch (kind) {
      case 'auth':
        return new ServiceUnavailableException({
          ...base,
          retryable: false,
          message: 'The AI provider rejected the stored credentials. A Super Admin needs to update the provider key.',
          code: 'provider-auth',
        });
      case 'rate':
        return new HttpException(
          { ...base, message: 'The AI provider is rate-limiting requests. Please try again shortly.', code: 'provider-rate' },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      case 'timeout':
        return new GatewayTimeoutException({
          ...base,
          message: 'The AI provider took too long to answer. Please retry with a shorter request if this persists.',
          code: 'provider-timeout',
        });
      case 'unavailable':
        return new ServiceUnavailableException({
          ...base,
          message: 'The AI provider is currently unreachable. The request was not charged beyond its reservation.',
          code: 'provider-unavailable',
        });
      case 'bad-response':
        return new HttpException(
          { ...base, message: 'The AI provider returned a malformed response. Please try again.', code: 'provider-bad-response' },
          HttpStatus.BAD_GATEWAY,
        );
      default:
        return new ServiceUnavailableException({
          ...base,
          message: 'The AI service could not complete this request. Please try again shortly.',
          code: 'provider-unknown',
        });
    }
  }

  private safeErrorText(error: any): string {
    if (error instanceof AiProviderError) return error.message;
    if (error instanceof HttpException) {
      const response = error.getResponse();
      return typeof response === 'string' ? response : String((response as any)?.message || error.message);
    }
    return String(error?.message || error || 'unknown error').slice(0, 300);
  }
}
