import { Module } from '@nestjs/common';
import { AiConfigurationService } from './configuration/ai-configuration.service';
import { AiSchoolConfigService } from './configuration/ai-school-config.service';
import { AiEntitlementService } from './entitlement/ai-entitlement.service';
import { AiUsageService } from './usage/ai-usage.service';
import { AiRateLimitService } from './gateway/ai-rate-limit.service';
import { AiConcurrencyService } from './gateway/ai-concurrency.service';
import { AiPromptsService } from './prompts/prompts.service';
import { AiGatewayService } from './gateway/ai-gateway.service';
import { AiAssistantService } from './assistant/ai-assistant.service';
import {
  ContentExtractionService,
  DocumentAnalysisService,
  ExaminationGenerationService,
  ExaminationQualityService,
  MarkingSchemeService,
  QuestionGenerationService,
  SummarisationService,
} from './features/academic-ai.services';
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
    AiConcurrencyService,
    AiPromptsService,
    AiGatewayService,
    AiAssistantService,
    DocumentAnalysisService,
    ContentExtractionService,
    QuestionGenerationService,
    ExaminationGenerationService,
    MarkingSchemeService,
    ExaminationQualityService,
    SummarisationService,
  ],
  exports: [
    AiConfigurationService,
    AiSchoolConfigService,
    AiEntitlementService,
    AiUsageService,
    AiRateLimitService,
    AiConcurrencyService,
    AiPromptsService,
    AiGatewayService,
    AiAssistantService,
    DocumentAnalysisService,
    ContentExtractionService,
    QuestionGenerationService,
    ExaminationGenerationService,
    MarkingSchemeService,
    ExaminationQualityService,
    SummarisationService,
  ],
})
export class AiModule {}
