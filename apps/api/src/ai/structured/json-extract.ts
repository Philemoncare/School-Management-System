/**
 * Tolerant-but-safe JSON extraction for model prose. Providers frequently
 * wrap structured answers in markdown fences or a sentence of chatter; this
 * finds the JSON payload without inventing one. A null result means "the
 * model did not actually return JSON" and callers must treat that as a
 * failed generation, never as an empty-but-valid object.
 */

const NOT_FOUND = Symbol('no-json');

function tryParse(candidate: string): unknown {
  try {
    const value = JSON.parse(candidate);
    return value === null || value === undefined ? NOT_FOUND : value;
  } catch {
    return NOT_FOUND;
  }
}

/** Balanced scan honouring JSON strings and their escape sequences. */
function findBalanced(source: string, open: string, close: string): string | null {
  const start = source.indexOf(open);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i += 1) {
    const code = source.charCodeAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (code === 92) escaped = true; // backslash
      else if (code === 34) inString = false; // double quote
      continue;
    }
    if (code === 34) inString = true;
    else if (source[i] === open) depth += 1;
    else if (source[i] === close) {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
}

/** Extract fenced code block bodies (``` or ```json) in order of appearance. */
function fencedBlocks(text: string): string[] {
  const blocks: string[] = [];
  const fence = String.fromCharCode(96, 96, 96); // ```
  let cursor = 0;
  while (true) {
    const open = text.indexOf(fence, cursor);
    if (open < 0) break;
    const bodyStart = text.indexOf('\n', open + fence.length);
    if (bodyStart < 0) break;
    const close = text.indexOf(fence, bodyStart + 1);
    if (close < 0) break;
    blocks.push(text.slice(bodyStart + 1, close));
    cursor = close + fence.length;
  }
  return blocks;
}

export function extractJson(text: string): unknown {
  if (!text || !text.trim()) return null;
  const trimmed = text.trim();

  const direct = tryParse(trimmed);
  if (direct !== NOT_FOUND) return direct === null ? null : direct;

  for (const block of fencedBlocks(trimmed)) {
    const parsed = tryParse(block.trim());
    if (parsed !== NOT_FOUND) return parsed;
  }

  // Objects are the contract for every structured prompt; arrays only as a
  // courtesy for providers that return bare lists.
  const firstBrace = trimmed.indexOf('{');
  const firstBracket = trimmed.indexOf('[');
  const candidates: Array<[string, string]> = [];
  if (firstBrace >= 0 && (firstBracket < 0 || firstBrace <= firstBracket)) candidates.push(['{', '}']);
  if (firstBracket >= 0) candidates.push(['[', ']']);
  if (firstBrace >= 0 && candidates.every(([o]) => o !== '{')) candidates.push(['{', '}']);

  for (const [open, close] of candidates) {
    const balanced = findBalanced(trimmed, open, close);
    if (!balanced) continue;
    const parsed = tryParse(balanced);
    if (parsed !== NOT_FOUND) return parsed;
  }
  return null;
}
