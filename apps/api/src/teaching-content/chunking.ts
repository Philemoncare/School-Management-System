/**
 * Deterministic text chunking for the teaching content index.
 * Chunks are size-bounded with overlap so Stage 4 retrieval can embed and
 * match without losing sentence context at boundaries.
 */

export interface ChunkDraft {
  ordinal: number;
  heading: string | null;
  content: string;
  charCount: number;
  tokenEstimate: number;
}

export const CHUNK_TARGET_CHARS = 800;
export const CHUNK_OVERLAP_CHARS = 100;
export const CHUNK_MAX_CHARS = 1600;

function isHeadingLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 120) return null;
  const md = trimmed.match(/^#{1,4}\s+(.*)$/);
  if (md) return md[1].trim() || null;
  const looksLikeHeading =
    !/[.;,:]$/.test(trimmed) &&
    (
      /^(unit|chapter|topic|section|week|lesson|part)\b/i.test(trimmed) ||
      (/^[A-Z0-9][A-Z0-9 .&/'-]+$/.test(trimmed) && trimmed.length >= 4)
    );
  return looksLikeHeading ? trimmed : null;
}

function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** Split an oversized paragraph on sentence boundaries, keeping sentences whole. */
function splitLongParagraph(paragraph: string, limit: number): string[] {
  if (paragraph.length <= limit) return [paragraph];
  const sentences = paragraph.match(/[^.!?\n]+[.!?]+[\s]*|[^.!?\n]+$/g) || [paragraph];
  const pieces: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (sentence.trim().length > limit) {
      // Sentence itself is oversized: hard-cut on word boundaries.
      if (current.trim()) pieces.push(current.trim());
      current = '';
      let rest = sentence;
      while (rest.length > limit) {
        let cut = rest.lastIndexOf(' ', limit);
        if (cut <= 0) cut = limit;
        pieces.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut);
      }
      current = rest;
      continue;
    }
    if ((current + sentence).length > limit) {
      pieces.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) pieces.push(current.trim());
  return pieces;
}

export function chunkText(
  text: string,
  options: { targetChars?: number; overlapChars?: number; maxChars?: number } = {},
): ChunkDraft[] {
  const target = options.targetChars ?? CHUNK_TARGET_CHARS;
  const overlap = options.overlapChars ?? CHUNK_OVERLAP_CHARS;
  const max = options.maxChars ?? CHUNK_MAX_CHARS;
  if (!text || !text.trim()) return [];

  const paragraphs: Array<{ heading: string | null; body: string }> = [];
  let currentHeading: string | null = null;
  for (const block of splitParagraphs(text)) {
    const lines = block.split('\n');
    let bodyLines = lines;
    const heading = isHeadingLine(lines[0] || '');
    if (heading && lines.length === 1) {
      currentHeading = heading;
      continue;
    }
    if (heading && lines.length > 1) {
      currentHeading = heading;
      bodyLines = lines.slice(1);
    }
    const body = bodyLines.join('\n').trim();
    if (!body) continue;
    for (const piece of splitLongParagraph(body, max)) {
      paragraphs.push({ heading: currentHeading, body: piece });
    }
  }

  const chunks: ChunkDraft[] = [];
  let buffer = '';
  let bufferHeading: string | null = null;
  const flush = () => {
    const content = buffer.trim();
    if (!content) return;
    chunks.push({
      ordinal: chunks.length,
      heading: bufferHeading,
      content,
      charCount: content.length,
      tokenEstimate: Math.ceil(content.length / 4),
    });
    buffer = '';
    bufferHeading = null;
  };

  for (const paragraph of paragraphs) {
    if (buffer && buffer.length + paragraph.body.length + 2 > target) {
      const previousContent = buffer.trim();
      flush();
      if (overlap > 0) {
        const tail = previousContent.slice(-overlap);
        const boundary = tail.search(/[\s]/);
        buffer = boundary > 0 ? tail.slice(boundary + 1) : tail;
        bufferHeading = null;
      }
    }
    if (!buffer) bufferHeading = paragraph.heading;
    buffer += (buffer ? '\n\n' : '') + paragraph.body;
  }
  flush();
  return chunks;
}

export function countWords(text: string): number {
  const matches = text.trim().match(/\S+/g);
  return matches ? matches.length : 0;
}
