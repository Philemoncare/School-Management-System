import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CommunicationGateway } from '../communication/gateways/communication.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateStudentDto } from './dto/create-student.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { StudentFilterDto } from './dto/student-filter.dto';
import { EnrollmentStatus, Prisma, StudentStatus } from '@prisma/client';
import { SettingsService } from '../settings/settings.service';
import { TeacherAccessService } from '../common/access/teacher-access.service';
import { IdCardsService } from '../id-cards/id-cards.service';
import { StorageService } from '../storage/storage.service';

const STUDENT_ENROLLMENT_INCLUDE = {
  class: { include: { department: true } },
  section: true,
  academicYear: true,
  term: true,
} satisfies Prisma.EnrollmentInclude;

function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value);
  // Quote when the value could break the row, and neutralise formula injection
  // when the file is opened in Excel/Sheets.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function toIsoDate(value: Date | null | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

@Injectable()
export class StudentsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private gateway: CommunicationGateway,
    private settings: SettingsService,
    private notifications: NotificationsService,
    private access: TeacherAccessService,
    private idCards: IdCardsService,
    private storage: StorageService,
  ) {}

  /**
   * Registers a student and, when a class is supplied, their first enrollment
   * in the same transaction so a half-registered student can never exist.
   */
  async create(schoolId: string, dto: CreateStudentDto, actorId: string) {
    const { academicYearId, termId, classId, sectionId, photoAssetId, photoUrl, ...studentFields } = dto;
    if (typeof photoUrl === 'string' && photoUrl.trim().toLowerCase().startsWith('data:')) {
      throw new BadRequestException('Inline image data is not accepted. Upload the photo to storage first.');
    }
    if (photoAssetId) await this.storage.bindAsset(schoolId, photoAssetId, 'STUDENT_PHOTO', { id: actorId });
    const wantsEnrollment = Boolean(
      academicYearId || termId || classId || sectionId,
    );

    if (wantsEnrollment && (!academicYearId || !classId)) {
      throw new BadRequestException(
        'An academic year and class are required to enroll the student.',
      );
    }

    if (termId && !academicYearId) {
      throw new BadRequestException('An academic year is required with a term.');
    }

    const studentNumber =
      studentFields.studentNumber ||
      (await this.settings.generateNextNumber(schoolId, 'STUDENT'));

    const duplicate = await this.prisma.student.findFirst({
      where: {
        schoolId,
        OR: [
          { studentNumber },
          ...(studentFields.admissionNumber
            ? [{ admissionNumber: studentFields.admissionNumber }]
            : []),
        ],
      },
      select: { id: true, studentNumber: true, admissionNumber: true },
    });

    if (duplicate) {
      throw new ConflictException(
        'A student with this student number or admission number already exists in this school.',
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      if (wantsEnrollment) {
        const [year, clazz] = await Promise.all([
          tx.academicYear.findFirst({
            where: { id: academicYearId, schoolId },
            select: { id: true },
          }),
          tx.class.findFirst({
            where: { id: classId, schoolId },
            select: { id: true },
          }),
        ]);
        if (!year) throw new NotFoundException('Academic year not found in this school');
        if (!clazz) throw new NotFoundException('Class not found in this school');

        if (termId) {
          const term = await tx.term.findFirst({
            where: { id: termId, academicYearId },
            select: { id: true },
          });
          if (!term) throw new NotFoundException('Term does not belong to the selected academic year');
        }

        if (sectionId) {
          const section = await tx.section.findFirst({
            where: { id: sectionId, classId },
            select: { id: true },
          });
          if (!section) throw new NotFoundException('Section does not belong to the selected class');
        }
      }

      const student = await tx.student.create({
        data: {
          ...studentFields,
          photoUrl: photoAssetId ? null : photoUrl?.trim() || null,
          ...(photoAssetId ? { photoAssetId } : {}),
          studentNumber,
          status: studentFields.status ?? StudentStatus.ACTIVE,
          schoolId,
          ...(studentFields.userId ? { userId: studentFields.userId } : {}),
        },
      });

      let enrollment = null;
      if (wantsEnrollment) {
        enrollment = await tx.enrollment.create({
          data: {
            schoolId,
            studentId: student.id,
            academicYearId: academicYearId as string,
            termId: termId ?? null,
            classId: classId as string,
            sectionId: sectionId ?? null,
            status: EnrollmentStatus.ACTIVE,
          },
          include: STUDENT_ENROLLMENT_INCLUDE,
        });
      }

      return { student, enrollment };
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_CREATED',
      module: 'STUDENTS',
      resourceId: created.student.id,
      metadata: {
        studentNumber: created.student.studentNumber,
        enrollmentId: created.enrollment?.id,
      },
    });

    // Notify school administrators of the new student registration.
    await this.notifications.send(
      actorId,
      'New student registered',
      `${created.student.firstName} ${created.student.lastName} (${created.student.studentNumber}) has been registered${created.enrollment ? ` and enrolled in ${created.enrollment.class?.name || 'a class'}` : ''}.`,
      'STUDENT_REGISTRATION',
      schoolId,
    );

    // Automatically issue a student ID card for every registered student.
    try {
      await this.idCards.ensureCardForStudent(schoolId, created.student.id, created.enrollment?.academicYearId, actorId);
    } catch {
      // Card issuance must never block student registration; the ID cards page reconciles missing cards on load.
    }

    this.gateway.broadcastToSchool(schoolId, 'STUDENT_CREATED', created.student);

    return { ...created.student, enrollment: created.enrollment };
  }

  /**
   * Builds the tenant-scoped `where` used by both the paginated list and the
   * CSV export so a filtered screen and its export always agree.
   */
  private async buildWhere(
    schoolId: string,
    filters: StudentFilterDto,
    actor?: { id: string; roles?: string[] },
  ): Promise<Prisma.StudentWhereInput | null> {
    const { search, status, classId, academicYearId, enrollment } = filters;

    const where: Prisma.StudentWhereInput = {
      schoolId,
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { middleName: { contains: search, mode: 'insensitive' } },
              { studentNumber: { contains: search, mode: 'insensitive' } },
              { admissionNumber: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const activeEnrollment: Prisma.EnrollmentWhereInput = {
      schoolId,
      status: EnrollmentStatus.ACTIVE,
      ...(classId ? { classId } : {}),
      ...(academicYearId ? { academicYearId } : {}),
    };

    if (enrollment === 'ENROLLED') {
      where.enrollments = { some: activeEnrollment };
    } else if (enrollment === 'NOT_ENROLLED') {
      where.enrollments = { none: activeEnrollment };
    } else if (classId || academicYearId) {
      where.enrollments = { some: activeEnrollment };
    }

    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      if (!scope.unrestricted) {
        if (scope.sectionIds.length === 0) return null;
        where.AND = [
          {
            enrollments: {
              some: { schoolId, sectionId: { in: scope.sectionIds } },
            },
          },
        ];
      }
    }

    return where;
  }

  async findAll(schoolId: string, pagination: StudentFilterDto, actor?: { id: string; roles?: string[] }) {
    const { page = 1, limit = 20 } = pagination;
    const skip = (page - 1) * limit;

    const where = await this.buildWhere(schoolId, pagination, actor);
    if (!where) {
      return { items: [], meta: { total: 0, page, limit, totalPages: 1 } };
    }

    const [items, total] = await Promise.all([
      this.prisma.student.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        include: {
          user: { select: { id: true, email: true, isActive: true } },
          guardians: { include: { guardian: true } },
          enrollments: {
            where: { status: EnrollmentStatus.ACTIVE },
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: STUDENT_ENROLLMENT_INCLUDE,
          },
        },
      }),
      this.prisma.student.count({ where }),
    ]);

    return {
      items: items.map(({ enrollments, ...student }) => ({
        ...student,
        currentEnrollment: enrollments[0] ?? null,
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * CSV of every student matching the current filters, not just the visible
   * page. Read by the school administrator to hand a real register to Excel.
   */
  async exportCsv(schoolId: string, filters: StudentFilterDto, actor?: { id: string; roles?: string[] }) {
    const where = await this.buildWhere(schoolId, filters, actor);
    const header = [
      'Student number',
      'Admission number',
      'First name',
      'Middle name',
      'Last name',
      'Gender',
      'Date of birth',
      'Admission date',
      'Status',
      'Class',
      'Section',
      'Department',
      'Academic year',
      'Term',
      'Guardians',
      'Portal email',
    ];

    if (!where) return [header.map(csvCell).join(',')].join('\r\n');

    const BATCH = 500;
    const MAX_ROWS = 20000;
    const lines: string[] = [header.map(csvCell).join(',')];
    let exported = 0;
    let truncated = false;

    for (let skip = 0; skip < MAX_ROWS; skip += BATCH) {
      const batch = await this.prisma.student.findMany({
        where,
        skip,
        take: BATCH,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        include: {
          user: { select: { email: true } },
          guardians: { include: { guardian: true } },
          enrollments: {
            where: { status: EnrollmentStatus.ACTIVE },
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: STUDENT_ENROLLMENT_INCLUDE,
          },
        },
      });

      for (const student of batch) {
        const enrollment = student.enrollments[0] ?? null;
        lines.push(
          [
            student.studentNumber,
            student.admissionNumber ?? '',
            student.firstName,
            student.middleName ?? '',
            student.lastName,
            student.gender ?? '',
            toIsoDate(student.dateOfBirth),
            toIsoDate(student.admissionDate),
            student.status,
            enrollment?.class?.name ?? '',
            enrollment?.section?.name ?? '',
            enrollment?.class?.department?.name ?? '',
            enrollment?.academicYear?.name ?? '',
            enrollment?.term?.name ?? '',
            student.guardians
              .map((link) =>
                `${link.guardian.firstName} ${link.guardian.lastName} (${link.relation})`.trim(),
              )
              .join('; '),
            student.user?.email ?? '',
          ]
            .map(csvCell)
            .join(','),
        );
      }

      exported += batch.length;
      if (batch.length < BATCH) break;
      if (exported >= MAX_ROWS) truncated = true;
    }

    if (truncated) {
      lines.push(
        [
          `# Export truncated at ${MAX_ROWS} students. Narrow the filters and export again.`,
        ]
          .map(csvCell)
          .join(','),
      );
    }

    return lines.join('\r\n');
  }

  async findOne(schoolId: string, id: string, actor?: { id: string; roles?: string[] }) {
    if (actor) {
      const scope = await this.access.resolve(schoolId, actor);
      await this.access.assertStudentAccess(schoolId, scope, id);
    }
    const student = await this.prisma.student.findFirst({
      where: { id, schoolId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            phone: true,
            isActive: true,
            emailVerified: true,
          },
        },
        guardians: { include: { guardian: true } },
        enrollments: {
          orderBy: { createdAt: 'desc' },
          include: STUDENT_ENROLLMENT_INCLUDE,
        },
      },
    });

    if (!student) throw new NotFoundException('Student not found');
    return student;
  }

  /**
   * Everything the student profile screen needs, from real records:
   * placement, finance position, attendance and published results.
   */
  async getOverview(schoolId: string, id: string, actor?: { id: string; roles?: string[] }) {
    const student = await this.findOne(schoolId, id, actor);
    const scope = actor ? await this.access.resolve(schoolId, actor) : null;
    const restricted = scope ? !scope.unrestricted : false;
    const currentEnrollment = student.enrollments.find((e) => e.status === EnrollmentStatus.ACTIVE) ?? null;
    const enrollmentFilter = currentEnrollment ? { enrollmentId: currentEnrollment.id } : {};

    const [invoices, payments, attendanceGroups, overallResults, subjectResults, reportCards, school] =
      await Promise.all([
        this.prisma.invoice.findMany({
          where: { schoolId, studentId: id, status: { notIn: ['VOID', 'CANCELLED'] } },
          orderBy: { issueDate: 'desc' },
          include: { items: true },
        }),
        this.prisma.payment.findMany({
          where: { schoolId, studentId: id },
          orderBy: { paymentDate: 'desc' },
        }),
        this.prisma.studentAttendance.groupBy({
          by: ['status'],
          where: { schoolId, studentId: id, ...enrollmentFilter },
          _count: { _all: true },
        }),
        this.prisma.overallResult.findMany({
          where: { schoolId, studentId: id },
          orderBy: { calculatedAt: 'desc' },
          take: 6,
          include: { term: true, class: true, section: true },
        }),
        this.prisma.subjectResult.findMany({
          where: {
            schoolId,
            studentId: id,
            ...(currentEnrollment
              ? {
                  academicYearId: currentEnrollment.academicYearId,
                  termId: currentEnrollment.termId,
                }
              : {}),
          },
          orderBy: { percentage: 'desc' },
          include: { subject: true },
        }),
        this.prisma.reportCard.findMany({
          where: { schoolId, studentId: id },
          orderBy: { createdAt: 'desc' },
          include: { term: true, class: true },
        }),
        this.prisma.school.findUnique({
          where: { id: schoolId },
          select: { currency: true },
        }),
      ]);

    const invoiceTotal = invoices.reduce((sum, i) => sum + Number(i.totalAmount), 0);
    const invoicePaid = invoices.reduce((sum, i) => sum + Number(i.amountPaid), 0);
    const invoiceBalance = invoices.reduce((sum, i) => sum + Number(i.balance), 0);

    const attendance = { present: 0, absent: 0, late: 0, excused: 0, total: 0 };
    for (const group of attendanceGroups) {
      const count = group._count._all;
      attendance.total += count;
      if (group.status === 'PRESENT') attendance.present += count;
      else if (group.status === 'ABSENT') attendance.absent += count;
      else if (group.status === 'LATE') attendance.late += count;
      else if (group.status === 'EXCUSED') attendance.excused += count;
    }

    return {
      student,
      currentEnrollment,
      finance: restricted
        ? {
            currency: null,
            invoiceTotal: 0,
            invoicePaid: 0,
            invoiceBalance: 0,
            invoiceCount: 0,
            invoices: [],
            payments: [],
            lastPaymentAt: null,
          }
        : {
            // Use the school's configured currency even when the student has
            // no invoice yet (otherwise the UI fell back to a hard-coded GHS).
            currency: school?.currency ?? invoices[0]?.currency ?? null,
            invoiceTotal,
            invoicePaid,
            invoiceBalance,
            invoiceCount: invoices.length,
            invoices: invoices.slice(0, 10),
            payments: payments.slice(0, 10),
            lastPaymentAt: payments[0]?.paymentDate ?? null,
          },
      attendance: {
        ...attendance,
        rate:
          attendance.total === 0
            ? null
            : Math.round(((attendance.present + attendance.late) / attendance.total) * 1000) / 10,
      },
      results: {
        overall: overallResults,
        subjects: subjectResults,
        reportCards,
      },
    };
  }

  async update(schoolId: string, id: string, dto: UpdateStudentDto, actorId: string) {
    const student = await this.findOne(schoolId, id);

    // A blank name would silently corrupt every list, ID card and report card
    // that renders it, so reject it here rather than storing it.
    if (dto.firstName !== undefined && !dto.firstName.trim()) {
      throw new BadRequestException('First name cannot be empty.');
    }
    if (dto.lastName !== undefined && !dto.lastName.trim()) {
      throw new BadRequestException('Last name cannot be empty.');
    }

    if (dto.admissionNumber && dto.admissionNumber !== student.admissionNumber) {
      const duplicate = await this.prisma.student.findFirst({
        where: {
          schoolId,
          admissionNumber: dto.admissionNumber,
          NOT: { id },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException('This admission number is already used in this school.');
      }
    }

    if (dto.userId && dto.userId !== student.userId) {
      const linked = await this.prisma.student.findFirst({
        where: { userId: dto.userId, NOT: { id } },
        select: { id: true },
      });
      if (linked) {
        throw new ConflictException('This user account is already linked to another student.');
      }
    }

    const optionalText = (value: string | null | undefined) =>
      value === undefined ? undefined : value?.trim() ? value.trim() : null;

    if (typeof dto.photoUrl === 'string' && dto.photoUrl.trim().toLowerCase().startsWith('data:')) {
      throw new BadRequestException('Inline image data is not accepted. Upload the photo to storage first.');
    }
    if (dto.photoAssetId) await this.storage.bindAsset(schoolId, dto.photoAssetId, 'STUDENT_PHOTO', { id: actorId });
    const previousPhotoAssetId = student.photoAssetId;
    const updated = await this.prisma.student.update({
      where: { id: student.id },
      data: {
        firstName: dto.firstName?.trim(),
        middleName: optionalText(dto.middleName),
        lastName: dto.lastName?.trim(),
        admissionNumber: optionalText(dto.admissionNumber),
        admissionDate: dto.admissionDate,
        dateOfBirth: dto.dateOfBirth,
        gender: optionalText(dto.gender),
        ...(dto.photoAssetId !== undefined
          ? { photoAssetId: dto.photoAssetId || null, photoUrl: null }
          : dto.photoUrl !== undefined
          ? { photoUrl: dto.photoUrl.trim() || null, photoAssetId: null }
          : {}),
        status: dto.status,
        userId: dto.userId,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'STUDENT_UPDATED',
      module: 'STUDENTS',
      resourceId: id,
      metadata: dto as Record<string, unknown>,
    });

    if (previousPhotoAssetId && previousPhotoAssetId !== updated.photoAssetId) {
      await this.storage.retireIfUnreferenced(schoolId, previousPhotoAssetId);
    }
    this.gateway.broadcastToSchool(schoolId, 'STUDENT_UPDATED', updated);

    return updated;
  }
}
