import { Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { SuperAdminService } from '../super-admin.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { PLATFORM_OPERATOR_ROLES, PLATFORM_READ_ROLES } from '../../auth/platform-roles';
import { PlatformInvoiceStatus, PlatformPaymentStatus } from '@prisma/client';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('super-admin/billing')
export class SuperAdminBillingController {
  constructor(private readonly superAdminService: SuperAdminService) {}

  @Get('summary')
  getSummary() {
    return this.superAdminService.getBillingMetrics();
  }

  @Get('invoices')
  getInvoices(
    @Query('skip') skip?: string,
    @Query('take') take?: string,
    @Query('search') search?: string,
    @Query('status') status?: PlatformInvoiceStatus,
    @Query('schoolId') schoolId?: string,
    @Query('planId') planId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('provider') provider?: string,
    @Query('mode') mode?: string,
  ) {
    return this.superAdminService.getInvoices({
      skip: skip ? parseInt(skip, 10) : undefined,
      take: take ? parseInt(take, 10) : undefined,
      search,
      status,
      schoolId,
      planId,
      from,
      to,
      provider,
      mode,
    });
  }

  @Get('payments')
  getPayments(
    @Query('skip') skip?: string,
    @Query('take') take?: string,
    @Query('search') search?: string,
    @Query('status') status?: PlatformPaymentStatus,
    @Query('provider') provider?: string,
    @Query('momoProvider') momoProvider?: string,
    @Query('mode') mode?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('schoolId') schoolId?: string,
    @Query('planId') planId?: string,
  ) {
    return this.superAdminService.getPayments({
      skip: skip ? parseInt(skip, 10) : undefined,
      take: take ? parseInt(take, 10) : undefined,
      search,
      status,
      provider,
      momoProvider,
      mode,
      from,
      to,
      schoolId,
      planId,
    });
  }

  @Get('gateway')
  getGatewayStatus() {
    return this.superAdminService.getPaymentGatewayStatus();
  }

  @Post('invoices/:id/void')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  voidInvoice(@Param('id') id: string, @CurrentUser() user: any) {
    return this.superAdminService.voidInvoice(id, user.id);
  }
}
