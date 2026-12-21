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
import { GradingService } from './grading.service';
import { AssessmentStructuresService } from './assessment-structures.service';
import {
  ApplyGradingPresetDto,
  CreateAssessmentStructureDto,
  CreateGradingPolicyDto,
  CreateGradingScaleDto,
  PreviewGradingPolicyDto,
  UpdateAssessmentStructureDto,
  UpdateGradePointConfigDto,
  UpdateGradingPolicyDto,
  UpdateGradingScaleDto,
} from '../results/dto/grading.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

const MANAGERS = ['SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'] as const;
const READERS = [...MANAGERS, 'TEACHER'] as const;

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('grading')
export class GradingController {
  constructor(
    private readonly gradingService: GradingService,
    private readonly structuresService: AssessmentStructuresService,
  ) {}

  // Scales
  @Roles(...MANAGERS)
  @Post('scales')
  createScale(
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateGradingScaleDto,
    @CurrentUser() user: any,
  ) {
    return this.gradingService.createScale(schoolId, dto, user.id);
  }

  @Roles(...READERS)
  @Get('scales')
  findAllScales(@ActiveSchool() schoolId: string) {
    return this.gradingService.findAllScales(schoolId);
  }

  @Roles(...READERS)
  @Get('scales/:id')
  findOne(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.gradingService.findOne(schoolId, id);
  }

  @Roles(...MANAGERS)
  @Patch('scales/:id')
  updateScale(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateGradingScaleDto,
    @CurrentUser() user: any,
  ) {
    return this.gradingService.updateScale(schoolId, id, dto, user.id);
  }

  @Roles(...READERS)
  @Get('scales/:id/calculate')
  calculateGrade(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Query('percentage') percentage: string,
  ) {
    return this.gradingService.calculateGrade(schoolId, id, Number(percentage));
  }

  // Grade points / GPA configuration
  @Roles(...READERS)
  @Get('grade-points')
  getGradePointConfig(
    @ActiveSchool() schoolId: string,
    @Query('scaleId') scaleId?: string,
  ) {
    return this.gradingService.getGradePointConfig(schoolId, scaleId);
  }

  @Roles(...MANAGERS)
  @Patch('grade-points/:scaleId')
  updateGradePointConfig(
    @ActiveSchool() schoolId: string,
    @Param('scaleId') scaleId: string,
    @Body() dto: UpdateGradePointConfigDto,
    @CurrentUser() user: any,
  ) {
    return this.gradingService.updateGradePointConfig(schoolId, scaleId, dto, user.id);
  }

  // Policies
  @Roles(...MANAGERS)
  @Post('policies')
  createPolicy(
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateGradingPolicyDto,
    @CurrentUser() user: any,
  ) {
    return this.gradingService.createPolicy(schoolId, dto, user.id);
  }

  @Roles(...READERS)
  @Get('policies')
  listPolicies(@ActiveSchool() schoolId: string) {
    return this.gradingService.listPolicies(schoolId);
  }

  @Roles(...READERS)
  @Get('policies/effective')
  effectivePolicy(@ActiveSchool() schoolId: string, @Query() query: any) {
    return this.gradingService.effectivePolicy(schoolId, query || {});
  }

  @Roles(...READERS)
  @Get('policies/:id')
  getPolicy(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.gradingService.getPolicy(schoolId, id);
  }

  @Roles(...MANAGERS)
  @Patch('policies/:id')
  updatePolicy(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateGradingPolicyDto,
    @CurrentUser() user: any,
  ) {
    return this.gradingService.updatePolicy(schoolId, id, dto, user.id);
  }

  @Roles(...MANAGERS)
  @Patch('policies/:id/status')
  togglePolicyStatus(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body('status') status: boolean,
    @CurrentUser() user: any,
  ) {
    return this.gradingService.togglePolicyStatus(schoolId, id, Boolean(status), user.id);
  }

  @Roles(...READERS)
  @Post('policies/:id/preview')
  previewPolicy(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: PreviewGradingPolicyDto,
  ) {
    return this.gradingService.previewPolicy(schoolId, id, dto || {});
  }

  @Roles(...READERS)
  @Get('policies/:id/preview')
  previewPolicyGet(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Query() query: any,
  ) {
    const percentages = query?.percentages
      ? String(query.percentages)
          .split(',')
          .map((value) => Number(value.trim()))
          .filter((value) => Number.isFinite(value))
      : undefined;
    return this.gradingService.previewPolicy(schoolId, id, {
      percentages,
      scaleCode: query?.scaleCode,
    });
  }

  // Platform Ghanaian presets copied into this school
  @Roles(...READERS)
  @Get('presets')
  listPresets() {
    return this.gradingService.listPlatformPresets(false);
  }

  @Roles(...MANAGERS)
  @Post('presets/:code/apply')
  applyPreset(
    @ActiveSchool() schoolId: string,
    @Param('code') code: string,
    @Body() dto: ApplyGradingPresetDto,
    @CurrentUser() user: any,
  ) {
    return this.gradingService.applyPreset(schoolId, code, dto || {}, user.id);
  }

  // Assessment structures
  @Roles(...MANAGERS)
  @Post('structures')
  createStructure(
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateAssessmentStructureDto,
    @CurrentUser() user: any,
  ) {
    return this.structuresService.create(schoolId, dto, user.id);
  }

  @Roles(...READERS)
  @Get('structures')
  listStructures(@ActiveSchool() schoolId: string, @Query() filters: any) {
    return this.structuresService.list(schoolId, filters || {});
  }

  @Roles(...READERS)
  @Get('structures/:id')
  getStructure(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.structuresService.findOne(schoolId, id);
  }

  @Roles(...MANAGERS)
  @Patch('structures/:id')
  updateStructure(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateAssessmentStructureDto,
    @CurrentUser() user: any,
  ) {
    return this.structuresService.update(schoolId, id, dto, user.id);
  }
}
