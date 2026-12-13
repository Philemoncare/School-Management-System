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
import { MessagesService } from './messages.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { EntitlementGuard, RequiredFeature } from '../auth/guards/entitlement.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';

@UseGuards(JwtAuthGuard, TenantGuard, EntitlementGuard)
@RequiredFeature('messaging')
@Controller('messages')
export class MessagesController {
  constructor(private readonly messagesService: MessagesService) {}

  @Get('capabilities')
  getCapabilities(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    return this.messagesService.getCapabilities(schoolId, user);
  }

  @Get('group-options')
  getGroupOptions(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    return this.messagesService.getGroupOptions(schoolId, user);
  }

  @Get('conversations')
  getConversations(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    return this.messagesService.findUserConversations(schoolId, user.id);
  }

  @Get('recipients')
  getRecipients(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Query('kind') kind?: string,
    @Query('search') search?: string,
  ) {
    return this.messagesService.findRecipients(schoolId, user, { kind, search });
  }

  @Get('conversations/:id')
  getMessages(@Param('id') id: string, @CurrentUser() user: any) {
    return this.messagesService.findMessages(id, user.id);
  }

  @Patch('conversations/:id/read')
  markRead(@Param('id') id: string, @CurrentUser() user: any) {
    return this.messagesService.markConversationRead(id, user.id);
  }

  @Post('conversations')
  createConversation(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body('participantIds') participantIds: string[],
    @Body('title') title?: string,
  ) {
    return this.messagesService.createConversation(schoolId, user, participantIds, title);
  }

  @Post('conversations/:id/send')
  sendMessage(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body('content') content: string,
    @Body('attachments') attachments: any[] = [],
  ) {
    return this.messagesService.sendMessage(user.id, id, content, attachments);
  }
}
