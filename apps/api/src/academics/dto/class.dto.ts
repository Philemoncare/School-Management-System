import {
  IsNotEmpty,
  IsString,
  IsInt,
  IsBoolean,
  IsOptional,
  IsUUID,
  IsArray,
  IsEnum,
  IsNumber,
  Max,
  Min,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PromotionOutcome } from '@prisma/client';

export class CreateClassDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsInt()
  @IsOptional()
  level?: number;

  @IsString()
  @IsOptional()
  description?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class UpdateClassDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsInt()
  @IsOptional()
  level?: number;

  @IsString()
  @IsOptional()
  description?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class PromoteStudentDto {
  @IsUUID()
  @IsNotEmpty()
  studentId: string;

  @IsUUID()
  @IsNotEmpty()
  fromAcademicYearId: string;

  @IsUUID()
  @IsNotEmpty()
  toAcademicYearId: string;

  @IsUUID()
  @IsOptional()
  toClassId?: string;

  @IsUUID()
  @IsOptional()
  toSectionId?: string;

  @IsEnum(PromotionOutcome)
  @IsOptional()
  outcome?: PromotionOutcome;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  reason?: string;
}

export class BulkPromoteStudentEntryDto {
  @IsUUID()
  @IsNotEmpty()
  studentId: string;

  @IsUUID()
  @IsNotEmpty()
  fromAcademicYearId: string;

  @IsUUID()
  @IsNotEmpty()
  toAcademicYearId: string;

  @IsUUID()
  @IsOptional()
  toClassId?: string;

  @IsUUID()
  @IsOptional()
  toSectionId?: string;

  @IsEnum(PromotionOutcome)
  @IsOptional()
  outcome?: PromotionOutcome;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  reason?: string;
}

export class BulkPromoteDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BulkPromoteStudentEntryDto)
  students: BulkPromoteStudentEntryDto[];
}

export class UpdatePromotionPolicyDto {
  @IsString()
  @IsOptional()
  @MaxLength(120)
  name?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  description?: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  minimumAverage?: number | null;

  @IsBoolean()
  @IsOptional()
  requirePublishedReportCard?: boolean;

  @IsBoolean()
  @IsOptional()
  allowIncompleteRecords?: boolean;

  @IsBoolean()
  @IsOptional()
  allowNotPromotedOverride?: boolean;
}
