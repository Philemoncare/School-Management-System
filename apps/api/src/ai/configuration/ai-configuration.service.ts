import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { aiSecretLast4, maskAiSecret, openAiSecret, sealAiSecret } from '../credentials';
import { adapterFor, PROVIDER_KINDS } from '../providers/registry';
import { AiCompletionRequest, AiCompletionResult, AiSecrets } from '../providers/types';

export interface ResolvedAiExecution {
  route: any;
  model: any;
  provider: any;
  secrets: AiSecrets;
  isMock: boolean;
}

interface CacheEntry {
  at: number;
  value: ResolvedAiExecution | null;
}

@Injectable()
export class AiConfigurationService {
  private readonly logger = new Logger(AiConfigurationService.name);
  private readonly resolutionCache = new Map<string, CacheEntry>();
  private static readonly CACHE_TTL_MS = 30_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  invalidateCache(): void {
    this.resolutionCache.clear();
  }

  // ---------- platform settings ----------

  async getPlatformSettings() {
    const existing = await this.prisma.aiPlatformSettings.findUnique({ where: { id: 'platform' } });
    if (existing) return existing;
    return this.prisma.aiPlatformSettings.create({ data: { id: 'platform' } });
  }

  async updatePlatformSettings(actorId: string, patch: Record<string, any>) {
    const current = await this.getPlatformSettings();
    const allowed = [
      'platformEnabled',
      'defaultDailyRequestLimit',
      'defaultMonthlyCostBudgetMicros',
      'maxToolRounds',
      'requestTimeoutMs',
      'retentionDays',
      'options',
    ];
    const data: Record<string, any> = {};
    for (const key of allowed) {
      if (patch[key] !== undefined) data[key] = patch[key];
    }
    const updated = await this.prisma.aiPlatformSettings.update({
      where: { id: current.id },
      data: { ...data, updatedById: actorId },
    });
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: 'AI_PLATFORM_SETTINGS_UPDATED',
      module: 'AI',
      resourceId: current.id,
      metadata: { changed: Object.keys(data) },
    });
    return updated;
  }

  // ---------- providers ----------

  private providerPublic(view: any) {
    if (!view) return null;
    const { secretSealed, ...rest } = view;
    return { ...rest, secretMasked: maskAiSecret(view.secretLast4), secretConfigured: Boolean(view.secretSealed) };
  }

  async listProviders(): Promise<any[]> {
    const providers = await this.prisma.aiProviderConfig.findMany({
      orderBy: [{ enabled: 'desc' }, { priority: 'asc' }, { label: 'asc' }],
      include: { _count: { select: { models: true } } },
    });
    return providers.map((p) => this.providerPublic(p));
  }

  async createProvider(actorId: string, dto: any) {
    const kind = String(dto.kind || '').toUpperCase();
    if (!PROVIDER_KINDS.includes(kind)) {
      throw new BadRequestException(`Unknown provider kind "${dto.kind}". Supported: ${PROVIDER_KINDS.join(', ')}`);
    }
    if (dto.label === undefined || String(dto.label).trim() === '') {
      throw new BadRequestException('Provider label is required.');
    }
    if (kind !== 'MOCK' && !dto.apiKey) {
      throw new BadRequestException('An API key is required for real providers. Use kind MOCK for offline pipeline testing.');
    }
    const existing = await this.prisma.aiProviderConfig.findUnique({ where: { label: String(dto.label).trim() } });
    if (existing) throw new BadRequestException('A provider with this label already exists.');
    const provider = await this.prisma.aiProviderConfig.create({
      data: {
        label: String(dto.label).trim(),
        kind,
        baseUrl: dto.baseUrl ? String(dto.baseUrl).trim() : null,
        secretSealed: dto.apiKey ? sealAiSecret(String(dto.apiKey)) : null,
        secretLast4: dto.apiKey ? aiSecretLast4(String(dto.apiKey)) : null,
        defaultHeaders: dto.defaultHeaders ?? null,
        options: dto.options ?? null,
        enabled: dto.enabled !== false,
        priority: Number(dto.priority ?? 100),
      },
    });
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: 'AI_PROVIDER_CREATED',
      module: 'AI',
      resourceId: provider.id,
      metadata: { label: provider.label, kind: provider.kind },
    });
    return this.providerPublic(provider);
  }

  async updateProvider(actorId: string, id: string, dto: any) {
    const provider = await this.prisma.aiProviderConfig.findUnique({ where: { id } });
    if (!provider) throw new NotFoundException('Provider not found.');
    const data: Record<string, any> = {};
    if (dto.label !== undefined) data.label = String(dto.label).trim();
    if (dto.kind !== undefined) {
      const kind = String(dto.kind).toUpperCase();
      if (!PROVIDER_KINDS.includes(kind)) throw new BadRequestException(`Unknown provider kind "${dto.kind}".`);
      data.kind = kind;
    }
    if (dto.baseUrl !== undefined) data.baseUrl = dto.baseUrl ? String(dto.baseUrl).trim() : null;
    if (dto.defaultHeaders !== undefined) data.defaultHeaders = dto.defaultHeaders ?? null;
    if (dto.options !== undefined) data.options = dto.options ?? null;
    if (dto.enabled !== undefined) data.enabled = Boolean(dto.enabled);
    if (dto.priority !== undefined) data.priority = Number(dto.priority);
    if (dto.apiKey) {
      data.secretSealed = sealAiSecret(String(dto.apiKey));
      data.secretLast4 = aiSecretLast4(String(dto.apiKey));
    }
    const updated = await this.prisma.aiProviderConfig.update({ where: { id }, data });
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: 'AI_PROVIDER_UPDATED',
      module: 'AI',
      resourceId: id,
      metadata: { changed: Object.keys(data).filter((k) => k !== 'secretSealed') },
    });
    return this.providerPublic(updated);
  }

  async deleteProvider(actorId: string, id: string) {
    const usedByRoutes = await this.prisma.aiTaskRoute.count({
      where: { OR: [{ primaryModel: { providerConfigId: id } }, { fallbackModel: { providerConfigId: id } }] },
    });
    if (usedByRoutes > 0) {
      throw new ConflictException(
        `This provider backs ${usedByRoutes} task route(s). Point those routes at another model first.`,
      );
    }
    await this.prisma.aiProviderConfig.delete({ where: { id } });
    this.invalidateCache();
    await this.audit.log({ userId: actorId, action: 'AI_PROVIDER_DELETED', module: 'AI', resourceId: id });
    return { success: true };
  }

  async testProvider(actorId: string, id: string) {
    const provider = await this.prisma.aiProviderConfig.findUnique({ where: { id } });
    if (!provider) throw new NotFoundException('Provider not found.');
    const secrets = this.secretsFor(provider);
    const result = await adapterFor(provider.kind).probe(secrets);
    await this.prisma.aiProviderConfig.update({
      where: { id },
      data: {
        lastProbeAt: new Date(),
        lastProbeStatus: result.ok ? 'OK' : 'FAILED',
        lastProbeError: result.ok ? null : result.message.slice(0, 400),
        consecutiveFailures: result.ok ? 0 : provider.consecutiveFailures + 1,
      },
    });
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: 'AI_PROVIDER_PROBED',
      module: 'AI',
      resourceId: id,
      metadata: { ok: result.ok },
    });
    return result;
  }

  secretsFor(provider: any): AiSecrets {
    let apiKey: string | null = null;
    if (provider.secretSealed) {
      try {
        apiKey = openAiSecret(provider.secretSealed);
      } catch (error: any) {
        this.logger.error(`Provider ${provider.label}: ${error.message}`);
        throw new ServiceUnavailableException(
          'Stored AI credentials cannot be decrypted. The encryption key may have rotated — re-enter the provider key.',
        );
      }
    }
    return {
      apiKey,
      baseUrl: provider.baseUrl || null,
      defaultHeaders: provider.defaultHeaders || null,
      options: provider.options || null,
    };
  }

  // ---------- models ----------

  async listModels(includeDisabled = false) {
    return this.prisma.aiModel.findMany({
      where: includeDisabled ? {} : { enabled: true },
      include: { provider: { select: { id: true, label: true, kind: true, enabled: true } } },
      orderBy: { displayName: 'asc' },
    });
  }

  async upsertModel(actorId: string, dto: any) {
    const provider = await this.prisma.aiProviderConfig.findUnique({ where: { id: dto.providerConfigId } });
    if (!provider) throw new NotFoundException('Provider not found.');
    if (!dto.providerModelId || !String(dto.providerModelId).trim()) {
      throw new BadRequestException('providerModelId is required.');
    }
    const model = await this.prisma.aiModel.upsert({
      where: {
        providerConfigId_providerModelId: {
          providerConfigId: provider.id,
          providerModelId: String(dto.providerModelId).trim(),
        },
      },
      create: {
        providerConfigId: provider.id,
        providerModelId: String(dto.providerModelId).trim(),
        displayName: String(dto.displayName || dto.providerModelId).trim(),
        contextWindow: dto.contextWindow ? Number(dto.contextWindow) : null,
        maxOutputTokens: dto.maxOutputTokens ? Number(dto.maxOutputTokens) : null,
        inputCostMicrosPer1k: Number(dto.inputCostMicrosPer1k ?? 0),
        outputCostMicrosPer1k: Number(dto.outputCostMicrosPer1k ?? 0),
        currency: dto.currency || 'GHS',
        capabilities: dto.capabilities ?? null,
        enabled: dto.enabled !== false,
      },
      update: {
        displayName: dto.displayName !== undefined ? String(dto.displayName).trim() : undefined,
        contextWindow: dto.contextWindow !== undefined ? (dto.contextWindow ? Number(dto.contextWindow) : null) : undefined,
        maxOutputTokens: dto.maxOutputTokens !== undefined ? (dto.maxOutputTokens ? Number(dto.maxOutputTokens) : null) : undefined,
        inputCostMicrosPer1k: dto.inputCostMicrosPer1k !== undefined ? Number(dto.inputCostMicrosPer1k) : undefined,
        outputCostMicrosPer1k: dto.outputCostMicrosPer1k !== undefined ? Number(dto.outputCostMicrosPer1k) : undefined,
        currency: dto.currency !== undefined ? dto.currency : undefined,
        capabilities: dto.capabilities !== undefined ? dto.capabilities : undefined,
        enabled: dto.enabled !== undefined ? Boolean(dto.enabled) : undefined,
      },
    });
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: 'AI_MODEL_UPSERTED',
      module: 'AI',
      resourceId: model.id,
      metadata: { provider: provider.label, model: model.providerModelId },
    });
    return model;
  }

  async deleteModel(actorId: string, id: string) {
    const usedByRoutes = await this.prisma.aiTaskRoute.count({
      where: { OR: [{ primaryModelId: id }, { fallbackModelId: id }] },
    });
    if (usedByRoutes > 0) {
      throw new ConflictException(`This model is referenced by ${usedByRoutes} task route(s).`);
    }
    await this.prisma.aiModel.delete({ where: { id } });
    this.invalidateCache();
    await this.audit.log({ userId: actorId, action: 'AI_MODEL_DELETED', module: 'AI', resourceId: id });
    return { success: true };
  }

  // ---------- task routes ----------

  async listRoutes(includeDisabled = false) {
    return this.prisma.aiTaskRoute.findMany({
      where: includeDisabled ? {} : { enabled: true },
      include: {
        primaryModel: { include: { provider: { select: { label: true, kind: true, enabled: true } } } },
        fallbackModel: { include: { provider: { select: { label: true, kind: true } } } },
      },
      orderBy: { taskKey: 'asc' },
    });
  }

  async upsertRoute(actorId: string, dto: any) {
    const taskKey = String(dto.taskKey || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(taskKey)) {
      throw new BadRequestException('taskKey must be lowercase alphanumeric (dashes/dots/underscores allowed).');
    }
    if (dto.primaryModelId) {
      const model = await this.prisma.aiModel.findUnique({ where: { id: dto.primaryModelId } });
      if (!model) throw new NotFoundException('primaryModelId does not reference a known model.');
    }
    if (dto.fallbackModelId) {
      const model = await this.prisma.aiModel.findUnique({ where: { id: dto.fallbackModelId } });
      if (!model) throw new NotFoundException('fallbackModelId does not reference a known model.');
    }
    const fields = {
      label: dto.label ? String(dto.label) : taskKey,
      description: dto.description ?? null,
      primaryModelId: dto.primaryModelId || null,
      fallbackModelId: dto.fallbackModelId || null,
      requiredFeature: dto.requiredFeature ? String(dto.requiredFeature).trim().toUpperCase() : null,
      allowedRoles: dto.allowedRoles ?? null,
      riskCeiling: dto.riskCeiling ? String(dto.riskCeiling).toUpperCase() : 'READ',
      temperature: dto.temperature !== undefined && dto.temperature !== null ? Number(dto.temperature) : null,
      maxOutputTokens: dto.maxOutputTokens ? Number(dto.maxOutputTokens) : null,
      timeoutMs: dto.timeoutMs ? Number(dto.timeoutMs) : null,
      limits: dto.limits ?? null,
      enabled: dto.enabled !== false,
    };
    const existing = await this.prisma.aiTaskRoute.findUnique({ where: { taskKey } });
    const route = existing
      ? await this.prisma.aiTaskRoute.update({ where: { taskKey }, data: fields })
      : await this.prisma.aiTaskRoute.create({ data: { taskKey, ...fields } });
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: existing ? 'AI_ROUTE_UPDATED' : 'AI_ROUTE_CREATED',
      module: 'AI',
      resourceId: route.id,
      metadata: { taskKey, primaryModelId: route.primaryModelId },
    });
    return route;
  }

  async deleteRoute(actorId: string, taskKey: string) {
    const route = await this.prisma.aiTaskRoute.findUnique({ where: { taskKey } });
    if (!route) throw new NotFoundException('Task route not found.');
    await this.prisma.aiTaskRoute.delete({ where: { taskKey } });
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: 'AI_ROUTE_DELETED',
      module: 'AI',
      resourceId: route.id,
      metadata: { taskKey },
    });
    return { success: true };
  }

  // ---------- resolution ----------

  /**
   * Resolve task -> model -> provider. Returns null when the task has no
   * usable primary route (callers decide between "disabled" and "unconfigured").
   */
  async resolveExecution(taskKey: string): Promise<ResolvedAiExecution | null> {
    const cached = this.resolutionCache.get(taskKey);
    if (cached && Date.now() - cached.at < AiConfigurationService.CACHE_TTL_MS) return cached.value;
    const route = await this.prisma.aiTaskRoute.findUnique({
      where: { taskKey: taskKey.toLowerCase() },
      include: {
        primaryModel: { include: { provider: true } },
        fallbackModel: { include: { provider: true } },
      },
    });
    let value: ResolvedAiExecution | null = null;
    if (route?.enabled) {
      const usable = [route.primaryModel, route.fallbackModel].filter(
        (m: any) => m?.enabled && m.provider?.enabled,
      );
      if (usable.length > 0) {
        const model: any = usable[0];
        value = {
          route,
          model,
          provider: model.provider,
          secrets: this.secretsFor(model.provider),
          isMock: model.provider.kind === 'MOCK',
        };
      }
    }
    this.resolutionCache.set(taskKey, { at: Date.now(), value });
    return value;
  }

  /** Used when a fallback attempt is needed after the primary failed. */
  async resolveFallback(taskKey: string): Promise<ResolvedAiExecution | null> {
    const route = await this.prisma.aiTaskRoute.findUnique({
      where: { taskKey: taskKey.toLowerCase() },
      include: { fallbackModel: { include: { provider: true } } },
    });
    const model: any = route?.fallbackModel;
    if (!route?.enabled || !model?.enabled || !model.provider?.enabled) return null;
    return {
      route,
      model,
      provider: model.provider,
      secrets: this.secretsFor(model.provider),
      isMock: model.provider.kind === 'MOCK',
    };
  }

  /** Direct completion against a resolved execution (no entitlement checks here). */
  async complete(
    execution: ResolvedAiExecution,
    request: Omit<AiCompletionRequest, 'model'>,
  ): Promise<AiCompletionResult> {
    return adapterFor(execution.provider.kind).complete(execution.secrets, {
      ...request,
      model: execution.model.providerModelId,
    });
  }

  async platformStatus() {
    const settings = await this.getPlatformSettings();
    const providers = await this.prisma.aiProviderConfig.findMany({
      select: { id: true, label: true, kind: true, enabled: true, lastProbeStatus: true, _count: { select: { models: true } } },
      orderBy: { priority: 'asc' },
    });
    const routes = await this.prisma.aiTaskRoute.findMany({
      select: { taskKey: true, enabled: true, primaryModelId: true, requiredFeature: true },
      orderBy: { taskKey: 'asc' },
    });
    const ready = (taskKey: string) => routes.some((r) => r.taskKey === taskKey && r.enabled && r.primaryModelId);
    return {
      platformEnabled: settings.platformEnabled,
      providers,
      routes,
      configured: settings.platformEnabled && providers.some((p) => p.enabled) && ready('assistant'),
      readyTasks: routes.filter((r) => r.enabled && r.primaryModelId).map((r) => r.taskKey),
      mockOnly: providers.length > 0 && providers.every((p) => p.kind === 'MOCK'),
    };
  }
}
