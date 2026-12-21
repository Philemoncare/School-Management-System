import { IsString, IsOptional, IsInt, IsDateString, Min, Max } from 'class-validator';

export class CreateLessonNoteDto {
  @IsString()
  teacherId: string;

  @IsString()
  subjectId: string;

  @IsString()
  classId: string;

  @IsString()
  academicYearId: string;

  @IsString()
  @IsOptional()
  termId?: string;

  @IsInt()
  @Min(1)
  @Max(52)
  weekNumber: number;

  @IsDateString()
  date: string;

  @IsString()
  topic: string;

  @IsString()
  @IsOptional()
  objectives?: string;

  @IsString()
  @IsOptional()
  content?: string;

  @IsString()
  @IsOptional()
  materials?: string;

  @IsString()
  @IsOptional()
  activities?: string;

  @IsString()
  @IsOptional()
  assessment?: string;

  @IsString()
  @IsOptional()
  homework?: string;

  @IsString()
  @IsOptional()
  remarks?: string;
}

export class UpdateLessonNoteDto {
  @IsString()
  @IsOptional()
  topic?: string;

  @IsString()
  @IsOptional()
  objectives?: string;

  @IsString()
  @IsOptional()
  content?: string;

  @IsString()
  @IsOptional()
  materials?: string;

  @IsString()
  @IsOptional()
  activities?: string;

  @IsString()
  @IsOptional()
  assessment?: string;

  @IsString()
  @IsOptional()
  homework?: string;

  @IsString()
  @IsOptional()
  remarks?: string;

  @IsInt()
  @Min(1)
  @Max(52)
  @IsOptional()
  weekNumber?: number;

  @IsDateString()
  @IsOptional()
  date?: string;
}
