import { MfaService } from '../src/security/services/mfa.service';

describe('MfaService secret generation', () => {
  function makeService() {
    const created: any[] = [];
    const prisma: any = {
      mfaMethod: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(async ({ data }: any) => {
          created.push(data);
          return { id: `mfa-${created.length}`, ...data };
        }),
      },
    };
    const encryption: any = {
      encrypt: jest.fn((value: string) => `enc:${value}`),
      decrypt: jest.fn((value: string) => value.replace(/^enc:/, '')),
    };
    return { service: new MfaService(prisma, encryption), created };
  }

  it('generates a 32-character base32 TOTP secret using secure randomness', async () => {
    const { service, created } = makeService();
    await service.setupTotp('user-1');
    const encrypted: string = created[0].secret;
    expect(encrypted.startsWith('enc:')).toBe(true);
    const secret = encrypted.slice(4);
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  });

  it('does not repeat the same secret across setups', async () => {
    const { service, created } = makeService();
    for (let i = 0; i < 5; i++) await service.setupTotp(`user-${i}`);
    const secrets = new Set(created.map((row) => row.secret));
    expect(secrets.size).toBe(created.length);
  });
});
