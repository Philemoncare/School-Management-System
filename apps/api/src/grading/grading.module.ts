import { Module } from '@nestjs/common';
import { GradingService } from './grading.service';
import { GradingController } from './grading.controller';
import { PlatformGradingController } from './platform-grading.controller';
import { AssessmentStructuresService } from './assessment-structures.service';

@Module({
  controllers: [GradingController, PlatformGradingController],
  providers: [GradingService, AssessmentStructuresService],
  exports: [GradingService, AssessmentStructuresService],
})
export class GradingModule {}
