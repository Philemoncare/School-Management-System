import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { PromotionService } from './promotion.service';
import { UpdatePromotionPolicyDto } from './dto/class.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('promotions')
export class PromotionController {
  constructor(private readonly promotionService: PromotionService) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Get('preview')
  preview(
    @ActiveSchool() schoolId: string,
    @Query('fromAcademicYearId') fromAcademicYearId: string,
    @Query('toAcademicYearId') toAcademicYearId: string,
    @Query('fromClassId') fromClassId: string,
    @Query('toClassId') toClassId?: string,
    @Query('toSectionId') toSectionId?: string,
  ) {
    return this.promotionService.previewPromotion(schoolId, {
      fromAcademicYearId,
      toAcademicYearId,
      fromClassId,
      toClassId,
      toSectionId,
    });
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Get('records')
  records(
    @ActiveSchool() schoolId: string,
    @Query('fromAcademicYearId') fromAcademicYearId?: string,
    @Query('toAcademicYearId') toAcademicYearId?: string,
    @Query('studentId') studentId?: string,
    @Query('outcome') outcome?: string,
    @Query('status') status?: string,
  ) {
    return this.promotionService.getPromotionHistory(schoolId, {
      fromAcademicYearId,
      toAcademicYearId,
      studentId,
      outcome,
      status,
    });
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Get('policy')
  policy(@ActiveSchool() schoolId: string) {
    return this.promotionService.getPromotionPolicy(schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Put('policy')
  updatePolicy(
    @ActiveSchool() schoolId: string,
    @Body() dto: UpdatePromotionPolicyDto,
    @CurrentUser() user: any,
  ) {
    return this.promotionService.updatePromotionPolicy(schoolId, dto, user.id);
  }
}
