import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsUUID,
  IsEnum,
  IsObject,
  IsArray,
  IsBoolean,
  IsInt,
  Min,
  Max,
  Matches,
  ValidateNested,
  IsEmail,
} from 'class-validator';
import { ReportCategory, ReportVisibility, ReportStatus, ExportFormat, ScheduleFrequency, RecipientType } from '@prisma/client';
import { Type } from 'class-transformer';

export class CreateReportDefinitionDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsEnum(ReportCategory)
  category: ReportCategory;

  @IsEnum(ReportVisibility)
  @IsOptional()
  visibility?: ReportVisibility;

  @IsString()
  @IsOptional()
  requiredPermission?: string;

  @IsUUID()
  @IsOptional()
  datasetId?: string;

  @IsObject()
  config: any;
}

export class UpdateReportDefinitionDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsEnum(ReportStatus)
  @IsOptional()
  status?: ReportStatus;

  @IsObject()
  @IsOptional()
  config?: any;

  @IsString()
  @IsOptional()
  changeDescription?: string;
}

export class CreateReportDatasetDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsEnum(ReportCategory)
  category: ReportCategory;

  @IsString()
  @IsNotEmpty()
  baseModel: string;
}

export class CreateReportFieldDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsString()
  @IsNotEmpty()
  dataType: string;

  @IsBoolean()
  @IsOptional()
  isSensitive?: boolean;

  @IsString()
  @IsOptional()
  requiredPermission?: string;
}

export class ExecuteReportDto {
  @IsObject()
  @IsOptional()
  parameters?: any;

  @IsEnum(ExportFormat)
  @IsOptional()
  format?: ExportFormat;
}

export class CreateReportScheduleDto {
  @IsUUID()
  @IsNotEmpty()
  reportDefinitionId: string;

  @IsEnum(ScheduleFrequency)
  frequency: ScheduleFrequency;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'time must use 24-hour HH:mm format' })
  time: string;

  @IsInt()
  @Min(0)
  @Max(6)
  @IsOptional()
  dayOfWeek?: number;

  @IsInt()
  @Min(1)
  @Max(28)
  @IsOptional()
  dayOfMonth?: number;

  @IsString()
  @Matches(/^[A-Za-z0-9_+\-\/]{1,64}$/, { message: 'timezone must be a valid IANA timezone identifier' })
  @IsOptional()
  timezone?: string;

  @IsObject()
  @IsOptional()
  parameters?: any;

  @IsEnum(ExportFormat)
  @IsOptional()
  format?: ExportFormat;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateRecipientDto)
  recipients: CreateRecipientDto[];
}

export class CreateRecipientDto {
  @IsEnum(RecipientType)
  recipientType: RecipientType;

  @IsOptional()
  @IsString()
  recipientId?: string;

  @IsOptional()
  @IsEmail()
  email?: string;
}
