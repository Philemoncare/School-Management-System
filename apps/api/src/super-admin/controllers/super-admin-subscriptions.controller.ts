import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';
import { SuperAdminService } from '../super-admin.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { PLATFORM_OPERATOR_ROLES, PLATFORM_READ_ROLES } from '../../auth/platform-roles';
import { UpdateSubscriptionStatusDto } from '../dto/super-admin.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('super-admin/subscriptions')
export class SuperAdminSubscriptionsController {
  constructor(private readonly superAdminService: SuperAdminService) {}

  @Get()
  getSubscriptions(
    @Query('skip') skip?: string,
    @Query('take') take?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('schoolId') schoolId?: string,
    @Query('planId') planId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const parsedStatus =
      status && Object.values(SubscriptionStatus).includes(status as SubscriptionStatus)
        ? (status as SubscriptionStatus)
        : undefined;

    return this.superAdminService.getSubscriptions({
      skip: skip ? parseInt(skip, 10) : undefined,
      take: take ? parseInt(take, 10) : undefined,
      search,
      status: parsedStatus,
      schoolId,
      planId,
      from,
      to,
    });
  }

  @Patch(':id')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateSubscriptionStatusDto,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.updateSubscriptionStatus(id, dto.status, dto.reason, user.id);
  }
}
