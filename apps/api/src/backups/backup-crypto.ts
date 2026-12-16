import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function resolveKey(): Buffer | null {
  const explicit = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
  if (/^[a-fA-F0-9]{64}$/.test(explicit)) return Buffer.from(explicit, 'hex');
  const fallback = (process.env.SETTINGS_ENCRYPTION_KEY || process.env.JWT_SECRET || '').trim();
  if (!fallback) return null;
  return scryptSync(fallback, 'schoolma-school-backup-v1', 32);
}

export function isBackupEncryptionEnabled() {
  return resolveKey() !== null;
}

export function encryptBuffer(plain: Buffer): Buffer {
  const key = resolveKey();
  if (!key) return plain;
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key as any, iv as any);
  const ciphertext = Buffer.concat([cipher.update(plain as any) as any, cipher.final() as any] as any);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv as any, tag as any, ciphertext as any] as any);
}

export function decryptBuffer(stored: Buffer, encrypted: boolean): Buffer {
  if (!encrypted) return stored;
  const key = resolveKey();
  if (!key) throw new Error('Backup encryption key is not configured; cannot decrypt this backup.');
  if (stored.length < IV_LENGTH + TAG_LENGTH) throw new Error('Encrypted backup is truncated.');
  const iv = stored.subarray(0, IV_LENGTH);
  const tag = stored.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = stored.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key as any, iv as any);
  decipher.setAuthTag(tag as any);
  return Buffer.concat([decipher.update(ciphertext as any) as any, decipher.final() as any] as any);
}
