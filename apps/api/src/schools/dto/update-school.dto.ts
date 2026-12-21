import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

// School status values (define locally since prisma enum may have different names)
export type SchoolStatus = 'ACTIVE' | 'SUSPENDED' | 'TRIAL' | 'EXPIRED' | 'MAINTENANCE';

export const BACKGROUND_POSITIONS = [
  'center',
  'top',
  'bottom',
  'left',
  'right',
  'top left',
  'top right',
  'bottom left',
  'bottom right',
] as const;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MAX_IMAGE_DATA_LENGTH = 2_500_000;

export class UpdateSchoolDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'School name cannot be empty.' })
  @MaxLength(160)
  name?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  logoAssetId?: string = undefined;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsString()
  @MaxLength(MAX_IMAGE_DATA_LENGTH, { message: 'That image is too large.' })
  logo?: string = undefined;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsEmail({}, { message: 'Enter a valid school email address.' })
  email?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  timezone?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  currency?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  signatureAssetId?: string = undefined;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsString()
  @MaxLength(MAX_IMAGE_DATA_LENGTH, { message: 'That image is too large.' })
  signatureUrl?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  principalName?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  motto?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  stampAssetId?: string = undefined;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsString()
  @MaxLength(MAX_IMAGE_DATA_LENGTH, { message: 'That image is too large.' })
  stampUrl?: string = undefined;

  @IsOptional()
  @IsString()
  @Matches(TIME_PATTERN, { message: 'Attendance start time must be a 24-hour clock value, e.g. 07:30.' })
  attendanceStartTime?: string = undefined;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Late grace minutes must be a whole number between 0 and 180.' })
  @Min(0)
  @Max(180)
  attendanceLateGraceMinutes?: number = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  backgroundAssetId?: string = undefined;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsString({ message: 'The dashboard background must be an image.' })
  @MaxLength(MAX_IMAGE_DATA_LENGTH, { message: 'The dashboard background image is too large. Choose a smaller photo.' })
  @Matches(
    /^(data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+|https?:\/\/\S+)$/i,
    { message: 'The dashboard background must be a PNG, JPG or WebP image.' },
  )
  backgroundImage?: string = undefined;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsString()
  @IsIn(BACKGROUND_POSITIONS, { message: 'Choose a valid background position.' })
  backgroundPosition?: string = undefined;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Background overlay must be a whole number between 0 and 100.' })
  @Min(0)
  @Max(100)
  backgroundOverlay?: number = undefined;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsString()
  @Matches(HEX_PATTERN, { message: 'Brand colours must be six-digit hex values, e.g. #174d3c.' })
  primaryColor?: string = undefined;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsString()
  @Matches(HEX_PATTERN, { message: 'Brand colours must be six-digit hex values, e.g. #174d3c.' })
  secondaryColor?: string = undefined;
}

export class UpdateSchoolsMeDto extends UpdateSchoolDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  schoolType?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  schoolCategory?: string = undefined;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  headteacherName?: string = undefined;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsString()
  @Matches(/^https?:\/\/\S+$/i, { message: 'Website must start with http:// or https://.' })
  @MaxLength(300)
  website?: string = undefined;
}

export class UpdateSchoolStatusDto {
  @IsString()
  status: string = 'ACTIVE';

  @IsString()
  @IsNotEmpty()
  reason: string = '';
}
