import {
  PdfImageSet,
  drawImageContain,
  drawRule,
  fmtDate,
  fontSet,
  FontSet,
  putText,
  safeColor,
  tint,
} from './pdf-kit';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 48;
const CONTENT_RIGHT = PAGE_W - MARGIN;

export function drawTranscript(doc: any, data: TranscriptData, images: PdfImageSet) {
  const fonts = fontSet(doc);
  let y = MARGIN;

  if (images.logo) {
    drawImageContain(doc, images.logo, MARGIN, y, 60, 60);
  }

  const textX = images.logo ? MARGIN + 70 : MARGIN;
  const schoolName = data.school?.name || 'School';
  const schoolMotto = data.school?.motto;
  const contentW = PAGE_W - 2 * MARGIN;

  putText(doc, schoolName, textX, y + 4, { font: fonts.bold, size: 16, color: safeColor('#1a2e1a', '#1a2e1a'), width: CONTENT_RIGHT - textX });
  y += 20;
  if (schoolMotto) {
    putText(doc, schoolMotto, textX, y, { font: fonts.italic, size: 9, color: safeColor('#555', '#555'), width: CONTENT_RIGHT - textX });
    y += 14;
  }
  putText(doc, 'ACADEMIC TRANSCRIPT', MARGIN, y, { font: fonts.bold, size: 14, color: safeColor('#1a2e1a', '#1a2e1a'), align: 'center', width: contentW });
  y += 22;

  doc.save();
  doc.roundedRect(MARGIN, y, contentW, 60, 4).stroke(safeColor('#ccc', '#ccc'));
  doc.restore();

  const col1 = MARGIN + 10;
  const col2 = MARGIN + contentW / 2 + 10;
  let infoY = y + 10;

  putText(doc, 'Student:', col1, infoY, { font: fonts.bold, size: 9, color: safeColor('#555', '#555') });
  putText(doc, data.studentName || '-', col1 + 55, infoY, { font: fonts.regular, size: 10, color: safeColor('#1a2e1a', '#1a2e1a') });
  infoY += 14;
  putText(doc, 'Student No:', col1, infoY, { font: fonts.bold, size: 9, color: safeColor('#555', '#555') });
  putText(doc, data.studentNumber || '-', col1 + 60, infoY, { font: fonts.regular, size: 10, color: safeColor('#1a2e1a', '#1a2e1a') });
  infoY += 14;
  putText(doc, 'Class:', col1, infoY, { font: fonts.bold, size: 9, color: safeColor('#555', '#555') });
  putText(doc, data.currentClass || '-', col1 + 38, infoY, { font: fonts.regular, size: 10, color: safeColor('#1a2e1a', '#1a2e1a') });

  infoY = y + 10;
  putText(doc, 'Date of Birth:', col2, infoY, { font: fonts.bold, size: 9, color: safeColor('#555', '#555') });
  putText(doc, data.dateOfBirth ? fmtDate(data.dateOfBirth) : '-', col2 + 70, infoY, { font: fonts.regular, size: 10, color: safeColor('#1a2e1a', '#1a2e1a') });
  infoY += 14;
  putText(doc, 'Issued:', col2, infoY, { font: fonts.bold, size: 9, color: safeColor('#555', '#555') });
  putText(doc, fmtDate(new Date()), col2 + 38, infoY, { font: fonts.regular, size: 10, color: safeColor('#1a2e1a', '#1a2e1a') });
  infoY += 14;
  putText(doc, 'Gender:', col2, infoY, { font: fonts.bold, size: 9, color: safeColor('#555', '#555') });
  putText(doc, data.gender || '-', col2 + 45, infoY, { font: fonts.regular, size: 10, color: safeColor('#1a2e1a', '#1a2e1a') });

  y += 72;

  for (const yearGroup of data.yearGroups) {
    if (y > PAGE_H - 200) { doc.addPage({ size: 'A4', margin: 0 }); y = MARGIN; }

    doc.save();
    doc.rect(MARGIN, y, contentW, 20).fill(tint('#2d5a2d', 0.9));
    doc.restore();
    putText(doc, yearGroup.yearName, MARGIN + 8, y + 5, { font: fonts.bold, size: 10, color: safeColor('#fff', '#fff') });
    y += 24;

    for (const termGroup of yearGroup.terms) {
      if (y > PAGE_H - 150) { doc.addPage({ size: 'A4', margin: 0 }); y = MARGIN; }

      putText(doc, termGroup.termName || 'Annual', MARGIN, y, { font: fonts.bold, size: 9, color: safeColor('#2d5a2d', '#2d5a2d') });
      if (termGroup.className) {
        putText(doc, `- ${termGroup.className}`, MARGIN + 80, y, { font: fonts.regular, size: 9, color: safeColor('#555', '#555') });
      }
      y += 14;

      drawRule(doc, MARGIN, y, CONTENT_RIGHT, safeColor('#ddd', '#ddd'));
      y += 4;
      const cols = [
        { x: MARGIN, label: 'Subject' },
        { x: MARGIN + 180, label: 'Code' },
        { x: MARGIN + 230, label: 'Score' },
        { x: MARGIN + 280, label: 'Grade' },
        { x: MARGIN + 335, label: 'Remark' },
      ];
      for (const col of cols) {
        putText(doc, col.label, col.x, y, { font: fonts.bold, size: 8, color: safeColor('#555', '#555') });
      }
      y += 12;
      drawRule(doc, MARGIN, y, CONTENT_RIGHT, safeColor('#ccc', '#ccc'));
      y += 4;

      for (const row of termGroup.results) {
        if (y > PAGE_H - 80) { doc.addPage({ size: 'A4', margin: 0 }); y = MARGIN; }
        putText(doc, truncate(row.subjectName, 30), cols[0].x, y, { font: fonts.regular, size: 8.5, color: safeColor('#1a2e1a', '#1a2e1a'), width: 175 });
        putText(doc, row.subjectCode || '-', cols[1].x, y, { font: fonts.regular, size: 8.5, color: safeColor('#555', '#555') });
        putText(doc, row.percentage != null ? `${row.percentage}%` : '-', cols[2].x, y, { font: fonts.regular, size: 8.5, color: safeColor('#1a2e1a', '#1a2e1a') });
        putText(doc, row.grade || '-', cols[3].x, y, { font: fonts.bold, size: 8.5, color: safeColor('#1a2e1a', '#1a2e1a') });
        putText(doc, row.remark || '-', cols[4].x, y, { font: fonts.regular, size: 8.5, color: safeColor('#555', '#555'), width: 50 });
        y += 13;
      }

      if (termGroup.average != null) {
        y += 2;
        putText(doc, `Term Average: ${termGroup.average}%`, MARGIN, y, { font: fonts.bold, size: 9, color: safeColor('#2d5a2d', '#2d5a2d') });
        if (termGroup.position) {
          putText(doc, `Position: ${termGroup.position}`, MARGIN + 120, y, { font: fonts.regular, size: 9, color: safeColor('#555', '#555') });
        }
        y += 14;
      }
      y += 6;
    }

    if (yearGroup.yearAverage != null) {
      doc.save();
      doc.rect(MARGIN, y, contentW, 18).fill(tint('#2d5a2d', 0.1));
      doc.restore();
      putText(doc, `Year Average: ${yearGroup.yearAverage}%`, MARGIN + 8, y + 4, { font: fonts.bold, size: 9, color: safeColor('#2d5a2d', '#2d5a2d') });
      if (yearGroup.promotionStatus) {
        putText(doc, `Status: ${yearGroup.promotionStatus}`, MARGIN + 150, y + 4, { font: fonts.regular, size: 9, color: safeColor('#555', '#555') });
      }
      y += 24;
    }
    y += 8;
  }

  if (y > PAGE_H - 100) { doc.addPage({ size: 'A4', margin: 0 }); y = MARGIN; }
  y += 20;
  drawRule(doc, MARGIN, y, CONTENT_RIGHT, safeColor('#ccc', '#ccc'));
  y += 10;
  putText(doc, 'This is a computer-generated academic transcript.', MARGIN, y, { font: fonts.italic, size: 8, color: safeColor('#888', '#888'), width: contentW });
  y += 12;
  putText(doc, `Issued on ${fmtDate(new Date())} by ${schoolName}.`, MARGIN, y, { font: fonts.italic, size: 8, color: safeColor('#888', '#888'), width: contentW });

  y += 30;
  const sigW = 150;
  const sig1X = MARGIN + 20;
  const sig2X = CONTENT_RIGHT - sigW - 20;
  drawRule(doc, sig1X, y, sig1X + sigW, safeColor('#333', '#333'));
  drawRule(doc, sig2X, y, sig2X + sigW, safeColor('#333', '#333'));
  putText(doc, 'Headteacher', sig1X, y + 4, { font: fonts.regular, size: 8, color: safeColor('#555', '#555') });
  putText(doc, 'School Stamp / Signature', sig2X, y + 4, { font: fonts.regular, size: 8, color: safeColor('#555', '#555') });

  if (images.stamp) {
    drawImageContain(doc, images.stamp, sig2X + 20, y - 40, 60, 40);
  }
}

function truncate(text: string, max: number): string {
  if (!text) return '';
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

export interface TranscriptResultRow {
  subjectName: string;
  subjectCode: string;
  percentage: number | null;
  grade: string | null;
  remark: string | null;
  teacherName: string | null;
}

export interface TranscriptTermGroup {
  termName: string;
  className: string;
  results: TranscriptResultRow[];
  average: number | null;
  position: string | null;
}

export interface TranscriptYearGroup {
  yearName: string;
  terms: TranscriptTermGroup[];
  yearAverage: number | null;
  promotionStatus: string | null;
}

export interface TranscriptData {
  school: { name: string; motto?: string; logo?: string; signatureUrl?: string; stampUrl?: string } | null;
  studentName: string;
  studentNumber: string | null;
  dateOfBirth: Date | string | null;
  gender: string | null;
  currentClass: string | null;
  yearGroups: TranscriptYearGroup[];
}
