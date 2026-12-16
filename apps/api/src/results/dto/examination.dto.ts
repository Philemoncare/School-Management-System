import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsUUID,
  IsDate,
  IsBoolean,
  IsEnum,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ExamAttendanceStatus, ExamPeriodStatus, ExamSessionStatus } from '@prisma/client';

export class CreateExamPeriodDto {
  @IsUUID()
  @IsNotEmpty()
  academicYearId: string = '';

  @IsUUID()
  @IsOptional()
  termId?: string = undefined;

  @IsString()
  @IsNotEmpty()
  name: string = '';

  @IsString()
  @IsNotEmpty()
  code: string = '';

  @IsString()
  @IsOptional()
  description?: string = undefined;

  @IsDate()
  @Type(() => Date)
  startDate: Date;

  @IsDate()
  @Type(() => Date)
  endDate: Date;

  @IsEnum(ExamPeriodStatus)
  @IsOptional()
  status?: ExamPeriodStatus = undefined;

  @IsBoolean()
  @IsOptional()
  isPublished?: boolean = undefined;
}

export class UpdateExamPeriodDto {
  @IsUUID()
  @IsOptional()
  academicYearId?: string = undefined;

  /** `null` clears the term link. */
  @IsUUID()
  @IsOptional()
  termId?: string | null = undefined;

  @IsString()
  @IsOptional()
  name?: string = undefined;

  @IsString()
  @IsOptional()
  code?: string = undefined;

  /** `null` clears the description. */
  @IsString()
  @IsOptional()
  description?: string | null = undefined;

  @IsDate()
  @Type(() => Date)
  @IsOptional()
  startDate?: Date = undefined;

  @IsDate()
  @Type(() => Date)
  @IsOptional()
  endDate?: Date = undefined;

  @IsEnum(ExamPeriodStatus)
  @IsOptional()
  status?: ExamPeriodStatus = undefined;

  @IsBoolean()
  @IsOptional()
  isPublished?: boolean = undefined;
}

/**
 * Body for `POST /results/exam-periods/:id/sessions`. The period itself comes
 * from the route, so the body never carries a tenant-controlled period id.
 */
export class CreateExamSessionDto {
  @IsUUID()
  @IsNotEmpty()
  subjectId: string = '';

  @IsUUID()
  @IsNotEmpty()
  classId: string = '';

  @IsUUID()
  @IsOptional()
  sectionId?: string = undefined;

  @IsDate()
  @Type(() => Date)
  date: Date;

  /** 24-hour `HH:MM`. */
  @IsString()
  @IsNotEmpty()
  startTime: string = '';

  /** 24-hour `HH:MM`. */
  @IsString()
  @IsNotEmpty()
  endTime: string = '';

  @IsUUID()
  @IsOptional()
  roomId?: string = undefined;

  /** Id of the `User` who invigilates, i.e. a teacher's `userId`. */
  @IsUUID()
  @IsOptional()
  invigilatorId?: string = undefined;

  @IsString()
  @IsOptional()
  instructions?: string = undefined;

  @IsEnum(ExamSessionStatus)
  @IsOptional()
  status?: ExamSessionStatus = undefined;
}

export class UpdateExamSessionDto {
  @IsUUID()
  @IsOptional()
  subjectId?: string = undefined;

  @IsUUID()
  @IsOptional()
  classId?: string = undefined;

  /** `null` clears the section link. */
  @IsUUID()
  @IsOptional()
  sectionId?: string | null = undefined;

  @IsDate()
  @Type(() => Date)
  @IsOptional()
  date?: Date = undefined;

  @IsString()
  @IsOptional()
  startTime?: string = undefined;

  @IsString()
  @IsOptional()
  endTime?: string = undefined;

  /** `null` clears the room. */
  @IsUUID()
  @IsOptional()
  roomId?: string | null = undefined;

  /** `null` clears the invigilator. */
  @IsUUID()
  @IsOptional()
  invigilatorId?: string | null = undefined;

  /** `null` clears the instructions. */
  @IsString()
  @IsOptional()
  instructions?: string | null = undefined;

  @IsEnum(ExamSessionStatus)
  @IsOptional()
  status?: ExamSessionStatus = undefined;
}

export class MarkExamAttendanceDto {
  @IsUUID()
  @IsNotEmpty()
  studentId: string = '';

  @IsEnum(ExamAttendanceStatus)
  @IsNotEmpty()
  status: ExamAttendanceStatus = ExamAttendanceStatus.PRESENT;

  @IsString()
  @IsOptional()
  remarks?: string = undefined;
}
