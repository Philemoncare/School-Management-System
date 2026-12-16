import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SmsSenderStatus } from '@prisma/client';
import { SmsProvider } from './providers/sms.provider';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  PLATFORM_OPERATOR_ROLES,
  PLATFORM_READ_ROLES,
  PLATFORM_SUPER_ROLES,
} from '../auth/platform-roles';
import { SchoolSmsIdentityService } from '../sms/school-sms-identity.service';
import {
  SetSmsGatewayEnabledDto,
  UpdateSmsGatewayDto,
} from '../sms/dto/sms-gateway.dto';
import { ReviewSenderIdentityDto } from '../sms/dto/sms-sender.dto';
import { SmsGatewaySettingsService } from '../sms/sms-gateway-settings.service';

/** Bound for a balance check the dashboard is actively waiting on. */
const DASHBOARD_BALANCE_TIMEOUT_MS = 8_000;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('super-admin/sms')
export class SuperAdminSmsController {
  constructor(
    private readonly identity: SchoolSmsIdentityService,
    private readonly smsProvider: SmsProvider,
    private readonly gateway: SmsGatewaySettingsService,
  ) {}

  /** Central dashboard: totals, per-school usage, sender records, gateway. */
  @Get('overview')
  @Roles(...PLATFORM_READ_ROLES)
  getOverview(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.identity.platformSmsUsage(from, to);
  }

  @Get('sender-identities')
  @Roles(...PLATFORM_READ_ROLES)
  listSenderIdentities(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('take') take?: string,
  ) {
    if (status && !Object.values(SmsSenderStatus).includes(status as SmsSenderStatus)) {
      throw new BadRequestException('Unknown sender identity status');
    }
    return this.identity.listSenderIdentities({
      status: status as SmsSenderStatus | undefined,
      search,
      take: take ? Number(take) : undefined,
    });
  }

  @Patch('sender-identities/:schoolId')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  reviewSenderIdentity(
    @Param('schoolId') schoolId: string,
    @Body() dto: ReviewSenderIdentityDto,
    @CurrentUser() user: any,
  ) {
    return this.identity.reviewSenderIdentity(schoolId, dto, user.id);
  }

  @Get('messages')
  @Roles(...PLATFORM_READ_ROLES)
  listMessages(
    @Query('schoolId') schoolId?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('take') take?: string,
  ) {
    return this.identity.listSchoolMessages(schoolId || undefined, {
      status,
      from,
      to,
      take: take ? Number(take) : undefined,
    });
  }

  /**
   * The central Arkesel account as the Super Admin sees it.
   *
   * The balance in this response is fetched live from Arkesel's balance
   * endpoint and cached; SchoolMA's own usage counters never stand in for it.
   * A failed check keeps the last successful reading and reports the error.
   */
  @Get('gateway')
  @Roles(...PLATFORM_READ_ROLES)
  async getGateway() {
    const startedAt = Date.now();
    const balance = await this.smsProvider.getBalance(DASHBOARD_BALANCE_TIMEOUT_MS);
    const view = await this.gateway.recordBalance(balance);
    return {
      ...view,
      balanceCheck: {
        ok: !balance.error && typeof balance.balance === 'number',
        checkedAt: new Date().toISOString(),
        error: balance.error ?? null,
      },
    };
  }

  /** Live connection test used by the "Test connection" action. */
  @Post('gateway/test')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  async testGateway() {
    const startedAt = Date.now();
    const balance = await this.smsProvider.getBalance(DASHBOARD_BALANCE_TIMEOUT_MS);
    const view = await this.gateway.recordBalance(balance);
    return {
      ok: !balance.error && typeof balance.balance === 'number',
      latencyMs: Date.now() - startedAt,
      provider: 'arkesel',
      balance,
      gateway: view,
    };
  }

  /**
   * Update the platform credential, sender, base URL or low-balance threshold.
   * The key is encrypted before storage and only its last four characters are
   * ever returned.
   */
  @Patch('gateway')
  @Roles(...PLATFORM_SUPER_ROLES)
  updateGateway(@Body() dto: UpdateSmsGatewayDto, @CurrentUser() user: any) {
    return this.gateway.update(dto, user.id);
  }

  /**
   * Enable or disable SMS for the whole platform. Disabling requires
   * `confirmDisable: true` because it stops every school's messages at once.
   */
  @Patch('gateway/enabled')
  @Roles(...PLATFORM_SUPER_ROLES)
  setGatewayEnabled(@Body() dto: SetSmsGatewayEnabledDto, @CurrentUser() user: any) {
    return this.gateway.setEnabled(dto.enabled, user.id, dto.confirmDisable === true);
  }

  /**
   * Backwards-compatible connectivity summary for older dashboard clients.
   */
  @Get('connectivity')
  @Roles(...PLATFORM_READ_ROLES)
  async getConnectivity() {
    const balance = await this.smsProvider.getBalance(DASHBOARD_BALANCE_TIMEOUT_MS);
    const view = await this.gateway.recordBalance(balance);
    return {
      provider: 'arkesel',
      enabled: view.enabled,
      configured: view.configured,
      missingConfiguration: view.missingConfiguration,
      keySource: view.apiKey.source,
      maskedApiKey: view.apiKey.masked,
      defaultSenderId: view.senderId,
      countryCode: view.countryCode,
      balance,
    };
  }
}
