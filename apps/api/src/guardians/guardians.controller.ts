import { Controller, Get, Post, Body, Param, Patch, Delete, UseGuards, Query } from '@nestjs/common';
import { GuardiansService } from './guardians.service';
import { CreateGuardianDto, LinkGuardianDto, UpdateLinkGuardianDto } from './dto/create-guardian.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('guardians')
export class GuardiansController {
  constructor(private readonly guardiansService: GuardiansService) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Post()
  create(
    @ActiveSchool() schoolId: string,
    @Body() dto: CreateGuardianDto,
    @CurrentUser() user: any,
  ) {
    return this.guardiansService.create(dto, user.id, schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Post('link/:studentId')
  linkToStudent(
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Body() dto: LinkGuardianDto,
    @CurrentUser() user: any
  ) {
    return this.guardiansService.linkToStudent(schoolId, studentId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Get()
  findAll(
    @ActiveSchool() schoolId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.guardiansService.findAll(schoolId, { page: page ? parseInt(page, 10) : undefined, limit: limit ? parseInt(limit, 10) : undefined, search });
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER', 'PARENT', 'GUARDIAN', 'STUDENT')
  @Get('student/:studentId')
  findByStudent(
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @CurrentUser() user: any,
  ) {
    return this.guardiansService.findByStudent(schoolId, studentId, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Delete('unlink/:studentId/:guardianId')
  unlinkFromStudent(
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Param('guardianId') guardianId: string,
    @CurrentUser() user: any
  ) {
    return this.guardiansService.unlinkFromStudent(schoolId, studentId, guardianId, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Patch('link/:studentId/:guardianId')
  updateLink(
    @ActiveSchool() schoolId: string,
    @Param('studentId') studentId: string,
    @Param('guardianId') guardianId: string,
    @Body() dto: UpdateLinkGuardianDto,
    @CurrentUser() user: any
  ) {
    return this.guardiansService.updateLink(schoolId, studentId, guardianId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Get(':id')
  findOne(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.guardiansService.findOne(id, schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Patch(':id')
  update(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: any,
    @CurrentUser() user: any,
  ) {
    return this.guardiansService.update(id, dto, user.id, schoolId);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Delete(':id')
  remove(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.guardiansService.remove(id, user.id, schoolId);
  }
}
