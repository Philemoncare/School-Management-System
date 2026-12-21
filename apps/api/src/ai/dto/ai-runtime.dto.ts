import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class AiChatDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(8000)
  message!: string;

  @IsOptional()
  @IsString()
  conversationId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z][a-z0-9_.-]{1,63}$/)
  taskKey?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z][a-z0-9_.-]{1,63}$/)
  promptKey?: string;
}

export class CreateAiPromptVersionDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9_.-]{1,63}$/, {
    message: 'promptKey must be lowercase alphanumeric (dashes/dots/underscores allowed)',
  })
  promptKey!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @IsNotEmpty()
  systemPrompt!: string;

  @IsOptional()
  @IsString()
  userTemplate?: string;

  @IsOptional()
  @IsObject()
  outputSchema?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  variables?: Record<string, unknown>;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(500)
  @Max(200000)
  maxChars?: number;

  @IsOptional()
  @IsBoolean()
  activate?: boolean;
}

export class ActivateAiPromptVersionDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;
}
