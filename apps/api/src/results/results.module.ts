import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { redisConnectionConfig } from '../redis/redis-connection';
import { ResultsService } from './results.service';
import { ResultsController } from './results.controller';

import { ResultCalculationService } from './result-calculation.service';
import { ReportCardService } from './report-card.service';
import { PerformanceService } from './performance.service';
import { PerformanceController } from './performance.controller';
import { PerformancePublicController } from './performance-public.controller';
import { PerformanceReportSchedulerService } from './performance-report-scheduler.service';
import { PerformanceReportProcessor } from './performance-report.processor';
import { AuditModule } from '../audit/audit.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [
    AuditModule,
    StorageModule,
    BullModule.registerQueue({
      name: 'performance-reports',
      connection: redisConnectionConfig(),
    }),
  ],
  controllers: [ResultsController, PerformanceController, PerformancePublicController],
  providers: [
    ResultsService,
    ResultCalculationService,
    ReportCardService,
    PerformanceService,
    PerformanceReportSchedulerService,
    PerformanceReportProcessor,
  ],
  exports: [ResultsService, ResultCalculationService, ReportCardService, PerformanceService],
})
export class ResultsModule {}
