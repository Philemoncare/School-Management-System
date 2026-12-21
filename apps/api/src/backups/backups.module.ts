import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { redisConnectionConfig } from '../redis/redis-connection';
import { StorageModule } from '../storage/storage.module';
import { SchoolBackupsController } from './school-backups.controller';
import { SuperAdminSchoolBackupsController } from './super-admin-school-backups.controller';
import { SchoolBackupsService } from './school-backups.service';
import { SchoolBackupSchedulerService } from './school-backup-scheduler.service';
import { SchoolBackupProcessor } from './school-backup.processor';

@Module({
  imports: [
    StorageModule,
    BullModule.registerQueue({
      name: 'school-backups',
      connection: redisConnectionConfig(),
    }),
  ],
  controllers: [SchoolBackupsController, SuperAdminSchoolBackupsController],
  providers: [SchoolBackupsService, SchoolBackupSchedulerService, SchoolBackupProcessor],
  exports: [SchoolBackupsService],
})
export class BackupsModule {}
