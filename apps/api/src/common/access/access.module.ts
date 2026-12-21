import { Global, Module } from '@nestjs/common';
import { TeacherAccessService } from './teacher-access.service';
import { PdfService } from '../pdf/pdf.service';
import { StorageModule } from '../../storage/storage.module';

@Global()
@Module({
  imports: [StorageModule],
  providers: [TeacherAccessService, PdfService],
  exports: [TeacherAccessService, PdfService],
})
export class AccessModule {}
