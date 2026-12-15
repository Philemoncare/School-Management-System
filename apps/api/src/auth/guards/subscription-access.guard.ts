import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { isPlatformSuperAdmin } from '../platform-roles';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Backend enforcement of the school's subscription access policy.
 *
 * Platform operators are exempt. Tenant-scoped requests are allowed for billing
 * and renewal while a lapsed subscription (expired, suspended, cancelled, or
 * past the configured grace window) is restricted to read-only-safe account
 * endpoints. Records are never deleted; a verified renewal restores access
 * because this evaluates the live subscription row on every request.
 */
@Injectable()
export class SubscriptionAccessGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) return true;
    if (isPlatformSuperAdmin(user.roles ?? [])) return true;

    const rawPath = String(request.path || request.url || '').split('?')[0];
    const path = rawPath.replace(/^\/api\/v1/, '') || '/';
    if (path.startsWith('/super-admin')) return true;

    // Billing/renewal, authentication, appearance and notifications stay
    // reachable even when school operations are restricted.
    const allowedPrefixes = [
      '/auth',
      '/subscriptions',
      '/webhooks',
      '/school-profile/appearance',
      '/notifications',
      '/health',
    ];
    if (
      path === '/schools/me' ||
      allowedPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
    ) {
      return true;
    }

    const rawSchoolId = request.headers['x-school-id'];
    const schoolId = Array.isArray(rawSchoolId) ? rawSchoolId[0] : rawSchoolId;
    if (typeof schoolId !== 'string' || !schoolId.trim()) return true;

    const subscription = await this.prisma.schoolSubscription.findUnique({
      where: { schoolId: schoolId.trim() },
      include: { plan: { select: { gracePeriodDays: true } } },
    });
    if (!subscription) return true;

    const now = Date.now();
    const configuredGrace =
      subscription.gracePeriodDays ??
      subscription.plan?.gracePeriodDays ??
      Number(process.env.SUBSCRIPTION_GRACE_DAYS ?? 7);
    const graceDays = Number.isFinite(configuredGrace)
      ? Math.max(0, Number(configuredGrace))
      : 7;
    const graceMs = graceDays * DAY_MS;

    let restricted = false;

    if (
      subscription.status === SubscriptionStatus.EXPIRED ||
      subscription.status === SubscriptionStatus.SUSPENDED ||
      subscription.status === SubscriptionStatus.PENDING
    ) {
      restricted = true;
    } else if (subscription.status === SubscriptionStatus.CANCELLED) {
      const end = subscription.currentPeriodEnd?.getTime() ?? 0;
      const endedAt = subscription.endedAt?.getTime() ?? null;
      restricted = now >= end || (endedAt !== null && endedAt <= now);
    } else if (subscription.status === SubscriptionStatus.TRIALING) {
      const end = subscription.trialEnd?.getTime() ?? subscription.currentPeriodEnd?.getTime() ?? 0;
      restricted = end > 0 && now > end + graceMs;
    } else if (
      subscription.status === SubscriptionStatus.ACTIVE ||
      subscription.status === SubscriptionStatus.PAST_DUE
    ) {
      const end = subscription.currentPeriodEnd?.getTime() ?? 0;
      if (subscription.status === SubscriptionStatus.PAST_DUE) {
        restricted = end > 0 && now > end + graceMs;
      } else {
        // ACTIVE subscriptions past period end + grace are restricted even if
        // the hourly lifecycle sweep has not run yet.
        restricted = end > 0 && now > end + graceMs;
      }
    }

    if (restricted) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'SUBSCRIPTION_EXPIRED',
        message:
          'Your school subscription has expired or is restricted. Renew it in Subscription & Billing to restore access.',
      });
    }

    return true;
  }
}
