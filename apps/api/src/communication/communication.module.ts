import { Global, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { CommunicationService } from './communication.service';
import { CommunicationController } from './communication.controller';
import { SuperAdminSmsController } from './super-admin-sms.controller';
import { TemplateService } from './template.service';
import { NotificationProcessor } from './processors/notification.processor';
import {
  EmailProvider,
  ConsoleEmailProvider,
  ResendEmailProvider,
  SmtpEmailProvider,
  resolveEmailProviderKind,
} from './providers/email.provider';
import {
  SmsProvider,
  ConsoleSmsProvider,
  resolveSmsProviderKind,
} from './providers/sms.provider';
import { ArkeselSmsProvider } from './providers/arkesel-sms.provider';
import { resolveArkeselConfig } from '../common/utils/sms-gateway';
import { CommunicationGateway } from './gateways/communication.gateway';
import { AudienceResolverService } from './audience-resolver.service';
import { AudienceDirectoryService } from './audience-directory.service';
import { ArkeselWebhookController } from './webhooks/arkesel-webhook.controller';
import { ArkeselWebhookService } from './webhooks/arkesel-webhook.service';
import { JwtModule } from '@nestjs/jwt';
import { redisConnectionConfig } from '../redis/redis-connection';
import { SmsModule } from '../sms/sms.module';
import { GuardianMessagingService } from './guardian-messaging.service';
import { GuardianDeliveryService } from './guardian-delivery.service';
import { MessageTemplateService } from './message-template.service';
import { ScheduledCommunicationService } from './scheduled-communication.service';

@Global()
@Module({
  imports: [
    BullModule.registerQueue({
      name: 'notifications',
      connection: redisConnectionConfig(),
    }),
    JwtModule.register({
      secret: process.env.JWT_SECRET || 'fallback-secret',
    }),
    SmsModule,
  ],
  controllers: [
    CommunicationController,
    ArkeselWebhookController,
    SuperAdminSmsController,
  ],
  providers: [
    CommunicationService,
    TemplateService,
    AudienceResolverService,
    AudienceDirectoryService,
    NotificationProcessor,
    CommunicationGateway,
    ArkeselWebhookService,
    GuardianMessagingService,
    GuardianDeliveryService,
    MessageTemplateService,
    ScheduledCommunicationService,
    {
      provide: EmailProvider,
      useClass: {
        resend: ResendEmailProvider,
        smtp: SmtpEmailProvider,
        console: ConsoleEmailProvider,
      }[resolveEmailProviderKind()],
    },
    {
      provide: SmsProvider,
      useClass: {
        arkesel: ArkeselSmsProvider,
        console: ConsoleSmsProvider,
      }[resolveSmsProviderKind()],
    },
  ],
  exports: [
    CommunicationService,
    CommunicationGateway,
    EmailProvider,
    SmsProvider,
    GuardianMessagingService,
    GuardianDeliveryService,
    AudienceDirectoryService,
  ],
})
export class CommunicationModule {}
