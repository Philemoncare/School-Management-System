import { Controller, Get, Post, Patch, Put, Delete, Body, Param, UseGuards, Query, BadRequestException } from '@nestjs/common';
import { HRService } from './hr.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  CreateDepartmentDto,
  UpdateDepartmentDto,
  UpdateDepartmentStatusDto,
  DepartmentMemberDto,
  DepartmentAssignmentsDto,
  CreatePositionDto,
  UpdatePositionDto,
  CreateLeaveTypeDto,
  CreateLeaveRequestDto,
  MarkStaffAttendanceDto,
  CreateStaffDocumentDto
} from './dto/hr.dto';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('hr')
export class HRController {
  constructor(private readonly hrService: HRService) {}

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Get('dashboard')
  getDashboard(@ActiveSchool() schoolId: string) {
    return this.hrService.getDashboardMetrics(schoolId);
  }

  // Directory
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR')
  @Get('staff')
  getStaffDirectory(@ActiveSchool() schoolId: string, @Query() filters: any) {
    return this.hrService.getStaffDirectory(schoolId, filters);
  }

  // Departments
  // ACADEMIC_COORDINATOR is included because the teacher-profile screen loads
  // these lookups to offer duty/department assignment.
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR', 'ACADEMIC_COORDINATOR')
  @Get('departments')
  getDepartments(
    @ActiveSchool() schoolId: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.hrService.findAllDepartments(schoolId, includeInactive !== 'false');
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Post('departments')
  createDepartment(
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateDepartmentDto,
    @CurrentUser() user: any,
  ) {
    return this.hrService.createDepartment(schoolId, dto, user?.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR')
  @Get('departments/:id')
  getDepartment(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.hrService.getDepartmentDetail(schoolId, id);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Patch('departments/:id')
  updateDepartment(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateDepartmentDto,
    @CurrentUser() user: any,
  ) {
    return this.hrService.updateDepartment(schoolId, id, dto, user?.id);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Patch('departments/:id/status')
  setDepartmentStatus(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateDepartmentStatusDto,
    @CurrentUser() user: any,
  ) {
    return this.hrService.setDepartmentStatus(schoolId, id, dto.isActive, user?.id);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Post('departments/:id/members')
  assignDepartmentMember(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: DepartmentMemberDto,
    @CurrentUser() user: any,
  ) {
    return this.hrService.assignDepartmentMember(
      schoolId,
      id,
      dto.memberType,
      dto.memberId,
      user?.id,
    );
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Delete('departments/:id/members/:memberType/:memberId')
  removeDepartmentMember(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Param('memberType') memberType: string,
    @Param('memberId') memberId: string,
    @CurrentUser() user: any,
  ) {
    const normalized = String(memberType || '').toUpperCase();
    if (!['TEACHER', 'STAFF'].includes(normalized)) {
      throw new BadRequestException('Member type must be TEACHER or STAFF.');
    }
    return this.hrService.removeDepartmentMember(
      schoolId,
      id,
      normalized as 'TEACHER' | 'STAFF',
      memberId,
      user?.id,
    );
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Put('departments/:id/subjects')
  setDepartmentSubjects(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: DepartmentAssignmentsDto,
    @CurrentUser() user: any,
  ) {
    return this.hrService.setDepartmentSubjects(schoolId, id, dto.subjectIds || [], user?.id);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Put('departments/:id/classes')
  setDepartmentClasses(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: DepartmentAssignmentsDto,
    @CurrentUser() user: any,
  ) {
    return this.hrService.setDepartmentClasses(schoolId, id, dto.classIds || [], user?.id);
  }

  // Positions
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR')
  @Get('positions')
  getPositions(@ActiveSchool() schoolId: string) {
    return this.hrService.findAllPositions(schoolId);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Post('positions')
  createPosition(@ActiveSchool() schoolId: string, @Body() dto: CreatePositionDto) {
    return this.hrService.createPosition(schoolId, dto);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Patch('positions/:id')
  updatePosition(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePositionDto,
  ) {
    return this.hrService.updatePosition(schoolId, id, dto);
  }

  // Self-service
  @Get('me/leave')
  getMyLeaveRequests(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    return this.hrService.getMyLeaveRequests(schoolId, user.id);
  }

  @Get('me/leave-balances')
  getMyLeaveBalances(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    return this.hrService.getMyLeaveBalances(schoolId, user.id);
  }

  @Get('me/schedule')
  getMySchedule(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    return this.hrService.getMySchedule(schoolId, user.id);
  }

  // Leave
  @Get('leave/types')
  getLeaveTypes(@ActiveSchool() schoolId: string) {
    return this.hrService.getLeaveTypes(schoolId);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Post('leave/types')
  createLeaveType(
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateLeaveTypeDto,
    @CurrentUser() user: any,
  ) {
    return this.hrService.createLeaveType(schoolId, dto, user?.id);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN', 'PRINCIPAL')
  @Get('leave/requests')
  getLeaveRequests(@ActiveSchool() schoolId: string, @Query() filters: any) {
    return this.hrService.findAllLeaveRequests(schoolId, filters);
  }

  @Post('leave/requests')
  requestLeave(@ActiveSchool() schoolId: string, @Body() dto: CreateLeaveRequestDto, @CurrentUser() user: any) {
    return this.hrService.requestLeave(schoolId, dto, user.id);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Post('leave/requests/:id/approve')
  approveLeave(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.hrService.approveLeave(schoolId, id, user.id);
  }

  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Post('leave/requests/:id/reject')
  rejectLeave(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() body: { comments?: string }
  ) {
    return this.hrService.rejectLeave(schoolId, id, user.id, body?.comments);
  }

  // Attendance
  @Roles('HR_OFFICER', 'SCHOOL_ADMIN')
  @Post('attendance')
  markAttendance(@ActiveSchool() schoolId: string, @Body() dto: MarkStaffAttendanceDto, @CurrentUser() user: any) {
    return this.hrService.markAttendance(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR')
  @Get('attendance')
  getAttendance(@ActiveSchool() schoolId: string, @Query('date') date?: string) {
    const target = date ? new Date(date) : new Date();
    if (Number.isNaN(target.getTime())) {
      throw new BadRequestException('Invalid attendance date');
    }
    // The service normalises to the UTC day so reads and writes agree.
    return this.hrService.getAttendance(schoolId, target);
  }

  // Documents
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR')
  @Post('documents')
  uploadDocument(@ActiveSchool() schoolId: string, @Body() dto: CreateStaffDocumentDto, @CurrentUser() user: any) {
    return this.hrService.uploadDocument(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR')
  @Get('staff/:id/documents')
  getDocuments(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Query('type') type: 'STAFF' | 'TEACHER',
  ) {
    if (type === 'STAFF') return this.hrService.getStaffDocuments(schoolId, id, undefined);
    return this.hrService.getStaffDocuments(schoolId, undefined, id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR')
  @Get('staff/:id/profile')
  getStaffProfile(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.hrService.getStaffProfile(schoolId, id);
  }
}
