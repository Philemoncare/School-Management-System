import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, Res } from '@nestjs/common';
import { Response } from 'express';
import { LessonNotesService } from './lesson-notes.service';
import { CreateLessonNoteDto, UpdateLessonNoteDto } from './dto/lesson-note.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('lesson-notes')
export class LessonNotesController {
  constructor(private readonly lessonNotesService: LessonNotesService) {}

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER', 'ACADEMIC_COORDINATOR')
  @Get()
  findAll(
    @ActiveSchool() schoolId: string,
    @Query('teacherId') teacherId?: string,
    @Query('classId') classId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('academicYearId') academicYearId?: string,
    @Query('termId') termId?: string,
    @Query('status') status?: string,
  ) {
    return this.lessonNotesService.findAll(schoolId, { teacherId, classId, subjectId, academicYearId, termId, status });
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Get('export')
  async exportCsv(
    @ActiveSchool() schoolId: string,
    @Query('teacherId') teacherId?: string,
    @Query('classId') classId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('academicYearId') academicYearId?: string,
    @Query('termId') termId?: string,
    @Query('status') status?: string,
    @Res() res?: Response,
  ) {
    const csv = await this.lessonNotesService.exportCsv(schoolId, { teacherId, classId, subjectId, academicYearId, termId, status });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="lesson-notes.csv"');
    res.send(csv);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER', 'ACADEMIC_COORDINATOR')
  @Get(':id')
  findOne(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.lessonNotesService.findOne(schoolId, id);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER', 'ACADEMIC_COORDINATOR')
  @Post()
  create(@ActiveSchool() schoolId: string, @Body() dto: CreateLessonNoteDto, @CurrentUser() user: any) {
    return this.lessonNotesService.create(schoolId, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER', 'ACADEMIC_COORDINATOR')
  @Patch(':id')
  update(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() dto: UpdateLessonNoteDto, @CurrentUser() user: any) {
    return this.lessonNotesService.update(schoolId, id, dto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER', 'ACADEMIC_COORDINATOR')
  @Patch(':id/submit')
  submit(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.lessonNotesService.submit(schoolId, id, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Patch(':id/approve')
  approve(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.lessonNotesService.approve(schoolId, id, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Patch(':id/reject')
  reject(@ActiveSchool() schoolId: string, @Param('id') id: string, @Body() body: { reason?: string }, @CurrentUser() user: any) {
    return this.lessonNotesService.reject(schoolId, id, body.reason || '', user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR')
  @Post('bulk-approve')
  bulkApprove(@ActiveSchool() schoolId: string, @Body() body: { ids: string[] }, @CurrentUser() user: any) {
    return this.lessonNotesService.bulkApprove(schoolId, body.ids, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER', 'ACADEMIC_COORDINATOR')
  @Delete(':id')
  remove(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.lessonNotesService.remove(schoolId, id, user.id);
  }
}
