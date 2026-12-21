import { Module } from '@nestjs/common';
import { StudentsService } from './students.service';
import { StudentsController } from './students.controller';
import { StudentImportService } from './student-import.service';
import { LifecycleService } from './lifecycle.service';
import { LifecycleController } from './lifecycle.controller';
import { StudentAccessService } from './student-access.service';
import { IdCardsModule } from '../id-cards/id-cards.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [IdCardsModule, StorageModule],
  controllers: [StudentsController, LifecycleController],
  providers: [StudentsService, StudentImportService, LifecycleService, StudentAccessService],
  exports: [StudentsService, LifecycleService, StudentAccessService],
})
export class StudentsModule {}
