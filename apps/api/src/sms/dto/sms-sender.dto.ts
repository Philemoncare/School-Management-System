import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

const notBlank = (_: unknown, value: unknown) =>
  value !== undefined && value !== null && value !== '';

export class RequestSenderIdentityDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  brandName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(11)
  senderId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  emailFromName?: string;

  @ValidateIf(notBlank)
  @IsEmail({}, { message: 'Enter a valid email from-address' })
  emailFromAddress?: string;
}

export class ReviewSenderIdentityDto {
  @IsString()
  @IsIn(['APPROVE', 'REJECT', 'UPDATE'], {
    message: 'Action must be APPROVE, REJECT or UPDATE',
  })
  action: 'APPROVE' | 'REJECT' | 'UPDATE';

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(11)
  senderId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  brandName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  emailFromName?: string;

  @ValidateIf(notBlank)
  @IsEmail({}, { message: 'Enter a valid email from-address' })
  emailFromAddress?: string;
}
