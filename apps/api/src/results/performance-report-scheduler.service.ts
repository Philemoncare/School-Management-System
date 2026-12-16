import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { PerformanceService } from './performance.service';

@Injectable()
export class PerformanceReportSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(PerformanceReportSchedulerService.name);

  constructor(
    @InjectQueue('performance-reports') private readonly queue: Queue,
    private readonly performance: PerformanceService,
  ) {}

  async onModuleInit() {
    try {
      await Promise.race([
        this.queue.upsertJobScheduler(
          'performance-report-hourly',
          { pattern: '0 * * * *', tz: 'UTC' },
          { name: 'performance-report-scheduled', data: {}, opts: { removeOnComplete: true } },
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Queue timeout')), 1500)),
      ]);
    } catch (error: any) {
      this.logger.warn(
        `Could not register the guardian performance report scheduler: ${error?.message || error}`,
      );
    }
  }
}
