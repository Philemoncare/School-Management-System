import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { PLATFORM_READ_ROLES } from '../../auth/platform-roles';
import { SuperAdminService } from '../super-admin.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('maintenance')
export class MaintenanceStatusController {
  constructor(private readonly superAdminService: SuperAdminService) {}

  @Get('status')
  getStatus(@Query('schoolId') schoolId?: string) {
    return this.superAdminService.getMaintenanceStatus(schoolId);
  }
}
