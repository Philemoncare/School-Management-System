import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { DEFAULT_PROMPTS, DefaultPromptDefinition, defaultPromptFor } from './default-prompts';
import { PromptVariableSpec, renderTemplate } from './prompt-render';

export interface ResolvedPrompt {
  promptKey: string;
  version: number;
  source: 'db' | 'code';
  name: string;
  description: string | null;
  systemPrompt: string;
  userTemplate: string;
  variables: PromptVariableSpec[];
  outputSchema: Record<string, unknown> | null;
  maxChars: number;
}

export interface RenderedPrompt {
  system: string;
  user: string;
  promptKey: string;
  version: number;
  source: 'db' | 'code';
  outputSchema: Record<string, unknown> | null;
}

const PROMPT_KEY_RE = /^[a-z][a-z0-9_.-]{1,63}$/;

/**
 * Versionable prompt management. The active database row for a promptKey wins;
 * otherwise the reviewed code default applies. Every write creates a NEW
 * version (rollback = activate the previous number), so published generations
 * can always be attributed to the exact prompt text that produced them.
 */
@Injectable()
export class AiPromptsService {
  private readonly logger = new Logger(AiPromptsService.name);
  private readonly cache = new Map<string, { at: number; value: ResolvedPrompt }>();
  private static readonly CACHE_TTL_MS = 30_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  invalidateCache(): void {
    this.cache.clear();
  }

  async resolve(promptKey: string): Promise<ResolvedPrompt> {
    const key = String(promptKey || '').trim().toLowerCase();
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < AiPromptsService.CACHE_TTL_MS) return cached.value;

    const row = await this.prisma.aiPromptTemplate.findFirst({
      where: { promptKey: key, active: true },
      orderBy: { version: 'desc' },
    });
    let value: ResolvedPrompt;
    if (row) {
      value = {
        promptKey: key,
        version: row.version,
        source: 'db',
        name: row.name,
        description: row.description,
        systemPrompt: row.systemPrompt,
        userTemplate: row.userTemplate || '',
        variables: Array.isArray(row.variables) ? (row.variables as unknown as PromptVariableSpec[]) : [],
        outputSchema: (row.outputSchema as Record<string, unknown>) || null,
        maxChars: row.maxChars || 24_000,
      };
    } else {
      const def = defaultPromptFor(key);
      if (!def) throw new NotFoundException(`No prompt template "${key}" exists and no code default is registered.`);
      value = this.fromDefault(key, def);
    }
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  private fromDefault(key: string, def: DefaultPromptDefinition): ResolvedPrompt {
    return {
      promptKey: key,
      version: 0,
      source: 'code',
      name: def.name,
      description: def.description,
      systemPrompt: def.systemPrompt,
      userTemplate: def.userTemplate,
      variables: def.variables,
      outputSchema: def.outputSchema || null,
      maxChars: def.maxChars || 24_000,
    };
  }

  /** Render into provider-ready messages. Required-variable failures throw. */
  async render(promptKey: string, variables: Record<string, unknown>): Promise<RenderedPrompt> {
    const resolved = await this.resolve(promptKey);
    const system = renderTemplate(resolved.systemPrompt, variables, resolved.variables);
    const user = renderTemplate(resolved.userTemplate, variables, resolved.variables);
    return {
      system,
      user,
      promptKey: resolved.promptKey,
      version: resolved.version,
      source: resolved.source,
      outputSchema: resolved.outputSchema,
    };
  }

  // ---------- super-admin management ----------

  async listSummaries(includeInactive = false) {
    const where = includeInactive ? {} : { active: true };
    const rows = await this.prisma.aiPromptTemplate.findMany({
      where,
      orderBy: [{ promptKey: 'asc' }, { version: 'desc' }],
      select: {
        id: true,
        promptKey: true,
        version: true,
        name: true,
        description: true,
        active: true,
        updatedAt: true,
      },
    });
    const dbKeys = new Set(rows.map((r) => r.promptKey));
    const codeDefaults = Object.keys(DEFAULT_PROMPTS)
      .filter((k) => !dbKeys.has(k))
      .map((k) => ({
        id: null,
        promptKey: k,
        version: 0,
        name: DEFAULT_PROMPTS[k].name,
        description: DEFAULT_PROMPTS[k].description,
        active: true,
        updatedAt: null,
      }));
    return { rows, codeDefaults };
  }

  async listVersions(promptKey: string) {
    const key = String(promptKey || '').trim().toLowerCase();
    const versions = await this.prisma.aiPromptTemplate.findMany({
      where: { promptKey: key },
      orderBy: { version: 'desc' },
    });
    const def = defaultPromptFor(key);
    return { promptKey: key, versions, codeDefault: def ? this.fromDefault(key, def) : null };
  }

  /** Always creates a new version; activating deactivates the previous one. */
  async upsertVersion(actorId: string, dto: any): Promise<any> {
    const promptKey = String(dto.promptKey || '').trim().toLowerCase();
    if (!PROMPT_KEY_RE.test(promptKey)) {
      throw new BadRequestException('promptKey must be lowercase alphanumeric (dashes/dots/underscores allowed).');
    }
    const systemPrompt = String(dto.systemPrompt || '').trim();
    if (!systemPrompt) throw new BadRequestException('systemPrompt is required.');

    const latest = await this.prisma.aiPromptTemplate.findFirst({
      where: { promptKey },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const version = (latest?.version || 0) + 1;
    const row = await this.prisma.aiPromptTemplate.create({
      data: {
        promptKey,
        version,
        name: String(dto.name || promptKey).slice(0, 200),
        description: dto.description ? String(dto.description).slice(0, 1000) : null,
        systemPrompt,
        userTemplate: dto.userTemplate ? String(dto.userTemplate) : null,
        outputSchema: dto.outputSchema ?? null,
        variables: Array.isArray(dto.variables) ? dto.variables : null,
        maxChars: dto.maxChars ? Math.max(500, Number(dto.maxChars)) : null,
        active: false,
        createdById: actorId,
        updatedById: actorId,
      },
    });
    if (dto.activate === true) await this.setActive(actorId, promptKey, version);
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: 'AI_PROMPT_VERSION_CREATED',
      module: 'AI',
      resourceId: row.id,
      metadata: { promptKey, version },
    });
    return row;
  }

  /** Activate one exact version; every other version of the key goes inactive. */
  async setActive(actorId: string, promptKey: string, version: number) {
    const key = String(promptKey || '').trim().toLowerCase();
    const target = await this.prisma.aiPromptTemplate.findUnique({
      where: { promptKey_version: { promptKey: key, version: Number(version) } },
    });
    if (!target) throw new NotFoundException(`Prompt "${key}" has no version ${version}.`);
    await this.prisma.$transaction([
      this.prisma.aiPromptTemplate.updateMany({ where: { promptKey: key, active: true }, data: { active: false } }),
      this.prisma.aiPromptTemplate.update({
        where: { id: target.id },
        data: { active: true, updatedById: actorId },
      }),
    ]);
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: 'AI_PROMPT_ACTIVATED',
      module: 'AI',
      resourceId: target.id,
      metadata: { promptKey: key, version },
    });
    return { promptKey: key, activeVersion: version };
  }

  /** Fall back to the reviewed code default (no active DB row). */
  async deactivateAll(actorId: string, promptKey: string) {
    const key = String(promptKey || '').trim().toLowerCase();
    const result = await this.prisma.aiPromptTemplate.updateMany({
      where: { promptKey: key, active: true },
      data: { active: false },
    });
    this.invalidateCache();
    await this.audit.log({
      userId: actorId,
      action: 'AI_PROMPTS_DEACTIVATED',
      module: 'AI',
      metadata: { promptKey: key, count: result.count },
    });
    return { promptKey: key, revertedToCodeDefault: true };
  }
}
