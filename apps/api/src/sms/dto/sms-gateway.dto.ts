import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateSmsGatewayDto {
  /**
   * New Arkesel API key. An empty string clears the stored key and falls back
   * to the environment. The value is encrypted before it is stored and is never
   * echoed back by any endpoint.
   */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  apiKey?: string;

  /** Platform sender for messages that do not belong to a school. */
  @IsOptional()
  @IsString()
  @MaxLength(11)
  senderId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  baseUrl?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  lowBalanceThreshold?: number;
}

export class SetSmsGatewayEnabledDto {
  @IsBoolean()
  enabled!: boolean;

  /**
   * Required to disable. Disabling stops SMS for every school, so the API
   * refuses the change without this explicit acknowledgement.
   */
  @IsOptional()
  @IsBoolean()
  confirmDisable?: boolean;
}
