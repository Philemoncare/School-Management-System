import { Module } from '@nestjs/common';
import { SmsService } from './sms.service';
import { SmsController } from './sms.controller';
import { SchoolSmsController } from './school-sms.controller';
import { SchoolSmsIdentityService } from './school-sms-identity.service';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule],
  providers: [SmsService, SchoolSmsIdentityService],
  controllers: [SmsController, SchoolSmsController],
  exports: [SmsService, SchoolSmsIdentityService],
})
export class SmsModule {}
