import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { BiometricService } from './biometric.service';
import {
  CreateBiometricDeviceDto,
  EnrollBiometricStudentDto,
  FinalizeAttendanceDayDto,
  UpdateBiometricDeviceDto,
} from './dto/biometric.dto';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('attendance/biometric')
export class BiometricController {
  constructor(private readonly biometrics: BiometricService) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Get('overview')
  overview(@ActiveSchool() schoolId: string) {
    return this.biometrics.overview(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Get('devices')
  listDevices(@ActiveSchool() schoolId: string) {
    return this.biometrics.listDevices(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post('devices')
  createDevice(
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateBiometricDeviceDto,
    @CurrentUser() user: any,
  ) {
    return this.biometrics.createDevice(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Get('devices/:id')
  getDevice(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.biometrics.getDevice(schoolId, id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Patch('devices/:id')
  updateDevice(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateBiometricDeviceDto,
    @CurrentUser() user: any,
  ) {
    return this.biometrics.updateDevice(schoolId, id, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post('devices/:id/rotate-token')
  rotateToken(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.biometrics.rotateDeviceToken(schoolId, id, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Delete('devices/:id')
  deleteDevice(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.biometrics.deleteDevice(schoolId, id, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Get('devices/:id/enrollments')
  listEnrollments(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.biometrics.listEnrollments(schoolId, id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post('devices/:id/enrollments')
  enrollStudent(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: EnrollBiometricStudentDto,
    @CurrentUser() user: any,
  ) {
    return this.biometrics.enrollStudent(schoolId, id, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Delete('enrollments/:id')
  removeEnrollment(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.biometrics.removeEnrollment(schoolId, id, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('punches')
  listPunches(@ActiveSchool() schoolId: string, @Query() filters: any) {
    return this.biometrics.listPunches(schoolId, filters);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Get('sync-logs')
  listSyncLogs(@ActiveSchool() schoolId: string, @Query() filters: any) {
    return this.biometrics.listSyncLogs(schoolId, filters);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post('punches/retry-failed')
  retryFailedPunches(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    return this.biometrics.retryFailedPunches(schoolId, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post('punches/:id/retry')
  retryPunch(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.biometrics.retryPunch(schoolId, id, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post('retention/purge')
  purgeExpiredData(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    return this.biometrics.purgeExpiredBiometricData(schoolId, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post('finalize-day')
  finalizeDay(
    @ActiveSchool() schoolId: string,
    @Body() dto: FinalizeAttendanceDayDto,
    @CurrentUser() user: any,
  ) {
    return this.biometrics.finalizeDay(schoolId, dto, user);
  }
}
