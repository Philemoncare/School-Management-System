import { Injectable } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { PdfImageSet, clean, fmtDate } from './pdf-kit';
import { drawReportCard } from './report-card-design';
import { drawIdCardSide, idCardDimensions } from './id-card-design';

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

  async loadImages(input: { logo?: string | null; photo?: string | null; signature?: string | null; stamp?: string | null }): Promise<PdfImageSet> {
    const [logo, photo, signature, stamp] = await Promise.all([
      this.loadImage(input.logo),
      this.loadImage(input.photo),
      this.loadImage(input.signature),
      this.loadImage(input.stamp),
    ]);
    const result: PdfImageSet = { logo, photo, signature, stamp };
    for (const key of ['logo', 'photo', 'signature', 'stamp'] as const) {
      if (result[key] && !this.isDrawableImage(result[key] as Buffer)) result[key] = null;
    }
    return result;
  }

  private isDrawableImage(buffer: Buffer) {
    if (!buffer || buffer.length < 4) return false;
    const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8;
    const head = buffer.subarray(0, 16).toString('latin1');
    const isSvg = head.includes('<svg');
    return isPng || isJpg || isSvg;
  }

  async qrBuffer(text: string) {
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
      logo: data.school?.logo,
      photo: data.student?.photoUrl,
      signature: data.school?.signatureUrl,
      stamp: data.school?.stampUrl,
    });
    return this.renderToBuffer((doc) => drawReportCard(doc, data, images));
  }

  async renderReportCardsPdf(list: any[]): Promise<Buffer> {
    const prepared: { data: any; images: PdfImageSet }[] = [];
    for (const data of list) {
      const images = await this.loadImages({
        logo: data.school?.logo,
        photo: data.student?.photoUrl,
        signature: data.school?.signatureUrl,
        stamp: data.school?.stampUrl,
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
        logo: school?.logo,
        photo: card.student?.photoUrl,
        signature: school?.signatureUrl,
        stamp: school?.stampUrl,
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
