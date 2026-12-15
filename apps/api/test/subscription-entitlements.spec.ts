import { SubscriptionStatus } from '@prisma/client';
import { SubscriptionsService } from '../src/subscriptions/subscriptions.service';

/**
 * Feature access decides whether a school can message at all. The billing
 * policy allows access during a trial and through the documented grace window,
 * so the guard is pinned against those states rather than "ACTIVE only".
 */
describe('SubscriptionsService.checkFeature', () => {
  const schoolId = 'school-1';
  let prisma: any;
  let service: SubscriptionsService;

  const subscription = (overrides: Record<string, any> = {}) => ({
    id: 'sub-1',
    schoolId,
    status: SubscriptionStatus.ACTIVE,
    trialEnd: null,
    currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    plan: { id: 'plan-1', features: {} },
    ...overrides,
  });

  beforeEach(() => {
    process.env.SUBSCRIPTION_GRACE_DAYS = '7';
    prisma = {
      schoolSubscription: { findUnique: jest.fn().mockResolvedValue(subscription()) },
      featureFlagOverride: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    service = new SubscriptionsService(prisma as any, {} as any, {} as any, undefined as any);
  });

  it('denies messaging when the school has no subscription', async () => {
    prisma.schoolSubscription.findUnique.mockResolvedValue(null);
    await expect(service.checkFeature(schoolId, 'messaging')).resolves.toBe(false);
  });

  it('allows an active subscription', async () => {
    await expect(service.checkFeature(schoolId, 'messaging')).resolves.toBe(true);
  });

  it('allows a trial that has not ended', async () => {
    prisma.schoolSubscription.findUnique.mockResolvedValue(
      subscription({
        status: SubscriptionStatus.TRIALING,
        trialEnd: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      }),
    );
    await expect(service.checkFeature(schoolId, 'messaging')).resolves.toBe(true);
  });

  it('denies an expired trial beyond the grace window', async () => {
    prisma.schoolSubscription.findUnique.mockResolvedValue(
      subscription({
        status: SubscriptionStatus.TRIALING,
        trialEnd: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      }),
    );
    await expect(service.checkFeature(schoolId, 'messaging')).resolves.toBe(false);
  });

  it('allows a past-due subscription inside the grace window', async () => {
    prisma.schoolSubscription.findUnique.mockResolvedValue(
      subscription({
        status: SubscriptionStatus.PAST_DUE,
        currentPeriodEnd: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      }),
    );
    await expect(service.checkFeature(schoolId, 'messaging')).resolves.toBe(true);
  });

  it('denies a past-due subscription after the grace window', async () => {
    prisma.schoolSubscription.findUnique.mockResolvedValue(
      subscription({
        status: SubscriptionStatus.PAST_DUE,
        currentPeriodEnd: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      }),
    );
    await expect(service.checkFeature(schoolId, 'messaging')).resolves.toBe(false);
  });

  it('denies suspended and cancelled subscriptions', async () => {
    for (const status of [SubscriptionStatus.SUSPENDED, SubscriptionStatus.CANCELLED]) {
      prisma.schoolSubscription.findUnique.mockResolvedValue(subscription({ status }));
      await expect(service.checkFeature(schoolId, 'messaging')).resolves.toBe(false);
    }
  });

  it('honours an explicit plan flag', async () => {
    prisma.schoolSubscription.findUnique.mockResolvedValue(
      subscription({ plan: { id: 'plan-1', features: { messaging: false } } }),
    );
    await expect(service.checkFeature(schoolId, 'messaging')).resolves.toBe(false);
  });

  it('lets a per-school override win over the plan', async () => {
    prisma.schoolSubscription.findUnique.mockResolvedValue(
      subscription({ plan: { id: 'plan-1', features: { messaging: false } } }),
    );
    prisma.featureFlagOverride.findFirst.mockResolvedValue({ isEnabled: true });
    await expect(service.checkFeature(schoolId, 'messaging')).resolves.toBe(true);
  });
});
