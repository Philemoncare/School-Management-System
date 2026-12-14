import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PaymentsService } from './payments.service';
import { InitiatePaymentDto } from './dto/payment.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('subscriptions/payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'ACCOUNTANT')
  @UseGuards(TenantGuard)
  @Get('gateway')
  getGatewayStatus() {
    return {
      ...this.payments.getGatewayStatus(),
      momoProviders: this.payments.getMomoProviders(),
    };
  }

  @Roles('SCHOOL_ADMIN')
  @UseGuards(TenantGuard)
  @Post('initiate')
  initiate(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: InitiatePaymentDto,
  ) {
    return this.payments.initiate(schoolId, user.id, dto);
  }

  @Roles('SCHOOL_ADMIN')
  @UseGuards(TenantGuard)
  @Post(':reference/verify')
  verify(
    @ActiveSchool() schoolId: string,
    @Param('reference') reference: string,
    @CurrentUser() user: any,
  ) {
    return this.payments.verify(schoolId, reference, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'ACCOUNTANT')
  @UseGuards(TenantGuard)
  @Get()
  listPayments(@ActiveSchool() schoolId: string) {
    return this.payments.listSchoolPayments(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'ACCOUNTANT')
  @UseGuards(TenantGuard)
  @Get('invoices')
  listInvoices(@ActiveSchool() schoolId: string) {
    return this.payments.listSchoolInvoices(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'ACCOUNTANT')
  @UseGuards(TenantGuard)
  @Get('invoices/:id')
  getInvoice(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
  ) {
    return this.payments.getInvoiceDetail(schoolId, id);
  }
}
