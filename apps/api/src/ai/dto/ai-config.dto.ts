import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateAiProviderDto {
  @IsString()
  @IsNotEmpty()
  label!: string;

  @IsString()
  @Matches(/^(OPENAI_COMPATIBLE|ANTHROPIC|GEMINI|MOCK)$/, {
    message: 'kind must be OPENAI_COMPATIBLE, ANTHROPIC, GEMINI or MOCK',
  })
  kind!: string;

  @IsOptional()
  @IsString()
  baseUrl?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsObject()
  defaultHeaders?: Record<string, string>;

  @IsOptional()
  @IsObject()
  options?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  priority?: number;
}

export class UpdateAiProviderDto {
  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  kind?: string;

  @IsOptional()
  @IsString()
  baseUrl?: string | null;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsObject()
  defaultHeaders?: Record<string, string> | null;

  @IsOptional()
  @IsObject()
  options?: Record<string, unknown> | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  priority?: number;
}

export class UpsertAiModelDto {
  @IsString()
  @IsNotEmpty()
  providerConfigId!: string;

  @IsString()
  @IsNotEmpty()
  providerModelId!: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  contextWindow?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  maxOutputTokens?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  inputCostMicrosPer1k?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  outputCostMicrosPer1k?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsObject()
  capabilities?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpsertAiTaskRouteDto {
  @IsString()
  @IsNotEmpty()
  taskKey!: string;

  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  primaryModelId?: string | null;

  @IsOptional()
  @IsString()
  fallbackModelId?: string | null;

  @IsOptional()
  @IsString()
  requiredFeature?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  allowedRoles?: string[];

  @IsOptional()
  @Matches(/^(READ|DRAFT|WRITE|HIGH_RISK)$/)
  riskCeiling?: string;

  @IsOptional()
  @Type(() => Number)
  temperature?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  maxOutputTokens?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  timeoutMs?: number | null;

  @IsOptional()
  @IsObject()
  limits?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdateAiPlatformSettingsDto {
  @IsOptional()
  @IsBoolean()
  platformEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  defaultDailyRequestLimit?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  defaultMonthlyCostBudgetMicros?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(32)
  maxToolRounds?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1000)
  requestTimeoutMs?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  retentionDays?: number | null;

  @IsOptional()
  @IsObject()
  options?: Record<string, unknown> | null;
}

export class UpdateAiSchoolConfigDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedTaskKeys?: string[] | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedRoles?: string[] | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  dailyRequestLimit?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  monthlyRequestLimit?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  monthlyCostBudgetMicros?: number | null;

  @IsOptional()
  @IsObject()
  extraOptions?: Record<string, unknown> | null;
}
