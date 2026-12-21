import { IsString, IsNotEmpty, IsOptional, IsUUID, IsDate, IsEnum, IsArray, IsNumber, IsBoolean, IsIn, Min } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { StaffStatus, StaffAttendanceStatus, LeaveRequestStatus, OnboardingStatus, VerificationStatus, DepartmentType } from '@prisma/client';

export class CreateDepartmentDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsEnum(DepartmentType)
  @IsOptional()
  type?: DepartmentType;

  @IsUUID()
  @IsOptional()
  headStaffId?: string;

  @IsUUID()
  @IsOptional()
  headTeacherId?: string;
}

export class CreatePositionDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsUUID()
  @IsOptional()
  departmentId?: string;
}

export class UpdateDepartmentDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsEnum(DepartmentType)
  @IsOptional()
  type?: DepartmentType;

  @IsUUID()
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  headStaffId?: string | null;

  @IsUUID()
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  headTeacherId?: string | null;
}

export class UpdateDepartmentStatusDto {
  @IsBoolean()
  isActive: boolean;
}

export class DepartmentMemberDto {
  @IsString()
  @IsIn(['TEACHER', 'STAFF'])
  memberType: 'TEACHER' | 'STAFF';

  @IsUUID()
  memberId: string;
}

export class DepartmentAssignmentsDto {
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  subjectIds?: string[];

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  classIds?: string[];
}

export class UpdatePositionDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  description?: string;

  /** Empty string or null clears the department. */
  @IsUUID()
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  departmentId?: string | null;
}

export class CreateEmploymentRecordDto {
  @IsUUID()
  @IsOptional()
  staffId?: string;

  @IsUUID()
  @IsOptional()
  teacherId?: string;

  @IsString()
  @IsNotEmpty()
  employmentType: string;

  @IsUUID()
  @IsOptional()
  positionId?: string;

  @IsUUID()
  @IsOptional()
  departmentId?: string;

  @IsDate()
  @Type(() => Date)
  dateJoined: Date;

  @IsDate()
  @IsOptional()
  @Type(() => Date)
  probationEnd?: Date;

  @IsEnum(StaffStatus)
  @IsOptional()
  status?: StaffStatus;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class CreateLeaveTypeDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsNumber()
  @Min(0)
  allowanceDays: number;

  @IsString()
  @IsOptional()
  accrualMethod?: string;

  @IsBoolean()
  @IsOptional()
  requiresDocuments?: boolean;
}

export class CreateLeaveRequestDto {
  @IsUUID()
  @IsNotEmpty()
  leaveTypeId: string;

  @IsDate()
  @Type(() => Date)
  startDate: Date;

  @IsDate()
  @Type(() => Date)
  endDate: Date;

  @IsString()
  @IsNotEmpty()
  reason: string;

  @IsUUID()
  @IsOptional()
  staffId?: string;

  @IsUUID()
  @IsOptional()
  teacherId?: string;
}

export class MarkStaffAttendanceDto {
  @IsDate()
  @Type(() => Date)
  date: Date;

  @IsEnum(StaffAttendanceStatus)
  status: StaffAttendanceStatus;

  @IsDate()
  @IsOptional()
  @Type(() => Date)
  checkIn?: Date;

  @IsDate()
  @IsOptional()
  @Type(() => Date)
  checkOut?: Date;

  @IsUUID()
  @IsOptional()
  staffId?: string;

  @IsUUID()
  @IsOptional()
  teacherId?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class CreateStaffDocumentDto {
  @IsString()
  @IsNotEmpty()
  documentType: string;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsOptional()
  fileUrl?: string;

  @IsString()
  @IsOptional()
  storageKey?: string;

  @IsString()
  @IsOptional()
  fileAssetId?: string;

  @IsDate()
  @IsOptional()
  @Type(() => Date)
  expiryDate?: Date;

  @IsUUID()
  @IsOptional()
  staffId?: string;

  @IsUUID()
  @IsOptional()
  teacherId?: string;
}
