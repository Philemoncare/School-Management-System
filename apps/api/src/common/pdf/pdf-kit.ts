export type Img = Buffer | null;

export interface PdfImageSet {
  logo?: Img;
  photo?: Img;
  signature?: Img;
  stamp?: Img;
  qr?: Img;
}

export function safeColor(value: string | undefined | null, fallback: string) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : fallback;
}

export function clean(value: any, fallback = '') {
  if (value === undefined || value === null) return fallback;
  const s = String(value).trim();
  return s || fallback;
}

export function fmtDate(value?: Date | string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function hexToRgb(hex: string): [number, number, number] {
  const safe = safeColor(hex, '#000000').slice(1);
  return [parseInt(safe.slice(0, 2), 16), parseInt(safe.slice(2, 4), 16), parseInt(safe.slice(4, 6), 16)];
}

export function mix(hexA: string, hexB: string, weight: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weight));
  const channel = (i: number) => Math.round(a[i] + (b[i] - a[i]) * w);
  return `#${[channel(0), channel(1), channel(2)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function tint(hex: string, amount: number) {
  return mix(hex, '#FFFFFF', amount);
}

export function shade(hex: string, amount: number) {
  return mix(hex, '#000000', amount);
}

export function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastText(hex: string) {
  return luminance(hex) > 0.62 ? '#111827' : '#FFFFFF';
}

export interface FontSet {
  regular: string;
  bold: string;
  italic: string;
  boldItalic: string;
  display: string;
  displayBold: string;
  mono: string;
  monoBold: string;
}

export function fontSet(family?: string | null): FontSet {
  const value = String(family || 'MODERN').toUpperCase();
  if (value === 'CLASSIC' || value === 'SERIF' || value === 'HERITAGE') {
    return {
      regular: 'Times-Roman',
      bold: 'Times-Bold',
      italic: 'Times-Italic',
      boldItalic: 'Times-BoldItalic',
      display: 'Times-Roman',
      displayBold: 'Times-Bold',
      mono: 'Courier',
      monoBold: 'Courier-Bold',
    };
  }
  if (value === 'TECH' || value === 'MONO') {
    return {
      regular: 'Courier',
      bold: 'Courier-Bold',
      italic: 'Courier-Oblique',
      boldItalic: 'Courier-BoldOblique',
      display: 'Courier-Bold',
      displayBold: 'Courier-Bold',
      mono: 'Courier',
      monoBold: 'Courier-Bold',
    };
  }
  return {
    regular: 'Helvetica',
    bold: 'Helvetica-Bold',
    italic: 'Helvetica-Oblique',
    boldItalic: 'Helvetica-BoldOblique',
    display: 'Helvetica',
    displayBold: 'Helvetica-Bold',
    mono: 'Courier',
    monoBold: 'Courier-Bold',
  };
}

export interface TextOptions {
  font: string;
  size: number;
  color: string;
  width?: number;
  align?: 'left' | 'center' | 'right' | 'justify';
  height?: number;
  lineGap?: number;
  characterSpacing?: number;
  lineBreak?: boolean;
  ellipsis?: boolean;
  continued?: boolean;
}

export function putText(doc: any, text: any, x: number, y: number, opts: TextOptions) {
  doc.font(opts.font).fontSize(opts.size).fillColor(opts.color);
  doc.text(text === undefined || text === null ? '' : String(text), x, y, {
    width: opts.width,
    align: opts.align || 'left',
    height: opts.height,
    lineGap: opts.lineGap ?? 0,
    characterSpacing: opts.characterSpacing ?? 0,
    lineBreak: opts.lineBreak ?? true,
    ellipsis: opts.ellipsis ?? false,
    continued: opts.continued ?? false,
  });
  return doc.y;
}

export function measureText(
  doc: any,
  text: any,
  font: string,
  size: number,
  width: number,
  lineGap = 0,
  characterSpacing = 0,
) {
  doc.font(font).fontSize(size);
  return doc.heightOfString(text === undefined || text === null || text === '' ? ' ' : String(text), {
    width,
    lineGap,
    characterSpacing,
  });
}

export function textWidth(doc: any, text: any, font: string, size: number, characterSpacing = 0) {
  doc.font(font).fontSize(size);
  return doc.widthOfString(String(text ?? ''), { characterSpacing });
}

export function fitText(doc: any, text: string, font: string, maxSize: number, minSize: number, maxWidth: number, characterSpacing = 0) {
  let size = maxSize;
  while (size > minSize && textWidth(doc, text, font, size, characterSpacing) > maxWidth) {
    size -= 0.3;
  }
  return Math.max(minSize, size);
}

export function drawImageContain(doc: any, image: Img, x: number, y: number, w: number, h: number, options: { opacity?: number } = {}) {
  if (!image) return false;
  try {
    doc.image(image, x, y, {
      fit: [w, h],
      align: 'center',
      valign: 'center',
      ...(options.opacity !== undefined ? { opacity: options.opacity } : {}),
    });
    return true;
  } catch {
    return false;
  }
}

export function drawImageCover(doc: any, image: Img, x: number, y: number, w: number, h: number, radius = 0) {
  if (!image) return false;
  try {
    doc.save();
    if (radius > 0) doc.roundedRect(x, y, w, h, radius).clip();
    else doc.rect(x, y, w, h).clip();
    doc.image(image, x, y, { cover: [w, h], align: 'center', valign: 'center' });
    doc.restore();
    return true;
  } catch {
    try {
      doc.restore();
    } catch {
      // ignore
    }
    return false;
  }
}

export function initialsOf(value: string) {
  const parts = clean(value, 'S').split(/\s+/).filter(Boolean);
  return (parts.slice(0, 2).map((p) => p[0] || '').join('') || 'S').toUpperCase();
}

export function titleCase(value: any) {
  const s = clean(value);
  if (!s) return '';
  return s
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function scoreLevel(score: any): 'high' | 'mid' | 'low' | 'none' {
  if (score === null || score === undefined || score === '') return 'none';
  const value = Number(score);
  if (!Number.isFinite(value)) return 'none';
  if (value >= 75) return 'high';
  if (value >= 50) return 'mid';
  return 'low';
}

const CODE39: Record<string, string> = {
  '0': '101001101101', '1': '110100101011', '2': '101100101011', '3': '110110010101',
  '4': '101001101011', '5': '110100110101', '6': '101100110101', '7': '101001011011',
  '8': '110100101101', '9': '101100101101', A: '110101001011', B: '101101001011',
  C: '110110100101', D: '101011001011', E: '110101100101', F: '101101100101',
  G: '101010011011', H: '110101001101', I: '101101001101', J: '101011001101',
  K: '110101010011', L: '101101010011', M: '110110101001', N: '101011010011',
  O: '110101101001', P: '101101101001', Q: '101010110011', R: '110101011001',
  S: '101101011001', T: '101011011001', U: '110010101011', V: '100110101011',
  W: '110011010101', X: '100101101011', Y: '110010110101', Z: '100110110101',
  '-': '100101011011', '.': '110010101101', ' ': '100110101101', '$': '100100100101',
  '/': '100100101001', '+': '100101001001', '%': '101001001001', '*': '100101101101',
};

export function drawBarcode(doc: any, value: string, x: number, y: number, width: number, height: number, color = '#111827') {
  const normalized = `*${String(value || 'ID').toUpperCase().replace(/[^0-9A-Z\-. $/+%]/g, '-')}*`;
  let pattern = '';
  for (const ch of normalized) pattern += (CODE39[ch] || CODE39['-']) + '0';
  const unit = width / Math.max(pattern.length, 1);
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '1') {
      doc.rect(x + i * unit, y, Math.max(unit * 0.95, 0.5), height).fill(color);
    }
  }
}

export function drawRule(doc: any, x1: number, y: number, x2: number, color: string, width = 0.6) {
  doc.moveTo(x1, y).lineTo(x2, y).strokeColor(color).lineWidth(width).stroke();
}
