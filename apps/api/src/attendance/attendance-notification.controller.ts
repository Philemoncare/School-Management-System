import { Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { AttendanceNotificationService } from './attendance-notification.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('attendance/notifications')
export class AttendanceNotificationController {
  constructor(private readonly notifications: AttendanceNotificationService) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get()
  listHistory(
    @ActiveSchool() schoolId: string,
    @Query() filters: any,
    @CurrentUser() user: any,
  ) {
    return this.notifications.listHistory(schoolId, filters, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('summary')
  summary(
    @ActiveSchool() schoolId: string,
    @Query('days') days: string,
    @CurrentUser() user: any,
  ) {
    return this.notifications.getSummary(schoolId, {
      days: days ? Number(days) : 30,
      actor: user,
    });
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post('retry/:id')
  retry(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.notifications.retryNotification(schoolId, id, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post('flush-batches')
  flushBatches(@ActiveSchool() schoolId: string) {
    return this.notifications.flushDueBatches(new Date(), schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('templates')
  templates(@ActiveSchool() schoolId: string) {
    return this.notifications.listTemplates(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Put('templates/:event/:channel')
  saveTemplate(
    @ActiveSchool() schoolId: string,
    @Param('event') event: string,
    @Param('channel') channel: string,
    @Body() body: { subject?: string; body?: string },
    @CurrentUser() user: any,
  ) {
    return this.notifications.saveTemplate(schoolId, event, channel, body, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Delete('templates/:event/:channel')
  deleteTemplate(
    @ActiveSchool() schoolId: string,
    @Param('event') event: string,
    @Param('channel') channel: string,
    @CurrentUser() user: any,
  ) {
    return this.notifications.deleteTemplate(schoolId, event, channel, user.id);
  }
}
