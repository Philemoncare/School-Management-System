import { Controller, Get, Post, Body, Patch, Param, Query, UseGuards, Header } from '@nestjs/common';
import { StudentsService } from './students.service';
import { StudentImportService } from './student-import.service';
import { CreateStudentDto } from './dto/create-student.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { StudentFilterDto } from './dto/student-filter.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('students')
export class StudentsController {
  constructor(
    private readonly studentsService: StudentsService,
    private readonly studentImport: StudentImportService,
  ) {}

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Post('import/validate')
  validateImport(
    @ActiveSchool() schoolId: string,
    @Body() dto: { rows?: any[]; mapping?: Record<string, string> },
  ) {
    return this.studentImport.validate(schoolId, dto?.rows ?? [], dto?.mapping);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Post('import')
  importStudents(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: { rows?: any[]; mapping?: Record<string, string> },
  ) {
    return this.studentImport.import(schoolId, user.id, dto?.rows ?? [], dto?.mapping);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST')
  @Post()
  create(
    @ActiveSchool() schoolId: string,
    @Body() createStudentDto: CreateStudentDto,
    @CurrentUser() user: any
  ) {
    return this.studentsService.create(schoolId, createStudentDto, user.id);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER', 'RECEPTIONIST', 'ACCOUNTANT')
  @Get()
  findAll(
    @ActiveSchool() schoolId: string,
    @Query() filters: StudentFilterDto,
    @CurrentUser() user: any,
  ) {
    return this.studentsService.findAll(schoolId, filters, user);
  }

  /**
   * CSV of every student matching the filters. Declared before `:id` so the
   * literal segment is never captured as a student id.
   */
  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER', 'RECEPTIONIST', 'ACCOUNTANT')
  @Get('export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="students.csv"')
  exportCsv(
    @ActiveSchool() schoolId: string,
    @Query() filters: StudentFilterDto,
    @CurrentUser() user: any,
  ) {
    return this.studentsService.exportCsv(schoolId, filters, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER', 'ACCOUNTANT')
  @Get(':id/overview')
  getOverview(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.studentsService.getOverview(schoolId, id, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER', 'ACCOUNTANT')
  @Get(':id')
  findOne(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.studentsService.findOne(schoolId, id, user);
  }

  @Roles('SCHOOL_ADMIN', 'PRINCIPAL')
  @Patch(':id')
  update(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() updateStudentDto: UpdateStudentDto,
    @CurrentUser() user: any
  ) {
    return this.studentsService.update(schoolId, id, updateStudentDto, user.id);
  }
}
