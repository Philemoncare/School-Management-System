import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  StorageProviderName,
  StorageRuntimeConfig,
} from './storage.types';

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function boolEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

function trimSlash(value: string | null | undefined): string | null {
  const trimmed = (value || '').trim();
  return trimmed ? trimmed.replace(/\/+$/, '') : null;
}

function resolveProvider(): StorageProviderName {
  const configured = (process.env.STORAGE_PROVIDER || '').trim().toLowerCase();
  if (configured === 'r2' || configured === 's3' || configured === 'local') {
    return configured;
  }
  if (process.env.R2_ACCESS_KEY_ID || process.env.R2_ACCOUNT_ID) return 'r2';
  if (configured === '') return 'local';
  return 'local';
}

export function loadStorageConfig(): StorageRuntimeConfig {
  const provider = resolveProvider();
  const isR2 = provider === 'r2';
  const isS3 = provider === 's3' || isR2;
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const endpoint = isR2
    ? trimSlash(process.env.R2_ENDPOINT) ||
      (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : null)
    : isS3
      ? trimSlash(process.env.S3_ENDPOINT || process.env.STORAGE_ENDPOINT)
      : null;

  const accessKeyId = isR2
    ? process.env.R2_ACCESS_KEY_ID || null
    : isS3
      ? process.env.S3_ACCESS_KEY_ID || process.env.STORAGE_ACCESS_KEY || null
      : null;

  const secretAccessKey = isR2
    ? process.env.R2_SECRET_ACCESS_KEY || null
    : isS3
      ? process.env.S3_SECRET_ACCESS_KEY || process.env.STORAGE_SECRET_KEY || null
      : null;

  const bucket = isR2
    ? process.env.R2_BUCKET || process.env.STORAGE_BUCKET || ''
    : isS3
      ? process.env.S3_BUCKET || process.env.STORAGE_BUCKET || ''
      : 'schoolma-local';

  const publicBucketRaw = isR2
    ? process.env.R2_PUBLIC_BUCKET || ''
    : isS3
      ? process.env.S3_PUBLIC_BUCKET || ''
      : '';
  const publicBucket = publicBucketRaw.trim() || null;
  const cdnBaseUrl = trimSlash(
    process.env.R2_CDN_BASE_URL || process.env.CDN_BASE_URL,
  );

  const jwtSecret = process.env.JWT_SECRET || 'development-only-insecure-secret';
  const localSigningSecret =
    process.env.STORAGE_LOCAL_SIGNING_SECRET ||
    createHash('sha256')
      .update(`${jwtSecret}:schoolma-local-storage`)
      .digest('hex');

  return {
    provider,
    bucket: bucket.trim(),
    publicBucket,
    endpoint,
    region: isR2 ? 'auto' : process.env.S3_REGION || process.env.STORAGE_REGION || 'us-east-1',
    accessKeyId,
    secretAccessKey,
    forcePathStyle: boolEnv('STORAGE_FORCE_PATH_STYLE', provider === 's3'),
    cdnBaseUrl,
    uploadUrlTtlSeconds: Math.min(3600, intEnv('STORAGE_UPLOAD_URL_TTL_SECONDS', 600)),
    downloadUrlTtlSeconds: Math.min(3600, intEnv('STORAGE_DOWNLOAD_URL_TTL_SECONDS', 900)),
    maxImageBytes: intEnv('STORAGE_MAX_IMAGE_BYTES', 8 * 1024 * 1024),
    maxDocumentBytes: intEnv('STORAGE_MAX_DOCUMENT_BYTES', 15 * 1024 * 1024),
    maxImageDimension: intEnv('STORAGE_IMAGE_MAX_DIMENSION', 2048),
    thumbnailSize: intEnv('STORAGE_THUMBNAIL_SIZE', 320),
    pendingUploadTtlMinutes: intEnv('STORAGE_PENDING_UPLOAD_TTL_MINUTES', 30),
    retirementGraceMinutes: intEnv('STORAGE_RETIREMENT_GRACE_MINUTES', 24 * 60),
    localStorageDir: process.env.STORAGE_LOCAL_DIR || '.storage-local',
    localApiBaseUrl: trimSlash(process.env.API_PUBLIC_URL || '/api/v1') || '/api/v1',
    localSigningSecret,
    cleanupIntervalMs: intEnv('STORAGE_CLEANUP_INTERVAL_MS', 15 * 60 * 1000),
    cloudflareZoneId: process.env.CLOUDFLARE_ZONE_ID || null,
    cloudflareApiToken: process.env.CLOUDFLARE_API_TOKEN || null,
    requestMaxBytes: intEnv('STORAGE_MAX_UPLOAD_BYTES', 20 * 1024 * 1024),
  };
}

@Injectable()
export class StorageConfigService implements OnModuleInit {
  private readonly logger = new Logger(StorageConfigService.name);
  readonly config: StorageRuntimeConfig = loadStorageConfig();

  onModuleInit() {
    const c = this.config;
    if (c.provider === 'r2' || c.provider === 's3') {
      const missing: string[] = [];
      if (!c.bucket) missing.push(c.provider === 'r2' ? 'R2_BUCKET' : 'S3_BUCKET');
      if (!c.endpoint) missing.push(c.provider === 'r2' ? 'R2_ACCOUNT_ID or R2_ENDPOINT' : 'S3_ENDPOINT');
      if (!c.accessKeyId || !c.secretAccessKey) {
        missing.push(c.provider === 'r2' ? 'R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY' : 'S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY');
      }
      if (missing.length) {
        const message = `Object storage provider "${c.provider}" is missing configuration: ${missing.join(', ')}`;
        if (process.env.NODE_ENV === 'production' && process.env.STORAGE_ALLOW_LOCAL_IN_PRODUCTION !== 'true') {
          throw new Error(message);
        }
        this.logger.warn(`${message}. Falling back to local storage in non-production.`);
        this.config.provider = 'local';
        this.config.bucket = 'schoolma-local';
        this.config.publicBucket = null;
        this.config.endpoint = null;
        this.config.accessKeyId = null;
        this.config.secretAccessKey = null;
      }
    }
    if (c.provider === 'local') {
      this.logger.warn('Using local filesystem storage provider (development/tests only).');
    }
    if (c.cdnBaseUrl && !c.publicBucket) {
      this.logger.warn(
        'CDN base URL is configured without a separate public bucket; public assets will use signed private URLs.',
      );
    }
  }

  get(): StorageRuntimeConfig {
    return this.config;
  }

  publicCdnEnabled(): boolean {
    const c = this.config;
    return c.provider !== 'local' && Boolean(c.publicBucket && c.cdnBaseUrl);
  }
}
