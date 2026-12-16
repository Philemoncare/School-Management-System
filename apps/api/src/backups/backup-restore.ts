import { Prisma } from '@prisma/client';

interface DmmfField {
  name: string;
  kind: 'scalar' | 'object' | 'enum';
  isList: boolean;
  isRequired: boolean;
  type: string;
  relationName?: string;
  relationFromFields?: string[];
  relationToFields?: string[];
}

interface DmmfModel {
  name: string;
  fields: DmmfField[];
}

const MODELS: DmmfModel[] = ((Prisma as any)?.dmmf?.datamodel?.models || []) as DmmfModel[];

const MODEL_BY_NAME = new Map(MODELS.map((model) => [model.name, model]));

export function lowerFirst(value: string) {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

/** Models that are global/auth-critical and must never be bulk-deleted during restore. */
export const GLOBAL_UPSERT_ONLY = new Set([
  'User',
  'Role',
  'Permission',
  'RolePermission',
  'UserRole',
  'UserPreference',
  'School',
  'SchoolBackup',
  'PlatformBackup',
  'ReportShare',
]);

export function modelHasSchoolId(modelName: string) {
  const model = MODEL_BY_NAME.get(modelName);
  return Boolean(model?.fields.some((field) => field.name === 'schoolId' && field.kind === 'scalar'));
}

/**
 * Topologically sort models so that referenced (parent) models come before
 * models that hold the foreign key (children). Falls back to appending any
 * remaining models (e.g. self-referential or cyclic relations) in schema order.
 */
export function dependencyOrderedModels(modelNames: string[]): string[] {
  const relevant = new Set(modelNames.filter((name) => MODEL_BY_NAME.has(name)));
  const edges = new Map<string, Set<string>>();
  for (const name of relevant) {
    const model = MODEL_BY_NAME.get(name)!;
    const deps = new Set<string>();
    for (const field of model.fields) {
      if (field.kind !== 'object') continue;
      if (!field.relationFromFields || field.relationFromFields.length === 0) continue;
      if (!relevant.has(field.type)) continue;
      if (field.type === name) continue;
      deps.add(field.type);
    }
    edges.set(name, deps);
  }

  const sorted: string[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();

  function visit(name: string) {
    if (visited.has(name)) return;
    if (visiting.has(name)) return;
    visiting.add(name);
    for (const dep of edges.get(name) || []) visit(dep);
    visiting.delete(name);
    visited.add(name);
    sorted.push(name);
  }

  for (const name of relevant) visit(name);
  for (const name of relevant) {
    if (!visited.has(name)) sorted.push(name);
  }
  return sorted;
}

function coerceValue(field: DmmfField, value: any): any {
  if (value === null || value === undefined) return value;
  if (field.kind === 'object') return undefined;
  if (typeof value === 'string' && value === '[REDACTED]') return undefined;
  if (field.type === 'DateTime' && typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  if (field.type === 'Decimal' && (typeof value === 'string' || typeof value === 'number')) {
    try {
      return new Prisma.Decimal(value);
    } catch {
      return undefined;
    }
  }
  if (field.type === 'BigInt' && (typeof value === 'string' || typeof value === 'number')) {
    try {
      return BigInt(value);
    } catch {
      return undefined;
    }
  }
  if (field.type === 'Int' && typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  if (field.type === 'Float' && typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  if (field.type === 'Boolean' && typeof value === 'string') {
    if (value === 'true') return true;
    if (value === 'false') return false;
  }
  return value;
}

/** Build a Prisma-compatible create/update payload from a redacted backup row. */
export function coerceRow(modelName: string, row: Record<string, any>): Record<string, any> {
  const model = MODEL_BY_NAME.get(modelName);
  if (!model) return {};
  const data: Record<string, any> = {};
  for (const field of model.fields) {
    if (field.kind === 'object') continue;
    if (!(field.name in row)) continue;
    const coerced = coerceValue(field, row[field.name]);
    if (coerced === undefined) continue;
    data[field.name] = coerced;
  }
  return data;
}

export function uniqueWhereFor(modelName: string, row: Record<string, any>): Record<string, any> | null {
  const model = MODEL_BY_NAME.get(modelName);
  if (!model) return null;
  if ('id' in row && row.id) return { id: row.id };
  return null;
}
