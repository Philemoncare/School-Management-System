import { Module } from '@nestjs/common';
import { TeacherDocumentController } from './teacher-document.controller';
import { TeacherDocumentService } from './teacher-document.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [PrismaModule, AuditModule, StorageModule],
  controllers: [TeacherDocumentController],
  providers: [TeacherDocumentService],
  exports: [TeacherDocumentService],
})
export class TeacherDocumentModule {}
