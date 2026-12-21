import { Module } from '@nestjs/common';
import { AiConfigurationService } from './configuration/ai-configuration.service';
import { AiSchoolConfigService } from './configuration/ai-school-config.service';
import { AiEntitlementService } from './entitlement/ai-entitlement.service';
import { AiUsageService } from './usage/ai-usage.service';
import { AiRateLimitService } from './gateway/ai-rate-limit.service';
import { AiGatewayService } from './gateway/ai-gateway.service';
import { AiController } from './ai.controller';
import { SuperAdminAiController } from '../super-admin/controllers/super-admin-ai.controller';

@Module({
  controllers: [AiController, SuperAdminAiController],
  providers: [
    AiConfigurationService,
    AiSchoolConfigService,
    AiEntitlementService,
    AiUsageService,
    AiRateLimitService,
    AiGatewayService,
  ],
  exports: [
    AiConfigurationService,
    AiSchoolConfigService,
    AiEntitlementService,
    AiUsageService,
    AiRateLimitService,
    AiGatewayService,
  ],
})
export class AiModule {}
