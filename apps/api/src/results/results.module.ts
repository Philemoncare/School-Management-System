import { Module } from '@nestjs/common';
import { ResultsService } from './results.service';
import { ResultsController } from './results.controller';

import { ResultCalculationService } from './result-calculation.service';
import { ReportCardService } from './report-card.service';
import { PerformanceService } from './performance.service';
import { PerformanceController } from './performance.controller';
import { PerformancePublicController } from './performance-public.controller';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule],
  controllers: [ResultsController, PerformanceController, PerformancePublicController],
  providers: [ResultsService, ResultCalculationService, ReportCardService, PerformanceService],
  exports: [ResultsService, ResultCalculationService, ReportCardService, PerformanceService],
})
export class ResultsModule {}
