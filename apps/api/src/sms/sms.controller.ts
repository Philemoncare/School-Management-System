import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SmsService } from './sms.service';
import { SmsProvider } from '../communication/providers/sms.provider';
import { CommunicationService } from '../communication/communication.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  PLATFORM_SUPER_ROLES,
  PLATFORM_OPERATOR_ROLES,
  PLATFORM_READ_ROLES,
  expandRoleAliases,
  isPlatformRole,
} from '../auth/platform-roles';
import {
  CreateSmsPackageDto,
  UpdateSmsPackageDto,
  GrantSmsCreditsDto,
  ConfirmSmsPurchaseDto,
} from './dto/sms-package.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('super-admin/sms-packages')
export class SmsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly smsService: SmsService,
    private readonly smsProvider: SmsProvider,
    private readonly communicationService: CommunicationService,
  ) {}

  @Get()
  @Roles(...PLATFORM_READ_ROLES)
  getPackages() {
    return this.smsService.getSmsPackages();
  }

  // Static segments must be declared before @Get(':id'); Nest matches routes
  // in declaration order, so a later "balances" would be captured as the
  // package id "balances" and answer 404.
  @Get('balances')
  @Roles(...PLATFORM_READ_ROLES)
  getAllBalances() {
    return this.smsService.getAllSmsBalances();
  }

  /**
   * The platform's own credit wallet at the SMS gateway. This is not any
   * school's balance; schools are billed from their own credit balance.
   */
  @Get('provider-balance')
  @Roles(...PLATFORM_READ_ROLES)
  getProviderBalance() {
    return this.smsProvider.getBalance();
  }

  /**
   * Cross-school SMS credit ledger: platform grants and school purchases.
   * This is the "SMS transaction history" the module promises, and the queue
   * a platform admin works through to confirm that a school has paid.
   */
  @Get('purchases')
  @Roles(...PLATFORM_READ_ROLES)
  getPurchases(
    @Query('status') status?: string,
    @Query('schoolId') schoolId?: string,
    @Query('take') take?: string,
  ) {
    return this.smsService.getSmsPurchaseLedger({
      status,
      schoolId,
      take: take ? Number(take) : undefined,
    });
  }

  @Post()
  @Roles(...PLATFORM_SUPER_ROLES)
  createPackage(
    @Body() dto: CreateSmsPackageDto,
    @CurrentUser() user: any,
  ) {
    return this.smsService.createSmsPackage(dto, user.id);
  }

  @Patch(':id')
  @Roles(...PLATFORM_SUPER_ROLES)
  updatePackage(
    @Param('id') id: string,
    @Body() dto: UpdateSmsPackageDto,
    @CurrentUser() user: any,
  ) {
    return this.smsService.updateSmsPackage(id, dto, user.id);
  }

  @Post(':id/archive')
  @Roles(...PLATFORM_SUPER_ROLES)
  archivePackage(@Param('id') id: string, @CurrentUser() user: any) {
    return this.smsService.archiveSmsPackage(id, user.id);
  }

  @Post('purchases/:purchaseId/confirm')
  @Roles(...PLATFORM_SUPER_ROLES)
  confirmPurchase(
    @Param('purchaseId') purchaseId: string,
    @Body() dto: ConfirmSmsPurchaseDto,
    @CurrentUser() user: any,
  ) {
    // Platform-side only. A school must not be able to confirm its own payment;
    // that was the previous behaviour and it handed out credits for free.
    return this.smsService.confirmSmsCreditPurchase(
      purchaseId,
      user.id,
      dto.reference,
      dto.note,
    );
  }

  @Post('topup')
  @Roles(...PLATFORM_SUPER_ROLES)
  topUp(
    @Body() dto: GrantSmsCreditsDto,
    @CurrentUser() user: any,
  ) {
    return this.smsService.grantSmsCredits(
      dto.schoolId,
      dto.packageId,
      dto.reason,
      user.id,
    );
  }

  /**
   * Super Admin: Get SMS delivery statistics and status.
   * Shows overall delivery success/failure rates, provider responses, and
   * school-level breakdown.
   */
  @Get('delivery-stats')
  @Roles(...PLATFORM_READ_ROLES)
  async getDeliveryStats(
    @Query('schoolId') schoolId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const where: any = {};
    const notificationFilter: any = {};
    if (schoolId) {
      notificationFilter.schoolId = schoolId;
    }
    if (startDate || endDate) {
      notificationFilter.createdAt = {};
      if (startDate) notificationFilter.createdAt.gte = new Date(startDate);
      if (endDate) notificationFilter.createdAt.lte = new Date(endDate);
    }
    if (Object.keys(notificationFilter).length > 0) {
      where.notification = notificationFilter;
    }

    const [deliveries, total] = await Promise.all([
      this.prisma.notificationDelivery.findMany({
        where,
        include: {
          notification: {
            select: {
              schoolId: true,
              userId: true,
              notificationType: true,
            },
          },
        },
        orderBy: { notification: { createdAt: 'desc' } },
        take: 100,
      }),
      this.prisma.notificationDelivery.count({ where }),
    ]);

    // Calculate stats
    const statusCounts: Record<string, number> = {};
    const codeCounts: Record<string, number> = {};
    const schoolStats: Record<string, { schoolName: string; counts: Record<string, number> }> = {};

    for (const d of deliveries) {
      const status = d.status;
      statusCounts[status] = (statusCounts[status] || 0) + 1;

      const code = d.errorCode;
      if (code) {
        codeCounts[code] = (codeCounts[code] || 0) + 1;
      }

      const schoolId = d.notification?.schoolId;
      if (schoolId) {
        if (!schoolStats[schoolId]) {
          const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
          schoolStats[schoolId] = { schoolName: school?.name || 'Unknown', counts: {} };
        }
        schoolStats[schoolId].counts[status] = (schoolStats[schoolId].counts[status] || 0) + 1;
      }
    }

    return {
      totalDeliveries: total,
      statusCounts,
      errorCodeCounts: codeCounts,
      schoolBreakdown: schoolStats,
      period: { startDate: startDate, endDate: endDate },
    };
  }

  /**
   * Super Admin: Get provider health and remaining credits.
   */
  @Get('provider-health')
  @Roles(...PLATFORM_READ_ROLES)
  async getProviderHealth() {
    const balance = await this.smsProvider.getBalance();
    const packages = await this.smsService.getAvailableSmsPackages();

    return {
      arkesel: balance,
      availablePackages: packages,
    };
  }

  /**
   * School Admin: Get SMS delivery status for their school only.
   */
  @Get('school-delivery-stats')
  @Roles(...PLATFORM_READ_ROLES)
  async getSchoolDeliveryStats(
    @CurrentUser() user: any,
    @Query('schoolId') schoolId?: string,
  ) {
    const roles = expandRoleAliases(user?.roles ?? []);
    const isPlatformUser = roles.some(
      (role) => isPlatformRole(role) || role === 'SUPER_ADMIN',
    );
    const membership = await this.prisma.schoolMembership.findFirst({
      where: { userId: user.id },
      include: { school: true },
    });

    const targetSchoolId = schoolId || (membership?.school?.id || '');

    if (!targetSchoolId) {
      return { totalDeliveries: 0, statusCounts: {}, schoolBreakdown: {} };
    }

    // Platform roles may inspect any school's delivery stats; tenant users are
    // confined to the school they belong to.
    if (!isPlatformUser && membership?.schoolId !== targetSchoolId) {
      throw new ForbiddenException('You do not have access to this school\'s SMS data.');
    }

    const where: any = { notification: { schoolId: targetSchoolId } };

    const [deliveries, total] = await Promise.all([
      this.prisma.notificationDelivery.findMany({
        where,
        include: {
          notification: {
            select: {
              userId: true,
              notificationType: true,
            },
          },
        },
        orderBy: { notification: { createdAt: 'desc' } },
        take: 50,
      }),
      this.prisma.notificationDelivery.count({ where }),
    ]);

    const statusCounts: Record<string, number> = {};
    const codeCounts: Record<string, number> = {};
    const typeCounts: Record<string, number> = {};

    for (const d of deliveries) {
      const status = d.status;
      statusCounts[status] = (statusCounts[status] || 0) + 1;

      const code = d.errorCode;
      if (code) {
        codeCounts[code] = (codeCounts[code] || 0) + 1;
      }

      const type = d.notification?.notificationType;
      if (type) {
        typeCounts[type] = (typeCounts[type] || 0) + 1;
      }
    }

    return {
      totalDeliveries: total,
      statusCounts,
      errorCodeCounts: codeCounts,
      messageTypeCounts: typeCounts,
    };
  }

  // Declared last so every static GET segment above matches before this
  // catch-all id route; Nest resolves routes in declaration order.
  @Get(':id')
  @Roles(...PLATFORM_READ_ROLES)
  getPackage(@Param('id') id: string) {
    return this.smsService.getSmsPackage(id);
  }
}
