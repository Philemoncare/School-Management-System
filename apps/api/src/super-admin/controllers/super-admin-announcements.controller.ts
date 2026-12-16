import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { SuperAdminService } from '../super-admin.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { PLATFORM_OPERATOR_ROLES, PLATFORM_READ_ROLES } from '../../auth/platform-roles';
import { CreateAnnouncementDto, PublishAnnouncementDto } from '../dto/super-admin.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('super-admin/announcements')
export class SuperAdminAnnouncementsController {
  constructor(private readonly superAdminService: SuperAdminService) {}

  @Get()
  getAnnouncements() {
    return this.superAdminService.getPlatformAnnouncements();
  }

  @Post()
  @Roles(...PLATFORM_OPERATOR_ROLES)
  createAnnouncement(@Body() dto: CreateAnnouncementDto, @CurrentUser() user: any) {
    return this.superAdminService.createPlatformAnnouncement(dto, user.id);
  }

  @Post(':id/publish')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  publishAnnouncement(
    @Param('id') id: string,
    @Body() dto: PublishAnnouncementDto,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.publishPlatformAnnouncement(id, dto, user.id);
  }
}
