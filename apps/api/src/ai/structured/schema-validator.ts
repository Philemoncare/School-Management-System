/**
 * Minimal, dependency-free validator for the restricted JSON-Schema dialect
 * used by AI output contracts (default-prompts.ts and ai_prompt_templates).
 * Supported keywords: type (single or list, "integer" distinguished from
 * "number"), required, properties, items, enum, minLength/maxLength,
 * minimum/maximum, minItems/maxItems, nullable. Unknown keywords are ignored
 * (forward-compatible with richer schemas authored later); additional object
 * properties are allowed but reported nowhere, so services must pick fields
 * explicitly.
 */

export interface SchemaValidationResult {
  valid: boolean;
  errors: string[];
}

const MAX_ERRORS = 20;

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value; // string | boolean | object | undefined | function
}

function typeMatches(value: unknown, expected: string): boolean {
  const actual = typeOf(value);
  if (expected === 'number') return actual === 'number' || actual === 'integer';
  return actual === expected;
}

function check(value: unknown, schema: any, path: string, errors: string[]): void {
  if (!schema || typeof schema !== 'object') return;
  if (schema.nullable === true && value === null) return;

  if (value === undefined) {
    errors.push(`${path}: value missing`);
    return;
  }

  if (Array.isArray(schema.enum)) {
    if (!schema.enum.some((option: unknown) => option === value)) {
      errors.push(`${path}: must be one of ${JSON.stringify(schema.enum)}`);
    }
    return;
  }

  const expectedTypes: string[] = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (expectedTypes.length && !expectedTypes.some((t) => typeMatches(value, t))) {
    errors.push(`${path}: expected ${expectedTypes.join(' or ')}, got ${typeOf(value)}`);
    return;
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      errors.push(`${path}: shorter than minLength ${schema.minLength}`);
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      errors.push(`${path}: longer than maxLength ${schema.maxLength}`);
    }
    return;
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      errors.push(`${path}: below minimum ${schema.minimum}`);
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      errors.push(`${path}: above maximum ${schema.maximum}`);
    }
    return;
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      errors.push(`${path}: fewer than minItems ${schema.minItems}`);
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      errors.push(`${path}: more than maxItems ${schema.maxItems}`);
    }
    if (schema.items && typeof schema.items === 'object') {
      value.slice(0, 200).forEach((entry, index) => check(entry, schema.items, `${path}[${index}]`, errors));
    }
    return;
  }

  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (record[key] === undefined) errors.push(`${path}: missing required property "${key}"`);
      }
    }
    if (schema.properties && typeof schema.properties === 'object') {
      for (const [key, subSchema] of Object.entries<any>(schema.properties)) {
        if (record[key] !== undefined) check(record[key], subSchema, `${path}.${key}`, errors);
      }
    }
  }
}

export function validateSchemaOutput(value: unknown, schema: Record<string, unknown> | null | undefined): SchemaValidationResult {
  if (!schema) return { valid: value !== undefined && value !== null, errors: value == null ? ['empty output'] : [] };
  const errors: string[] = [];
  check(value, schema, '$', errors);
  const truncated = errors.length > MAX_ERRORS ? [...errors.slice(0, MAX_ERRORS), `...and ${errors.length - MAX_ERRORS} more`] : errors;
  return { valid: errors.length === 0, errors: truncated };
}
