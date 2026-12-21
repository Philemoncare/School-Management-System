import {
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { EnrollmentStatus, Prisma, StudentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { isValidPhone, normalizePhone } from '../common/utils/phone';
import { isUniqueViolation } from '../common/utils/prisma-errors';

/**
 * Bulk student import.
 *
 * Schools rarely have clean, complete data: one export has names and classes,
 * another has guardians, another only has admission numbers. The importer
 * therefore accepts whatever columns are present, maps common header names
 * (including Excel/Sheets labels), reports per-row problems instead of failing
 * the whole file, and lets the school edit the preview before anything is
 * written.
 */

export interface StudentImportRow {
  [key: string]: unknown;
}

interface ImportContext {
  years: Array<{ id: string; name: string; code: string; isCurrent: boolean; status: string }>;
  classes: Array<{ id: string; name: string; code: string; isActive: boolean }>;
  sections: Array<{ id: string; classId: string; name: string; code: string }>;
  terms: Array<{ id: string; academicYearId: string; name: string }>;
  existingStudentNumbers: Set<string>;
  existingAdmissionNumbers: Set<string>;
  currentYear?: { id: string; name: string; code: string; isCurrent: boolean; status: string };
}

const MAX_ROWS = 1000;

const FIELD_ALIASES: Record<string, string[]> = {
  firstName: ['first name', 'firstname', 'given name', 'givenname', 'forename', 'fname'],
  middleName: ['middle name', 'middlename', 'other name', 'othername', 'other names', 'mname'],
  lastName: ['last name', 'lastname', 'surname', 'family name', 'familyname', 'lname'],
  dateOfBirth: ['date of birth', 'dateofbirth', 'dob', 'birth date', 'birthdate', 'birthday'],
  admissionDate: [
    'admission date',
    'admissiondate',
    'date admitted',
    'date of admission',
    'enrollment date',
    'enrolment date',
  ],
  gender: ['gender', 'sex'],
  photoUrl: [
    'photo url',
    'photourl',
    'photo',
    'photo link',
    'picture',
    'picture url',
    'image',
    'image url',
    'passport photo',
  ],
  studentNumber: [
    'student number',
    'studentnumber',
    'student id',
    'studentid',
    'index number',
    'indexnumber',
    'id number',
  ],
  admissionNumber: ['admission number', 'admissionnumber', 'admission no', 'admissionno', 'adm no', 'adm'],
  status: ['status', 'student status'],
  className: ['class', 'class name', 'classname', 'grade', 'grade name', 'level', 'form'],
  classCode: ['class code', 'classcode'],
  sectionName: ['section', 'section name', 'sectionname', 'stream', 'arm'],
  academicYearName: ['academic year', 'academicyear', 'year', 'session'],
  termName: ['term', 'semester'],
  guardianName: ['guardian name', 'guardianname', 'parent name', 'parentname', 'guardian', 'parent'],
  guardianFirstName: ['guardian first name', 'parent first name', 'father first name', 'mother first name'],
  guardianLastName: [
    'guardian last name',
    'parent last name',
    'father last name',
    'mother last name',
    'guardian surname',
  ],
  guardianPhone: [
    'guardian phone',
    'guardianphone',
    'parent phone',
    'parentphone',
    'phone',
    'phone number',
    'phonenumber',
    'contact',
    'contact number',
    'mobile',
    'telephone',
    'guardian contact',
    'parent contact',
  ],
  guardianEmail: [
    'guardian email',
    'guardianemail',
    'parent email',
    'parentemail',
    'email',
    'email address',
    'emailaddress',
  ],
  guardianRelation: ['relationship', 'relation', 'guardian relationship', 'guardianrelation'],
  guardianAddress: ['guardian address', 'parent address', 'address'],
};

const ALIAS_LOOKUP = (() => {
  const map = new Map<string, string>();
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    map.set(normalizeKey(field), field);
    for (const alias of aliases) map.set(normalizeKey(alias), field);
  }
  return map;
})();

const STATUS_VALUES = new Set(Object.values(StudentStatus));

function normalizeKey(key: string): string {
  return String(key ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parseDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const raw = text(value);
  if (!raw) return null;

  // Excel exports frequently store dates as serial numbers (e.g. 45123).
  if (/^\d{4,5}(\.\d+)?$/.test(raw)) {
    const serial = Number(raw);
    if (serial > 20000 && serial < 80000) {
      const ms = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
      const date = new Date(ms);
      return Number.isNaN(date.getTime()) ? null : date;
    }
  }

  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(raw)) {
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  // Schools commonly write 31/12/2015. ISO is handled above; treat slashes and
  // dashes as day-first because that is the convention in this product's market.
  const dayFirst = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dayFirst) {
    const [, day, month, year] = dayFirst;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toIsoDate(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : '';
}

function normalizeGender(value: unknown): string {
  const raw = text(value);
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (['m', 'male', 'boy'].includes(lower)) return 'Male';
  if (['f', 'female', 'girl'].includes(lower)) return 'Female';
  return raw;
}

/**
 * Converts arbitrary uploaded headers into the canonical field names the
 * preview and importer use. Explicit `mapping` wins over auto-detection.
 */
export function normalizeImportRows(
  rows: StudentImportRow[],
  mapping?: Record<string, string>,
): Array<Record<string, string>> {
  const explicit = new Map<string, string>();
  if (mapping) {
    for (const [source, target] of Object.entries(mapping)) {
      if (target) explicit.set(normalizeKey(source), target);
    }
  }

  return rows.map((row) => {
    const output: Record<string, string> = {};
    for (const [key, value] of Object.entries(row ?? {})) {
      const normalized = normalizeKey(key);
      const field = explicit.get(normalized) ?? ALIAS_LOOKUP.get(normalized);
      if (!field) continue;
      const content = text(value);
      if (!content) continue;
      output[field] = content;
    }
    return output;
  });
}

@Injectable()
export class StudentImportService {
  private readonly logger = new Logger(StudentImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  /** Validates without writing anything, so the school can fix the preview. */
  async validate(schoolId: string, rows: StudentImportRow[], mapping?: Record<string, string>) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException('Add at least one student row to import.');
    }
    if (rows.length > MAX_ROWS) {
      throw new BadRequestException(`Import at most ${MAX_ROWS} students at a time.`);
    }
    if (!rows.some((row) => row && typeof row === 'object')) {
      throw new BadRequestException('That file did not contain any readable student rows.');
    }

    const prepared = normalizeImportRows(rows, mapping);
    const context = await this.loadContext(schoolId);
    const seenStudentNumbers = new Set<string>();
    const seenAdmissionNumbers = new Set<string>();

    const explicit = new Map<string, string>();
    for (const [source, target] of Object.entries(mapping ?? {})) {
      if (target) explicit.set(normalizeKey(source), target);
    }
    const headers = Object.keys(rows[0] ?? {});
    const columns = headers.map((source) => ({
      source,
      field: explicit.get(normalizeKey(source)) ?? ALIAS_LOOKUP.get(normalizeKey(source)) ?? null,
    }));

    const result = prepared.map((values, index) =>
      this.validateRow(values, index, context, seenStudentNumbers, seenAdmissionNumbers),
    );

    return {
      academicYear: context.currentYear
        ? { id: context.currentYear.id, name: context.currentYear.name }
        : null,
      classes: context.classes.map((clazz) => ({ id: clazz.id, name: clazz.name, code: clazz.code })),
      years: context.years.map((year) => ({ id: year.id, name: year.name, isCurrent: year.isCurrent })),
      columns,
      rows: result,
      summary: {
        total: result.length,
        valid: result.filter((row) => row.errors.length === 0).length,
        invalid: result.filter((row) => row.errors.length > 0).length,
        duplicates: result.filter((row) =>
          row.errors.some(
            (error) =>
              error.toLowerCase().includes('already exists') ||
              error.toLowerCase().includes('appears more than once'),
          ),
        ).length,
      },
    };
  }

  /** Creates every valid row and reports the ones that could not be saved. */
  async import(schoolId: string, actorId: string, rows: StudentImportRow[], mapping?: Record<string, string>) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException('Add at least one student row to import.');
    }
    if (rows.length > MAX_ROWS) {
      throw new BadRequestException(`Import at most ${MAX_ROWS} students at a time.`);
    }

    const prepared = normalizeImportRows(rows, mapping);
    const context = await this.loadContext(schoolId);
    const seenStudentNumbers = new Set<string>();
    const seenAdmissionNumbers = new Set<string>();

    const created: Array<{ id: string; name: string; studentNumber: string; index: number }> = [];
    const failed: Array<{ index: number; message: string }> = [];

    for (let index = 0; index < prepared.length; index += 1) {
      const checked = this.validateRow(
        prepared[index],
        index,
        context,
        seenStudentNumbers,
        seenAdmissionNumbers,
      );

      if (checked.errors.length > 0) {
        failed.push({ index, message: checked.errors.join(' ') });
        continue;
      }

      try {
        const student = await this.createStudent(schoolId, checked.values, checked.resolved);
        created.push({
          id: student.id,
          name: `${student.firstName} ${student.lastName}`.trim(),
          studentNumber: student.studentNumber,
          index,
        });
        context.existingStudentNumbers.add(student.studentNumber);
        if (student.admissionNumber) {
          context.existingAdmissionNumbers.add(student.admissionNumber);
        }
      } catch (error: any) {
        this.logger.warn(`Student import row ${index + 1} failed: ${error?.message}`);
        failed.push({
          index,
          message:
            error?.code === 'P2002'
              ? 'A student with this student number or admission number already exists.'
              : error?.message || 'This row could not be saved.',
        });
      }
    }

    if (created.length > 0) {
      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'STUDENTS_IMPORTED',
        module: 'STUDENTS',
        metadata: {
          created: created.length,
          failed: failed.length,
          studentIds: created.slice(0, 50).map((student) => student.id),
        },
      });
    }

    return {
      created: created.length,
      failed: failed.length,
      skipped: failed.length,
      students: created,
      errors: failed,
    };
  }

  private async createStudent(
    schoolId: string,
    values: Record<string, string>,
    resolved: {
      academicYearId?: string;
      classId?: string;
      sectionId?: string;
      termId?: string;
    },
  ) {
    const studentNumber =
      values.studentNumber || (await this.settings.generateNextNumber(schoolId, 'STUDENT'));

    const dateOfBirth = parseDate(values.dateOfBirth);
    const admissionDate = parseDate(values.admissionDate) ?? new Date();

    const status = STATUS_VALUES.has(values.status as StudentStatus)
      ? (values.status as StudentStatus)
      : StudentStatus.ACTIVE;

    return this.prisma.$transaction(async (tx) => {
      const student = await tx.student.create({
        data: {
          schoolId,
          firstName: values.firstName,
          middleName: values.middleName || null,
          lastName: values.lastName,
          studentNumber,
          admissionNumber: values.admissionNumber || null,
          admissionDate,
          dateOfBirth: dateOfBirth as Date,
          gender: values.gender || null,
          photoUrl: this.normalizePhotoUrl(values.photoUrl),
          status,
        },
      });

      if (resolved.classId && resolved.academicYearId) {
        await tx.enrollment.create({
          data: {
            schoolId,
            studentId: student.id,
            academicYearId: resolved.academicYearId,
            termId: resolved.termId ?? null,
            classId: resolved.classId,
            sectionId: resolved.sectionId ?? null,
            status: EnrollmentStatus.ACTIVE,
          },
        });
      }

      const guardianName = this.guardianName(values);
      if (guardianName.firstName || values.guardianPhone || values.guardianEmail) {
        const guardian = await this.findOrCreateGuardian(tx, {
          firstName: guardianName.firstName,
          lastName: guardianName.lastName,
          phone: values.guardianPhone,
          email: values.guardianEmail,
          address: values.guardianAddress,
        });
        await tx.studentGuardian.create({
          data: {
            studentId: student.id,
            guardianId: guardian.id,
            relation: values.guardianRelation || 'Guardian',
            isPrimary: true,
          },
        });
      }

      return student;
    });
  }

  private async findOrCreateGuardian(
    tx: Prisma.TransactionClient,
    guardian: {
      firstName: string;
      lastName: string;
      phone?: string;
      email?: string;
      address?: string;
    },
  ) {
    const conditions: Prisma.GuardianWhereInput[] = [];
    const guardianPhone = normalizePhone(guardian.phone);
    if (!guardianPhone || !isValidPhone(guardianPhone)) {
      throw new Error('A valid guardian phone number is required.');
    }
    conditions.push({ phone: guardianPhone });
    if (guardian.email) conditions.push({ email: guardian.email.toLowerCase() });

    if (conditions.length > 0) {
      const existing = await tx.guardian.findFirst({ where: { OR: conditions } });
      if (existing) {
        // Fill in missing contact details rather than creating a near-duplicate.
        const updates: Prisma.GuardianUpdateInput = {};
        if (!existing.phone && guardianPhone) updates.phone = guardianPhone;
        if (!existing.email && guardian.email) updates.email = guardian.email.toLowerCase();
        if (!existing.address && guardian.address) updates.address = guardian.address;
        if (Object.keys(updates).length > 0) {
          return tx.guardian.update({ where: { id: existing.id }, data: updates });
        }
        return existing;
      }
    }

    try {
      return await tx.guardian.create({
        data: {
          firstName: guardian.firstName || 'Guardian',
          lastName: guardian.lastName || '',
          phone: guardianPhone,
          email: guardian.email ? guardian.email.toLowerCase() : null,
          address: guardian.address || null,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new Error('This guardian phone number is already registered to another guardian.');
      }
      throw error;
    }
  }

  private guardianName(values: Record<string, string>) {
    if (values.guardianFirstName || values.guardianLastName) {
      return {
        firstName: values.guardianFirstName || '',
        lastName: values.guardianLastName || '',
      };
    }
    const full = text(values.guardianName);
    if (!full) return { firstName: '', lastName: '' };
    const parts = full.split(/\s+/);
    return {
      firstName: parts[0] ?? '',
      lastName: parts.slice(1).join(' '),
    };
  }

  private validateRow(
    values: Record<string, string>,
    index: number,
    context: ImportContext,
    seenStudentNumbers: Set<string>,
    seenAdmissionNumbers: Set<string>,
  ) {
    const errors: string[] = [];
    const warnings: string[] = [];

    const firstName = text(values.firstName);
    const lastName = text(values.lastName);
    if (!firstName) errors.push('First name is required.');
    if (!lastName) errors.push('Last name is required.');

    const dateOfBirth = parseDate(values.dateOfBirth);
    if (!values.dateOfBirth) {
      errors.push('Date of birth is required (YYYY-MM-DD or DD/MM/YYYY).');
    } else if (!dateOfBirth) {
      errors.push('Date of birth is not a valid date.');
    } else if (dateOfBirth > new Date()) {
      errors.push('Date of birth cannot be in the future.');
    }

    if (values.admissionDate && !parseDate(values.admissionDate)) {
      errors.push('Admission date is not a valid date.');
    }

    let academicYearId: string | undefined;
    let classId: string | undefined;
    let sectionId: string | undefined;
    let termId: string | undefined;

    if (values.academicYearName) {
      const year = context.years.find(
        (candidate) =>
          candidate.name.toLowerCase() === values.academicYearName.toLowerCase() ||
          candidate.code.toLowerCase() === values.academicYearName.toLowerCase(),
      );
      if (!year) {
        errors.push(`Academic year "${values.academicYearName}" was not found.`);
      } else {
        academicYearId = year.id;
      }
    } else if (context.currentYear) {
      academicYearId = context.currentYear.id;
    }

    if (values.className || values.classCode) {
      const clazz = this.resolveClass(context, values.className, values.classCode);
      if (!clazz) {
        errors.push(
          `Class "${values.classCode || values.className}" was not found in this school.`,
        );
      } else {
        classId = clazz.id;
        if (!academicYearId) {
          errors.push('Create an academic year before importing students with a class.');
        }

        if (values.sectionName) {
          const section = context.sections.find(
            (candidate) =>
              candidate.classId === clazz.id &&
              (candidate.name.toLowerCase() === values.sectionName.toLowerCase() ||
                candidate.code.toLowerCase() === values.sectionName.toLowerCase()),
          );
          if (!section) {
            warnings.push(
              `Section "${values.sectionName}" was not found in ${clazz.name}; the student will be enrolled without a section.`,
            );
          } else {
            sectionId = section.id;
          }
        }
      }
    } else if (values.sectionName) {
      errors.push('Choose a class before choosing a section.');
    }

    if (values.termName) {
      if (!academicYearId) {
        warnings.push(`Term "${values.termName}" was ignored because no academic year was resolved.`);
      } else {
        const term = context.terms.find(
          (candidate) =>
            candidate.academicYearId === academicYearId &&
            candidate.name.toLowerCase() === values.termName.toLowerCase(),
        );
        if (!term) {
          warnings.push(`Term "${values.termName}" was not found; the student will be enrolled without a term.`);
        } else {
          termId = term.id;
        }
      }
    }

    const studentNumber = text(values.studentNumber);
    if (studentNumber) {
      if (context.existingStudentNumbers.has(studentNumber)) {
        errors.push(`A student with student number "${studentNumber}" already exists.`);
      } else if (seenStudentNumbers.has(studentNumber)) {
        errors.push(`Student number "${studentNumber}" appears more than once in this file.`);
      } else {
        seenStudentNumbers.add(studentNumber);
      }
    }

    const admissionNumber = text(values.admissionNumber);
    if (admissionNumber) {
      if (context.existingAdmissionNumbers.has(admissionNumber)) {
        errors.push(`A student with admission number "${admissionNumber}" already exists.`);
      } else if (seenAdmissionNumbers.has(admissionNumber)) {
        errors.push(`Admission number "${admissionNumber}" appears more than once in this file.`);
      } else {
        seenAdmissionNumbers.add(admissionNumber);
      }
    }

    if (values.status && !STATUS_VALUES.has(values.status.toUpperCase() as StudentStatus)) {
      warnings.push(`Status "${values.status}" is not recognised; the student will be active.`);
    }

    const rawPhotoUrl = text(values.photoUrl);
    if (rawPhotoUrl && !this.normalizePhotoUrl(rawPhotoUrl)) {
      warnings.push(
        'Photo URL was ignored: use an http(s) image link or an uploaded data:image URL.',
      );
    }

    const hasGuardian =
      Boolean(text(values.guardianFirstName)) ||
      Boolean(text(values.guardianLastName)) ||
      Boolean(text(values.guardianName)) ||
      Boolean(text(values.guardianEmail)) ||
      Boolean(text(values.guardianPhone));
    if (hasGuardian) {
      if (!text(values.guardianPhone)) {
        errors.push('Guardian phone number is required.');
      } else if (!isValidPhone(values.guardianPhone)) {
        errors.push('Guardian phone number is not valid. Use a phone number with 7 to 15 digits.');
      }
    }

    const normalizedValues: Record<string, string> = {
      firstName,
      middleName: text(values.middleName),
      lastName,
      dateOfBirth: toIsoDate(dateOfBirth),
      admissionDate: toIsoDate(parseDate(values.admissionDate) ?? new Date()),
      gender: normalizeGender(values.gender),
      photoUrl: this.normalizePhotoUrl(values.photoUrl) || '',
      studentNumber,
      admissionNumber,
      status: STATUS_VALUES.has(values.status?.toUpperCase() as StudentStatus)
        ? values.status.toUpperCase()
        : StudentStatus.ACTIVE,
      className:
        values.classCode ||
        values.className ||
        '',
      sectionName: values.sectionName || '',
      // Preserved so a re-validated / edited preview row keeps its year and term
      // instead of silently falling back to the school's current year.
      academicYearName: text(values.academicYearName),
      termName: text(values.termName),
      guardianFirstName: text(values.guardianFirstName),
      guardianLastName: text(values.guardianLastName),
      guardianName: text(values.guardianName),
      guardianPhone: text(values.guardianPhone),
      guardianEmail: text(values.guardianEmail),
      guardianRelation: text(values.guardianRelation),
      guardianAddress: text(values.guardianAddress),
    };

    if (!values.dateOfBirth) {
      // Keep the preview honest: the row cannot be saved until a date is added.
      normalizedValues.dateOfBirth = '';
    }

    return {
      index,
      values: normalizedValues,
      errors,
      warnings,
      resolved: { academicYearId, classId, sectionId, termId },
    };
  }

  private normalizePhotoUrl(value: unknown): string | null {
    const raw = text(value);
    if (!raw) return null;
    // Inline base64 images are not stored in the database; photos must be
    // uploaded to object storage and referenced by asset id.
    if (/^https?:\/\//i.test(raw)) {
      return raw.length <= 2_000_000 ? raw : null;
    }
    return null;
  }

  private resolveClass(
    context: ImportContext,
    className?: string,
    classCode?: string,
  ) {
    const byCode = classCode?.trim().toLowerCase();
    const byName = className?.trim().toLowerCase();
    return (
      (byCode
        ? context.classes.find(
            (candidate) =>
              candidate.code.toLowerCase() === byCode && candidate.isActive,
          )
        : undefined) ??
      (byName
        ? context.classes.find(
            (candidate) =>
              (candidate.name.toLowerCase() === byName ||
                candidate.code.toLowerCase() === byName) &&
              candidate.isActive,
          )
        : undefined)
    );
  }

  private async loadContext(schoolId: string): Promise<ImportContext> {
    const [years, classes, sections, terms, students] = await Promise.all([
      this.prisma.academicYear.findMany({
        where: { schoolId },
        select: { id: true, name: true, code: true, isCurrent: true, status: true },
        orderBy: [{ isCurrent: 'desc' }, { startDate: 'desc' }],
      }),
      this.prisma.class.findMany({
        where: { schoolId, isActive: true },
        select: { id: true, name: true, code: true, isActive: true },
        orderBy: [{ level: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.section.findMany({
        where: { class: { schoolId } },
        select: { id: true, classId: true, name: true, code: true },
      }),
      this.prisma.term.findMany({
        where: { academicYear: { schoolId } },
        select: { id: true, academicYearId: true, name: true },
      }),
      this.prisma.student.findMany({
        where: { schoolId },
        select: { studentNumber: true, admissionNumber: true },
      }),
    ]);

    const existingStudentNumbers = new Set<string>();
    const existingAdmissionNumbers = new Set<string>();
    for (const student of students) {
      if (student.studentNumber) existingStudentNumbers.add(student.studentNumber);
      if (student.admissionNumber) existingAdmissionNumbers.add(student.admissionNumber);
    }

    return {
      years,
      classes,
      sections,
      terms,
      existingStudentNumbers,
      existingAdmissionNumbers,
      currentYear:
        years.find((year) => year.isCurrent) ??
        years.find((year) => year.status === 'ACTIVE') ??
        years[0],
    };
  }
}
