import { DeliveryStatus } from '@prisma/client';
import { GuardianDeliveryService } from '../src/communication/guardian-delivery.service';

/**
 * Pins the link between an attendance alert recipient row and the Arkesel SMS
 * provider: provider acceptance is SENT (never DELIVERED), provider failures
 * keep the gateway status/body, retryable failures only throw when the caller
 * asks for a queue retry, and credits are only claimed after acceptance.
 */
describe('GuardianDeliveryService', () => {
  const baseRecipient = {
    id: 'rec-1',
    channel: 'SMS',
    status: DeliveryStatus.QUEUED,
    sentAt: null,
    phone: '+233599811870',
    email: null,
    userId: null,
    attendanceEvent: 'CLOCK_IN',
    message: {
      id: 'msg-1',
      schoolId: 'school-1',
      subject: 'Attendance update',
      content: 'Dear Parent/Guardian, Kwame has been marked present.',
    },
  };

  function harness(overrides: {
    recipient?: any;
    schoolCredits?: number;
    smsResult?: any;
  } = {}) {
    const recipient = overrides.recipient ?? baseRecipient;
    const succeeds = overrides.smsResult ? overrides.smsResult.success === true : true;
    const prisma: any = {
      guardianMessageRecipient: {
        findUnique: jest.fn().mockResolvedValue(recipient),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn(async ({ where }: any) => {
          if (where.status?.in) return succeeds ? 1 : 0;
          if (where.status === DeliveryStatus.FAILED) return succeeds ? 0 : 1;
          return 1;
        }),
      },
      guardianMessage: {
        findUnique: jest.fn().mockResolvedValue({ totalJobs: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      school: {
        findUnique: jest.fn().mockResolvedValue({ smsCreditBalance: overrides.schoolCredits ?? 10 }),
      },
      notification: { create: jest.fn().mockResolvedValue({ id: 'notif-1' }) },
      notificationDelivery: { create: jest.fn().mockResolvedValue({}) },
    };
    const emailProvider = { send: jest.fn() };
    const smsProvider = {
      send: jest.fn().mockResolvedValue(
        overrides.smsResult ?? {
          success: true,
          reference: 'msg-123',
          senderId: 'GRNWD',
          providerStatus: 200,
          providerResponse: '{"status":"success"}',
        },
      ),
    };
    const smsService = { chargeSmsCredits: jest.fn().mockResolvedValue({ charged: true }) };
    const service = new GuardianDeliveryService(
      prisma,
      emailProvider as any,
      smsProvider as any,
      smsService as any,
    );
    return { service, prisma, smsProvider, smsService };
  }

  const lastUpdateData = (prisma: any) =>
    prisma.guardianMessageRecipient.update.mock.calls[
      prisma.guardianMessageRecipient.update.mock.calls.length - 1
    ][0].data;

  it('records provider acceptance as SENT and charges the school once', async () => {
    const h = harness();

    const result = await h.service.deliver('rec-1');

    expect(result).toEqual({ success: true });
    const updateData = lastUpdateData(h.prisma);
    expect(updateData).toEqual(
      expect.objectContaining({
        status: DeliveryStatus.SENT,
        providerRef: 'msg-123',
        errorCode: null,
        errorMessage: null,
        providerStatus: 200,
        providerResponse: '{"status":"success"}',
        sentAt: expect.any(Date),
        deliveredAt: null,
        failedAt: null,
        smsSenderId: 'GRNWD',
      }),
    );
    expect(updateData.status).not.toBe(DeliveryStatus.DELIVERED);
    expect(h.smsService.chargeSmsCredits).toHaveBeenCalledWith(
      expect.objectContaining({ schoolId: 'school-1', resourceId: 'rec-1', credits: 1 }),
    );
  });

  it('stores a rejected gateway response as FAILED without charging credits', async () => {
    const h = harness({
      smsResult: {
        success: false,
        error: 'Sender not approved',
        code: 'SENDER_NOT_APPROVED',
        providerStatus: 403,
        providerResponse: '{"message":"Sender not approved"}',
        retryable: false,
      },
    });

    const result = await h.service.deliver('rec-1');

    expect(result).toEqual({ success: false, code: 'SENDER_NOT_APPROVED' });
    const updateData = lastUpdateData(h.prisma);
    expect(updateData).toEqual(
      expect.objectContaining({
        status: DeliveryStatus.FAILED,
        providerRef: null,
        errorCode: 'SENDER_NOT_APPROVED',
        errorMessage: 'Sender not approved',
        providerStatus: 403,
        providerResponse: '{"message":"Sender not approved"}',
        sentAt: null,
        deliveredAt: null,
        failedAt: expect.any(Date),
      }),
    );
    expect(h.smsService.chargeSmsCredits).not.toHaveBeenCalled();
    expect(h.prisma.guardianMessage.update).toHaveBeenCalledWith({
      where: { id: 'msg-1' },
      data: expect.objectContaining({ processedJobs: 1, failedJobs: 1, succeededJobs: 0 }),
    });
  });

  it('throws a retryable failure only when the queue requested a retry', async () => {
    const smsResult = {
      success: false,
      error: 'Timed out waiting for Arkesel',
      code: 'PROVIDER_TIMEOUT',
      retryable: true,
    };
    const queued = harness({ smsResult });

    await expect(
      queued.service.deliver('rec-1', { throwOnRetryable: true }),
    ).rejects.toThrow(/Timed out waiting for Arkesel/);

    const inline = harness({ smsResult });
    const result = await inline.service.deliver('rec-1');

    expect(result).toEqual({
      success: false,
      retryable: true,
      code: 'PROVIDER_TIMEOUT',
    });
  });

  it('fails before calling Arkesel when the school has no SMS credits', async () => {
    const h = harness({ schoolCredits: 0 });

    const result = await h.service.deliver('rec-1');

    expect(result.success).toBe(false);
    expect(result.code).toBe('INSUFFICIENT_SMS_CREDITS');
    expect(h.smsProvider.send).not.toHaveBeenCalled();
    expect(h.smsService.chargeSmsCredits).not.toHaveBeenCalled();
    const updateData = lastUpdateData(h.prisma);
    expect(updateData.status).toBe(DeliveryStatus.FAILED);
    expect(updateData.errorCode).toBe('INSUFFICIENT_SMS_CREDITS');
  });

  it('does not call the provider when a concurrent worker already claimed the row', async () => {
    const h = harness();
    h.prisma.guardianMessageRecipient.updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await h.service.deliver('rec-1');

    expect(result).toEqual({ success: false, code: 'DELIVERY_IN_PROGRESS' });
    expect(h.smsProvider.send).not.toHaveBeenCalled();
    expect(h.smsService.chargeSmsCredits).not.toHaveBeenCalled();
  });

  it('skips a recipient that was already sent', async () => {
    const h = harness({
      recipient: { ...baseRecipient, status: DeliveryStatus.SENT, sentAt: new Date() },
    });

    const result = await h.service.deliver('rec-1');

    expect(result).toEqual({ success: true });
    expect(h.smsProvider.send).not.toHaveBeenCalled();
    expect(h.prisma.guardianMessageRecipient.update).not.toHaveBeenCalled();
  });
});
