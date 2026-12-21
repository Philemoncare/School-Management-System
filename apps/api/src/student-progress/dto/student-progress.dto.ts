import { IsNotEmpty, IsString, IsOptional, IsUUID, IsIn, MaxLength } from 'class-validator';

const FEEDBACK_CATEGORIES = ['FEEDBACK', 'ACADEMIC', 'BEHAVIOUR', 'ATTENDANCE', 'ENCOURAGEMENT', 'CONCERN', 'GENERAL'];

export class CreateFeedbackDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  content: string;

  @IsString()
  @IsOptional()
  @IsIn(FEEDBACK_CATEGORIES)
  category?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsString()
  @IsOptional()
  @IsIn(['DRAFT', 'PUBLISHED'])
  status?: string;
}

export class UpdateFeedbackDto {
  @IsString()
  @IsOptional()
  @MaxLength(2000)
  content?: string;

  @IsString()
  @IsOptional()
  @IsIn(FEEDBACK_CATEGORIES)
  category?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;

  @IsString()
  @IsOptional()
  @IsIn(['DRAFT', 'PUBLISHED'])
  status?: string;
}

export class CreateAchievementDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  category?: string;

  @IsString()
  @IsOptional()
  achievedAt?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  certificateUrl?: string;
}

export class UpdateAchievementDto {
  @IsString()
  @IsOptional()
  @MaxLength(200)
  title?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  category?: string;

  @IsString()
  @IsOptional()
  achievedAt?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  certificateUrl?: string;
}

export class CreateResourceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  resourceType?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  url?: string;

  @IsUUID()
  @IsOptional()
  classId?: string;

  @IsUUID()
  @IsOptional()
  sectionId?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;
}

export class UpdateResourceDto {
  @IsString()
  @IsOptional()
  @MaxLength(200)
  title?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  resourceType?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  url?: string;

  @IsUUID()
  @IsOptional()
  classId?: string;

  @IsUUID()
  @IsOptional()
  sectionId?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;
}
