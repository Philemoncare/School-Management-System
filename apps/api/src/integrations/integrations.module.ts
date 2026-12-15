import { Module, Global } from '@nestjs/common';
import { IntegrationStatusService } from '../common/services/integration-status.service';
import { IntegrationsController } from './integrations.controller';
import { SmsModule } from '../sms/sms.module';

@Global()
@Module({
  imports: [SmsModule],
  controllers: [IntegrationsController],
  providers: [IntegrationStatusService],
  exports: [IntegrationStatusService],
})
export class IntegrationsModule {}
