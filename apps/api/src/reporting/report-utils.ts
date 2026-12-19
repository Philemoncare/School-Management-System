import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Models that a custom report dataset may read. Every model listed here has a
 * `schoolId` column so the data loader can always add tenant scoping to the
 * query. Models without `schoolId` (Guardian, Section, Term, etc.) must be
 * reached through a school-scoped relation instead of exposed directly.
 */
export const DATASET_MODEL_DELEGATES: Record<string, string> = {
  Student: 'student',
  Staff: 'staff',
  Teacher: 'teacher',
  Enrollment: 'enrollment',
  Invoice: 'invoice',
  Payment: 'payment',
  StudentAttendance: 'studentAttendance',
  AttendanceSession: 'attendanceSession',
  SubjectResult: 'subjectResult',
  OverallResult: 'overallResult',
  Assessment: 'assessment',
  StudentAssessmentScore: 'studentAssessmentScore',
  AdmissionApplication: 'admissionApplication',
  AdmissionCampaign: 'admissionCampaign',
  LibraryLoan: 'libraryLoan',
  LibraryMembership: 'libraryMembership',
  TransportAssignment: 'transportAssignment',
  Notification: 'notification',
  SchoolSubscription: 'schoolSubscription',
  FeeCategory: 'feeCategory',
  Class: 'class',
  Subject: 'subject',
  Department: 'department',
  Position: 'position',
  AcademicYear: 'academicYear',
};

export function datasetDelegateForModel(modelName: string): string | null {
  const key = String(modelName || '').trim();
  return Object.prototype.hasOwnProperty.call(DATASET_MODEL_DELEGATES, key)
    ? DATASET_MODEL_DELEGATES[key]
    : null;
}

export function isAllowedDatasetModel(modelName: string): boolean {
  return Boolean(datasetDelegateForModel(modelName));
}

const SENSITIVE_KEY_PATTERN =
  /password|passwd|passwordhash|hash|token|secret|api[-_]?key|private[-_]?key|credential|rawbody|providerresponse|metadata|snapshot|signatureurl|stampurl|backgroundimage|logo|photourl/i;

export function isSensitiveReportKey(key: string): boolean {
  const name = String(key || '').split('.').pop() || key;
  return (
    [
      'schoolId',
      'school_id',
      'createdBy',
      'updatedBy',
      'deletedAt',
      'passwordHash',
      'apiToken',
    ].includes(key) ||
    ['schoolId', 'school_id', 'createdBy', 'updatedBy', 'deletedAt', 'passwordHash', 'apiToken'].includes(name) ||
    SENSITIVE_KEY_PATTERN.test(name)
  );
}

export function isDatasetFieldCodeSafe(code: string): boolean {
  const value = String(code || '').trim();
  return Boolean(value) && !isSensitiveReportKey(value) && !value.startsWith('$') && !value.startsWith('__');
}

/**
 * Dataset columns must be scalar/enum columns that actually exist on the
 * configured base model. This blocks relation names (which would select every
 * scalar field of a related record) and arbitrary/unknown column codes.
 */
export function isDatasetFieldValidForModel(modelName: string, code: string): boolean {
  if (!isDatasetFieldCodeSafe(code)) return false;
  const name = String(modelName || '').trim();
  if (!datasetDelegateForModel(name)) return false;
  const models = (Prisma as any)?.dmmf?.datamodel?.models as Array<{ name: string; fields: any[] }> | undefined;
  const model = models?.find((entry) => entry.name === name);
  if (!model) return false;
  const field = model.fields.find((entry) => entry.name === code);
  return Boolean(field && (field.kind === 'scalar' || field.kind === 'enum'));
}
const RELATION_FIELDS: Record<string, string[]> = {
  session: ['date', 'academicYearId', 'termId', 'classId', 'sectionId', 'subjectId', 'sessionType', 'status'],
  enrollments: ['classId', 'sectionId', 'academicYearId', 'termId', 'status', 'isActive'],
  invoice: ['academicYearId', 'termId', 'classId', 'sectionId', 'studentId', 'status', 'issueDate', 'dueDate'],
  student: ['status', 'gender', 'studentNumber'],
  term: ['name', 'sequence', 'status', 'startDate', 'endDate'],
  academicYear: ['isCurrent', 'startDate', 'endDate', 'status'],
  class: ['name', 'code', 'isActive'],
  section: ['name', 'classId'],
  subject: ['name', 'code', 'isActive'],
};

export const CATEGORY_PARAMETER_FIELDS: Record<string, string[]> = {
  STUDENTS: [
    'status',
    'gender',
    'studentNumber',
    'admissionNumber',
    'admissionDate',
    'dateOfBirth',
    'contactPhone',
    'contactEmail',
    'address',
    'createdAt',
    'updatedAt',
    'enrollments',
  ],
  FINANCE: [
    'status',
    'studentId',
    'academicYearId',
    'termId',
    'classId',
    'sectionId',
    'subjectId',
    'invoiceNumber',
    'issueDate',
    'dueDate',
    'currency',
    'createdAt',
  ],
  ATTENDANCE: [
    'status',
    'studentId',
    'attendanceSessionId',
    'enrollmentId',
    'session',
    'createdAt',
    'updatedAt',
  ],
  RESULTS: [
    'status',
    'academicYearId',
    'termId',
    'classId',
    'sectionId',
    'subjectId',
    'studentId',
    'enrollmentId',
    'grade',
    'percentage',
    'calculatedAt',
    'publishedAt',
    'createdAt',
  ],
  ACADEMIC: [
    'status',
    'academicYearId',
    'termId',
    'classId',
    'sectionId',
    'subjectId',
    'studentId',
    'enrollmentId',
    'grade',
    'percentage',
    'calculatedAt',
    'publishedAt',
  ],
  ADMISSIONS: [
    'status',
    'campaignId',
    'classId',
    'academicYearId',
    'studentId',
    'gender',
    'submissionDate',
    'createdAt',
    'updatedAt',
  ],
  HR: [
    'status',
    'departmentId',
    'positionId',
    'employeeId',
    'designation',
    'gender',
    'employmentType',
    'appointmentDate',
    'commencementDate',
    'contractEndDate',
    'createdAt',
  ],
  STAFF: [
    'status',
    'departmentId',
    'positionId',
    'employeeId',
    'designation',
    'gender',
    'employmentType',
    'appointmentDate',
    'createdAt',
  ],
  LIBRARY: [
    'status',
    'membershipId',
    'bookCopyId',
    'loanDate',
    'dueDate',
    'returnDate',
    'createdAt',
  ],
  TRANSPORT: [
    'status',
    'studentId',
    'routeId',
    'pickupStopId',
    'dropoffStopId',
    'vehicleId',
    'effectiveDate',
    'endDate',
    'createdAt',
  ],
  COMMUNICATION: [
    'status',
    'userId',
    'notificationType',
    'priority',
    'templateId',
    'communicationId',
    'createdAt',
  ],
  SUBSCRIPTIONS: ['status', 'planId', 'pricingId', 'startDate', 'currentPeriodEnd'],
  PLATFORM: ['status', 'planId', 'pricingId', 'startDate', 'currentPeriodEnd'],
};

const ALLOWED_OPERATORS = new Set([
  'equals',
  'not',
  'in',
  'notIn',
  'lt',
  'lte',
  'gt',
  'gte',
  'contains',
  'startsWith',
  'endsWith',
  'mode',
  'is',
  'isNot',
]);

const BLOCKED_KEYS = new Set([
  'schoolId',
  'school_id',
  '__proto__',
  'constructor',
  'prototype',
  'password',
  'passwordHash',
  'apiToken',
  'token',
  'secret',
]);

function isPlainObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
}

function sanitizePrimitive(value: unknown, fieldName: string): string | number | boolean | null {
  if (value === null) return null;
  if (typeof value === 'string') {
    if (value.length > 500) {
      throw new BadRequestException(`Filter value for "${fieldName}" is too long.`);
    }
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new BadRequestException(`Filter value for "${fieldName}" must be a finite number.`);
    }
    return value;
  }
  if (typeof value === 'boolean') return value;
  throw new BadRequestException(`Filter value for "${fieldName}" has an unsupported type.`);
}

function sanitizeScalarFilter(value: unknown, fieldName: string): any {
  if (Array.isArray(value)) {
    if (value.length > 100) {
      throw new BadRequestException(`Filter list for "${fieldName}" contains too many values.`);
    }
    return { in: value.map((item) => sanitizePrimitive(item, fieldName)) };
  }
  if (isPlainObject(value)) {
    const out: Record<string, any> = {};
    for (const [operator, operand] of Object.entries(value)) {
      if (!ALLOWED_OPERATORS.has(operator)) {
        throw new BadRequestException(`Unsupported filter operator "${operator}" for "${fieldName}".`);
      }
      if (operator === 'mode') {
        if (operand !== 'default' && operand !== 'insensitive') {
          throw new BadRequestException(`Unsupported filter mode for "${fieldName}".`);
        }
        out.mode = operand;
      } else if (operator === 'in' || operator === 'notIn') {
        if (!Array.isArray(operand) || operand.length > 100) {
          throw new BadRequestException(`Filter "${operator}" for "${fieldName}" must be a short list.`);
        }
        out[operator] = operand.map((item) => sanitizePrimitive(item, fieldName));
      } else {
        out[operator] = sanitizePrimitive(operand, fieldName);
      }
    }
    return out;
  }
  return sanitizePrimitive(value, fieldName);
}

function sanitizeWhereObject(
  value: unknown,
  allowedFields: string[],
  pathLabel: string,
  depth = 0,
): Record<string, any> {
  if (!isPlainObject(value)) {
    throw new BadRequestException(`Filter "${pathLabel}" must be an object.`);
  }
  if (depth > 3) {
    throw new BadRequestException(`Filter "${pathLabel}" is nested too deeply.`);
  }
  const allowed = new Set(allowedFields);
  const out: Record<string, any> = {};
  for (const [key, operand] of Object.entries(value)) {
    if (
      BLOCKED_KEYS.has(key) ||
      key.startsWith('$') ||
      key.startsWith('__') ||
      key.includes('.')
    ) {
      throw new BadRequestException(`Unsupported report filter: ${key}`);
    }
    if (key === 'AND' || key === 'OR' || key === 'NOT') {
      const items = Array.isArray(operand) ? operand : [operand];
      if (!items.length || items.length > 20) {
        throw new BadRequestException(`Filter "${key}" must contain between 1 and 20 conditions.`);
      }
      out[key] = items.map((item) =>
        sanitizeWhereObject(item, allowedFields, pathLabel, depth + 1),
      );
      continue;
    }
    if (!allowed.has(key)) {
      throw new BadRequestException(`Unsupported report filter: ${key}`);
    }
    const relationFields = depth === 0 ? RELATION_FIELDS[key] : undefined;
    if (relationFields) {
      if (!isPlainObject(operand)) {
        throw new BadRequestException(`Filter "${key}" must be an object.`);
      }
      const relationOps = ['some', 'none', 'every', 'is', 'isNot'];
      const keys = Object.keys(operand);
      if (keys.some((relKey) => relationOps.includes(relKey))) {
        const relationOperand: Record<string, any> = {};
        for (const [relOp, relValue] of Object.entries(operand)) {
          if (!relationOps.includes(relOp)) {
            throw new BadRequestException(`Unsupported relation operator "${relOp}" for "${key}".`);
          }
          if (relValue === null) {
            if (relOp !== 'is' && relOp !== 'isNot') {
              throw new BadRequestException(`Relation operator "${relOp}" for "${key}" cannot be null.`);
            }
            relationOperand[relOp] = null;
          } else {
            relationOperand[relOp] = sanitizeWhereObject(relValue, relationFields, key, depth + 1);
          }
        }
        out[key] = relationOperand;
      } else {
        out[key] = sanitizeWhereObject(operand, relationFields, key, depth + 1);
      }
      continue;
    }
    out[key] = sanitizeScalarFilter(operand, key);
  }
  return out;
}

function datasetAllowlistFilter(
  dataset: {
    baseModel?: string | null;
    fields?: Array<{ code?: string | null; isSensitive?: boolean | null }>;
  } | null | undefined,
  category?: string | null,
): string[] {
  if (!dataset?.fields?.length) return [];
  const model = String(dataset.baseModel || '').trim();
  const allowed: string[] = [];
  for (const field of dataset.fields) {
    const code = String(field?.code || '').trim();
    if (!code || field?.isSensitive || BLOCKED_KEYS.has(code)) continue;
    if (model) {
      if (!isDatasetFieldValidForModel(model, code)) continue;
    } else if (category && !isDatasetFieldCodeSafe(code)) {
      continue;
    }
    allowed.push(code);
  }
  return allowed;
}

export function allowedReportParameterFields(opts: {
  category?: string | null;
  dataset?: {
    baseModel?: string | null;
    fields?: Array<{ code?: string | null; isSensitive?: boolean | null }>;
  } | null;
}): string[] {
  const fields = new Set<string>();
  if (opts.category && CATEGORY_PARAMETER_FIELDS[opts.category]) {
    for (const field of CATEGORY_PARAMETER_FIELDS[opts.category]) fields.add(field);
  }
  for (const code of datasetAllowlistFilter(opts.dataset, opts.category)) {
    fields.add(code);
  }
  return [...fields];
}

/**
 * Validates caller supplied report filters against the category/dataset
 * allowlist and returns a serialisable sanitized copy. Unknown keys throw
 * instead of being silently ignored so callers get a clear error.
 */
export function validateReportParameters(
  raw: unknown,
  opts: {
    category?: string | null;
    dataset?: {
      baseModel?: string | null;
      fields?: Array<{ code?: string | null; isSensitive?: boolean | null }>;
    } | null;
  },
): Record<string, any> {
  if (raw === undefined || raw === null) return {};
  if (!isPlainObject(raw)) {
    throw new BadRequestException('Report parameters must be an object.');
  }
  const allowed = allowedReportParameterFields(opts);
  if (!allowed.length && Object.keys(raw).length > 0) {
    throw new BadRequestException('This report does not accept filters.');
  }
  return sanitizeWhereObject(raw, allowed, 'parameters');
}
