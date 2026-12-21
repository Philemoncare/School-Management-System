export type StorageProviderName = 'r2' | 's3' | 'local';

export interface StorageRuntimeConfig {
  provider: StorageProviderName;
  bucket: string;
  publicBucket: string | null;
  endpoint: string | null;
  region: string;
  accessKeyId: string | null;
  secretAccessKey: string | null;
  forcePathStyle: boolean;
  cdnBaseUrl: string | null;
  uploadUrlTtlSeconds: number;
  downloadUrlTtlSeconds: number;
  maxImageBytes: number;
  maxDocumentBytes: number;
  maxImageDimension: number;
  thumbnailSize: number;
  pendingUploadTtlMinutes: number;
  retirementGraceMinutes: number;
  localStorageDir: string;
  localApiBaseUrl: string;
  localSigningSecret: string;
  cleanupIntervalMs: number;
  cloudflareZoneId: string | null;
  cloudflareApiToken: string | null;
  requestMaxBytes: number;
}

export interface StorageUploadInitInput {
  purpose: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  replacesAssetId?: string | null;
}

export interface PresignedUpload {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface PresignedDownload {
  url: string;
  expiresAt: Date | null;
}
