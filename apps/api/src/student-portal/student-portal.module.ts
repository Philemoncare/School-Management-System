import { Module } from '@nestjs/common';
import { StudentPortalController } from './student-portal.controller';
import { StudentPortalService } from './student-portal.service';
import { StudentsModule } from '../students/students.module';
import { AuditModule } from '../audit/audit.module';
import { StudentProgressModule } from '../student-progress/student-progress.module';
import { ResultsModule } from '../results/results.module';

@Module({
  imports: [StudentsModule, AuditModule, StudentProgressModule, ResultsModule],
  controllers: [StudentPortalController],
  providers: [StudentPortalService],
})
export class StudentPortalModule {}
