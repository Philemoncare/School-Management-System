import { Controller, Get, Post, Req } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../../auth/decorators/public.decorator';
import {
  ArkeselWebhookRequest,
  ArkeselWebhookResult,
  ArkeselWebhookService,
} from './arkesel-webhook.service';

/**
 * Arkesel SMS delivery callback.
 *
 * Public by design: the gateway cannot present a session token. Requests are
 * authenticated with the shared-secret HMAC described in ArkeselWebhookService.
 * Throttling is skipped so a large batch of delivery receipts is not truncated
 * by the per-IP API limit.
 */
@Controller('webhooks/arkesel')
export class ArkeselWebhookController {
  constructor(private readonly webhookService: ArkeselWebhookService) {}

  @Public()
  @SkipThrottle()
  @Get('sms')
  receiveGet(@Req() request: Request): Promise<ArkeselWebhookResult> {
    return this.webhookService.handle(toWebhookRequest(request));
  }

  @Public()
  @SkipThrottle()
  @Post('sms')
  receivePost(@Req() request: Request): Promise<ArkeselWebhookResult> {
    return this.webhookService.handle(toWebhookRequest(request));
  }
}

function headerValue(request: Request, name: string): string | undefined {
  const value = request.headers[name];
  if (Array.isArray(value)) return value[0];
  return value || undefined;
}

function rawQuery(request: Request): string {
  const url = request.originalUrl || request.url || '';
  const index = url.indexOf('?');
  return index === -1 ? '' : url.slice(index + 1);
}

function toWebhookRequest(request: Request): ArkeselWebhookRequest {
  const rawBody = (request as Request & { rawBody?: Buffer }).rawBody;
  return {
    headers: {
      id: headerValue(request, 'x-arkesel-webhook-id'),
      timestamp: headerValue(request, 'x-arkesel-webhook-timestamp'),
      signature: headerValue(request, 'x-arkesel-webhook-signature'),
    },
    query: (request.query || {}) as Record<string, unknown>,
    body: (request.body || {}) as Record<string, unknown>,
    rawQuery: rawQuery(request),
    rawBody: rawBody ? rawBody.toString('utf8') : undefined,
  };
}
