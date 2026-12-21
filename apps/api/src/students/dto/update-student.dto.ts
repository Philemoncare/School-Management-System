import {
  IsDate,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { StudentStatus } from '@prisma/client';

export class UpdateStudentDto {
  @IsString()
  @IsOptional()
  firstName?: string;

  @IsString()
  @IsOptional()
  middleName?: string;

  @IsString()
  @IsOptional()
  lastName?: string;

  @IsString()
  @IsOptional()
  admissionNumber?: string;

  @Type(() => Date)
  @IsDate()
  @IsOptional()
  admissionDate?: Date;

  @Type(() => Date)
  @IsDate()
  @IsOptional()
  dateOfBirth?: Date;

  @IsString()
  @IsOptional()
  gender?: string;

  // Official portrait for ID cards and report cards. Accepts an https URL or a
  // downscaled data URL produced by the web client; an empty string clears it.
  @IsString()
  @IsOptional()
  @MaxLength(2_000_000)
  photoUrl?: string;

  @IsString()
  @IsOptional()
  @MaxLength(64)
  photoAssetId?: string;

  @IsEnum(StudentStatus)
  @IsOptional()
  status?: StudentStatus;

  @IsUUID()
  @IsOptional()
  userId?: string;
}
