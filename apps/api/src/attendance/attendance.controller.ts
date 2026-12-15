import { Controller, Get, Post, Body, Patch, Param, UseGuards, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AttendanceService } from './attendance.service';
import { CreateAttendanceSessionDto, UpdateAttendanceSessionDto } from './dto/attendance-session.dto';
import { MarkAttendanceDto, BulkMarkAttendanceDto } from './dto/student-attendance.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AttendanceSessionStatus } from '@prisma/client';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Post('sessions')
  createSession(
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateAttendanceSessionDto,
    @CurrentUser() user: any
  ) {
    return this.attendanceService.createSession(schoolId, dto, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('records')
  findRecords(@ActiveSchool() schoolId: string, @Query() filters: any, @CurrentUser() user: any) {
    return this.attendanceService.findRecords(schoolId, filters, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('records/:id/history')
  getRecordHistory(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.attendanceService.getRecordHistory(schoolId, id, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('settings')
  getSettings(@ActiveSchool() schoolId: string) {
    return this.attendanceService.getPolicyForSchool(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('policy')
  getPolicy(@ActiveSchool() schoolId: string) {
    return this.attendanceService.getPolicyForSchool(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Patch('settings')
  updateSettings(
    @ActiveSchool() schoolId: string,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    return this.attendanceService.updatePolicyForSchool(schoolId, body, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('reports/summary')
  getReport(
    @ActiveSchool() schoolId: string,
    @Query() filters: any,
    @CurrentUser() user: any,
  ) {
    return this.attendanceService.getReport(schoolId, filters, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('reports/export')
  async exportReport(
    @ActiveSchool() schoolId: string,
    @Query() filters: any,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    const format = String(filters?.format || 'csv').toLowerCase();
    if (format === 'pdf') {
      const out = await this.attendanceService.exportReportPdf(schoolId, filters, user);
      res.setHeader('Content-Type', out.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
      res.send(out.buffer);
      return;
    }
    if (format === 'excel' || format === 'xlsx') {
      const out = await this.attendanceService.exportReportExcel(schoolId, filters, user);
      res.setHeader('Content-Type', out.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
      res.send(out.buffer);
      return;
    }
    const out = await this.attendanceService.exportReportCsv(schoolId, filters, user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.csv);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('sessions')
  findSessions(
    @ActiveSchool() schoolId: string,
    @Query() filters: any,
    @CurrentUser() user: any,
  ) {
    return this.attendanceService.findSessions(schoolId, filters, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('sessions/:id')
  getSession(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.attendanceService.getSessionWithRecords(schoolId, id, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('eligible-students')
  getEligibleStudentsForClass(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Query('classId') classId: string,
    @Query('sectionId') sectionId?: string,
    @Query('academicYearId') academicYearId?: string,
  ) {
    return this.attendanceService.getEligibleStudentsForClass(
      schoolId,
      classId,
      sectionId || undefined,
      academicYearId || undefined,
      user,
    );
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get('sessions/:id/eligible-students')
  getEligibleStudents(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.attendanceService.getEligibleStudents(schoolId, id, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Post('sessions/:id/mark')
  markAttendance(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: MarkAttendanceDto,
    @CurrentUser() user: any
  ) {
    return this.attendanceService.markAttendance(schoolId, id, dto, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Post('sessions/:id/bulk-mark')
  bulkMarkAttendance(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: BulkMarkAttendanceDto,
    @CurrentUser() user: any
  ) {
    return this.attendanceService.bulkMarkAttendance(schoolId, id, dto, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Patch('sessions/:id/complete')
  completeSession(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any
  ) {
    return this.attendanceService.updateSessionStatus(schoolId, id, AttendanceSessionStatus.COMPLETED, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Patch('sessions/:id/lock')
  lockSession(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any
  ) {
    return this.attendanceService.updateSessionStatus(schoolId, id, AttendanceSessionStatus.LOCKED, user);
  }
}
