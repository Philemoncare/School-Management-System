import { BadRequestException, Controller, Get, Post, Patch, Body, Param, Query, UseGuards } from '@nestjs/common';
import { SuperAdminService } from '../super-admin.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import {
  PLATFORM_OPERATOR_ROLES,
  PLATFORM_READ_ROLES,
} from '../../auth/platform-roles';
import { SchoolStatus } from '@prisma/client';
import {
  AssignSubscriptionDto,
  ProvisionSchoolDto,
  UpdateSchoolDto,
  UpdateSchoolStatusDto,
} from '../dto/super-admin.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('super-admin/schools')
export class SuperAdminSchoolsController {
  constructor(private readonly superAdminService: SuperAdminService) {}

  @Get()
  getSchools(
    @Query('skip') skip?: string,
    @Query('take') take?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('region') region?: string,
    @Query('schoolType') schoolType?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('sort') sort?: string,
    @Query('all') all?: string,
  ) {
    const requestedStatuses = status
      ? status.split(',').map((value) => value.trim()).filter(Boolean)
      : [];
    const validStatuses = Object.values(SchoolStatus) as string[];
    if (requestedStatuses.some((value) => !validStatuses.includes(value))) {
      throw new BadRequestException('Unknown school status filter');
    }
    const statuses = requestedStatuses.length
      ? (requestedStatuses as SchoolStatus[])
      : undefined;

    return this.superAdminService.getSchools({
      skip: skip ? parseInt(skip, 10) : undefined,
      take: take ? parseInt(take, 10) : undefined,
      search,
      statuses,
      region,
      schoolType,
      from,
      to,
      sort: sort === 'name' ? 'name' : undefined,
      all: all === 'true' || all === '1',
    });
  }

  @Get('filters')
  getFilters() {
    return this.superAdminService.getSchoolFilters();
  }

  @Post()
  @Roles(...PLATFORM_OPERATOR_ROLES)
  provisionSchool(@Body() dto: ProvisionSchoolDto, @CurrentUser() user: any) {
    return this.superAdminService.provisionSchool(dto, user.id);
  }

  /**
   * Repairs tenants that predate the approval->trial wiring. Defaults to a
   * dry run so an operator always sees the affected schools before anything
   * is written; ?dryRun=false is the explicit commit.
   */
  @Post('backfill-subscriptions')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  backfillSubscriptions(
    @Query('dryRun') dryRun: string | undefined,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.backfillTrialSubscriptions(
      user.id,
      dryRun !== 'false',
    );
  }

  @Get(':id')
  getSchoolDetail(@Param('id') id: string) {
    return this.superAdminService.getSchoolDetail(id);
  }

  @Patch(':id')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  updateSchool(
    @Param('id') id: string,
    @Body() dto: UpdateSchoolDto,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.updateSchool(id, dto, user.id);
  }

  @Patch(':id/status')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateSchoolStatusDto,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.updateSchoolStatus(
      id,
      dto.status,
      user.id,
      dto.reason,
      dto.phone,
    );
  }

  /**
   * Delivery-only retry: approval already changed the school's status, so an
   * operator who fixed a missing phone or bounced email can send the same
   * notice again without touching billing or the status machine.
   */
  @Post(':id/approval-notification')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  resendApprovalNotification(
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.resendApprovalNotification(id, user.id);
  }

  @Post(':id/subscription')
  @Roles(...PLATFORM_OPERATOR_ROLES)
  assignSubscription(
    @Param('id') id: string,
    @Body() dto: AssignSubscriptionDto,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.assignSubscription(id, dto, user.id);
  }
}
