import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import {
  CreateDepartmentDto,
  UpdateDepartmentDto,
  CreatePositionDto,
  UpdatePositionDto,
  CreateEmploymentRecordDto,
  CreateLeaveTypeDto,
  CreateLeaveRequestDto,
  MarkStaffAttendanceDto,
  CreateStaffDocumentDto
} from './dto/hr.dto';
import { StaffStatus, LeaveRequestStatus, StaffAttendanceStatus, DepartmentType } from '@prisma/client';
import { computeStaffCompletion, deriveAccountStatus } from '../staff/staff-profile.util';

@Injectable()
export class HRService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private storage: StorageService,
  ) {}

  async getDashboardMetrics(schoolId: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const certificationWindowEnd = new Date();
    certificationWindowEnd.setDate(certificationWindowEnd.getDate() + 30);

    const [
      totalStaff,
      totalTeachers,
      onLeave,
      pendingLeave,
      absentToday,
      departments,
      expiringCertifications,
      pendingDocuments,
      recentLeaveRequests,
    ] = await Promise.all([
      this.prisma.staff.count({ where: { schoolId, status: StaffStatus.ACTIVE } }),
      this.prisma.teacher.count({ where: { schoolId, status: StaffStatus.ACTIVE } }),
      this.prisma.leaveRequest.count({
        where: {
          schoolId,
          status: LeaveRequestStatus.APPROVED,
          startDate: { lte: new Date() },
          endDate: { gte: new Date() }
        }
      }),
      this.prisma.leaveRequest.count({ where: { schoolId, status: LeaveRequestStatus.PENDING_APPROVAL } }),
      this.prisma.staffAttendance.count({
        where: {
          schoolId,
          date: today,
          status: StaffAttendanceStatus.ABSENT
        }
      }),
      this.prisma.department.findMany({
        where: { schoolId },
        include: { _count: { select: { staff: true, teachers: true } } }
      }),
      this.prisma.staffCertification.count({
        where: {
          expiryDate: { not: null, gte: new Date(), lte: certificationWindowEnd },
          OR: [{ staff: { schoolId } }, { teacher: { schoolId } }],
        },
      }),
      this.prisma.staffDocument.count({
        where: {
          verificationStatus: 'PENDING',
          OR: [{ staff: { schoolId } }, { teacher: { schoolId } }],
        },
      }),
      this.prisma.leaveRequest.findMany({
        where: { schoolId, status: LeaveRequestStatus.PENDING_APPROVAL },
        include: {
          leaveType: true,
          staff: { select: { id: true, firstName: true, lastName: true } },
          teacher: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);

    return {
      metrics: {
        totalEmployees: totalStaff + totalTeachers,
        activeTeachers: totalTeachers,
        activeStaff: totalStaff,
        employeesOnLeave: onLeave,
        pendingLeaveRequests: pendingLeave,
        absentToday,
        expiringCertifications,
        pendingDocuments,
      },
      departments: departments.map(d => ({
        name: d.name,
        count: d._count.staff + d._count.teachers
      })),
      recentLeaveRequests: recentLeaveRequests.map((request) => ({
        id: request.id,
        leaveType: request.leaveType?.name ?? 'Leave',
        startDate: request.startDate,
        endDate: request.endDate,
        totalDays: request.totalDays,
        createdAt: request.createdAt,
        employeeName: request.staff
          ? `${request.staff.firstName} ${request.staff.lastName}`.trim()
          : request.teacher
            ? `${request.teacher.firstName} ${request.teacher.lastName}`.trim()
            : 'Unknown employee',
      })),
    };
  }

  // Departments & Positions
  private departmentTypeValue(value: any): DepartmentType {
    if (value === undefined || value === null || value === '') {
      return DepartmentType.ACADEMIC;
    }
    const normalized = String(value).toUpperCase();
    if (!Object.values(DepartmentType).includes(normalized as DepartmentType)) {
      throw new BadRequestException('Department type must be ACADEMIC or ADMINISTRATIVE.');
    }
    return normalized as DepartmentType;
  }

  async createDepartment(schoolId: string, dto: CreateDepartmentDto, actorId?: string) {
    const name = dto.name?.trim();
    const code = dto.code?.trim().toUpperCase();
    if (!name || !code) {
      throw new BadRequestException('Department name and code are required.');
    }
    if (name.length > 120) {
      throw new BadRequestException('Department name must be 120 characters or fewer.');
    }
    if (!/^[A-Z0-9-]{2,12}$/.test(code)) {
      throw new BadRequestException(
        'Department code must be 2-12 characters using letters, numbers or hyphens.',
      );
    }

    const [sameCode, sameName] = await Promise.all([
      this.prisma.department.findFirst({
        where: { schoolId, code },
        select: { id: true },
      }),
      this.prisma.department.findFirst({
        where: { schoolId, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      }),
    ]);
    if (sameCode) {
      throw new ConflictException('A department with this code already exists.');
    }
    if (sameName) {
      throw new ConflictException('A department with this name already exists in this school.');
    }

    await this.assertDepartmentHeads(schoolId, dto.headStaffId, dto.headTeacherId);

    const created = await this.prisma.department.create({
      data: {
        schoolId,
        name,
        code,
        type: this.departmentTypeValue(dto.type),
        description: dto.description?.trim() || null,
        headStaffId: dto.headStaffId || null,
        headTeacherId: dto.headTeacherId || null,
      },
      include: {
        headStaff: { select: { id: true, firstName: true, lastName: true } },
        headTeacher: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { staff: true, teachers: true, positions: true, subjects: true, classes: true } },
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'DEPARTMENT_CREATED',
      module: 'HR',
      resourceId: created.id,
      metadata: { name: created.name, code: created.code, type: created.type },
    });

    return created;
  }

  async findAllDepartments(schoolId: string, includeInactive = true) {
    return this.prisma.department.findMany({
      where: { schoolId, ...(includeInactive ? {} : { isActive: true }) },
      include: {
        headStaff: { select: { id: true, firstName: true, lastName: true } },
        headTeacher: { select: { id: true, firstName: true, lastName: true } },
        _count: {
          select: { staff: true, teachers: true, positions: true, subjects: true, classes: true },
        },
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
  }

  async getDepartmentDetail(schoolId: string, id: string) {
    const department = await this.prisma.department.findFirst({
      where: { id, schoolId },
      include: {
        headStaff: {
          select: { id: true, firstName: true, lastName: true, designation: true, employeeId: true },
        },
        headTeacher: {
          select: { id: true, firstName: true, lastName: true, specialization: true, employeeId: true },
        },
        teachers: {
          where: { status: { not: StaffStatus.TERMINATED } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
            specialization: true,
            status: true,
            email: true,
            phone: true,
          },
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        },
        staff: {
          where: { status: { not: StaffStatus.TERMINATED } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
            designation: true,
            status: true,
            email: true,
            phone: true,
          },
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        },
        subjects: {
          select: { id: true, name: true, code: true, subjectType: true, isActive: true },
          orderBy: { name: 'asc' },
        },
        classes: {
          select: { id: true, name: true, code: true, level: true, isActive: true },
          orderBy: [{ level: 'asc' }, { name: 'asc' }],
        },
        positions: { select: { id: true, name: true }, orderBy: { name: 'asc' } },
        _count: { select: { staff: true, teachers: true, positions: true } },
      },
    });
    if (!department) throw new NotFoundException('Department not found.');

    const subjectIds = department.subjects.map((subject) => subject.id);
    const classIds = department.classes.map((klass) => klass.id);
    const countedStatuses = ['APPROVED', 'PUBLISHED', 'LOCKED'] as any;

    const [subjectAverages, classAverages, activeStudents, attendanceGroups] = await Promise.all([
      subjectIds.length
        ? this.prisma.subjectResult.groupBy({
            by: ['subjectId'],
            where: {
              schoolId,
              subjectId: { in: subjectIds },
              status: { in: countedStatuses },
            },
            _avg: { percentage: true },
            _count: { _all: true },
          })
        : Promise.resolve([] as any[]),
      classIds.length
        ? this.prisma.overallResult.groupBy({
            by: ['classId'],
            where: {
              schoolId,
              classId: { in: classIds },
              status: { in: countedStatuses },
            },
            _avg: { averagePercentage: true },
            _count: { _all: true },
          })
        : Promise.resolve([] as any[]),
      classIds.length
        ? this.prisma.enrollment.count({
            where: { schoolId, classId: { in: classIds }, status: 'ACTIVE' },
          })
        : Promise.resolve(0),
      classIds.length
        ? this.prisma.studentAttendance.groupBy({
            by: ['status'],
            where: {
              schoolId,
              session: { classId: { in: classIds } },
            },
            _count: { _all: true },
          })
        : Promise.resolve([] as any[]),
    ]);

    const subjectMap = new Map(subjectAverages.map((row: any) => [row.subjectId, row]));
    const classMap = new Map(classAverages.map((row: any) => [row.classId, row]));
    const totalAttendance = attendanceGroups.reduce(
      (sum: number, row: any) => sum + row._count._all,
      0,
    );
    const attended = attendanceGroups
      .filter((row: any) => ['PRESENT', 'LATE'].includes(row.status))
      .reduce((sum: number, row: any) => sum + row._count._all, 0);

    const subjectPerformance = department.subjects.map((subject) => {
      const row: any = subjectMap.get(subject.id);
      return {
        subjectId: subject.id,
        name: subject.name,
        code: subject.code,
        averagePercentage:
          row?._avg?.percentage != null ? Math.round(row._avg.percentage * 10) / 10 : null,
        resultCount: row?._count?._all ?? 0,
      };
    });

    const classPerformance = department.classes.map((klass) => {
      const row: any = classMap.get(klass.id);
      return {
        classId: klass.id,
        name: klass.name,
        code: klass.code,
        averagePercentage:
          row?._avg?.averagePercentage != null
            ? Math.round(row._avg.averagePercentage * 10) / 10
            : null,
        resultCount: row?._count?._all ?? 0,
      };
    });

    const scoredSubjects = subjectPerformance.filter((row) => row.averagePercentage !== null);
    const overallAverage = scoredSubjects.length
      ? Math.round(
          (scoredSubjects.reduce((sum, row) => sum + Number(row.averagePercentage), 0) /
            scoredSubjects.length) *
            10,
        ) / 10
      : null;
    const scoredClasses = classPerformance.filter((row) => row.averagePercentage !== null);
    const overallClassAverage = scoredClasses.length
      ? Math.round(
          (scoredClasses.reduce((sum, row) => sum + Number(row.averagePercentage), 0) /
            scoredClasses.length) *
            10,
        ) / 10
      : null;

    return {
      ...department,
      performance: {
        averagePercentage: overallAverage ?? overallClassAverage,
        subjectAveragePercentage: overallAverage,
        classAveragePercentage: overallClassAverage,
        resultCount: subjectAverages.reduce(
          (sum: number, row: any) => sum + (row._count?._all ?? 0),
          0,
        ),
        activeStudents,
        attendanceRate:
          totalAttendance > 0 ? Math.round((attended / totalAttendance) * 1000) / 10 : null,
        attendanceTotal: totalAttendance,
        attendancePresent: attended,
        subjectPerformance,
        classPerformance,
      },
    };
  }

  async updateDepartment(schoolId: string, id: string, dto: UpdateDepartmentDto, actorId?: string) {
    const department = await this.prisma.department.findFirst({ where: { id, schoolId } });
    if (!department) throw new NotFoundException('Department not found.');

    const name = dto.name === undefined ? undefined : dto.name.trim();
    if (name !== undefined && !name) {
      throw new BadRequestException('Department name cannot be empty.');
    }
    if (name && name.length > 120) {
      throw new BadRequestException('Department name must be 120 characters or fewer.');
    }

    const code = dto.code === undefined ? undefined : dto.code.trim().toUpperCase();
    if (code && !/^[A-Z0-9-]{2,12}$/.test(code)) {
      throw new BadRequestException(
        'Department code must be 2-12 characters using letters, numbers or hyphens.',
      );
    }
    if (code && code !== department.code) {
      const duplicate = await this.prisma.department.findFirst({
        where: { schoolId, code, NOT: { id } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException('A department with this code already exists.');
      }
    }
    if (name && name.toLowerCase() !== department.name.toLowerCase()) {
      const duplicateName = await this.prisma.department.findFirst({
        where: {
          schoolId,
          name: { equals: name, mode: 'insensitive' },
          NOT: { id },
        },
        select: { id: true },
      });
      if (duplicateName) {
        throw new ConflictException('A department with this name already exists in this school.');
      }
    }
    if (dto.type !== undefined) {
      this.departmentTypeValue(dto.type);
    }

    await this.assertDepartmentHeads(
      schoolId,
      dto.headStaffId ?? undefined,
      dto.headTeacherId ?? undefined,
    );

    const updated = await this.prisma.department.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(code ? { code } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.type !== undefined ? { type: this.departmentTypeValue(dto.type) } : {}),
        ...(dto.headStaffId !== undefined ? { headStaffId: dto.headStaffId || null } : {}),
        ...(dto.headTeacherId !== undefined ? { headTeacherId: dto.headTeacherId || null } : {}),
      },
      include: {
        headStaff: { select: { id: true, firstName: true, lastName: true } },
        headTeacher: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { staff: true, teachers: true, positions: true, subjects: true, classes: true } },
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'DEPARTMENT_UPDATED',
      module: 'HR',
      resourceId: id,
      metadata: { name: updated.name, code: updated.code, changedFields: Object.keys(dto) },
    });

    return updated;
  }

  async setDepartmentStatus(schoolId: string, id: string, isActive: boolean, actorId?: string) {
    const department = await this.prisma.department.findFirst({ where: { id, schoolId } });
    if (!department) throw new NotFoundException('Department not found.');

    const updated = await this.prisma.department.update({
      where: { id },
      data: { isActive: Boolean(isActive) },
      include: {
        headStaff: { select: { id: true, firstName: true, lastName: true } },
        headTeacher: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { staff: true, teachers: true, positions: true, subjects: true, classes: true } },
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: isActive ? 'DEPARTMENT_ACTIVATED' : 'DEPARTMENT_DEACTIVATED',
      module: 'HR',
      resourceId: id,
      metadata: { name: updated.name, code: updated.code },
    });

    return updated;
  }

  async assignDepartmentMember(
    schoolId: string,
    id: string,
    memberType: 'TEACHER' | 'STAFF',
    memberId: string,
    actorId?: string,
  ) {
    const department = await this.prisma.department.findFirst({ where: { id, schoolId } });
    if (!department) throw new NotFoundException('Department not found.');

    if (memberType === 'TEACHER') {
      const teacher = await this.prisma.teacher.findFirst({
        where: { id: memberId, schoolId },
        select: { id: true },
      });
      if (!teacher) throw new NotFoundException('Teacher not found in this school.');
      await this.prisma.teacher.update({ where: { id: memberId }, data: { departmentId: id } });
    } else {
      const staff = await this.prisma.staff.findFirst({
        where: { id: memberId, schoolId },
        select: { id: true },
      });
      if (!staff) throw new NotFoundException('Staff member not found in this school.');
      await this.prisma.staff.update({ where: { id: memberId }, data: { departmentId: id } });
    }

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'DEPARTMENT_MEMBER_ASSIGNED',
      module: 'HR',
      resourceId: id,
      metadata: { memberType, memberId },
    });

    return this.getDepartmentDetail(schoolId, id);
  }

  async removeDepartmentMember(
    schoolId: string,
    id: string,
    memberType: 'TEACHER' | 'STAFF',
    memberId: string,
    actorId?: string,
  ) {
    const department = await this.prisma.department.findFirst({ where: { id, schoolId } });
    if (!department) throw new NotFoundException('Department not found.');

    if (memberType === 'TEACHER') {
      const updated = await this.prisma.teacher.updateMany({
        where: { id: memberId, schoolId, departmentId: id },
        data: { departmentId: null },
      });
      if (updated.count === 0) throw new NotFoundException('Teacher is not assigned to this department.');
      if (department.headTeacherId === memberId) {
        await this.prisma.department.update({ where: { id }, data: { headTeacherId: null } });
      }
    } else {
      const updated = await this.prisma.staff.updateMany({
        where: { id: memberId, schoolId, departmentId: id },
        data: { departmentId: null },
      });
      if (updated.count === 0) throw new NotFoundException('Staff member is not assigned to this department.');
      if (department.headStaffId === memberId) {
        await this.prisma.department.update({ where: { id }, data: { headStaffId: null } });
      }
    }

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'DEPARTMENT_MEMBER_REMOVED',
      module: 'HR',
      resourceId: id,
      metadata: { memberType, memberId },
    });

    return this.getDepartmentDetail(schoolId, id);
  }

  async setDepartmentSubjects(
    schoolId: string,
    id: string,
    subjectIds: string[],
    actorId?: string,
  ) {
    const department = await this.prisma.department.findFirst({ where: { id, schoolId } });
    if (!department) throw new NotFoundException('Department not found.');

    const uniqueIds = Array.from(new Set((subjectIds || []).filter(Boolean)));
    if (uniqueIds.length) {
      const found = await this.prisma.subject.count({
        where: { schoolId, id: { in: uniqueIds } },
      });
      if (found !== uniqueIds.length) {
        throw new BadRequestException('One or more selected subjects do not belong to this school.');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.subject.updateMany({
        where: {
          schoolId,
          departmentId: id,
          ...(uniqueIds.length ? { id: { notIn: uniqueIds } } : {}),
        },
        data: { departmentId: null },
      });
      if (uniqueIds.length) {
        await tx.subject.updateMany({
          where: { schoolId, id: { in: uniqueIds } },
          data: { departmentId: id },
        });
      }
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'DEPARTMENT_SUBJECTS_UPDATED',
      module: 'HR',
      resourceId: id,
      metadata: { subjectIds: uniqueIds },
    });

    return this.getDepartmentDetail(schoolId, id);
  }

  async setDepartmentClasses(
    schoolId: string,
    id: string,
    classIds: string[],
    actorId?: string,
  ) {
    const department = await this.prisma.department.findFirst({ where: { id, schoolId } });
    if (!department) throw new NotFoundException('Department not found.');

    const uniqueIds = Array.from(new Set((classIds || []).filter(Boolean)));
    if (uniqueIds.length) {
      const found = await this.prisma.class.count({
        where: { schoolId, id: { in: uniqueIds } },
      });
      if (found !== uniqueIds.length) {
        throw new BadRequestException('One or more selected classes do not belong to this school.');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.class.updateMany({
        where: {
          schoolId,
          departmentId: id,
          ...(uniqueIds.length ? { id: { notIn: uniqueIds } } : {}),
        },
        data: { departmentId: null },
      });
      if (uniqueIds.length) {
        await tx.class.updateMany({
          where: { schoolId, id: { in: uniqueIds } },
          data: { departmentId: id },
        });
      }
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'DEPARTMENT_CLASSES_UPDATED',
      module: 'HR',
      resourceId: id,
      metadata: { classIds: uniqueIds },
    });

    return this.getDepartmentDetail(schoolId, id);
  }

  async createPosition(schoolId: string, dto: CreatePositionDto) {
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException('Position name is required.');

    const duplicate = await this.prisma.position.findFirst({
      where: { schoolId, name },
      select: { id: true },
    });
    if (duplicate) throw new ConflictException('A position with this name already exists.');

    if (dto.departmentId) {
      const department = await this.prisma.department.findFirst({
        where: { id: dto.departmentId, schoolId },
        select: { id: true },
      });
      if (!department) {
        throw new NotFoundException('Department not found in this school.');
      }
    }

    return this.prisma.position.create({
      data: {
        schoolId,
        name,
        description: dto.description?.trim() || null,
        departmentId: dto.departmentId || null,
      },
      include: { department: true },
    });
  }

  async findAllPositions(schoolId: string) {
    return this.prisma.position.findMany({
      where: { schoolId },
      include: {
        department: true,
        _count: { select: { staff: true, teachers: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async updatePosition(schoolId: string, id: string, dto: UpdatePositionDto) {
    const position = await this.prisma.position.findFirst({ where: { id, schoolId } });
    if (!position) throw new NotFoundException('Position not found.');

    const name = dto.name === undefined ? undefined : dto.name.trim();
    if (name !== undefined && !name) {
      throw new BadRequestException('Position name cannot be empty.');
    }
    if (name && name !== position.name) {
      const duplicate = await this.prisma.position.findFirst({
        where: { schoolId, name, NOT: { id } },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException('A position with this name already exists.');
    }

    if (dto.departmentId) {
      const department = await this.prisma.department.findFirst({
        where: { id: dto.departmentId, schoolId },
        select: { id: true },
      });
      if (!department) {
        throw new NotFoundException('Department not found in this school.');
      }
    }

    return this.prisma.position.update({
      where: { id },
      data: {
        ...(name ? { name } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.departmentId !== undefined
          ? { departmentId: dto.departmentId || null }
          : {}),
      },
      include: { department: true },
    });
  }

  private async assertDepartmentHeads(
    schoolId: string,
    headStaffId?: string,
    headTeacherId?: string,
  ) {
    if (headStaffId) {
      const staff = await this.prisma.staff.findFirst({
        where: { id: headStaffId, schoolId },
        select: { id: true },
      });
      if (!staff) throw new NotFoundException('Head of department staff record not found.');
    }
    if (headTeacherId) {
      const teacher = await this.prisma.teacher.findFirst({
        where: { id: headTeacherId, schoolId },
        select: { id: true },
      });
      if (!teacher) throw new NotFoundException('Head of department teacher record not found.');
    }
  }

  // Staff Directory (Combined Staff & Teachers)
  async getStaffDirectory(schoolId: string, filters: any = {}) {
    const departmentId =
      typeof filters.departmentId === 'string' && filters.departmentId.trim()
        ? filters.departmentId.trim()
        : undefined;
    const status =
      typeof filters.status === 'string' && filters.status.trim() ? filters.status.trim() : undefined;
    const search = typeof filters.search === 'string' ? filters.search.trim() : '';
    const type = ['STAFF', 'TEACHER'].includes(String(filters.type))
      ? String(filters.type)
      : undefined;

    const staffWhere: any = {
      schoolId,
      ...(departmentId ? { departmentId } : {}),
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { employeeId: { contains: search, mode: 'insensitive' } },
              // Records that have no login account yet only carry their own
              // email/phone, so the linked account must not be the only match.
              { email: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
              { user: { email: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [staff, teachers] = await Promise.all([
      type === 'TEACHER'
        ? Promise.resolve([])
        : this.prisma.staff.findMany({
            where: staffWhere,
            include: {
              department: true,
              position: true,
              user: { select: { email: true, isActive: true } },
            },
          }),
      type === 'STAFF'
        ? Promise.resolve([])
        : this.prisma.teacher.findMany({
            where: staffWhere,
            include: {
              department: true,
              position: true,
              user: { select: { email: true, isActive: true } },
            },
          }),
    ]);

    return [
      ...staff.map((s) => ({ ...s, type: 'STAFF' })),
      ...teachers.map((t) => ({ ...t, type: 'TEACHER' })),
    ].sort((a, b) => String(a.lastName).localeCompare(String(b.lastName)));
  }

  // Leave Management
  async createLeaveType(schoolId: string, dto: CreateLeaveTypeDto, actorId?: string) {
    const name = dto.name?.trim();
    const code = dto.code?.trim().toUpperCase();
    if (!name || !code) {
      throw new BadRequestException('Leave type name and code are required.');
    }

    const [sameName, sameCode] = await Promise.all([
      this.prisma.leaveType.findFirst({
        where: { schoolId, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      }),
      this.prisma.leaveType.findFirst({ where: { schoolId, code }, select: { id: true } }),
    ]);
    if (sameName) throw new ConflictException('A leave type with this name already exists.');
    if (sameCode) throw new ConflictException('A leave type with this code already exists.');

    const created = await this.prisma.leaveType.create({
      data: {
        schoolId,
        name,
        code,
        allowanceDays: dto.allowanceDays,
        accrualMethod: dto.accrualMethod?.trim() || 'FIXED',
        requiresDocuments: dto.requiresDocuments ?? false,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'LEAVE_TYPE_CREATED',
      module: 'HR',
      resourceId: created.id,
      metadata: { name: created.name, code: created.code },
    });

    return created;
  }

  async getLeaveTypes(schoolId: string) {
    return this.prisma.leaveType.findMany({
      where: { schoolId, isActive: true }
    });
  }

  private async resolveStaffIdentity(schoolId: string, userId: string) {
    const [staff, teacher] = await Promise.all([
      this.prisma.staff.findFirst({ where: { schoolId, userId } }),
      this.prisma.teacher.findFirst({ where: { schoolId, userId } }),
    ]);
    return { staffId: staff?.id || null, teacherId: teacher?.id || null };
  }

  async getMyLeaveRequests(schoolId: string, userId: string) {
    const { staffId, teacherId } = await this.resolveStaffIdentity(schoolId, userId);
    if (!staffId && !teacherId) return [];

    return this.prisma.leaveRequest.findMany({
      where: {
        schoolId,
        OR: [
          ...(staffId ? [{ staffId }] : []),
          ...(teacherId ? [{ teacherId }] : []),
        ],
      },
      include: { leaveType: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getMyLeaveBalances(schoolId: string, userId: string) {
    const { staffId, teacherId } = await this.resolveStaffIdentity(schoolId, userId);
    if (!staffId && !teacherId) return [];

    return this.prisma.leaveBalance.findMany({
      where: {
        OR: [
          ...(staffId ? [{ staffId }] : []),
          ...(teacherId ? [{ teacherId }] : []),
        ],
      },
      include: { leaveType: true },
      orderBy: { period: 'desc' },
    });
  }

  async getMySchedule(schoolId: string, userId: string) {
    const { staffId, teacherId } = await this.resolveStaffIdentity(schoolId, userId);
    if (!staffId && !teacherId) return [];

    return this.prisma.staffSchedule.findMany({
      where: {
        OR: [
          ...(staffId ? [{ staffId }] : []),
          ...(teacherId ? [{ teacherId }] : []),
        ],
      },
      orderBy: { effectiveDate: 'desc' },
    });
  }

  async requestLeave(schoolId: string, dto: CreateLeaveRequestDto, actorId: string) {
    const { startDate, endDate, leaveTypeId } = dto;
    const { staffId, teacherId } = await this.resolveStaffIdentity(schoolId, actorId);

    if (!staffId && !teacherId) {
      throw new BadRequestException('No employee profile is linked to this account.');
    }
    if (startDate > endDate) {
      throw new BadRequestException('The leave end date must be on or after the start date.');
    }

    const leaveType = await this.prisma.leaveType.findFirst({
      where: { id: leaveTypeId, schoolId, isActive: true },
    });
    if (!leaveType) {
      throw new BadRequestException('Select a valid leave type for this school.');
    }

    // Calculate total days (simple diff for now)
    const diffTime = Math.abs(endDate.getTime() - startDate.getTime());
    const totalDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;

    // Check balance
    const period = new Date().getFullYear().toString();
    const balance = await this.prisma.leaveBalance.findFirst({
      where: { staffId, teacherId, leaveTypeId, period }
    });

    if (balance && (balance.entitledDays - balance.usedDays - balance.pendingDays) < totalDays) {
      throw new BadRequestException('Insufficient leave balance');
    }

    return this.prisma.$transaction(async (tx) => {
      const request = await tx.leaveRequest.create({
        data: {
          ...dto,
          staffId,
          teacherId,
          schoolId,
          totalDays,
          status: LeaveRequestStatus.PENDING_APPROVAL
        }
      });

      if (balance) {
        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: { pendingDays: { increment: totalDays } }
        });
      }

      return request;
    });
  }

  async approveLeave(schoolId: string, requestId: string, actorId: string) {
    const request = await this.prisma.leaveRequest.findUnique({
      where: { id: requestId },
      include: { leaveType: true }
    });

    if (!request || request.schoolId !== schoolId) throw new NotFoundException('Leave request not found');
    if (request.status !== LeaveRequestStatus.PENDING_APPROVAL) throw new BadRequestException('Request is already processed');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.leaveRequest.update({
        where: { id: requestId },
        data: {
          status: LeaveRequestStatus.APPROVED,
          approvedById: actorId,
          approvedAt: new Date()
        }
      });

      const period = new Date(request.startDate).getFullYear().toString();
      const balance = await tx.leaveBalance.findFirst({
        where: { staffId: request.staffId, teacherId: request.teacherId, leaveTypeId: request.leaveTypeId, period }
      });

      if (balance) {
        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: {
            pendingDays: { decrement: request.totalDays },
            usedDays: { increment: request.totalDays }
          }
        });
      }

      return updated;
    });
  }

  async rejectLeave(schoolId: string, requestId: string, actorId: string, comments?: string) {
    const request = await this.prisma.leaveRequest.findUnique({
      where: { id: requestId },
      include: { leaveType: true }
    });

    if (!request || request.schoolId !== schoolId) throw new NotFoundException('Leave request not found');
    if (request.status !== LeaveRequestStatus.PENDING_APPROVAL)
      throw new BadRequestException('Request is already processed');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.leaveRequest.update({
        where: { id: requestId },
        data: {
          status: LeaveRequestStatus.REJECTED,
          approvedById: actorId,
          approvedAt: new Date(),
          comments: comments || request.comments
        }
      });

      // Release the days that were reserved while the request was pending.
      const period = new Date(request.startDate).getFullYear().toString();
      const balance = await tx.leaveBalance.findFirst({
        where: {
          staffId: request.staffId,
          teacherId: request.teacherId,
          leaveTypeId: request.leaveTypeId,
          period
        }
      });

      if (balance && balance.pendingDays >= request.totalDays) {
        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: { pendingDays: { decrement: request.totalDays } }
        });
      }

      return updated;
    });
  }

  async findAllLeaveRequests(schoolId: string, filters: any = {}) {
    const where: any = { schoolId };
    if (filters.status) where.status = filters.status;
    if (filters.staffId) where.staffId = filters.staffId;
    if (filters.teacherId) where.teacherId = filters.teacherId;
    if (filters.leaveTypeId) where.leaveTypeId = filters.leaveTypeId;

    return this.prisma.leaveRequest.findMany({
      where,
      include: {
        staff: true,
        teacher: true,
        leaveType: true
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  // Attendance
  /**
   * `staff_attendance.date` is a Postgres `date` column, so every write and
   * read has to agree on the same day boundary. Normalising to UTC midnight
   * keeps a record saved for "2026-01-05" visible when the directory is
   * queried for the same calendar date, whatever the server timezone is.
   */
  private toUtcDay(value: Date | string) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('Invalid attendance date');
    }
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  }

  async markAttendance(schoolId: string, dto: MarkStaffAttendanceDto, actorId: string) {
    const staffId = dto.staffId?.trim() || undefined;
    const teacherId = dto.teacherId?.trim() || undefined;

    if (!staffId && !teacherId) {
      throw new BadRequestException('Select the employee this attendance record belongs to.');
    }
    if (staffId && teacherId) {
      throw new BadRequestException('Provide either a staff id or a teacher id, not both.');
    }

    if (staffId) {
      const staff = await this.prisma.staff.findFirst({
        where: { id: staffId, schoolId },
        select: { id: true },
      });
      if (!staff) throw new NotFoundException('Staff member not found in this school.');
    } else {
      const teacher = await this.prisma.teacher.findFirst({
        where: { id: teacherId, schoolId },
        select: { id: true },
      });
      if (!teacher) throw new NotFoundException('Teacher not found in this school.');
    }

    const date = this.toUtcDay(dto.date);
    const values = {
      status: dto.status,
      checkIn: dto.checkIn ?? null,
      checkOut: dto.checkOut ?? null,
      notes: dto.notes?.trim() || null,
    };

    // `staffId` and `teacherId` are nullable, so the compound unique on
    // (schoolId, staffId, teacherId, date) can never match a row where one side
    // is null - Postgres does not treat nulls as equal. `upsert` therefore
    // always inserted and duplicated every record. Look the row up explicitly.
    const existing = await this.prisma.staffAttendance.findFirst({
      where: {
        schoolId,
        date,
        ...(staffId ? { staffId } : { teacherId }),
      },
      select: { id: true },
    });

    const include = {
      staff: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
      teacher: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
    };

    const record = existing
      ? await this.prisma.staffAttendance.update({
          where: { id: existing.id },
          data: { ...values, recordedById: actorId },
          include,
        })
      : await this.prisma.staffAttendance.create({
          data: {
            schoolId,
            date,
            staffId: staffId ?? null,
            teacherId: teacherId ?? null,
            ...values,
            recordedById: actorId,
          },
          include,
        });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: existing ? 'STAFF_ATTENDANCE_UPDATED' : 'STAFF_ATTENDANCE_RECORDED',
      module: 'HR',
      resourceId: record.id,
      metadata: {
        date: date.toISOString().slice(0, 10),
        status: record.status,
        staffId: staffId ?? null,
        teacherId: teacherId ?? null,
      },
    });

    return record;
  }

  async getAttendance(schoolId: string, date: Date) {
    return this.prisma.staffAttendance.findMany({
      where: { schoolId, date: this.toUtcDay(date) },
      include: { staff: true, teacher: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  // Documents
  async uploadDocument(schoolId: string, dto: CreateStaffDocumentDto, actorId: string) {
    if (!dto.staffId && !dto.teacherId) {
      throw new BadRequestException('Select the staff member this document belongs to.');
    }
    if (dto.staffId) {
      const staff = await this.prisma.staff.findFirst({
        where: { id: dto.staffId, schoolId },
        select: { id: true },
      });
      if (!staff) throw new BadRequestException('Staff member not found in this school.');
    }
    if (dto.teacherId) {
      const teacher = await this.prisma.teacher.findFirst({
        where: { id: dto.teacherId, schoolId },
        select: { id: true },
      });
      if (!teacher) throw new BadRequestException('Teacher not found in this school.');
    }

    if (typeof dto.fileUrl === 'string' && dto.fileUrl.trim().toLowerCase().startsWith('data:')) {
      throw new BadRequestException('Inline file data is not accepted. Upload the file to storage first.');
    }
    const asset = dto.fileAssetId
      ? await this.storage.bindAsset(
          schoolId,
          dto.fileAssetId,
          dto.teacherId ? 'TEACHER_DOCUMENT' : 'STAFF_DOCUMENT',
          { id: actorId },
        )
      : null;
    if (!asset && !(dto.fileUrl && dto.storageKey)) {
      throw new BadRequestException('fileAssetId is required to attach a document.');
    }
    return this.prisma.staffDocument.create({
      data: {
        staffId: dto.staffId ?? null,
        teacherId: dto.teacherId ?? null,
        documentType: dto.documentType.trim(),
        title: dto.title.trim(),
        fileUrl: asset ? asset.storageKey : dto.fileUrl.trim(),
        storageKey: asset ? asset.storageKey : dto.storageKey.trim(),
        fileAssetId: asset ? asset.id : null,
        expiryDate: dto.expiryDate ?? null,
        uploadedById: actorId,
      },
    });
  }

  async getStaffDocuments(schoolId: string, staffId?: string, teacherId?: string) {
    if (!staffId && !teacherId) {
      throw new BadRequestException('A staff or teacher id is required.');
    }
    if (staffId) {
      const staff = await this.prisma.staff.findFirst({
        where: { id: staffId, schoolId },
        select: { id: true },
      });
      if (!staff) throw new NotFoundException('Staff member not found.');
    }
    if (teacherId) {
      const teacher = await this.prisma.teacher.findFirst({
        where: { id: teacherId, schoolId },
        select: { id: true },
      });
      if (!teacher) throw new NotFoundException('Teacher not found.');
    }

    return this.prisma.staffDocument.findMany({
      where: {
        ...(staffId ? { staffId } : {}),
        ...(teacherId ? { teacherId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getStaffProfile(schoolId: string, id: string) {
    const staff = await this.prisma.staff.findFirst({
      where: { id, schoolId },
      include: {
        department: true,
        position: true,
        supervisorStaff: { select: { id: true, firstName: true, lastName: true } },
        user: { select: { id: true, email: true, phone: true, isActive: true } },
      },
    });
    const teacher = staff
      ? null
      : await this.prisma.teacher.findFirst({
          where: { id, schoolId },
          include: {
            department: true,
            position: true,
            user: { select: { id: true, email: true, phone: true, isActive: true } },
          },
        });

    if (!staff && !teacher) {
      throw new NotFoundException('Staff member not found.');
    }

    const entityType = staff ? 'STAFF' : 'TEACHER';
    const scope = staff ? { staffId: staff.id } : { teacherId: teacher!.id };

    // Teachers keep their contract fields in the shared employment record, so
    // surface them on the profile the HR detail page renders.
    const employmentRecord = teacher
      ? await this.prisma.staffEmployment.findFirst({
          where: { teacherId: teacher.id },
          orderBy: { createdAt: 'desc' },
        })
      : null;

    const teacherProfile = teacher
      ? {
          ...teacher,
          employmentType: employmentRecord?.employmentType ?? null,
          commencementDate: employmentRecord?.dateJoined ?? null,
          contractEndDate: employmentRecord?.contractEnd ?? null,
          responsibilities: employmentRecord?.notes ?? null,
        }
      : null;
    const profileRecord = staff ?? teacherProfile;

    const [qualifications, documents, attendance, leaveRequests, leaveBalances] = await Promise.all([
      this.prisma.staffQualification.findMany({
        where: scope,
        orderBy: { startDate: 'desc' },
      }),
      this.prisma.staffDocument.findMany({
        where: scope,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.staffAttendance.findMany({
        where: { schoolId, ...scope },
        orderBy: { date: 'desc' },
        take: 60,
      }),
      this.prisma.leaveRequest.findMany({
        where: { schoolId, ...scope },
        include: { leaveType: true },
        orderBy: { startDate: 'desc' },
      }),
      this.prisma.leaveBalance.findMany({
        where: scope,
        include: { leaveType: true },
        orderBy: { period: 'desc' },
      }),
    ]);

    const presentDays = attendance.filter((record) =>
      ['PRESENT', 'LATE', 'REMOTE', 'HALF_DAY'].includes(String(record.status)),
    ).length;
    const attendanceRate = attendance.length
      ? Math.round((presentDays / attendance.length) * 1000) / 10
      : null;

    return {
      entityType,
      profile: profileRecord,
      completion: computeStaffCompletion(profileRecord),
      accountStatus: deriveAccountStatus(profileRecord),
      qualifications,
      documents,
      attendance,
      leaveRequests,
      leaveBalances,
      summary: {
        attendanceRate,
        attendanceRecords: attendance.length,
        entitledDays: leaveBalances.reduce((total, balance) => total + Number(balance.entitledDays ?? 0), 0),
        usedDays: leaveBalances.reduce((total, balance) => total + Number(balance.usedDays ?? 0), 0),
        pendingLeaveRequests: leaveRequests.filter((request) => request.status === 'PENDING_APPROVAL').length,
      },
    };
  }
}
