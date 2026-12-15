import { Module } from '@nestjs/common';
import { SmsService } from './sms.service';
import { SmsController } from './sms.controller';
import { SchoolSmsController } from './school-sms.controller';
import { SchoolSmsIdentityService } from './school-sms-identity.service';
import { SmsGatewaySettingsService } from './sms-gateway-settings.service';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule],
  providers: [SmsService, SchoolSmsIdentityService, SmsGatewaySettingsService],
  controllers: [SmsController, SchoolSmsController],
  exports: [SmsService, SchoolSmsIdentityService, SmsGatewaySettingsService],
})
export class SmsModule {}
