import { Global, Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { AnnouncementsService } from './announcements.service';
import { AnnouncementsController } from './announcements.controller';
import { SmsModule } from '../sms/sms.module';

@Global()
@Module({
  // Announcements now charge the audited SMS credit ledger, so the service
  // needs SmsService.
  imports: [SmsModule],
  controllers: [NotificationsController, AnnouncementsController],
  providers: [NotificationsService, AnnouncementsService],
  exports: [NotificationsService, AnnouncementsService],
})
export class NotificationsModule {}
