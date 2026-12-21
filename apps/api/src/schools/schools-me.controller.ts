import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  UseGuards,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Request,
  Logger,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { AuthService } from "../auth/auth.service";
import { nextClassLevel, sortClasses } from "../academics/class-order";
import { AccountState } from "@prisma/client";
import { randomBytes } from "crypto";
import * as argon2 from "argon2";
import { isValidPhone, normalizePhone } from "../common/utils/phone";
import { isUniqueViolation } from "../common/utils/prisma-errors";
import { UpdateSchoolsMeDto } from "./dto/update-school.dto";
import { StorageService } from "../storage/storage.service";

@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@Roles("SCHOOL_ADMIN", "PRINCIPAL", "SUPER_ADMIN")
@Controller("schools/me")
export class SchoolsMeController {
  private readonly logger = new Logger(SchoolsMeController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authService: AuthService,
    private readonly storage: StorageService,
  ) {}

  private extractSchoolId(req: any): string {
    // Tenant isolation: only trust the JWT-derived schoolId, never the header.
    // The TenantGuard validates that the user has access to this school.
    if (req.user?.schoolId) return req.user.schoolId;
    if (req.user?.memberships?.[0]?.schoolId) return req.user.memberships[0].schoolId;
    throw new ForbiddenException("No active school context found for user");
  }

  private async sendAccountSetupEmail(email: string) {
    try {
      await this.authService.forgotPassword(email);
    } catch (error) {
      this.logger.error(
        `Failed to send account setup email to ${email}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  @Get()
  async getSchoolProfile(@Request() req: any) {
    const schoolId = this.extractSchoolId(req);
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      include: {
        schoolSettings: true,
        academicYears: { where: { isCurrent: true } },
        _count: {
          select: {
            students: true,
            teachers: true,
            staff: true,
            classes: true,
            subjects: true,
          },
        },
      },
    });

    if (!school) throw new NotFoundException("School profile not found");
    return school;
  }

  @Roles("SCHOOL_ADMIN")
  @Patch()
  async updateSchoolProfile(@Request() req: any, @Body() body: UpdateSchoolsMeDto) {
    return this.updateSchoolSettings(req, body);
  }

  @Roles("SCHOOL_ADMIN")
  @Patch("settings")
  async updateSchoolSettings(@Request() req: any, @Body() body: UpdateSchoolsMeDto) {
    const schoolId = this.extractSchoolId(req);

    const {
      name,
      phone,
      address,
      email,
      timezone,
      currency,
      logo,
      logoAssetId,
      signatureUrl,
      signatureAssetId,
      principalName,
      motto,
      stampUrl,
      stampAssetId,
      attendanceStartTime,
      attendanceLateGraceMinutes,
      backgroundImage,
      backgroundAssetId,
      backgroundPosition,
      backgroundOverlay,
      primaryColor,
      secondaryColor,
      // schoolType, schoolCategory, headteacherName and website are the only
      // extra keys accepted by UpdateSchoolsMeDto (others are stripped).
      ...customSettings
    } = body as UpdateSchoolsMeDto;

    const VALID_POSITIONS = [
      'center',
      'top',
      'bottom',
      'left',
      'right',
      'top left',
      'top right',
      'bottom left',
      'bottom right',
    ];
    const hexColor = (value: any) => {
      if (value === undefined) return undefined;
      const text = String(value || '').trim();
      if (!text) return null;
      if (!/^#[0-9a-fA-F]{6}$/.test(text)) {
        throw new BadRequestException('Brand colours must be six-digit hex values, e.g. #174d3c.');
      }
      return text.toLowerCase();
    };
    const nextPosition =
      backgroundPosition !== undefined
        ? VALID_POSITIONS.includes(String(backgroundPosition))
          ? String(backgroundPosition)
          : 'center'
        : undefined;
    const nextOverlay =
      backgroundOverlay !== undefined
        ? Math.min(100, Math.max(0, Number(backgroundOverlay) || 0))
        : undefined;
    const nextAttendanceStart =
      attendanceStartTime !== undefined
        ? (() => {
            const value = String(attendanceStartTime || '').trim();
            if (!value) return '07:30';
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
              throw new BadRequestException(
                'Attendance start time must be a 24-hour clock value, e.g. 07:30.',
              );
            }
            return value;
          })()
        : undefined;
    const nextAttendanceGrace =
      attendanceLateGraceMinutes !== undefined
        ? Math.min(180, Math.max(0, Math.round(Number(attendanceLateGraceMinutes) || 0)))
        : undefined;
    const nextPrimary = hexColor(primaryColor);
    const nextSecondary = hexColor(secondaryColor);

    const bindBrand = async (assetId: string | undefined, url: string | undefined, purpose: string) => {
      if (typeof url === 'string' && url.trim().toLowerCase().startsWith('data:')) {
        throw new BadRequestException('Inline image data is not accepted. Upload the image to storage first.');
      }
      if (assetId !== undefined) {
        const id = String(assetId || '').trim() || null;
        if (id) await this.storage.bindAsset(schoolId, id, purpose, req.user);
        return { assetId: id, clearUrl: true };
      }
      return null;
    };
    const logoBinding = await bindBrand(logoAssetId, logo, 'SCHOOL_LOGO');
    const signatureBinding = await bindBrand(signatureAssetId, signatureUrl, 'SCHOOL_SIGNATURE');
    const stampBinding = await bindBrand(stampAssetId, stampUrl, 'SCHOOL_STAMP');
    const backgroundBinding = await bindBrand(backgroundAssetId, backgroundImage, 'SCHOOL_BACKGROUND');

    const previousBrand = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        logoAssetId: true,
        signatureAssetId: true,
        stampAssetId: true,
        backgroundAssetId: true,
      },
    });
    const customSettingValues = customSettings as Record<string, unknown>;
    const updatedSchool = await this.prisma.school.update({
      where: { id: schoolId },
      data: {
        ...(name !== undefined ? { name: String(name).trim() } : {}),
        ...(phone !== undefined ? { phone: String(phone).trim() || null } : {}),
        ...(address !== undefined ? { address: String(address).trim() || null } : {}),
        ...(email !== undefined ? { email: String(email).trim() || null } : {}),
        ...(timezone ? { timezone } : {}),
        ...(currency ? { currency } : {}),
        ...(logoBinding
          ? { logoAssetId: logoBinding.assetId, logo: null }
          : logo !== undefined
            ? { logo: logo || null, logoAssetId: null }
            : {}),
        // Branding for printed report cards and student ID cards. Empty strings
        // clear the value so a school can remove a stale signature or name.
        ...(signatureBinding
          ? { signatureAssetId: signatureBinding.assetId, signatureUrl: null }
          : signatureUrl !== undefined
            ? { signatureUrl: String(signatureUrl || "").trim() || null, signatureAssetId: null }
            : {}),
        ...(principalName !== undefined
          ? { principalName: String(principalName || "").trim() || null }
          : {}),
        ...(motto !== undefined
          ? { motto: String(motto || "").trim() || null }
          : {}),
        ...(stampBinding
          ? { stampAssetId: stampBinding.assetId, stampUrl: null }
          : stampUrl !== undefined
            ? { stampUrl: String(stampUrl || "").trim() || null, stampAssetId: null }
            : {}),
        ...(nextAttendanceStart !== undefined
          ? { attendanceStartTime: nextAttendanceStart }
          : {}),
        ...(nextAttendanceGrace !== undefined
          ? { attendanceLateGraceMinutes: nextAttendanceGrace }
          : {}),
        ...(backgroundBinding
          ? { backgroundAssetId: backgroundBinding.assetId, backgroundImage: null }
          : backgroundImage !== undefined
            ? { backgroundImage: String(backgroundImage || "").trim() || null, backgroundAssetId: null }
            : {}),
        ...(nextPosition !== undefined ? { backgroundPosition: nextPosition } : {}),
        ...(nextOverlay !== undefined ? { backgroundOverlay: Math.round(nextOverlay) } : {}),
        ...(nextPrimary !== undefined ? { primaryColor: nextPrimary } : {}),
        ...(nextSecondary !== undefined ? { secondaryColor: nextSecondary } : {}),
      },
    });
    if (previousBrand) {
      const changedAssets = [
        [previousBrand.logoAssetId, updatedSchool.logoAssetId],
        [previousBrand.signatureAssetId, updatedSchool.signatureAssetId],
        [previousBrand.stampAssetId, updatedSchool.stampAssetId],
        [previousBrand.backgroundAssetId, updatedSchool.backgroundAssetId],
      ] as const;
      for (const [previousAssetId, nextAssetId] of changedAssets) {
        if (previousAssetId && previousAssetId !== nextAssetId) {
          await this.storage.retireIfUnreferenced(schoolId, previousAssetId);
        }
      }
    }

    // Save remaining profile settings into SchoolSetting
    for (const [key, value] of Object.entries(customSettingValues)) {
      if (value !== undefined) {
        await this.prisma.schoolSetting.upsert({
          where: { schoolId_key: { schoolId, key } },
          update: { value: String(value ?? '').trim() as any },
          create: { schoolId, key, value: String(value ?? '').trim() as any },
        });
      }
    }

    await this.audit.log({
      userId: req.user.id,
      schoolId,
      action: "SCHOOL_PROFILE_UPDATED",
      module: "SCHOOLS",
      resourceId: schoolId,
      metadata: Object.fromEntries(
        Object.entries(body || {}).map(([key, value]) => [
          key,
          typeof value === 'string' && (value.length > 300 || value.startsWith('data:'))
            ? '[image data]'
            : value,
        ]),
      ),
    });

    return updatedSchool;
  }

  // --- TEACHERS ---
  @Get("teachers")
  async getTeachers(@Request() req: any) {
    const schoolId = this.extractSchoolId(req);
    return this.prisma.teacher.findMany({
      where: { schoolId },
      include: {
        department: true,
        user: { select: { email: true, isActive: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  @Post("teachers")
  async createTeacher(@Request() req: any, @Body() body: any) {
    const schoolId = this.extractSchoolId(req);
    const { firstName, lastName, email, phone, employeeId, specialization, departmentId } = body;

    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
      throw new BadRequestException("A phone number is required for every teacher.");
    }
    if (!isValidPhone(normalizedPhone)) {
      throw new BadRequestException("Enter a valid phone number (7 to 15 digits).");
    }
    const phoneOwner = await this.prisma.teacher.findFirst({
      where: { phone: normalizedPhone },
      select: { firstName: true, lastName: true },
    });
    if (phoneOwner) {
      throw new ConflictException(
        `This phone number is already registered to ${phoneOwner.firstName} ${phoneOwner.lastName}. Every teacher needs a unique number.`,
      );
    }

    let user = null;
    let createdUserEmail: string | null = null;
    if (email) {
      const normalizedEmail = email.trim().toLowerCase();
      user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (!user) {
        const temporaryPassword = `Aa1!${randomBytes(24).toString('base64url')}`;
        const passwordHash = await argon2.hash(temporaryPassword, {
          type: argon2.argon2id,
          memoryCost: 65536,
          timeCost: 3,
          parallelism: 4,
        });
        user = await this.prisma.user.create({
          data: {
            email: normalizedEmail,
            firstName,
            lastName,
            phone: normalizedPhone,
            passwordHash,
            accountState: AccountState.ACTIVE,
            emailVerified: new Date(),
          },
        });
        createdUserEmail = user.email;
      }

      await this.prisma.schoolMembership.upsert({
        where: { schoolId_userId: { schoolId, userId: user.id } },
        update: { status: "ACTIVE" },
        create: { schoolId, userId: user.id, status: "ACTIVE" },
      });

      const teacherRole = await this.prisma.role.findFirst({
        where: { name: "TEACHER", schoolId },
      });

      if (teacherRole) {
        await this.prisma.userRole.upsert({
          where: { userId_roleId_schoolId: { userId: user.id, roleId: teacherRole.id, schoolId } },
          update: {},
          create: { userId: user.id, roleId: teacherRole.id, schoolId },
        });
      }
    }

    let teacher;
    try {
      teacher = await this.prisma.teacher.create({
        data: {
          schoolId,
          userId: user?.id || null,
          firstName,
          lastName,
          employeeId: employeeId || `TCH${Date.now().toString().slice(-4)}`,
          specialization,
          departmentId,
          phone: normalizedPhone,
          status: "ACTIVE",
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException("This phone number or email is already registered. Every teacher needs a unique phone number.");
      }
      throw error;
    }

    await this.audit.log({
      userId: req.user.id,
      schoolId,
      action: "TEACHER_REGISTERED",
      module: "TEACHERS",
      resourceId: teacher.id,
      metadata: { firstName, lastName, employeeId: teacher.employeeId },
    });

    if (createdUserEmail) {
      await this.sendAccountSetupEmail(createdUserEmail);
    }

    return teacher;
  }

  // --- STUDENTS ---
  @Get("students")
  async getStudents(@Request() req: any) {
    const schoolId = this.extractSchoolId(req);
    return this.prisma.student.findMany({
      where: { schoolId },
      include: {
        enrollments: { include: { class: true, section: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  @Post("students")
  async createStudent(@Request() req: any, @Body() body: any) {
    const schoolId = this.extractSchoolId(req);
    const { firstName, lastName, studentNumber, admissionNumber, dateOfBirth, gender, photoUrl, photoAssetId, classId, sectionId } = body;
    if (typeof photoUrl === 'string' && photoUrl.trim().toLowerCase().startsWith('data:')) {
      throw new BadRequestException('Inline image data is not accepted. Upload the photo to storage first.');
    }
    if (photoAssetId) {
      await this.storage.bindAsset(
        schoolId,
        String(photoAssetId),
        'STUDENT_PHOTO',
        req.user,
      );
    }

    const generatedNumber = studentNumber || `STD${Date.now().toString().slice(-6)}`;
    const student = await this.prisma.student.create({
      data: {
        schoolId,
        firstName,
        lastName,
        studentNumber: generatedNumber,
        admissionNumber: admissionNumber || generatedNumber,
        admissionDate: new Date(),
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : new Date("2012-01-01"),
        gender: gender || "OTHER",
        ...(photoAssetId
          ? { photoAssetId: String(photoAssetId), photoUrl: null }
          : photoUrl
            ? { photoUrl: String(photoUrl).trim() || null }
            : {}),
        status: "ACTIVE",
      },
    });

    if (classId) {
      const activeYear = await this.prisma.academicYear.findFirst({
        where: { schoolId, isCurrent: true },
      });

      if (activeYear) {
        await this.prisma.enrollment.create({
          data: {
            schoolId,
            studentId: student.id,
            academicYearId: activeYear.id,
            classId,
            sectionId: sectionId || null,
            status: "ACTIVE",
          },
        });
      }
    }

    await this.audit.log({
      userId: req.user.id,
      schoolId,
      action: "STUDENT_REGISTERED",
      module: "STUDENTS",
      resourceId: student.id,
      metadata: { firstName, lastName, studentNumber: student.studentNumber },
    });

    return student;
  }

  // --- STAFF ---
  @Get("staff")
  async getStaff(@Request() req: any) {
    const schoolId = this.extractSchoolId(req);
    return this.prisma.staff.findMany({
      where: { schoolId },
      include: { department: true, position: true },
      orderBy: { createdAt: "desc" },
    });
  }

  @Post("staff")
  async createStaff(@Request() req: any, @Body() body: any) {
    const schoolId = this.extractSchoolId(req);
    const { firstName, lastName, email, phone, designation, employeeId, departmentId } = body;
    const normalizedPhone = normalizePhone(phone);

    let user = null;
    let createdUserEmail: string | null = null;
    if (email) {
      const normalizedEmail = email.trim().toLowerCase();
      user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (!user) {
        const temporaryPassword = `Aa1!${randomBytes(24).toString('base64url')}`;
        const passwordHash = await argon2.hash(temporaryPassword, {
          type: argon2.argon2id,
          memoryCost: 65536,
          timeCost: 3,
          parallelism: 4,
        });
        user = await this.prisma.user.create({
          data: {
            email: normalizedEmail,
            firstName,
            lastName,
            phone: normalizedPhone,
            passwordHash,
            accountState: AccountState.ACTIVE,
            emailVerified: new Date(),
          },
        });
        createdUserEmail = user.email;
      }

      await this.prisma.schoolMembership.upsert({
        where: { schoolId_userId: { schoolId, userId: user.id } },
        update: { status: "ACTIVE" },
        create: { schoolId, userId: user.id, status: "ACTIVE" },
      });
    }

    const staffMember = await this.prisma.staff.create({
      data: {
        schoolId,
        userId: user?.id || null,
        firstName,
        lastName,
        employeeId: employeeId || `STF${Date.now().toString().slice(-4)}`,
        designation,
        departmentId,
        phone: normalizedPhone,
        status: "ACTIVE",
      },
    });

    if (createdUserEmail) {
      await this.sendAccountSetupEmail(createdUserEmail);
    }

    return staffMember;
  }

  // --- CLASSES ---
  @Get("classes")
  async getClasses(@Request() req: any) {
    const schoolId = this.extractSchoolId(req);
    const classes = await this.prisma.class.findMany({
      where: { schoolId },
      include: { sections: true, _count: { select: { enrollments: true } } },
      orderBy: [{ level: "asc" }, { name: "asc" }],
    });
    return sortClasses(classes);
  }

  @Post("classes")
  async createClass(@Request() req: any, @Body() body: any) {
    const schoolId = this.extractSchoolId(req);
    const { name, code, level, sections } = body;

    const existing = await this.prisma.class.findMany({
      where: { schoolId },
      select: { level: true },
    });

    const newClass = await this.prisma.class.create({
      data: {
        schoolId,
        name,
        code: code || name.replace(/\s+/g, "").toUpperCase(),
        level: level && level > 0 ? level : nextClassLevel(existing),
      },
    });

    const sectionNames = Array.isArray(sections) && sections.length > 0 ? sections : ["A"];
    for (const secName of sectionNames) {
      await this.prisma.section.create({
        data: {
          classId: newClass.id,
          name: typeof secName === "string" ? secName : secName.name,
          code: (typeof secName === "string" ? secName : secName.code || secName.name).toUpperCase(),
        },
      });
    }

    return this.prisma.class.findUnique({
      where: { id: newClass.id },
      include: { sections: true },
    });
  }

  // --- SUBJECTS ---
  @Get("subjects")
  async getSubjects(@Request() req: any) {
    const schoolId = this.extractSchoolId(req);
    return this.prisma.subject.findMany({
      where: { schoolId },
      orderBy: { name: "asc" },
    });
  }

  @Post("subjects")
  async createSubject(@Request() req: any, @Body() body: any) {
    const schoolId = this.extractSchoolId(req);
    const { name, code, subjectType } = body;

    return this.prisma.subject.create({
      data: {
        schoolId,
        name,
        code: code || name.replace(/\s+/g, "").toUpperCase().slice(0, 6),
        subjectType: subjectType || "CORE",
      },
    });
  }

  // --- ATTENDANCE ---
  @Get("attendance")
  async getAttendance(@Request() req: any) {
    const schoolId = this.extractSchoolId(req);
    return this.prisma.attendanceSession.findMany({
      where: { schoolId },
      include: { class: true, section: true, _count: { select: { records: true } } },
      orderBy: { date: "desc" },
      take: 20,
    });
  }

  @Post("attendance")
  async createAttendanceSession(@Request() req: any, @Body() body: any) {
    const schoolId = this.extractSchoolId(req);
    const { classId, sectionId, date, sessionType } = body;
    const activeYear = await this.prisma.academicYear.findFirst({
      where: { schoolId, isCurrent: true },
    }) || await this.prisma.academicYear.findFirst({ where: { schoolId } });

    if (!activeYear) {
      throw new BadRequestException("No academic year found for this school");
    }

    return this.prisma.attendanceSession.create({
      data: {
        schoolId,
        academicYearId: activeYear.id,
        classId,
        sectionId: sectionId || null,
        date: date ? new Date(date) : new Date(),
        sessionType: sessionType || "DAILY",
        status: "COMPLETED",
      },
    });
  }

  // --- NOTICES ---
  @Get("notices")
  async getNotices(@Request() req: any) {
    const schoolId = this.extractSchoolId(req);
    return this.prisma.announcement.findMany({
      where: { schoolId },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
  }

  @Post("notices")
  async createNotice(@Request() req: any, @Body() body: any) {
    const schoolId = this.extractSchoolId(req);
    const { title, content, priority } = body;
    return this.prisma.announcement.create({
      data: {
        schoolId,
        authorId: req.user.id,
        title,
        content: content || title,
        priority: priority || "NORMAL",
        status: "PUBLISHED",
      },
    });
  }

  // --- ACTIVITIES ---
  @Get("activities")
  async getActivities(@Request() req: any) {
    const schoolId = this.extractSchoolId(req);
    return this.prisma.academicCalendar.findMany({
      where: { schoolId },
      orderBy: { startDate: "asc" },
      take: 20,
    });
  }

  @Post("activities")
  async createActivity(@Request() req: any, @Body() body: any) {
    const schoolId = this.extractSchoolId(req);
    const { title, description, eventType, startDate, endDate, isHoliday } = body;
    const activeYear = await this.prisma.academicYear.findFirst({
      where: { schoolId, isCurrent: true },
    }) || await this.prisma.academicYear.findFirst({ where: { schoolId } });

    if (!activeYear) {
      throw new BadRequestException("No academic year found for this school");
    }

    return this.prisma.academicCalendar.create({
      data: {
        schoolId,
        academicYearId: activeYear.id,
        title,
        description: description || null,
        type: isHoliday ? "HOLIDAY" : (eventType || "OTHER"),
        startDate: startDate ? new Date(startDate) : new Date(),
        endDate: endDate ? new Date(endDate) : new Date(),
      },
    });
  }
}
