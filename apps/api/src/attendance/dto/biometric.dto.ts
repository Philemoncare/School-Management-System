import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { BiometricDeviceStatus } from '@prisma/client';

const SERIAL_PATTERN = /^[A-Za-z0-9._-]+$/;
const USER_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

export class CreateBiometricDeviceDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  /** Serial number printed on the device and sent by ADMS as `SN`. */
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  @Matches(SERIAL_PATTERN, {
    message: 'Serial numbers can only contain letters, numbers, dots, dashes and underscores.',
  })
  serialNumber: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  model?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  /**
   * Per-device override for how many minutes after the school start time a
   * scan is still counted as present. Omit to use the school-wide setting.
   */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(180)
  lateAfterMinutes?: number;

  /** Allows ZKTeco ADMS push from this registered serial number. */
  @IsOptional()
  @IsBoolean()
  admsEnabled?: boolean;
}

export class UpdateBiometricDeviceDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  model?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(180)
  lateAfterMinutes?: number;

  @IsOptional()
  @IsBoolean()
  admsEnabled?: boolean;

  @IsOptional()
  @IsEnum(BiometricDeviceStatus)
  status?: BiometricDeviceStatus;
}

export class EnrollBiometricStudentDto {
  @IsString()
  @MinLength(1)
  studentId: string;

  /**
   * PIN stored on the device. Defaults to the student number so the same code
   * works on manual entry and fingerprint terminals.
   */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  @Matches(USER_ID_PATTERN, {
    message: 'Device user IDs can only contain letters, numbers, dots, dashes and underscores.',
  })
  deviceUserId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  fingerprintCount?: number;

  /** Guardian/student consent captured before linking the device PIN. */
  @IsBoolean()
  consentConfirmed: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  consentReference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  consentConfirmedBy?: string;

  /** Optional explicit retention end date; defaults to the school policy. */
  @IsOptional()
  @IsString()
  retentionUntil?: string;
}

export class FinalizeAttendanceDayDto {
  /** School-local date (`YYYY-MM-DD`). Defaults to today in the school timezone. */
  @IsOptional()
  @IsString()
  date?: string;

  @IsOptional()
  @IsString()
  classId?: string;

  @IsOptional()
  @IsString()
  sectionId?: string;

  @IsOptional()
  @IsString()
  academicYearId?: string;
}
