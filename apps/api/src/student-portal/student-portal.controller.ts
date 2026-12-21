import { Controller, Get, Post, Body, Param, UseGuards, Patch, Delete, Query, Res } from '@nestjs/common';
import { StudentPortalService } from './student-portal.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { Roles } from '../auth/decorators/roles.decorator';

function progressFilters(query: any) {
  const pick = (value: any) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
  return {
    academicYearId: pick(query?.academicYearId),
    termId: pick(query?.termId),
    subjectId: pick(query?.subjectId),
    from: pick(query?.from),
    to: pick(query?.to),
  };
}

@Controller('student')
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Roles('STUDENT')
export class StudentPortalController {
  constructor(private readonly studentPortalService: StudentPortalService) {}

  @Get('dashboard')
  getDashboard(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getDashboard(user.id, schoolId);
  }

  @Get('profile')
  getProfile(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getProfile(user.id, schoolId);
  }

  @Patch('profile')
  updateProfile(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Body() dto: any,
  ) {
    return this.studentPortalService.updateProfile(user.id, schoolId, dto);
  }

  @Patch('profile/photo')
  updateProfilePhoto(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Body() body: { photoUrl?: string | null; photoAssetId?: string | null },
  ) {
    return this.studentPortalService.updateProfilePhoto(user.id, schoolId, body || {});
  }

  @Get('progress')
  getProgress(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Query() query: any,
  ) {
    return this.studentPortalService.getProgress(user.id, schoolId, progressFilters(query));
  }

  @Get('development')
  getDevelopment(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Query() query: any,
  ) {
    return this.studentPortalService.getDevelopment(user.id, schoolId, progressFilters(query));
  }

  @Get('goals')
  getGoals(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getGoals(user.id, schoolId);
  }

  @Post('goals')
  createGoal(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Body() dto: any,
  ) {
    return this.studentPortalService.createGoal(user.id, schoolId, dto);
  }

  @Patch('goals/:id')
  updateGoal(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('id') goalId: string,
    @Body() dto: any,
  ) {
    return this.studentPortalService.updateGoal(user.id, schoolId, goalId, dto);
  }

  @Delete('goals/:id')
  deleteGoal(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('id') goalId: string,
  ) {
    return this.studentPortalService.deleteGoal(user.id, schoolId, goalId);
  }

  @Get('subjects')
  getSubjects(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getClassesAndSubjects(user.id, schoolId);
  }

  @Get('timetable')
  getTimetable(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getTimetable(user.id, schoolId);
  }

  @Get('attendance')
  getAttendance(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getAttendance(user.id, schoolId);
  }

  @Get('attendance/summary')
  getAttendanceSummary(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Query() query: any,
  ) {
    return this.studentPortalService.getAttendanceSummary(user.id, schoolId, {
      academicYearId: query?.academicYearId,
      termId: query?.termId,
      startDate: query?.startDate || query?.from,
      endDate: query?.endDate || query?.to,
    });
  }

  @Get('assessments')
  getAssessments(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getAssessments(user.id, schoolId);
  }

  @Get('assignments')
  getAssignments(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getAssignments(user.id, schoolId);
  }

  @Post('assignments/:id/submit')
  submitAssignment(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('id') assignmentId: string,
    @Body() dto: { fileUrl: string; content: string },
  ) {
    return this.studentPortalService.submitAssignment(user.id, schoolId, assignmentId, dto.fileUrl, dto.content);
  }

  @Get('results')
  getResults(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getResults(user.id, schoolId);
  }

  @Get('report-cards')
  getReportCards(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getReportCards(user.id, schoolId);
  }

  @Get('report-cards/:id/pdf')
  async downloadReportCardPdf(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('id') reportCardId: string,
    @Res() res: any,
  ) {
    const { buffer, filename } = await this.studentPortalService.getReportCardPdf(user.id, schoolId, reportCardId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Get('receipts/:id/pdf')
  async downloadReceiptPdf(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('id') receiptId: string,
    @Res() res: any,
  ) {
    const { buffer, filename } = await this.studentPortalService.getReceiptPdf(user.id, schoolId, receiptId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Get('resources')
  getResources(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Query() query: any,
  ) {
    return this.studentPortalService.getResources(user.id, schoolId, query);
  }

  @Get('resources/:id')
  getResource(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('id') resourceId: string,
  ) {
    return this.studentPortalService.getResource(user.id, schoolId, resourceId);
  }

  @Get('resources/:id/download')
  downloadResource(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('id') resourceId: string,
  ) {
    return this.studentPortalService.downloadResource(user.id, schoolId, resourceId);
  }

  @Get('finance')
  getFinance(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getFeesAndInvoices(user.id, schoolId);
  }

  @Get('library')
  getLibrary(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getLibraryLoans(user.id, schoolId);
  }

  @Get('transport')
  getTransport(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getTransportAssignment(user.id, schoolId);
  }

  @Get('announcements')
  getAnnouncements(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getAnnouncements(user.id, schoolId);
  }

  @Get('teachers')
  getTeachers(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getTeachers(user.id, schoolId);
  }

  @Get('examinations')
  getExaminations(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getExaminations(user.id, schoolId);
  }

  @Get('school')
  getSchool(@CurrentUser() user: any, @ActiveSchool() schoolId: string) {
    return this.studentPortalService.getSchoolInfo(user.id, schoolId);
  }
}
