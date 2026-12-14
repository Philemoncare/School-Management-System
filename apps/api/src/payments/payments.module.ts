import { Global, Module } from '@nestjs/common';
import { PaystackClient } from './paystack.client';
import { PaymentsService } from './payments.service';
import { PaymentsController } from './payments.controller';
import { PaystackWebhookController } from './paystack-webhook.controller';
import { SubscriptionLifecycleService } from './subscription-lifecycle.service';

@Global()
@Module({
  controllers: [PaymentsController, PaystackWebhookController],
  providers: [PaystackClient, PaymentsService, SubscriptionLifecycleService],
  exports: [PaystackClient, PaymentsService, SubscriptionLifecycleService],
})
export class PaymentsModule {}
