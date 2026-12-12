import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Patch,
  Delete,
} from '@nestjs/common';
import { CommunicationService } from './communication.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { EntitlementGuard, RequiredFeature } from '../auth/guards/entitlement.guard';
import { CommunicationStatus, NotificationPriority } from '@prisma/client';
import { GuardianMessagingService } from './guardian-messaging.service';
import { MessageTemplateService } from './message-template.service';

@Controller('communications')
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard, EntitlementGuard)
@RequiredFeature('messaging')
export class CommunicationController {
  constructor(
    private readonly communicationService: CommunicationService,
    private readonly guardianMessaging: GuardianMessagingService,
    private readonly messageTemplates: MessageTemplateService,
  ) {}

  @Get('dashboard')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN', 'SUPER_ADMIN')
  getDashboard(@ActiveSchool() schoolId: string) {
    return this.communicationService.getDashboardStats(schoolId);
  }

  @Post('templates')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  createMessageTemplate(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: any,
  ) {
    return this.messageTemplates.create(schoolId, user.id, dto);
  }

  @Get('templates')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  listMessageTemplates(@ActiveSchool() schoolId: string) {
    return this.messageTemplates.list(schoolId);
  }

  @Patch('templates/:id')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  updateMessageTemplate(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    return this.messageTemplates.update(schoolId, id, dto);
  }

  @Delete('templates/:id')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  deleteMessageTemplate(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.messageTemplates.remove(schoolId, id);
  }

  @Post()
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  createCommunication(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: any,
  ) {
    return this.communicationService.createCommunication(schoolId, user.id, dto);
  }

  @Get()
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  getCommunications(
    @ActiveSchool() schoolId: string,
    @Query('status') status?: CommunicationStatus,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 10,
  ) {
    return this.communicationService.getCommunications(schoolId, { status, page, limit });
  }

  @Get('announcements')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN', 'TEACHER', 'STUDENT', 'PARENT')
  getAnnouncements(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Query('category') category?: string,
  ) {
    return this.communicationService.getAnnouncements(schoolId, user, category);
  }

  @Post('announcements')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  createAnnouncement(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: any,
  ) {
    return this.communicationService.createAnnouncement(schoolId, user.id, dto);
  }

  @Get('audience-preview')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  previewAudience(
    @ActiveSchool() schoolId: string,
    @Query('type') type: string,
    @Query('classId') classId?: string,
    @Query('sectionId') sectionId?: string,
  ) {
    return this.communicationService.previewAudience(schoolId, { type, classId, sectionId });
  }

  @Get('delivery-logs')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  getDeliveryLogs(
    @ActiveSchool() schoolId: string,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 20,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.communicationService.getDeliveryLogs(schoolId, { page, limit, status, search });
  }

  @Post('delivery-logs/:id/retry')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  retryDelivery(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.communicationService.retryDelivery(schoolId, id);
  }

  @Get('guardians/audience')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  previewGuardianAudience(
    @ActiveSchool() schoolId: string,
    @Query('type') type?: string,
    @Query('classId') classId?: string,
    @Query('sectionId') sectionId?: string,
    @Query('studentId') studentId?: string,
    @Query('channels') channels?: string,
  ) {
    return this.guardianMessaging.preview(schoolId, {
      audience: { type, classId, sectionId, studentId },
      channels: channels ? channels.split(',') : ['SMS', 'EMAIL', 'IN_APP'],
    });
  }

  @Post('guardians')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  sendGuardianMessage(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: any,
  ) {
    return this.guardianMessaging.send(schoolId, user.id, dto);
  }

  @Get('guardians')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  listGuardianMessages(
    @ActiveSchool() schoolId: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.guardianMessaging.list(schoolId, { page, limit });
  }

  @Get('guardians/:id')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  getGuardianMessage(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.guardianMessaging.getOne(schoolId, id);
  }

  @Get(':id')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  getCommunication(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.communicationService.getCommunication(schoolId, id);
  }

  @Post(':id/send')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN')
  sendCommunication(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.communicationService.triggerSend(schoolId, id);
  }

  @Post('send-direct')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN', 'TEACHER', 'RECEPTIONIST', 'ACCOUNTANT')
  sendDirectMessage(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: any,
  ) {
    return this.communicationService.sendDirectMessage(schoolId, user.id, dto);
  }
}
