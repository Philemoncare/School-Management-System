import { Module } from '@nestjs/common';
import { TeachersService } from './teachers.service';
import { TeachersController } from './teachers.controller';
import { TeacherDutyService } from './teacher-duty.service';
import { TeacherDutyController } from './teacher-duty.controller';
import { TeacherAssignmentsService } from './teacher-assignments.service';
import { TeacherAssignmentsController } from './teacher-assignments.controller';
import { TeacherPortalService } from './teacher-portal.service';
import { TeacherPortalController } from './teacher-portal.controller';
import { TeacherTaskService } from './teacher-task.service';
import { TeacherTaskController } from './teacher-task.controller';
import { TeacherQualificationModule } from './teacher-qualification.module';
import { TeacherCertificationModule } from './teacher-certification.module';
import { TeacherDocumentModule } from './teacher-document.module';

@Module({
  controllers: [
    TeachersController,
    TeacherDutyController,
    TeacherAssignmentsController,
    TeacherPortalController,
    TeacherTaskController,
  ],
  providers: [
    TeachersService,
    TeacherDutyService,
    TeacherAssignmentsService,
    TeacherPortalService,
    TeacherTaskService,
  ],
  imports: [
    TeacherQualificationModule,
    TeacherCertificationModule,
    TeacherDocumentModule,
  ],
  exports: [
    TeachersService,
    TeacherDutyService,
    TeacherAssignmentsService,
    TeacherPortalService,
    TeacherTaskService,
  ],
})
export class TeachersModule {}
