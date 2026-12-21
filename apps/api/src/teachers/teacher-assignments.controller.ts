import { Controller, Get, Post, Patch, Body, Delete, Param, Query, UseGuards } from '@nestjs/common';
import { TeacherAssignmentsService } from './teacher-assignments.service';
import { CreateTeacherAssignmentDto, UpdateTeacherAssignmentDto, TeacherAssignmentFilterDto } from './dto/teacher-assignment.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('teacher-assignments')
export class TeacherAssignmentsController {
  constructor(private readonly assignmentsService: TeacherAssignmentsService) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Post()
  create(
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateTeacherAssignmentDto,
    @CurrentUser() user: any
  ) {
    return this.assignmentsService.create(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER')
  @Get()
  findAll(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Query() filters: TeacherAssignmentFilterDto,
  ) {
    return this.assignmentsService.findAll(schoolId, filters, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Get('workload')
  getWorkload(
    @ActiveSchool() schoolId: string,
    @Query('academicYearId') academicYearId?: string,
    @Query('termId') termId?: string,
  ) {
    return this.assignmentsService.getWorkload(schoolId, { academicYearId, termId });
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Patch(':id')
  update(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateTeacherAssignmentDto,
    @CurrentUser() user: any,
  ) {
    return this.assignmentsService.update(schoolId, id, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Patch(':id/deactivate')
  deactivate(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.assignmentsService.deactivate(schoolId, id, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Patch(':id/reactivate')
  reactivate(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.assignmentsService.reactivate(schoolId, id, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Delete(':id')
  remove(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any
  ) {
    return this.assignmentsService.remove(schoolId, id, user.id);
  }
}
