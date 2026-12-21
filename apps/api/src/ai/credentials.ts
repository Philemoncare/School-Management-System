import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/**
 * AES-256-GCM sealing for AI provider credentials, mirroring the SMS vault's
 * envelope format (v1:iv:tag:ciphertext) but domain-separated so an SMS key
 * can never decrypt AI material (and vice versa). The plaintext key must be
 * recoverable because it travels to the provider on every request.
 */
const VERSION = 'v1';

function bytes(value: Buffer | Uint8Array | string, encoding?: BufferEncoding): Uint8Array {
  return new Uint8Array(typeof value === 'string' ? Buffer.from(value, encoding) : value);
}

function encryptionKey(): Uint8Array {
  const aiKey = process.env.AI_CREDENTIALS_KEY?.trim();
  if (aiKey) {
    if (/^[0-9a-f]{64}$/i.test(aiKey)) return bytes(Buffer.from(aiKey, 'hex'));
    const base64 = Buffer.from(aiKey, 'base64');
    if (base64.length === 32 && aiKey.length >= 43) return bytes(base64);
    return bytes(createHash('sha256').update(aiKey).digest());
  }
  const shared = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (shared) {
    return bytes(createHash('sha256').update(`${shared}:ai-provider-credentials`).digest());
  }
  const jwtSecret = process.env.JWT_SECRET?.trim();
  if (!jwtSecret) {
    throw new Error(
      'AI_CREDENTIALS_KEY (or SETTINGS_ENCRYPTION_KEY / JWT_SECRET) must be configured to seal AI provider credentials.',
    );
  }
  return bytes(createHash('sha256').update(`${jwtSecret}:ai-provider-credentials`).digest());
}

export function sealAiSecret(plaintext: string): string {
  const iv = new Uint8Array(randomBytes(12));
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = cipher.update(plaintext, 'utf8', 'base64') + cipher.final('base64');
  return [
    VERSION,
    Buffer.from(iv).toString('base64'),
    cipher.getAuthTag().toString('base64'),
    encrypted,
  ].join(':');
}

export function openAiSecret(sealed: string): string {
  const parts = (sealed || '').split(':');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('Unsupported AI credential format');
  }
  const [, iv, tag, payload] = parts;
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), bytes(iv, 'base64'));
  decipher.setAuthTag(bytes(tag, 'base64'));
  return decipher.update(payload, 'base64', 'utf8') + decipher.final('utf8');
}

export function aiSecretLast4(secret: string): string {
  const trimmed = (secret || '').trim();
  return trimmed.length <= 4 ? trimmed : trimmed.slice(-4);
}

export function maskAiSecret(last4: string | null | undefined): string | null {
  const suffix = (last4 || '').trim();
  return suffix ? `••••••••${suffix}` : null;
}
