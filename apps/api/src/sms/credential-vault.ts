import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/**
 * Reversible encryption for provider credentials that the Super Admin manages
 * from the dashboard.
 *
 * The plaintext key must be recoverable (it is sent to Arkesel on every request),
 * so it is sealed with AES-256-GCM rather than hashed. The encryption key comes
 * from `SETTINGS_ENCRYPTION_KEY` when present (32-byte hex/base64, or any
 * passphrase which is hashed to 32 bytes); otherwise it is derived from the
 * deployment's `JWT_SECRET`. Rotating the source material makes stored secrets
 * unreadable, which is reported instead of silently falling back.
 */

const VERSION = 'v1';

/** Copy into a plain Uint8Array backed by a regular ArrayBuffer. */
function bytes(value: Buffer | Uint8Array | string, encoding?: BufferEncoding): Uint8Array {
  return new Uint8Array(typeof value === 'string' ? Buffer.from(value, encoding) : value);
}

function encryptionKey(): Uint8Array {
  const configured = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (configured) {
    if (/^[0-9a-f]{64}$/i.test(configured)) return bytes(Buffer.from(configured, 'hex'));
    const base64 = Buffer.from(configured, 'base64');
    if (base64.length === 32 && configured.length >= 43) return bytes(base64);
    return bytes(createHash('sha256').update(configured).digest());
  }
  const jwtSecret = process.env.JWT_SECRET?.trim();
  if (!jwtSecret) {
    throw new Error(
      'SETTINGS_ENCRYPTION_KEY (or JWT_SECRET) must be configured to encrypt or decrypt stored credentials.',
    );
  }
  return bytes(createHash('sha256').update(`${jwtSecret}:sms-gateway-credentials`).digest());
}

export function sealSecret(plaintext: string): string {
  const iv = cryptoRandom();
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = cipher.update(plaintext, 'utf8', 'base64') + cipher.final('base64');
  return [
    VERSION,
    Buffer.from(iv).toString('base64'),
    cipher.getAuthTag().toString('base64'),
    encrypted,
  ].join(':');
}

export function openSecret(sealed: string): string {
  const parts = (sealed || '').split(':');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('Unsupported credential format');
  }
  const [, iv, tag, payload] = parts;
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), bytes(iv, 'base64'));
  decipher.setAuthTag(bytes(tag, 'base64'));
  return decipher.update(payload, 'base64', 'utf8') + decipher.final('utf8');
}

function cryptoRandom(): Uint8Array {
  return new Uint8Array(randomBytes(12));
}

export function last4Of(secret: string): string {
  const trimmed = (secret || '').trim();
  return trimmed.length <= 4 ? trimmed : trimmed.slice(-4);
}

/** Never returns enough of a key to be reused: fixed bullets plus last four. */
export function maskSecret(last4: string | null | undefined): string | null {
  const suffix = (last4 || '').trim();
  if (!suffix) return null;
  return `••••••••${suffix}`;
}
