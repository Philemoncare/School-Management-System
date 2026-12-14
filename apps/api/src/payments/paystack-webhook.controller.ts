import {
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator';
import { PaymentsService } from './payments.service';

/**
 * Paystack posts signed events here. The raw request bytes are captured by the
 * global JSON parser in main.ts so the HMAC can be checked against exactly what
 * Paystack sent.
 */
@SkipThrottle()
@Controller('webhooks')
export class PaystackWebhookController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Post('paystack')
  @HttpCode(200)
  handle(
    @Req() request: any,
    @Headers('x-paystack-signature') signature?: string,
  ) {
    return this.payments.handleWebhook(request.rawBody, signature);
  }
}
