import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { TeacherDutyService } from './teacher-duty.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

const OVERSEER_ROLES = [
  'SCHOOL_ADMIN',
  'ADMIN',
  'PRINCIPAL',
  'HR',
  'HR_OFFICER',
  'ACADEMIC_COORDINATOR',
] as const;

/**
 * Overseers (school admin, principal, HR) decide which extra duties a teacher
 * carries. Duties never change the teacher's base role; they only unlock
 * workspace shortcuts and show on the teacher's profile.
 */
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Roles(...OVERSEER_ROLES)
@Controller('teachers')
export class TeacherDutyController {
  constructor(private readonly teacherDutyService: TeacherDutyService) {}

  @Get(':id/duties')
  list(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.teacherDutyService.listForTeacher(schoolId, id);
  }

  @Get(':id/work-summary')
  workSummary(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.teacherDutyService.getForTeacher(schoolId, id);
  }

  @Post(':id/duties')
  replace(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() body: { duties?: string[] },
    @CurrentUser() user: any,
  ) {
    return this.teacherDutyService.setForTeacher(
      schoolId,
      id,
      body?.duties || [],
      user.id,
    );
  }
}
