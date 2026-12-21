import { Controller, Get, Post, Body, Patch, Param, UseGuards, Query, Res } from '@nestjs/common';
import { ResultsService } from './results.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  CreateExamPeriodDto,
  CreateExamSessionDto,
  UpdateExamPeriodDto,
  UpdateExamSessionDto,
} from './dto/examination.dto';
import { GenerateReportCardsDto } from './dto/report-card.dto';
import { ValidateImportResultsDto, ImportResultsDto } from './dto/result-import.dto';
import { ReportCardService } from './report-card.service';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('results')
export class ResultsController {
  constructor(
    private readonly resultsService: ResultsService,
    private readonly reportCardService: ReportCardService,
  ) {}

  // Examination Periods
  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Get('exam-periods')
  getExamPeriods(@ActiveSchool() schoolId: string) {
    return this.resultsService.findAllExamPeriods(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('exam-periods')
  createExamPeriod(@ActiveSchool() schoolId: string, @Body() dto: CreateExamPeriodDto, @CurrentUser() user: any) {
    return this.resultsService.createExamPeriod(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Patch('exam-periods/:id')
  updateExamPeriod(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateExamPeriodDto,
    @CurrentUser() user: any,
  ) {
    return this.resultsService.updateExamPeriod(schoolId, id, dto, user.id);
  }

  // Examination Sessions (the schedule inside a period)
  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Get('exam-periods/:id/sessions')
  getExamSessions(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.resultsService.findExamSessions(schoolId, id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('exam-periods/:id/sessions')
  createExamSession(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: CreateExamSessionDto,
    @CurrentUser() user: any,
  ) {
    return this.resultsService.createExamSession(schoolId, id, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Patch('exam-sessions/:id')
  updateExamSession(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateExamSessionDto,
    @CurrentUser() user: any,
  ) {
    return this.resultsService.updateExamSession(schoolId, id, dto, user.id);
  }

  // Result Operations
  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Get('completion')
  getCompletionStatus(
    @ActiveSchool() schoolId: string,
    @Query('classId') classId: string,
    @Query('academicYearId') academicYearId: string,
    @Query('termId') termId?: string,
  ) {
    return this.resultsService.getCompletionStatus(schoolId, { classId, academicYearId, termId: termId ?? null });
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('calculate')
  calculateResults(
    @ActiveSchool() schoolId: string,
    @Body('classId') classId: string,
    @Body('academicYearId') academicYearId: string,
    @Body('termId') termId: string,
    @CurrentUser() user: any
  ) {
    return this.resultsService.calculateResultsForClass(schoolId, classId, academicYearId, termId, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('publish')
  publishResults(
    @ActiveSchool() schoolId: string,
    @Body('classId') classId: string,
    @Body('academicYearId') academicYearId: string,
    @Body('termId') termId: string,
    @CurrentUser() user: any
  ) {
    return this.resultsService.publishResults(schoolId, classId, academicYearId, termId, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('void')
  voidResults(
    @ActiveSchool() schoolId: string,
    @Body() body: { subjectResultIds?: string[]; overallResultIds?: string[]; classId?: string; academicYearId?: string; termId?: string; reason?: string },
    @CurrentUser() user: any,
  ) {
    return this.resultsService.voidResults(schoolId, body, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('import/validate')
  validateImport(@ActiveSchool() schoolId: string, @Body() dto: ValidateImportResultsDto) {
    return this.resultsService.validateImportResults(schoolId, dto);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('import')
  importResults(@ActiveSchool() schoolId: string, @Body() dto: ImportResultsDto, @CurrentUser() user: any) {
    return this.resultsService.importResults(schoolId, dto, user.id);
  }

  // Result workflow
  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL', 'TEACHER')
  @Post('workflow/submit')
  submitResults(
    @ActiveSchool() schoolId: string,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    return this.resultsService.submitResults(schoolId, body || {}, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('workflow/review')
  reviewResults(
    @ActiveSchool() schoolId: string,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    return this.resultsService.reviewResults(schoolId, body || {}, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('workflow/approve')
  approveResults(
    @ActiveSchool() schoolId: string,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    return this.resultsService.approveResults(schoolId, body || {}, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('workflow/reject')
  rejectResults(
    @ActiveSchool() schoolId: string,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    return this.resultsService.rejectResults(schoolId, body || {}, body?.reason, user.id);
  }

  // Report Cards
  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Get('report-cards/template')
  getReportCardTemplate(@ActiveSchool() schoolId: string) {
    return this.reportCardService.getTemplate(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Patch('report-cards/template')
  updateReportCardTemplate(@ActiveSchool() schoolId: string, @Body() body: any, @CurrentUser() user: any) {
    return this.reportCardService.updateTemplate(schoolId, body || {}, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL', 'TEACHER')
  @Get('report-cards/preview')
  previewReportCard(@ActiveSchool() schoolId: string, @Query() query: any, @CurrentUser() user: any) {
    return this.reportCardService.preview(schoolId, query, user);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Post('report-cards/generate')
  generateReportCards(@ActiveSchool() schoolId: string, @Body() dto: GenerateReportCardsDto, @CurrentUser() user: any) {
    return this.reportCardService.generateReportCards(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Patch('report-cards/publish')
  publishReportCards(
    @ActiveSchool() schoolId: string,
    @Body() body: { classId?: string; academicYearId?: string; termId?: string | null },
    @CurrentUser() user: any,
  ) {
    return this.reportCardService.publishReportCards(schoolId, body || {}, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Get('report-cards/batch/pdf')
  async downloadReportCardsBatchPdf(@ActiveSchool() schoolId: string, @Query() filters: any, @Res() res: any) {
    const { buffer, filename } = await this.reportCardService.renderBatchPdf(schoolId, filters);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Get('report-cards')
  getReportCards(@ActiveSchool() schoolId: string, @Query() filters: any) {
    return this.reportCardService.findReportCards(schoolId, filters);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL', 'TEACHER')
  @Patch('report-cards/:id')
  updateReportCard(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.reportCardService.updateReportCard(schoolId, id, body || {}, user);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Patch('report-cards/:id/publish')
  publishReportCard(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.reportCardService.publishSingleReportCard(schoolId, id, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Patch('report-cards/:id/lock')
  lockReportCard(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.reportCardService.lockReportCard(schoolId, id, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL', 'TEACHER')
  @Get('report-cards/:id/pdf')
  async downloadReportCardPdf(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any, @Res() res: any) {
    const { buffer, filename } = await this.reportCardService.renderSinglePdf(schoolId, id, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL', 'TEACHER')
  @Get('transcripts/:studentId/pdf')
  async downloadTranscriptPdf(@ActiveSchool() schoolId: string, @Param('studentId') studentId: string, @CurrentUser() user: any, @Res() res: any) {
    const { buffer, filename } = await this.reportCardService.renderTranscriptPdf(schoolId, studentId, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Get('history')
  getHistory(@ActiveSchool() schoolId: string, @Query() filters: any) {
    return this.resultsService.getResultsHistory(schoolId, filters);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL', 'TEACHER')
  @Get('subject-results')
  getSubjectResults(@ActiveSchool() schoolId: string, @Query() filters: any, @CurrentUser() user: any) {
    return this.resultsService.findSubjectResults(schoolId, filters, user);
  }

  // Result corrections
  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL', 'TEACHER')
  @Get('corrections')
  getCorrections(@ActiveSchool() schoolId: string, @Query() filters: any, @CurrentUser() user: any) {
    return this.resultsService.findCorrectionRequests(schoolId, filters, user);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL', 'TEACHER')
  @Post('corrections')
  createCorrection(
    @ActiveSchool() schoolId: string,
    @Body() dto: { subjectResultId: string; newScore: number; reason: string },
    @CurrentUser() user: any,
  ) {
    return this.resultsService.createCorrectionRequest(schoolId, dto, user);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Patch('corrections/:id/approve')
  approveCorrection(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() body: { comments?: string },
  ) {
    return this.resultsService.approveCorrectionRequest(schoolId, id, user.id, body?.comments);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL')
  @Patch('corrections/:id/reject')
  rejectCorrection(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() body: { comments?: string },
  ) {
    return this.resultsService.rejectCorrectionRequest(schoolId, id, user.id, body?.comments);
  }

  // Portals
  @Roles('STUDENT', 'PARENT', 'GUARDIAN', 'SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR', 'TEACHER')
  @Get('my-results')
  async getMyResults(@ActiveSchool() schoolId: string, @CurrentUser() user: any, @Query('studentId') studentId?: string) {
    const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
    const targetStudentId = await this.resultsService.resolvePortalStudentId(
      user.id,
      schoolId,
      studentId,
      roles,
    );

    if (!targetStudentId) return [];
    return this.resultsService.getStudentResults(schoolId, targetStudentId);
  }
}
