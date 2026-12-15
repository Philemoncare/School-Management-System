import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AttendanceNotificationService } from './attendance-notification.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PLATFORM_READ_ROLES } from '../auth/platform-roles';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('super-admin/attendance/notifications')
export class SuperAdminAttendanceNotificationsController {
  constructor(private readonly notifications: AttendanceNotificationService) {}

  @Get('overview')
  overview(@Query('days') days?: string) {
    return this.notifications.getPlatformMonitoring(days ? Number(days) : 30);
  }
}
