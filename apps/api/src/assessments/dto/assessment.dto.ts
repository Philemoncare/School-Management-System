import {
  IsNotEmpty,
  IsString,
  IsOptional,
  IsUUID,
  IsNumber,
  IsDate,
  IsEnum,
  IsBoolean,
  IsArray,
  Min,
  Max,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AssessmentStatus } from '@prisma/client';

export class CreateAssessmentComponentDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsNumber()
  @Min(1)
  maximumScore: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  weight?: number;

  @IsBoolean()
  @IsOptional()
  compulsory?: boolean;

  @IsNumber()
  @IsOptional()
  sequence?: number;
}

export class CreateAssessmentDto {
  @IsUUID()
  @IsNotEmpty()
  academicYearId: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsUUID()
  @IsNotEmpty()
  assessmentTypeId: string;

  @IsUUID()
  @IsOptional()
  assessmentStructureId?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateAssessmentComponentDto)
  @IsOptional()
  components?: CreateAssessmentComponentDto[];

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsUUID()
  @IsOptional()
  examPeriodId?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsUUID()
  @IsNotEmpty()
  classId: string;

  @IsUUID()
  @IsOptional()
  sectionId?: string;

  @IsUUID()
  @IsNotEmpty()
  subjectId: string;

  @IsNumber()
  @Min(1)
  totalMarks: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  weight?: number;

  @Type(() => Date)
  @IsDate()
  @IsOptional()
  startDate?: Date;

  @Type(() => Date)
  @IsDate()
  @IsOptional()
  endDate?: Date;

  @IsEnum(AssessmentStatus)
  @IsOptional()
  status?: AssessmentStatus;
}

/**
 * Status is deliberately absent: it must go through `PATCH /assessments/:id/status`
 * (or the submit/publish shortcuts) so the transition rules and the teacher
 * restrictions are always applied.
 */
export class UpdateAssessmentDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsNumber()
  @IsOptional()
  totalMarks?: number;

  @IsNumber()
  @IsOptional()
  weight?: number;
}
