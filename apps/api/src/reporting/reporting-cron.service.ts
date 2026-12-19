import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { isValidTimezone } from '../common/utils/localization';

@Injectable()
export class ReportingCronService implements OnModuleInit {
  private readonly logger = new Logger(ReportingCronService.name);

  constructor(
    private prisma: PrismaService,
    @InjectQueue('reports') private reportQueue: Queue,
  ) {}

  async onModuleInit() {
    try {
      await Promise.race([
        (async () => {
          await this.syncSchedules();
          await this.setupSnapshotCron();
        })(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Cron queue timeout')), 1000)),
      ]);
    } catch {
      // Safely ignore queue error/timeout if Redis is offline
    }
  }

  async setupSnapshotCron() {
    // Run daily snapshots at midnight UTC
    await this.reportQueue.upsertJobScheduler(
      'periodic-snapshots',
      { pattern: '0 0 * * *' },
      {
        name: 'periodic-snapshots',
        data: {},
        opts: { removeOnComplete: true },
      },
    );
  }

  async syncSchedules() {
    const schedules = await this.prisma.reportSchedule.findMany({
      where: { isActive: true },
    });

    for (const schedule of schedules) {
      try {
        const cron = this.mapFrequencyToCron(schedule);
        const timezone =
          schedule.timezone && isValidTimezone(schedule.timezone) ? schedule.timezone : 'UTC';
        await this.reportQueue.upsertJobScheduler(
          `schedule-${schedule.id}`,
          {
            pattern: cron,
            tz: timezone,
          },
          {
            name: 'scheduled-report',
            data: { scheduleId: schedule.id },
            opts: { removeOnComplete: true },
          },
        );
      } catch (error: any) {
        this.logger.warn(
          `Skipping report schedule ${schedule.id}: ${error?.message || error}`,
        );
      }
    }
  }

  mapFrequencyToCron(schedule: any): string {
    const { frequency, time, dayOfWeek, dayOfMonth } = schedule || {};
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time || ''));
    if (!match) {
      throw new Error('Schedule time must use 24-hour HH:mm format.');
    }
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    const weekDay =
      Number.isInteger(Number(dayOfWeek)) && Number(dayOfWeek) >= 0 && Number(dayOfWeek) <= 6
        ? Number(dayOfWeek)
        : 1;
    const monthDay =
      Number.isInteger(Number(dayOfMonth)) && Number(dayOfMonth) >= 1 && Number(dayOfMonth) <= 28
        ? Number(dayOfMonth)
        : 1;

    switch (String(frequency || '').toUpperCase()) {
      case 'DAILY':
        return `${minute} ${hour} * * *`;
      case 'WEEKLY':
        return `${minute} ${hour} * * ${weekDay}`;
      case 'MONTHLY':
        return `${minute} ${hour} ${monthDay} * *`;
      case 'QUARTERLY':
        return `${minute} ${hour} ${monthDay} */3 *`;
      case 'TERMLY':
        // Schools typically run three terms per year; run on the configured
        // day in January, April and September.
        return `${minute} ${hour} ${monthDay} 1,4,9 *`;
      case 'ANNUALLY':
        return `${minute} ${hour} ${monthDay} 1 *`;
      default:
        throw new Error(`Unsupported schedule frequency: ${frequency}`);
    }
  }
}
