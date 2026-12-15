import { BadRequestException } from '@nestjs/common';
import { CommunicationChannel, DeliveryStatus } from '@prisma/client';
import { GuardianMessagingService } from '../src/communication/guardian-messaging.service';

/**
 * Guardian broadcasts intentionally bypass `User`-keyed notifications because
 * most guardians have no portal account. These tests pin the contact-based
 * fan-out, the credit guard, and the no-Redis inline fallback using a fake
 * Prisma client; a real send would call Arkesel/SMTP and charge a school.
 */
describe('GuardianMessagingService', () => {
  const schoolId = 'school-1';
  const authorId = 'user-1';

  const guardians = [
    {
      id: 'g1',
      firstName: 'Ama',
      lastName: 'Mensah',
      phone: '0533680823',
      email: 'ama@example.com',
      userId: null,
      user: null,
      _count: { students: 2 },
    },
    {
      id: 'g2',
      firstName: 'Kojo',
      lastName: 'Owusu',
      phone: null,
      email: 'kojo@example.com',
      userId: 'user-g2',
      user: { id: 'user-g2', phone: null, email: 'kojo@example.com', firstName: 'Kojo', lastName: 'Owusu' },
      _count: { students: 1 },
    },
  ];

  let prisma: any;
  let smsService: { chargeSmsCredits: jest.Mock };
  let delivery: { deliver: jest.Mock };
  let queue: { add: jest.Mock; waitUntilReady: jest.Mock };
  let service: GuardianMessagingService;

  beforeEach(() => {
    prisma = {
      guardian: { findMany: jest.fn().mockResolvedValue(guardians) },
      student: { findFirst: jest.fn().mockResolvedValue({ id: 'student-1' }) },
      class: {
        findFirst: jest.fn().mockResolvedValue({ id: 'class-1' }),
        findMany: jest.fn().mockImplementation(async ({ where }: any) => where.id.in.map((id: string) => ({ id }))),
      },
      section: { findFirst: jest.fn().mockResolvedValue({ id: 'section-1' }) },
      school: { findUnique: jest.fn().mockResolvedValue({ smsCreditBalance: 100 }) },
      guardianMessage: {
        create: jest.fn().mockResolvedValue({ id: 'message-1' }),
        findUnique: jest.fn().mockResolvedValue({
          id: 'message-1',
          subject: 'Trip',
          audienceType: 'ALL',
          totalJobs: 4,
          processedJobs: 0,
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      guardianMessageRecipient: {
        createManyAndReturn: jest
          .fn()
          .mockImplementation(({ data }) => data.map((_: any, index: number) => ({ id: `recipient-${index + 1}` }))),
      },
      $transaction: jest.fn(async (callback: (tx: any) => any) => callback(prisma)),
    };
    smsService = { chargeSmsCredits: jest.fn().mockResolvedValue({ charged: true }) };
    delivery = { deliver: jest.fn().mockResolvedValue({ success: true }) };
    queue = {
      add: jest.fn().mockResolvedValue({ id: 'job-1' }),
      waitUntilReady: jest.fn().mockResolvedValue(undefined),
    };
    service = new GuardianMessagingService(prisma, smsService as any, delivery as any, queue as any);
  });

  it('fans a message out to every reachable guardian contact', async () => {
    const result = await service.send(schoolId, authorId, {
      subject: 'Trip',
      content: 'The bus leaves at 7am.',
      channels: ['SMS', 'EMAIL', 'IN_APP'],
      audience: { type: 'ALL' },
    });

    expect(result.recipients).toBe(4);
    expect(result.smsRecipients).toBe(1);
    expect(result.skipped).toEqual({ sms: 1, email: 0, inApp: 1 });
    expect(queue.add).toHaveBeenCalledTimes(4);
    expect(queue.add).toHaveBeenCalledWith(
      'guardian-message-recipient',
      { recipientId: expect.stringMatching(/^recipient-/) },
      expect.objectContaining({ attempts: 3 }),
    );

    const rows = prisma.guardianMessageRecipient.createManyAndReturn.mock.calls[0][0].data;
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ guardianId: 'g1', channel: CommunicationChannel.SMS, phone: '0533680823' }),
        expect.objectContaining({ guardianId: 'g1', channel: CommunicationChannel.EMAIL, email: 'ama@example.com' }),
        expect.objectContaining({ guardianId: 'g2', channel: CommunicationChannel.EMAIL, email: 'kojo@example.com' }),
        expect.objectContaining({ guardianId: 'g2', channel: CommunicationChannel.IN_APP, userId: 'user-g2' }),
      ]),
    );
  });

  it('scopes a class broadcast to active enrollments in that class', async () => {
    await service.preview(schoolId, {
      content: 'Sports day is on Friday.',
      channels: ['SMS'],
      audience: { type: 'CLASS', classId: 'class-1', sectionId: 'section-1' },
    });

    const query = prisma.guardian.findMany.mock.calls[0][0];
    expect(query.where.students.some.student).toMatchObject({
      schoolId,
      enrollments: {
        some: {
          schoolId,
          classId: { in: ['class-1'] },
          sectionId: 'section-1',
          status: 'ACTIVE',
        },
      },
    });
  });

  it('refuses a send the school cannot pay for in SMS credits', async () => {
    prisma.school.findUnique.mockResolvedValue({ smsCreditBalance: 0 });

    await expect(
      service.send(schoolId, authorId, {
        content: 'Fees are due.',
        channels: ['SMS'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.guardianMessage.create).not.toHaveBeenCalled();
  });

  it('refuses when nobody in the audience has the selected contact details', async () => {
    prisma.guardian.findMany.mockResolvedValue([
      {
        id: 'g3',
        firstName: 'No',
        lastName: 'Contact',
        phone: null,
        email: null,
        userId: null,
        user: null,
        _count: { students: 1 },
      },
    ]);

    await expect(
      service.send(schoolId, authorId, { content: 'Hello', channels: ['SMS'] }),
    ).rejects.toThrow(/None of the selected guardians/);
  });

  it('delivers inline when Redis is unavailable', async () => {
    queue.add.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));

    const result = await service.send(schoolId, authorId, {
      content: 'Sports day is Friday.',
      channels: ['EMAIL'],
    });

    expect(result.recipients).toBe(2);
    expect(delivery.deliver).toHaveBeenCalledTimes(2);
  });

  it('requires a content body', async () => {
    await expect(service.send(schoolId, authorId, { channels: ['SMS'] })).rejects.toThrow(
      /Write the message/,
    );
  });

  it('previews reachable counts and the SMS credit cost before sending', async () => {
    const preview = await service.preview(schoolId, {
      content: 'A short note.',
      channels: ['SMS', 'EMAIL', 'IN_APP'],
      audience: { type: 'ALL' },
    });

    expect(preview).toMatchObject({
      guardians: 2,
      withPhone: 1,
      withEmail: 2,
      withPortalAccount: 1,
      smsSegments: 1,
      smsCreditsRequired: 1,
      recipients: { sms: 1, email: 2, inApp: 1 },
    });
  });
});
