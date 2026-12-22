import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

export const DOCUMENT_SOURCE_KINDS = ['UPLOAD', 'TEXT'] as const;
export const DOCUMENT_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;

export class CreateTeachingDocumentDto {
  @IsString()
  @Length(1, 200)
  title: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsIn(DOCUMENT_SOURCE_KINDS)
  sourceKind: (typeof DOCUMENT_SOURCE_KINDS)[number];

  /** Required when sourceKind = TEXT. */
  @IsOptional()
  @IsString()
  @Length(1, 500000)
  text?: string;

  /** Required when sourceKind = UPLOAD (a READY asset uploaded for this purpose). */
  @IsOptional()
  @IsString()
  fileAssetId?: string;

  @IsOptional()
  @IsString()
  subjectId?: string;

  @IsOptional()
  @IsString()
  classId?: string;

  @IsOptional()
  @IsString()
  academicYearId?: string;

  @IsOptional()
  @IsString()
  termId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  topicIds?: string[];

  /** Ask the central AI gateway for a summary; skipped gracefully when AI is off. */
  @IsOptional()
  @IsBoolean()
  enrichWithAi?: boolean;
}

export class UpdateTeachingDocumentDto {
  @IsOptional()
  @IsString()
  @Length(1, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsString()
  subjectId?: string | null;

  @IsOptional()
  @IsString()
  classId?: string | null;

  @IsOptional()
  @IsString()
  academicYearId?: string | null;

  @IsOptional()
  @IsString()
  termId?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  topicIds?: string[];
}

export class ListTeachingDocumentsDto {
  @IsOptional()
  @IsString()
  @Length(1, 120)
  search?: string;

  @IsOptional()
  @IsString()
  subjectId?: string;

  @IsOptional()
  @IsString()
  classId?: string;

  @IsOptional()
  @IsString()
  academicYearId?: string;

  @IsOptional()
  @IsString()
  termId?: string;

  @IsOptional()
  @IsString()
  topicId?: string;

  @IsOptional()
  @IsIn([...DOCUMENT_STATUSES, 'ALL'])
  status?: (typeof DOCUMENT_STATUSES)[number] | 'ALL';

  @IsOptional()
  @IsIn(DOCUMENT_SOURCE_KINDS)
  sourceKind?: (typeof DOCUMENT_SOURCE_KINDS)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class CreateTeachingTopicDto {
  @IsString()
  @Length(1, 120)
  name: string;

  @IsString()
  subjectId: string;

  @IsOptional()
  @IsString()
  parentId?: string;
}

export class UpdateTeachingTopicDto {
  @IsOptional()
  @IsString()
  @Length(1, 120)
  name?: string;
}

export class LinkTopicsDto {
  @IsArray()
  @IsString({ each: true })
  topicIds: string[];
}
