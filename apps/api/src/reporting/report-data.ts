import { BadRequestException } from '@nestjs/common';
import {
  datasetDelegateForModel,
  isAllowedDatasetModel,
  isDatasetFieldCodeSafe,
  isDatasetFieldValidForModel,
  isSensitiveReportKey,
  validateReportParameters,
} from './report-utils';

export {
  isAllowedDatasetModel,
  isDatasetFieldCodeSafe,
  isDatasetFieldValidForModel,
};

export interface ReportColumn {
  key: string;
  label: string;
}

export interface ProjectedReportData {
  columns: ReportColumn[];
  rows: Array<Record<string, any>>;
}

const MAX_EXPORT_ROWS = 5000;

const isSensitiveKey = isSensitiveReportKey;

function serialiseCell(value: any): any {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value?.toNumber === 'function') {
    const numeric = Number(value.toString());
    return Number.isFinite(numeric) ? numeric : String(value);
  }
  if (Array.isArray(value)) {
    const redacted = value.slice(0, 25).map((item) =>
      item && typeof item === 'object' ? redactObject(item, 0) : item,
    );
    try {
      return JSON.stringify(redacted).slice(0, 1500);
    } catch {
      return '';
    }
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(redactObject(value, 0)).slice(0, 1500);
    } catch {
      return '';
    }
  }
  return String(value);
}

function redactObject(value: Record<string, any>, depth: number): Record<string, any> {
  const out: Record<string, any> = {};
  if (!value || typeof value !== 'object') return out;
  for (const [key, entry] of Object.entries(value)) {
    if (isSensitiveKey(key)) continue;
    if (entry === undefined) continue;
    if (entry instanceof Date) out[key] = entry.toISOString();
    else if (entry === null || typeof entry !== 'object') out[key] = entry;
    else if (Array.isArray(entry) && depth >= 1) out[key] = `[${entry.length} item(s)]`;
    else if (depth < 2) out[key] = Array.isArray(entry) ? entry.slice(0, 5) : redactObject(entry, depth + 1);
    else out[key] = serialiseCell(entry);
  }
  return out;
}

function flattenRow(row: Record<string, any>, prefix = '', depth = 0, out: Record<string, any> = {}) {
  if (!row || typeof row !== 'object') return out;
  for (const [key, value] of Object.entries(row)) {
    if (isSensitiveKey(key)) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (value === null || value === undefined) {
      out[path] = null;
      continue;
    }
    if (value instanceof Date || typeof value !== 'object' || typeof value?.toNumber === 'function') {
      out[path] = serialiseCell(value);
      continue;
    }
    if (Array.isArray(value)) {
      out[path] = serialiseCell(value);
      continue;
    }
    if (depth < 2) {
      flattenRow(value, path, depth + 1, out);
    } else {
      out[path] = serialiseCell(value);
    }
  }
  return out;
}

function humaniseColumnLabel(key: string): string {
  return String(key || '')
    .split('.')
    .map((part) =>
      part
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .replace(/^\w/, (c) => c.toUpperCase()),
    )
    .join(' / ');
}

/**
 * Turns raw Prisma rows into an export-safe table, dropping credentials,
 * tokens, snapshots and other internal/sensitive fields even if a future
 * query includes them accidentally.
 */
export function projectReportData(
  data: any[],
  config?: any,
  options: { datasetFields?: Array<{ code?: string; isSensitive?: boolean }> } = {},
): ProjectedReportData {
  const source = Array.isArray(data) ? data.slice(0, MAX_EXPORT_ROWS) : [];
  const flatRows = source.map((row) =>
    row && typeof row === 'object' ? flattenRow(row) : { value: serialiseCell(row) },
  );

  const sensitiveDatasetCodes = new Set(
    (options.datasetFields || [])
      .filter((field) => field?.isSensitive)
      .map((field) => String(field.code || '').trim())
      .filter(Boolean),
  );
  const isSensitiveDatasetPath = (key: string) => {
    const leaf = String(key || '').split('.').pop() || key;
    return sensitiveDatasetCodes.has(key) || sensitiveDatasetCodes.has(leaf);
  };

  const requested = Array.isArray(config?.columns)
    ? config.columns
        .map((column: any) => (typeof column === 'string' ? column : column?.key || column?.code))
        .filter((key: any): key is string => typeof key === 'string' && key.trim().length > 0)
    : [];

  const discovered = new Set<string>();
  for (const row of flatRows) {
    for (const key of Object.keys(row)) {
      if (isSensitiveDatasetPath(key) || isSensitiveKey(key)) continue;
      discovered.add(key);
    }
  }

  let columnKeys: string[];
  if (requested.length) {
    const allowedRequested = requested.filter(
      (key) =>
        !isSensitiveDatasetPath(key) &&
        !isSensitiveKey(key) &&
        (discovered.has(key) || source.length === 0),
    );
    columnKeys = allowedRequested.length ? allowedRequested : [...discovered];
  } else {
    columnKeys = [...discovered];
  }
  columnKeys = columnKeys.slice(0, 80);

  const rows = flatRows.map((row) => {
    const projected: Record<string, any> = {};
    for (const key of columnKeys) projected[key] = row[key] ?? null;
    return projected;
  });

  return {
    columns: columnKeys.map((key) => ({ key, label: humaniseColumnLabel(key) })),
    rows,
  };
}

function parsePositiveInt(value: any, fallback: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), max);
}

/**
 * Fetches authoritative rows for a report execution. The tenant `schoolId`
 * is always applied last and parameter allowlists are re-validated here so a
 * tampered queue payload cannot escape tenant isolation.
 */
export async function fetchReportData(prisma: any, execution: any): Promise<any[]> {
  const { reportDefinition, parameters, reportVersion } = execution;
  const schoolId = String(execution.schoolId || '');
  if (!schoolId) throw new BadRequestException('Report execution is missing its school scope.');
  if (!reportDefinition) throw new BadRequestException('Report definition not found.');

  const config = (reportVersion?.config || {}) as any;
  const safeParameters = validateReportParameters(parameters, {
    category: reportDefinition.category,
    dataset: reportDefinition.dataset,
  });
  const scopedWhere = { ...safeParameters, schoolId };

  switch (reportDefinition.category) {
    case 'STUDENTS':
      return prisma.student.findMany({
        where: scopedWhere,
        include: {
          user: { select: { firstName: true, lastName: true, email: true, phone: true } },
          enrollments: {
            where: { status: 'ACTIVE' },
            include: { class: true, section: true },
            take: 1,
          },
          guardians: { include: { guardian: true } },
        },
        orderBy: { lastName: 'asc' },
        take: 5000,
      });

    case 'FINANCE':
      return prisma.invoice.findMany({
        where: scopedWhere,
        include: {
          student: { select: { firstName: true, lastName: true, studentNumber: true } },
          items: { include: { feeCategory: true } },
          allocations: { include: { payment: true } },
        },
        orderBy: { issueDate: 'desc' },
        take: 5000,
      });

    case 'ATTENDANCE':
      return prisma.studentAttendance.findMany({
        where: scopedWhere,
        include: {
          student: { select: { firstName: true, lastName: true, studentNumber: true } },
          session: { include: { class: true, subject: true } },
        },
        orderBy: { session: { date: 'desc' } },
        take: 5000,
      });

    case 'RESULTS':
    case 'ACADEMIC':
      return prisma.subjectResult.findMany({
        where: scopedWhere,
        include: {
          student: { select: { firstName: true, lastName: true, studentNumber: true } },
          subject: true,
          class: true,
          term: true,
        },
        orderBy: [{ classId: 'asc' }, { studentId: 'asc' }],
        take: 5000,
      });

    case 'ADMISSIONS':
      return prisma.admissionApplication.findMany({
        where: scopedWhere,
        include: {
          campaign: true,
          class: true,
          academicYear: true,
          documents: true,
        },
        orderBy: { submissionDate: 'desc' },
        take: 5000,
      });

    case 'HR':
    case 'STAFF':
      return prisma.staff.findMany({
        where: scopedWhere,
        include: {
          department: true,
          position: true,
          employmentRecords: { where: { status: 'ACTIVE' }, take: 1 },
          user: { select: { email: true, phone: true } },
        },
        take: 5000,
      });

    case 'LIBRARY':
      return prisma.libraryLoan.findMany({
        where: scopedWhere,
        include: {
          bookCopy: { include: { book: { include: { category: true } } } },
          membership: { include: { user: { select: { firstName: true, lastName: true } } } },
        },
        orderBy: { dueDate: 'asc' },
        take: 5000,
      });

    case 'TRANSPORT':
      return prisma.transportAssignment.findMany({
        where: scopedWhere,
        include: {
          student: { select: { firstName: true, lastName: true } },
          route: { include: { stops: true } },
          pickupStop: true,
          dropoffStop: true,
        },
        take: 5000,
      });

    case 'COMMUNICATION':
      return prisma.notification.findMany({
        where: scopedWhere,
        include: {
          user: { select: { firstName: true, lastName: true } },
          deliveries: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      });

    case 'SUBSCRIPTIONS':
    case 'PLATFORM':
      return prisma.schoolSubscription.findMany({
        where: scopedWhere,
        include: { plan: true, pricing: true, invoices: true },
      });

    default:
      if (reportDefinition.dataset) {
        return fetchDatasetData(prisma, reportDefinition.dataset, schoolId, safeParameters, config);
      }
      return [];
  }
}

async function fetchDatasetData(
  prisma: any,
  dataset: any,
  schoolId: string,
  safeParameters: Record<string, any>,
  config: any,
) {
  const modelName = String(dataset.baseModel || '').trim();
  const delegateKey = datasetDelegateForModel(modelName);
  if (!delegateKey) {
    throw new BadRequestException('This report dataset model is not available.');
  }
  const prismaModel = prisma?.[delegateKey];
  if (!prismaModel || typeof prismaModel.findMany !== 'function') {
    throw new BadRequestException(`Model ${modelName} is not available.`);
  }

  const definedFields = (dataset.fields || [])
    .map((field: any) => ({
      code: String(field?.code || '').trim(),
      isSensitive: Boolean(field?.isSensitive),
    }))
    .filter((field: any) => field.code && !field.isSensitive && isDatasetFieldValidForModel(modelName, field.code));
  if (!definedFields.length) {
    throw new BadRequestException(
      'This report dataset has no exportable fields configured. Add non-sensitive fields before running it.',
    );
  }
  const allowedCodes = new Set(definedFields.map((field: any) => field.code));

  const requestedColumns = Array.isArray(config?.columns)
    ? config.columns
        .map((column: any) => (typeof column === 'string' ? column : column?.code || column?.key))
        .filter((code: any): code is string => typeof code === 'string')
    : [];
  const selected = (requestedColumns.length ? requestedColumns : definedFields.map((f: any) => f.code)).filter(
    (code, index, list) => allowedCodes.has(code) && list.indexOf(code) === index,
  );
  if (!selected.length) {
    throw new BadRequestException('No permitted dataset columns were selected for this report.');
  }

  const select = selected.reduce((acc: Record<string, boolean>, code) => {
    acc[code] = true;
    return acc;
  }, {});

  const sortBy =
    typeof config?.sortBy === 'string' && allowedCodes.has(config.sortBy) ? config.sortBy : undefined;
  const sortOrder = String(config?.sortOrder || '').toLowerCase() === 'desc' ? 'desc' : 'asc';

  return prismaModel.findMany({
    where: { ...safeParameters, schoolId },
    select,
    orderBy: sortBy ? { [sortBy]: sortOrder } : undefined,
    take: parsePositiveInt(config?.limit, 1000, MAX_EXPORT_ROWS),
  });
}
