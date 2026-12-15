import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SmsProvider } from './providers/sms.provider';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  PLATFORM_OPERATOR_ROLES,
  PLATFORM_READ_ROLES,
} from '../auth/platform-roles';
import {
  arkeselConfigGaps,
  resolveArkeselConfig,
} from '../common/utils/sms-gateway';
import { SchoolSmsIdentityService } from '../sms/school-sms-identity.service';
import { ReviewSenderIdentityDto } from '../sms/dto/sms-sender.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('super-admin/sms')
export class SuperAdminSmsController {
  constructor(
    private readonly identity: SchoolSmsIdentityService,
    private readonly smsProvider: SmsProvider,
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
    return this.identity.listSenderIdentities({
      status,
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
   * Central Arkesel connectivity. Proves the platform credential works and
   * shows the wallet the platform owns; schools never see this balance as
   * their own because they are billed from their school credit ledger.
   */
  @Get('connectivity')
  @Roles(...PLATFORM_READ_ROLES)
  async getConnectivity() {
    const config = resolveArkeselConfig();
    const balance = await this.smsProvider.getBalance();
    return {
      provider: 'arkesel',
      configured: arkeselConfigGaps(config).length === 0,
      missingConfiguration: arkeselConfigGaps(config),
      keySource: config.keySource,
      defaultSenderId: config.senderId || null,
      countryCode: config.countryCode,
      balance,
    };
  }
}
