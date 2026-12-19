import { BadRequestException } from '@nestjs/common';
import { DeliveryStatus } from '@prisma/client';
import { NotificationProcessor } from '../src/communication/processors/notification.processor';
import { CommunicationService } from '../src/communication/communication.service';

/**
 * Step 11 messaging safety regressions (mocked providers; no real SMS/email):
 * - a delivery already accepted is not sent again
 * - the worker claims a delivery atomically and never auto-retries an ambiguous provider failure
 * - SMS is refused before calling the provider when the school cannot pay
 * - duplicate process-communication jobs do not create a second send
 * - unsupported channels and malformed legacy announcements are rejected
 */
describe('Step 11 communication safety', () => {
  function processorHarness(overrides: {
    delivery?: any;
    recipient?: any;
    schoolCredits?: number;
    smsResult?: any;
    claimCount?: number;
    existingCommunicationNotification?: any;
  } = {}) {
    const delivery =
      overrides.delivery ??
      {
        id: 'del-1',
        notificationId: 'notif-1',
        channel: 'SMS',
        status: DeliveryStatus.PENDING,
        smsChargedAt: null,
        notification: { schoolId: 'school-1', communicationId: null },
      };
    const recipient = overrides.recipient ?? {
      id: 'user-1',
      phone: '+233200000001',
      email: 'user@example.com',
    };

    const prisma: any = {
      notificationDelivery: {
        findUnique: jest.fn().mockResolvedValue(delivery),
        updateMany: jest.fn().mockResolvedValue({ count: overrides.claimCount ?? 1 }),
        update: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([{ status: DeliveryStatus.SENT }]),
        create: jest.fn().mockResolvedValue({ id: 'new-delivery' }),
      },
      user: { findUnique: jest.fn().mockResolvedValue(recipient) },
      notificationTemplateVersion: { findUnique: jest.fn().mockResolvedValue(null) },
      school: {
        findUnique: jest.fn().mockResolvedValue({ smsCreditBalance: overrides.schoolCredits ?? 10 }),
      },
      student: { findFirst: jest.fn().mockResolvedValue(null) },
      guardian: { findFirst: jest.fn().mockResolvedValue(null) },
      staff: { findFirst: jest.fn().mockResolvedValue(null) },
      notification: {
        create: jest.fn().mockResolvedValue({ id: 'notif-new' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findFirst: jest.fn().mockResolvedValue(overrides.existingCommunicationNotification ?? null),
      },
      communication: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'comm-1',
          schoolId: 'school-1',
          title: 'Hello',
          subject: 'Subject',
          content: 'Body',
          priority: 'NORMAL',
          status: 'SENDING',
          templateVersionId: null,
        }),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    const smsProvider = {
      send: jest.fn().mockResolvedValue(
        overrides.smsResult ?? { success: true, reference: 'sms-ref', senderId: 'SCHOOL' },
      ),
    };
    const emailProvider = { send: jest.fn().mockResolvedValue({ success: true, reference: 'email-ref' }) };
    const smsService = { chargeSmsDelivery: jest.fn().mockResolvedValue({ charged: true }) };
    const templateService = {
      render: jest.fn((text: string, vars: any) =>
        String(text ?? '').replace(/\{\{(\w+)\}\}/g, (_m, key) => String(vars?.[key] ?? '')),
      ),
    };
    const processor = new NotificationProcessor(
      prisma,
      templateService as any,
      emailProvider as any,
      smsProvider as any,
      smsService as any,
      {} as any,
    );
    return { processor, prisma, smsProvider, emailProvider, smsService };
  }

  const jobData = {
    deliveryId: 'del-1',
    channel: 'SMS',
    recipientId: 'user-1',
    templateVersionId: null,
    data: {},
    manualContent: { subject: 'Subject', body: 'Hello parent' },
  };

  it('skips a delivery that is already SENT instead of sending it again', async () => {
    const h = processorHarness({
      delivery: {
        id: 'del-1',
        notificationId: 'notif-1',
        channel: 'SMS',
        status: DeliveryStatus.SENT,
        smsChargedAt: new Date(),
        notification: { schoolId: 'school-1', communicationId: null },
      },
    });

    const result = await (h.processor as any).handleSendDelivery(jobData);

    expect(result).toEqual({ success: true, skipped: true });
    expect(h.smsProvider.send).not.toHaveBeenCalled();
  });

  it('skips when another worker has already claimed the delivery', async () => {
    const h = processorHarness({ claimCount: 0 });

    const result = await (h.processor as any).handleSendDelivery(jobData);

    expect(result).toEqual({ success: true, skipped: true });
    expect(h.smsProvider.send).not.toHaveBeenCalled();
    expect(h.prisma.notificationDelivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'del-1' }),
      }),
    );
  });

  it('refuses SMS before calling the provider when credits are insufficient', async () => {
    const h = processorHarness({ schoolCredits: 0 });

    const result = await (h.processor as any).handleSendDelivery(jobData);

    expect(result.success).toBe(false);
    expect(result.code).toBe('INSUFFICIENT_SMS_CREDITS');
    expect(h.smsProvider.send).not.toHaveBeenCalled();
    expect(h.prisma.notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DeliveryStatus.FAILED,
          errorCode: 'INSUFFICIENT_SMS_CREDITS',
        }),
      }),
    );
    expect(h.prisma.notification.updateMany).toHaveBeenCalled();
  });

  it('records provider exceptions as FAILED without throwing (no automatic duplicate retry)', async () => {
    const h = processorHarness();
    h.smsProvider.send.mockRejectedValueOnce(new Error('socket hang up after submit'));

    const result = await (h.processor as any).handleSendDelivery(jobData);

    expect(result.success).toBe(false);
    expect(h.prisma.notificationDelivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: DeliveryStatus.FAILED }),
      }),
    );
  });

  it('records provider acceptance as SENT and charges the school once', async () => {
    const h = processorHarness();

    const result = await (h.processor as any).handleSendDelivery(jobData);

    expect(result.success).toBe(true);
    expect(h.prisma.notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DeliveryStatus.SENT,
          providerRef: 'sms-ref',
        }),
      }),
    );
    expect(h.smsService.chargeSmsDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ schoolId: 'school-1', deliveryId: 'del-1', credits: 1 }),
    );
    expect(h.prisma.notification.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'SENT' } }),
    );
  });

  it('skips duplicate process-communication jobs for the same recipient/channel', async () => {
    const h = processorHarness({
      existingCommunicationNotification: { id: 'already-created' },
    });

    const result = await (h.processor as any).handleProcessCommunication({
      communicationId: 'comm-1',
      userId: 'user-1',
      channel: 'SMS',
      data: { title: 'Hello' },
    });

    expect(result).toEqual({ skipped: true, notificationId: 'already-created' });
    expect(h.prisma.notification.create).not.toHaveBeenCalled();
    expect(h.prisma.notificationDelivery.create).not.toHaveBeenCalled();
    expect(h.smsProvider.send).not.toHaveBeenCalled();
  });

  function communicationHarness() {
    const prisma: any = {
      communication: {
        create: jest.fn().mockResolvedValue({ id: 'comm-1' }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUnique: jest.fn(),
      },
      announcement: {
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'ann-1', ...data })),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
      class: { findMany: jest.fn() },
    };
    const gateway = { broadcastToSchool: jest.fn() };
    const service = new CommunicationService(
      prisma,
      { render: (v: string) => v } as any,
      {} as any,
      {} as any,
      gateway as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { getLocalization: jest.fn().mockResolvedValue({ timezone: 'Africa/Accra' }) } as any,
    );
    return { service, prisma, gateway };
  }

  it('rejects unsupported delivery channels when creating a communication', async () => {
    const { service, prisma } = communicationHarness();

    await expect(
      service.createCommunication('school-1', 'user-1', {
        title: 'Notice',
        content: 'Body',
        channels: ['PUSH'],
        audienceConfig: { type: 'ALL' },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.communication.create).not.toHaveBeenCalled();
  });

  it('schedules a future legacy announcement instead of leaving it as an unread draft', async () => {
    const { service, prisma, gateway } = communicationHarness();
    const future = new Date(Date.now() + 60 * 60 * 1000);

    const result = await service.createAnnouncement('school-1', 'user-1', {
      title: 'Sports day',
      content: 'Sports day is Friday.',
      audiences: [{ type: 'ALL' }],
      publishAt: future.toISOString(),
    });

    expect(prisma.announcement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'SCHEDULED', publishAt: future }),
      }),
    );
    expect(result.status).toBe('SCHEDULED');
    expect(gateway.broadcastToSchool).not.toHaveBeenCalled();
  });

  it('rejects a legacy announcement with no audiences', async () => {
    const { service, prisma } = communicationHarness();

    await expect(
      service.createAnnouncement('school-1', 'user-1', {
        title: 'Notice',
        content: 'Body',
        audiences: [],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.announcement.create).not.toHaveBeenCalled();
  });
});
