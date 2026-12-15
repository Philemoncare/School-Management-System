import { IsEmail, IsNotEmpty, IsOptional, IsString, IsUUID, IsBoolean, MaxLength } from 'class-validator';

export class CreateGuardianDto {
  @IsString()
  @IsNotEmpty()
  firstName: string;

  @IsString()
  @IsNotEmpty()
  lastName: string;

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  phone: string;

  @IsString()
  @IsOptional()
  address?: string;

  @IsUUID()
  @IsOptional()
  userId?: string;

  @IsBoolean()
  @IsOptional()
  smsAlertsEnabled?: boolean;

  @IsBoolean()
  @IsOptional()
  emailAlertsEnabled?: boolean;

  @IsBoolean()
  @IsOptional()
  inAppAlertsEnabled?: boolean;

  @IsString()
  @IsOptional()
  preferredLanguage?: string;
}

export class LinkGuardianDto {
  @IsUUID()
  @IsNotEmpty()
  guardianId: string;

  @IsString()
  @IsNotEmpty()
  relation: string;

  @IsBoolean()
  @IsOptional()
  isPrimary?: boolean;
}

export class UpdateLinkGuardianDto {
  @IsString()
  @IsOptional()
  relation?: string;

  @IsBoolean()
  @IsOptional()
  isPrimary?: boolean;
}
