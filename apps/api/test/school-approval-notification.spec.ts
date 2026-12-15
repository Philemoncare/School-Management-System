import { SchoolStatus } from '@prisma/client';
import { SuperAdminService } from '../src/super-admin/super-admin.service';

/**
 * Approval is the first moment a tenant can use the workspace, so the platform
 * must tell the school admin through email AND SMS. These tests pin that the
 * notifications are attempted, persisted, and never roll the approval back
 * when a provider fails.
 */
describe('SuperAdminService school approval notification', () => {
  const school = {
    id: 'school-1',
    name: 'High School Observer',
    code: 'HSO',
    email: 'school@example.com',
    phone: null as string | null,
    status: SchoolStatus.PENDING,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const admin = {
    userId: 'user-1',
    user: {
      id: 'user-1',
      email: 'admin@example.com',
      phone: '0533680823',
      firstName: 'Melabah',
      lastName: 'Observer',
      isActive: true,
    },
  };

  function build(
    overrides: { admins?: any[]; email?: any; sms?: any; school?: any } = {},
  ) {
    const record = overrides.school ?? school;
    const prisma: any = {
      school: {
        findUnique: jest.fn(async () => record),
        update: jest.fn(async ({ data }: any) => ({ ...record, ...data })),
      },
      userRole: {
        findMany: jest.fn(async () => overrides.admins ?? [admin]),
      },
      notification: {
        create: jest.fn(async ({ data }: any) => ({ id: 'notification-1', ...data })),
      },
      schoolSubscription: {
        findUnique: jest.fn(async () => null),
      },
      subscriptionPlan: {
        findFirst: jest.fn(async () => null),
      },
    };
    prisma.$transaction = jest.fn(async (callback: any) => callback(prisma));

    const audit = { log: jest.fn(async () => undefined) };
    const emailProvider = {
      send:
        overrides.email ??
        jest.fn(async () => ({ success: true, reference: 'email-ref' })),
    };
    const smsProvider = {
      send:
        overrides.sms ??
        jest.fn(async () => ({ success: true, reference: 'sms-ref' })),
    };

    const service = new SuperAdminService(
      prisma,
      audit as any,
      emailProvider as any,
      smsProvider as any,
      {} as any,
      {} as any,
      {} as any,
      undefined as any,
    );

    return { service, prisma, audit, emailProvider, smsProvider };
  }

  it('emails and texts the school admin, then stores an in-app copy', async () => {
    const { service, prisma, emailProvider, smsProvider } = build();

    const result: any = await service.updateSchoolStatus(
      school.id,
      SchoolStatus.ACTIVE,
      'operator-1',
    );

    expect(result.status).toBe(SchoolStatus.ACTIVE);
    expect(emailProvider.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'admin@example.com' }),
    );
    expect(smsProvider.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: '0533680823' }),
    );
    expect(result.approvalNotification).toMatchObject({
      recipients: 1,
      emailSent: 1,
      emailFailed: 0,
      emailSkipped: 0,
      smsSent: 1,
      smsFailed: 0,
      smsSkipped: 0,
    });

    const notification = prisma.notification.create.mock.calls[0][0].data;
    expect(notification).toMatchObject({
      schoolId: school.id,
      userId: admin.user.id,
      notificationType: 'SCHOOL_APPROVAL',
    });
    const channels = notification.deliveries.create.map((item: any) => item.channel);
    expect(channels).toEqual(expect.arrayContaining(['IN_APP', 'EMAIL', 'SMS']));
    const sms = notification.deliveries.create.find((item: any) => item.channel === 'SMS');
    expect(sms).toMatchObject({ status: 'SENT', providerRef: 'sms-ref' });
  });

  it('falls back to the school phone when the admin has none', async () => {
    const adminWithoutPhone = {
      ...admin,
      user: { ...admin.user, phone: null },
    };
    const { service, smsProvider } = build({
      admins: [adminWithoutPhone],
      school: { ...school, phone: '+233240000000' },
    });

    const result: any = await service.updateSchoolStatus(
      school.id,
      SchoolStatus.ACTIVE,
      'operator-1',
    );

    expect(smsProvider.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: '+233240000000' }),
    );
    expect(result.approvalNotification.smsSent).toBe(1);
  });

  it('reports missing contact details instead of failing the approval', async () => {
    const adminWithoutContact = {
      ...admin,
      user: { ...admin.user, email: null, phone: null },
    };
    const { service, prisma, emailProvider, smsProvider } = build({
      admins: [adminWithoutContact],
      school: { ...school, email: null, phone: null },
    });

    const result: any = await service.updateSchoolStatus(
      school.id,
      SchoolStatus.ACTIVE,
      'operator-1',
    );

    expect(result.status).toBe(SchoolStatus.ACTIVE);
    expect(emailProvider.send).not.toHaveBeenCalled();
    expect(smsProvider.send).not.toHaveBeenCalled();
    expect(result.approvalNotification).toMatchObject({
      emailSkipped: 1,
      smsSkipped: 1,
    });
    // The in-app copy still exists, so the admin sees the approval on next login.
    expect(prisma.notification.create).toHaveBeenCalled();
  });

  it('keeps the approval when the email provider throws', async () => {
    const { service, prisma } = build({
      email: jest.fn(async () => {
        throw new Error('SMTP is down');
      }),
    });

    const result: any = await service.updateSchoolStatus(
      school.id,
      SchoolStatus.ACTIVE,
      'operator-1',
    );

    expect(result.status).toBe(SchoolStatus.ACTIVE);
    expect(result.approvalNotification).toMatchObject({
      emailSent: 0,
      emailFailed: 1,
      smsSent: 1,
    });
    expect(prisma.school.update).toHaveBeenCalledWith({
      where: { id: school.id },
      data: { status: SchoolStatus.ACTIVE },
    });
  });

  it('saves a phone supplied at approval time so the SMS can go out', async () => {
    const adminWithoutPhone = {
      ...admin,
      user: { ...admin.user, phone: null },
    };
    const { service, prisma, smsProvider } = build({
      admins: [adminWithoutPhone],
      school: { ...school, phone: null },
    });

    const result: any = await service.updateSchoolStatus(
      school.id,
      SchoolStatus.ACTIVE,
      'operator-1',
      undefined,
      '0244000111',
    );

    expect(prisma.school.update).toHaveBeenCalledWith({
      where: { id: school.id },
      data: { status: SchoolStatus.ACTIVE, phone: '0244000111' },
    });
    expect(smsProvider.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: '0244000111' }),
    );
    expect(result.approvalNotification.smsSent).toBe(1);
  });

  it('resends the notice for an active school without touching billing', async () => {
    const { service, prisma, smsProvider, emailProvider, audit } = build({
      school: { ...school, status: SchoolStatus.ACTIVE },
    });
    prisma.schoolSubscription.findUnique.mockResolvedValue({
      trialEnd: new Date('2027-01-15T00:00:00.000Z'),
    });

    const result: any = await service.resendApprovalNotification(
      school.id,
      'operator-1',
    );

    expect(result).toMatchObject({ emailSent: 1, smsSent: 1 });
    expect(emailProvider.send).toHaveBeenCalled();
    expect(smsProvider.send).toHaveBeenCalled();
    expect(prisma.school.update).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'SCHOOL_APPROVAL_NOTICE_RESENT' }),
    );
  });
});
