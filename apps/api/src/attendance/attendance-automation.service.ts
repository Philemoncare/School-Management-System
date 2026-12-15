import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AttendancePolicyService } from './attendance-policy.service';
import { BiometricService } from './biometric.service';
import { AttendanceNotificationService } from './attendance-notification.service';
import { minutesSinceMidnight, schoolDateKey } from './biometric.utils';

function clockMinutes(value?: string | null): number | null {
  const match = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Applies each school's configured automatic-absence rule once per school-local
 * day after its attendance deadline. Schools opt in with `autoAbsentEnabled`.
 */
@Injectable()
export class AttendanceAutomationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AttendanceAutomationService.name);
  private timer?: NodeJS.Timeout;
  private readonly lastRun = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly policyService: AttendancePolicyService,
    private readonly biometrics: BiometricService,
    @Optional() private readonly notifications?: AttendanceNotificationService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_ATTENDANCE_AUTOMATION === 'true') {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick().catch((error) => this.logger.warn(String(error?.message ?? error)));
    }, 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = new Date()) {
    try {
      await this.notifications?.flushDueBatches(now);
    } catch (error: any) {
      this.logger.warn(`Batched attendance alerts failed: ${error?.message ?? error}`);
    }

    const schools = await this.prisma.school.findMany({
      where: { attendanceAutoAbsentEnabled: true },
      select: { id: true },
    });

    for (const school of schools) {
      try {
        const policy = await this.policyService.getPolicy(school.id);
        if (!policy.autoAbsentEnabled) continue;
        const today = schoolDateKey(now, policy.timezone);
        if (this.lastRun.get(school.id) === today) continue;
        const deadline = clockMinutes(policy.deadlineTime) ?? 10 * 60;
        if (minutesSinceMidnight(now, policy.timezone) < deadline) continue;

        await this.biometrics.finalizeDay(school.id, {}, { id: 'system', roles: ['SYSTEM'] });
        this.lastRun.set(school.id, today);
      } catch (error: any) {
        this.logger.warn(
          `Automatic absence failed for school ${school.id}: ${error?.message ?? error}`,
        );
      }
    }
  }
}
