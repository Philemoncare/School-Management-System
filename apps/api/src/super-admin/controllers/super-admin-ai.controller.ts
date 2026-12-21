import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { PLATFORM_READ_ROLES, PLATFORM_SUPER_ROLES } from '../../auth/platform-roles';
import { AiConfigurationService } from '../../ai/configuration/ai-configuration.service';
import { AiSchoolConfigService } from '../../ai/configuration/ai-school-config.service';
import { AiUsageService } from '../../ai/usage/ai-usage.service';
import { AiPromptsService } from '../../ai/prompts/prompts.service';
import {
  CreateAiProviderDto,
  UpdateAiPlatformSettingsDto,
  UpdateAiProviderDto,
  UpdateAiSchoolConfigDto,
  UpsertAiModelDto,
  UpsertAiTaskRouteDto,
} from '../../ai/dto/ai-config.dto';
import { ActivateAiPromptVersionDto, CreateAiPromptVersionDto } from '../../ai/dto/ai-runtime.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('super-admin/ai')
export class SuperAdminAiController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AiConfigurationService,
    private readonly schoolConfig: AiSchoolConfigService,
    private readonly usage: AiUsageService,
    private readonly prompts: AiPromptsService,
  ) {}

  @Get('overview')
  async overview(@Query('periodKey') periodKey?: string) {
    const [platform, periodUsage, totals] = await Promise.all([
      this.config.platformStatus(),
      this.usage.platformUsage(periodKey || undefined as any),
      Promise.all([
        this.prisma.aiConversation.count(),
        this.prisma.aiRun.count(),
        this.prisma.aiActionProposal.count({ where: { status: 'PENDING' } }),
      ]),
    ]);
    return { ...platform, usage: periodUsage, counts: { conversations: totals[0], runs: totals[1], pendingProposals: totals[2] } };
  }

  @Get('settings')
  getSettings() {
    return this.config.getPlatformSettings();
  }

  @Put('settings')
  @Roles(...PLATFORM_SUPER_ROLES)
  updateSettings(@CurrentUser() user: any, @Body() dto: UpdateAiPlatformSettingsDto) {
    return this.config.updatePlatformSettings(user.id, dto);
  }

  // ---------- providers ----------

  @Get('providers')
  listProviders() {
    return this.config.listProviders();
  }

  @Post('providers')
  @Roles(...PLATFORM_SUPER_ROLES)
  createProvider(@CurrentUser() user: any, @Body() dto: CreateAiProviderDto) {
    return this.config.createProvider(user.id, dto);
  }

  @Put('providers/:id')
  @Roles(...PLATFORM_SUPER_ROLES)
  updateProvider(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: UpdateAiProviderDto) {
    return this.config.updateProvider(user.id, id, dto);
  }

  @Delete('providers/:id')
  @Roles(...PLATFORM_SUPER_ROLES)
  deleteProvider(@CurrentUser() user: any, @Param('id') id: string) {
    return this.config.deleteProvider(user.id, id);
  }

  @Post('providers/:id/test')
  @Roles(...PLATFORM_SUPER_ROLES)
  testProvider(@CurrentUser() user: any, @Param('id') id: string) {
    return this.config.testProvider(user.id, id);
  }

  // ---------- models ----------

  @Get('models')
  listModels(@Query('includeDisabled') includeDisabled?: string) {
    return this.config.listModels(includeDisabled === 'true');
  }

  @Post('models')
  @Roles(...PLATFORM_SUPER_ROLES)
  upsertModel(@CurrentUser() user: any, @Body() dto: UpsertAiModelDto) {
    return this.config.upsertModel(user.id, dto);
  }

  @Delete('models/:id')
  @Roles(...PLATFORM_SUPER_ROLES)
  deleteModel(@CurrentUser() user: any, @Param('id') id: string) {
    return this.config.deleteModel(user.id, id);
  }

  // ---------- task routes ----------

  @Get('routes')
  listRoutes(@Query('includeDisabled') includeDisabled?: string) {
    return this.config.listRoutes(includeDisabled === 'true');
  }

  @Post('routes')
  @Roles(...PLATFORM_SUPER_ROLES)
  upsertRoute(@CurrentUser() user: any, @Body() dto: UpsertAiTaskRouteDto) {
    return this.config.upsertRoute(user.id, dto);
  }

  @Delete('routes/:taskKey')
  @Roles(...PLATFORM_SUPER_ROLES)
  deleteRoute(@CurrentUser() user: any, @Param('taskKey') taskKey: string) {
    return this.config.deleteRoute(user.id, taskKey);
  }

  // ---------- prompts ----------

  @Get('prompts')
  listPrompts(@Query('includeInactive') includeInactive?: string) {
    return this.prompts.listSummaries(includeInactive === 'true');
  }

  @Get('prompts/:promptKey')
  promptVersions(@Param('promptKey') promptKey: string) {
    return this.prompts.listVersions(promptKey);
  }

  @Post('prompts')
  @Roles(...PLATFORM_SUPER_ROLES)
  createPromptVersion(@CurrentUser() user: any, @Body() dto: CreateAiPromptVersionDto) {
    return this.prompts.upsertVersion(user.id, dto);
  }

  @Put('prompts/:promptKey/active')
  @Roles(...PLATFORM_SUPER_ROLES)
  activatePrompt(@CurrentUser() user: any, @Param('promptKey') promptKey: string, @Body() dto: ActivateAiPromptVersionDto) {
    if (!dto.version) {
      return this.prompts.deactivateAll(user.id, promptKey);
    }
    return this.prompts.setActive(user.id, promptKey, dto.version);
  }

  // ---------- per-school control ----------

  @Get('schools/:schoolId/config')
  async getSchoolConfig(@Param('schoolId') schoolId: string) {
    const school = await this.prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
    if (!school) throw new NotFoundException('School not found.');
    const [config, usageSummary] = await Promise.all([
      this.schoolConfig.get(schoolId),
      this.usage.schoolUsageSummary(schoolId),
    ]);
    return { school, config: config || { schoolId, enabled: false }, usage: usageSummary };
  }

  @Put('schools/:schoolId/config')
  @Roles(...PLATFORM_SUPER_ROLES)
  async updateSchoolConfig(
    @Param('schoolId') schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: UpdateAiSchoolConfigDto,
  ) {
    const school = await this.prisma.school.findUnique({ where: { id: schoolId }, select: { id: true } });
    if (!school) throw new NotFoundException('School not found.');
    return this.schoolConfig.upsert(schoolId, user.id, dto);
  }

  @Get('usage')
  usageReport(@Query('periodKey') periodKey?: string) {
    return this.usage.platformUsage(periodKey || (undefined as any));
  }
}
