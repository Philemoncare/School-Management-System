import { Injectable, Optional } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { PdfImageSet, clean, fmtDate } from './pdf-kit';
import { drawReportCard } from './report-card-design';
import { drawIdCardSide, idCardDimensions } from './id-card-design';
import { drawReceipt } from './receipt-design';
import { drawTranscript } from './transcript-design';
import { PythonClientService } from '../python/python-client.service';
import { StorageService } from '../../storage/storage.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const sharp: any = require('sharp');

let PdfDocumentCtor: any = null;
function getPdfDocumentCtor() {
  if (!PdfDocumentCtor) {
    // Loaded lazily: pdfkit's fontkit dependency is ESM-only, which Jest's CJS
    // runtime cannot parse at import time even though Node loads it fine.
    PdfDocumentCtor = require('pdfkit');
  }
  return PdfDocumentCtor;
}

type Img = Buffer | null;

@Injectable()
export class PdfService {
  constructor(
    @Optional() private readonly python?: PythonClientService,
    @Optional() private readonly storage?: StorageService,
  ) {}

  async loadImage(src?: string | null): Promise<Img> {
    if (!src || typeof src !== 'string') return null;
    const value = src.trim();
    if (!value) return null;
    try {
      if (value.startsWith('data:')) {
        const base64 = value.split(',')[1];
        if (!base64) return null;
        const buffer = Buffer.from(base64, 'base64');
        return buffer.length > 0 ? buffer : null;
      }
      if (/^https?:\/\//i.test(value)) {
        const res = await fetch(value, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        return Buffer.from(arr);
      }
      if (/^[A-Za-z0-9+/=\s]+$/.test(value) && value.length > 100) {
        return Buffer.from(value, 'base64');
      }
    } catch {
      return null;
    }
    return null;
  }

  private async loadAssetImage(
    schoolId: string | null | undefined,
    assetId: string | null | undefined,
  ): Promise<Img> {
    if (!schoolId || !assetId || !this.storage) return null;
    try {
      return await this.storage.readAssetBufferForServer(schoolId, assetId, 'DISPLAY');
    } catch {
      return null;
    }
  }

  private async normalizeForPdf(buffer: Buffer | null): Promise<Img> {
    if (!buffer || !buffer.length) return null;
    if (this.isDrawableImage(buffer)) return buffer;
    try {
      const png = await sharp(buffer, { failOn: 'error', limitInputPixels: 40_000_000 })
        .rotate()
        .png()
        .toBuffer();
      return this.isDrawableImage(png) ? png : null;
    } catch {
      return null;
    }
  }

  async loadImages(input: {
    logo?: string | null;
    photo?: string | null;
    signature?: string | null;
    stamp?: string | null;
    logoAssetId?: string | null;
    photoAssetId?: string | null;
    signatureAssetId?: string | null;
    stampAssetId?: string | null;
    schoolId?: string | null;
  }): Promise<PdfImageSet> {
    const resolve = async (
      assetId: string | null | undefined,
      src: string | null | undefined,
    ): Promise<Img> => {
      const fromStorage = await this.loadAssetImage(input.schoolId, assetId);
      if (fromStorage) return fromStorage;
      return this.loadImage(src);
    };
    const [logo, photo, signature, stamp] = await Promise.all([
      resolve(input.logoAssetId, input.logo),
      resolve(input.photoAssetId, input.photo),
      resolve(input.signatureAssetId, input.signature),
      resolve(input.stampAssetId, input.stamp),
    ]);
    const normalized = await Promise.all([
      this.normalizeForPdf(logo),
      this.normalizeForPdf(photo),
      this.normalizeForPdf(signature),
      this.normalizeForPdf(stamp),
    ]);
    const [safeLogo, safePhoto, safeSignature, safeStamp] = normalized;
    return { logo: safeLogo, photo: safePhoto, signature: safeSignature, stamp: safeStamp };
  }

  private isDrawableImage(buffer: Buffer) {
    if (!buffer || buffer.length < 4) return false;
    const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8;
    return isPng || isJpg;
  }

  async qrBuffer(text: string) {
    // Prefer the Python QR engine; fall back to the local encoder only if the
    // sidecar cannot be reached so ID card printing never stalls silently.
    if (this.python) {
      const pythonPng = await this.python.generateQrPng(text, { size: 420, errorCorrection: 'M' });
      if (pythonPng) return pythonPng;
    }
    return QRCode.toBuffer(text, { type: 'png', width: 420, margin: 1, errorCorrectionLevel: 'M' });
  }

  private renderToBuffer(build: (doc: any) => void, options: { size?: [number, number] | 'A4' } = {}): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const PDFDocument = getPdfDocumentCtor();
      const doc = new PDFDocument({ size: options.size || 'A4', margin: 0, bufferPages: true, autoFirstPage: true });
      const chunks: any[] = [];
      doc.on('data', (chunk: any) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks as any) as Buffer));
      doc.on('error', reject);
      try {
        build(doc);
      } catch (err) {
        reject(err);
        return;
      }
      doc.end();
    });
  }

  async renderReportCardPdf(data: any): Promise<Buffer> {
    const images = await this.loadImages({
      schoolId: data.school?.id || data.schoolId,
      logo: data.school?.logo,
      logoAssetId: data.school?.logoAssetId,
      photo: data.student?.photoUrl,
      photoAssetId: data.student?.photoAssetId,
      signature: data.school?.signatureUrl,
      signatureAssetId: data.school?.signatureAssetId,
      stamp: data.school?.stampUrl,
      stampAssetId: data.school?.stampAssetId,
    });
    return this.renderToBuffer((doc) => drawReportCard(doc, data, images));
  }

  async renderReceiptPdf(data: any): Promise<Buffer> {
    const images = await this.loadImages({
      schoolId: data.school?.id || data.schoolId,
      logo: data.school?.logo,
      logoAssetId: data.school?.logoAssetId,
      stamp: data.school?.stampUrl,
      stampAssetId: data.school?.stampAssetId,
    });
    return this.renderToBuffer((doc) => drawReceipt(doc, data, images));
  }

  async renderReportCardsPdf(list: any[]): Promise<Buffer> {
    const prepared: { data: any; images: PdfImageSet }[] = [];
    for (const data of list) {
      const images = await this.loadImages({
        schoolId: data.school?.id || data.schoolId,
        logo: data.school?.logo,
        logoAssetId: data.school?.logoAssetId,
        photo: data.student?.photoUrl,
        photoAssetId: data.student?.photoAssetId,
        signature: data.school?.signatureUrl,
        signatureAssetId: data.school?.signatureAssetId,
        stamp: data.school?.stampUrl,
        stampAssetId: data.school?.stampAssetId,
      });
      prepared.push({ data, images });
    }
    return this.renderToBuffer((doc) => {
      prepared.forEach((item, index) => {
        if (index > 0) doc.addPage({ size: 'A4', margin: 0 });
        drawReportCard(doc, item.data, item.images);
      });
    });
  }

  async renderTranscriptPdf(data: any): Promise<Buffer> {
    const images = await this.loadImages({
      schoolId: data.school?.id || data.schoolId,
      logo: data.school?.logo,
      logoAssetId: data.school?.logoAssetId,
      signature: data.school?.signatureUrl,
      signatureAssetId: data.school?.signatureAssetId,
      stamp: data.school?.stampUrl,
      stampAssetId: data.school?.stampAssetId,
    });
    return this.renderToBuffer((doc) => drawTranscript(doc, data, images));
  }

  async renderIdCardsPdf(
    cards: any[],
    school: any,
    template: any,
    options: { verifyBaseUrl?: string; side?: 'both' | 'front' | 'back'; layout?: 'sheet' | 'single' } = {},
  ): Promise<Buffer> {
    const orientation = String(template?.orientation || 'PORTRAIT').toUpperCase() === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT';
    const { w: cardW, h: cardH }: { w: number; h: number } = idCardDimensions(orientation);
    const verifyBase = String(options.verifyBaseUrl || '').replace(/\/+$/, '');
    const side = options.side === 'front' || options.side === 'back' ? options.side : 'both';
    const single = options.layout === 'single';

    const prepared: any[] = [];
    for (const card of cards) {
      const images = await this.loadImages({
        schoolId: school?.id,
        logo: school?.logo,
        logoAssetId: school?.logoAssetId,
        photo: card.student?.photoUrl,
        photoAssetId: card.student?.photoAssetId,
        signature: school?.signatureUrl,
        signatureAssetId: school?.signatureAssetId,
        stamp: school?.stampUrl,
        stampAssetId: school?.stampAssetId,
      });
      const verifyUrl = card.verifyUrl || (verifyBase && card.verificationToken ? `${verifyBase}/verify/student-card/${card.verificationToken}` : '');
      if (template?.showQr !== false && verifyUrl) {
        try {
          images.qr = await this.qrBuffer(verifyUrl);
        } catch {
          images.qr = null;
        }
      }
      prepared.push({ card, images, verifyUrl });
    }

    const drawSide = (doc: any, x: number, y: number, item: any, cardSide: 'front' | 'back') => {
      drawIdCardSide(doc, {
        side: cardSide,
        x,
        y,
        w: cardW,
        h: cardH,
        card: item.card,
        school,
        template,
        images: item.images,
        verifyBaseUrl: verifyBase,
        verifyUrlText: item.verifyUrl,
      });
    };

    if (single) {
      return this.renderToBuffer(
        (doc) => {
          const sides: ('front' | 'back')[] = side === 'both' ? ['front', 'back'] : [side];
          sides.forEach((cardSide, index) => {
            if (index > 0) doc.addPage({ size: [cardW, cardH], margin: 0 });
            const item = prepared[0];
            if (item) drawSide(doc, 0, 0, item, cardSide);
          });
        },
        { size: [cardW, cardH] },
      );
    }

    const gap = 14;
    const crop = 7;
    const margin = 30;
    const pageW = 595.28;
    const pageH = 841.89;
    const cols = Math.max(1, Math.floor((pageW - margin * 2 + gap) / (cardW + gap)));
    const rows = Math.max(1, Math.floor((pageH - margin * 2 + gap) / (cardH + gap)));
    const perPage = cols * rows;

    // Group cards into print sheets, each sheet carrying all requested sides.
    const sheets: { side: 'front' | 'back'; items: any[] }[] = [];
    for (let i = 0; i < prepared.length; i += perPage) {
      const slice = prepared.slice(i, i + perPage);
      if (side === 'both' || side === 'front') sheets.push({ side: 'front', items: slice });
      if (side === 'both' || side === 'back') sheets.push({ side: 'back', items: slice });
    }

    return this.renderToBuffer((doc) => {
      sheets.forEach((sheet, sheetIndex) => {
        if (sheetIndex > 0) doc.addPage({ size: 'A4', margin: 0 });
        const gridW = cols * cardW + (cols - 1) * gap;
        const gridH = rows * cardH + (rows - 1) * gap;
        const startX = (pageW - gridW) / 2;
        const startY = (pageH - gridH) / 2;
        sheet.items.forEach((item, index) => {
          const col = index % cols;
          const row = Math.floor(index / cols);
          const x = startX + col * (cardW + gap);
          const y = startY + row * (cardH + gap);
          this.drawCropMarks(doc, x, y, cardW, cardH, crop);
          drawSide(doc, x, y, item, sheet.side);
        });
        // Sheet footer for operator reference (outside cards, small and light)
        const label = `${clean(school?.name, 'School')} · Student ID cards · ${sheet.side === 'front' ? 'Front' : 'Back'} · Page ${Math.floor(sheetIndex / (side === 'both' ? 2 : 1)) + 1}`;
        doc.font('Helvetica').fontSize(6.5).fillColor('#8A8F8A').text(label, margin, pageH - 18, {
          width: pageW - margin * 2,
          align: 'center',
          lineBreak: false,
        });
      });
    });
  }

  async renderAttendanceReportPdf(report: any, schoolName = 'School'): Promise<Buffer> {
    const chartImages = await Promise.all(
      (report.analytics?.charts || []).map(async (chart: any) => ({
        title: chart.title,
        description: chart.description,
        buffer: await this.loadImage(chart.image),
      })),
    );
    return this.renderToBuffer((doc) => {
      const pageW = 595.28;
      const margin = 40;
      const width = pageW - margin * 2;
      let y = margin;

      const ensureSpace = (needed = 16) => {
        if (y + needed > 790) {
          doc.addPage({ size: 'A4', margin: 0 });
          y = margin;
        }
      };
      const heading = (text: string) => {
        ensureSpace(30);
        y += 6;
        doc.font('Helvetica-Bold').fontSize(11).fillColor('#1F2A24').text(text, margin, y, { width });
        y += 16;
      };
      const line = (text: string, options: { bold?: boolean; size?: number; color?: string } = {}) => {
        ensureSpace(16);
        doc
          .font(options.bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(options.size ?? 9)
          .fillColor(options.color ?? '#333333')
          .text(text, margin, y, { width });
        y += (options.size ?? 9) + 4;
      };
      const table = (headers: string[], rows: any[][], columns?: number[]) => {
        const colWidths = columns ?? headers.map(() => width / headers.length);
        const drawRow = (cells: any[], bold = false) => {
          ensureSpace(18);
          let x = margin;
          const startY = y;
          let maxHeight = 12;
          cells.forEach((cell, index) => {
            const text = clean(cell === null || cell === undefined ? '' : String(cell), '');
            doc
              .font(bold ? 'Helvetica-Bold' : 'Helvetica')
              .fontSize(8)
              .fillColor(bold ? '#1F2A24' : '#3A3A3A')
              .text(text, x + 2, y, { width: Math.max(20, colWidths[index] - 4), height: 22, ellipsis: true });
            x += colWidths[index];
          });
          maxHeight = 16;
          y = startY + maxHeight;
          doc.moveTo(margin, y - 2).lineTo(margin + width, y - 2).strokeColor('#E5E7E5').lineWidth(0.4).stroke();
        };
        drawRow(headers, true);
        rows.forEach((row) => drawRow(row));
      };

      doc.font('Helvetica-Bold').fontSize(17).fillColor('#1F2A24').text(schoolName, margin, y, { width });
      y += 22;
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#2F6B4F').text('Attendance Report', margin, y, { width });
      y += 18;
      line(
        `Generated ${fmtDate(report.generatedAt)} · Period ${report.filters?.startDate || 'all'} to ${report.filters?.endDate || 'all'}`,
        { size: 8, color: '#6B6B6B' },
      );

      heading('Summary');
      const s = report.summary || {};
      table(
        ['Total', 'Present', 'Late', 'Absent', 'Excused', 'Attendance Rate'],
        [[s.totalRecords ?? 0, s.present ?? 0, s.late ?? 0, s.absent ?? 0, s.excused ?? 0, `${s.attendanceRate ?? 0}%`]],
      );
      line(
        `Manual: ${s.manual ?? 0} · Biometric: ${s.biometric ?? 0} · System: ${s.system ?? 0} · Biometric share: ${report.biometricVsManual?.biometricShare ?? 0}%`,
      );
      line(
        `Left early: ${s.leftEarly ?? 0} · Authorized absence: ${s.authorizedAbsence ?? 0} · Absence rate: ${s.absenceRate ?? 0}%`,
      );

      if (report.analytics?.insights?.length) {
        heading('Python Analytics - Key Insights');
        report.analytics.insights.forEach((insight: string) => line(`• ${insight}`, { size: 8.5 }));
      }

      const analyticsCharts = chartImages.filter((chart: any) => chart.buffer);
      if (analyticsCharts.length) {
        heading('Analytics Charts');
        for (const chart of analyticsCharts) {
          const opened = doc.openImage(chart.buffer);
          const chartWidth = Math.min(width, 470);
          const chartHeight = (opened.height / opened.width) * chartWidth;
          if (y + chartHeight + 26 > 790) {
            doc.addPage({ size: 'A4', margin: 0 });
            y = margin;
          }
          if (chart.title) {
            doc.font('Helvetica-Bold').fontSize(9).fillColor('#1F2A24').text(clean(chart.title, ''), margin, y, { width });
            y += 14;
          }
          doc.image(chart.buffer, margin, y, { width: chartWidth });
          y += chartHeight + 12;
        }
      }

      const periodRows = (rows: any[]) =>
        (rows || []).map((row) => [
          row.label,
          row.total,
          row.present,
          row.late,
          row.absent,
          row.excused,
          `${row.attendanceRate}%`,
          `${row.manual}/${row.biometric}/${row.system}`,
        ]);
      const periodCols = [110, 45, 50, 45, 50, 50, 75, 90];
      const periodHeaders = ['Period', 'Total', 'Present', 'Late', 'Absent', 'Excused', 'Rate', 'M/B/S'];

      heading('Daily Summary');
      table(periodHeaders, periodRows(report.daily).slice(-14), periodCols);
      heading('Weekly Trends');
      table(periodHeaders, periodRows(report.weekly), periodCols);
      heading('Monthly Trends');
      table(periodHeaders, periodRows(report.monthly), periodCols);

      heading('Class Comparison');
      table(
        ['Class', 'Total', 'Present', 'Late', 'Absent', 'Rate', 'Manual', 'Biometric'],
        (report.classComparison || []).map((row: any) => [
          row.className,
          row.total,
          row.present,
          row.late,
          row.absent,
          `${row.attendanceRate}%`,
          row.manual,
          row.biometric,
        ]),
        [150, 50, 55, 45, 50, 60, 55, 50],
      );

      heading('Manual vs Biometric');
      table(
        ['Source', 'Total', 'Present', 'Late', 'Absent', 'Rate'],
        (report.sourceStats || []).map((row: any) => [
          row.source,
          row.total,
          row.present,
          row.late,
          row.absent,
          `${row.attendanceRate}%`,
        ]),
        [120, 60, 60, 60, 60, 80],
      );

      heading('Late-Arrival Patterns');
      line(`Total late arrivals: ${report.latePatterns?.totalLate ?? 0} · Average minutes late: ${report.latePatterns?.averageMinutesLate ?? 0}`);
      table(
        ['Weekday', 'Count', 'Avg Minutes Late'],
        (report.latePatterns?.byWeekday || [])
          .filter((row: any) => row.count > 0)
          .map((row: any) => [row.weekday, row.count, row.averageMinutesLate]),
        [200, 100, 150],
      );
      const topLate = report.latePatterns?.topStudents || [];
      if (topLate.length) {
        table(
          ['Student', 'Class', 'Late Count', 'Avg Minutes Late'],
          topLate.map((row: any) => [row.studentName, row.className, row.lateCount, row.averageMinutesLate]),
          [190, 110, 80, 100],
        );
      }

      heading('Absence Frequency');
      table(
        ['Student', 'Class', 'Absences', 'Total', 'Absence Rate', 'Chronic'],
        (report.absenceFrequency || [])
          .slice(0, 30)
          .map((row: any) => [
            row.studentName,
            row.className,
            row.absences,
            row.totalRecords,
            `${row.absenceRate}%`,
            row.chronic ? 'Yes' : 'No',
          ]),
        [170, 110, 65, 55, 85, 55],
      );

      if (report.studentHistory) {
        heading('Individual Student History');
        table(
          ['Date', 'Status', 'Source', 'Class', 'Clock In', 'Clock Out', 'Late (min)'],
          report.studentHistory.map((row: any) => [
            String(row.date).slice(0, 10),
            row.status,
            row.source,
            row.className,
            row.checkInTime ? new Date(row.checkInTime).toLocaleTimeString() : '',
            row.checkOutTime ? new Date(row.checkOutTime).toLocaleTimeString() : '',
            row.minutesLate ?? '',
          ]),
          [75, 60, 65, 110, 80, 80, 70],
        );
      }

      heading('Attendance Records');
      table(
        ['Date', 'Student', 'Class', 'Status', 'Source', 'Late', 'Reason'],
        (report.records || []).slice(0, 120).map((row: any) => [
          String(row.date).slice(0, 10),
          `${row.student?.firstName ?? ''} ${row.student?.lastName ?? ''}`.trim(),
          row.className,
          row.status,
          row.source,
          row.minutesLate ? `${row.minutesLate}m` : '',
          row.correctionReason || row.remarks || '',
        ]),
        [70, 130, 95, 60, 65, 40, 95],
      );
    });
  }

  async renderPerformanceSummaryPdf(snapshot: any): Promise<Buffer> {
    const data = snapshot || {};
    const logo = await this.normalizeForPdf(
      (await this.loadAssetImage(data.school?.id || data.schoolId, data.school?.logoAssetId)) ||
        (await this.loadImage(data.school?.logo)),
    );
    const accent =
      /^#[0-9a-fA-F]{6}$/.test(String(data.school?.primaryColor || ''))
        ? String(data.school.primaryColor)
        : '#174d3c';
    return this.renderToBuffer((doc) => {
      const pageW = 595.28;
      const margin = 42;
      const width = pageW - margin * 2;
      let y = margin;
      const ensureSpace = (needed = 18) => {
        if (y + needed > 788) {
          doc.addPage({ size: 'A4', margin: 0 });
          y = margin;
        }
      };
      const heading = (text: string) => {
        ensureSpace(30);
        y += 8;
        doc
          .font('Helvetica-Bold')
          .fontSize(11)
          .fillColor(accent)
          .text(clean(text, ''), margin, y, { width });
        y += 16;
      };
      const paragraph = (text: string, options: { size?: number; color?: string; bold?: boolean } = {}) => {
        const size = options.size ?? 9;
        ensureSpace(20);
        doc
          .font(options.bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(size)
          .fillColor(options.color || '#333333')
          .text(clean(text, ''), margin, y, { width, lineGap: 2 });
        y = doc.y + 5;
      };
      const table = (headers: string[], rows: any[][], columns: number[]) => {
        const drawRow = (cells: any[], bold = false) => {
          ensureSpace(18);
          let x = margin;
          const startY = y;
          cells.forEach((cell, index) => {
            doc
              .font(bold ? 'Helvetica-Bold' : 'Helvetica')
              .fontSize(8)
              .fillColor(bold ? accent : '#3A3A3A')
              .text(clean(cell === null || cell === undefined ? '' : String(cell), ''), x + 2, y, {
                width: Math.max(20, columns[index] - 4),
                height: 24,
                ellipsis: true,
              });
            x += columns[index];
          });
          y = startY + 17;
          doc
            .moveTo(margin, y - 2)
            .lineTo(margin + width, y - 2)
            .strokeColor('#E5E7E5')
            .lineWidth(0.4)
            .stroke();
        };
        drawRow(headers, true);
        rows.forEach((row) => drawRow(row));
      };

      doc.rect(0, 0, pageW, 10).fill(accent);
      y = margin + 8;
      const schoolName = clean(data.school?.name, 'School');
      const headerX = logo ? margin + 66 : margin;
      if (logo) {
        try {
          doc.image(logo, margin, y - 2, { fit: [52, 52] });
        } catch {
          // An unreadable school logo should not stop the report.
        }
      }
      doc.font('Helvetica-Bold').fontSize(16).fillColor('#1F2A24').text(schoolName, headerX, y, {
        width: width - (headerX - margin),
      });
      y += 20;
      if (data.school?.motto) {
        doc
          .font('Helvetica-Oblique')
          .fontSize(8.5)
          .fillColor('#6B6B6B')
          .text(clean(data.school.motto, ''), headerX, y, { width: width - (headerX - margin) });
        y += 13;
      }
      doc
        .font('Helvetica-Bold')
        .fontSize(13)
        .fillColor(accent)
        .text(clean(data.title || 'Performance Report', 'Performance Report'), headerX, y, {
          width: width - (headerX - margin),
        });
      y += 19;
      if (data.school?.address || data.school?.phone || data.school?.email) {
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor('#6B6B6B')
          .text(
            [data.school?.address, data.school?.phone, data.school?.email].filter(Boolean).join('  ·  '),
            headerX,
            y,
            { width: width - (headerX - margin) },
          );
        y += 12;
      }
      y = Math.max(y, margin + 70);
      doc
        .moveTo(margin, y)
        .lineTo(margin + width, y)
        .strokeColor(accent)
        .lineWidth(1)
        .stroke();
      y += 14;

      const student = data.student || {};
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor('#1F2A24')
        .text(clean(student.name, 'Student'), margin, y, { width });
      y += 16;
      paragraph(
        [
          student.studentNumber ? `Student ID: ${student.studentNumber}` : null,
          student.className ? `Class: ${student.className}${student.sectionName ? ` (${student.sectionName})` : ''}` : null,
          data.academicYear?.name ? `Year: ${data.academicYear.name}` : null,
          data.term?.name ? `Term: ${data.term.name}` : null,
        ]
          .filter(Boolean)
          .join('  ·  '),
        { size: 8.5, color: '#4B5563' },
      );
      paragraph(
        `Period: ${data.fromDate || '-'} to ${data.toDate || '-'}  ·  Generated: ${fmtDate(data.generatedAt)}`,
        { size: 8.5, color: '#6B6B6B' },
      );

      heading('Performance Snapshot');
      const summary = data.summary || {};
      const attendance = data.attendance || {};
      const boxWidth = (width - 24) / 4;
      const boxY = y;
      const boxes = [
        { label: 'Attendance', value: `${attendance.attendanceRate ?? 0}%` },
        { label: 'Period Average', value: `${summary.averageScore ?? 0}%` },
        { label: 'Published Average', value: `${summary.standingAverage ?? 0}%` },
        { label: 'Assessments', value: String(summary.assessmentsCount ?? 0) },
      ];
      boxes.forEach((box, index) => {
        const x = margin + index * (boxWidth + 8);
        doc.roundedRect(x, boxY, boxWidth, 44, 5).fill('#F4F7F5').strokeColor('#E2E8E4').lineWidth(0.5).stroke();
        doc
          .font('Helvetica-Bold')
          .fontSize(14)
          .fillColor(accent)
          .text(box.value, x + 8, boxY + 8, { width: boxWidth - 16 });
        doc
          .font('Helvetica')
          .fontSize(7.5)
          .fillColor('#6B6B6B')
          .text(box.label, x + 8, boxY + 27, { width: boxWidth - 16 });
      });
      y = boxY + 58;

      if (Array.isArray(data.insights) && data.insights.length > 0) {
        heading('Key Insights');
        data.insights.forEach((insight: string) => {
          paragraph(`•  ${insight}`, { size: 9 });
        });
      }

      heading('Attendance');
      if (attendance.total > 0) {
        table(
          ['Sessions', 'Present', 'Late', 'Left Early', 'Absent', 'Excused', 'Rate'],
          [
            [
              attendance.total,
              attendance.present,
              attendance.late,
              attendance.leftEarly ?? 0,
              attendance.absent,
              attendance.excused,
              `${attendance.attendanceRate ?? 0}%`,
            ],
          ],
          [73, 73, 73, 73, 73, 73, 73],
        );
      } else {
        paragraph('No attendance sessions were recorded in this period.', { size: 9, color: '#6B6B6B' });
      }

      heading(data.standing?.termName ? `Academic Standing - ${data.standing.termName}` : 'Academic Standing');
      const standing = data.standing || {};
      if (standing.available) {
        if (standing.averagePercentage) {
          paragraph(
            `Overall average: ${standing.averagePercentage}%${
              standing.position
                ? `  ·  Position ${standing.position}${standing.totalStudents ? ` of ${standing.totalStudents}` : ''}`
                : ''
            }${standing.remark ? `  ·  ${standing.remark}` : ''}`,
            { size: 9, bold: true },
          );
        }
        if (Array.isArray(standing.subjects) && standing.subjects.length > 0) {
          table(
            ['Subject', 'Score', 'Grade', 'Remark'],
            standing.subjects.map((row: any) => [
              row.subject,
              `${row.percentage}%`,
              row.grade || '-',
              row.remark || '',
            ]),
            [200, 80, 70, 161],
          );
        }
      } else {
        paragraph('No term results have been published yet for this student in the selected scope.', {
          size: 9,
          color: '#6B6B6B',
        });
      }

      heading('Assessment Activity');
      const assessments = Array.isArray(data.assessments) ? data.assessments : [];
      if (assessments.length > 0) {
        table(
          ['Assessment', 'Subject', 'Score', 'Max', '%', 'Date'],
          assessments.map((row: any) => [
            row.assessment,
            row.subject,
            row.rawScore ?? '-',
            row.maximumScore ?? '-',
            `${row.percentage}%`,
            row.date ? String(row.date).slice(0, 10) : '',
          ]),
          [150, 120, 55, 55, 55, 76],
        );
        const bySubject = data.assessmentSummary?.bySubject || [];
        if (bySubject.length > 0) {
          heading('Assessment Average by Subject');
          table(
            ['Subject', 'Average', 'Assessments'],
            bySubject.map((row: any) => [row.subject, `${row.averagePercentage}%`, row.count]),
            [300, 110, 101],
          );
        }
      } else {
        paragraph('No assessment scores were recorded in this period.', { size: 9, color: '#6B6B6B' });
      }

      ensureSpace(40);
      y += 10;
      doc
        .font('Helvetica-Oblique')
        .fontSize(7.5)
        .fillColor('#8A8F8A')
        .text(
          'This report is confidential and was generated electronically by the school management system. Share it only with authorised guardians.',
          margin,
          y,
          { width },
        );
    });
  }

  async renderAdmissionLetterPdf(data: any): Promise<Buffer> {
    const school = data.school || {};
    const application = data.application || {};
    const offer = data.offer || {};
    const klass = data.class || {};
    const academicYear = data.academicYear || {};
    const guardian = data.guardian || null;

    const images = await this.loadImages({
      schoolId: school.id,
      logo: school.logo,
      logoAssetId: school.logoAssetId,
      signature: school.signatureUrl,
      signatureAssetId: school.signatureAssetId,
    });
    const accent = /^#[0-9a-fA-F]{6}$/.test(String(school.primaryColor || ''))
      ? String(school.primaryColor)
      : '#174d3c';

    const studentName = [application.firstName, application.middleName, application.lastName]
      .filter(Boolean)
      .join(' ');

    return this.renderToBuffer((doc) => {
      const pageW = 595.28;
      const margin = 52;
      const width = pageW - margin * 2;
      let y = margin;

      const ensureSpace = (needed = 18) => {
        if (y + needed > 780) {
          doc.addPage({ size: 'A4', margin: 0 });
          y = margin;
        }
      };
      const paragraph = (
        text: string,
        options: { size?: number; color?: string; bold?: boolean; align?: 'left' | 'center' | 'right'; gap?: number } = {},
      ) => {
        const size = options.size ?? 10;
        ensureSpace(size + 8);
        doc
          .font(options.bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(size)
          .fillColor(options.color || '#222222')
          .text(clean(text, ''), margin, y, { width, align: options.align || 'left', lineGap: options.gap ?? 3 });
        y = doc.y + 6;
      };

      // Letterhead
      doc.rect(0, 0, pageW, 8).fill(accent);
      y = margin + 4;
      const headerX = images.logo ? margin + 74 : margin;
      if (images.logo) {
        try {
          doc.image(images.logo, margin, y - 4, { fit: [60, 60] });
        } catch {
          // An unreadable logo should not block the letter.
        }
      }
      doc
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor('#1F2A24')
        .text(clean(school.name, 'School'), headerX, y, { width: width - (headerX - margin) });
      y += 24;
      if (school.motto) {
        doc
          .font('Helvetica-Oblique')
          .fontSize(9)
          .fillColor('#6B6B6B')
          .text(clean(school.motto, ''), headerX, y, { width: width - (headerX - margin) });
        y += 13;
      }
      const contactLine = [school.address, school.phone, school.email].filter(Boolean).join('  ·  ');
      if (contactLine) {
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor('#6B6B6B')
          .text(contactLine, headerX, y, { width: width - (headerX - margin) });
        y += 13;
      }
      y = Math.max(y, margin + 76);
      doc.moveTo(margin, y).lineTo(margin + width, y).strokeColor(accent).lineWidth(1).stroke();
      y += 22;

      // Reference and date
      paragraph(`Our Ref: ${clean(offer.reference || application.reference, '-')}`, { size: 9, color: '#4B5563' });
      paragraph(`Date: ${fmtDate(offer.offerDate || data.generatedAt)}`, { size: 9, color: '#4B5563' });
      y += 8;

      // Recipient block
      if (guardian) {
        const guardianName = [guardian.firstName, guardian.lastName].filter(Boolean).join(' ');
        if (guardianName) paragraph(guardianName, { bold: true, size: 10 });
        if (guardian.relationship) paragraph(`(${clean(guardian.relationship, '')})`, { size: 9, color: '#4B5563' });
        if (guardian.address) paragraph(clean(guardian.address, ''), { size: 9, color: '#4B5563' });
      } else {
        paragraph('The Parent / Guardian of', { size: 10 });
      }
      paragraph(studentName || 'Applicant', { bold: true, size: 11 });
      y += 10;

      // Subject line
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor('#1F2A24')
        .text('LETTER OF ADMISSION', margin, y, { width, align: 'center', underline: true });
      y += 26;

      paragraph('Dear Sir/Madam,', { size: 10 });
      y += 4;

      paragraph(
        `We are pleased to inform you that ${studentName || 'the applicant'}${
          application.dateOfBirth ? ` (Date of Birth: ${fmtDate(application.dateOfBirth)})` : ''
        }${application.gender ? `, ${clean(application.gender, '')}` : ''} has been offered admission into ${clean(
          klass.name,
          'the designated class',
        )} at ${clean(school.name, 'our school')} for the ${clean(academicYear.name, 'upcoming')} academic year.`,
        { size: 10, gap: 4 },
      );

      const details: [string, string][] = [
        ['Application Reference', clean(application.reference, '-')],
        ['Offer Reference', clean(offer.reference, '-')],
        ['Class / Programme', clean(klass.name, '-')],
        ['Academic Year', clean(academicYear.name, '-')],
        ['Offer Date', fmtDate(offer.offerDate) || '-'],
        ['Offer Valid Until', fmtDate(offer.expiryDate) || '-'],
      ];
      if (offer.acceptanceDate) details.push(['Accepted On', fmtDate(offer.acceptanceDate)]);
      y += 4;
      for (const [label, value] of details) {
        ensureSpace(16);
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#4B5563').text(`${label}:`, margin, y, { width: 160 });
        doc.font('Helvetica').fontSize(9).fillColor('#222222').text(value, margin + 165, y, { width: width - 165 });
        y += 15;
      }
      y += 6;

      if (offer.conditions) {
        paragraph('This offer is subject to the following conditions:', { size: 10, bold: true });
        paragraph(clean(offer.conditions, ''), { size: 9.5, color: '#3A3A3A', gap: 3 });
        y += 4;
      }

      paragraph(
        offer.acceptanceDate
          ? 'This offer has already been accepted. Please complete the enrollment formalities, including payment of the required fees and submission of original documents, before the first day of the academic year.'
          : `Kindly confirm acceptance of this offer on or before ${fmtDate(offer.expiryDate) || 'the stated expiry date'}. Failure to accept within this period may result in the offer being withdrawn and the place allocated to another applicant.`,
        { size: 10, gap: 4 },
      );

      paragraph(
        'Should you require any clarification, please contact the admissions office using the details in the letterhead above. We look forward to welcoming your ward to our school community.',
        { size: 10, gap: 4 },
      );

      y += 12;
      paragraph('Yours faithfully,', { size: 10 });
      y += 8;
      if (images.signature) {
        ensureSpace(46);
        try {
          doc.image(images.signature, margin, y, { fit: [120, 40] });
          y += 44;
        } catch {
          y += 8;
        }
      } else {
        y += 24;
      }
      doc.moveTo(margin, y).lineTo(margin + 180, y).strokeColor('#9AA09A').lineWidth(0.6).stroke();
      y += 8;
      paragraph(clean(school.principalName, 'Head of School'), { size: 10, bold: true });
      paragraph('For: Admissions Office', { size: 9, color: '#6B6B6B' });

      ensureSpace(30);
      y += 12;
      doc
        .font('Helvetica-Oblique')
        .fontSize(7.5)
        .fillColor('#8A8F8A')
        .text(
          `This letter was generated electronically by ${clean(school.name, 'the school')} management system on ${fmtDate(
            data.generatedAt,
          )}. It is valid without a physical stamp unless the school states otherwise.`,
          margin,
          y,
          { width },
        );
    });
  }

  async renderTabularReportPdf(input: {
    title: string;
    subtitle?: string;
    schoolName?: string;
    columns: Array<{ key: string; label: string }>;
    rows: Array<Record<string, any>>;
    generatedAt?: Date | string | null;
    footerNote?: string;
  }): Promise<Buffer> {
    const columns = (input.columns || []).slice(0, 12);
    const rows = (input.rows || []).slice(0, 2000);
    const title = clean(input.title, 'Report');
    const subtitle = clean(input.subtitle, '');
    const schoolName = clean(input.schoolName, '');
    const generated = input.generatedAt ? new Date(input.generatedAt) : new Date();

    return this.renderToBuffer((doc) => {
      const margin = 34;
      const pageWidth = doc.page.width;
      const pageHeight = doc.page.height;
      const usableWidth = pageWidth - margin * 2;
      const headerHeight = 58;

      const displayValue = (value: any) => {
        if (value === null || value === undefined) return '';
        if (value instanceof Date) return value.toISOString().slice(0, 10);
        if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
        if (typeof value === 'boolean') return value ? 'Yes' : 'No';
        if (typeof value === 'object') {
          try {
            return JSON.stringify(value);
          } catch {
            return String(value);
          }
        }
        return String(value);
      };

      const drawHeader = () => {
        doc.rect(0, 0, pageWidth, headerHeight).fill('#174D3C');
        doc
          .fillColor('#FFFFFF')
          .font('Helvetica-Bold')
          .fontSize(14)
          .text(title, margin, 15, { width: usableWidth, ellipsis: true });
        const meta = [schoolName, subtitle].filter(Boolean).join(' • ');
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor('#D7E5DE')
          .text(meta || 'Generated report', margin, 36, { width: usableWidth, ellipsis: true });
        doc
          .fillColor('#4B5563')
          .font('Helvetica')
          .fontSize(7.5)
          .text(
            `Generated ${Number.isNaN(generated.getTime()) ? '' : generated.toISOString().replace('T', ' ').slice(0, 19)} UTC`,
            margin,
            headerHeight + 8,
            { width: usableWidth, align: 'right' },
          );
      };

      const drawTableHeader = (y: number) => {
        const tableY = y + 12;
        doc.rect(margin, tableY, usableWidth, 18).fill('#E8F0EC');
        if (!columns.length) {
          doc.fillColor('#6B7280').font('Helvetica').fontSize(9).text('No columns selected.', margin, tableY + 6, {
            width: usableWidth,
          });
          return tableY + 26;
        }
        const colWidth = usableWidth / columns.length;
        columns.forEach((col, index) => {
          doc
            .fillColor('#174D3C')
            .font('Helvetica-Bold')
            .fontSize(7.5)
            .text(String(col.label || col.key), margin + index * colWidth + 3, tableY + 5, {
              width: colWidth - 6,
              height: 12,
              ellipsis: true,
            });
        });
        return tableY + 24;
      };

      drawHeader();
      let y = drawTableHeader(headerHeight + 18);

      if (!rows.length) {
        doc
          .fillColor('#6B7280')
          .font('Helvetica')
          .fontSize(9)
          .text('No records matched the selected filters.', margin, y + 4, { width: usableWidth });
        return;
      }

      const colWidth = columns.length ? usableWidth / columns.length : usableWidth;
      rows.forEach((row, rowIndex) => {
        const values = columns.map((col) => displayValue(row?.[col.key]));
        const lineHeight = 9.5;
        let maxLines = 1;
        for (const value of values) {
          const estimated = Math.max(1, Math.ceil(String(value).length / Math.max(8, Math.floor(colWidth / 4.2))));
          maxLines = Math.max(maxLines, Math.min(4, estimated));
        }
        const rowHeight = maxLines * lineHeight + 5;
        if (y + rowHeight > pageHeight - 34) {
          doc.addPage({ size: 'A4', margin: 0 });
          drawHeader();
          y = drawTableHeader(headerHeight + 18);
        }
        if (rowIndex % 2 === 1) {
          doc.rect(margin, y, usableWidth, rowHeight).fill('#F7FAF8');
        }
        columns.forEach((_col, index) => {
          doc
            .fillColor('#1F2937')
            .font('Helvetica')
            .fontSize(7)
            .text(values[index], margin + index * colWidth + 3, y + 3, {
              width: colWidth - 6,
              height: rowHeight - 4,
              ellipsis: true,
              lineGap: 0.5,
            });
        });
        y += rowHeight;
      });

      const footerNote = input.footerNote ? ` • ${input.footerNote}` : '';
      const footerBase = `${rows.length} record${rows.length === 1 ? '' : 's'}${footerNote}`;
      const range =
        typeof doc.bufferedPageRange === 'function' ? doc.bufferedPageRange() : null;
      if (range && typeof doc.switchToPage === 'function') {
        const totalPages = range.count;
        for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
          doc.switchToPage(range.start + pageIndex);
          doc
            .fillColor('#6B7280')
            .font('Helvetica')
            .fontSize(7)
            .text(
              `Page ${pageIndex + 1} of ${totalPages} • ${footerBase}`,
              margin,
              pageHeight - 24,
              { width: usableWidth, align: 'center', lineBreak: false },
            );
        }
        doc.switchToPage(range.start + totalPages - 1);
      } else {
        doc
          .fillColor('#6B7280')
          .font('Helvetica')
          .fontSize(7)
          .text(`Page 1 • ${footerBase}`, margin, pageHeight - 24, {
            width: usableWidth,
            align: 'center',
          });
      }
    });
  }

  private drawCropMarks(doc: any, x: number, y: number, w: number, h: number, tick: number) {
    const color = '#9AA09A';
    doc.save();
    doc.strokeColor(color).lineWidth(0.35);
    const segments: [number, number, number, number][] = [
      [x - tick, y, x - 2, y],
      [x, y - tick, x, y - 2],
      [x + w + 2, y, x + w + tick, y],
      [x + w, y - tick, x + w, y - 2],
      [x - tick, y + h, x - 2, y + h],
      [x, y + h + 2, x, y + h + tick],
      [x + w + 2, y + h, x + w + tick, y + h],
      [x + w, y + h + 2, x + w, y + h + tick],
    ];
    segments.forEach(([x1, y1, x2, y2]) => doc.moveTo(x1, y1).lineTo(x2, y2).stroke());
    doc.restore();
  }
}

export { fmtDate };
