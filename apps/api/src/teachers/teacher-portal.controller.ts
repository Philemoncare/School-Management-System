import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { TeacherPortalService } from './teacher-portal.service';
import { TeacherDutyService } from './teacher-duty.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Roles('TEACHER')
@Controller('teacher-portal')
export class TeacherPortalController {
  constructor(
    private readonly teacherPortalService: TeacherPortalService,
    private readonly teacherDutyService: TeacherDutyService,
  ) {}

  @Get('dashboard')
  getDashboard(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.teacherPortalService.getDashboardMetrics(user.id, schoolId);
  }

  /** Profile, assigned duties and work score for the signed-in teacher. */
  @Get('workspace')
  getWorkspace(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.teacherDutyService.getMyWorkspace(user.id, schoolId);
  }

  @Patch('photo')
  updatePhoto(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Body() body: { photoUrl?: string | null; photoAssetId?: string | null },
  ) {
    return this.teacherPortalService.updateMyPhoto(user.id, schoolId, body || {});
  }

  @Get('assignments')
  getAssignments(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.teacherPortalService.getMyAssignments(user.id, schoolId);
  }

  @Get('students')
  getStudents(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.teacherPortalService.getMyStudents(user.id, schoolId);
  }

  @Get('timetable')
  getTimetable(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.teacherPortalService.getMyTimetable(user.id, schoolId);
  }

  @Get('reports/summary')
  getReportsSummary(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.teacherPortalService.getReportsSummary(user.id, schoolId);
  }

  @Get('class-assignments')
  getClassAssignments(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.teacherPortalService.getClassAssignments(user.id, schoolId);
  }

  @Post('class-assignments')
  createClassAssignment(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Body() dto: any,
  ) {
    return this.teacherPortalService.createClassAssignment(user.id, schoolId, dto);
  }
}
