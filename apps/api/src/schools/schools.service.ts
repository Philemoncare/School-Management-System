import { Injectable, ConflictException, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { CreateSchoolDto } from './dto/create-school.dto';
import { UpdateSchoolDto, UpdateSchoolStatusDto } from './dto/update-school.dto';
import { AccountState, SchoolStatus, MembershipStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import * as argon2 from 'argon2';
import { StorageService } from '../storage/storage.service';

@Injectable()
export class SchoolsService {
  private readonly logger = new Logger(SchoolsService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private authService: AuthService,
    private storage: StorageService,
  ) {}

  async create(dto: CreateSchoolDto, actorId: string) {
    // Check if code or slug exists
    const existing = await this.prisma.school.findFirst({
      where: {
        OR: [{ code: dto.code }, { slug: dto.slug || this.slugify(dto.name) }],
      },
    });

    if (existing) {
      throw new ConflictException('School code or slug already exists');
    }

    const slug = dto.slug || this.slugify(dto.name);
    let createdAdminEmail: string | null = null;

    const school = await this.prisma.$transaction(async (tx) => {
      // 1. Create School
      const school = await tx.school.create({
        data: {
          name: dto.name,
          code: dto.code,
          slug,
          email: dto.adminEmail,
          phone: dto.phone,
          address: dto.address,
          timezone: dto.timezone || 'UTC',
          currency: dto.currency || 'USD',
          status: SchoolStatus.ACTIVE,
        },
      });

      // 2. Create School Admin User or Link Existing
      let user = await tx.user.findUnique({ where: { email: dto.adminEmail } });
      if (!user) {
        const temporaryPassword = `Aa1!${randomBytes(24).toString('base64url')}`;
        user = await tx.user.create({
          data: {
            email: dto.adminEmail,
            firstName: dto.adminFirstName,
            lastName: dto.adminLastName,
            passwordHash: await argon2.hash(temporaryPassword, {
              type: argon2.argon2id,
              memoryCost: 65536,
              timeCost: 3,
              parallelism: 4,
            }),
            accountState: AccountState.ACTIVE,
            emailVerified: new Date(),
          },
        });
        createdAdminEmail = user.email;
      }

      // 3. Create Membership
      await tx.schoolMembership.create({
        data: {
          schoolId: school.id,
          userId: user.id,
          status: MembershipStatus.ACTIVE,
        },
      });

      // 4. Assign Role
      let role = await tx.role.findFirst({
        where: { name: 'SCHOOL_ADMIN', schoolId: school.id },
      });

      if (!role) {
        role = await tx.role.create({
          data: {
            name: 'SCHOOL_ADMIN',
            schoolId: school.id,
            isSystem: true,
            description: 'Full school administration',
          },
        });
      }

      await tx.userRole.create({
        data: {
          userId: user.id,
          roleId: role.id,
          schoolId: school.id,
        },
      });

      await this.audit.log({
        userId: actorId,
        action: 'SCHOOL_CREATED',
        module: 'SCHOOLS',
        resourceId: school.id,
        metadata: { name: school.name, code: school.code },
      });

      return school;
    });

    if (createdAdminEmail) {
      try {
        await this.authService.forgotPassword(createdAdminEmail);
      } catch (error) {
        this.logger.error(
          `Failed to send initial school admin setup email to ${createdAdminEmail}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }

    return school;
  }

  async findAll() {
    return this.prisma.school.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const school = await this.prisma.school.findUnique({
      where: { id },
      include: {
        _count: {
          select: { memberships: true, students: true, teachers: true },
        },
      },
    });
    if (!school) throw new NotFoundException('School not found');
    return school;
  }

  async findAppearance(id: string, includeBackground = false) {
    const school = await this.prisma.school.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        logo: true,
        logoAssetId: true,
        ...(includeBackground
          ? {
              backgroundImage: true,
              backgroundAssetId: true,
              backgroundPosition: true,
              backgroundOverlay: true,
            }
          : {}),
        primaryColor: true,
        secondaryColor: true,
        updatedAt: true,
      },
    });
    if (!school) throw new NotFoundException('School not found');
    return school;
  }

  async update(id: string, dto: UpdateSchoolDto, actorId: string) {
    const data: any = { ...dto };
    const previousSchool = await this.prisma.school.findUnique({
      where: { id },
      select: {
        logoAssetId: true,
        signatureAssetId: true,
        stampAssetId: true,
        backgroundAssetId: true,
      },
    });
    for (const [urlField, assetField, purpose] of [
      ['logo', 'logoAssetId', 'SCHOOL_LOGO'],
      ['signatureUrl', 'signatureAssetId', 'SCHOOL_SIGNATURE'],
      ['stampUrl', 'stampAssetId', 'SCHOOL_STAMP'],
      ['backgroundImage', 'backgroundAssetId', 'SCHOOL_BACKGROUND'],
    ] as const) {
      if (typeof data[urlField] === 'string' && data[urlField].trim().toLowerCase().startsWith('data:')) {
        throw new BadRequestException('Inline image data is not accepted. Upload the image to storage first.');
      }
      if (data[assetField] !== undefined) {
        const assetId = String(data[assetField] || '').trim() || null;
        if (assetId) await this.storage.bindAsset(id, assetId, purpose, { id: actorId });
        data[assetField] = assetId;
        data[urlField] = null;
      } else if (data[urlField] !== undefined) {
        data[assetField] = null;
      }
      if (data[urlField] === '') data[urlField] = null;
    }
    const school = await this.prisma.school.update({
      where: { id },
      data,
    });
    if (previousSchool) {
      const changedAssets = [
        [previousSchool.logoAssetId, school.logoAssetId],
        [previousSchool.signatureAssetId, school.signatureAssetId],
        [previousSchool.stampAssetId, school.stampAssetId],
        [previousSchool.backgroundAssetId, school.backgroundAssetId],
      ] as const;
      for (const [previousAssetId, nextAssetId] of changedAssets) {
        if (previousAssetId && previousAssetId !== nextAssetId) {
          await this.storage.retireIfUnreferenced(id, previousAssetId);
        }
      }
    }

    await this.audit.log({
      userId: actorId,
      schoolId: id,
      action: 'SCHOOL_UPDATED',
      module: 'SCHOOLS',
      resourceId: id,
      metadata: Object.fromEntries(
        Object.entries(dto).map(([key, value]) => [
          key,
          typeof value === 'string' && (value.length > 300 || value.startsWith('data:'))
            ? '[image data]'
            : value,
        ]),
      ),
    });

    return school;
  }

  async updateStatus(id: string, dto: UpdateSchoolStatusDto, actorId: string) {
    const school = await this.findOne(id);

    // Validate transition
    if (school.status === dto.status) {
      throw new BadRequestException(`School is already ${dto.status}`);
    }

    const updated = await this.prisma.school.update({
      where: { id },
      data: { status: dto.status as SchoolStatus },
    });

    await this.audit.log({
      userId: actorId,
      schoolId: id,
      action: `SCHOOL_${dto.status}`,
      module: 'SCHOOLS',
      resourceId: id,
      metadata: { reason: dto.reason },
    });

    return updated;
  }

  private slugify(text: string) {
    return text
      .toLowerCase()
      .replace(/[^\w ]+/g, '')
      .replace(/ +/g, '-');
  }
}
