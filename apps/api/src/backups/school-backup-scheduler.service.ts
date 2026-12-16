import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { SchoolBackupsService } from './school-backups.service';

@Injectable()
export class SchoolBackupSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(SchoolBackupSchedulerService.name);

  constructor(
    @InjectQueue('school-backups') private readonly queue: Queue,
    private readonly backups: SchoolBackupsService,
  ) {}

  async onModuleInit() {
    try {
      await Promise.race([
        this.queue.upsertJobScheduler(
          'school-backup-daily',
          { pattern: '30 2 * * *', tz: 'UTC' },
          { name: 'school-backup-scheduled', data: {}, opts: { removeOnComplete: true } },
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Queue timeout')), 1500)),
      ]);
    } catch (error: any) {
      this.logger.warn(`Could not register the daily school backup scheduler: ${error?.message || error}`);
    }
  }
}
