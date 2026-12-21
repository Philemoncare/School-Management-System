import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { GradingService } from './grading.service';
import { UpdatePresetDto } from '../results/dto/grading.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PLATFORM_SUPER_ROLES } from '../auth/platform-roles';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_SUPER_ROLES)
@Controller('super-admin/grading-presets')
export class PlatformGradingController {
  constructor(private readonly gradingService: GradingService) {}

  @Get()
  list(@Query('includeInactive') includeInactive?: string) {
    return this.gradingService.listPlatformPresets(includeInactive !== 'false');
  }

  @Post('seed')
  seed(@CurrentUser() user: any) {
    return this.gradingService.seedPlatformPresets(user.id);
  }

  @Get(':code/preview')
  preview(@Param('code') code: string, @Query('percentage') percentage?: string) {
    return this.gradingService.previewPlatformPreset(
      code,
      percentage === undefined ? undefined : Number(percentage),
    );
  }

  @Patch(':idOrCode')
  update(
    @Param('idOrCode') idOrCode: string,
    @Body() dto: UpdatePresetDto,
    @CurrentUser() user: any,
  ) {
    return this.gradingService.updatePlatformPreset(idOrCode, dto, user.id);
  }
}
