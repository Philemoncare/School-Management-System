import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateGradeBandDto {
  @IsNumber()
  @Min(0)
  @Max(100)
  minimumPercentage: number = 0;

  @IsNumber()
  @Min(0)
  @Max(100)
  maximumPercentage: number = 100;

  @IsString()
  @IsNotEmpty()
  grade: string = '';

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(10)
  gradePoint?: number;

  @IsString()
  @IsOptional()
  remark?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  classification?: string;

  @IsBoolean()
  @IsOptional()
  isPass?: boolean;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(1000)
  sequence?: number;
}

export class CreateGradingScaleDto {
  @IsString()
  @IsNotEmpty()
  name: string = '';

  @IsString()
  @IsNotEmpty()
  code: string = '';

  @IsString()
  @IsOptional()
  description?: string;

  @IsUUID()
  @IsOptional()
  policyId?: string;

  @IsString()
  @IsOptional()
  educationLevel?: string;

  @IsString()
  @IsOptional()
  programme?: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsBoolean()
  @IsOptional()
  status?: boolean;

  @IsArray()
  @Type(() => CreateGradeBandDto)
  gradeBands: CreateGradeBandDto[] = [];
}

export class UpdateGradingScaleDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsUUID()
  @IsOptional()
  policyId?: string;

  @IsString()
  @IsOptional()
  educationLevel?: string;

  @IsString()
  @IsOptional()
  programme?: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsBoolean()
  @IsOptional()
  status?: boolean;

  @IsArray()
  @IsOptional()
  @Type(() => CreateGradeBandDto)
  gradeBands?: CreateGradeBandDto[];
}

export class CreateGradingPolicyDto {
  @IsString()
  @IsNotEmpty()
  name: string = '';

  @IsString()
  @IsOptional()
  description?: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsBoolean()
  @IsOptional()
  status?: boolean;

  @IsString()
  @IsOptional()
  framework?: string;

  @IsString()
  @IsOptional()
  presetCode?: string;

  @IsString()
  @IsOptional()
  educationLevel?: string;

  @IsString()
  @IsOptional()
  programme?: string;

  @IsUUID()
  @IsOptional()
  classId?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsObject()
  @IsOptional()
  calculationRules?: Record<string, any>;
}

export class UpdateGradingPolicyDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsBoolean()
  @IsOptional()
  status?: boolean;

  @IsString()
  @IsOptional()
  framework?: string;

  @IsString()
  @IsOptional()
  presetCode?: string;

  @IsString()
  @IsOptional()
  educationLevel?: string;

  @IsString()
  @IsOptional()
  programme?: string;

  @IsUUID()
  @IsOptional()
  classId?: string | null;

  @IsUUID()
  @IsOptional()
  subjectId?: string | null;

  @IsUUID()
  @IsOptional()
  academicYearId?: string | null;

  @IsUUID()
  @IsOptional()
  termId?: string | null;

  @IsObject()
  @IsOptional()
  calculationRules?: Record<string, any> | null;
}

export class PreviewGradingPolicyDto {
  @IsArray()
  @IsOptional()
  percentages?: number[];

  @IsString()
  @IsOptional()
  scaleCode?: string;
}

export class UpdateGradePointConfigDto {
  @IsArray()
  @IsOptional()
  gradePoints?: Array<{ grade: string; gradePoint: number | null }>;

  @IsObject()
  @IsOptional()
  gpa?: Record<string, any>;

  @IsBoolean()
  @IsOptional()
  enabled?: boolean;
}

export class ApplyGradingPresetDto {
  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  educationLevel?: string;

  @IsString()
  @IsOptional()
  programme?: string;

  @IsUUID()
  @IsOptional()
  classId?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsBoolean()
  @IsOptional()
  makeDefaultScale?: boolean;
}

export class UpdatePresetDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  framework?: string;

  @IsArray()
  @IsOptional()
  gradeBands?: any[];

  @IsObject()
  @IsOptional()
  calculationRules?: Record<string, any>;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class PreviewPresetBandDto {
  @IsString()
  @IsOptional()
  educationLevel?: string;

  @IsNumber()
  @IsOptional()
  percentage?: number;
}

export class GradeBandConfigDto {
  @IsString()
  @IsIn(['PRIMARY', 'JHS', 'SHS', 'TVET', 'TERTIARY', 'BASIC'])
  @IsOptional()
  educationLevel?: string;
}

export class CreateAssessmentStructureDto {
  @IsString()
  @IsNotEmpty()
  name: string = '';

  @IsString()
  @IsNotEmpty()
  code: string = '';

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  educationLevel?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsUUID()
  @IsOptional()
  classId?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsArray()
  components: any[] = [];
}

export class UpdateAssessmentStructureDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  educationLevel?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsUUID()
  @IsOptional()
  classId?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsArray()
  @IsOptional()
  components?: any[];
}
