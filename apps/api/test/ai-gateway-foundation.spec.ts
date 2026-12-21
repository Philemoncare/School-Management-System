import { BadRequestException, ForbiddenException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import { sealAiSecret, openAiSecret, aiSecretLast4, maskAiSecret } from '../src/ai/credentials';
import { AiConfigurationService } from '../src/ai/configuration/ai-configuration.service';
import { AiEntitlementService, featureExplicitlyOn } from '../src/ai/entitlement/ai-entitlement.service';
import { AiUsageService } from '../src/ai/usage/ai-usage.service';
import { AiGatewayService } from '../src/ai/gateway/ai-gateway.service';
import { AiRateLimitService } from '../src/ai/gateway/ai-rate-limit.service';
import { adapterFor } from '../src/ai/providers/registry';
import { AiProviderError } from '../src/ai/providers/types';

function fakePrisma() {
  const rows = {
    aiRun: [] as any[],
    aiUsageRecord: [] as any[],
    aiUsagePeriod: [] as any[],
    aiProviderConfig: [] as any[],
  };
  let seq = 0;
  const id = (p: string) => `${p}-${++seq}`;
  const prisma: any = {
    rows,
    aiRun: {
      create: async ({ data }: any) => {
        const row = { id: id('run'), status: 'RUNNING', startedAt: new Date(), ...data };
        rows.aiRun.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = rows.aiRun.find((r) => r.id === where.id);
        Object.assign(row, data);
        return row;
      },
    },
    aiUsageRecord: {
      create: async ({ data }: any) => {
        const row = { id: id('use'), status: 'RESERVED', inputTokens: 0, outputTokens: 0, costMicros: 0, createdAt: new Date(), ...data };
        rows.aiUsageRecord.push(row);
        return row;
      },
      findUnique: async ({ where }: any) => rows.aiUsageRecord.find((r) => r.id === where.id) || null,
      update: async ({ where, data }: any) => {
        const row = rows.aiUsageRecord.find((r) => r.id === where.id);
        Object.assign(row, data);
        return row;
      },
      count: async ({ where }: any) =>
        rows.aiUsageRecord.filter(
          (r) => r.schoolId === where.schoolId && (!where.createdAt || r.createdAt >= where.createdAt.gte) && (where.status?.in || ['RESERVED', 'COMPLETED']).includes(r.status),
        ).length,
    },
    aiUsagePeriod: {
      findUnique: async ({ where }: any) =>
        rows.aiUsagePeriod.find(
          (p) => p.schoolId === where.schoolId_periodKey.schoolId && p.periodKey === where.schoolId_periodKey.periodKey,
        ) || null,
      create: async ({ data }: any) => {
        const row = { id: id('period'), ...data };
        rows.aiUsagePeriod.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = rows.aiUsagePeriod.find((p) => p.id === where.id);
        for (const [k, v] of Object.entries<any>(data)) {
          if (v && typeof v === 'object' && 'increment' in v) row[k] = (row[k] || 0) + v.increment;
          else row[k] = v;
        }
        return row;
      },
    },
    aiProviderConfig: {
      findUnique: async ({ where }: any) =>
        rows.aiProviderConfig.find((p) => (where.id ? p.id === where.id : p.label === where.label)) || null,
      create: async ({ data }: any) => {
        const row = { id: id('prov'), consecutiveFailures: 0, ...data };
        rows.aiProviderConfig.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = rows.aiProviderConfig.find((p) => p.id === where.id);
        if (row) Object.assign(row, data);
        return row;
      },
    },
    aiTaskRoute: { findUnique: async () => null, findMany: async () => [], count: async () => 0 },
    aiSchoolConfig: { findUnique: async () => null },
    aiPlatformSettings: { findUnique: async () => ({ id: 'platform', platformEnabled: true }) },
    aiModel: { findUnique: async () => null },
    aiTaskRoute$set: (route: any) => {
      prisma.aiTaskRoute.findUnique = async ({ where }: any) => (where.taskKey === route.taskKey ? route : null);
      prisma.aiTaskRoute.findMany = async () => [route];
    },
    aiSchoolConfig$set: (cfg: any) => {
      prisma.aiSchoolConfig.findUnique = async () => cfg;
    },
  };
  return prisma;
}

describe('AI credentials vault (unit)', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-jwt-secret';
    delete process.env.AI_CREDENTIALS_KEY;
    delete process.env.SETTINGS_ENCRYPTION_KEY;
  });

  it('seals and opens secrets with the AI domain separator', () => {
    const sealed = sealAiSecret('sk-super-secret-123456');
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain('sk-super-secret');
    expect(openAiSecret(sealed)).toBe('sk-super-secret-123456');
  });

  it('rejects tampered envelopes and exposes only masked hints', () => {
    const sealed = sealAiSecret('abcdef123456');
    expect(() => openAiSecret(sealed.slice(0, -2) + 'xx')).toThrow();
    expect(aiSecretLast4('abcdef123456')).toBe('3456');
    expect(maskAiSecret('3456')).toBe('••••••••3456');
    expect(maskAiSecret(null)).toBeNull();
  });
});

describe('AiConfigurationService credential hygiene (unit)', () => {
  it('seals API keys and never returns them; rejects unknown kinds', async () => {
    process.env.JWT_SECRET = 'unit-test-jwt-secret';
    const prisma = fakePrisma();
    const audit = { log: jest.fn() };
    const svc = new AiConfigurationService(prisma, audit as any);

    await expect(svc.createProvider('actor', { label: 'x', kind: 'BOGUS' })).rejects.toBeInstanceOf(BadRequestException);

    const created = await svc.createProvider('actor', { label: 'primary', kind: 'MOCK' });
    expect(created.secretSealed).toBeUndefined();

    const withKey = await svc.createProvider('actor', { label: 'openai', kind: 'OPENAI_COMPATIBLE', apiKey: 'sk-real-key-value' });
    expect(withKey.secretSealed).toBeUndefined();
    expect(withKey.secretMasked).toBe('••••••••alue');
    const stored = prisma.rows.aiProviderConfig.find((p) => p.label === 'openai');
    expect(stored.secretSealed.startsWith('v1:')).toBe(true);
    expect(JSON.stringify(stored.secretSealed)).not.toContain('sk-real-key-value');
  });
});

describe('AiEntitlementService default-deny (unit)', () => {
  const route = {
    taskKey: 'assistant',
    enabled: true,
    allowedRoles: null,
    requiredFeature: null,
    riskCeiling: 'READ',
    maxOutputTokens: null,
    timeoutMs: null,
    temperature: null,
    limits: null,
  };

  function build(prisma: any, configOverrides: any = {}) {
    const config = {
      getPlatformSettings: async () => ({ platformEnabled: true, defaultDailyRequestLimit: null, defaultMonthlyCostBudgetMicros: null }),
      resolveExecution: async () => ({ route, model: { id: 'm1', providerModelId: 'mock-chat-1' }, provider: { id: 'p1' }, secrets: {}, isMock: true }),
      ...configOverrides,
    };
    return new AiEntitlementService(prisma, config as any);
  }

  it('denies when no school config exists', async () => {
    const prisma = fakePrisma();
    prisma.aiTaskRoute$set(route);
    const svc = build(prisma);
    const decision = await svc.canUse('school-1', ['TEACHER'], 'assistant');
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('school-disabled');
  });

  it('denies when the platform switch is off', async () => {
    const prisma = fakePrisma();
    prisma.aiTaskRoute$set(route);
    prisma.aiSchoolConfig$set({ enabled: true, allowedTaskKeys: null, allowedRoles: null, dailyRequestLimit: null, monthlyRequestLimit: null, monthlyCostBudgetMicros: null, extraOptions: null });
    const svc = build(prisma, { getPlatformSettings: async () => ({ platformEnabled: false }) });
    const decision = await svc.canUse('school-1', ['SCHOOL_ADMIN'], 'assistant');
    expect(decision.code).toBe('platform-disabled');
  });

  it('denies unknown/undeployed tasks even for admins', async () => {
    const prisma = fakePrisma();
    // No aiTaskRoute configured: the default fake returns null for findUnique.
    prisma.aiSchoolConfig$set({ enabled: true, allowedTaskKeys: null, allowedRoles: null, dailyRequestLimit: null, monthlyRequestLimit: null, monthlyCostBudgetMicros: null, extraOptions: null });
    const svc = build(prisma);
    const decision = await svc.canUse('school-1', ['SCHOOL_ADMIN'], 'ghost_task');
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('route-missing');
  });

  it('honours school task allow-lists and role gates', async () => {
    const prisma = fakePrisma();
    prisma.aiTaskRoute$set(route);
    prisma.aiSchoolConfig$set({ enabled: true, allowedTaskKeys: ['other_task'], allowedRoles: null, dailyRequestLimit: null, monthlyRequestLimit: null, monthlyCostBudgetMicros: null, extraOptions: null });
    const svc = build(prisma);
    expect((await svc.canUse('school-1', ['SCHOOL_ADMIN'], 'assistant')).code).toBe('task-disabled');

    prisma.aiSchoolConfig$set({ enabled: true, allowedTaskKeys: ['assistant'], allowedRoles: ['SCHOOL_ADMIN'], dailyRequestLimit: null, monthlyRequestLimit: null, monthlyCostBudgetMicros: null, extraOptions: null });
    expect((await svc.canUse('school-1', ['TEACHER'], 'assistant')).code).toBe('role-disabled');
    expect((await svc.canUse('school-1', ['SCHOOL_ADMIN'], 'assistant')).allowed).toBe(true);
  });

  it('requires an explicit plan feature when the route demands one', async () => {
    const prisma = fakePrisma();
    const gated = { ...route, requiredFeature: 'AI_ASSISTANT' };
    prisma.aiTaskRoute$set(gated);
    prisma.aiSchoolConfig$set({ enabled: true, allowedTaskKeys: null, allowedRoles: null, dailyRequestLimit: null, monthlyRequestLimit: null, monthlyCostBudgetMicros: null, extraOptions: null });
    prisma.schoolSubscription = {
      findUnique: async () => ({ status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 86400000), plan: { status: 'ACTIVE', features: { AI: false } } }),
    };
    const svc = build(prisma);
    expect((await svc.canUse('school-1', ['SCHOOL_ADMIN'], 'assistant')).code).toBe('feature-not-entitled');

    prisma.schoolSubscription.findUnique = async () => ({
      status: 'ACTIVE',
      currentPeriodEnd: new Date(Date.now() + 86400000),
      plan: { status: 'ACTIVE', features: { AI_ASSISTANT: true } },
    });
    expect((await svc.canUse('school-1', ['SCHOOL_ADMIN'], 'assistant')).allowed).toBe(true);
  });

  it('blocks on daily quota', async () => {
    const prisma = fakePrisma();
    prisma.aiTaskRoute$set(route);
    prisma.aiSchoolConfig$set({ enabled: true, allowedTaskKeys: null, allowedRoles: null, dailyRequestLimit: 1, monthlyRequestLimit: null, monthlyCostBudgetMicros: null, extraOptions: null });
    prisma.rows.aiUsageRecord.push({ schoolId: 'school-1', status: 'COMPLETED', createdAt: new Date() });
    const svc = build(prisma);
    const decision = await svc.canUse('school-1', ['SCHOOL_ADMIN'], 'assistant');
    expect(decision.code).toBe('daily-quota');
  });

  it('parses feature payloads conservatively', () => {
    expect(featureExplicitlyOn(null, 'X')).toBe(false);
    expect(featureExplicitlyOn({ X: false }, 'X')).toBe(false);
    expect(featureExplicitlyOn({ X: true }, 'X')).toBe(true);
    expect(featureExplicitlyOn({ features: [{ key: 'X', enabled: true }] }, 'X')).toBe(true);
    expect(featureExplicitlyOn(['X'], 'X')).toBe(true);
    expect(featureExplicitlyOn({ Y: true }, 'X')).toBe(false);
  });
});

describe('AiUsageService ledger (unit)', () => {
  it('computes integer micro costs and rolls periods up', async () => {
    const prisma = fakePrisma();
    const entitlement = { periodKey: (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}` };
    const svc = new AiUsageService(prisma, entitlement as any);

    const model = { inputCostMicrosPer1k: 1500, outputCostMicrosPer1k: 6000, currency: 'GHS' };
    expect(svc.computeCostMicros(model, 1000, 500)).toBe(1500 + 3000);
    expect(svc.computeCostMicros(model, 1, 1)).toBe(Math.ceil(1.5) + Math.ceil(6));
    expect(svc.computeCostMicros(null, 999, 999)).toBe(0);

    const reserved = await svc.reserve({ schoolId: 'school-1', taskKey: 'assistant', modelId: 'm1' });
    expect(reserved.status).toBe('RESERVED');
    const done = await svc.reconcile(reserved.id, { inputTokens: 2000, outputTokens: 1000 }, model, 120);
    expect(done.status).toBe('COMPLETED');
    expect(done.costMicros).toBe(2 * 1500 + 6000);
    const period = prisma.rows.aiUsagePeriod[0];
    expect(period.requestCount).toBe(1);
    expect(period.costMicros).toBe(9000);
  });

  it('only marks RESERVED records failed', async () => {
    const prisma = fakePrisma();
    const entitlement = { periodKey: () => '2026-12' };
    const svc = new AiUsageService(prisma, entitlement as any);
    const reserved = await svc.reserve({ schoolId: 'school-1', taskKey: 'assistant' });
    await svc.reconcile(reserved.id, { inputTokens: 10, outputTokens: 5 }, { inputCostMicrosPer1k: 0, outputCostMicrosPer1k: 0 });
    const afterReconcile = await svc.markFailed(reserved.id, 'late error');
    expect(afterReconcile).toBeNull();
    expect(prisma.rows.aiUsageRecord[0].status).toBe('COMPLETED');
  });
});

describe('AiRateLimitService (unit)', () => {
  it('degrades to a process-local sliding window when Redis is down', async () => {
    const redis = { isAvailable: () => false, getClient: () => null };
    const svc = new AiRateLimitService(redis as any);
    const first = await svc.hit('school:s1', 2, 60_000);
    const second = await svc.hit('school:s1', 2, 60_000);
    const third = await svc.hit('school:s1', 2, 60_000);
    expect(first.allowed && second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterMs).toBeGreaterThan(0);
  });
});

describe('AiGatewayService pipeline (unit, mock provider)', () => {
  function build(opts: {
    decision?: any;
    primary?: any;
    fallback?: any;
    complete?: (exec: any) => Promise<any>;
  }) {
    const prisma = fakePrisma();
    const audit = { log: jest.fn() };
    const usage = new AiUsageService(prisma, { periodKey: () => '2026-12' } as any);
    const rateLimit = { hit: jest.fn(async () => ({ allowed: true, remaining: 5, retryAfterMs: 0 })), schoolKey: (s: string) => s, userKey: (_s: string, u: string) => u };
    const concurrency = {
      tryAcquire: jest.fn(async () => ({ acquired: true, active: 0, holderId: 'mock-holder' })),
      release: jest.fn(async () => undefined),
      schoolKey: (s: string) => `school:${s}`,
      userKey: (s: string, u: string) => `user:${s}:${u}`,
    };
    const prompts = { render: jest.fn(async () => { throw new Error('prompt layer not used in foundation pipeline tests'); }) };
    const entitlement = { canUse: jest.fn(async () => opts.decision ?? { allowed: true, code: 'ok', reason: '', taskKey: 'assistant', route: { limits: null, maxOutputTokens: null, temperature: null, timeoutMs: null }, schoolConfig: { extraOptions: null } }) };
    const config = {
      getPlatformSettings: async () => ({ requestTimeoutMs: 5000 }),
      resolveExecution: async () => opts.primary,
      resolveFallback: async () => opts.fallback ?? null,
      complete: opts.complete ?? (async (exec: any) => adapterFor(exec.provider.kind).complete(exec.secrets, { model: exec.model.providerModelId, messages: [] })),
    };
    const gateway = new AiGatewayService(prisma, config as any, entitlement as any, usage, rateLimit as any, concurrency as any, prompts as any, audit as any);
    return { gateway, prisma, audit, rateLimit, entitlement, concurrency };
  }

  const mockExecution = {
    route: { taskKey: 'assistant' },
    model: { id: 'm1', providerModelId: 'mock-chat-1', inputCostMicrosPer1k: 0, outputCostMicrosPer1k: 0, currency: 'GHS' },
    provider: { id: 'p1', label: 'local-mock', kind: 'MOCK' },
    secrets: { apiKey: null, baseUrl: null },
    isMock: true,
  };

  it('runs the full pipeline on the explicit MOCK provider and never claims a real call', async () => {
    const { gateway, prisma, audit } = build({ primary: mockExecution });
    const result = await gateway.invoke({
      schoolId: 'school-1',
      userId: 'user-1',
      roles: ['SCHOOL_ADMIN'],
      taskKey: 'assistant',
      messages: [{ role: 'user', content: 'hello assistant pipeline' }],
    });
    expect(result.text.startsWith('[mock-provider]')).toBe(true);
    expect(result.isMock).toBe(true);
    expect(prisma.rows.aiRun[0].status).toBe('SUCCEEDED');
    expect(prisma.rows.aiUsageRecord[0].status).toBe('COMPLETED');
    const actions = audit.log.mock.calls.map((c: any) => c[0].action);
    expect(actions).toContain('AI_RUN_COMPLETED');
  });

  it('refuses invocations the entitlement layer denies', async () => {
    const { gateway, audit } = build({
      primary: mockExecution,
      decision: { allowed: false, code: 'school-disabled', reason: 'AI is not enabled for your school.', taskKey: 'assistant' },
    });
    await expect(
      gateway.invoke({ schoolId: 's', userId: 'u', roles: [], taskKey: 'assistant', messages: [] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(audit.log.mock.calls.some((c: any) => c[0].action === 'AI_ACCESS_DENIED')).toBe(true);
  });

  it('surfaces missing configuration as 503, never a silent fake answer', async () => {
    const { gateway } = build({ primary: null });
    await expect(
      gateway.invoke({ schoolId: 's', userId: 'u', roles: [], taskKey: 'assistant', messages: [] }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('retries a retryable primary failure once on the fallback model', async () => {
    let calls = 0;
    const failingPrimary = {
      ...mockExecution,
      provider: { ...mockExecution.provider, kind: 'OPENAI_COMPATIBLE', label: 'primary' },
    };
    const { gateway, prisma } = build({
      primary: failingPrimary,
      fallback: mockExecution,
      complete: async (exec: any) => {
        calls += 1;
        if (exec === failingPrimary) throw new AiProviderError('boom', 'unavailable', true);
        return { text: 'from fallback', model: 'mock-chat-1', usage: { inputTokens: 5, outputTokens: 5 } };
      },
    });
    const result = await gateway.invoke({ schoolId: 's1', userId: 'u1', roles: [], taskKey: 'assistant', messages: [] });
    expect(calls).toBe(2);
    expect(result.text).toBe('from fallback');
    expect(result.isMock).toBe(true);
    expect(prisma.rows.aiUsageRecord.some((r) => r.status === 'FAILED')).toBe(true);
    expect(prisma.rows.aiRun[0].status).toBe('SUCCEEDED');
  });

  it('fails the run and records provider failure when all attempts error', async () => {
    const { gateway, prisma, audit } = build({
      primary: { ...mockExecution, provider: { ...mockExecution.provider, kind: 'OPENAI_COMPATIBLE' } },
      complete: async () => {
        throw new AiProviderError('provider down', 'unavailable', true);
      },
    });
    await expect(
      gateway.invoke({ schoolId: 's1', userId: 'u1', roles: [], taskKey: 'assistant', messages: [] }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.rows.aiRun[0].status).toBe('FAILED');
    expect(prisma.rows.aiUsageRecord[0].status).toBe('FAILED');
    expect(prisma.rows.aiProviderConfig[0]?.consecutiveFailures ?? 1).toBeGreaterThanOrEqual(1);
    expect(audit.log.mock.calls.some((c: any) => c[0].action === 'AI_RUN_FAILED')).toBe(true);
  });

  it('enforces the rate limit before touching the provider', async () => {
    const { gateway } = build({ primary: mockExecution });
    (gateway as any).rateLimit.hit = jest.fn(async () => ({ allowed: false, remaining: 0, retryAfterMs: 1000 }));
    await expect(
      gateway.invoke({ schoolId: 's', userId: 'u', roles: [], taskKey: 'assistant', messages: [] }),
    ).rejects.toThrow(HttpException);
  });
});
