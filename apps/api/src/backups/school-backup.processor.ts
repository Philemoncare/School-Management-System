import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { SchoolBackupsService } from './school-backups.service';

@Processor('school-backups')
export class SchoolBackupProcessor extends WorkerHost {
  private readonly logger = new Logger(SchoolBackupProcessor.name);

  constructor(private readonly backups: SchoolBackupsService) {
    super();
  }

  async process(job: Job): Promise<any> {
    if (job.name !== 'school-backup-scheduled') return { skipped: true };
    const result = await this.backups.runScheduledBackups();
    this.logger.log(`Scheduled school backups started: ${result.started}`);
    return result;
  }
}
