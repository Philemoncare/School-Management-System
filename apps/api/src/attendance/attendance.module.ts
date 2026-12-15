import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { redisConnectionConfig } from '../redis/redis-connection';
import { AttendanceService } from './attendance.service';
import { AttendanceController } from './attendance.controller';
import { AttendancePolicyService } from './attendance-policy.service';
import { BiometricService } from './biometric.service';
import { BiometricController } from './biometric.controller';
import { BiometricIngestController } from './biometric-ingest.controller';
import { BiometricAdmsController } from './biometric-adms.controller';
import { AttendanceAutomationService } from './attendance-automation.service';
import { AttendanceNotificationService } from './attendance-notification.service';
import { AttendanceNotificationController } from './attendance-notification.controller';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'notifications',
      connection: redisConnectionConfig(),
    }),
  ],
  controllers: [
    AttendanceController,
    AttendanceNotificationController,
    BiometricController,
    BiometricIngestController,
    BiometricAdmsController,
  ],
  providers: [
    AttendanceService,
    AttendancePolicyService,
    BiometricService,
    AttendanceAutomationService,
    AttendanceNotificationService,
  ],
  exports: [
    AttendanceService,
    AttendancePolicyService,
    BiometricService,
    AttendanceNotificationService,
  ],
})
export class AttendanceModule {}
