import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';

export class InitiatePaymentDto {
  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @IsOptional()
  @IsUUID()
  planId?: string;

  @IsEmail()
  email: string;

  @IsString()
  @Matches(/^(\+?233|0)\d{9}$/, {
    message: 'Enter a valid Ghana Mobile Money number, for example 0241234567.',
  })
  momoNumber: string;

  @IsIn(['MTN', 'TELECEL', 'AT'])
  momoProvider: 'MTN' | 'TELECEL' | 'AT';
}

export class SimulatePaymentDto {
  @IsString()
  reference: string;

  @IsIn(['success', 'failed'])
  outcome: 'success' | 'failed';
}
