import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { PLATFORM_READ_ROLES } from '../../auth/platform-roles';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PLATFORM_READ_ROLES)
@Controller('super-admin/departments')
export class SuperAdminDepartmentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async listDepartments(
    @Query('schoolId') schoolId?: string,
    @Query('search') search?: string,
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    const page = Math.max(0, skip ? parseInt(skip, 10) || 0 : 0);
    const limit = Math.min(100, Math.max(1, take ? parseInt(take, 10) || 20 : 50));
    const where: any = {
      ...(schoolId ? { schoolId } : {}),
      ...(type && ['ACADEMIC', 'ADMINISTRATIVE'].includes(type.toUpperCase())
        ? { type: type.toUpperCase() }
        : {}),
      ...(status === 'ACTIVE'
        ? { isActive: true }
        : status === 'INACTIVE'
          ? { isActive: false }
          : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { code: { contains: search, mode: 'insensitive' } },
              { school: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total, schoolsWithDepartments, byType, activeCount] = await Promise.all([
      this.prisma.department.findMany({
        where,
        skip: page,
        take: limit,
        orderBy: [{ school: { name: 'asc' } }, { name: 'asc' }],
        include: {
          school: { select: { id: true, name: true, code: true, status: true } },
          headTeacher: { select: { id: true, firstName: true, lastName: true } },
          headStaff: { select: { id: true, firstName: true, lastName: true } },
          _count: {
            select: { staff: true, teachers: true, positions: true, subjects: true, classes: true },
          },
        },
      }),
      this.prisma.department.count({ where }),
      this.prisma.department.findMany({
        where,
        distinct: ['schoolId'],
        select: { schoolId: true },
      }),
      this.prisma.department.groupBy({
        by: ['type'],
        where,
        _count: { _all: true },
      }),
      this.prisma.department.count({ where: { ...where, isActive: true } }),
    ]);

    const typeMap = Object.fromEntries(byType.map((row) => [row.type, row._count._all]));

    return {
      items,
      total,
      skip: page,
      take: limit,
      summary: {
        total,
        active: activeCount,
        academic: typeMap.ACADEMIC ?? 0,
        administrative: typeMap.ADMINISTRATIVE ?? 0,
        schoolsWithDepartments: schoolsWithDepartments.length,
      },
      schools: await this.prisma.school.findMany({
        select: { id: true, name: true, code: true },
        orderBy: { name: 'asc' },
      }),
    };
  }
}
