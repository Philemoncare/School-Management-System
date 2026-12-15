import { createHmac } from 'crypto';
import { DeliveryStatus } from '@prisma/client';
import {
  ArkeselWebhookService,
  verifyArkeselWebhookSignature,
} from '../src/communication/webhooks/arkesel-webhook.service';

/**
 * Arkesel signing details are not published beyond the header names, so the
 * verifier is pinned against the HMAC layouts it accepts. The handler tests use
 * a fake Prisma client: a real callback would depend on a live gateway and on
 * an SMS already having been sent.
 */
describe('Arkesel delivery webhook', () => {
  const ENV_KEYS = ['ARKESEL_WEBHOOK_SECRET', 'ARKESEL_WEBHOOK_TOLERANCE_SECONDS'];
  const savedEnv: Record<string, string | undefined> = {};
  const now = 1_796_700_000_000; // fixed clock, seconds = 1796700000

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    jest.restoreAllMocks();
  });

  const sign = (secret: string, payload: string) =>
    createHmac('sha256', secret).update(payload).digest('hex');

  describe('verifyArkeselWebhookSignature', () => {
    const secret = 'whsec_test';
    const timestamp = `${Math.floor(now / 1000)}`;
    const id = 'evt_1';
    const query = 'message_id=abc123&status=delivered&recipient=233599811870';

    it('accepts a hex HMAC over the raw payload', () => {
      expect(
        verifyArkeselWebhookSignature({
          secret,
          signature: sign(secret, query),
          timestamp,
          payloads: [query],
          nowMs: now,
        }),
      ).toBe(true);
    });

    it('accepts a sha256= prefixed signature', () => {
      expect(
        verifyArkeselWebhookSignature({
          secret,
          signature: `sha256=${sign(secret, query)}`,
          timestamp,
          payloads: [query],
          nowMs: now,
        }),
      ).toBe(true);
    });

    it('accepts base64 HMAC over id.timestamp.payload and v1, prefixes', () => {
      const payload = `${id}.${timestamp}.${query}`;
      const signature = createHmac('sha256', secret).update(payload).digest('base64');
      expect(
        verifyArkeselWebhookSignature({
          secret,
          signature: `v1,${signature}`,
          id,
          timestamp,
          payloads: [query],
          nowMs: now,
        }),
      ).toBe(true);
    });

    it('rejects a signature made with a different secret', () => {
      expect(
        verifyArkeselWebhookSignature({
          secret,
          signature: sign('wrong-secret', query),
          timestamp,
          payloads: [query],
          nowMs: now,
        }),
      ).toBe(false);
    });

    it('rejects a replayed timestamp outside the tolerance window', () => {
      expect(
        verifyArkeselWebhookSignature({
          secret,
          signature: sign(secret, query),
          timestamp: `${Math.floor(now / 1000) - 3600}`,
          payloads: [query],
          nowMs: now,
        }),
      ).toBe(false);
    });

    it('skips the recency check when the tolerance is zero', () => {
      expect(
        verifyArkeselWebhookSignature({
          secret,
          signature: sign(secret, query),
          timestamp: `${Math.floor(now / 1000) - 3600}`,
          payloads: [query],
          toleranceSeconds: 0,
          nowMs: now,
        }),
      ).toBe(true);
    });
  });

  describe('handle', () => {
    let prisma: {
      notificationDelivery: {
        findFirst: jest.Mock;
        findMany: jest.Mock;
        update: jest.Mock;
      };
      guardianMessageRecipient: {
        findFirst: jest.Mock;
        findMany: jest.Mock;
        update: jest.Mock;
      };
    };
    let service: ArkeselWebhookService;

    const delivered = {
      id: 'delivery-1',
      status: DeliveryStatus.SENT,
      deliveredAt: null,
      failedAt: null,
    };

    beforeEach(() => {
      prisma = {
        notificationDelivery: {
          findFirst: jest.fn().mockResolvedValue(delivered),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn().mockResolvedValue({}),
        },
        guardianMessageRecipient: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn().mockResolvedValue({}),
        },
      };
      service = new ArkeselWebhookService(prisma as any);
      process.env.ARKESEL_WEBHOOK_SECRET = 'whsec_test';
    });

    const request = (query: Record<string, string>, signed = true) => {
      const rawQuery = new URLSearchParams(query).toString();
      const timestamp = `${Math.floor(Date.now() / 1000)}`;
      const secret = process.env.ARKESEL_WEBHOOK_SECRET || '';
      return {
        headers: signed
          ? {
              id: 'evt_1',
              timestamp,
              signature: sign(secret, rawQuery),
            }
          : {},
        query,
        body: {},
        rawQuery,
      };
    };

    it('marks the matching delivery as delivered', async () => {
      const result = await service.handle(
        request({ message_id: 'abc123', status: 'delivered', recipient: '233599811870' }),
      );

      expect(result).toMatchObject({ received: true, outcome: 'delivered', matched: true });
      expect(prisma.notificationDelivery.findFirst).toHaveBeenCalledWith({
        where: { channel: 'SMS', providerRef: 'abc123' },
      });
      expect(prisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: 'delivery-1' },
        data: expect.objectContaining({ status: DeliveryStatus.DELIVERED }),
      });
    });

    it('treats a repeated delivered receipt as a no-op', async () => {
      prisma.notificationDelivery.findFirst.mockResolvedValue({
        ...delivered,
        status: DeliveryStatus.DELIVERED,
        deliveredAt: new Date(),
      });

      const result = await service.handle(
        request({ message_id: 'abc123', status: 'delivered' }),
      );

      expect(result.matched).toBe(true);
      expect(prisma.notificationDelivery.update).not.toHaveBeenCalled();
    });

    it('never turns a confirmed delivery back into failed', async () => {
      prisma.notificationDelivery.findFirst.mockResolvedValue({
        ...delivered,
        status: DeliveryStatus.DELIVERED,
        deliveredAt: new Date(),
      });

      const result = await service.handle(
        request({ message_id: 'abc123', status: 'failed', reason: 'Expired' }),
      );

      expect(result.outcome).toBe('failed');
      expect(prisma.notificationDelivery.update).not.toHaveBeenCalled();
    });

    it('records a failed receipt with its reason', async () => {
      await service.handle(
        request({ message_id: 'abc123', status: 'undelivered', reason: 'Absent subscriber' }),
      );

      expect(prisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: 'delivery-1' },
        data: expect.objectContaining({
          status: DeliveryStatus.FAILED,
          errorCode: 'PROVIDER_UNDELIVERED',
          errorMessage: 'Absent subscriber',
        }),
      });
    });

    it('falls back to the recipient number when the reference is unknown', async () => {
      prisma.notificationDelivery.findFirst.mockResolvedValue(null);
      prisma.notificationDelivery.findMany.mockResolvedValue([
        {
          ...delivered,
          notification: { user: { phone: '+233599811870' } },
        },
      ]);

      const result = await service.handle(
        request({ message_id: 'unseen-ref', status: 'delivered', recipient: '0599811870' }),
      );

      expect(result.matched).toBe(true);
      expect(prisma.notificationDelivery.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'delivery-1' } }),
      );
    });

    it('marks an accepted guardian attendance SMS as delivered', async () => {
      prisma.notificationDelivery.findFirst.mockResolvedValue(null);
      prisma.guardianMessageRecipient.findFirst.mockResolvedValue({
        id: 'guardian-recipient-1',
        status: DeliveryStatus.SENT,
        deliveredAt: null,
        failedAt: null,
      });

      const result = await service.handle(
        request({ message_id: 'guardian-ref-1', status: 'delivered', recipient: '233599811870' }),
      );

      expect(result).toMatchObject({ received: true, outcome: 'delivered', matched: true });
      expect(prisma.guardianMessageRecipient.findFirst).toHaveBeenCalledWith({
        where: { channel: 'SMS', providerRef: 'guardian-ref-1' },
      });
      expect(prisma.guardianMessageRecipient.update).toHaveBeenCalledWith({
        where: { id: 'guardian-recipient-1' },
        data: expect.objectContaining({
          status: DeliveryStatus.DELIVERED,
          deliveredAt: expect.any(Date),
          errorCode: null,
          errorMessage: null,
        }),
      });
    });

    it('records a failed receipt on a guardian attendance SMS', async () => {
      prisma.notificationDelivery.findFirst.mockResolvedValue(null);
      prisma.guardianMessageRecipient.findFirst.mockResolvedValue({
        id: 'guardian-recipient-1',
        status: DeliveryStatus.SENT,
        deliveredAt: null,
        failedAt: null,
      });

      await service.handle(
        request({ message_id: 'guardian-ref-1', status: 'undelivered', reason: 'Absent subscriber' }),
      );

      expect(prisma.guardianMessageRecipient.update).toHaveBeenCalledWith({
        where: { id: 'guardian-recipient-1' },
        data: expect.objectContaining({
          status: DeliveryStatus.FAILED,
          errorCode: 'PROVIDER_UNDELIVERED',
          errorMessage: 'Absent subscriber',
        }),
      });
    });

    it('never turns a delivered guardian attendance SMS back into failed', async () => {
      prisma.notificationDelivery.findFirst.mockResolvedValue(null);
      prisma.guardianMessageRecipient.findFirst.mockResolvedValue({
        id: 'guardian-recipient-1',
        status: DeliveryStatus.DELIVERED,
        deliveredAt: new Date(),
        failedAt: null,
      });

      const result = await service.handle(
        request({ message_id: 'guardian-ref-1', status: 'failed', reason: 'Expired' }),
      );

      expect(result.outcome).toBe('failed');
      expect(prisma.guardianMessageRecipient.update).not.toHaveBeenCalled();
    });

    it('ignores an unrecognised status without touching the database', async () => {
      const result = await service.handle(
        request({ message_id: 'abc123', status: 'queued' }),
      );

      expect(result).toMatchObject({ outcome: 'unknown', matched: false });
      expect(prisma.notificationDelivery.findFirst).not.toHaveBeenCalled();
    });

    it('rejects an unsigned callback when a secret is configured', async () => {
      await expect(
        service.handle(request({ message_id: 'abc123', status: 'delivered' }, false)),
      ).rejects.toThrow(/Missing Arkesel webhook signature/);
    });

    it('accepts unsigned callbacks when no secret is configured', async () => {
      delete process.env.ARKESEL_WEBHOOK_SECRET;

      const result = await service.handle(
        request({ message_id: 'abc123', status: 'delivered' }, false),
      );

      expect(result.matched).toBe(true);
    });
  });
});
