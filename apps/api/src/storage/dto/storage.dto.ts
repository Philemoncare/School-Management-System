import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class InitStorageUploadDto {
  @IsString()
  @MaxLength(60)
  purpose!: string;

  @IsString()
  @MaxLength(255)
  fileName!: string;

  @IsString()
  @MaxLength(120)
  mimeType!: string;

  @IsInt()
  @Min(1)
  sizeBytes!: number;

  @IsOptional()
  @IsString()
  replacesAssetId?: string;
}

export class CompleteStorageUploadDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  checksumSha256?: string;
}

export class StorageDownloadUrlDto {
  @IsOptional()
  @IsIn(['inline', 'attachment'])
  disposition?: 'inline' | 'attachment';

  @IsOptional()
  @IsString()
  variant?: string;
}

export class UpdateStorageAssetDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  originalFileName?: string;
}

export class ReplaceStorageAssetDto {
  @IsString()
  @MaxLength(255)
  fileName!: string;

  @IsString()
  @MaxLength(120)
  mimeType!: string;

  @IsInt()
  @Min(1)
  sizeBytes!: number;
}
