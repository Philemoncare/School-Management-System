import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PerformanceService } from './performance.service';

@Processor('performance-reports')
export class PerformanceReportProcessor extends WorkerHost {
  private readonly logger = new Logger(PerformanceReportProcessor.name);

  constructor(private readonly performance: PerformanceService) {
    super();
  }

  async process(job: Job): Promise<any> {
    if (job.name !== 'performance-report-scheduled') return { skipped: true };
    const result = await this.performance.runScheduledPerformanceReports();
    this.logger.log(
      `Scheduled guardian performance reports: ${result.sharesCreated} sent, ${result.skippedNoData} skipped (no data), ${result.skippedDuplicate} skipped (duplicate), ${result.errors} errors`,
    );
    return result;
  }
}
