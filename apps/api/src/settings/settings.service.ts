import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RedisService } from '../redis/redis.service';
import { UpdateLocalizationDto, UpdateSettingDto } from './dto/settings.dto';
import {
  DATE_FORMATS,
  TIME_FORMATS,
  autoRegionalSettings,
  formatRegionalDate,
  formatRegionalTime,
  isValidTimezone,
  messageDateTimeVariables,
  RegionalSettings,
} from '../common/utils/localization';

const DEFAULT_FEATURES = [
  {
    name: 'LIBRARY_MANAGEMENT',
    description: 'Digital book catalog, circulation, reservations and fines.',
  },
  {
    name: 'TRANSPORT_MANAGEMENT',
    description: 'Routes, vehicles, drivers and transport attendance.',
  },
  {
    name: 'ONLINE_PAYMENTS',
    description: 'Parent and student online fee collection.',
  },
  {
    name: 'ADMISSIONS_PORTAL',
    description: 'Public admission campaigns and applications.',
  },
  {
    name: 'MESSAGING_SYSTEM',
    description: 'Internal messaging for staff, students and guardians.',
  },
  {
    name: 'HEALTH_MANAGEMENT',
    description: 'Student health profiles, clinic visits and incidents.',
  },
  {
    name: 'INVENTORY_MANAGEMENT',
    description: 'Stock, assets, procurement and supplier records.',
  },
];

@Injectable()
export class SettingsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private redis: RedisService,
  ) {}

  // --- Platform Settings ---

  async getPlatformSetting(key: string) {
    const setting = await this.prisma.platformSetting.findUnique({
      where: { key },
    });
    return setting?.value || null;
  }

  async getPlatformSettings() {
    return this.prisma.platformSetting.findMany({ orderBy: { key: 'asc' } });
  }

  async updatePlatformSetting(key: string, dto: UpdateSettingDto, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const setting = await tx.platformSetting.upsert({
        where: { key },
        update: { value: dto.value },
        create: { key, value: dto.value },
      });

      await tx.platformSettingVersion.create({
        data: {
          platformSettingKey: key,
          value: dto.value,
          changeReason: dto.changeReason,
          createdById: userId,
        },
      });

      await this.audit.log(
        {
          userId,
          action: 'PLATFORM_SETTING_UPDATED',
          module: 'SETTINGS',
          resourceId: key,
          metadata: { value: dto.value, reason: dto.changeReason },
        },
        tx,
      );

      await this.clearPlatformCache(key);
      return setting;
    });
  }

  // --- School Settings ---

  async getSchoolSetting(schoolId: string, key: string) {
    const setting = await this.prisma.schoolSetting.findUnique({
      where: { schoolId_key: { schoolId, key } },
    });
    return setting?.value || null;
  }

  async updateSchoolSetting(schoolId: string, key: string, dto: UpdateSettingDto, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const setting = await tx.schoolSetting.upsert({
        where: { schoolId_key: { schoolId, key } },
        update: { value: dto.value },
        create: { schoolId, key, value: dto.value },
      });

      await tx.schoolSettingVersion.create({
        data: {
          schoolSettingId: setting.id,
          value: dto.value,
          changeReason: dto.changeReason,
          createdById: userId,
        },
      });

      await this.audit.log({
        userId,
        schoolId,
        action: 'SCHOOL_SETTING_UPDATED',
        module: 'SETTINGS',
        resourceId: key,
        metadata: { value: dto.value, reason: dto.changeReason },
      });

      await this.clearSchoolCache(schoolId, key);
      return setting;
    });
  }

  // --- Localization & Region (automatic defaults, single validated save) ---

  async getLocalization(
    schoolId: string,
    userId?: string,
  ): Promise<
    RegionalSettings & {
      now: string;
      dateTime: string;
      defaults: RegionalSettings;
      overridden: boolean;
    }
  > {
    const [school, settings] = await Promise.all([
      this.prisma.school.findUnique({
        where: { id: schoolId },
        select: { timezone: true, currency: true },
      }),
      this.prisma.schoolSetting.findMany({
        where: {
          schoolId,
          key: {
            in: ['dateFormat', 'timeFormat', 'firstDayOfWeek', 'timezone', 'currency', 'locale'],
          },
        },
      }),
    ]);
    const auto = autoRegionalSettings(school?.timezone || 'UTC', school?.currency || undefined);
    const map = new Map(settings.map((s) => [s.key, s.value]));
    const read = (key: string) => (map.get(key) !== undefined ? map.get(key) : undefined);
    const tzRaw = String(read('timezone') ?? auto.timezone);
    const timezone = isValidTimezone(tzRaw) ? tzRaw : auto.timezone;
    const dateRaw = String(read('dateFormat') ?? auto.dateFormat);
    const timeRaw = String(read('timeFormat') ?? auto.timeFormat);
    const dowRaw = Number(read('firstDayOfWeek') ?? auto.firstDayOfWeek);
    const currencyRaw = String(read('currency') ?? auto.currency).toUpperCase();
    const localeRaw = String(read('locale') ?? auto.locale);
    const effective: RegionalSettings = {
      dateFormat: (DATE_FORMATS as readonly string[]).includes(dateRaw)
        ? (dateRaw as any)
        : auto.dateFormat,
      timeFormat: (TIME_FORMATS as readonly string[]).includes(timeRaw)
        ? (timeRaw as any)
        : auto.timeFormat,
      firstDayOfWeek: dowRaw === 0 ? 0 : 1,
      timezone,
      currency: /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : auto.currency,
      locale: localeRaw || auto.locale,
      source: settings.length > 0 ? 'school' : 'auto',
    };
    const now = new Date();
    return {
      ...effective,
      now: now.toISOString(),
      dateTime: `${formatRegionalDate(now, effective)} ${formatRegionalTime(now, effective)}`,
      defaults: auto,
      overridden: settings.length > 0,
    };
  }

  async updateLocalization(schoolId: string, dto: UpdateLocalizationDto, userId: string) {
    const current = await this.getLocalization(schoolId, userId);
    const next = { ...current };

    if (dto.dateFormat !== undefined) {
      if (!(DATE_FORMATS as readonly string[]).includes(dto.dateFormat)) {
        throw new BadRequestException(`Date format must be one of ${DATE_FORMATS.join(', ')}.`);
      }
      next.dateFormat = dto.dateFormat as any;
    }
    if (dto.timeFormat !== undefined) {
      if (!(TIME_FORMATS as readonly string[]).includes(dto.timeFormat)) {
        throw new BadRequestException('Time format must be 12h or 24h.');
      }
      next.timeFormat = dto.timeFormat as any;
    }
    if (dto.firstDayOfWeek !== undefined) {
      const dow = Number(dto.firstDayOfWeek);
      if (![0, 1].includes(dow)) {
        throw new BadRequestException('First day of week must be Sunday (0) or Monday (1).');
      }
      next.firstDayOfWeek = dow as 0 | 1;
    }
    if (dto.timezone !== undefined) {
      if (!isValidTimezone(dto.timezone)) throw new BadRequestException('Select a valid timezone.');
      next.timezone = dto.timezone;
    }
    if (dto.currency !== undefined) {
      const currency = dto.currency.toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) {
        throw new BadRequestException('Currency must be a 3-letter ISO code.');
      }
      next.currency = currency;
    }
    if (dto.locale !== undefined) {
      next.locale = dto.locale.trim();
    }

    const entries: Record<string, any> = {
      dateFormat: next.dateFormat,
      timeFormat: next.timeFormat,
      firstDayOfWeek: next.firstDayOfWeek,
      timezone: next.timezone,
      currency: next.currency,
      locale: next.locale,
    };

    await this.prisma.$transaction(async (tx) => {
      for (const [key, value] of Object.entries(entries)) {
        const setting = await tx.schoolSetting.upsert({
          where: { schoolId_key: { schoolId, key } },
          update: { value },
          create: { schoolId, key, value },
        });
        await tx.schoolSettingVersion.create({
          data: {
            schoolSettingId: setting.id,
            value,
            changeReason: dto.changeReason || 'Localization updated',
            createdById: userId,
          },
        });
      }
      await tx.school.update({
        where: { id: schoolId },
        data: { timezone: next.timezone, currency: next.currency },
      });
      await this.audit.log(
        {
          userId,
          schoolId,
          action: 'LOCALIZATION_UPDATED',
          module: 'SETTINGS',
          resourceId: schoolId,
          metadata: entries,
        },
        tx,
      );
    });

    for (const key of Object.keys(entries)) {
      await this.clearSchoolCache(schoolId, key);
    }
    return this.getLocalization(schoolId, userId);
  }

  async getMessageDateTimeVariables(schoolId?: string, now = new Date()) {
    if (!schoolId) {
      return messageDateTimeVariables(autoRegionalSettings('UTC'), now);
    }
    const regional = await this.getLocalization(schoolId);
    return messageDateTimeVariables(regional, now);
  }

  // --- Effective Configuration (Objective 2, 3, 24) ---

  /**
   * Effective value for one key inside a single tenant.
   *
   * Resolution stops at the school boundary on purpose: a school-scoped caller
   * must never be able to read a PlatformSetting row (subscription plans,
   * platform SMS provider credentials, global flags) by guessing a key, so the
   * platform default is deliberately NOT part of this chain. Platform defaults
   * are read through `getPlatformSetting` by the Super Admin endpoints only.
   */
  async getEffectiveSetting(schoolId: string, key: string, userId?: string) {
    const cacheKey = `setting:${schoolId}:${userId || 'none'}:${key}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) return JSON.parse(cached);

    let value = null;

    // 1. User Preference
    if (userId) {
      const pref = await this.prisma.userPreference.findUnique({
        where: { userId_key: { userId, key } },
      });
      if (pref) value = pref.value;
    }

    // 2. School Override
    if (value === null) {
      value = await this.getSchoolSetting(schoolId, key);
    }

    await this.redis.set(cacheKey, JSON.stringify(value), 3600); // 1 hour cache
    return value;
  }

  async getManyEffectiveSettings(schoolId: string, keys: string[], userId?: string) {
    const result: Record<string, any> = {};
    for (const key of keys) {
      result[key] = await this.getEffectiveSetting(schoolId, key, userId);
    }
    return result;
  }

  // --- Feature Flags (Objective 19, 20) ---

  private async ensureDefaultFeatures() {
    await this.prisma.featureFlag.createMany({
      data: DEFAULT_FEATURES.map((feature) => ({
        ...feature,
        isEnabled: false,
        allSchools: false,
        schoolIds: [],
      })),
      skipDuplicates: true,
    });
  }

  /**
   * Feature availability for one school.
   *
   * Read-only: a school request must never create or alter the platform's
   * FeatureFlag catalogue, so this no longer seeds the default flags. Seeding
   * belongs to the Super Admin read path (`getPlatformFeatureFlags`).
   */
  async getFeatureFlags(schoolId: string) {
    const flags = await this.prisma.featureFlag.findMany({
      include: { overrides: { where: { schoolId } } },
      orderBy: { name: 'asc' },
    });

    return flags.map((flag) => {
      const override = flag.overrides[0];
      return {
        name: flag.name,
        description: flag.description,
        isEnabled: override
          ? override.isEnabled
          : flag.isEnabled || flag.allSchools || flag.schoolIds.includes(schoolId),
        hasOverride: Boolean(override),
      };
    });
  }

  async getPlatformFeatureFlags() {
    await this.ensureDefaultFeatures();
    return this.prisma.featureFlag.findMany({
      include: {
        overrides: {
          include: { school: { select: { id: true, name: true, code: true } } },
          take: 20,
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createFeatureFlag(
    dto: { name: string; description?: string; isEnabled?: boolean; allSchools?: boolean; schoolIds?: string[] },
    userId: string,
  ) {
    const name = dto.name.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const existing = await this.prisma.featureFlag.findUnique({ where: { name } });
    if (existing) throw new BadRequestException('A feature flag with this name already exists');

    const flag = await this.prisma.featureFlag.create({
      data: {
        name,
        description: dto.description || null,
        isEnabled: dto.isEnabled ?? false,
        allSchools: dto.allSchools ?? false,
        schoolIds: dto.schoolIds || [],
      },
    });

    await this.audit.log({
      userId,
      action: 'FEATURE_FLAG_CREATED',
      module: 'SETTINGS',
      resourceId: flag.id,
      metadata: { name: flag.name, isEnabled: flag.isEnabled, allSchools: flag.allSchools },
    });

    return flag;
  }

  async updateFeatureFlag(
    id: string,
    dto: {
      name?: string;
      description?: string;
      isEnabled?: boolean;
      allSchools?: boolean;
      schoolIds?: string[];
    },
    userId: string,
  ) {
    const existing = await this.prisma.featureFlag.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Feature flag not found');

    const flag = await this.prisma.featureFlag.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_') } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
        ...(dto.allSchools !== undefined ? { allSchools: dto.allSchools } : {}),
        ...(dto.schoolIds !== undefined ? { schoolIds: dto.schoolIds } : {}),
      },
    });

    await this.audit.log({
      userId,
      action: 'FEATURE_FLAG_UPDATED',
      module: 'SETTINGS',
      resourceId: flag.id,
      metadata: { name: flag.name, changedFields: Object.keys(dto) },
    });

    return flag;
  }

  async isFeatureEnabled(featureName: string, schoolId: string): Promise<boolean> {
    const feature = await this.prisma.featureFlag.findUnique({
      where: { name: featureName },
      include: {
        overrides: {
          where: { schoolId },
        },
      },
    });

    if (!feature) return false;

    // School specific override
    if (feature.overrides.length > 0) {
      return feature.overrides[0].isEnabled;
    }

    // Rollout logic (if schoolId is in schoolIds list)
    if (feature.schoolIds.includes(schoolId)) {
        return true;
    }

    // Global toggle
    return feature.isEnabled || feature.allSchools;
  }

  // --- Numbering System (Objective 39) ---

  async generateNextNumber(schoolId: string, entityType: string): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      let rule = await tx.numberingRule.findUnique({
        where: { schoolId_entityType: { schoolId, entityType } },
      });

      if (!rule) {
        // Create a default rule if not exists
        rule = await tx.numberingRule.create({
          data: {
            schoolId,
            entityType,
            prefix: entityType.substring(0, 3).toUpperCase(),
            padding: 6,
            currentValue: 0
          }
        });
      }

      const nextVal = rule.currentValue + 1;
      await tx.numberingRule.update({
        where: { id: rule.id },
        data: { currentValue: nextVal },
      });

      const year = new Date().getFullYear();
      const padded = nextVal.toString().padStart(rule.padding, '0');

      let result = '';
      if (rule.prefix) result += rule.prefix;
      if (rule.includeYear) result += `-${year}`;
      result += `-${padded}`;
      if (rule.suffix) result += rule.suffix;

      return result;
    });
  }

  async getNumberingRules(schoolId: string) {
    const rules = await this.prisma.numberingRule.findMany({
      where: { schoolId },
    });
    return rules.reduce((acc, r) => ({ ...acc, [r.entityType]: r }), {});
  }

  async setNumberingRule(schoolId: string, entityType: string, dto: any, userId: string) {
    const rule = await this.prisma.numberingRule.upsert({
      where: { schoolId_entityType: { schoolId, entityType } },
      update: dto,
      create: { ...dto, schoolId, entityType },
    });

    await this.audit.log({
      userId,
      schoolId,
      action: 'NUMBERING_RULE_UPDATED',
      module: 'SETTINGS',
      resourceId: entityType,
      metadata: dto,
    });

    return rule;
  }

  async toggleFeatureOverride(schoolId: string, featureName: string, isEnabled: boolean, userId: string) {
    await this.ensureDefaultFeatures();
    const feature = await this.prisma.featureFlag.findUnique({ where: { name: featureName } });
    if (!feature) throw new NotFoundException('Feature not found');

    const override = await this.prisma.featureFlagOverride.upsert({
      where: { featureFlagId_schoolId: { featureFlagId: feature.id, schoolId } },
      update: { isEnabled },
      create: { featureFlagId: feature.id, schoolId, isEnabled },
    });

    await this.audit.log({
      userId,
      schoolId,
      action: isEnabled ? 'FEATURE_ENABLED' : 'FEATURE_DISABLED',
      module: 'SETTINGS',
      resourceId: featureName,
    });

    return override;
  }

  private async clearPlatformCache(key: string) {
    // Platform defaults are cached under every school/user combination.
    await this.redis.delByPattern(`setting:*:*:${key}`);
  }

  private async clearSchoolCache(schoolId: string, key: string) {
    await this.redis.delByPattern(`setting:${schoolId}:*:${key}`);
  }
}
