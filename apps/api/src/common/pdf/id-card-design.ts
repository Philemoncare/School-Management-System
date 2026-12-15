import {
  PdfImageSet,
  clean,
  contrastText,
  drawBarcode,
  drawImageContain,
  drawImageCover,
  drawRule,
  fitText,
  fmtDate,
  fontSet,
  FontSet,
  initialsOf,
  measureText,
  mix,
  putText,
  safeColor,
  shade,
  textWidth,
  tint,
  titleCase,
} from './pdf-kit';

type IdLayout = 'CREST' | 'LUMEN' | 'HERITAGE' | 'PULSE';
type Side = 'front' | 'back';

const THEME_PALETTES: Record<string, { primary: string; accent: string }> = {
  FOREST: { primary: '#1F4D3A', accent: '#C97B4A' },
  OCEAN: { primary: '#0F4C75', accent: '#F2A65A' },
  ROYAL: { primary: '#3A2D6B', accent: '#C9A227' },
  SUNSET: { primary: '#9A3412', accent: '#F59E0B' },
  MONOCHROME: { primary: '#1F2937', accent: '#6B7280' },
};

export interface IdCardRenderContext {
  side: Side;
  x: number;
  y: number;
  w: number;
  h: number;
  card: any;
  school: any;
  template: any;
  images: PdfImageSet;
  verifyBaseUrl?: string;
  verifyUrlText?: string;
}

export function normalizeIdLayout(raw: any): IdLayout {
  const value = String(raw || 'CREST').toUpperCase();
  if (value === 'LUMEN' || value === 'HERITAGE' || value === 'PULSE') return value;
  return 'CREST';
}

export function idCardDimensions(orientation: string | undefined | null) {
  const long = (85.6 / 25.4) * 72; // CR80 long edge: 242.65pt = 85.60mm
  const short = (53.98 / 25.4) * 72; // CR80 short edge: 153.0pt = 53.98mm
  return String(orientation || 'PORTRAIT').toUpperCase() === 'LANDSCAPE'
    ? { w: long, h: short }
    : { w: short, h: long };
}

export function drawIdCardSide(doc: any, ctx: IdCardRenderContext) {
  new IdCardRenderer(doc, ctx).render();
}

class IdCardRenderer {
  doc: any;
  ctx: IdCardRenderContext;
  w: number;
  h: number;
  landscape: boolean;
  template: any;
  school: any;
  card: any;
  student: any;
  images: PdfImageSet;
  layout: IdLayout;
  fonts: FontSet;
  primary: string;
  accent: string;
  onPrimary: string;
  onAccent: string;
  schoolName: string;
  motto: string;
  address: string;
  phone: string;
  email: string;
  contactLine: string;
  fullName: string;
  studentNumber: string;
  className: string;
  sectionName: string;
  classProgramme: string;
  academicYear: string;
  gender: string;
  cardNumber: string;
  issueDate: string;
  expiryDate: string;
  verifyUrl: string;
  statement: string;
  signatory: string;
  emergency: { name?: string; relation?: string; phone?: string } | null;
  showLogo: boolean;
  showPhoto: boolean;
  showQr: boolean;
  showBarcode: boolean;
  showSignature: boolean;
  showStamp: boolean;
  showMotto: boolean;
  showEmergency: boolean;

  constructor(doc: any, ctx: IdCardRenderContext) {
    this.doc = doc;
    this.ctx = ctx;
    this.w = ctx.w;
    this.h = ctx.h;
    this.landscape = ctx.w > ctx.h;
    this.template = ctx.template || {};
    this.school = ctx.school || {};
    this.card = ctx.card || {};
    this.student = this.card.student || {};
    this.images = ctx.images || {};
    this.layout = normalizeIdLayout(this.template.layout);
    this.fonts = fontSet(this.template.fontFamily);
    const palette = THEME_PALETTES[String(this.template.theme || 'FOREST').toUpperCase()] || THEME_PALETTES.FOREST;
    this.primary = safeColor(this.template.primaryColor, palette.primary);
    this.accent = safeColor(this.template.secondaryColor || this.template.accentColor, palette.accent);
    this.onPrimary = contrastText(this.primary);
    this.onAccent = contrastText(this.accent);

    this.schoolName = clean(this.school.name, 'School');
    this.motto = clean(this.school.motto);
    this.address = clean(this.school.address);
    this.phone = clean(this.school.phone);
    this.email = clean(this.school.email);
    this.contactLine = [this.address, this.phone, this.email].filter(Boolean).join('  ·  ');
    this.fullName =
      clean(this.student.fullName) ||
      [this.student.firstName, this.student.middleName, this.student.lastName].filter(Boolean).join(' ') ||
      'Student';
    this.studentNumber = clean(this.student.studentNumber, '—');
    const enrollment = this.card.enrollment || {};
    this.className = clean(this.card.className || enrollment.className || this.student.enrollment?.className, '—');
    this.sectionName = clean(this.card.sectionName || enrollment.sectionName || this.student.enrollment?.sectionName, '');
    this.classProgramme = [this.className, this.sectionName].filter(Boolean).join('  ·  ') || '—';
    this.academicYear = clean(this.card.academicYear?.name || (typeof this.card.academicYear === 'string' ? this.card.academicYear : '') || enrollment.academicYear?.name, '—');
    this.gender = titleCase(this.student.gender);
    this.cardNumber = clean(this.card.cardNumber, '—');
    this.issueDate = fmtDate(this.card.issueDate);
    this.expiryDate = fmtDate(this.card.expiryDate);
    this.verifyUrl = clean(this.ctx.verifyUrlText || this.card.verifyUrl);
    this.statement = clean(
      this.template.backNote,
      `This card certifies that the bearer is a bona fide student of ${this.schoolName}. It remains the property of the school and must be presented on request.`,
    );
    this.signatory = clean(this.template.signatoryName || this.school.principalName, 'Head Teacher');
    const rawEmergency = this.card.emergencyContact;
    this.emergency = rawEmergency && (clean(rawEmergency.phone) || clean(rawEmergency.name)) ? rawEmergency : null;
    this.showLogo = this.template.showLogo !== false;
    this.showPhoto = this.template.showPhoto !== false;
    this.showQr = this.template.showQr !== false;
    this.showBarcode = this.template.showBarcode !== false;
    this.showSignature = this.template.showSignature !== false;
    this.showStamp = this.template.showStamp !== false;
    this.showMotto = this.template.showMotto !== false;
    this.showEmergency = this.template.showEmergencyContact !== false;
  }

  render() {
    const doc = this.doc;
    doc.save();
    doc.translate(this.ctx.x, this.ctx.y);
    doc.roundedRect(0, 0, this.w, this.h, 8.5).clip();
    if (this.layout === 'CREST') {
      if (this.ctx.side === 'front') this.crestFront();
      else this.crestBack();
    } else if (this.layout === 'LUMEN') {
      if (this.ctx.side === 'front') this.lumenFront();
      else this.lumenBack();
    } else if (this.layout === 'HERITAGE') {
      if (this.ctx.side === 'front') this.heritageFront();
      else this.heritageBack();
    } else {
      if (this.ctx.side === 'front') this.pulseFront();
      else this.pulseBack();
    }
    doc.restore();
    const border = this.layout === 'HERITAGE' ? tint(this.accent, 0.25) : tint(this.primary, 0.45);
    doc.roundedRect(this.ctx.x, this.ctx.y, this.w, this.h, 8.5).strokeColor(border).lineWidth(0.75).stroke();
  }

  // ---------- shared drawing helpers (local card coordinates) ----------

  private initials(value: string) {
    return initialsOf(value);
  }

  private photo(x: number, y: number, w: number, h: number, opts: { radius?: number; border?: string; borderWidth?: number; bg?: string; color?: string } = {}) {
    const doc = this.doc;
    const radius = opts.radius ?? 4;
    const bg = opts.bg || tint(this.primary, 0.92);
    doc.roundedRect(x, y, w, h, radius).fill(bg);
    if (this.images.photo) {
      drawImageCover(doc, this.images.photo, x, y, w, h, radius);
    } else {
      const size = Math.min(14, Math.min(w, h) * 0.32);
      putText(doc, this.initials(this.fullName), x, y + h / 2 - size * 0.55, {
        font: this.fonts.bold,
        size,
        color: opts.color || this.primary,
        width: w,
        align: 'center',
        lineBreak: false,
      });
    }
    if (opts.border) {
      doc.roundedRect(x, y, w, h, radius).strokeColor(opts.border).lineWidth(opts.borderWidth ?? 1).stroke();
    }
  }

  private logoBox(x: number, y: number, size: number, opts: { bg: string; radius?: number; color?: string; pad?: number; border?: string }) {
    const doc = this.doc;
    const radius = opts.radius ?? Math.min(5, size * 0.2);
    doc.roundedRect(x, y, size, size, radius).fill(opts.bg);
    if (opts.border) doc.roundedRect(x, y, size, size, radius).strokeColor(opts.border).lineWidth(0.5).stroke();
    const pad = opts.pad ?? Math.max(2.5, size * 0.15);
    if (this.showLogo && this.images.logo) {
      drawImageContain(doc, this.images.logo, x + pad, y + pad, size - pad * 2, size - pad * 2);
    } else {
      putText(doc, this.initials(this.schoolName).slice(0, 2), x, y + size * 0.5 - size * 0.18, {
        font: this.fonts.bold,
        size: Math.max(4.5, size * 0.34),
        color: opts.color || this.primary,
        width: size,
        align: 'center',
        lineBreak: false,
      });
    }
  }

  private qrTile(x: number, y: number, size: number, opts: { radius?: number; pad?: number; border?: string; borderWidth?: number; bg?: string } = {}) {
    const doc = this.doc;
    const radius = opts.radius ?? 5;
    const bg = opts.bg || '#FFFFFF';
    doc.roundedRect(x, y, size, size, radius).fill(bg);
    if (opts.border) doc.roundedRect(x, y, size, size, radius).strokeColor(opts.border).lineWidth(opts.borderWidth ?? 0.7).stroke();
    const pad = opts.pad ?? Math.max(2.5, size * 0.08);
    if (this.images.qr) {
      drawImageContain(doc, this.images.qr, x + pad, y + pad, size - pad * 2, size - pad * 2);
    } else {
      putText(doc, 'QR', x, y + size / 2 - 3, {
        font: this.fonts.bold,
        size: 6,
        color: this.primary,
        width: size,
        align: 'center',
        lineBreak: false,
      });
    }
  }

  private signature(x: number, y: number, w: number, lineW: number, opts: { lineColor?: string; labelColor?: string; nameColor?: string } = {}) {
    const doc = this.doc;
    const lineColor = opts.lineColor || shade(this.primary, 0.3);
    const labelColor = opts.labelColor || '#6B6F6A';
    const nameColor = opts.nameColor || '#232823';
    if (this.showSignature) {
      if (this.images.signature) {
        drawImageContain(doc, this.images.signature, x, y, w, 13);
      }
      drawRule(doc, x, y + 14.5, x + lineW, lineColor, 0.55);
      putText(doc, this.signatory, x, y + 17, {
        font: this.fonts.bold,
        size: 4.6,
        color: labelColor,
        width: lineW,
        lineBreak: false,
        ellipsis: true,
      });
    }
  }

  private stamp(x: number, y: number, size: number) {
    if (!this.showStamp || !this.images.stamp) return;
    drawImageContain(this.doc, this.images.stamp, x, y, size, size);
  }

  private barcode(x: number, y: number, width: number, height: number, color = '#1E231F') {
    if (!this.showBarcode) return;
    drawBarcode(this.doc, this.cardNumber, x, y, width, height, color);
  }

  private emergencyText() {
    if (!this.emergency) return '';
    const parts = [
      clean(this.emergency.name),
      clean(this.emergency.relation) ? `(${clean(this.emergency.relation)})` : '',
      clean(this.emergency.phone),
    ].filter(Boolean);
    return parts.join('  ·  ');
  }

  private contactRows(x: number, y: number, width: number, opts: { labelColor: string; valueColor: string; labelSize?: number; valueSize?: number; maxHeight?: number }) {
    const doc = this.doc;
    const rows: [string, string][] = [
      ['ADDRESS', this.address],
      ['PHONE', this.phone],
      ['EMAIL', this.email],
    ];
    let cy = y;
    const labelSize = opts.labelSize ?? 4.2;
    const valueSize = opts.valueSize ?? 5.3;
    rows.forEach(([label, value]) => {
      if (!value) return;
      putText(doc, label, x, cy, {
        font: this.fonts.bold,
        size: labelSize,
        color: opts.labelColor,
        width,
        characterSpacing: 0.8,
        lineBreak: false,
      });
      const h = putText(doc, value, x, cy + labelSize + 1, {
        font: this.fonts.regular,
        size: valueSize,
        color: opts.valueColor,
        width,
        lineGap: 0.8,
        height: opts.maxHeight ?? 13,
        ellipsis: true,
      });
      cy += labelSize + 2 + (opts.maxHeight ?? 13) + 2.5;
    });
    return cy;
  }

  // ============================================================
  // CREST
  // ============================================================

  private crestFront() {
    const doc = this.doc;
    const w = this.w;
    const h = this.h;
    const landscape = this.landscape;
    if (!landscape) {
      const headerH = 45;
      const stripH = 2.5;
      doc.rect(0, 0, w, headerH).fill(this.primary);
      doc.save();
      doc.rect(0, 0, w, headerH).clip();
      doc.save();
      doc.fillOpacity(0.14);
      doc.circle(w - 4, -4, 34).fill(this.accent);
      doc.circle(-10, headerH + 6, 24).fill('#FFFFFF');
      doc.restore();
      doc.restore();
      doc.rect(0, headerH, w, stripH).fill(this.accent);

      this.logoBox(9, 8, 26, { bg: '#FFFFFF', radius: 5, color: this.primary, pad: 3 });
      doc.font(this.fonts.bold).fontSize(8);
      const nameSize = fitText(doc, this.schoolName, this.fonts.bold, 7.8, 5.5, w - 44 - 9, 0);
      putText(doc, this.schoolName, 42, 8, {
        font: this.fonts.bold,
        size: nameSize,
        color: this.onPrimary,
        width: w - 42 - 9,
        height: 17,
        lineGap: 0.5,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 42, 28, {
          font: this.fonts.italic,
          size: 4.9,
          color: mix(this.primary, '#FFFFFF', 0.76),
          width: w - 42 - 9,
          lineBreak: false,
          ellipsis: true,
        });
      }

      // Formal framed photo
      const photoW = 54;
      const photoH = 64;
      const px = (w - photoW) / 2;
      const py = 56;
      doc.roundedRect(px - 2.5, py - 2.5, photoW + 5, photoH + 5, 3).fill('#FFFFFF');
      doc.roundedRect(px - 2.5, py - 2.5, photoW + 5, photoH + 5, 3).strokeColor('#DDD9D0').lineWidth(0.5).stroke();
      this.photo(px, py, photoW, photoH, { radius: 1.5, border: tint(this.primary, 0.5), borderWidth: 0.8, bg: tint(this.primary, 0.92) });

      // Name
      const nameY = 126;
      const nameMaxW = w - 20;
      const studentSize = fitText(doc, this.fullName, this.fonts.displayBold, 10.2, 7.4, nameMaxW, 0);
      putText(doc, this.fullName, 10, nameY, {
        font: this.fonts.displayBold,
        size: studentSize,
        color: '#1F2520',
        width: nameMaxW,
        align: 'center',
        height: 25,
        lineGap: 1.5,
        ellipsis: true,
      });
      // divider ornament
      drawRule(doc, w / 2 - 20, 153, w / 2 - 4, tint(this.accent, 0.05), 0.8);
      doc.save();
      doc.translate(w / 2, 153);
      doc.rotate(45);
      doc.rect(-1.5, -1.5, 3, 3).fill(this.accent);
      doc.restore();
      drawRule(doc, w / 2 + 4, 153, w / 2 + 20, tint(this.accent, 0.05), 0.8);

      // Details panel
      const panelX = 10;
      const panelY = 160;
      const panelW = w - 20;
      const panelH = 40;
      doc.roundedRect(panelX, panelY, panelW, panelH, 5).fill('#F6F8F6');
      doc.roundedRect(panelX, panelY, panelW, panelH, 5).strokeColor('#E0E7E3').lineWidth(0.55).stroke();
      const fields: [string, string][] = [
        ['STUDENT ID', this.studentNumber],
        ['CLASS / PROGRAMME', this.classProgramme],
        ['ACADEMIC YEAR', this.academicYear],
        ['GENDER', this.gender || '—'],
      ];
      const colW = panelW / 2;
      fields.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const fx = panelX + 5 + col * colW;
        const fy = panelY + 4.5 + row * 16;
        putText(doc, label, fx, fy, {
          font: this.fonts.bold,
          size: 4.1,
          color: '#7E857F',
          width: colW - 8,
          characterSpacing: 0.5,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, fx, fy + 5.4, {
          font: this.fonts.bold,
          size: 5.9,
          color: '#222722',
          width: colW - 8,
          lineBreak: false,
          ellipsis: true,
        });
      });

      // Bottom strip: signature, stamp, barcode, QR
      this.signature(10, 203, 36, 44, {});
      this.stamp(55, 197, 22);
      this.barcode(10, 228, 90, 5, '#222722');
      if (this.showBarcode) {
        putText(doc, this.cardNumber, 10, 234.5, {
          font: this.fonts.mono,
          size: 4.1,
          color: '#6D746E',
          width: 90,
          lineBreak: false,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        this.qrTile(w - 10 - 37, 201, 37, { radius: 4, pad: 2.6, border: '#E0E7E3' });
      }
    } else {
      const headerH = 39;
      doc.rect(0, 0, w, headerH).fill(this.primary);
      doc.save();
      doc.rect(0, 0, w, headerH).clip();
      doc.save();
      doc.fillOpacity(0.14);
      doc.circle(w - 8, -2, 44).fill(this.accent);
      doc.restore();
      doc.restore();
      doc.rect(0, headerH, w, 2.4).fill(this.accent);

      this.logoBox(10, 7, 24, { bg: '#FFFFFF', radius: 4, pad: 2.6 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.bold, 8.8, 6, 118, 0);
      putText(doc, this.schoolName, 40, 7.5, {
        font: this.fonts.bold,
        size: nameSize,
        color: this.onPrimary,
        width: 118,
        height: 15,
        lineGap: 0.4,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 40, 24.5, {
          font: this.fonts.italic,
          size: 4.9,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: 118,
          lineBreak: false,
          ellipsis: true,
        });
      }
      putText(doc, 'STUDENT IDENTITY CARD', w - 98, 15, {
        font: this.fonts.bold,
        size: 5.4,
        color: mix(this.primary, '#FFFFFF', 0.75),
        width: 88,
        align: 'right',
        characterSpacing: 0.9,
        lineBreak: false,
      });

      // Photo left
      doc.roundedRect(9.5, 48.5, 53, 63, 3).fill('#FFFFFF');
      doc.roundedRect(9.5, 48.5, 53, 63, 3).strokeColor('#DDD9D0').lineWidth(0.5).stroke();
      this.photo(12, 51, 48, 58, { radius: 1.5, border: tint(this.primary, 0.5), borderWidth: 0.8 });

      // Name
      const nameX = 70;
      const nameW = w - nameX - 10;
      const studentSize = fitText(doc, this.fullName, this.fonts.displayBold, 11.2, 8, nameW, 0);
      putText(doc, this.fullName, nameX, 48, {
        font: this.fonts.displayBold,
        size: studentSize,
        color: '#1F2520',
        width: nameW,
        height: 25,
        lineGap: 1.5,
        ellipsis: true,
      });
      drawRule(doc, nameX, 76, nameX + 28, tint(this.accent, 0.05), 1.1);

      // Fields 2x2
      const fields: [string, string][] = [
        ['STUDENT ID', this.studentNumber],
        ['CLASS / PROGRAMME', this.classProgramme],
        ['ACADEMIC YEAR', this.academicYear],
        ['GENDER', this.gender || '—'],
      ];
      fields.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const fx = nameX + col * 80;
        const fy = 83 + row * 14;
        putText(doc, label, fx, fy, {
          font: this.fonts.bold,
          size: 4.1,
          color: '#7E857F',
          width: 74,
          characterSpacing: 0.5,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, fx, fy + 5.3, {
          font: this.fonts.bold,
          size: 5.9,
          color: '#222722',
          width: 74,
          lineBreak: false,
          ellipsis: true,
        });
      });

      // Bottom strip
      this.signature(12, 112, 38, 48, {});
      this.stamp(67, 108, 23);
      this.barcode(95, 132, 94, 5.5, '#222722');
      if (this.showBarcode) {
        putText(doc, this.cardNumber, 95, 139, {
          font: this.fonts.mono,
          size: 4.2,
          color: '#6D746E',
          width: 94,
          lineBreak: false,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        this.qrTile(w - 10 - 36, 106, 36, { radius: 4, pad: 2.5, border: '#E0E7E3' });
      }
    }
  }

  private crestBack() {
    const doc = this.doc;
    const w = this.w;
    const h = this.h;
    const landscape = this.landscape;

    if (!landscape) {
      const headerH = 34;
      doc.rect(0, 0, w, headerH).fill(this.primary);
      doc.rect(0, headerH, w, 2.2).fill(this.accent);
      this.logoBox(8, 8, 19, { bg: '#FFFFFF', radius: 4, pad: 2 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.bold, 7.5, 5.4, w - 32 - 8, 0);
      putText(doc, this.schoolName, 32, 8.5, {
        font: this.fonts.bold,
        size: nameSize,
        color: this.onPrimary,
        width: w - 32 - 8,
        height: 15,
        lineGap: 0.4,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 32, 24, {
          font: this.fonts.italic,
          size: 4.7,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: w - 32 - 8,
          lineBreak: false,
          ellipsis: true,
        });
      }

      putText(doc, this.statement, 10, 45, {
        font: this.fonts.regular,
        size: 5.3,
        color: '#3E443F',
        width: w - 20,
        height: 27,
        lineGap: 1.3,
        ellipsis: true,
      });

      // Contact left, QR right
      putText(doc, 'SCHOOL CONTACT', 10, 77, {
        font: this.fonts.bold,
        size: 4.4,
        color: this.primary,
        width: 86,
        characterSpacing: 0.9,
        lineBreak: false,
      });
      let cy = 85;
      for (const [label, value] of [
        ['ADDRESS', this.address],
        ['PHONE', this.phone],
        ['EMAIL', this.email],
      ] as [string, string][]) {
        if (!value) continue;
        putText(doc, label, 10, cy, {
          font: this.fonts.bold,
          size: 3.9,
          color: '#8A918B',
          width: 86,
          lineBreak: false,
        });
        cy = putText(doc, value, 10, cy + 4.5, {
          font: this.fonts.regular,
          size: 5.1,
          color: '#2C322D',
          width: 86,
          height: 8,
          ellipsis: true,
        });
        cy += 1.8;
      }

      if (this.showEmergency && this.emergency) {
        const ey = Math.max(cy + 1, 112);
        putText(doc, 'EMERGENCY CONTACT', 10, ey, {
          font: this.fonts.bold,
          size: 4.2,
          color: shade(this.accent, 0.2),
          width: 86,
          characterSpacing: 0.8,
          lineBreak: false,
        });
        putText(doc, this.emergencyText(), 10, ey + 5.4, {
          font: this.fonts.bold,
          size: 5.1,
          color: '#2C322D',
          width: 86,
          height: 13,
          lineGap: 0.7,
          ellipsis: true,
        });
      }

      // QR right
      if (this.showQr) {
        this.qrTile(w - 10 - 39, 77, 39, { radius: 4, pad: 2.8, border: '#E0E7E3' });
        putText(doc, 'SCAN TO VERIFY', w - 10 - 41, 119, {
          font: this.fonts.bold,
          size: 4,
          color: this.primary,
          width: 41,
          align: 'center',
          characterSpacing: 0.6,
          lineBreak: false,
        });
        putText(doc, 'Scan to confirm student status online.', w - 10 - 41, 125, {
          font: this.fonts.regular,
          size: 4.1,
          color: '#7A817B',
          width: 41,
          height: 18,
          align: 'center',
          lineGap: 0.8,
          ellipsis: true,
        });
      }

      // Metadata panel
      const panelX = 10;
      const panelY = 154;
      const panelW = 88;
      const panelH = 33;
      doc.roundedRect(panelX, panelY, panelW, panelH, 4).fill('#F6F8F6');
      doc.roundedRect(panelX, panelY, panelW, panelH, 4).strokeColor('#E0E7E3').lineWidth(0.5).stroke();
      const meta: [string, string][] = [
        ['CARD NO.', this.cardNumber],
        ['ISSUED', this.issueDate],
        ['EXPIRES', this.expiryDate || 'No expiry'],
        ['ACADEMIC YEAR', this.academicYear],
      ];
      meta.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const fx = panelX + 5 + col * (panelW / 2);
        const fy = panelY + 4.2 + row * 13.6;
        putText(doc, label, fx, fy, {
          font: this.fonts.bold,
          size: 3.8,
          color: '#7E857F',
          width: panelW / 2 - 7,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, fx, fy + 4.8, {
          font: this.fonts.bold,
          size: 5.1,
          color: '#222722',
          width: panelW / 2 - 7,
          lineBreak: false,
          ellipsis: true,
        });
      });

      // Bottom signature, stamp, barcode
      this.signature(10, 192, 36, 44, {});
      this.stamp(56, 188, 21);
      this.barcode(10, 222, 98, 5, '#222722');
      if (this.showBarcode) {
        putText(doc, this.cardNumber, 10, 228.5, {
          font: this.fonts.mono,
          size: 4.1,
          color: '#6D746E',
          width: 98,
          lineBreak: false,
          ellipsis: true,
        });
      }
    } else {
      const headerH = 30;
      doc.rect(0, 0, w, headerH).fill(this.primary);
      doc.rect(0, headerH, w, 2).fill(this.accent);
      this.logoBox(9, 6.5, 18, { bg: '#FFFFFF', radius: 3.5, pad: 2 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.bold, 8.4, 5.8, 150, 0);
      putText(doc, this.schoolName, 33, 8, {
        font: this.fonts.bold,
        size: nameSize,
        color: this.onPrimary,
        width: 150,
        height: 14,
        lineGap: 0.3,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 33, 21, {
          font: this.fonts.italic,
          size: 4.8,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: 150,
          lineBreak: false,
          ellipsis: true,
        });
      }
      putText(doc, 'IDENTITY CARD · REVERSE', w - 92, 14, {
        font: this.fonts.bold,
        size: 5,
        color: mix(this.primary, '#FFFFFF', 0.72),
        width: 82,
        align: 'right',
        characterSpacing: 0.8,
        lineBreak: false,
      });

      putText(doc, this.statement, 11, 38, {
        font: this.fonts.regular,
        size: 5.1,
        color: '#3E443F',
        width: 138,
        height: 21,
        lineGap: 1.2,
        ellipsis: true,
      });

      // Contact left top
      putText(doc, 'SCHOOL CONTACT', 11, 63, {
        font: this.fonts.bold,
        size: 4.1,
        color: this.primary,
        width: 138,
        characterSpacing: 0.8,
        lineBreak: false,
      });
      const contactLine = [this.address, this.phone, this.email].filter(Boolean).join('  ·  ');
      putText(doc, contactLine, 11, 69, {
        font: this.fonts.regular,
        size: 4.9,
        color: '#2C322D',
        width: 138,
        height: 13,
        lineGap: 0.8,
        ellipsis: true,
      });

      if (this.showEmergency && this.emergency) {
        putText(doc, 'EMERGENCY CONTACT', 11, 87, {
          font: this.fonts.bold,
          size: 4.1,
          color: shade(this.accent, 0.2),
          width: 138,
          characterSpacing: 0.8,
          lineBreak: false,
        });
        putText(doc, this.emergencyText(), 11, 92.5, {
          font: this.fonts.bold,
          size: 5,
          color: '#2C322D',
          width: 138,
          height: 12,
          lineGap: 0.7,
          ellipsis: true,
        });
      }

      // Signature/stamp left bottom
      this.signature(11, 111, 36, 44, {});
      this.stamp(57, 108, 22);

      // Metadata panel center-bottom
      const panelX = 82;
      const panelY = 110;
      const panelW = 98;
      const panelH = 29;
      doc.roundedRect(panelX, panelY, panelW, panelH, 4).fill('#F6F8F6');
      doc.roundedRect(panelX, panelY, panelW, panelH, 4).strokeColor('#E0E7E3').lineWidth(0.5).stroke();
      const meta: [string, string][] = [
        ['CARD NO.', this.cardNumber],
        ['ISSUED', this.issueDate],
        ['EXPIRES', this.expiryDate || 'No expiry'],
        ['ACADEMIC YEAR', this.academicYear],
      ];
      meta.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const fx = panelX + 5 + col * (panelW / 2);
        const fy = panelY + 4 + row * 11.5;
        putText(doc, label, fx, fy, {
          font: this.fonts.bold,
          size: 3.6,
          color: '#7E857F',
          width: panelW / 2 - 6,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, fx, fy + 4.6, {
          font: this.fonts.bold,
          size: 4.8,
          color: '#222722',
          width: panelW / 2 - 6,
          lineBreak: false,
          ellipsis: true,
        });
      });

      // QR right
      if (this.showQr) {
        this.qrTile(w - 10 - 38, 40, 38, { radius: 4, pad: 2.7, border: '#E0E7E3' });
        putText(doc, 'SCAN TO VERIFY', w - 10 - 40, 81, {
          font: this.fonts.bold,
          size: 3.9,
          color: this.primary,
          width: 40,
          align: 'center',
          characterSpacing: 0.5,
          lineBreak: false,
        });
        putText(doc, 'Verify student name, class and card status online.', w - 10 - 40, 87, {
          font: this.fonts.regular,
          size: 3.9,
          color: '#7A817B',
          width: 40,
          height: 20,
          align: 'center',
          lineGap: 0.7,
          ellipsis: true,
        });
      }

      this.barcode(11, 143, 138, 4.5, '#222722');
    }
  }

  // ============================================================
  // LUMEN
  // ============================================================

  private lumenFront() {
    const doc = this.doc;
    const w = this.w;
    const h = this.h;
    if (!this.landscape) {
      // Soft brand shapes
      doc.save();
      doc.fillOpacity(0.45);
      doc.circle(-12, h - 18, 44).fill(tint(this.primary, 0.28));
      doc.fillOpacity(0.32);
      doc.circle(w + 4, 14, 46).fill(tint(this.accent, 0.25));
      doc.restore();

      // Primary header with rounded flowing corner
      doc.rect(0, 0, w, 70).fill(this.primary);
      doc.save();
      doc.rect(0, 0, w, 70).clip();
      doc.save();
      doc.fillOpacity(0.22);
      doc.circle(w - 6, 10, 52).fill(this.accent);
      doc.fillOpacity(0.12);
      doc.circle(18, 78, 46).fill('#FFFFFF');
      doc.restore();
      doc.restore();
      // Accent curved band at header bottom
      doc.moveTo(0, 68).quadraticCurveTo(w * 0.5, 84, w, 64).lineTo(w, 70).lineTo(0, 76).closePath().fill(this.accent);

      this.logoBox(10, 10, 23, { bg: '#FFFFFF', radius: 7, pad: 2.7 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.displayBold, 8.2, 5.8, w - 42 - 9, 0);
      putText(doc, this.schoolName, 39, 9, {
        font: this.fonts.displayBold,
        size: nameSize,
        color: this.onPrimary,
        width: w - 39 - 9,
        height: 25,
        lineGap: 0.6,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 39, 35, {
          font: this.fonts.italic,
          size: 4.9,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: w - 39 - 9,
          lineBreak: false,
          ellipsis: true,
        });
      }

      // Offset photo straddling header
      const photoW = 52;
      const photoH = 62;
      const px = (w - photoW) / 2;
      const py = 41;
      doc.roundedRect(px - 3, py - 3, photoW + 6, photoH + 6, 9).fill('#FFFFFF');
      this.photo(px, py, photoW, photoH, { radius: 7, border: tint(this.primary, 0.35), borderWidth: 0.7 });

      // Name + ID pill
      const studentSize = fitText(doc, this.fullName, this.fonts.displayBold, 10, 7.2, w - 20, 0);
      putText(doc, this.fullName, 10, 113, {
        font: this.fonts.displayBold,
        size: studentSize,
        color: '#1E2420',
        width: w - 20,
        align: 'center',
        height: 24,
        lineGap: 1.4,
        ellipsis: true,
      });
      const pillText = `STUDENT ID  ${this.studentNumber}`;
      const pillW = Math.min(w - 36, textWidth(doc, pillText, this.fonts.bold, 5.7) + 16);
      const pillX = (w - pillW) / 2;
      doc.roundedRect(pillX, 139, pillW, 14, 7).fill(this.primary);
      putText(doc, pillText, pillX + 8, 143.2, {
        font: this.fonts.bold,
        size: 5.7,
        color: this.onPrimary,
        width: pillW - 16,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      });

      putText(doc, this.classProgramme, 10, 158, {
        font: this.fonts.bold,
        size: 7,
        color: '#2B322C',
        width: w - 20,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      });
      putText(doc, `Academic Year  ${this.academicYear}${this.gender ? `   ·   ${this.gender}` : ''}`, 10, 167, {
        font: this.fonts.regular,
        size: 5.6,
        color: '#7A817B',
        width: w - 20,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      });

      // Bottom
      this.signature(10, 191, 36, 44, {});
      this.stamp(56, 185, 22);
      this.barcode(10, 224, 94, 5, '#222722');
      if (this.showBarcode) {
        putText(doc, this.cardNumber, 10, 230.5, {
          font: this.fonts.mono,
          size: 4.1,
          color: '#6D746E',
          width: 94,
          lineBreak: false,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        this.qrTile(w - 10 - 38, 190, 38, { radius: 8, pad: 2.7, border: tint(this.primary, 0.5), borderWidth: 0.8 });
        putText(doc, 'SCAN TO VERIFY', w - 10 - 42, 231, {
          font: this.fonts.bold,
          size: 3.8,
          color: this.primary,
          width: 42,
          align: 'center',
          characterSpacing: 0.6,
          lineBreak: false,
        });
      }
    } else {
      // Left brand rail
      doc.rect(0, 0, 68, h).fill(this.primary);
      doc.save();
      doc.rect(0, 0, 68, h).clip();
      doc.save();
      doc.fillOpacity(0.22);
      doc.circle(10, h - 6, 42).fill(this.accent);
      doc.fillOpacity(0.12);
      doc.circle(62, 4, 34).fill('#FFFFFF');
      doc.restore();
      doc.restore();
      doc.rect(66, 0, 2.4, h).fill(this.accent);

      this.logoBox(22, 12, 24, { bg: '#FFFFFF', radius: 7, pad: 2.8 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.displayBold, 6.8, 4.8, 50, 0);
      putText(doc, this.schoolName, 8, 42, {
        font: this.fonts.displayBold,
        size: nameSize,
        color: this.onPrimary,
        width: 52,
        align: 'center',
        height: 39,
        lineGap: 1,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 8, 85, {
          font: this.fonts.italic,
          size: 4.5,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: 52,
          align: 'center',
          height: 22,
          lineGap: 0.8,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        this.qrTile(16, 117, 36, { radius: 6, pad: 2.6, border: '#FFFFFF', borderWidth: 0.9 });
      }

      // Right content
      doc.save();
      doc.fillOpacity(0.55);
      doc.circle(w + 2, 6, 42).fill(tint(this.accent, 0.3));
      doc.restore();

      const photoW = 48;
      const photoH = 58;
      const px = 78;
      const py = 13;
      doc.roundedRect(px - 2.5, py - 2.5, photoW + 5, photoH + 5, 8).fill('#FFFFFF');
      this.photo(px, py, photoW, photoH, { radius: 6, border: tint(this.primary, 0.35), borderWidth: 0.7 });

      const infoX = 134;
      const infoW = w - infoX - 10;
      const studentSize = fitText(doc, this.fullName, this.fonts.displayBold, 10, 7, infoW, 0);
      putText(doc, this.fullName, infoX, 12, {
        font: this.fonts.displayBold,
        size: studentSize,
        color: '#1E2420',
        width: infoW,
        height: 27,
        lineGap: 1.4,
        ellipsis: true,
      });
      const pillText = `ID  ${this.studentNumber}`;
      const pillW = Math.min(infoW, textWidth(doc, pillText, this.fonts.bold, 5.4) + 12);
      doc.roundedRect(infoX, 42, pillW, 13, 6.5).fill(this.primary);
      putText(doc, pillText, infoX + 6, 45.8, {
        font: this.fonts.bold,
        size: 5.4,
        color: this.onPrimary,
        width: pillW - 12,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      });
      putText(doc, 'CLASS / PROGRAMME', infoX, 59.5, {
        font: this.fonts.bold,
        size: 3.9,
        color: '#858C86',
        width: infoW,
        characterSpacing: 0.6,
        lineBreak: false,
      });
      putText(doc, this.classProgramme, infoX, 64.5, {
        font: this.fonts.bold,
        size: 6.4,
        color: '#2B322C',
        width: infoW,
        lineBreak: false,
        ellipsis: true,
      });
      putText(doc, 'ACADEMIC YEAR', infoX, 74.5, {
        font: this.fonts.bold,
        size: 3.9,
        color: '#858C86',
        width: infoW,
        characterSpacing: 0.6,
        lineBreak: false,
      });
      putText(doc, this.academicYear, infoX, 79.5, {
        font: this.fonts.bold,
        size: 6.4,
        color: '#2B322C',
        width: infoW,
        lineBreak: false,
        ellipsis: true,
      });

      // Bottom right content
      this.signature(78, 98, 38, 46, {});
      this.stamp(126, 94, 23);
      this.barcode(78, 137, 106, 5, '#222722');
      if (this.showBarcode) {
        putText(doc, this.cardNumber, 78, 143.5, {
          font: this.fonts.mono,
          size: 4.1,
          color: '#6D746E',
          width: 106,
          lineBreak: false,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        // QR moved onto rail bottom in landscape
      }
    }
  }

  private lumenBack() {
    const doc = this.doc;
    const w = this.w;
    const h = this.h;
    if (!this.landscape) {
      doc.rect(0, 0, w, 38).fill(this.primary);
      doc.save();
      doc.rect(0, 0, w, 38).clip();
      doc.save();
      doc.fillOpacity(0.2);
      doc.circle(w - 6, 4, 40).fill(this.accent);
      doc.restore();
      doc.restore();
      doc.rect(0, 38, w, 2.4).fill(this.accent);
      this.logoBox(9, 9, 19, { bg: '#FFFFFF', radius: 6, pad: 2.1 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.displayBold, 7.5, 5.4, w - 32 - 9, 0);
      putText(doc, this.schoolName, 32, 9, {
        font: this.fonts.displayBold,
        size: nameSize,
        color: this.onPrimary,
        width: w - 32 - 9,
        height: 16,
        lineGap: 0.4,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 32, 24.5, {
          font: this.fonts.italic,
          size: 4.6,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: w - 32 - 9,
          lineBreak: false,
          ellipsis: true,
        });
      }

      putText(doc, 'SCHOOL CONTACT', 10, 47, {
        font: this.fonts.bold,
        size: 4.3,
        color: shade(this.accent, 0.08),
        width: w - 20,
        characterSpacing: 1,
        lineBreak: false,
      });
      let cy = 54;
      for (const [label, value] of [
        ['Address', this.address],
        ['Phone', this.phone],
        ['Email', this.email],
      ] as [string, string][]) {
        if (!value) continue;
        cy = putText(doc, `${label}:  ${value}`, 10, cy, {
          font: this.fonts.regular,
          size: 5.2,
          color: '#333A34',
          width: w - 20,
          height: 8,
          lineBreak: false,
          ellipsis: true,
        });
        cy += 1.5;
      }

      putText(doc, this.statement, 10, 82, {
        font: this.fonts.regular,
        size: 5.2,
        color: '#4B524C',
        width: w - 20,
        height: 24,
        lineGap: 1.3,
        ellipsis: true,
      });

      if (this.showEmergency && this.emergency) {
        const ey = Math.max(cy + 2, 110);
        doc.roundedRect(10, ey, w - 20, 24, 6).fill(tint(this.accent, 0.86));
        putText(doc, 'EMERGENCY CONTACT', 16, ey + 4.5, {
          font: this.fonts.bold,
          size: 4,
          color: shade(this.accent, 0.35),
          width: w - 32,
          characterSpacing: 0.8,
          lineBreak: false,
        });
        putText(doc, this.emergencyText(), 16, ey + 10.5, {
          font: this.fonts.bold,
          size: 5.2,
          color: '#34302A',
          width: w - 32,
          height: 11,
          lineGap: 0.6,
          ellipsis: true,
        });
      }

      // Bento tiles
      const tileY = 139;
      const tileW = (w - 20 - 4) / 2;
      const tiles: [string, string][] = [
        ['CARD NO.', this.cardNumber],
        ['ISSUED', this.issueDate],
        ['EXPIRES', this.expiryDate || 'No expiry'],
        ['ACADEMIC YEAR', this.academicYear],
      ];
      tiles.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const tx = 10 + col * (tileW + 4);
        const ty = tileY + row * 25.5;
        doc.roundedRect(tx, ty, tileW, 22, 5).fill(row === 0 ? tint(this.primary, 0.93) : tint(this.accent, 0.88));
        putText(doc, label, tx + 6, ty + 4.2, {
          font: this.fonts.bold,
          size: 3.8,
          color: row === 0 ? shade(this.primary, 0.05) : shade(this.accent, 0.35),
          width: tileW - 12,
          characterSpacing: 0.6,
          lineBreak: false,
        });
        putText(doc, value, tx + 6, ty + 10.4, {
          font: this.fonts.bold,
          size: 5.3,
          color: '#242A25',
          width: tileW - 12,
          lineBreak: false,
          ellipsis: true,
        });
      });

      this.signature(10, 195, 36, 44, {});
      this.stamp(55, 190, 22);
      this.barcode(10, 226, 94, 5, '#222722');
      if (this.showBarcode) {
        putText(doc, this.cardNumber, 10, 232.5, {
          font: this.fonts.mono,
          size: 4.1,
          color: '#6D746E',
          width: 94,
          lineBreak: false,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        this.qrTile(w - 10 - 39, 191, 39, { radius: 8, pad: 2.8, border: tint(this.primary, 0.5), borderWidth: 0.8 });
      }
    } else {
      // Left brand rail (same as front for consistency)
      doc.rect(0, 0, 68, h).fill(this.primary);
      doc.save();
      doc.rect(0, 0, 68, h).clip();
      doc.save();
      doc.fillOpacity(0.22);
      doc.circle(10, h - 6, 42).fill(this.accent);
      doc.fillOpacity(0.12);
      doc.circle(62, 4, 34).fill('#FFFFFF');
      doc.restore();
      doc.restore();
      doc.rect(66, 0, 2.4, h).fill(this.accent);
      this.logoBox(22, 12, 24, { bg: '#FFFFFF', radius: 7, pad: 2.8 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.displayBold, 6.6, 4.7, 50, 0);
      putText(doc, this.schoolName, 8, 42, {
        font: this.fonts.displayBold,
        size: nameSize,
        color: this.onPrimary,
        width: 52,
        align: 'center',
        height: 38,
        lineGap: 1,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 8, 85, {
          font: this.fonts.italic,
          size: 4.5,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: 52,
          align: 'center',
          height: 22,
          lineGap: 0.8,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        this.qrTile(16, 117, 36, { radius: 6, pad: 2.6, border: '#FFFFFF', borderWidth: 0.9 });
      }

      // Contact & statement
      putText(doc, 'CONTACT', 76, 12, {
        font: this.fonts.bold,
        size: 4.2,
        color: shade(this.accent, 0.08),
        width: 112,
        characterSpacing: 1,
        lineBreak: false,
      });
      const contact = [this.address, this.phone, this.email].filter(Boolean).join('  ·  ');
      putText(doc, contact, 76, 18, {
        font: this.fonts.regular,
        size: 5,
        color: '#333A34',
        width: 112,
        height: 19,
        lineGap: 1.1,
        ellipsis: true,
      });
      putText(doc, this.statement, 76, 40, {
        font: this.fonts.regular,
        size: 5,
        color: '#4B524C',
        width: 112,
        height: 19,
        lineGap: 1.2,
        ellipsis: true,
      });
      let tileStart = 63;
      if (this.showEmergency && this.emergency) {
        doc.roundedRect(76, 62, 112, 20, 5).fill(tint(this.accent, 0.86));
        putText(doc, 'EMERGENCY CONTACT', 81, 65.5, {
          font: this.fonts.bold,
          size: 3.8,
          color: shade(this.accent, 0.35),
          width: 102,
          characterSpacing: 0.7,
          lineBreak: false,
        });
        putText(doc, this.emergencyText(), 81, 70.5, {
          font: this.fonts.bold,
          size: 4.8,
          color: '#34302A',
          width: 102,
          height: 9,
          lineBreak: false,
          ellipsis: true,
        });
        tileStart = 86;
      }
      const tileW = (112 - 4) / 2;
      const tiles: [string, string][] = [
        ['CARD NO.', this.cardNumber],
        ['ISSUED', this.issueDate],
        ['EXPIRES', this.expiryDate || 'No expiry'],
        ['ACADEMIC YEAR', this.academicYear],
      ];
      tiles.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const tx = 76 + col * (tileW + 4);
        const ty = tileStart + row * 22;
        doc.roundedRect(tx, ty, tileW, 19, 4.5).fill(row === 0 ? tint(this.primary, 0.93) : tint(this.accent, 0.88));
        putText(doc, label, tx + 5, ty + 3.3, {
          font: this.fonts.bold,
          size: 3.6,
          color: row === 0 ? shade(this.primary, 0.05) : shade(this.accent, 0.35),
          width: tileW - 10,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, tx + 5, ty + 8.8, {
          font: this.fonts.bold,
          size: 4.9,
          color: '#242A25',
          width: tileW - 10,
          lineBreak: false,
          ellipsis: true,
        });
      });

      // Signature / stamp / barcode bottom
      this.signature(76, 111, 36, 44, {});
      this.stamp(121, 107, 22);
      this.barcode(76, 140, 112, 4.5, '#222722');
      if (this.showQr) {
        // QR already on rail bottom
      }
    }
  }

  // ============================================================
  // HERITAGE
  // ============================================================

  private heritageFrame() {
    const doc = this.doc;
    const w = this.w;
    const h = this.h;
    doc.rect(0, 0, w, h).fill('#FBF7EE');
    doc.roundedRect(4.5, 4.5, w - 9, h - 9, 6).strokeColor(this.primary).lineWidth(0.9).stroke();
    doc.roundedRect(8.2, 8.2, w - 16.4, h - 16.4, 4).strokeColor(tint(this.accent, 0.25)).lineWidth(0.45).stroke();
    // tiny corner ornaments
    const corners: [number, number][] = [
      [8.2, 8.2],
      [w - 8.2, 8.2],
      [8.2, h - 8.2],
      [w - 8.2, h - 8.2],
    ];
    corners.forEach(([cx, cy]) => {
      doc.save();
      doc.translate(cx, cy);
      doc.rotate(45);
      doc.rect(-1.5, -1.5, 3, 3).fill(tint(this.accent, 0.15));
      doc.restore();
    });
  }

  private heritageOrnament(centerX: number, y: number, halfWidth: number) {
    drawRule(this.doc, centerX - halfWidth, y, centerX - 5, tint(this.accent, 0.15), 0.55);
    drawRule(this.doc, centerX + 5, y, centerX + halfWidth, tint(this.accent, 0.15), 0.55);
    this.doc.save();
    this.doc.translate(centerX, y);
    this.doc.rotate(45);
    this.doc.rect(-1.6, -1.6, 3.2, 3.2).fill(this.accent);
    this.doc.restore();
  }

  private heritageFront() {
    const doc = this.doc;
    const w = this.w;
    const h = this.h;
    if (!this.landscape) {
      this.heritageFrame();
      // crest/logo centered
      const size = 28;
      const lx = (w - size) / 2;
      if (this.showLogo) {
        if (this.images.logo) {
          drawImageContain(doc, this.images.logo, lx, 14, size, size);
        } else {
          doc.circle(w / 2, 14 + size / 2, size / 2 - 2).strokeColor(this.primary).lineWidth(0.8).stroke();
          doc.circle(w / 2, 14 + size / 2, size / 2 - 5).strokeColor(tint(this.accent, 0.2)).lineWidth(0.4).stroke();
          putText(doc, this.initials(this.schoolName), lx, 22, {
            font: this.fonts.displayBold,
            size: 9.5,
            color: this.primary,
            width: size,
            align: 'center',
            lineBreak: false,
          });
        }
      }
      const nameSize = fitText(doc, this.schoolName, this.fonts.displayBold, 7.6, 5.2, w - 26, 0.6);
      let ny = putText(doc, this.schoolName, 12, 46, {
        font: this.fonts.displayBold,
        size: nameSize,
        color: shade(this.primary, 0.1),
        width: w - 24,
        align: 'center',
        characterSpacing: 0.6,
        height: 19,
        lineGap: 0.6,
        ellipsis: true,
      });
      this.heritageOrnament(w / 2, 69, 34);
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 14, 74, {
          font: this.fonts.italic,
          size: 5,
          color: shade(this.accent, 0.22),
          width: w - 28,
          align: 'center',
          lineBreak: false,
          ellipsis: true,
        });
      }

      // Formal photo with double frame
      const photoW = 53;
      const photoH = 62;
      const px = (w - photoW) / 2;
      const py = 87;
      doc.rect(px - 3, py - 3, photoW + 6, photoH + 6).fill('#FFFFFF');
      doc.rect(px - 3, py - 3, photoW + 6, photoH + 6).strokeColor(this.primary).lineWidth(0.8).stroke();
      doc.rect(px - 1.2, py - 1.2, photoW + 2.4, photoH + 2.4).strokeColor(tint(this.accent, 0.2)).lineWidth(0.4).stroke();
      this.photo(px, py, photoW, photoH, { radius: 0.8, border: tint(this.primary, 0.55), borderWidth: 0.6 });

      // Student name
      const studentSize = fitText(doc, this.fullName, this.fonts.displayBold, 10, 7, w - 24, 0.3);
      putText(doc, this.fullName, 12, 156, {
        font: this.fonts.displayBold,
        size: studentSize,
        color: '#26241F',
        width: w - 24,
        align: 'center',
        height: 24,
        lineGap: 1.4,
        ellipsis: true,
      });
      this.heritageOrnament(w / 2, 182, 30);

      // Details 2x2
      const fields: [string, string][] = [
        ['STUDENT ID', this.studentNumber],
        ['CLASS / PROGRAMME', this.classProgramme],
        ['ACADEMIC YEAR', this.academicYear],
        ['GENDER', this.gender || '—'],
      ];
      const colW = (w - 24) / 2;
      fields.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const fx = 12 + col * colW + (col === 0 ? 2 : 6);
        const fy = 187 + row * 13.5;
        putText(doc, label, fx, fy, {
          font: this.fonts.bold,
          size: 3.8,
          color: shade(this.accent, 0.18),
          width: colW - 10,
          align: col === 0 ? 'left' : 'left',
          characterSpacing: 0.7,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, fx, fy + 4.8, {
          font: this.fonts.bold,
          size: 5.6,
          color: '#292722',
          width: colW - 10,
          lineBreak: false,
          ellipsis: true,
        });
      });

      // Bottom
      this.signature(14, 210, 34, 44, { lineColor: '#9B8F79', labelColor: '#6E675A', nameColor: '#2A2823' });
      this.stamp(60, 203, 21);
      this.barcode(14, 231, 86, 4.5, '#2D2B26');
      if (this.showQr) {
        doc.roundedRect(w - 14 - 31, 201, 31, 31, 2).fill('#FFFFFF');
        doc.roundedRect(w - 14 - 31, 201, 31, 31, 2).strokeColor(this.primary).lineWidth(0.7).stroke();
        this.qrTile(w - 14 - 29, 203, 27, { radius: 1, pad: 2, border: null as any });
      }
    } else {
      this.heritageFrame();
      const size = 23;
      if (this.showLogo) {
        if (this.images.logo) {
          drawImageContain(doc, this.images.logo, 15, 13, size, size);
        } else {
          doc.circle(15 + size / 2, 13 + size / 2, size / 2 - 1.5).strokeColor(this.primary).lineWidth(0.7).stroke();
          putText(doc, this.initials(this.schoolName), 15, 19, {
            font: this.fonts.displayBold,
            size: 8,
            color: this.primary,
            width: size,
            align: 'center',
            lineBreak: false,
          });
        }
      }
      const nameSize = fitText(doc, this.schoolName, this.fonts.displayBold, 8.4, 5.6, 135, 0.5);
      const hx = this.showLogo ? 43 : 16;
      putText(doc, this.schoolName, hx, 13, {
        font: this.fonts.displayBold,
        size: nameSize,
        color: shade(this.primary, 0.1),
        width: w - hx - 14,
        characterSpacing: 0.4,
        height: 18,
        lineGap: 0.5,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, hx, 31, {
          font: this.fonts.italic,
          size: 4.8,
          color: shade(this.accent, 0.22),
          width: w - hx - 14,
          lineBreak: false,
          ellipsis: true,
        });
      }
      this.heritageOrnament(126, 45, 48);

      // Formal photo
      const photoW = 48;
      const photoH = 58;
      const px = 18;
      const py = 51;
      doc.rect(px - 3, py - 3, photoW + 6, photoH + 6).fill('#FFFFFF');
      doc.rect(px - 3, py - 3, photoW + 6, photoH + 6).strokeColor(this.primary).lineWidth(0.8).stroke();
      doc.rect(px - 1.2, py - 1.2, photoW + 2.4, photoH + 2.4).strokeColor(tint(this.accent, 0.2)).lineWidth(0.4).stroke();
      this.photo(px, py, photoW, photoH, { radius: 0.8, border: tint(this.primary, 0.55), borderWidth: 0.6 });

      // Student name & fields
      const infoX = 78;
      const infoW = w - infoX - 14;
      const studentSize = fitText(doc, this.fullName, this.fonts.displayBold, 11, 7.6, infoW, 0.3);
      putText(doc, this.fullName, infoX, 50, {
        font: this.fonts.displayBold,
        size: studentSize,
        color: '#26241F',
        width: infoW,
        height: 25,
        lineGap: 1.4,
        ellipsis: true,
      });
      this.heritageOrnament(126, 79, 40);
      const fields: [string, string][] = [
        ['STUDENT ID', this.studentNumber],
        ['CLASS / PROGRAMME', this.classProgramme],
        ['ACADEMIC YEAR', this.academicYear],
        ['GENDER', this.gender || '—'],
      ];
      const colW = infoW / 2;
      fields.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const fx = infoX + col * colW;
        const fy = 84 + row * 13;
        putText(doc, label, fx, fy, {
          font: this.fonts.bold,
          size: 3.7,
          color: shade(this.accent, 0.18),
          width: colW - 6,
          characterSpacing: 0.6,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, fx, fy + 4.9, {
          font: this.fonts.bold,
          size: 5.6,
          color: '#292722',
          width: colW - 6,
          lineBreak: false,
          ellipsis: true,
        });
      });

      // QR right
      if (this.showQr) {
        doc.rect(w - 14 - 34, 86, 34, 34).fill('#FFFFFF');
        doc.rect(w - 14 - 34, 86, 34, 34).strokeColor(this.primary).lineWidth(0.7).stroke();
        this.qrTile(w - 14 - 32, 88, 30, { radius: 1, pad: 2 });
        putText(doc, 'VERIFY', w - 14 - 36, 122, {
          font: this.fonts.bold,
          size: 3.7,
          color: shade(this.accent, 0.25),
          width: 36,
          align: 'center',
          characterSpacing: 0.7,
          lineBreak: false,
        });
      }
      // Bottom
      this.signature(18, 113, 34, 44, { lineColor: '#9B8F79', labelColor: '#6E675A', nameColor: '#2A2823' });
      this.stamp(64, 110, 21);
      this.barcode(18, 139, 70, 4.2, '#2D2B26');
    }
  }

  private heritageBack() {
    const doc = this.doc;
    const w = this.w;
    const h = this.h;
    if (!this.landscape) {
      this.heritageFrame();
      const size = 23;
      if (this.showLogo) {
        if (this.images.logo) {
          drawImageContain(doc, this.images.logo, (w - size) / 2, 13, size, size);
        } else {
          doc.circle(w / 2, 13 + size / 2, size / 2 - 1.5).strokeColor(this.primary).lineWidth(0.7).stroke();
          putText(doc, this.initials(this.schoolName), (w - size) / 2, 19, {
            font: this.fonts.displayBold,
            size: 8,
            color: this.primary,
            width: size,
            align: 'center',
            lineBreak: false,
          });
        }
      }
      const nameSize = fitText(doc, this.schoolName, this.fonts.displayBold, 7.4, 5.2, w - 26, 0.5);
      putText(doc, this.schoolName, 12, 40, {
        font: this.fonts.displayBold,
        size: nameSize,
        color: shade(this.primary, 0.1),
        width: w - 24,
        align: 'center',
        characterSpacing: 0.5,
        height: 16,
        lineGap: 0.4,
        ellipsis: true,
      });
      this.heritageOrnament(w / 2, 60, 34);
      const contactBits = [
        this.address,
        [this.phone, this.email].filter(Boolean).join('  ·  '),
      ].filter(Boolean);
      let cy = 66;
      contactBits.forEach((line) => {
        cy = putText(doc, line, 12, cy, {
          font: this.fonts.regular,
          size: 4.8,
          color: '#555147',
          width: w - 24,
          align: 'center',
          height: 10,
          lineGap: 0.7,
          ellipsis: true,
        });
        cy += 1.5;
      });

      // Statement box
      const boxY = 94;
      const boxH = 30;
      doc.rect(17, boxY, w - 34, boxH).strokeColor(tint(this.accent, 0.45)).lineWidth(0.45).stroke();
      putText(doc, this.statement, 22, boxY + 5, {
        font: this.fonts.italic,
        size: 5,
        color: '#4B463D',
        width: w - 44,
        height: 20,
        align: 'center',
        lineGap: 1.2,
        ellipsis: true,
      });

      if (this.showEmergency && this.emergency) {
        putText(doc, 'EMERGENCY CONTACT', 18, 130, {
          font: this.fonts.bold,
          size: 3.9,
          color: shade(this.accent, 0.22),
          width: w - 36,
          align: 'center',
          characterSpacing: 0.9,
          lineBreak: false,
        });
        putText(doc, this.emergencyText(), 18, 135.5, {
          font: this.fonts.regular,
          size: 5,
          color: '#38352F',
          width: w - 36,
          align: 'center',
          height: 11,
          lineGap: 0.6,
          ellipsis: true,
        });
      }

      // QR framed left
      if (this.showQr) {
        doc.rect(17, 168, 38, 38).fill('#FFFFFF');
        doc.rect(17, 168, 38, 38).strokeColor(this.primary).lineWidth(0.75).stroke();
        doc.rect(19.4, 170.4, 33.2, 33.2).strokeColor(tint(this.accent, 0.3)).lineWidth(0.35).stroke();
        this.qrTile(21, 172, 30, { radius: 0.5, pad: 2 });
        putText(doc, 'SCAN TO VERIFY', 15, 209.5, {
          font: this.fonts.bold,
          size: 3.9,
          color: this.primary,
          width: 42,
          align: 'center',
          characterSpacing: 0.6,
          lineBreak: false,
        });
        putText(doc, 'Scan the code to confirm student identity and card status online.', 14, 215.5, {
          font: this.fonts.regular,
          size: 3.9,
          color: '#777064',
          width: 44,
          align: 'center',
          height: 19,
          lineGap: 0.7,
          ellipsis: true,
        });
      }

      // Right column metadata + signature
      const rx = 72;
      const rw = w - rx - 14;
      const meta: [string, string][] = [
        ['CARD NO.', this.cardNumber],
        ['ISSUED', this.issueDate],
        ['EXPIRES', this.expiryDate || 'No expiry'],
        ['ACADEMIC YEAR', this.academicYear],
      ];
      meta.forEach(([label, value], index) => {
        const fy = 166 + index * 10.5;
        putText(doc, label, rx, fy, {
          font: this.fonts.bold,
          size: 3.7,
          color: shade(this.accent, 0.22),
          width: rw,
          characterSpacing: 0.6,
          lineBreak: false,
        });
        putText(doc, value, rx + 34, fy - 0.7, {
          font: this.fonts.bold,
          size: 5.1,
          color: '#2B2924',
          width: rw - 34,
          lineBreak: false,
          ellipsis: true,
        });
        if (index < 3) drawRule(doc, rx, fy + 8.4, rx + rw, tint(this.accent, 0.55), 0.35);
      });
      this.signature(rx, 207, 34, 44, { lineColor: '#9B8F79', labelColor: '#6E675A', nameColor: '#2A2823' });
      this.stamp(rx + 44, 198, 20);
      this.barcode(rx, 231, rw, 4.2, '#2D2B26');
    } else {
      this.heritageFrame();
      // Left top header
      const size = 22;
      if (this.showLogo) {
        if (this.images.logo) {
          drawImageContain(doc, this.images.logo, 16, 13, size, size);
        } else {
          doc.circle(16 + size / 2, 13 + size / 2, size / 2 - 1.5).strokeColor(this.primary).lineWidth(0.7).stroke();
          putText(doc, this.initials(this.schoolName), 16, 19, {
            font: this.fonts.displayBold,
            size: 7.5,
            color: this.primary,
            width: size,
            align: 'center',
            lineBreak: false,
          });
        }
      }
      const hx = 43;
      const nameSize = fitText(doc, this.schoolName, this.fonts.displayBold, 8, 5.4, 100, 0.4);
      putText(doc, this.schoolName, hx, 13, {
        font: this.fonts.displayBold,
        size: nameSize,
        color: shade(this.primary, 0.1),
        width: 102,
        characterSpacing: 0.4,
        height: 19,
        lineGap: 0.5,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, hx, 31.5, {
          font: this.fonts.italic,
          size: 4.8,
          color: shade(this.accent, 0.22),
          width: 102,
          lineBreak: false,
          ellipsis: true,
        });
      }
      const contact = [this.address, [this.phone, this.email].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
      putText(doc, contact, hx, 38, {
        font: this.fonts.regular,
        size: 4.5,
        color: '#555147',
        width: 102,
        height: 17,
        lineGap: 0.8,
        ellipsis: true,
      });

      // Statement box
      doc.rect(16, 59, 124, 31).strokeColor(tint(this.accent, 0.45)).lineWidth(0.45).stroke();
      putText(doc, this.statement, 21, 63.5, {
        font: this.fonts.italic,
        size: 4.9,
        color: '#4B463D',
        width: 114,
        height: 22,
        align: 'center',
        lineGap: 1.1,
        ellipsis: true,
      });

      if (this.showEmergency && this.emergency) {
        putText(doc, 'EMERGENCY CONTACT', 16, 95, {
          font: this.fonts.bold,
          size: 3.7,
          color: shade(this.accent, 0.22),
          width: 124,
          characterSpacing: 0.8,
          lineBreak: false,
        });
        putText(doc, this.emergencyText(), 16, 100, {
          font: this.fonts.regular,
          size: 4.9,
          color: '#38352F',
          width: 124,
          height: 10,
          lineGap: 0.6,
          ellipsis: true,
        });
      }

      // QR framed bottom-left + instructions
      if (this.showQr) {
        doc.rect(16, 112, 34, 34).fill('#FFFFFF');
        doc.rect(16, 112, 34, 34).strokeColor(this.primary).lineWidth(0.7).stroke();
        this.qrTile(19, 115, 28, { radius: 0.5, pad: 2 });
        putText(doc, 'VERIFICATION', 55, 113, {
          font: this.fonts.bold,
          size: 3.9,
          color: this.primary,
          width: 82,
          characterSpacing: 0.7,
          lineBreak: false,
        });
        putText(doc, 'Scan the QR code to verify this card online. The page shows only the student name, ID, class and card status.', 55, 119, {
          font: this.fonts.regular,
          size: 4.5,
          color: '#5D574D',
          width: 82,
          height: 26,
          lineGap: 1,
          ellipsis: true,
        });
      }

      // Right metadata + signature
      const rx = 150;
      const rw = w - rx - 15;
      const meta: [string, string][] = [
        ['CARD NO.', this.cardNumber],
        ['ISSUED', this.issueDate],
        ['EXPIRES', this.expiryDate || 'No expiry'],
        ['ACADEMIC YEAR', this.academicYear],
      ];
      meta.forEach(([label, value], index) => {
        const fy = 15 + index * 12.5;
        putText(doc, label, rx, fy, {
          font: this.fonts.bold,
          size: 3.7,
          color: shade(this.accent, 0.22),
          width: rw,
          characterSpacing: 0.6,
          lineBreak: false,
        });
        putText(doc, value, rx, fy + 4.8, {
          font: this.fonts.bold,
          size: 5.4,
          color: '#2B2924',
          width: rw,
          lineBreak: false,
          ellipsis: true,
        });
        if (index < 3) drawRule(doc, rx, fy + 10.7, rx + rw, tint(this.accent, 0.55), 0.35);
      });
      this.signature(rx, 82, 36, 44, { lineColor: '#9B8F79', labelColor: '#6E675A', nameColor: '#2A2823' });
      this.stamp(rx + 48, 76, 21);
      this.barcode(rx, 124, rw, 5, '#2D2B26');
    }
  }

  // ============================================================
  // PULSE
  // ============================================================

  private pulseFront() {
    const doc = this.doc;
    const w = this.w;
    const h = this.h;
    if (!this.landscape) {
      // Slanted primary header + accent stripe
      doc.moveTo(0, 0).lineTo(w, 0).lineTo(w, 46).lineTo(0, 64).closePath().fill(this.primary);
      doc.moveTo(0, 64).lineTo(w, 46).lineTo(w, 50).lineTo(0, 68).closePath().fill(this.accent);
      doc.save();
      doc.moveTo(0, 0).lineTo(w, 0).lineTo(w, 46).lineTo(0, 64).closePath().clip();
      doc.save();
      doc.fillOpacity(0.16);
      doc.circle(w - 10, 4, 38).fill('#FFFFFF');
      doc.restore();
      doc.restore();

      this.logoBox(10, 10, 24, { bg: '#FFFFFF', radius: 6, pad: 2.8 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.bold, 8.2, 5.7, w - 42 - 10, 0);
      putText(doc, this.schoolName, 41, 9.5, {
        font: this.fonts.bold,
        size: nameSize,
        color: this.onPrimary,
        width: w - 41 - 10,
        height: 22,
        lineGap: 0.6,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 41, 34.5, {
          font: this.fonts.italic,
          size: 4.8,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: w - 41 - 10,
          lineBreak: false,
          ellipsis: true,
        });
      }

      // Photo with offset accent tile
      const photoW = 46;
      const photoH = 56;
      const px = 12;
      const py = 78;
      doc.roundedRect(px + 3, py + 3, photoW, photoH, 9).fill(tint(this.accent, 0.35));
      doc.roundedRect(px - 2, py - 2, photoW + 4, photoH + 4, 10).fill('#FFFFFF');
      this.photo(px, py, photoW, photoH, { radius: 8, border: this.accent, borderWidth: 1.4 });

      // Name & ID beside photo
      const infoX = 66;
      const infoW = w - infoX - 10;
      const studentSize = fitText(doc, this.fullName, this.fonts.displayBold, 8.8, 6.3, infoW, 0);
      putText(doc, this.fullName, infoX, 75, {
        font: this.fonts.displayBold,
        size: studentSize,
        color: '#1D231F',
        width: infoW,
        height: 30,
        lineGap: 1.2,
        ellipsis: true,
      });
      const idText = `ID  ${this.studentNumber}`;
      const idW = Math.min(infoW, textWidth(doc, idText, this.fonts.bold, 5.5) + 12);
      doc.roundedRect(infoX, 107, idW, 13, 6.5).fill(this.primary);
      putText(doc, idText, infoX + 6, 110.8, {
        font: this.fonts.bold,
        size: 5.5,
        color: this.onPrimary,
        width: idW - 12,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      });
      if (this.gender) {
        putText(doc, this.gender.toUpperCase(), infoX + idW + 4, 111.5, {
          font: this.fonts.bold,
          size: 4.4,
          color: '#8A918B',
          width: Math.max(0, infoW - idW - 4),
          lineBreak: false,
          ellipsis: true,
        });
      }

      // Info tiles
      const tileY = 143;
      const tileW = (w - 20 - 4) / 2;
      const tilePairs: [string, string][] = [
        ['CLASS / PROGRAMME', this.classProgramme],
        ['ACADEMIC YEAR', this.academicYear],
      ];
      tilePairs.forEach(([label, value], index) => {
        const tx = 10 + index * (tileW + 4);
        doc.roundedRect(tx, tileY, tileW, 25, 6).fill(index === 0 ? tint(this.primary, 0.92) : tint(this.accent, 0.86));
        putText(doc, label, tx + 6, tileY + 4.4, {
          font: this.fonts.bold,
          size: 3.8,
          color: index === 0 ? shade(this.primary, 0.06) : shade(this.accent, 0.35),
          width: tileW - 12,
          characterSpacing: 0.6,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, tx + 6, tileY + 10.8, {
          font: this.fonts.bold,
          size: 5.4,
          color: '#25302A',
          width: tileW - 12,
          lineBreak: false,
          ellipsis: true,
        });
      });

      // Bottom
      this.signature(10, 180, 35, 43, {});
      this.stamp(56, 175, 22);
      this.barcode(10, 224, 94, 5, '#222722');
      if (this.showBarcode) {
        putText(doc, this.cardNumber, 10, 230.5, {
          font: this.fonts.mono,
          size: 4.1,
          color: '#6D746E',
          width: 94,
          lineBreak: false,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        // corner-bracket QR tile
        doc.roundedRect(w - 10 - 38, 178, 38, 38, 7).fill('#FFFFFF');
        doc.roundedRect(w - 10 - 38, 178, 38, 38, 7).strokeColor(this.primary).lineWidth(0.8).stroke();
        this.qrTile(w - 10 - 35, 181, 32, { radius: 4, pad: 2 });
        // accent brackets
        const bx = w - 10 - 38;
        const by = 178;
        doc.rect(bx - 1.5, by - 1.5, 10, 2).fill(this.accent);
        doc.rect(bx - 1.5, by - 1.5, 2, 10).fill(this.accent);
        doc.rect(bx + 38 - 6.5, by + 38 - 0.5, 8, 2).fill(this.accent);
        doc.rect(bx + 38 - 1.5, by + 38 - 8.5, 2, 8).fill(this.accent);
        putText(doc, 'VERIFY', w - 10 - 41, 218, {
          font: this.fonts.bold,
          size: 3.8,
          color: this.primary,
          width: 41,
          align: 'center',
          characterSpacing: 0.7,
          lineBreak: false,
        });
      }
    } else {
      // Slanted left panel
      doc.moveTo(0, 0).lineTo(86, 0).lineTo(70, h).lineTo(0, h).closePath().fill(this.primary);
      doc.moveTo(86, 0).lineTo(90.5, 0).lineTo(74.5, h).lineTo(70, h).closePath().fill(this.accent);
      doc.save();
      doc.moveTo(0, 0).lineTo(86, 0).lineTo(70, h).lineTo(0, h).closePath().clip();
      doc.save();
      doc.fillOpacity(0.18);
      doc.circle(8, h - 8, 42).fill('#FFFFFF');
      doc.restore();
      doc.restore();

      this.logoBox(11, 11, 23, { bg: '#FFFFFF', radius: 6, pad: 2.7 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.bold, 6.6, 4.7, 52, 0);
      putText(doc, this.schoolName, 7, 41, {
        font: this.fonts.bold,
        size: nameSize,
        color: this.onPrimary,
        width: 54,
        align: 'center',
        height: 40,
        lineGap: 1,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 7, 86, {
          font: this.fonts.italic,
          size: 4.5,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: 54,
          align: 'center',
          height: 28,
          lineGap: 0.8,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        this.qrTile(17, 116, 35, { radius: 5, pad: 2.5, border: '#FFFFFF', borderWidth: 0.9 });
      }

      // Photo
      const photoW = 46;
      const photoH = 55;
      const px = 96;
      const py = 12;
      doc.roundedRect(px + 3, py + 3, photoW, photoH, 9).fill(tint(this.accent, 0.35));
      doc.roundedRect(px - 2, py - 2, photoW + 4, photoH + 4, 10).fill('#FFFFFF');
      this.photo(px, py, photoW, photoH, { radius: 8, border: this.accent, borderWidth: 1.3 });

      // Name & info right of photo
      const infoX = 148;
      const infoW = w - infoX - 10;
      const studentSize = fitText(doc, this.fullName, this.fonts.displayBold, 8.8, 6.2, infoW, 0);
      putText(doc, this.fullName, infoX, 10, {
        font: this.fonts.displayBold,
        size: studentSize,
        color: '#1D231F',
        width: infoW,
        height: 26,
        lineGap: 1.2,
        ellipsis: true,
      });
      const idText = `ID  ${this.studentNumber}`;
      const idW = Math.min(infoW, textWidth(doc, idText, this.fonts.bold, 5.2) + 10);
      doc.roundedRect(infoX, 39, idW, 12, 6).fill(this.primary);
      putText(doc, idText, infoX + 5, 42.3, {
        font: this.fonts.bold,
        size: 5.2,
        color: this.onPrimary,
        width: idW - 10,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      });
      putText(doc, 'CLASS / PROGRAMME', infoX, 55.5, {
        font: this.fonts.bold,
        size: 3.6,
        color: '#858C86',
        width: infoW,
        lineBreak: false,
        elision: false as any,
      } as any);
      putText(doc, this.classProgramme, infoX, 60.2, {
        font: this.fonts.bold,
        size: 5.8,
        color: '#28312B',
        width: infoW,
        lineBreak: false,
        ellipsis: true,
      });
      putText(doc, 'ACADEMIC YEAR', infoX, 69.5, {
        font: this.fonts.bold,
        size: 3.6,
        color: '#858C86',
        width: infoW,
        lineBreak: false,
      });
      putText(doc, this.academicYear, infoX, 74.2, {
        font: this.fonts.bold,
        size: 5.8,
        color: '#28312B',
        width: infoW,
        lineBreak: false,
        ellipsis: true,
      });

      // Bottom right area
      this.signature(96, 98, 34, 44, {});
      this.stamp(143, 94, 22);
      this.barcode(96, 139, 104, 4.8, '#222722');
      if (this.showBarcode) {
        putText(doc, this.cardNumber, 96, 145, {
          font: this.fonts.mono,
          size: 3.9,
          color: '#6D746E',
          width: 104,
          lineBreak: false,
          ellipsis: true,
        });
      }
    }
  }

  private pulseBack() {
    const doc = this.doc;
    const w = this.w;
    const h = this.h;
    if (!this.landscape) {
      doc.rect(0, 0, w, 37).fill(this.primary);
      doc.rect(0, 37, w, 2.2).fill(this.accent);
      doc.save();
      doc.rect(0, 0, w, 37).clip();
      doc.save();
      doc.fillOpacity(0.16);
      doc.circle(w - 8, 4, 38).fill('#FFFFFF');
      doc.restore();
      doc.restore();
      this.logoBox(9, 8.5, 19, { bg: '#FFFFFF', radius: 5, pad: 2.1 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.bold, 7.6, 5.4, w - 32 - 9, 0);
      putText(doc, this.schoolName, 32, 8.5, {
        font: this.fonts.bold,
        size: nameSize,
        color: this.onPrimary,
        width: w - 32 - 9,
        height: 15,
        lineGap: 0.4,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 32, 24, {
          font: this.fonts.italic,
          size: 4.6,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: w - 32 - 9,
          lineBreak: false,
          ellipsis: true,
        });
      }

      putText(doc, 'CONTACT', 10, 46, {
        font: this.fonts.bold,
        size: 4.1,
        color: shade(this.accent, 0.1),
        width: w - 20,
        characterSpacing: 1,
        lineBreak: false,
      });
      let cy = 53;
      for (const value of [this.address, [this.phone, this.email].filter(Boolean).join('  ·  ')]) {
        if (!value) continue;
        cy = putText(doc, value, 10, cy, {
          font: this.fonts.regular,
          size: 5.2,
          color: '#323933',
          width: w - 20,
          height: 10,
          lineGap: 0.7,
          ellipsis: true,
        });
        cy += 2;
      }
      putText(doc, this.statement, 10, 78, {
        font: this.fonts.regular,
        size: 5.2,
        color: '#4A514B',
        width: w - 20,
        height: 23,
        lineGap: 1.3,
        ellipsis: true,
      });

      if (this.showEmergency && this.emergency) {
        doc.roundedRect(10, 105, w - 20, 23, 6).fill(tint(this.accent, 0.87));
        doc.rect(10, 105, 2.4, 23).fill(this.accent);
        putText(doc, 'EMERGENCY CONTACT', 17, 109, {
          font: this.fonts.bold,
          size: 3.9,
          color: shade(this.accent, 0.35),
          width: w - 34,
          characterSpacing: 0.8,
          lineBreak: false,
        });
        putText(doc, this.emergencyText(), 17, 115, {
          font: this.fonts.bold,
          size: 5.1,
          color: '#34302A',
          width: w - 34,
          height: 10,
          lineBreak: false,
          ellipsis: true,
        });
      }

      // Metadata tiles with accent top notch
      const tileY = 134;
      const tileW = (w - 20 - 4) / 2;
      const tiles: [string, string][] = [
        ['CARD NO.', this.cardNumber],
        ['ISSUED', this.issueDate],
        ['EXPIRES', this.expiryDate || 'No expiry'],
        ['ACADEMIC YEAR', this.academicYear],
      ];
      tiles.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const tx = 10 + col * (tileW + 4);
        const ty = tileY + row * 25.5;
        doc.roundedRect(tx, ty, tileW, 22, 5).fill('#FFFFFF');
        doc.roundedRect(tx, ty, tileW, 22, 5).strokeColor(tint(this.primary, 0.62)).lineWidth(0.6).stroke();
        doc.rect(tx + 6, ty, 10, 1.8).fill(this.accent);
        putText(doc, label, tx + 6, ty + 4.4, {
          font: this.fonts.bold,
          size: 3.7,
          color: '#7A827C',
          width: tileW - 12,
          characterSpacing: 0.6,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, tx + 6, ty + 10.3, {
          font: this.fonts.bold,
          size: 5.2,
          color: '#242C27',
          width: tileW - 12,
          lineBreak: false,
          ellipsis: true,
        });
      });

      this.signature(10, 194, 35, 43, {});
      this.stamp(55, 189, 22);
      this.barcode(10, 226, 94, 5, '#222722');
      if (this.showBarcode) {
        putText(doc, this.cardNumber, 10, 232.5, {
          font: this.fonts.mono,
          size: 4.1,
          color: '#6D746E',
          width: 94,
          lineBreak: false,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        const bx = w - 10 - 39;
        const by = 191;
        doc.roundedRect(bx, by, 39, 39, 7).fill('#FFFFFF');
        doc.roundedRect(bx, by, 39, 39, 7).strokeColor(this.primary).lineWidth(0.8).stroke();
        this.qrTile(bx + 3, by + 3, 33, { radius: 4, pad: 2 });
        doc.rect(bx - 1.4, by - 1.4, 10, 1.9).fill(this.accent);
        doc.rect(bx - 1.4, by - 1.4, 1.9, 10).fill(this.accent);
        doc.rect(bx + 39 - 6.6, by + 39 - 0.5, 8, 1.9).fill(this.accent);
        doc.rect(bx + 39 - 0.5, by + 39 - 8.6, 1.9, 8).fill(this.accent);
      }
    } else {
      // Slanted left panel
      doc.moveTo(0, 0).lineTo(86, 0).lineTo(70, h).lineTo(0, h).closePath().fill(this.primary);
      doc.moveTo(86, 0).lineTo(90.5, 0).lineTo(74.5, h).lineTo(70, h).closePath().fill(this.accent);
      doc.save();
      doc.moveTo(0, 0).lineTo(86, 0).lineTo(70, h).lineTo(0, h).clip();
      doc.save();
      doc.fillOpacity(0.18);
      doc.circle(8, h - 8, 42).fill('#FFFFFF');
      doc.restore();
      doc.restore();
      this.logoBox(11, 11, 23, { bg: '#FFFFFF', radius: 6, pad: 2.7 });
      const nameSize = fitText(doc, this.schoolName, this.fonts.bold, 6.5, 4.7, 52, 0);
      putText(doc, this.schoolName, 7, 41, {
        font: this.fonts.bold,
        size: nameSize,
        color: this.onPrimary,
        width: 54,
        align: 'center',
        height: 39,
        lineGap: 1,
        ellipsis: true,
      });
      if (this.showMotto && this.motto) {
        putText(doc, this.motto, 7, 85, {
          font: this.fonts.italic,
          size: 4.5,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: 54,
          align: 'center',
          height: 27,
          lineGap: 0.8,
          ellipsis: true,
        });
      }
      if (this.showQr) {
        this.qrTile(17, 116, 35, { radius: 5, pad: 2.5, border: '#FFFFFF', borderWidth: 0.9 });
      }

      // Right side content
      putText(doc, 'CONTACT', 88, 11, {
        font: this.fonts.bold,
        size: 4,
        color: shade(this.accent, 0.1),
        width: 98,
        characterSpacing: 0.9,
        lineBreak: false,
      });
      const contact = [this.address, [this.phone, this.email].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
      putText(doc, contact, 88, 17, {
        font: this.fonts.regular,
        size: 4.9,
        color: '#323933',
        width: 98,
        height: 19,
        lineGap: 0.8,
        ellipsis: true,
      });
      putText(doc, this.statement, 88, 40, {
        font: this.fonts.regular,
        size: 4.9,
        color: '#4A514B',
        width: 98,
        height: 19,
        lineGap: 1.2,
        ellipsis: true,
      });
      let tileStart = 63;
      if (this.showEmergency && this.emergency) {
        doc.roundedRect(88, 62, 98, 20, 5).fill(tint(this.accent, 0.87));
        doc.rect(88, 62, 2, 20).fill(this.accent);
        putText(doc, 'EMERGENCY CONTACT', 93, 65.5, {
          font: this.fonts.bold,
          size: 3.7,
          color: shade(this.accent, 0.35),
          width: 90,
          characterSpacing: 0.7,
          lineBreak: false,
        });
        putText(doc, this.emergencyText(), 93, 70.5, {
          font: this.fonts.bold,
          size: 4.8,
          color: '#34302A',
          width: 90,
          height: 9,
          lineBreak: false,
          ellipsis: true,
        });
        tileStart = 86;
      }
      const tileW = (98 - 4) / 2;
      const tiles: [string, string][] = [
        ['CARD NO.', this.cardNumber],
        ['ISSUED', this.issueDate],
        ['EXPIRES', this.expiryDate || 'No expiry'],
        ['ACADEMIC YEAR', this.academicYear],
      ];
      tiles.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const tx = 88 + col * (tileW + 4);
        const ty = tileStart + row * 21.5;
        doc.roundedRect(tx, ty, tileW, 19, 4.5).fill('#FFFFFF');
        doc.roundedRect(tx, ty, tileW, 19, 4.5).strokeColor(tint(this.primary, 0.62)).lineWidth(0.6).stroke();
        doc.rect(tx + 5, ty, 8, 1.6).fill(this.accent);
        putText(doc, label, tx + 5, ty + 3.4, {
          font: this.fonts.bold,
          size: 3.4,
          color: '#7A827C',
          width: tileW - 10,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, value, tx + 5, ty + 8.7, {
          font: this.fonts.bold,
          size: 4.7,
          color: '#242C27',
          width: tileW - 10,
          lineBreak: false,
          ellipsis: true,
        });
      });

      this.signature(88, 110, 34, 43, {});
      this.stamp(134, 106, 22);
      this.barcode(88, 140, 98, 4.5, '#222722');
    }
  }
}
