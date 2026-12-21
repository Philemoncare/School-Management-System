import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AssessmentsService } from './assessments.service';
import { ScoresService } from './scores.service';
import { CreateAssessmentDto, UpdateAssessmentDto } from './dto/assessment.dto';
import { CreateAssessmentTypeDto, UpdateAssessmentTypeDto } from './dto/assessment-type.dto';
import { BulkEnterScoresDto, EnterScoreDto, ImportScoresDto } from './dto/score.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

const MANAGERS = ['SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'] as const;
const ALL = [...MANAGERS, 'TEACHER'] as const;

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('assessments')
export class AssessmentsController {
  constructor(
    private readonly assessmentsService: AssessmentsService,
    private readonly scoresService: ScoresService,
  ) {}

  // Types
  @Roles(...MANAGERS)
  @Post('types')
  createType(@ActiveSchool() schoolId: string, @Body() dto: CreateAssessmentTypeDto, @CurrentUser() user: any) {
    return this.assessmentsService.createType(schoolId, dto, user.id);
  }

  @Roles(...ALL)
  @Get('types')
  findAllTypes(@ActiveSchool() schoolId: string) {
    return this.assessmentsService.findAllTypes(schoolId);
  }

  @Roles(...MANAGERS)
  @Patch('types/:id')
  updateType(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateAssessmentTypeDto,
    @CurrentUser() user: any,
  ) {
    return this.assessmentsService.updateType(schoolId, id, dto, user.id);
  }

  // Assessments
  @Roles(...ALL)
  @Post()
  create(@ActiveSchool() schoolId: string, @Body() dto: CreateAssessmentDto, @CurrentUser() user: any) {
    return this.assessmentsService.create(schoolId, dto, user);
  }

  @Roles(...ALL)
  @Get()
  findAll(@ActiveSchool() schoolId: string, @Query() filters: any, @CurrentUser() user: any) {
    return this.assessmentsService.findAll(schoolId, filters, user);
  }

  @Roles(...ALL)
  @Get('ca-compilation')
  getCaCompilation(
    @ActiveSchool() schoolId: string,
    @Query('academicYearId') academicYearId: string,
    @Query('termId') termId: string,
    @Query('classId') classId: string,
    @Query('sectionId') sectionId: string,
    @Query('subjectId') subjectId: string,
    @CurrentUser() user: any,
  ) {
    return this.assessmentsService.getCaCompilation(
      schoolId,
      { academicYearId, termId, classId, sectionId, subjectId },
      user,
    );
  }

  @Roles(...ALL)
  @Get(':id/completion')
  completion(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.assessmentsService.getCompletionStatus(schoolId, id, user);
  }

  @Roles(...ALL)
  @Get(':id')
  findOne(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.assessmentsService.findOne(schoolId, id, user);
  }

  @Roles(...ALL)
  @Patch(':id')
  update(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() dto: UpdateAssessmentDto, @CurrentUser() user: any) {
    return this.assessmentsService.update(schoolId, id, dto, user);
  }

  @Roles(...ALL)
  @Patch(':id/status')
  updateStatus(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() body: { status: any; reason?: string },
    @CurrentUser() user: any,
  ) {
    return this.assessmentsService.updateStatus(schoolId, id, body?.status, user, body?.reason);
  }

  @Roles(...ALL)
  @Post(':id/submit')
  submit(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.assessmentsService.submit(schoolId, id, user);
  }

  @Roles(...MANAGERS)
  @Post(':id/review')
  review(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.assessmentsService.review(schoolId, id, user);
  }

  @Roles(...MANAGERS)
  @Post(':id/approve')
  approve(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.assessmentsService.approve(schoolId, id, user);
  }

  @Roles(...MANAGERS)
  @Post(':id/reject')
  reject(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @CurrentUser() user: any,
  ) {
    return this.assessmentsService.reject(schoolId, id, body?.reason || '', user);
  }

  @Roles(...MANAGERS)
  @Post(':id/publish')
  publish(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.assessmentsService.publish(schoolId, id, user);
  }

  // Scores
  @Roles(...ALL)
  @Get(':id/scores')
  getScores(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.scoresService.getScores(schoolId, id, user);
  }

  @Roles(...ALL)
  @Get(':id/eligible-students')
  getEligibleStudents(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.scoresService.getEligibleStudents(schoolId, id, user);
  }

  @Roles(...ALL)
  @Post(':id/scores')
  enterScore(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: EnterScoreDto,
    @CurrentUser() user: any,
  ) {
    return this.scoresService.enterScore(schoolId, id, dto, user);
  }

  @Roles(...ALL)
  @Post(':id/bulk-mark')
  bulkMark(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() dto: BulkEnterScoresDto, @CurrentUser() user: any) {
    return this.scoresService.bulkEnterScores(schoolId, id, dto, user);
  }

  @Roles(...ALL)
  @Post(':id/scores/bulk')
  bulkScores(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() dto: BulkEnterScoresDto, @CurrentUser() user: any) {
    return this.scoresService.bulkEnterScores(schoolId, id, dto, user);
  }

  @Roles(...ALL)
  @Post(':id/scores/import')
  importScores(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: ImportScoresDto,
    @CurrentUser() user: any,
  ) {
    return this.scoresService.importScores(schoolId, id, dto, user);
  }
}
