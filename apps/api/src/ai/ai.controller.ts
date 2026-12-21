import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { SCHOOL_ROLES } from '../auth/platform-roles';
import { AiSchoolConfigService } from './configuration/ai-school-config.service';
import { AiConfigurationService } from './configuration/ai-configuration.service';
import { AiUsageService } from './usage/ai-usage.service';
import { AiAssistantService } from './assistant/ai-assistant.service';
import { AI_FEATURES } from './features/academic-ai.services';
import { UpdateAiSchoolConfigDto } from './dto/ai-config.dto';
import { AiChatDto } from './dto/ai-runtime.dto';

@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@Controller('ai')
export class AiController {
  constructor(
    private readonly config: AiConfigurationService,
    private readonly schoolConfig: AiSchoolConfigService,
    private readonly usage: AiUsageService,
    private readonly assistant: AiAssistantService,
  ) {}

  /** What the signed-in member may use; admins additionally see configuration. */
  @Get('status')
  async status(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
    const platform = await this.config.platformStatus();
    const memberStatus = await this.schoolConfig.statusFor(schoolId, user.roles || []);
    return {
      platformEnabled: platform.platformEnabled,
      platformConfigured: platform.configured,
      mockOnly: platform.mockOnly,
      school: await this.schoolConfig.get(schoolId),
      ...memberStatus,
    };
  }

  @Get('settings')
  @Roles(SCHOOL_ROLES.ADMIN, SCHOOL_ROLES.PRINCIPAL)
  async getSettings(@ActiveSchool() schoolId: string) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
    return (await this.schoolConfig.get(schoolId)) || { schoolId, enabled: false };
  }

  @Put('settings')
  @Roles(SCHOOL_ROLES.ADMIN)
  async updateSettings(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: UpdateAiSchoolConfigDto,
  ) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
    return this.schoolConfig.upsert(schoolId, user.id, dto);
  }

  @Get('usage')
  @Roles(SCHOOL_ROLES.ADMIN, SCHOOL_ROLES.PRINCIPAL)
  async getUsage(@ActiveSchool() schoolId: string) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
    return this.usage.schoolUsageSummary(schoolId);
  }

  /** Academic capabilities visible to this school, honouring entitlements. */
  @Get('features')
  async features(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
    const member = await this.schoolConfig.statusFor(schoolId, user.roles || []);
    const allowedTasks = new Set(
      (member?.tasks || []).filter((t: any) => t.allowed).map((t: any) => t.taskKey),
    );
    return Object.values(AI_FEATURES).map((feature) => ({
      key: feature.key,
      label: feature.label,
      taskKey: feature.taskKey,
      structured: feature.structured,
      enabled: allowedTasks.has(feature.taskKey),
    }));
  }

  @Post('chat')
  async chat(@ActiveSchool() schoolId: string, @CurrentUser() user: any, @Body() dto: AiChatDto) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
    return this.assistant.chat(schoolId, { id: user.id, roles: user.roles || [] }, dto);
  }

  @Get('conversations')
  async listConversations(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
    return this.assistant.listConversations(schoolId, user.id);
  }

  @Get('conversations/:id')
  async getConversation(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
    return this.assistant.getConversation(schoolId, user.id, id);
  }

  @Delete('conversations/:id')
  async deleteConversation(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
    return this.assistant.deleteConversation(schoolId, user.id, id);
  }
}
