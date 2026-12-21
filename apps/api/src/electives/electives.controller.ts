import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ElectivesService } from './electives.service';
import { SubmitElectiveChoiceDto, ReviewElectiveChoiceDto } from './dto/elective.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('electives')
export class ElectivesController {
  constructor(private readonly electivesService: ElectivesService) {}

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Get()
  findAll(
    @ActiveSchool() schoolId: string,
    @Query('studentId') studentId?: string,
    @Query('academicYearId') academicYearId?: string,
    @Query('status') status?: string,
  ) {
    return this.electivesService.findAll(schoolId, { studentId, academicYearId, status });
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER', 'STUDENT')
  @Get('available')
  getAvailableSubjects(@ActiveSchool() schoolId: string) {
    return this.electivesService.getAvailableSubjects(schoolId);
  }

  @Roles('STUDENT', 'SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL')
  @Get('my-choice')
  getMyChoice(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Query('studentId') studentId?: string,
    @Query('academicYearId') academicYearId?: string,
  ) {
    const resolvedStudentId = studentId || user.studentId;
    if (!resolvedStudentId) return null;
    return this.electivesService.findMyChoice(schoolId, resolvedStudentId, academicYearId);
  }

  @Roles('STUDENT', 'SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL')
  @Post('submit')
  submit(@ActiveSchool() schoolId: string, @Body() dto: SubmitElectiveChoiceDto, @CurrentUser() user: any) {
    return this.electivesService.submit(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Patch(':id/review')
  review(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() dto: ReviewElectiveChoiceDto, @CurrentUser() user: any) {
    return this.electivesService.review(schoolId, id, dto, user.id);
  }
}
