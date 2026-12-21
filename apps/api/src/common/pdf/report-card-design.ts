import {
  PdfImageSet,
  clean,
  contrastText,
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
  scoreLevel,
  shade,
  textWidth,
  tint,
  titleCase,
} from './pdf-kit';

const PAGE_W = 595.28;
const PAGE_H = 841.89;

type ReportLayout = 'EDITORIAL' | 'HERITAGE' | 'MODERN' | 'MINIMAL';

function normalizeLayout(raw: any): ReportLayout {
  const value = String(raw || 'EDITORIAL').toUpperCase();
  if (value === 'CLASSIC' || value === 'HERITAGE') return 'HERITAGE';
  if (value === 'MODERN') return 'MODERN';
  if (value === 'MINIMAL') return 'MINIMAL';
  return 'EDITORIAL';
}

interface SummaryItem {
  label: string;
  value: string;
  sub?: string;
}

interface Bounds {
  left: number;
  right: number;
  contentW: number;
  bottom: number;
  footerY: number;
}

export function drawReportCard(doc: any, data: any, images: PdfImageSet) {
  new ReportCardRenderer(doc, data, images).render();
}

class ReportCardRenderer {
  doc: any;
  data: any;
  images: PdfImageSet;
  template: any;
  school: any;
  student: any;
  subjects: any[];
  gradingKey: any[];
  fonts: FontSet;
  layout: ReportLayout;
  primary: string;
  accent: string;
  ink = '#1E231F';
  muted = '#71776F';
  hairline = '#E6E1D7';
  paper = '#FBF9F4';

  left = 46;
  right = 46;
  contentW = 503;
  bottom = 792;
  footerY = 813;
  y = 0;
  pageStart = 0;
  pageCount = 1;

  schoolName: string;
  studentName: string;
  className: string;
  classProgramme: string;
  academicYearName: string;
  termName: string;
  contactLine: string;
  motto: string;
  issueDateStr: string;
  fullNameParts: string;

  constructor(doc: any, data: any, images: PdfImageSet) {
    this.doc = doc;
    this.data = data;
    this.images = images;
    this.template = data.template || {};
    this.school = data.school || {};
    this.student = data.student || {};
    this.subjects = Array.isArray(data.subjectSnapshots) ? data.subjectSnapshots : [];
    this.gradingKey = Array.isArray(data.gradingKey) ? data.gradingKey : [];
    this.layout = normalizeLayout(this.template.layout);
    this.fonts = fontSet(this.template.fontFamily);
    this.primary = safeColor(this.template.primaryColor, '#1F4D3A');
    this.accent = safeColor(this.template.accentColor, '#C97B4A');

    this.schoolName = clean(this.school.name, 'School');
    this.fullNameParts = [this.student.firstName, this.student.middleName, this.student.lastName]
      .filter(Boolean)
      .join(' ');
    this.studentName = clean(this.fullNameParts, 'Student');
    this.className = clean(this.data.className || this.data.class?.name);
    const sectionName = clean(this.data.sectionName);
    this.classProgramme = [this.className, sectionName].filter(Boolean).join(' / ') || '-';
    this.academicYearName = clean(this.data.academicYear?.name, '-');
    this.termName = clean(this.data.term?.name, 'End of Term');
    this.contactLine = [clean(this.school.address), clean(this.school.phone), clean(this.school.email)]
      .filter(Boolean)
      .join('  ·  ');
    this.motto = clean(this.school.motto);
    this.issueDateStr = fmtDate(this.data.issueDate || new Date());

    const bounds = this.boundsFor(this.layout);
    this.left = bounds.left;
    this.right = PAGE_W - bounds.right;
    this.contentW = bounds.contentW;
    this.bottom = bounds.bottom;
    this.footerY = bounds.footerY;
  }

  private boundsFor(layout: ReportLayout): Bounds {
    switch (layout) {
      case 'HERITAGE':
        return { left: 48, right: 48, contentW: PAGE_W - 96, bottom: 774, footerY: 805 };
      case 'MODERN':
        return { left: 36, right: 36, contentW: PAGE_W - 72, bottom: 790, footerY: 812 };
      case 'MINIMAL':
        return { left: 58, right: 58, contentW: PAGE_W - 116, bottom: 782, footerY: 811 };
      default:
        return { left: 46, right: 46, contentW: PAGE_W - 92, bottom: 792, footerY: 813 };
    }
  }

  // ---------- Page scaffolding ----------

  private watermarkState: any = null;

  render() {
    const range = this.doc.bufferedPageRange();
    this.pageStart = Math.max(0, range.start + Math.max(0, range.count - 1));
    this.pageCount = 1;
    this.drawBackdrop();
    this.drawMainHeader();
    this.drawProfile();
    this.drawSectionTitle('Academic Record');
    this.drawTable();
    this.drawSummary();
    this.drawGradingKey();
    this.drawRemarks();
    this.drawSignatures();
    this.drawWatermark();
    this.drawFooters();
  }

  private drawBackdrop() {
    if (this.layout === 'HERITAGE') {
      this.doc.rect(17, 17, PAGE_W - 34, PAGE_H - 34).strokeColor(this.primary).lineWidth(1).stroke();
      this.doc
        .rect(22.5, 22.5, PAGE_W - 45, PAGE_H - 45)
        .strokeColor(this.accent)
        .lineWidth(0.45)
        .stroke();
    }
  }

  private drawWatermark() {
    if (this.template.showLogo === false || !this.images.logo) return;
    const doc = this.doc;
    const size = Math.min(PAGE_W * 0.7, PAGE_H * 0.5, 460);
    try {
      if (!this.watermarkState) {
        const dictionary = doc.ref({ Type: 'ExtGState', ca: 0.18, CA: 0.18, BM: 'Multiply' });
        dictionary.end();
        this.watermarkState = { name: 'GsWatermark', dictionary };
      }
      doc.page.ext_gstates[this.watermarkState.name] = this.watermarkState.dictionary;
      doc.save();
      doc.addContent(`/${this.watermarkState.name} gs`);
      doc.image(this.images.logo, (PAGE_W - size) / 2, (PAGE_H - size) / 2, {
        fit: [size, size],
        align: 'center',
        valign: 'center',
      });
      doc.restore();
    } catch {
      try {
        doc.restore();
      } catch {
        // ignore
      }
    }
  }

  private addPage() {
    this.drawWatermark();
    this.doc.addPage({ size: 'A4', margin: 0 });
    this.pageCount += 1;
    this.drawBackdrop();
    this.y = this.drawContinuationHeader();
  }

  private ensureSpace(height: number) {
    if (this.y + height > this.bottom) {
      this.addPage();
    }
  }

  private drawContinuationHeader(): number {
    const doc = this.doc;
    switch (this.layout) {
      case 'EDITORIAL': {
        putText(doc, this.schoolName.toUpperCase(), this.left, 28, {
          font: this.fonts.bold,
          size: 8,
          color: this.primary,
          width: this.contentW * 0.55,
          characterSpacing: 1.1,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, `${this.studentName}  ·  Academic Report`, this.left + this.contentW * 0.45, 28.5, {
          font: this.fonts.regular,
          size: 7.2,
          color: this.muted,
          width: this.contentW * 0.55,
          align: 'right',
          lineBreak: false,
          ellipsis: true,
        });
        drawRule(doc, this.left, 43, this.left + this.contentW, '#DED8CB', 0.6);
        doc.rect(this.left, 42.2, 24, 1.6).fill(this.accent);
        return 58;
      }
      case 'HERITAGE': {
        putText(doc, this.schoolName.toUpperCase(), this.left, 31, {
          font: this.fonts.displayBold,
          size: 8.4,
          color: this.primary,
          width: this.contentW,
          align: 'center',
          characterSpacing: 1.6,
          lineBreak: false,
          ellipsis: true,
        });
        const mid = PAGE_W / 2;
        drawRule(doc, mid - 78, 44, mid - 8, this.accent, 0.5);
        drawRule(doc, mid + 8, 44, mid + 78, this.accent, 0.5);
        doc.save();
        doc.translate(mid, 44);
        doc.rotate(45);
        doc.rect(-1.7, -1.7, 3.4, 3.4).fill(this.accent);
        doc.restore();
        return 61;
      }
      case 'MODERN': {
        doc.roundedRect(this.left, 22, this.contentW, 38, 10).fill(this.primary);
        doc.save();
        doc.roundedRect(this.left, 22, this.contentW, 38, 10).clip();
        doc.save();
        doc.fillOpacity(0.16);
        doc.circle(this.left + this.contentW - 16, 22, 44).fill(this.accent);
        doc.restore();
        doc.restore();
        let textX = this.left + 14;
        if (this.template.showLogo !== false) {
          const box = 24;
          doc.roundedRect(textX, 29, box, box, 6).fill('#FFFFFF');
          if (this.images.logo) drawImageContain(doc, this.images.logo, textX + 3, 32, box - 6, box - 6);
          else {
            putText(doc, initialsOf(this.schoolName).slice(0, 1), textX, 33, {
              font: this.fonts.bold,
              size: 10,
              color: this.primary,
              width: box,
              align: 'center',
              lineBreak: false,
            });
          }
          textX += box + 9;
        }
        putText(doc, this.schoolName, textX, 33, {
          font: this.fonts.bold,
          size: 9,
          color: '#FFFFFF',
          width: this.contentW * 0.48,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, `${this.studentName}  ·  ${this.academicYearName}`, this.left + this.contentW * 0.5, 34, {
          font: this.fonts.regular,
          size: 7,
          color: mix(this.primary, '#FFFFFF', 0.78),
          width: this.contentW * 0.5 - 16,
          align: 'right',
          lineBreak: false,
          ellipsis: true,
        });
        return 76;
      }
      default: {
        putText(doc, this.schoolName, this.left, 38, {
          font: this.fonts.bold,
          size: 8.2,
          color: this.ink,
          width: this.contentW * 0.55,
          characterSpacing: 0.7,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, `${this.studentName}  /  Academic Report`, this.left + this.contentW * 0.45, 38.5, {
          font: this.fonts.regular,
          size: 7,
          color: this.muted,
          width: this.contentW * 0.55,
          align: 'right',
          lineBreak: false,
          ellipsis: true,
        });
        drawRule(doc, this.left, 53, this.left + this.contentW, '#E2DED5', 0.5);
        return 72;
      }
    }
  }

  // ---------- Main header ----------

  private drawMainHeader() {
    switch (this.layout) {
      case 'EDITORIAL':
        this.drawEditorialHeader();
        break;
      case 'HERITAGE':
        this.drawHeritageHeader();
        break;
      case 'MODERN':
        this.drawModernHeader();
        break;
      default:
        this.drawMinimalHeader();
        break;
    }
  }

  private drawLogoBox(x: number, y: number, size: number, opts: { bg: string; radius: number; initialsColor: string; border?: string; pad?: number }) {
    const doc = this.doc;
    doc.roundedRect(x, y, size, size, opts.radius).fill(opts.bg);
    if (opts.border) doc.roundedRect(x, y, size, size, opts.radius).strokeColor(opts.border).lineWidth(0.6).stroke();
    const pad = opts.pad ?? Math.max(4, size * 0.13);
    if (this.images.logo && this.template.showLogo !== false) {
      drawImageContain(doc, this.images.logo, x + pad, y + pad, size - pad * 2, size - pad * 2);
    } else {
      putText(doc, initialsOf(this.schoolName), x, y + size * 0.3, {
        font: this.fonts.bold,
        size: Math.max(8, size * 0.3),
        color: opts.initialsColor,
        width: size,
        align: 'center',
        lineBreak: false,
      });
    }
  }

  private drawEditorialHeader() {
    const doc = this.doc;
    const top = 34;
    const showLogo = this.template.showLogo !== false;
    if (showLogo) {
      this.drawLogoBox(this.left, top, 48, { bg: tint(this.primary, 0.9), radius: 10, initialsColor: this.primary, border: tint(this.primary, 0.72) });
    }
    const textX = showLogo ? this.left + 62 : this.left;
    const rightW = 156;
    const schoolW = this.contentW - (textX - this.left) - rightW - 14;

    doc.font(this.fonts.displayBold).fontSize(21).fillColor(shade(this.primary, 0.18));
    const schoolSize = fitText(doc, this.schoolName, this.fonts.displayBold, 21, 15, schoolW, 0);
    let ty = putText(doc, this.schoolName, textX, top - 2, {
      font: this.fonts.displayBold,
      size: schoolSize,
      color: shade(this.primary, 0.18),
      width: schoolW,
      lineGap: 1,
    });
    if (this.contactLine) {
      ty = putText(doc, this.contactLine, textX, ty + 3, {
        font: this.fonts.regular,
        size: 7.5,
        color: this.muted,
        width: schoolW,
        lineGap: 1.5,
      });
    }
    if (this.template.showMotto !== false && this.motto) {
      ty = putText(doc, `Motto: ${this.motto}`, textX, ty + 2, {
        font: this.fonts.italic,
        size: 7.7,
        color: shade(this.accent, 0.14),
        width: schoolW,
      });
    }

    const rx = this.left + this.contentW - rightW;
    let ry = putText(doc, 'ACADEMIC REPORT', rx, top, {
      font: this.fonts.bold,
      size: 8.2,
      color: this.primary,
      width: rightW,
      align: 'right',
      characterSpacing: 1.6,
      lineBreak: false,
    });
    ry = putText(doc, `${this.academicYearName}  ·  ${this.termName}`, rx, ry + 4, {
      font: this.fonts.bold,
      size: 9,
      color: this.ink,
      width: rightW,
      align: 'right',
      lineBreak: false,
      ellipsis: true,
    });
    putText(doc, `Issued ${this.issueDateStr}`, rx, ry + 3, {
      font: this.fonts.regular,
      size: 7.1,
      color: this.muted,
      width: rightW,
      align: 'right',
      lineBreak: false,
    });

    const headerBottom = Math.max(ty, ry + 12, top + 48) + 12;
    doc.rect(this.left, headerBottom, 34, 2.6).fill(this.accent);
    drawRule(doc, this.left + 34, headerBottom + 1.3, this.left + this.contentW, '#DCD6CA', 0.6);
    this.y = headerBottom + 20;
  }

  private drawHeritageHeader() {
    const doc = this.doc;
    let y = 37;
    const showLogo = this.template.showLogo !== false;
    if (showLogo) {
      const size = 48;
      const x = (PAGE_W - size) / 2;
      if (this.images.logo) {
        drawImageContain(doc, this.images.logo, x, y, size, size);
      } else {
        doc.circle(PAGE_W / 2, y + size / 2, size / 2 - 3).strokeColor(this.primary).lineWidth(0.9).stroke();
        doc.circle(PAGE_W / 2, y + size / 2, size / 2 - 7).strokeColor(this.accent).lineWidth(0.45).stroke();
        putText(doc, initialsOf(this.schoolName), x, y + 14, {
          font: this.fonts.displayBold,
          size: 16,
          color: this.primary,
          width: size,
          align: 'center',
          lineBreak: false,
        });
      }
      y += size + 8;
    }
    doc.font(this.fonts.displayBold).fontSize(18);
    const nameSize = fitText(doc, this.schoolName.toUpperCase(), this.fonts.displayBold, 18, 12.5, this.contentW, 1.2);
    let ny = putText(doc, this.schoolName.toUpperCase(), this.left, y, {
      font: this.fonts.displayBold,
      size: nameSize,
      color: shade(this.primary, 0.1),
      width: this.contentW,
      align: 'center',
      characterSpacing: 1.2,
      lineGap: 1.5,
    });
    const ornY = ny + 7;
    const mid = PAGE_W / 2;
    drawRule(doc, mid - 86, ornY, mid - 10, this.accent, 0.6);
    drawRule(doc, mid + 10, ornY, mid + 86, this.accent, 0.6);
    doc.save();
    doc.translate(mid, ornY);
    doc.rotate(45);
    doc.rect(-2.1, -2.1, 4.2, 4.2).fill(this.accent);
    doc.restore();

    let cy = ornY + 9;
    if (this.contactLine) {
      cy = putText(doc, this.contactLine, this.left, cy, {
        font: this.fonts.regular,
        size: 7.4,
        color: '#5F5B52',
        width: this.contentW,
        align: 'center',
      });
    }
    if (this.template.showMotto !== false && this.motto) {
      cy = putText(doc, this.motto, this.left, cy + 2, {
        font: this.fonts.italic,
        size: 8,
        color: shade(this.accent, 0.25),
        width: this.contentW,
        align: 'center',
      });
    }
    const ty = cy + 11;
    drawRule(doc, mid - 96, ty + 4.5, mid - 82, this.primary, 0.4);
    drawRule(doc, mid + 82, ty + 4.5, mid + 96, this.primary, 0.4);
    putText(doc, 'ACADEMIC REPORT CARD', this.left, ty, {
      font: this.fonts.bold,
      size: 8.2,
      color: this.primary,
      width: this.contentW,
      align: 'center',
      characterSpacing: 1.8,
      lineBreak: false,
    });
    let my = putText(doc, `${this.academicYearName}  ·  ${this.termName}`, this.left, ty + 15, {
      font: this.fonts.italic,
      size: 9,
      color: '#3C3A33',
      width: this.contentW,
      align: 'center',
      lineBreak: false,
    });
    drawRule(doc, this.left, my + 8, this.left + this.contentW, this.primary, 0.75);
    drawRule(doc, this.left, my + 11, this.left + this.contentW, tint(this.primary, 0.6), 0.4);
    this.y = my + 25;
  }

  private drawModernHeader() {
    const doc = this.doc;
    const panelX = this.left;
    const panelY = 28;
    const panelW = this.contentW;
    const showLogo = this.template.showLogo !== false;
    const logoSize = 50;
    const leftInner = 20;
    const rightChipW = 138;
    const textX = panelX + leftInner + (showLogo ? logoSize + 12 : 0);
    const schoolW = Math.max(120, panelW - (textX - panelX) - rightChipW - 34);

    const nameH = measureText(doc, this.schoolName, this.fonts.displayBold, 18, schoolW, 1.5);
    const contactH = this.contactLine ? measureText(doc, this.contactLine, this.fonts.regular, 7.5, schoolW, 1.5) : 0;
    const mottoH = this.template.showMotto !== false && this.motto ? measureText(doc, this.motto, this.fonts.italic, 7.6, schoolW, 1) : 0;
    const textBlockH = nameH + (contactH ? 4 + contactH : 0) + (mottoH ? 3 + mottoH : 0);
    const innerH = Math.max(logoSize, textBlockH, 50);
    const panelH = innerH + 40;

    doc.roundedRect(panelX, panelY, panelW, panelH, 14).fill(this.primary);
    doc.save();
    doc.roundedRect(panelX, panelY, panelW, panelH, 14).clip();
    doc.save();
    doc.fillOpacity(0.16);
    doc.circle(panelX + panelW - 18, panelY + 6, 78).fill(this.accent);
    doc.circle(panelX + panelW - 112, panelY + panelH + 26, 54).fill('#FFFFFF');
    doc.restore();
    doc.restore();

    if (showLogo) {
      const bx = panelX + leftInner;
      const by = panelY + 20;
      this.drawLogoBox(bx, by, logoSize, { bg: '#FFFFFF', radius: 12, initialsColor: this.primary, pad: 8 });
    }
    let ty = panelY + 20;
    ty = putText(doc, this.schoolName, textX, ty, {
      font: this.fonts.displayBold,
      size: 18,
      color: '#FFFFFF',
      width: schoolW,
      lineGap: 1.5,
    });
    if (this.contactLine) {
      ty = putText(doc, this.contactLine, textX, ty + 4, {
        font: this.fonts.regular,
        size: 7.5,
        color: mix(this.primary, '#FFFFFF', 0.8),
        width: schoolW,
        lineGap: 1.5,
      });
    }
    if (this.template.showMotto !== false && this.motto) {
      putText(doc, this.motto, textX, ty + 3, {
        font: this.fonts.italic,
        size: 7.6,
        color: mix(this.primary, '#FFFFFF', 0.74),
        width: schoolW,
        lineGap: 1,
      });
    }

    const chipX = panelX + panelW - rightChipW - 20;
    const chipY = panelY + 20;
    const chipH = panelH - 40;
    doc.roundedRect(chipX, chipY, rightChipW, chipH, 10).fill(mix(this.primary, '#FFFFFF', 0.14));
    putText(doc, 'ACADEMIC REPORT', chipX, chipY + 9, {
      font: this.fonts.bold,
      size: 6.4,
      color: mix(this.primary, '#FFFFFF', 0.82),
      width: rightChipW,
      align: 'center',
      characterSpacing: 1.3,
      lineBreak: false,
    });
    const chipTitle = `${this.academicYearName} · ${this.termName}`;
    const chipTitleSize = fitText(doc, chipTitle, this.fonts.bold, 8.2, 6.0, rightChipW - 24);
    putText(doc, chipTitle, chipX + 6, chipY + 21, {
      font: this.fonts.bold,
      size: chipTitleSize,
      color: '#FFFFFF',
      width: rightChipW - 12,
      align: 'center',
      lineBreak: false,
    });
    if (chipH >= 52) {
      putText(doc, `Issued ${this.issueDateStr}`, chipX + 6, chipY + 36, {
        font: this.fonts.regular,
        size: 6.6,
        color: mix(this.primary, '#FFFFFF', 0.72),
        width: rightChipW - 12,
        align: 'center',
        lineBreak: false,
      });
    }
    this.y = panelY + panelH + 18;
  }

  private drawMinimalHeader() {
    const doc = this.doc;
    const top = 46;
    const showLogo = this.template.showLogo !== false;
    if (showLogo) {
      this.drawLogoBox(this.left, top, 34, {
        bg: '#FFFFFF',
        radius: 7,
        initialsColor: this.primary,
        border: tint(this.primary, 0.65),
        pad: 5,
      });
    }
    const textX = showLogo ? this.left + 46 : this.left;
    const rightW = 112;
    const schoolW = this.contentW - (textX - this.left) - rightW - 16;

    let ty = putText(doc, this.schoolName, textX, top, {
      font: this.fonts.bold,
      size: 13,
      color: this.ink,
      width: schoolW,
      characterSpacing: 0.2,
      lineGap: 1,
    });
    if (this.contactLine) {
      ty = putText(doc, this.contactLine, textX, ty + 3, {
        font: this.fonts.regular,
        size: 7.1,
        color: this.muted,
        width: schoolW,
        lineGap: 1.5,
      });
    }
    if (this.template.showMotto !== false && this.motto) {
      ty = putText(doc, this.motto, textX, ty + 1, {
        font: this.fonts.italic,
        size: 7.2,
        color: shade(this.accent, 0.12),
        width: schoolW,
      });
    }
    const rx = this.left + this.contentW - rightW;
    let ry = putText(doc, 'ISSUED ON', rx, top + 1, {
      font: this.fonts.bold,
      size: 6,
      color: '#9B9E97',
      width: rightW,
      align: 'right',
      characterSpacing: 1.4,
      lineBreak: false,
    });
    putText(doc, this.issueDateStr, rx, ry + 3, {
      font: this.fonts.regular,
      size: 8,
      color: '#414640',
      width: rightW,
      align: 'right',
      lineBreak: false,
    });
    const titleY = Math.max(ty, ry + 14, top + 34) + 14;
    putText(doc, 'Academic Report', this.left, titleY, {
      font: this.fonts.displayBold,
      size: 27,
      color: shade(this.primary, 0.15),
      width: this.contentW,
      lineBreak: false,
    });
    putText(doc, `${this.academicYearName}   /   ${this.termName}`, this.left, titleY + 35, {
      font: this.fonts.regular,
      size: 8.8,
      color: '#666C65',
      width: this.contentW,
      lineBreak: false,
    });
    const ruleY = titleY + 53;
    doc.rect(this.left, ruleY, 28, 2).fill(this.accent);
    drawRule(doc, this.left + 28, ruleY + 1, this.left + this.contentW, '#DFDBD2', 0.55);
    this.y = ruleY + 19;
  }

  // ---------- Student profile ----------

  private drawStudentPhoto(x: number, y: number, w: number, h: number, opts: { radius?: number; border?: string; borderWidth?: number; bg?: string; frame?: boolean }) {
    const doc = this.doc;
    const radius = opts.radius ?? 0;
    const bg = opts.bg || tint(this.primary, 0.92);
    if (radius > 0) doc.roundedRect(x, y, w, h, radius).fill(bg);
    else doc.rect(x, y, w, h).fill(bg);
    const photo = this.images.photo;
    if (photo) {
      const ok = drawImageCover(doc, photo, x, y, w, h, radius);
      if (!ok) {
        putText(doc, initialsOf(this.studentName), x, y + h / 2 - 7, {
          font: this.fonts.bold,
          size: 15,
          color: this.primary,
          width: w,
          align: 'center',
          lineBreak: false,
        });
      }
    } else {
      putText(doc, initialsOf(this.studentName), x, y + h / 2 - 7, {
        font: this.fonts.bold,
        size: Math.min(18, h * 0.24),
        color: this.primary,
        width: w,
        align: 'center',
        lineBreak: false,
      });
    }
    if (opts.border) {
      if (radius > 0) doc.roundedRect(x, y, w, h, radius).strokeColor(opts.border).lineWidth(opts.borderWidth ?? 0.7).stroke();
      else doc.rect(x, y, w, h).strokeColor(opts.border).lineWidth(opts.borderWidth ?? 0.7).stroke();
    }
  }

  private profileFields(): { label: string; value: string }[] {
    const gender = clean(this.student.gender);
    return [
      { label: 'Student ID', value: clean(this.student.studentNumber, '-') },
      { label: 'Class / Programme', value: this.classProgramme },
      { label: 'Gender', value: gender ? titleCase(gender) : '-' },
      { label: 'Academic Year / Term', value: `${this.academicYearName} / ${this.termName}` },
    ];
  }

  private drawProfile() {
    const doc = this.doc;
    const showPhoto = this.template.showStudentPhoto !== false;
    const fields = this.profileFields();

    switch (this.layout) {
      case 'EDITORIAL': {
        const startY = this.y;
        const photoW = 60;
        const photoH = 78;
        const textW = this.contentW - (showPhoto ? photoW + 26 : 0);
        putText(doc, 'STUDENT PROFILE', this.left, startY, {
          font: this.fonts.bold,
          size: 6.4,
          color: shade(this.accent, 0.05),
          width: textW,
          characterSpacing: 1.6,
          lineBreak: false,
        });
        const nameSize = fitText(doc, this.studentName, this.fonts.displayBold, 18, 13, textW, 0);
        let ny = putText(doc, this.studentName, this.left, startY + 10, {
          font: this.fonts.displayBold,
          size: nameSize,
          color: this.ink,
          width: textW,
          lineGap: 1.5,
        });
        const gridY = ny + 9;
        const colW = textW / 2;
        fields.forEach((field, index) => {
          const col = index % 2;
          const row = Math.floor(index / 2);
          const fx = this.left + col * colW;
          const fy = gridY + row * 25;
          putText(doc, field.label.toUpperCase(), fx, fy, {
            font: this.fonts.bold,
            size: 5.8,
            color: '#888B84',
            width: colW - 10,
            characterSpacing: 1,
            lineBreak: false,
            ellipsis: true,
          });
          putText(doc, field.value, fx, fy + 7.5, {
            font: this.fonts.bold,
            size: 8.6,
            color: '#2A2F2A',
            width: colW - 10,
            lineBreak: false,
            ellipsis: true,
          });
        });
        if (showPhoto) {
          const px = this.left + this.contentW - photoW;
          doc.rect(px - 4, startY + 4, photoW, photoH).fill(tint(this.primary, 0.88));
          this.drawStudentPhoto(px, startY, photoW, photoH, { border: tint(this.primary, 0.55), borderWidth: 0.7 });
        }
        const blockBottom = Math.max(gridY + 50, startY + photoH);
        drawRule(doc, this.left, blockBottom + 13, this.left + this.contentW, '#E4DED2', 0.55);
        this.y = blockBottom + 28;
        break;
      }
      case 'HERITAGE': {
        const pad = 14;
        const showPhotoCol = showPhoto;
        const photoW = 60;
        const photoH = 76;
        const textX = this.left + pad + (showPhotoCol ? photoW + 18 : 0);
        const textW = this.contentW - pad * 2 - (showPhotoCol ? photoW + 18 : 0);
        const nameSize = fitText(doc, this.studentName, this.fonts.displayBold, 16, 12, textW, 0.3);
        const nameH = measureText(doc, this.studentName, this.fonts.displayBold, nameSize, textW, 1.5, 0.3);
        const gridH = 46;
        const contentH = Math.max(showPhotoCol ? photoH : 0, nameH + 8 + gridH);
        const cardH = contentH + pad * 2;
        doc.rect(this.left, this.y, this.contentW, cardH).fill('#FCFAF5');
        doc.rect(this.left, this.y, this.contentW, cardH).strokeColor('#D6CCB8').lineWidth(0.65).stroke();
        doc.rect(this.left + 2.5, this.y + 2.5, this.contentW - 5, cardH - 5).strokeColor(tint(this.accent, 0.55)).lineWidth(0.35).stroke();
        if (showPhotoCol) {
          const px = this.left + pad;
          const py = this.y + pad;
          doc.rect(px - 2, py - 2, photoW + 4, photoH + 4).fill('#FFFFFF');
          this.drawStudentPhoto(px, py, photoW, photoH, { border: tint(this.primary, 0.45), borderWidth: 0.9 });
        }
        let ty = putText(doc, this.studentName, textX, this.y + pad, {
          font: this.fonts.displayBold,
          size: nameSize,
          color: shade(this.primary, 0.12),
          width: textW,
          lineGap: 1.5,
          characterSpacing: 0.3,
        });
        const gridY = ty + 7;
        const colW = textW / 2;
        fields.forEach((field, index) => {
          const col = index % 2;
          const row = Math.floor(index / 2);
          const fx = textX + col * colW;
          const fy = gridY + row * 23;
          putText(doc, field.label.toUpperCase(), fx, fy, {
            font: this.fonts.bold,
            size: 5.7,
            color: shade(this.accent, 0.2),
            width: colW - 8,
            characterSpacing: 1,
            lineBreak: false,
            ellipsis: true,
          });
          putText(doc, field.value, fx, fy + 7, {
            font: this.fonts.regular,
            size: 8.6,
            color: '#2C2B26',
            width: colW - 8,
            lineBreak: false,
            ellipsis: true,
          });
        });
        this.y += cardH + 20;
        break;
      }
      case 'MODERN': {
        const pad = 14;
        const photoW = 68;
        const photoH = 84;
        const showPhotoCol = showPhoto;
        const innerLeft = this.left + pad + 4;
        const textX = innerLeft + (showPhotoCol ? photoW + 16 : 0);
        const textW = this.contentW - pad * 2 - 4 - (showPhotoCol ? photoW + 16 : 0);
        const nameSize = fitText(doc, this.studentName, this.fonts.displayBold, 17, 12.5, textW, 0);
        const nameH = measureText(doc, this.studentName, this.fonts.displayBold, nameSize, textW, 1.5);
        const chips = fields.map((f) => `${f.label}:  ${f.value}`);
        const chipRows = this.layoutChips(chips, this.fonts.bold, 6.9, textW, 5, 16);
        const chipsHeight = chipRows.length * 16 + Math.max(0, chipRows.length - 1) * 5;
        const contentH = Math.max(showPhotoCol ? photoH : 0, nameH + 9 + chipsHeight);
        const cardH = contentH + pad * 2;
        doc.roundedRect(this.left, this.y, this.contentW, cardH, 12).fill('#FFFFFF');
        doc.roundedRect(this.left, this.y, this.contentW, cardH, 12).strokeColor('#E1E8E5').lineWidth(0.7).stroke();
        doc.roundedRect(this.left, this.y + 12, 3.2, Math.max(10, cardH - 24), 1.6).fill(this.accent);
        if (showPhotoCol) {
          const px = innerLeft;
          const py = this.y + pad;
          doc.roundedRect(px - 2, py - 2, photoW + 4, photoH + 4, 12).fill(tint(this.primary, 0.88));
          this.drawStudentPhoto(px, py, photoW, photoH, { radius: 9, border: '#FFFFFF', borderWidth: 1.2 });
        }
        let ty = putText(doc, this.studentName, textX, this.y + pad, {
          font: this.fonts.displayBold,
          size: nameSize,
          color: this.ink,
          width: textW,
          lineGap: 1.5,
        });
        let chipY = ty + 8;
        chipRows.forEach((row) => {
          let cx = textX;
          row.forEach((chip) => {
            doc.roundedRect(cx, chipY, chip.w, 16, 8).fill(tint(this.primary, 0.9));
            putText(doc, chip.text, cx + 6, chipY + 4.6, {
              font: this.fonts.bold,
              size: 6.6,
              color: shade(this.primary, 0.12),
              width: chip.w - 12,
              lineBreak: false,
              ellipsis: true,
            });
            cx += chip.w + 5;
          });
          chipY += 21;
        });
        this.y += cardH + 18;
        break;
      }
      default: {
        const startY = this.y;
        const photoW = 54;
        const photoH = 68;
        const showPhotoCol = showPhoto;
        const textW = this.contentW - (showPhotoCol ? photoW + 28 : 0);
        putText(doc, 'STUDENT PROFILE', this.left, startY, {
          font: this.fonts.bold,
          size: 6,
          color: '#979B94',
          width: textW,
          characterSpacing: 1.8,
          lineBreak: false,
        });
        const nameSize = fitText(doc, this.studentName, this.fonts.displayBold, 21, 14, textW, 0);
        let ny = putText(doc, this.studentName, this.left, startY + 10, {
          font: this.fonts.displayBold,
          size: nameSize,
          color: '#202520',
          width: textW,
          lineGap: 1.5,
        });
        const gridY = ny + 11;
        const colW = textW / 2;
        fields.forEach((field, index) => {
          const col = index % 2;
          const row = Math.floor(index / 2);
          const fx = this.left + col * colW;
          const fy = gridY + row * 27;
          putText(doc, field.label.toUpperCase(), fx, fy, {
            font: this.fonts.bold,
            size: 5.5,
            color: '#9A9E97',
            width: colW - 10,
            characterSpacing: 1.1,
            lineBreak: false,
            ellipsis: true,
          });
          putText(doc, field.value, fx, fy + 7.5, {
            font: this.fonts.regular,
            size: 8.8,
            color: '#282D28',
            width: colW - 10,
            lineBreak: false,
            ellipsis: true,
          });
        });
        if (showPhotoCol) {
          const px = this.left + this.contentW - photoW;
          this.drawStudentPhoto(px, startY, photoW, photoH, { border: '#D8D4CB', borderWidth: 0.6 });
        }
        const blockBottom = Math.max(gridY + 55, startY + photoH);
        drawRule(doc, this.left, blockBottom + 15, this.left + this.contentW, '#E5E1D8', 0.5);
        this.y = blockBottom + 30;
        break;
      }
    }
  }

  private layoutChips(chips: string[], font: string, size: number, maxW: number, gap: number, padXTotal: number) {
    const rows: { text: string; w: number }[][] = [];
    let row: { text: string; w: number }[] = [];
    let rowW = 0;
    for (const text of chips) {
      const w = Math.min(maxW, textWidth(this.doc, text, font, size) + padXTotal);
      if (row.length > 0 && rowW + gap + w > maxW) {
        rows.push(row);
        row = [];
        rowW = 0;
      }
      row.push({ text, w });
      rowW += (row.length > 1 ? gap : 0) + w;
    }
    if (row.length > 0) rows.push(row);
    return rows;
  }

  // ---------- Academic table ----------

  private drawSectionTitle(label: string) {
    const doc = this.doc;
    this.ensureSpace(34);
    switch (this.layout) {
      case 'EDITORIAL': {
        putText(doc, label.toUpperCase(), this.left, this.y, {
          font: this.fonts.bold,
          size: 6.5,
          color: shade(this.accent, 0.06),
          width: this.contentW * 0.6,
          characterSpacing: 1.6,
          lineBreak: false,
        });
        putText(doc, `${this.subjects.length} subject${this.subjects.length === 1 ? '' : 's'}`, this.left + this.contentW * 0.6, this.y + 0.4, {
          font: this.fonts.regular,
          size: 6.6,
          color: '#8C8F88',
          width: this.contentW * 0.4,
          align: 'right',
          lineBreak: false,
        });
        this.y += 15;
        break;
      }
      case 'HERITAGE': {
        const mid = PAGE_W / 2;
        putText(doc, label.toUpperCase(), this.left, this.y, {
          font: this.fonts.displayBold,
          size: 7.8,
          color: this.primary,
          width: this.contentW,
          align: 'center',
          characterSpacing: 1.8,
          lineBreak: false,
        });
        const textW = textWidth(doc, label.toUpperCase(), this.fonts.displayBold, 7.8, 1.8);
        drawRule(doc, this.left, this.y + 4, mid - textW / 2 - 12, tint(this.accent, 0.15), 0.5);
        drawRule(doc, mid + textW / 2 + 12, this.y + 4, this.left + this.contentW, tint(this.accent, 0.15), 0.5);
        this.y += 18;
        break;
      }
      case 'MODERN': {
        doc.roundedRect(this.left, this.y + 0.5, 3.2, 10, 1.6).fill(this.accent);
        putText(doc, label, this.left + 10, this.y, {
          font: this.fonts.bold,
          size: 10.2,
          color: this.ink,
          width: this.contentW - 10,
          lineBreak: false,
        });
        this.y += 17;
        break;
      }
      default: {
        putText(doc, label.toUpperCase(), this.left, this.y, {
          font: this.fonts.bold,
          size: 6.2,
          color: '#939891',
          width: this.contentW,
          characterSpacing: 1.9,
          lineBreak: false,
        });
        this.y += 15;
        break;
      }
    }
  }

  private tableStyle() {
    switch (this.layout) {
      case 'EDITORIAL':
        return {
          headerBg: '#F6F2E8',
          headerColor: shade(this.primary, 0.1),
          headerH: 24,
          headerRadius: 0,
          headerSpacing: 0.5,
          headerBottomRule: true,
          rowRule: '#E8E2D6',
          zebra: '#FBF9F4',
          outerBorder: null as string | null,
          subjectFont: this.fonts.bold,
          subjectSize: 8.1,
          subjectColor: this.ink,
          numericFont: this.fonts.regular,
          numericSize: 8,
          numericColor: '#30352F',
          totalFont: this.fonts.bold,
          totalColor: shade(this.primary, 0.05),
          numericAlign: 'center' as const,
          remarkFont: this.fonts.regular,
          remarkSize: 7.2,
          remarkColor: '#61675F',
          rowMinH: 24,
          gradeMode: 'pill' as const,
          pillRadius: 6.5,
        };
      case 'HERITAGE':
        return {
          headerBg: this.primary,
          headerColor: contrastText(this.primary),
          headerH: 24,
          headerRadius: 0,
          headerSpacing: 0.35,
          headerBottomRule: false,
          rowRule: '#DCD4C2',
          zebra: '#FBF8F0',
          outerBorder: '#DED7C6' as string | null,
          subjectFont: this.fonts.bold,
          subjectSize: 8.2,
          subjectColor: '#25241F',
          numericFont: this.fonts.regular,
          numericSize: 8.2,
          numericColor: '#2F2E28',
          totalFont: this.fonts.bold,
          totalColor: shade(this.primary, 0.08),
          numericAlign: 'center' as const,
          remarkFont: this.fonts.italic,
          remarkSize: 7.4,
          remarkColor: '#666156',
          rowMinH: 24,
          gradeMode: 'pill' as const,
          pillRadius: 5.5,
        };
      case 'MODERN':
        return {
          headerBg: this.primary,
          headerColor: contrastText(this.primary),
          headerH: 26,
          headerRadius: 6,
          headerSpacing: 0.4,
          headerBottomRule: false,
          rowRule: '#E4ECE9',
          zebra: '#F5F9F8',
          outerBorder: null as string | null,
          subjectFont: this.fonts.bold,
          subjectSize: 8,
          subjectColor: this.ink,
          numericFont: this.fonts.regular,
          numericSize: 8,
          numericColor: '#313832',
          totalFont: this.fonts.bold,
          totalColor: shade(this.primary, 0.06),
          numericAlign: 'center' as const,
          remarkFont: this.fonts.regular,
          remarkSize: 7.2,
          remarkColor: '#5E6761',
          rowMinH: 24,
          gradeMode: 'solid' as const,
          pillRadius: 7,
        };
      default:
        return {
          headerBg: 'none',
          headerColor: '#929790',
          headerH: 22,
          headerRadius: 0,
          headerSpacing: 0.7,
          headerBottomRule: true,
          rowRule: '#EAE6DE',
          zebra: null as string | null,
          outerBorder: null as string | null,
          subjectFont: this.fonts.regular,
          subjectSize: 8.4,
          subjectColor: '#262B26',
          numericFont: this.fonts.regular,
          numericSize: 8.2,
          numericColor: '#343934',
          totalFont: this.fonts.bold,
          totalColor: '#202520',
          numericAlign: 'right' as const,
          remarkFont: this.fonts.regular,
          remarkSize: 7.2,
          remarkColor: '#7A7F78',
          rowMinH: 26,
          gradeMode: 'plain' as const,
          pillRadius: 0,
        };
    }
  }

  private drawTable() {
    const doc = this.doc;
    const style = this.tableStyle();
    const showRemarks = this.template.showSubjectRemarks !== false;
    const rawCols = showRemarks
      ? [
          { key: 'subject', label: 'Subject', frac: 0.25, align: 'left' as const },
          { key: 'classExerciseScore', label: 'Class Ex.', frac: 0.085, align: style.numericAlign },
          { key: 'assignmentScore', label: 'Assign.', frac: 0.085, align: style.numericAlign },
          { key: 'continuousScore', label: 'C.A.', frac: 0.085, align: style.numericAlign },
          { key: 'examScore', label: 'Exam', frac: 0.085, align: style.numericAlign },
          { key: 'totalScore', label: 'Total', frac: 0.09, align: style.numericAlign },
          { key: 'grade', label: 'Grade', frac: 0.085, align: 'center' as const },
          { key: 'remark', label: 'Remark', frac: 0.235, align: 'left' as const },
        ]
      : [
          { key: 'subject', label: 'Subject', frac: 0.34, align: 'left' as const },
          { key: 'classExerciseScore', label: 'Class Ex.', frac: 0.11, align: style.numericAlign },
          { key: 'assignmentScore', label: 'Assign.', frac: 0.11, align: style.numericAlign },
          { key: 'continuousScore', label: 'C.A.', frac: 0.11, align: style.numericAlign },
          { key: 'examScore', label: 'Exam', frac: 0.11, align: style.numericAlign },
          { key: 'totalScore', label: 'Total', frac: 0.11, align: style.numericAlign },
          { key: 'grade', label: 'Grade', frac: 0.11, align: 'center' as const },
        ];
    const cols = rawCols.map((col) => ({ ...col, w: col.frac * this.contentW }));

    const drawHeader = () => {
      if (style.headerBg !== 'none') {
        if (style.headerRadius > 0) {
          doc.roundedRect(this.left, this.y, this.contentW, style.headerH, style.headerRadius).fill(style.headerBg);
        } else {
          doc.rect(this.left, this.y, this.contentW, style.headerH).fill(style.headerBg);
        }
      } else {
        drawRule(doc, this.left, this.y, this.left + this.contentW, this.primary, 0.85);
      }
      let cx = this.left;
      cols.forEach((col) => {
        const padL = col.key === 'subject' ? 9 : col.key === 'remark' ? 6 : 2;
        const padR = col.key === 'subject' ? 4 : col.key === 'remark' ? 4 : 2;
        putText(doc, col.label, cx + padL, this.y + (style.headerH - 7.5) / 2, {
          font: this.fonts.bold,
          size: 6.7,
          color: style.headerColor,
          width: col.w - padL - padR,
          align: col.align === 'left' ? 'left' : style.headerBg === 'none' ? 'left' : col.align,
          characterSpacing: style.headerSpacing,
          lineBreak: false,
          ellipsis: true,
        });
        cx += col.w;
      });
      if (style.headerBottomRule) {
        const lineColor = this.layout === 'MINIMAL' ? this.primary : this.accent;
        drawRule(doc, this.left, this.y + style.headerH, this.left + this.contentW, lineColor, this.layout === 'MINIMAL' ? 0.7 : 0.8);
      }
      this.y += style.headerH;
    };

    const gradeColor = (score: any) => {
      const level = scoreLevel(score);
      if (level === 'high') return this.primary;
      if (level === 'mid') return shade(this.accent, 0.12);
      if (level === 'low') return '#A23B2A';
      return '#7C827B';
    };

    const fmtScore = (value: any) => {
      if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '-';
      return Number(value).toFixed(1);
    };

    drawHeader();
    if (this.subjects.length === 0) {
      this.ensureSpace(42);
      putText(doc, 'No published subject results are available for this period.', this.left, this.y + 13, {
        font: this.fonts.italic,
        size: 8.4,
        color: '#7C827B',
        width: this.contentW,
        align: 'center',
        lineBreak: false,
      });
      this.y += 42;
    } else {
      this.subjects.forEach((sub, idx) => {
        const values: Record<string, string> = {
          subject: clean(sub.subject?.name || sub.subjectName, 'Subject'),
          classExerciseScore: fmtScore(sub.classExerciseScore),
          assignmentScore: fmtScore(sub.assignmentScore),
          continuousScore: fmtScore(sub.continuousScore),
          examScore: fmtScore(sub.examScore),
          totalScore: fmtScore(sub.totalScore ?? sub.score),
          grade: clean(sub.grade, '-'),
          remark: clean(sub.teacherComment || sub.remark, '-'),
        };
        const subjectCol = cols[0];
        const remarkCol = cols[cols.length - 1];
        const subjectPad = 9;
        const subjectH = measureText(doc, values.subject, style.subjectFont, style.subjectSize, subjectCol.w - subjectPad - 4, 1.5);
        const remarkH =
          showRemarks
            ? measureText(doc, values.remark, style.remarkFont, style.remarkSize, remarkCol.w - 12, 1.5)
            : 0;
        const rowH = Math.max(style.rowMinH, subjectH + 11, remarkH + 10);
        if (this.y + rowH > this.bottom - 2) {
          this.addPage();
          drawHeader();
        }
        const rowY = this.y;
        if (style.zebra && idx % 2 === 1) {
          doc.rect(this.left, rowY, this.contentW, rowH).fill(style.zebra);
        }
        let cx = this.left;
        cols.forEach((col) => {
          if (col.key === 'subject') {
            const th = measureText(doc, values.subject, style.subjectFont, style.subjectSize, col.w - subjectPad - 4, 1.5);
            putText(doc, values.subject, cx + subjectPad, rowY + (rowH - th) / 2, {
              font: style.subjectFont,
              size: style.subjectSize,
              color: style.subjectColor,
              width: col.w - subjectPad - 4,
              lineGap: 1.5,
            });
          } else if (col.key === 'remark') {
            const th = measureText(doc, values.remark, style.remarkFont, style.remarkSize, col.w - 12, 1.5);
            putText(doc, values.remark, cx + 6, rowY + (rowH - th) / 2, {
              font: style.remarkFont,
              size: style.remarkSize,
              color: style.remarkColor,
              width: col.w - 12,
              lineGap: 1.5,
            });
          } else if (col.key === 'grade') {
            const score = sub.totalScore ?? sub.score;
            const color = gradeColor(score);
            if (style.gradeMode === 'plain') {
              putText(doc, values.grade, cx, rowY + (rowH - 8.5) / 2, {
                font: this.fonts.bold,
                size: 8.4,
                color,
                width: col.w,
                align: 'center',
                lineBreak: false,
              });
            } else {
              const pillW = Math.max(22, textWidth(doc, values.grade, this.fonts.bold, 6.9) + 11);
              const pillH = 13;
              const pillX = cx + (col.w - pillW) / 2;
              const pillY = rowY + (rowH - pillH) / 2;
              const level = scoreLevel(score);
              if (style.gradeMode === 'solid' && level === 'high') {
                doc.roundedRect(pillX, pillY, pillW, pillH, style.pillRadius).fill(color);
                putText(doc, values.grade, pillX, pillY + 3.8, {
                  font: this.fonts.bold,
                  size: 6.9,
                  color: contrastText(color),
                  width: pillW,
                  align: 'center',
                  lineBreak: false,
                });
              } else {
                const bg = level === 'none' ? '#F1F2F0' : tint(color, 0.84);
                doc.roundedRect(pillX, pillY, pillW, pillH, style.pillRadius).fill(bg);
                putText(doc, values.grade, pillX, pillY + 3.8, {
                  font: this.fonts.bold,
                  size: 6.9,
                  color: level === 'none' ? '#6B716A' : shade(color, 0.08),
                  width: pillW,
                  align: 'center',
                  lineBreak: false,
                });
              }
            }
          } else {
            const isTotal = col.key === 'totalScore';
            const font = isTotal ? style.totalFont : style.numericFont;
            const color = isTotal ? style.totalColor : style.numericColor;
            const size = isTotal ? style.numericSize + 0.2 : style.numericSize;
            const pad = col.align === 'right' ? 10 : 2;
            putText(doc, values[col.key] || '-', cx + 2, rowY + (rowH - (size + 1.5)) / 2, {
              font,
              size,
              color,
              width: col.w - 2 - pad,
              align: col.align,
              lineBreak: false,
            });
          }
          cx += col.w;
        });
        drawRule(doc, this.left, rowY + rowH, this.left + this.contentW, style.rowRule, 0.55);
        if (style.outerBorder) {
          doc.moveTo(this.left, rowY).lineTo(this.left, rowY + rowH).strokeColor(style.outerBorder).lineWidth(0.5).stroke();
          doc
            .moveTo(this.left + this.contentW, rowY)
            .lineTo(this.left + this.contentW, rowY + rowH)
            .strokeColor(style.outerBorder)
            .lineWidth(0.5)
            .stroke();
        }
        this.y += rowH;
      });
    }
    this.y += 13;
  }

  // ---------- Performance summary ----------

  private overallGrade() {
    const avg = Number(this.data.averagePercentage);
    if (!Number.isFinite(avg)) return '-';
    const band = this.gradingKey.find((b) => {
      const min = Number(b.minimumPercentage);
      const max = Number(b.maximumPercentage);
      return Number.isFinite(min) && Number.isFinite(max) && avg >= min && avg <= max;
    });
    if (band?.grade) return String(band.grade);
    if (avg >= 80) return 'A';
    if (avg >= 70) return 'B';
    if (avg >= 60) return 'C';
    if (avg >= 50) return 'D';
    return 'F';
  }

  private summaryItems(): SummaryItem[] {
    const avgNum = Number(this.data.averagePercentage);
    const average = Number.isFinite(avgNum) ? `${avgNum.toFixed(1)}%` : '-';
    const gpa = this.data.gpa !== null && this.data.gpa !== undefined && Number.isFinite(Number(this.data.gpa))
      ? `GPA ${Number(this.data.gpa).toFixed(2)}`
      : '';
    const scoreValues = this.subjects
      .map((s) => Number(s.totalScore ?? s.score))
      .filter((v) => Number.isFinite(v));
    const totalMarks = scoreValues.length
      ? scoreValues.reduce((a, b) => a + b, 0).toFixed(1)
      : this.data.overallScore !== null && this.data.overallScore !== undefined
        ? Number(this.data.overallScore).toFixed(1)
        : '-';

    const items: SummaryItem[] = [
      { label: 'Total Marks', value: totalMarks },
      { label: 'Average Score', value: average, sub: gpa || undefined },
      { label: 'Overall Grade', value: this.overallGrade() },
    ];
    if (this.template.showPosition !== false) {
      items.push({
        label: 'Class Position',
        value: this.data.rank
          ? `${this.data.rank}${this.data.totalStudents ? ` of ${this.data.totalStudents}` : ''}`
          : '-',
      });
    }
    if (this.template.showAttendance !== false) {
      const days = this.data.attendanceDays;
      const total = this.data.totalTeachingDays;
      items.push({
        label: 'Attendance',
        value: days !== null && days !== undefined ? `${days}${total ? ` / ${total} days` : ' days'}` : '-',
      });
    }
    if (this.template.showPromotionStatus !== false) {
      items.push({
        label: 'Promotion Status',
        value: titleCase(this.data.promotionStatus || '-'),
      });
    }
    return items;
  }

  private drawSummary() {
    const doc = this.doc;
    const items = this.summaryItems();
    if (items.length === 0) return;
    const cols = items.length <= 4 ? items.length : 3;
    const rows = Math.ceil(items.length / cols);

    switch (this.layout) {
      case 'EDITORIAL': {
        const rowH = 44;
        const totalH = rows * rowH;
        this.ensureSpace(totalH + 14);
        const cellW = this.contentW / cols;
        drawRule(doc, this.left, this.y, this.left + this.contentW, this.primary, 0.75);
        items.forEach((item, index) => {
          const col = index % cols;
          const row = Math.floor(index / cols);
          const cx = this.left + col * cellW;
          const cy = this.y + row * rowH;
          if (row > 0) drawRule(doc, this.left, cy, this.left + this.contentW, '#E8E2D6', 0.5);
          if (col > 0 && row === 0) {
            doc.moveTo(cx, cy + 9).lineTo(cx, cy + rowH - 8).strokeColor('#E4DED2').lineWidth(0.5).stroke();
          }
          if (col > 0 && row > 0) {
            doc.moveTo(cx, cy + 7).lineTo(cx, cy + rowH - 7).strokeColor('#E8E2D6').lineWidth(0.5).stroke();
          }
          putText(doc, item.label.toUpperCase(), cx + (col === 0 ? 0 : 11), cy + 9, {
            font: this.fonts.bold,
            size: 6,
            color: '#7D827A',
            width: cellW - 16,
            characterSpacing: 1.1,
            lineBreak: false,
            ellipsis: true,
          });
          putText(doc, item.value, cx + (col === 0 ? 0 : 11), cy + 18, {
            font: this.fonts.displayBold,
            size: 15.5,
            color: shade(this.primary, 0.12),
            width: cellW - 16,
            lineBreak: false,
            ellipsis: true,
          });
          if (item.sub) {
            putText(doc, item.sub, cx + (col === 0 ? 0 : 11), cy + 35, {
              font: this.fonts.regular,
              size: 6.1,
              color: '#8B8F88',
              width: cellW - 16,
              lineBreak: false,
            });
          }
        });
        drawRule(doc, this.left, this.y + totalH, this.left + this.contentW, '#DAD3C5', 0.55);
        this.y += totalH + 17;
        break;
      }
      case 'HERITAGE': {
        const pad = 10;
        const rowH = 36;
        const boxH = rows * rowH + pad * 2;
        this.ensureSpace(boxH + 14);
        doc.rect(this.left, this.y, this.contentW, boxH).fill('#FCFAF5');
        doc.rect(this.left, this.y, this.contentW, boxH).strokeColor('#D8CEB9').lineWidth(0.6).stroke();
        doc
          .rect(this.left + 2.4, this.y + 2.4, this.contentW - 4.8, boxH - 4.8)
          .strokeColor(tint(this.accent, 0.6))
          .lineWidth(0.35)
          .stroke();
        const innerX = this.left + pad;
        const innerW = this.contentW - pad * 2;
        const cellW = innerW / cols;
        items.forEach((item, index) => {
          const col = index % cols;
          const row = Math.floor(index / cols);
          const cx = innerX + col * cellW;
          const cy = this.y + pad + row * rowH;
          if (row > 0) drawRule(doc, innerX, cy, innerX + innerW, '#E4DAC7', 0.45);
          if (col > 0) {
            doc.moveTo(cx, cy + 7).lineTo(cx, cy + rowH - 7).strokeColor('#E4DAC7').lineWidth(0.45).stroke();
          }
          putText(doc, item.label.toUpperCase(), cx + 5, cy + 6, {
            font: this.fonts.bold,
            size: 5.8,
            color: '#857C6C',
            width: cellW - 10,
            align: 'center',
            characterSpacing: 1.1,
            lineBreak: false,
            ellipsis: true,
          });
          putText(doc, item.value, cx + 5, cy + 15, {
            font: this.fonts.displayBold,
            size: 14,
            color: shade(this.primary, 0.08),
            width: cellW - 10,
            align: 'center',
            lineBreak: false,
            ellipsis: true,
          });
          if (item.sub) {
            putText(doc, item.sub, cx + 5, cy + 29, {
              font: this.fonts.italic,
              size: 5.8,
              color: '#8A8376',
              width: cellW - 10,
              align: 'center',
              lineBreak: false,
            });
          }
        });
        this.y += boxH + 16;
        break;
      }
      case 'MODERN': {
        const gap = 8;
        const tileH = 48;
        const totalH = rows * tileH + (rows - 1) * gap;
        this.ensureSpace(totalH + 14);
        const tileW = (this.contentW - gap * (cols - 1)) / cols;
        items.forEach((item, index) => {
          const col = index % cols;
          const row = Math.floor(index / cols);
          const tx = this.left + col * (tileW + gap);
          const ty = this.y + row * (tileH + gap);
          const isPromotion = item.label.toLowerCase().includes('promotion');
          const bg = isPromotion ? tint(this.accent, 0.85) : tint(this.primary, 0.92);
          doc.roundedRect(tx, ty, tileW, tileH, 8).fill(bg);
          putText(doc, item.label.toUpperCase(), tx + 10, ty + 9, {
            font: this.fonts.bold,
            size: 5.9,
            color: isPromotion ? shade(this.accent, 0.35) : '#65726C',
            width: tileW - 20,
            characterSpacing: 1,
            lineBreak: false,
            ellipsis: true,
          });
          putText(doc, item.value, tx + 10, ty + 19, {
            font: this.fonts.bold,
            size: 15,
            color: isPromotion ? shade(this.accent, 0.32) : shade(this.primary, 0.08),
            width: tileW - 20,
            lineBreak: false,
            ellipsis: true,
          });
          if (item.sub) {
            putText(doc, item.sub, tx + 10, ty + 36, {
              font: this.fonts.regular,
              size: 6,
              color: '#6E7A74',
              width: tileW - 20,
              lineBreak: false,
            });
          }
        });
        this.y += totalH + 17;
        break;
      }
      default: {
        const rowH = 40;
        const totalH = rows * rowH;
        this.ensureSpace(totalH + 12);
        const cellW = this.contentW / cols;
        drawRule(doc, this.left, this.y, this.left + this.contentW, '#DCD8CF', 0.6);
        items.forEach((item, index) => {
          const col = index % cols;
          const row = Math.floor(index / cols);
          const cx = this.left + col * cellW;
          const cy = this.y + row * rowH;
          if (row > 0) drawRule(doc, this.left, cy, this.left + this.contentW, '#E8E4DC', 0.45);
          if (col > 0) {
            doc.moveTo(cx, cy + (row === 0 ? 0 : 8)).lineTo(cx, cy + rowH - 8).strokeColor('#E8E4DC').lineWidth(0.45).stroke();
          }
          putText(doc, item.label.toUpperCase(), cx + (col === 0 ? 0 : 12), cy + 8, {
            font: this.fonts.bold,
            size: 5.7,
            color: '#969A93',
            width: cellW - 16,
            characterSpacing: 1.3,
            lineBreak: false,
            ellipsis: true,
          });
          putText(doc, item.value, cx + (col === 0 ? 0 : 12), cy + 17, {
            font: this.fonts.displayBold,
            size: 14.5,
            color: '#252A25',
            width: cellW - 16,
            lineBreak: false,
            ellipsis: true,
          });
          if (item.sub) {
            putText(doc, item.sub, cx + (col === 0 ? 0 : 12), cy + 33, {
              font: this.fonts.regular,
              size: 5.9,
              color: '#959992',
              width: cellW - 16,
              lineBreak: false,
            });
          }
        });
        this.y += totalH + 14;
        break;
      }
    }
  }

  // ---------- Grading key ----------

  private drawGradingKey() {
    if (this.template.showGradingKey === false || this.gradingKey.length === 0) return;
    const doc = this.doc;
    this.ensureSpace(38);
    const heading = 'GRADING KEY';
    switch (this.layout) {
      case 'EDITORIAL':
        putText(doc, heading, this.left, this.y, {
          font: this.fonts.bold,
          size: 6.2,
          color: shade(this.accent, 0.06),
          width: this.contentW,
          characterSpacing: 1.5,
          lineBreak: false,
        });
        this.y += 12;
        break;
      case 'HERITAGE':
        putText(doc, heading, this.left, this.y, {
          font: this.fonts.displayBold,
          size: 7.4,
          color: this.primary,
          width: this.contentW,
          align: 'center',
          characterSpacing: 1.6,
          lineBreak: false,
        });
        this.y += 14;
        break;
      case 'MODERN':
        putText(doc, heading, this.left, this.y, {
          font: this.fonts.bold,
          size: 7.4,
          color: '#66736D',
          width: this.contentW,
          characterSpacing: 1.3,
          lineBreak: false,
        });
        this.y += 14;
        break;
      default:
        putText(doc, 'Grading key', this.left, this.y, {
          font: this.fonts.italic,
          size: 7.4,
          color: '#8E938C',
          width: this.contentW,
          lineBreak: false,
        });
        this.y += 13;
        break;
    }

    const size = 6.8;
    const gap = this.layout === 'MINIMAL' ? 10 : 5;
    const chipH = this.layout === 'MINIMAL' ? 14 : 18;
    const padX = this.layout === 'MINIMAL' ? 0 : 8;
    const rowGap = 5;
    const rows: { grade: string; detail: string; gw: number; dw: number; w: number }[][] = [];
    let row: { grade: string; detail: string; gw: number; dw: number; w: number }[] = [];
    let rowW = 0;
    for (const band of this.gradingKey) {
      const grade = clean(band.grade, '-');
      const min = Number(band.minimumPercentage);
      const max = Number(band.maximumPercentage);
      const range = Number.isFinite(min) && Number.isFinite(max) ? `${min}-${max}%` : '';
      const remark = clean(band.remark);
      const detail = [range, remark].filter(Boolean).join('  ·  ');
      const gw = textWidth(doc, grade, this.fonts.bold, size);
      const dw = detail ? textWidth(doc, detail, this.fonts.regular, size) : 0;
      const w = gw + (detail ? 5 + dw : 0) + padX * 2;
      if (row.length > 0 && rowW + gap + w > this.contentW) {
        rows.push(row);
        row = [];
        rowW = 0;
      }
      row.push({ grade, detail, gw, dw, w });
      rowW += (row.length > 1 ? gap : 0) + w;
    }
    if (row.length > 0) rows.push(row);

    rows.forEach((chips, rowIndex) => {
      if (rowIndex > 0 && this.y + chipH > this.bottom) this.addPage();
      let cx = this.left;
      chips.forEach((chip) => {
        if (this.layout !== 'MINIMAL') {
          const bg = this.layout === 'MODERN' ? tint(this.primary, 0.91) : this.layout === 'HERITAGE' ? '#FCFAF4' : '#FAF7F0';
          const border = this.layout === 'MODERN' ? null : this.layout === 'HERITAGE' ? '#DBD1BD' : '#E7E0D2';
          const radius = this.layout === 'MODERN' ? 9 : this.layout === 'EDITORIAL' ? 8 : 2;
          doc.roundedRect(cx, this.y, chip.w, chipH, radius).fill(bg);
          if (border) doc.roundedRect(cx, this.y, chip.w, chipH, radius).strokeColor(border).lineWidth(0.5).stroke();
        }
        putText(doc, chip.grade, cx + padX, this.y + (chipH - 7.5) / 2, {
          font: this.fonts.bold,
          size,
          color: this.layout === 'MINIMAL' ? '#4E544D' : this.primary,
          width: chip.gw + 2,
          lineBreak: false,
        });
        if (chip.detail) {
          putText(doc, chip.detail, cx + padX + chip.gw + 5, this.y + (chipH - 7.5) / 2, {
            font: this.fonts.regular,
            size,
            color: this.layout === 'MINIMAL' ? '#9A9E97' : '#666C64',
            width: chip.dw + 2,
            lineBreak: false,
          });
        }
        cx += chip.w + gap;
      });
      this.y += chipH + (rowIndex < rows.length - 1 ? rowGap : 0);
    });
    if (this.layout === 'MINIMAL') {
      drawRule(doc, this.left, this.y + 4, this.left + this.contentW, '#ECE8E0', 0.45);
      this.y += 12;
    } else {
      this.y += 12;
    }
  }

  // ---------- Remarks ----------

  private drawRemarks() {
    const doc = this.doc;
    const blocks: { label: string; name: string; text: string }[] = [];
    if (this.template.showClassTeacherRemark !== false) {
      blocks.push({
        label: "Class Teacher's Remark",
        name: clean(this.data.classTeacherName),
        text: clean(this.data.teacherComment, 'No remark recorded.'),
      });
    }
    if (this.template.showHeadTeacherRemark !== false) {
      blocks.push({
        label: "Head Teacher's Remark",
        name: clean(this.data.headTeacherName || this.school.principalName),
        text: clean(this.data.principalComment, 'No remark recorded.'),
      });
    }
    if (blocks.length === 0) return;

    const cols = blocks.length === 1 ? 1 : 2;
    const gap = 12;
    const colW = (this.contentW - gap * (cols - 1)) / cols;
    const padX = this.layout === 'MINIMAL' ? 12 : 12;
    const padY = this.layout === 'MINIMAL' ? 2 : 11;
    const innerW = colW - padX * 2;

    const metrics = blocks.map((block) => {
      const labelH = measureText(doc, block.label.toUpperCase(), this.fonts.bold, 6.3, innerW, 0, 1.2);
      const nameH = block.name ? measureText(doc, block.name, this.fonts.bold, 6.4, innerW) : 0;
      const textSize = this.layout === 'HERITAGE' ? 8.6 : 8.3;
      const textFont = this.layout === 'HERITAGE' ? this.fonts.italic : this.fonts.regular;
      const textH = measureText(doc, block.text, textFont, textSize, innerW, 2.4);
      const height = padY * 2 + labelH + (block.name ? 3 + nameH : 0) + 5 + textH;
      return { ...block, labelH, nameH, textH, height, textSize, textFont };
    });
    const blockH = Math.max(...metrics.map((m) => m.height));
    this.ensureSpace(blockH + 14);

    metrics.forEach((block, index) => {
      const x = this.left + index * (colW + gap);
      const y = this.y;
      const h = blockH;
      if (this.layout === 'EDITORIAL') {
        doc.roundedRect(x, y, colW, h, 4).fill('#FAF8F3');
        doc.roundedRect(x, y, colW, h, 4).strokeColor('#E8E2D6').lineWidth(0.55).stroke();
        doc.rect(x, y + 10, 2.4, Math.max(8, h - 20)).fill(this.accent);
      } else if (this.layout === 'HERITAGE') {
        doc.rect(x, y, colW, h).fill('#FCFAF5');
        doc.rect(x, y, colW, h).strokeColor('#D8CEB9').lineWidth(0.6).stroke();
      } else if (this.layout === 'MODERN') {
        doc.roundedRect(x, y, colW, h, 10).fill(tint(this.primary, 0.93));
        doc.roundedRect(x, y + 10, 3, Math.max(8, h - 20), 1.5).fill(index === 0 ? this.primary : this.accent);
      } else {
        doc.rect(x, y, 1.4, h).fill(tint(this.primary, 0.3));
      }
      let ty = y + padY;
      const textColor = this.layout === 'HERITAGE' ? shade(this.accent, 0.35) : this.layout === 'EDITORIAL' ? shade(this.accent, 0.05) : this.layout === 'MODERN' ? shade(this.primary, 0.1) : '#959A93';
      ty = putText(doc, block.label.toUpperCase(), x + padX, ty, {
        font: this.fonts.bold,
        size: 6.3,
        color: textColor,
        width: innerW,
        characterSpacing: 1.2,
        lineGap: 0.5,
      });
      if (block.name) {
        ty = putText(doc, block.name, x + padX, ty + 3, {
          font: this.fonts.bold,
          size: 6.4,
          color: '#5D655D',
          width: innerW,
          lineBreak: false,
          ellipsis: true,
        });
      }
      putText(doc, block.text, x + padX, ty + 5, {
        font: block.textFont,
        size: block.textSize,
        color: this.layout === 'HERITAGE' ? '#33322C' : '#2F352F',
        width: innerW,
        lineGap: 2.4,
      });
    });
    this.y += blockH + 16;
  }

  // ---------- Signatures / footer ----------

  private drawSignatures() {
    if (this.template.showSignatures === false) return;
    const doc = this.doc;
    const blockH = 94;
    this.ensureSpace(blockH + 8);
    const gap = 24;
    const colW = (this.contentW - gap) / 2;
    const leftX = this.left;
    const rightX = this.left + colW + gap;
    const lineY = this.y + 49;
    const lineColor = this.layout === 'MODERN' ? shade(this.primary, 0.15) : this.layout === 'HERITAGE' ? '#9B8F79' : this.layout === 'MINIMAL' ? '#BCB8AF' : '#8B8F88';

    if (this.layout === 'HERITAGE') {
      drawRule(doc, leftX, lineY, leftX + colW - 4, lineColor, 0.7);
      drawRule(doc, leftX, lineY + 2.4, leftX + colW - 4, tint(this.accent, 0.4), 0.4);
      drawRule(doc, rightX, lineY, rightX + colW - 4, lineColor, 0.7);
      drawRule(doc, rightX, lineY + 2.4, rightX + colW - 4, tint(this.accent, 0.4), 0.4);
    } else {
      drawRule(doc, leftX, lineY, leftX + colW - 4, lineColor, 0.65);
      drawRule(doc, rightX, lineY, rightX + colW - 4, lineColor, 0.65);
    }

    if (this.images.signature) {
      const sigW = Math.min(108, colW - 58);
      drawImageContain(doc, this.images.signature, rightX, lineY - 31, sigW, 28);
    }
    if (this.template.showStamp !== false && this.images.stamp) {
      const size = 38;
      drawImageContain(doc, this.images.stamp, rightX + colW - size - 2, lineY - 47, size, size);
    }

    const classTeacher = clean(this.data.classTeacherName, '________________');
    const headTeacher = clean(this.data.headTeacherName || this.school.principalName, '________________');
    const labelColor = this.layout === 'MODERN' ? '#6D7973' : '#7B8079';

    putText(doc, 'CLASS TEACHER', leftX, lineY + 7, {
      font: this.fonts.bold,
      size: 5.7,
      color: labelColor,
      width: colW - 6,
      characterSpacing: 1.2,
      lineBreak: false,
    });
    putText(doc, classTeacher, leftX, lineY + 15, {
      font: this.fonts.bold,
      size: 8.2,
      color: '#2A302A',
      width: colW - 6,
      lineBreak: false,
      ellipsis: true,
    });
    putText(doc, 'HEAD TEACHER', rightX, lineY + 7, {
      font: this.fonts.bold,
      size: 5.7,
      color: labelColor,
      width: colW - 6,
      characterSpacing: 1.2,
      lineBreak: false,
    });
    putText(doc, headTeacher, rightX, lineY + 15, {
      font: this.fonts.bold,
      size: 8.2,
      color: '#2A302A',
      width: colW - 6,
      lineBreak: false,
      ellipsis: true,
    });
    putText(doc, `Date of Issue:  ${this.issueDateStr}`, leftX, lineY + 30, {
      font: this.fonts.regular,
      size: 6.8,
      color: '#7C827A',
      width: colW - 6,
      lineBreak: false,
    });
    this.y += blockH;
  }

  private drawFooters() {
    const doc = this.doc;
    const range = doc.bufferedPageRange();
    const totalPages = this.pageCount;
    const note = clean(
      this.template.footerNote,
      `Issued on ${this.issueDateStr} by ${this.schoolName}.`,
    );
    for (let i = 0; i < totalPages; i++) {
      const pageIndex = this.pageStart + i;
      if (pageIndex >= range.start + range.count) break;
      doc.switchToPage(pageIndex);
      const pageNo = `Page ${i + 1} of ${totalPages}`;
      const y = this.footerY;
      if (this.layout === 'EDITORIAL') {
        drawRule(doc, this.left, y - 11, this.left + this.contentW, '#E4DED2', 0.5);
        putText(doc, note, this.left, y, {
          font: this.fonts.regular,
          size: 6.3,
          color: '#868B83',
          width: this.contentW - 78,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, pageNo, this.left + this.contentW - 74, y, {
          font: this.fonts.bold,
          size: 6.3,
          color: this.primary,
          width: 74,
          align: 'right',
          lineBreak: false,
        });
      } else if (this.layout === 'HERITAGE') {
        drawRule(doc, this.left, y - 10, this.left + this.contentW, '#E3D9C5', 0.45);
        putText(doc, note, this.left, y, {
          font: this.fonts.italic,
          size: 6.3,
          color: '#837C6E',
          width: this.contentW - 78,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, pageNo, this.left + this.contentW - 74, y, {
          font: this.fonts.regular,
          size: 6.3,
          color: '#6F685B',
          width: 74,
          align: 'right',
          lineBreak: false,
        });
      } else if (this.layout === 'MODERN') {
        doc.rect(this.left, y + 1.8, 3.4, 3.4).fill(this.accent);
        putText(doc, note, this.left + 9, y, {
          font: this.fonts.regular,
          size: 6.3,
          color: '#75817B',
          width: this.contentW - 88,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, pageNo, this.left + this.contentW - 74, y, {
          font: this.fonts.bold,
          size: 6.3,
          color: this.primary,
          width: 74,
          align: 'right',
          lineBreak: false,
        });
      } else {
        drawRule(doc, this.left, y - 10, this.left + this.contentW, '#ECE8E0', 0.45);
        putText(doc, note, this.left, y, {
          font: this.fonts.regular,
          size: 6.1,
          color: '#989C95',
          width: this.contentW - 72,
          lineBreak: false,
          ellipsis: true,
        });
        putText(doc, pageNo, this.left + this.contentW - 68, y, {
          font: this.fonts.regular,
          size: 6.1,
          color: '#7E837C',
          width: 68,
          align: 'right',
          lineBreak: false,
        });
      }
    }
  }
}
