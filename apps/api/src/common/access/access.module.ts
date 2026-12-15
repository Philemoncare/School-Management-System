import { Global, Module } from '@nestjs/common';
import { TeacherAccessService } from './teacher-access.service';
import { PdfService } from '../pdf/pdf.service';

@Global()
@Module({
  providers: [TeacherAccessService, PdfService],
  exports: [TeacherAccessService, PdfService],
})
export class AccessModule {}
