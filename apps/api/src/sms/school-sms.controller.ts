import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SmsService } from './sms.service';
import { SchoolSmsIdentityService } from './school-sms-identity.service';
import { RequestSenderIdentityDto } from './dto/sms-sender.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PurchaseSmsCreditsDto } from './dto/sms-package.dto';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('school/sms')
export class SchoolSmsController {
  constructor(
    private readonly smsService: SmsService,
    private readonly identity: SchoolSmsIdentityService,
  ) {}

  /** The school's approved sender identity (never another school's). */
  @Get('identity')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT')
  getIdentity(@ActiveSchool() schoolId: string) {
    return this.identity.getIdentity(schoolId);
  }

  /**
   * Request a brand name / sender ID. This creates a PENDING request for the
   * Super Admin; it grants no sending rights until approved.
   */
  @Patch('identity')
  @Roles('SCHOOL_ADMIN')
  requestIdentity(
    @ActiveSchool() schoolId: string,
    @Body() dto: RequestSenderIdentityDto,
    @CurrentUser() user: any,
  ) {
    return this.identity.requestIdentity(schoolId, dto, user.id);
  }

  @Get('usage')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT')
  getUsage(
    @ActiveSchool() schoolId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.identity.schoolSmsUsage(schoolId, from, to);
  }

  @Get('messages')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT')
  getMessages(
    @ActiveSchool() schoolId: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('take') take?: string,
  ) {
    return this.identity.listSchoolMessages(schoolId, {
      status,
      from,
      to,
      take: take ? Number(take) : undefined,
    });
  }

  @Get('packages')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT')
  getAvailablePackages() {
    return this.smsService.getAvailableSmsPackages();
  }

  @Get('balance')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT')
  getBalance(@ActiveSchool() schoolId: string) {
    return this.smsService.getSchoolSmsBalance(schoolId);
  }

  @Get('transactions')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT')
  getTransactions(@ActiveSchool() schoolId: string) {
    return this.smsService.getRecentSmsTransactions(schoolId);
  }

  @Get('purchases')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT')
  getPurchases(@ActiveSchool() schoolId: string) {
    return this.smsService.getSchoolSmsPurchases(schoolId);
  }

  @Post('purchase')
  @Roles('SCHOOL_ADMIN')
  purchase(
    @ActiveSchool() schoolId: string,
    @Body() dto: PurchaseSmsCreditsDto,
    @CurrentUser() user: any,
  ) {
    return this.smsService.purchaseSmsCredits(schoolId, dto, user.id);
  }

  // No "complete my purchase" route here on purpose. It used to exist as
  // POST /school/sms/purchases/:id/complete under @Roles('SCHOOL_ADMIN'), which
  // let a school finish its own pending purchase and collect credits without
  // any payment being verified. Delivery confirmation now belongs to the
  // platform: POST /super-admin/sms-packages/purchases/:id/confirm.

  @Post('purchases/:purchaseId/cancel')
  @Roles('SCHOOL_ADMIN')
  cancelPurchase(
    @ActiveSchool() schoolId: string,
    @Param('purchaseId') purchaseId: string,
    @CurrentUser() user: any,
  ) {
    return this.smsService.cancelSmsCreditPurchase(schoolId, purchaseId, user.id);
  }
}
