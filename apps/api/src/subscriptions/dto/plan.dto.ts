import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreatePlanDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsString()
  @IsOptional()
  description?: string;

  /** Legacy single-price shape. New callers send `pricing`. */
  @IsNumber()
  @Min(0)
  @IsOptional()
  price?: number;

  @IsString()
  @IsOptional()
  interval?: string = 'MONTHLY';

  @IsString()
  @IsOptional()
  status?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  trialDays?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  displayOrder?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  durationDays?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  studentCapacity?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  staffCapacity?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  gracePeriodDays?: number;

  @IsArray()
  @IsOptional()
  pricing?: Array<{
    amount: number;
    currency?: string;
    interval?: string;
    isActive?: boolean;
  }>;

  @IsOptional()
  features?: any;

  @IsOptional()
  metadata?: any;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class UpdatePlanDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  price?: number;

  @IsString()
  @IsOptional()
  status?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  trialDays?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  displayOrder?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  durationDays?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  studentCapacity?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  staffCapacity?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  gracePeriodDays?: number;

  @IsArray()
  @IsOptional()
  pricing?: Array<{
    amount: number;
    currency?: string;
    interval?: string;
    isActive?: boolean;
  }>;

  @IsOptional()
  features?: any;

  @IsOptional()
  metadata?: any;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
