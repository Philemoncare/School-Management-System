import { Injectable, NotFoundException, ConflictException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateGuardianDto, LinkGuardianDto, UpdateLinkGuardianDto } from './dto/create-guardian.dto';
import { isValidPhone, normalizePhone } from '../common/utils/phone';
import { isUniqueViolation } from '../common/utils/prisma-errors';
import { TeacherAccessService } from '../common/access/teacher-access.service';

const ALERT_LANGUAGES = ['en', 'fr', 'es'];

interface GuardianFilter {
  page?: number;
  limit?: number;
  search?: string;
}

@Injectable()
export class GuardiansService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private access: TeacherAccessService,
  ) {}

  async create(dto: CreateGuardianDto, actorId: string, schoolId?: string) {
    const email = dto.email?.trim().toLowerCase();
    const phone = normalizePhone(dto.phone);
    if (!phone) {
      throw new BadRequestException('A phone number is required for every guardian.');
    }
    if (!isValidPhone(phone)) {
      throw new BadRequestException('Enter a valid phone number (7 to 15 digits).');
    }

    // Check for duplicate email
    if (email) {
      const existing = await this.prisma.guardian.findFirst({ where: { email } });
      if (existing) {
        throw new ConflictException('A guardian with this email address already exists.');
      }
    }

    const phoneOwner = await this.prisma.guardian.findFirst({
      where: { phone },
      select: { firstName: true, lastName: true },
    });
    if (phoneOwner) {
      throw new ConflictException(
        `This phone number is already registered to ${phoneOwner.firstName} ${phoneOwner.lastName}. Every guardian needs a unique number.`,
      );
    }

    const { preferredLanguage, ...baseDto } = dto as any;
    const language = preferredLanguage ? String(preferredLanguage).toLowerCase().slice(0, 5) : null;
    if (language && !ALERT_LANGUAGES.includes(language)) {
      throw new BadRequestException('Preferred language must be en, fr or es.');
    }

    let guardian;
    try {
      guardian = await this.prisma.guardian.create({
        data: {
          ...baseDto,
          email,
          phone,
          ...(language ? { preferredLanguage: language } : {}),
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('This phone number or email is already registered to another guardian. Every guardian needs a unique phone number.');
      }
      throw error;
    }

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GUARDIAN_CREATED',
      module: 'GUARDIANS',
      resourceId: guardian.id,
      metadata: { phoneRegistered: true },
    });

    return guardian;
  }

  async linkToStudent(schoolId: string, studentId: string, dto: LinkGuardianDto, actorId: string) {
    // Verify student belongs to school
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, schoolId },
    });
    if (!student) throw new NotFoundException('Student not found in this school');

    // Verify guardian exists
    const guardian = await this.prisma.guardian.findUnique({
      where: { id: dto.guardianId },
    });
    if (!guardian) throw new NotFoundException('Guardian not found');

    // Check for existing link
    const existingLink = await this.prisma.studentGuardian.findFirst({
      where: { studentId, guardianId: dto.guardianId },
    });
    if (existingLink) {
      throw new ConflictException('This guardian is already linked to this student.');
    }

    const link = await this.prisma.studentGuardian.create({
      data: {
        studentId,
        guardianId: dto.guardianId,
        relation: dto.relation,
        isPrimary: dto.isPrimary || false,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GUARDIAN_LINKED',
      module: 'STUDENTS',
      resourceId: studentId,
      metadata: { guardianId: dto.guardianId, relation: dto.relation },
    });

    return link;
  }

  async findByStudent(schoolId: string, studentId: string, actor?: { id: string; roles?: string[] }) {
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      const names = scope.roleNames;
      if (scope.isTeacher && !scope.isManager) {
        await this.access.assertStudentAccess(schoolId, scope, studentId);
      } else if (names.includes('GUARDIAN') && !scope.isManager) {
        const link = await this.prisma.studentGuardian.findFirst({
          where: { studentId, student: { schoolId }, guardian: { userId: actor.id } },
          select: { studentId: true },
        });
        if (!link) throw new ForbiddenException('You can only view guardians for your own children.');
      } else if (names.includes('STUDENT') && !scope.isManager) {
        const student = await this.prisma.student.findFirst({
          where: { id: studentId, schoolId, userId: actor.id },
          select: { id: true },
        });
        if (!student) throw new ForbiddenException('You can only view guardians linked to your own record.');
      }
    }

    return this.prisma.studentGuardian.findMany({
      where: {
        studentId,
        student: { schoolId }
      },
      include: {
        guardian: true
      },
      orderBy: [{ isPrimary: 'desc' }, { relation: 'asc' }],
    });
  }

  async unlinkFromStudent(schoolId: string, studentId: string, guardianId: string, actorId: string) {
    // Verify the link exists and belongs to this school
    const link = await this.prisma.studentGuardian.findFirst({
      where: {
        studentId,
        guardianId,
        student: { schoolId }
      }
    });
    if (!link) {
      throw new NotFoundException('Guardian is not linked to this student.');
    }

    await this.prisma.studentGuardian.delete({
      where: {
        studentId_guardianId: {
          studentId,
          guardianId
        }
      }
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GUARDIAN_UNLINKED',
      module: 'STUDENTS',
      resourceId: studentId,
      metadata: { guardianId },
    });

    return { success: true };
  }

  async updateLink(schoolId: string, studentId: string, guardianId: string, dto: UpdateLinkGuardianDto, actorId: string) {
    // Verify the link exists and belongs to this school
    const link = await this.prisma.studentGuardian.findFirst({
      where: {
        studentId,
        guardianId,
        student: { schoolId }
      }
    });
    if (!link) {
      throw new NotFoundException('Guardian is not linked to this student.');
    }

    const updated = await this.prisma.studentGuardian.update({
      where: {
        studentId_guardianId: {
          studentId,
          guardianId
        }
      },
      data: {
        ...(dto.relation !== undefined ? { relation: dto.relation } : {}),
        ...(dto.isPrimary !== undefined ? { isPrimary: dto.isPrimary } : {}),
      }
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GUARDIAN_LINK_UPDATED',
      module: 'STUDENTS',
      resourceId: studentId,
      metadata: { guardianId, changes: dto },
    });

    return updated;
  }

  async findAll(schoolId: string, filter: GuardianFilter = {}) {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: any = {
      students: {
        some: {
          student: { schoolId }
        }
      }
    };

    if (filter.search) {
      where.OR = [
        { firstName: { contains: filter.search, mode: 'insensitive' } },
        { lastName: { contains: filter.search, mode: 'insensitive' } },
        { email: { contains: filter.search, mode: 'insensitive' } },
        { phone: { contains: filter.search, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.guardian.findMany({
        where,
        include: {
          _count: {
            // Count only this school's students: `Guardian` is a global record
            // and an unscoped count would leak links from other tenants.
            select: { students: { where: { student: { schoolId } } } },
          },
        },
        skip,
        take: limit,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      }),
      this.prisma.guardian.count({ where }),
    ]);

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: string, schoolId?: string) {
    const guardian = await this.prisma.guardian.findFirst({
      where: {
        id,
        ...(schoolId
          ? { students: { some: { student: { schoolId } } } }
          : {}),
      },
      include: {
        // Only this school's students are returned, so the guardian screen can
        // never list a child belonging to another tenant.
        students: {
          ...(schoolId ? { where: { student: { schoolId } } } : {}),
          include: {
            student: true
          }
        }
      }
    });
    if (!guardian) throw new NotFoundException('Guardian not found');
    return guardian;
  }

  async update(id: string, dto: any, actorId: string, schoolId?: string) {
    const guardian = await this.prisma.guardian.findFirst({
      where: {
        id,
        ...(schoolId
          ? { students: { some: { student: { schoolId } } } }
          : {}),
      },
    });
    if (!guardian) throw new NotFoundException('Guardian not found');

    // Check for duplicate email if changing
    if (dto.email && dto.email.toLowerCase() !== guardian.email?.toLowerCase()) {
      const existing = await this.prisma.guardian.findFirst({ where: { email: dto.email.toLowerCase() } });
      if (existing) {
        throw new ConflictException('A guardian with this email address already exists.');
      }
    }

    let phone: string | undefined;
    if (dto.phone !== undefined) {
      const normalized = normalizePhone(dto.phone);
      if (!normalized) {
        throw new BadRequestException('A phone number is required for every guardian.');
      }
      if (!isValidPhone(normalized)) {
        throw new BadRequestException('Enter a valid phone number (7 to 15 digits).');
      }
      if (normalized !== guardian.phone) {
        const phoneOwner = await this.prisma.guardian.findFirst({
          where: { phone: normalized, NOT: { id } },
          select: { firstName: true, lastName: true },
        });
        if (phoneOwner) {
          throw new ConflictException(
            `This phone number is already registered to ${phoneOwner.firstName} ${phoneOwner.lastName}. Every guardian needs a unique number.`,
          );
        }
      }
      phone = normalized;
    }

    let preferredLanguage: string | null | undefined;
    if (dto.preferredLanguage !== undefined) {
      const raw = dto.preferredLanguage === null || dto.preferredLanguage === ''
        ? null
        : String(dto.preferredLanguage).trim().toLowerCase().slice(0, 5);
      if (raw && !ALERT_LANGUAGES.includes(raw)) {
        throw new BadRequestException('Preferred language must be en, fr or es.');
      }
      preferredLanguage = raw;
    }

    let updated;
    try {
      updated = await this.prisma.guardian.update({
        where: { id },
        data: {
          ...(dto.firstName !== undefined ? { firstName: dto.firstName.trim() } : {}),
          ...(dto.lastName !== undefined ? { lastName: dto.lastName.trim() } : {}),
          ...(dto.email !== undefined ? { email: dto.email.trim().toLowerCase() || null } : {}),
          ...(phone !== undefined ? { phone } : {}),
          ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
          ...(dto.smsAlertsEnabled !== undefined ? { smsAlertsEnabled: Boolean(dto.smsAlertsEnabled) } : {}),
          ...(dto.emailAlertsEnabled !== undefined ? { emailAlertsEnabled: Boolean(dto.emailAlertsEnabled) } : {}),
          ...(dto.inAppAlertsEnabled !== undefined ? { inAppAlertsEnabled: Boolean(dto.inAppAlertsEnabled) } : {}),
          ...(preferredLanguage !== undefined ? { preferredLanguage } : {}),
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('This phone number or email is already registered to another guardian. Every guardian needs a unique phone number.');
      }
      throw error;
    }

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GUARDIAN_UPDATED',
      module: 'GUARDIANS',
      resourceId: id,
      metadata: {
        changedFields: Object.keys(dto || {}),
        phoneChanged: phone !== undefined && phone !== guardian.phone,
      },
    });

    return updated;
  }

  async remove(id: string, actorId: string, schoolId?: string) {
    const guardian = await this.prisma.guardian.findFirst({
      where: {
        id,
        ...(schoolId
          ? { students: { some: { student: { schoolId } } } }
          : {}),
      },
      include: {
        students: true
      }
    });
    if (!guardian) throw new NotFoundException('Guardian not found');

    if (guardian.students.length > 0) {
      throw new ConflictException('Cannot delete guardian with linked students. Unlink from all students first.');
    }

    await this.prisma.guardian.delete({ where: { id } });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'GUARDIAN_DELETED',
      module: 'GUARDIANS',
      resourceId: id,
    });

    return { success: true };
  }
}
