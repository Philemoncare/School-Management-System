import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, Query } from '@nestjs/common';
import { TimetableService } from './timetable.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  CreateRoomDto,
  CreateBellScheduleDto,
  CreateTimetableEntryDto,
  CreateTimetableVersionDto,
  CreateSubstitutionDto,
  CreateCalendarEventDto,
  UpdateCalendarEventDto
} from './dto/timetable.dto';
import { EntryStatus } from '@prisma/client';
import { TeacherAccessService } from '../common/access/teacher-access.service';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('timetable')
export class TimetableController {
  constructor(
    private readonly timetableService: TimetableService,
    private readonly access: TeacherAccessService,
  ) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TIMETABLE_OFFICER')
  @Get('dashboard')
  getDashboard(@ActiveSchool() schoolId: string) {
    return this.timetableService.getDashboardMetrics(schoolId);
  }

  // Rooms
  @Get('rooms')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TIMETABLE_OFFICER', 'ACADEMIC_COORDINATOR')
  getRooms(@ActiveSchool() schoolId: string) {
    return this.timetableService.findAllRooms(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'TIMETABLE_OFFICER')
  @Post('rooms')
  createRoom(@ActiveSchool() schoolId: string, @Body() dto: CreateRoomDto, @CurrentUser() user: any) {
    return this.timetableService.createRoom(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'TIMETABLE_OFFICER')
  @Patch('rooms/:id')
  updateRoom(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: Partial<CreateRoomDto> & { status?: boolean },
    @CurrentUser() user: any,
  ) {
    return this.timetableService.updateRoom(schoolId, id, dto, user.id);
  }

  // Bell Schedules
  @Get('bell-schedules')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TIMETABLE_OFFICER', 'ACADEMIC_COORDINATOR')
  getBellSchedules(@ActiveSchool() schoolId: string) {
    return this.timetableService.findAllBellSchedules(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'TIMETABLE_OFFICER')
  @Post('bell-schedules')
  createBellSchedule(@ActiveSchool() schoolId: string, @Body() dto: CreateBellScheduleDto, @CurrentUser() user: any) {
    return this.timetableService.createBellSchedule(schoolId, dto, user.id);
  }

  // Entries
  @Get('entries')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TIMETABLE_OFFICER', 'ACADEMIC_COORDINATOR', 'TEACHER', 'STUDENT')
  async getEntries(@ActiveSchool() schoolId: string, @Query() filters: any, @CurrentUser() user: any) {
    // If student, filter by their current class
    if (user.roles?.includes('STUDENT')) {
      const student = await this.timetableService.findStudentByUserId(schoolId, user.id);
      if (!student) return [];

      const enrollment = await this.timetableService.findCurrentEnrollment(student.id);
      if (!enrollment) return [];

      return this.timetableService.findAllEntries(schoolId, {
        classId: enrollment.classId,
        sectionId: enrollment.sectionId,
        status: EntryStatus.PUBLISHED
      });
    }

    const scope = await this.access.resolve(schoolId, user);
    if (scope.isTeacher && !scope.isManager) {
      if (!scope.teacherId) return [];
      return this.timetableService.findAllEntries(schoolId, {
        ...filters,
        teacherId: scope.teacherId,
      });
    }

    return this.timetableService.findAllEntries(schoolId, filters);
  }

  @Roles('SCHOOL_ADMIN', 'TIMETABLE_OFFICER')
  @Post('entries')
  createEntry(@ActiveSchool() schoolId: string, @Body() dto: CreateTimetableEntryDto, @CurrentUser() user: any) {
    return this.timetableService.createTimetableEntry(schoolId, dto, user.id);
  }

  // Substitutions
  @Get('substitutions')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TIMETABLE_OFFICER', 'ACADEMIC_COORDINATOR')
  getSubstitutions(@ActiveSchool() schoolId: string) {
    return this.timetableService.findAllSubstitutions(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'TIMETABLE_OFFICER', 'ACADEMIC_COORDINATOR')
  @Post('substitutions')
  createSubstitution(@ActiveSchool() schoolId: string, @Body() dto: CreateSubstitutionDto, @CurrentUser() user: any) {
    return this.timetableService.createSubstitution(schoolId, dto, user.id);
  }

  // Calendar
  @Get('calendar')
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TIMETABLE_OFFICER', 'ACADEMIC_COORDINATOR')
  getCalendar(@ActiveSchool() schoolId: string, @Query('academicYearId') academicYearId: string) {
    return this.timetableService.getCalendar(schoolId, academicYearId);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR')
  @Post('calendar')
  createCalendarEvent(@ActiveSchool() schoolId: string, @Body() dto: CreateCalendarEventDto, @CurrentUser() user: any) {
    return this.timetableService.createCalendarEvent(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR')
  @Patch('calendar/:id')
  updateCalendarEvent(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() dto: UpdateCalendarEventDto, @CurrentUser() user: any) {
    return this.timetableService.updateCalendarEvent(schoolId, id, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR')
  @Delete('calendar/:id')
  deleteCalendarEvent(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.timetableService.deleteCalendarEvent(schoolId, id, user.id);
  }
}
