import { Controller, Delete, Get, Param, Post, Res, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SchoolBackupsService } from './school-backups.service';

@UseGuards(JwtAuthGuard, RolesGuard, TenantGuard)
@Controller('school-backups')
@Roles('SCHOOL_ADMIN', 'PRINCIPAL')
export class SchoolBackupsController {
  constructor(private readonly backups: SchoolBackupsService) {}

  @Get()
  list(@ActiveSchool() schoolId: string) {
    return this.backups.list(schoolId);
  }

  @Post()
  start(@ActiveSchool() schoolId: string, @CurrentUser() user: any) {
    return this.backups.start(schoolId, user?.id);
  }

  @Get(':id')
  get(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    return this.backups.get(schoolId, id);
  }

  @Get(':id/download')
  async download(@ActiveSchool() schoolId: string, @Param('id') id: string, @Res() res: any) {
    const { buffer, filename } = await this.backups.download(schoolId, id);
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Delete(':id')
  remove(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.backups.deleteBackup(schoolId, id, user?.id);
  }
}
