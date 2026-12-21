/**
 * Pure prompt template helpers. No database, no Nest — usable from tests and
 * from the gateway alike. Variables are sanitized before interpolation so a
 * document upload or a student message cannot smuggle control tokens,
 * prompt-breaking sequences or unbounded text into a provider call.
 */

export interface PromptVariableSpec {
  name: string;
  description?: string;
  required?: boolean;
  /** Hard cap on the rendered value length (characters). */
  maxChars?: number;
}

export const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

export function extractPlaceholders(template: string | null | undefined): string[] {
  if (!template) return [];
  const names = new Set<string>();
  for (const match of template.matchAll(PLACEHOLDER_RE)) names.add(match[1]);
  return [...names];
}

/** Keep printable text plus newline and tab; drop every other control char. */
function stripControlChars(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 9 || code === 10) out += text[i];
    else if (code >= 32 && code !== 127) out += text[i];
  }
  return out;
}

export class PromptRenderError extends Error {
  constructor(readonly code: 'missing-variable' | 'render-error', message: string) {
    super(message);
    this.name = 'PromptRenderError';
  }
}

/**
 * Strips control characters, collapses hostile whitespace runs, neutralizes
 * template braces so injected content cannot define new placeholders, and caps
 * length. Truncation is marked so the model can see it.
 */
export function sanitizeVariable(raw: unknown, maxChars = 8_000): string {
  let text: string;
  if (typeof raw === 'string') text = raw;
  else if (raw === null || raw === undefined) return '';
  else if (typeof raw === 'number' || typeof raw === 'boolean') text = String(raw);
  else {
    try {
      text = JSON.stringify(raw);
    } catch {
      text = String(raw);
    }
  }
  text = stripControlChars(text);
  text = text.replace(/[ \t]{3,}/g, '  ');
  text = text.replace(/\n{6,}/g, '\n\n\n');
  text = text.replace(/\{\{/g, '{ {').replace(/\}\}/g, '} }');
  const cap = Math.max(0, Math.floor(Number(maxChars) || 8_000));
  if (text.length > cap) {
    text = `${text.slice(0, cap)}\n[...truncated to fit the prompt budget]`;
  }
  return text.trim();
}

/**
 * Replaces {{name}} placeholders with sanitized variable values. Throws when a
 * required placeholder has no value so a half-rendered prompt is never sent to
 * a model. Values are never re-scanned for placeholders (no recursive
 * injection).
 */
export function renderTemplate(
  template: string,
  variables: Record<string, unknown>,
  specs: PromptVariableSpec[] = [],
): string {
  const specByName = new Map(specs.map((s) => [s.name, s]));
  for (const spec of specs) {
    const value = variables?.[spec.name];
    const empty = value === undefined || value === null || String(value).trim() === '';
    if (spec.required && empty) {
      throw new PromptRenderError('missing-variable', `Prompt variable "${spec.name}" is required.`);
    }
  }
  return template.replace(PLACEHOLDER_RE, (_full, name: string) => {
    const value = variables?.[name];
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
      const spec = specByName.get(name);
      if (spec?.required) {
        throw new PromptRenderError('missing-variable', `Prompt variable "${name}" is required.`);
      }
      return '';
    }
    return sanitizeVariable(value, specByName.get(name)?.maxChars ?? 8_000);
  });
}
