import { IsNotEmpty, IsString, IsOptional, IsUUID, IsNumber, IsDate, IsEnum, Min, IsArray, ArrayNotEmpty } from 'class-validator';
import { Type } from 'class-transformer';
import { AdjustmentType } from '@prisma/client';

export class BulkBillingDto {
  @IsUUID()
  @IsNotEmpty()
  academicYearId: string;

  @IsUUID()
  @IsNotEmpty()
  termId: string;

  @IsUUID()
  @IsOptional()
  classId?: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true })
  feeStructureIds: string[];

  @Type(() => Date)
  @IsDate()
  @IsNotEmpty()
  dueDate: Date;
}

export class ProcessRefundDto {
  @IsUUID()
  @IsNotEmpty()
  paymentId: string;

  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsString()
  @IsNotEmpty()
  reason: string;
}

export class CreateAdjustmentDto {
  @IsUUID()
  @IsNotEmpty()
  studentId: string;

  @IsUUID()
  @IsOptional()
  invoiceId?: string;

  @IsEnum(AdjustmentType)
  @IsNotEmpty()
  type: AdjustmentType;

  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsString()
  @IsOptional()
  currency?: string;

  @IsString()
  @IsNotEmpty()
  reason: string;
}
