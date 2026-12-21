import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { StudentProgressService } from './student-progress.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { TeacherAccessService } from '../common/access/teacher-access.service';
import {
  CreateFeedbackDto,
  UpdateFeedbackDto,
  CreateAchievementDto,
  UpdateAchievementDto,
  CreateResourceDto,
  UpdateResourceDto,
} from './dto/student-progress.dto';

@Controller('student-progress')
@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Roles('TEACHER', 'SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR', 'SUPER_ADMIN', 'PLATFORM_SUPER_ADMIN')
export class StudentProgressController {
  constructor(
    private readonly progress: StudentProgressService,
    private readonly teacherAccess: TeacherAccessService,
  ) {}

  private filters(query: any) {
    const pick = (value: any) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
    return {
      academicYearId: pick(query?.academicYearId),
      termId: pick(query?.termId),
      subjectId: pick(query?.subjectId),
      from: pick(query?.from),
      to: pick(query?.to),
    };
  }

  private async actor(schoolId: string, user: any) {
    const scope = await this.teacherAccess.resolve(schoolId, user);
    return {
      scope,
      context: {
        id: user.id,
        teacherId: scope.teacherId,
        manager: scope.isManager || scope.unrestricted,
      },
    };
  }

  @Get('students/:studentId')
  async getStudent(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Query() query: any,
  ) {
    const { scope } = await this.actor(schoolId, user);
    await this.teacherAccess.assertStudentAccess(schoolId, scope, studentId);
    return this.progress.getStudentGrowthForTeacher(schoolId, studentId, this.filters(query));
  }

  @Post('students/:studentId/feedback')
  async createFeedback(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Body() dto: CreateFeedbackDto,
  ) {
    const { scope, context } = await this.actor(schoolId, user);
    await this.teacherAccess.assertStudentAccess(schoolId, scope, studentId);
    return this.progress.createFeedback(schoolId, studentId, context, dto);
  }

  @Patch('feedback/:feedbackId')
  async updateFeedback(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('feedbackId') feedbackId: string,
    @Body() dto: UpdateFeedbackDto,
  ) {
    const { context } = await this.actor(schoolId, user);
    return this.progress.updateFeedback(schoolId, feedbackId, context, dto);
  }

  @Delete('feedback/:feedbackId')
  async deleteFeedback(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('feedbackId') feedbackId: string,
  ) {
    const { context } = await this.actor(schoolId, user);
    return this.progress.deleteFeedback(schoolId, feedbackId, context);
  }

  @Post('students/:studentId/achievements')
  async createAchievement(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Body() dto: CreateAchievementDto,
  ) {
    const { scope } = await this.actor(schoolId, user);
    await this.teacherAccess.assertStudentAccess(schoolId, scope, studentId);
    return this.progress.createAchievement(schoolId, studentId, user.id, dto);
  }

  @Patch('students/:studentId/achievements/:achievementId')
  async updateAchievement(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Param('achievementId') achievementId: string,
    @Body() dto: UpdateAchievementDto,
  ) {
    const { scope } = await this.actor(schoolId, user);
    await this.teacherAccess.assertStudentAccess(schoolId, scope, studentId);
    return this.progress.updateAchievement(schoolId, studentId, achievementId, user.id, dto);
  }

  @Delete('students/:studentId/achievements/:achievementId')
  async deleteAchievement(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Param('achievementId') achievementId: string,
  ) {
    const { scope } = await this.actor(schoolId, user);
    await this.teacherAccess.assertStudentAccess(schoolId, scope, studentId);
    return this.progress.deleteAchievement(schoolId, studentId, achievementId, user.id);
  }

  @Get('resources')
  async listResources(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Query() query: any,
  ) {
    const { scope } = await this.actor(schoolId, user);
    const teacherId = scope.isManager || scope.unrestricted ? undefined : scope.teacherId;
    if (!scope.isManager && !scope.unrestricted && !teacherId) return [];
    return this.progress.listManagedResources(schoolId, {
      teacherId: teacherId || undefined,
      classId: query?.classId || undefined,
      subjectId: query?.subjectId || undefined,
    });
  }

  @Post('resources')
  async createResource(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateResourceDto,
  ) {
    const { scope, context } = await this.actor(schoolId, user);
    if (!scope.isManager && !scope.unrestricted) {
      if (!dto?.classId && !dto?.subjectId) {
        throw new BadRequestException('Choose the class or subject this resource is for.');
      }
      this.teacherAccess.assertCovers(scope, {
        classId: dto?.classId || null,
        sectionId: dto?.sectionId || null,
        subjectId: dto?.subjectId || null,
      });
    }
    return this.progress.createResource(schoolId, context, dto);
  }

  @Patch('resources/:resourceId')
  async updateResource(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('resourceId') resourceId: string,
    @Body() dto: UpdateResourceDto,
  ) {
    const { context } = await this.actor(schoolId, user);
    return this.progress.updateResource(schoolId, resourceId, context, dto);
  }

  @Delete('resources/:resourceId')
  async deleteResource(
    @CurrentUser() user: any,
    @ActiveSchool() schoolId: string,
    @Param('resourceId') resourceId: string,
  ) {
    const { context } = await this.actor(schoolId, user);
    return this.progress.deleteResource(schoolId, resourceId, context);
  }
}
