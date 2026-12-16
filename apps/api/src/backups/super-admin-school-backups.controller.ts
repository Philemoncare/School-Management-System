import { BadRequestException, Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SchoolBackupsService } from './school-backups.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('PLATFORM_SUPER_ADMIN', 'SUPER_ADMIN')
@Controller('super-admin/school-backups')
export class SuperAdminSchoolBackupsController {
  constructor(private readonly backups: SchoolBackupsService) {}

  @Get(':id/restore-preview')
  restorePreview(@Param('id') id: string, @Query('schoolId') schoolId?: string) {
    const value = String(schoolId || '').trim();
    if (!value) throw new BadRequestException('schoolId query parameter is required.');
    return this.backups.restorePreview(value, id);
  }

  @Post(':id/restore')
  restore(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() body: { schoolId?: string; confirm?: boolean; reason?: string },
  ) {
    const value = String(body?.schoolId || '').trim();
    if (!value) throw new BadRequestException('schoolId is required to restore a school backup.');
    return this.backups.restore(value, id, user?.id, Boolean(body?.confirm), body?.reason);
  }
}
