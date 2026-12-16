import { IsNotEmpty, IsString, IsOptional, IsBoolean, IsEnum } from 'class-validator';
import { AssessmentCategory } from '@prisma/client';

export class CreateAssessmentTypeDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsEnum(AssessmentCategory)
  @IsOptional()
  category?: AssessmentCategory;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class UpdateAssessmentTypeDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsEnum(AssessmentCategory)
  @IsOptional()
  category?: AssessmentCategory;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
