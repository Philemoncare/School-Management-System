import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class PerformanceQueryDto {
  @IsOptional()
  @IsUUID()
  academicYearId?: string;

  @IsOptional()
  @IsUUID()
  termId?: string;

  @IsOptional()
  @IsUUID()
  classId?: string;

  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @IsOptional()
  @IsUUID()
  subjectId?: string;
}

export class StudentPerformanceQueryDto {
  @IsOptional()
  @IsUUID()
  academicYearId?: string;

  @IsOptional()
  @IsUUID()
  termId?: string;
}

export class SharePerformanceDto {
  @IsUUID()
  studentId: string;

  @IsOptional()
  @IsUUID()
  academicYearId?: string;

  @IsOptional()
  @IsUUID()
  termId?: string;

  @IsIn(['DAILY', 'WEEKLY', 'MONTHLY', 'TERM'])
  period: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'TERM';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(['EMAIL', 'SMS', 'IN_APP'], { each: true })
  channels?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  expiresInDays?: number;
}

export class ListSharesQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsUUID()
  studentId?: string;
}

export class PerformanceReportScheduleDto {
  @IsBoolean()
  enabled: boolean;

  @IsIn(['DAILY', 'WEEKLY', 'MONTHLY', 'TERM'])
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'TERM';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @IsIn(['EMAIL', 'SMS'], { each: true })
  channels?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  expiresInDays?: number;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  classIds?: string[];
}
