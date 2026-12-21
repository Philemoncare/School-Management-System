import { BadRequestException, Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { SCHOOL_ROLES } from '../auth/platform-roles';
import { AiSchoolConfigService } from './configuration/ai-school-config.service';
import { AiConfigurationService } from './configuration/ai-configuration.service';
import { AiUsageService } from './usage/ai-usage.service';
import { UpdateAiSchoolConfigDto } from './dto/ai-config.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('ai')
export class AiController {
  constructor(
    private readonly config: AiConfigurationService,
    private readonly schoolConfig: AiSchoolConfigService,
    private readonly usage: AiUsageService,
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
}
