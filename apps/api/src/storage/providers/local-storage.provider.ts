import { BadRequestException, Injectable } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';
import { StorageConfigService } from '../storage.config';
import { createLocalStorageToken } from './local-storage-token';
import {
  ObjectHead,
  PresignGetInput,
  PresignPutInput,
  PutObjectInput,
  StorageProvider,
} from './storage-provider.interface';

@Injectable()
export class LocalStorageProvider implements StorageProvider {
  readonly name = 'local';

  constructor(private readonly configService: StorageConfigService) {}

  private baseDir(): string {
    return path.resolve(process.cwd(), this.configService.get().localStorageDir);
  }

  private resolvePath(bucket: string, key: string): string {
    const safeBucket = String(bucket || '').replace(/[^a-zA-Z0-9._-]/g, '_');
    const root = path.resolve(this.baseDir(), safeBucket);
    const target = path.resolve(root, key);
    if (!target.startsWith(root + path.sep) && target !== root) {
      throw new BadRequestException('Invalid storage object key.');
    }
    return target;
  }

  async putObject(input: PutObjectInput): Promise<void> {
    const target = this.resolvePath(input.bucket, input.key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, input.body as any);
    await fs.rename(temp, target);
    if (input.cacheControl) {
      await fs.writeFile(`${target}.meta.json`, JSON.stringify({ contentType: input.contentType, cacheControl: input.cacheControl }));
    } else {
      await fs.writeFile(`${target}.meta.json`, JSON.stringify({ contentType: input.contentType }));
    }
  }

  async getObject(bucket: string, key: string): Promise<Buffer> {
    const target = this.resolvePath(bucket, key);
    try {
      return await fs.readFile(target);
    } catch (error: any) {
      if (error?.code === 'ENOENT') throw new Error(`Storage object not found: ${key}`);
      throw error;
    }
  }

  async headObject(bucket: string, key: string): Promise<ObjectHead | null> {
    const target = this.resolvePath(bucket, key);
    try {
      const [stat, meta] = await Promise.all([
        fs.stat(target),
        fs.readFile(`${target}.meta.json`, 'utf8').then((raw) => JSON.parse(raw)).catch(() => null),
      ]);
      return {
        contentLength: stat.size,
        contentType: meta?.contentType,
        lastModified: stat.mtime,
      };
    } catch (error: any) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }
  }

  async deleteObject(bucket: string, key: string): Promise<void> {
    const target = this.resolvePath(bucket, key);
    await fs.unlink(target).catch((error: any) => {
      if (error?.code !== 'ENOENT') throw error;
    });
    await fs.unlink(`${target}.meta.json`).catch(() => undefined);
  }

  async presignPut(input: PresignPutInput): Promise<{ url: string; headers: Record<string, string>; expiresAt: Date }> {
    const config = this.configService.get();
    const expiresAt = new Date(Date.now() + input.expiresInSeconds * 1000);
    const token = createLocalStorageToken(
      {
        action: 'put',
        bucket: input.bucket,
        key: input.key,
        exp: expiresAt.getTime(),
        contentType: input.contentType,
        maxBytes: config.maxDocumentBytes,
      },
      config.localSigningSecret,
    );
    const base = config.localApiBaseUrl.replace(/\/+$/, '');
    return {
      url: `${base}/storage/local/upload?token=${encodeURIComponent(token)}`,
      headers: { 'Content-Type': input.contentType },
      expiresAt,
    };
  }

  async presignGet(input: PresignGetInput): Promise<{ url: string; expiresAt: Date | null }> {
    const config = this.configService.get();
    const expiresAt = new Date(Date.now() + input.expiresInSeconds * 1000);
    const token = createLocalStorageToken(
      {
        action: 'get',
        bucket: input.bucket,
        key: input.key,
        exp: expiresAt.getTime(),
        contentType: input.responseContentType,
        contentDisposition: input.responseContentDisposition,
        cacheControl: input.responseCacheControl,
      },
      config.localSigningSecret,
    );
    const base = config.localApiBaseUrl.replace(/\/+$/, '');
    return {
      url: `${base}/storage/local/object?token=${encodeURIComponent(token)}`,
      expiresAt,
    };
  }

  /** Public URL simulation for tests/dev when a CDN base is configured. */
  publicUrl(key: string): string | null {
    const cdn = this.configService.get().cdnBaseUrl;
    return cdn ? `${cdn.replace(/\/+$/, '')}/${key}` : null;
  }
}
