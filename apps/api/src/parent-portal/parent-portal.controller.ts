import { Controller, Get, Param, Query, UseGuards, Res } from '@nestjs/common';
import { ParentPortalService } from './parent-portal.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { Roles } from '../auth/decorators/roles.decorator';

@Controller('parent')
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Roles('PARENT', 'SCHOOL_ADMIN') // Allow parent or admin
export class ParentPortalController {
  constructor(private readonly parentService: ParentPortalService) {}

  @Get('dashboard')
  getDashboard(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.parentService.getDashboard(user.id, schoolId);
  }

  @Get('attendance-notifications')
  getAttendanceNotifications(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Query('days') days?: string,
  ) {
    return this.parentService.getAttendanceNotifications(
      user.id,
      schoolId,
      days ? Number(days) : 30,
    );
  }

  @Get('children')
  getChildren(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    // Already part of dashboard, but here for completeness
    return this.parentService.getDashboard(user.id, schoolId).then(d => d.students);
  }

  @Get('children/:studentId/profile')
  getChildProfile(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildProfile(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/academics')
  getChildAcademics(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildAcademics(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/timetable')
  getChildTimetable(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildTimetable(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/attendance')
  getChildAttendance(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildAttendance(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/attendance/summary')
  getChildAttendanceSummary(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Query() query: any,
  ) {
    return this.parentService.getChildAttendanceSummary(user.id, schoolId, studentId, {
      academicYearId: query?.academicYearId,
      termId: query?.termId,
      startDate: query?.startDate || query?.from,
      endDate: query?.endDate || query?.to,
    });
  }

  @Get('children/:studentId/results')
  getChildResults(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildResults(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/assessments')
  getChildAssessments(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildAssessments(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/assignments')
  getChildAssignments(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildAssignments(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/finance')
  getChildFinance(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildFinance(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/transport')
  getChildTransport(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildTransport(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/library')
  getChildLibrary(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildLibrary(user.id, schoolId, studentId);
  }
  @Get('children/:studentId/progress')
  getChildProgress(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Query() query: any,
  ) {
    return this.parentService.getChildProgress(user.id, schoolId, studentId, {
      academicYearId: typeof query?.academicYearId === 'string' && query.academicYearId.trim() ? query.academicYearId.trim() : undefined,
      termId: typeof query?.termId === 'string' && query.termId.trim() ? query.termId.trim() : undefined,
      subjectId: typeof query?.subjectId === 'string' && query.subjectId.trim() ? query.subjectId.trim() : undefined,
      from: typeof query?.from === 'string' && query.from.trim() ? query.from.trim() : undefined,
      to: typeof query?.to === 'string' && query.to.trim() ? query.to.trim() : undefined,
    });
  }

  @Get('children/:studentId/development')
  getChildDevelopment(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Query() query: any,
  ) {
    return this.parentService.getChildDevelopment(user.id, schoolId, studentId, {
      academicYearId: typeof query?.academicYearId === 'string' && query.academicYearId.trim() ? query.academicYearId.trim() : undefined,
      termId: typeof query?.termId === 'string' && query.termId.trim() ? query.termId.trim() : undefined,
      subjectId: typeof query?.subjectId === 'string' && query.subjectId.trim() ? query.subjectId.trim() : undefined,
      from: typeof query?.from === 'string' && query.from.trim() ? query.from.trim() : undefined,
      to: typeof query?.to === 'string' && query.to.trim() ? query.to.trim() : undefined,
    });
  }

  @Get('children/:studentId/report-cards')
  getChildReportCards(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.parentService.getChildReportCards(user.id, schoolId, studentId);
  }

  @Get('children/:studentId/report-cards/:id/pdf')
  async downloadReportCardPdf(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Param('id') reportCardId: string,
    @Res() res: any,
  ) {
    const { buffer, filename } = await this.parentService.getChildReportCardPdf(user.id, schoolId, studentId, reportCardId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Get('children/:studentId/transcript/pdf')
  async downloadTranscriptPdf(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Res() res: any,
  ) {
    const { buffer, filename } = await this.parentService.getChildTranscriptPdf(user.id, schoolId, studentId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

}
