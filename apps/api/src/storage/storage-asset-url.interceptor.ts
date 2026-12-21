import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, from } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { StorageService } from './storage.service';

/**
 * Field names whose values are short-lived URLs derived from a stored asset
 * reference. The database only stores the asset id, never a signed/data URL.
 */
const ASSET_TO_URL_FIELD: Record<string, string> = {
  logoAssetId: 'logo',
  signatureAssetId: 'signatureUrl',
  stampAssetId: 'stampUrl',
  backgroundAssetId: 'backgroundImage',
  photoAssetId: 'photoUrl',
  fileAssetId: 'fileUrl',
  coverAssetId: 'coverImage',
  attachmentAssetId: 'attachmentUrl',
};

const MAX_DEPTH = 8;

function isPlainObject(value: unknown): value is Record<string, any> {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return false;
  if (value instanceof Date) return false;
  if (Buffer.isBuffer(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function collectAssetIds(value: unknown, ids: Set<string>, depth = 0) {
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value) collectAssetIds(item, ids, depth + 1);
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    if (ASSET_TO_URL_FIELD[key] && typeof entry === 'string' && entry) {
      ids.add(entry);
    } else {
      collectAssetIds(entry, ids, depth + 1);
    }
  }
}

function applyResolvedUrls(
  value: unknown,
  urls: Record<string, string>,
  depth = 0,
): unknown {
  if (depth > MAX_DEPTH) return value;
  if (Array.isArray(value)) {
    return value.map((item) => applyResolvedUrls(item, urls, depth + 1));
  }
  if (!isPlainObject(value)) return value;
  let changed = false;
  const next: Record<string, any> = { ...value };
  for (const [key, entry] of Object.entries(value)) {
    if (ASSET_TO_URL_FIELD[key] && typeof entry === 'string' && urls[entry]) {
      next[ASSET_TO_URL_FIELD[key]] = urls[entry];
      changed = true;
    } else if (entry && typeof entry === 'object') {
      const resolved = applyResolvedUrls(entry, urls, depth + 1);
      if (resolved !== entry) {
        next[key] = resolved;
        changed = true;
      }
    }
  }
  return changed ? next : value;
}

@Injectable()
export class StorageAssetUrlInterceptor implements NestInterceptor {
  constructor(private readonly storage: StorageService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const schoolId =
      request?.schoolId ||
      request?.user?.schoolId ||
      (typeof request?.headers?.['x-school-id'] === 'string'
        ? request.headers['x-school-id']
        : null);
    const response = context.switchToHttp().getResponse();
    const contentType = String(response?.getHeader?.('content-type') || '');
    if (!schoolId || (contentType && !contentType.includes('application/json'))) {
      return next.handle();
    }

    return next.handle().pipe(
      mergeMap((data) => {
        if (!data || typeof data !== 'object') return from(Promise.resolve(data));
        const ids = new Set<string>();
        collectAssetIds(data, ids);
        if (!ids.size) return from(Promise.resolve(data));
        return from(
          this.storage
            .resolveManyForResponse(schoolId, Array.from(ids), request?.user ?? null)
            .then((urls) =>
              Object.keys(urls).length ? applyResolvedUrls(data, urls) : data,
            )
            .catch(() => data),
        );
      }),
    );
  }
}
