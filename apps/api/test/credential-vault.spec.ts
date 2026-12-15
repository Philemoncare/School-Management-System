import { last4Of, maskSecret, openSecret, sealSecret } from '../src/sms/credential-vault';

/**
 * The Arkesel API key is recoverable (it is sent upstream on every request), so
 * it is encrypted rather than hashed. These tests pin the two properties that
 * matter: a sealed value round-trips, and a tampered value is rejected instead
 * of producing a usable but wrong key.
 */
describe('credential vault', () => {
  const originalKey = process.env.SETTINGS_ENCRYPTION_KEY;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
    else process.env.SETTINGS_ENCRYPTION_KEY = originalKey;
  });

  it('round-trips a provider key', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = 'unit-test-encryption-key';
    const key = 'arkesel-live-key-abcdef123456';
    const sealed = sealSecret(key);
    expect(sealed).not.toContain(key);
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(openSecret(sealed)).toBe(key);
  });

  it('produces different ciphertext for the same plaintext', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = 'unit-test-encryption-key';
    expect(sealSecret('same-key')).not.toBe(sealSecret('same-key'));
  });

  it('rejects a tampered ciphertext', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = 'unit-test-encryption-key';
    const [version, iv, tag, payload] = sealSecret('tamper-me').split(':');
    const flipped = `${payload.slice(0, -4)}AAAA`;
    expect(() => openSecret([version, iv, tag, flipped].join(':'))).toThrow();
  });

  it('masks keys to four characters', () => {
    expect(maskSecret(last4Of('abcdef123456'))).toBe('••••••••3456');
    expect(maskSecret(null)).toBeNull();
  });
});
