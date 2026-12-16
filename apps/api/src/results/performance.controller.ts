import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PerformanceService } from './performance.service';
import {
  ListSharesQueryDto,
  PerformanceQueryDto,
  PerformanceReportScheduleDto,
  SharePerformanceDto,
  StudentPerformanceQueryDto,
} from './dto/performance.dto';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('results/performance')
export class PerformanceController {
  constructor(private readonly performance: PerformanceService) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR', 'TEACHER')
  @Get('overview')
  overview(
    @ActiveSchool() schoolId: string,
    @Query() query: PerformanceQueryDto,
    @CurrentUser() user: any,
  ) {
    return this.performance.overview(schoolId, query, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR', 'TEACHER')
  @Get('students/:studentId')
  studentPerformance(
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Query() query: StudentPerformanceQueryDto,
    @CurrentUser() user: any,
  ) {
    return this.performance.studentPerformance(schoolId, studentId, query, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Get('shares')
  listShares(@ActiveSchool() schoolId: string, @Query() query: ListSharesQueryDto) {
    return this.performance.listShares(schoolId, query);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Post('shares')
  createShare(
    @ActiveSchool() schoolId: string,
    @Body() dto: SharePerformanceDto,
    @CurrentUser() user: any,
  ) {
    return this.performance.createShare(schoolId, dto, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Delete('shares/:id')
  revokeShare(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.performance.revokeShare(schoolId, id, user?.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Get('report-schedule')
  getReportSchedule(@ActiveSchool() schoolId: string) {
    return this.performance.getReportSchedule(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Put('report-schedule')
  updateReportSchedule(
    @ActiveSchool() schoolId: string,
    @Body() dto: PerformanceReportScheduleDto,
    @CurrentUser() user: any,
  ) {
    return this.performance.updateReportSchedule(schoolId, dto, user?.id);
  }
}
