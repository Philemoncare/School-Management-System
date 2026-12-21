import { IsString, IsOptional, IsNumber, IsArray, ValidateNested, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class ImportResultRowDto {
  @IsString()
  studentIdentifier: string;

  @IsString()
  subjectIdentifier: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  @Type(() => Number)
  percentage: number;

  @IsString()
  @IsOptional()
  grade?: string;

  @IsString()
  @IsOptional()
  remark?: string;
}

export class ValidateImportResultsDto {
  @IsString()
  academicYearId: string;

  @IsString()
  @IsOptional()
  termId?: string;

  @IsString()
  classId: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportResultRowDto)
  rows: ImportResultRowDto[];
}

export class ImportResultsDto extends ValidateImportResultsDto {}
