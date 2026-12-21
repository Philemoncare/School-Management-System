import { PdfImageSet, clean, drawImageContain, drawRule, fmtDate, safeColor, titleCase } from './pdf-kit';

export interface ReceiptPdfData {
  school?: {
    name?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    primaryColor?: string | null;
  } | null;
  receipt: {
    receiptNumber?: string | null;
    amount?: unknown;
    currency?: string | null;
    paymentMethod?: string | null;
    paymentDate?: Date | string | null;
  };
  payment?: {
    paymentReference?: string | null;
    status?: string | null;
  } | null;
  student?: {
    name?: string | null;
    studentNumber?: string | null;
    admissionNumber?: string | null;
  } | null;
  allocations?: { invoiceNumber?: string | null; amount?: unknown }[];
  issuedBy?: string | null;
  generatedAt?: Date | string | null;
}

function money(value: unknown, currency?: string | null) {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = clean(currency).toUpperCase();
  if (/^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat('en-GB', { style: 'currency', currency: code }).format(safe);
    } catch {
      // Unknown currency code: fall back to a plain amount.
    }
  }
  return safe.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function drawReceipt(doc: any, data: ReceiptPdfData, images: PdfImageSet = {}) {
  const pageW = 595.28;
  const margin = 48;
  const width = pageW - margin * 2;
  const accent = safeColor(data.school?.primaryColor, '#174d3c');
  const ink = '#1F2A24';
  const muted = '#6B7280';
  const rule = '#E5E7E5';
  const panel = '#F4F6F4';

  doc.rect(0, 0, pageW, 8).fill(accent);

  // Header: school identity on the left, document identity on the right.
  let y = 44;
  const logoSize = 58;
  const hasLogo = drawImageContain(doc, images.logo ?? null, margin, y, logoSize, logoSize);
  const textX = hasLogo ? margin + logoSize + 14 : margin;
  const textW = width * 0.6 - (textX - margin);

  doc.font('Helvetica-Bold').fontSize(16).fillColor(ink).text(clean(data.school?.name, 'School'), textX, y, { width: textW });
  let leftY = doc.y + 3;
  doc.font('Helvetica').fontSize(8.5).fillColor(muted);
  for (const entry of [clean(data.school?.address), clean(data.school?.phone), clean(data.school?.email)]) {
    if (!entry) continue;
    doc.text(entry, textX, leftY, { width: textW });
    leftY = doc.y + 1;
  }

  const rightX = margin + width * 0.62;
  const rightW = width * 0.38;
  doc.font('Helvetica-Bold').fontSize(12).fillColor(accent).text('PAYMENT RECEIPT', rightX, y, { width: rightW, align: 'right' });
  let rightY = doc.y + 3;
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(ink).text(clean(data.receipt?.receiptNumber, '-'), rightX, rightY, { width: rightW, align: 'right' });
  rightY = doc.y + 1;
  doc.font('Helvetica').fontSize(8.5).fillColor(muted).text(`Date ${fmtDate(data.receipt?.paymentDate) || '-'}`, rightX, rightY, { width: rightW, align: 'right' });
  rightY = doc.y;

  y = Math.max(leftY, rightY) + 16;
  drawRule(doc, margin, y, margin + width, rule, 0.8);
  y += 18;

  // Detail columns: who paid, and how the payment was recorded.
  const colW = (width - 24) / 2;
  const columns: [string, string][][] = [
    [
      ['Received from', clean(data.student?.name, '-')],
      ['Student number', clean(data.student?.studentNumber, '-')],
      ['Admission number', clean(data.student?.admissionNumber, '-')],
    ],
    [
      ['Payment method', titleCase(data.receipt?.paymentMethod) || '-'],
      ['Payment reference', clean(data.payment?.paymentReference, '-')],
      ['Payment status', titleCase(data.payment?.status) || '-'],
    ],
  ];

  let columnBottom = y;
  columns.forEach((rows, index) => {
    const x = margin + index * (colW + 24);
    let rowY = y;
    for (const [label, value] of rows) {
      doc.font('Helvetica').fontSize(7.5).fillColor(muted).text(label.toUpperCase(), x, rowY, { width: colW, characterSpacing: 0.5 });
      rowY = doc.y + 2;
      doc.font('Helvetica-Bold').fontSize(10).fillColor(ink).text(value, x, rowY, { width: colW, height: 14, ellipsis: true });
      rowY = doc.y + 9;
    }
    columnBottom = Math.max(columnBottom, rowY);
  });
  y = columnBottom + 8;

  // Invoices settled by this payment.
  doc.font('Helvetica-Bold').fontSize(10).fillColor(ink).text('Invoices settled by this payment', margin, y, { width });
  y = doc.y + 8;

  const amountW = 150;
  const labelW = width - amountW;
  doc.rect(margin, y, width, 20).fill(panel);
  doc.font('Helvetica-Bold').fontSize(8).fillColor(muted).text('INVOICE', margin + 8, y + 6, { width: labelW - 16, characterSpacing: 0.5 });
  doc.text('AMOUNT APPLIED', margin + labelW, y + 6, { width: amountW - 8, align: 'right', characterSpacing: 0.5 });
  y += 20;

  const allocations = data.allocations ?? [];
  if (allocations.length === 0) {
    doc.font('Helvetica').fontSize(9).fillColor(muted).text('No invoice allocation was recorded for this payment.', margin + 8, y + 9, { width: width - 16 });
    y = doc.y + 9;
    drawRule(doc, margin, y, margin + width, rule, 0.4);
  } else {
    for (const allocation of allocations) {
      doc.font('Helvetica').fontSize(9.5).fillColor(ink).text(clean(allocation.invoiceNumber, 'Invoice'), margin + 8, y + 7, { width: labelW - 16, height: 14, ellipsis: true });
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(ink).text(money(allocation.amount, data.receipt?.currency), margin + labelW, y + 7, { width: amountW - 8, align: 'right' });
      y += 24;
      drawRule(doc, margin, y, margin + width, rule, 0.4);
    }
  }

  // Amount paid.
  y += 18;
  const boxHeight = 64;
  doc.roundedRect(margin, y, width, boxHeight, 8).fill(panel);
  doc.font('Helvetica-Bold').fontSize(8).fillColor(muted).text('AMOUNT PAID', margin + 16, y + 14, { width: width / 2 - 16, characterSpacing: 0.6 });
  doc.text('PAYMENT DATE', margin + width / 2, y + 14, { width: width / 2 - 16, align: 'right', characterSpacing: 0.6 });
  doc.font('Helvetica-Bold').fontSize(18).fillColor(accent).text(money(data.receipt?.amount, data.receipt?.currency), margin + 16, y + 29, { width: width / 2 - 16 });
  doc.font('Helvetica').fontSize(11).fillColor(ink).text(fmtDate(data.receipt?.paymentDate) || '-', margin + width / 2, y + 33, { width: width / 2 - 16, align: 'right' });
  y += boxHeight + 20;

  // Footer sits at a fixed position so the document prints consistently.
  const footerY = 760;
  if (y > footerY - 120) {
    doc.addPage({ size: 'A4', margin: 0 });
  }
  if (images.stamp) drawImageContain(doc, images.stamp, margin + width - 90, footerY - 100, 90, 90);
  drawRule(doc, margin, footerY, margin + width, rule, 0.6);
  doc.font('Helvetica').fontSize(8.5).fillColor(muted).text(`Issued by ${clean(data.issuedBy, 'the school finance office')}`, margin, footerY + 10, { width: width * 0.6 });
  doc.text(`Generated ${fmtDate(data.generatedAt) || fmtDate(new Date())}`, margin + width * 0.6, footerY + 10, { width: width * 0.4, align: 'right' });
  doc.fontSize(7.5).text('This receipt is generated from the payments recorded in the school finance system.', margin, footerY + 24, { width });
}
