import { createHmac, timingSafeEqual } from 'crypto';

export interface LocalStorageToken {
  action: 'put' | 'get';
  bucket: string;
  key: string;
  exp: number;
  contentType?: string;
  maxBytes?: number;
  contentDisposition?: string;
  cacheControl?: string;
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createLocalStorageToken(token: LocalStorageToken, secret: string): string {
  const payload = Buffer.from(JSON.stringify(token), 'utf8').toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

export function verifyLocalStorageToken(
  value: string,
  secret: string,
  expectedAction: 'put' | 'get',
): LocalStorageToken | null {
  if (!value || !value.includes('.')) return null;
  const [payload, signature] = value.split('.', 2);
  if (!payload || !signature) return null;
  const expected = sign(payload, secret);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer as any, expectedBuffer as any)
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as LocalStorageToken;
    if (parsed.action !== expectedAction) return null;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    if (!parsed.bucket || !parsed.key) return null;
    return parsed;
  } catch {
    return null;
  }
}
