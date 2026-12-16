import { IsEnum, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { StudentStatus } from '@prisma/client';
import { PaginationDto } from '../../common/dto/pagination.dto';

export const STUDENT_ENROLLMENT_FILTERS = ['ANY', 'ENROLLED', 'NOT_ENROLLED'] as const;
export type StudentEnrollmentFilter = (typeof STUDENT_ENROLLMENT_FILTERS)[number];

/**
 * Query parameters accepted by the student list and the CSV export.
 *
 * Everything stays optional so the existing `GET /students?page&limit&search`
 * contract keeps working unchanged.
 */
export class StudentFilterDto extends PaginationDto {
  /**
   * Redeclared with decorators on purpose: the global `ValidationPipe` runs
   * with `whitelist: true`, which strips any property that carries no
   * validation metadata. `PaginationDto.search` has none, so without this the
   * search box on the students screen would silently never filter anything.
   */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(StudentStatus)
  status?: StudentStatus;

  /** Only students with an active enrollment in this class. */
  @IsOptional()
  @IsUUID()
  classId?: string;

  /** Only students with an active enrollment in this academic year. */
  @IsOptional()
  @IsUUID()
  academicYearId?: string;

  @IsOptional()
  @IsIn(STUDENT_ENROLLMENT_FILTERS)
  enrollment?: StudentEnrollmentFilter;
}
