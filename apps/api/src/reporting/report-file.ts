import { buildXlsx } from '../common/utils/xlsx';
import type { PdfService } from '../common/pdf/pdf.service';
import type { ProjectedReportData } from './report-data';

export interface ReportFileInput {
  title: string;
  schoolName?: string;
  format: string;
  data: ProjectedReportData;
  parameters?: Record<string, any>;
  generatedAt?: Date;
}

export interface RenderedReportFile {
  buffer: Buffer;
  contentType: string;
  extension: string;
  filename: string;
}

function normaliseFormat(format: string | undefined | null): 'PDF' | 'EXCEL' | 'CSV' | 'JSON' {
  switch (String(format || 'PDF').toUpperCase()) {
    case 'EXCEL':
    case 'XLSX':
      return 'EXCEL';
    case 'CSV':
      return 'CSV';
    case 'JSON':
      return 'JSON';
    default:
      return 'PDF';
  }
}

function safeSlug(value: string, fallback = 'report'): string {
  return (
    String(value || '')
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .toLowerCase() || fallback
  );
}

function csvCell(value: any): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Reduce spreadsheet formula injection when reports are opened in Excel.
  if (/^[=+\-@\t\r]/.test(text) && typeof value === 'string') text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function displayCell(value: any): any {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export async function renderReportExport(
  input: ReportFileInput,
  pdfService?: PdfService,
): Promise<RenderedReportFile> {
  const format = normaliseFormat(input.format);
  const generatedAt = input.generatedAt || new Date();
  const title = String(input.title || 'Report').trim() || 'Report';
  const columns = input.data.columns.length
    ? input.data.columns
    : [{ key: 'value', label: 'Value' }];
  const rows = input.data.rows;
  const datePart = generatedAt.toISOString().slice(0, 10);
  const baseName = `${safeSlug(title)}-${datePart}`;

  if (format === 'EXCEL') {
    const sheetRows: any[][] = [
      columns.map((column) => column.label),
      ...rows.map((row) => columns.map((column) => displayCell(row[column.key]))),
    ];
    return {
      buffer: buildXlsx([{ name: title, rows: sheetRows }]),
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: 'xlsx',
      filename: `${baseName}.xlsx`,
    };
  }

  if (format === 'CSV') {
    const lines = [
      columns.map((column) => csvCell(column.label)).join(','),
      ...rows.map((row) => columns.map((column) => csvCell(row[column.key])).join(',')),
    ];
    return {
      buffer: Buffer.from(`\uFEFF${lines.join('\r\n')}`, 'utf8'),
      contentType: 'text/csv; charset=utf-8',
      extension: 'csv',
      filename: `${baseName}.csv`,
    };
  }

  if (format === 'JSON') {
    const payload = {
      title,
      school: input.schoolName || null,
      generatedAt: generatedAt.toISOString(),
      parameters: input.parameters || {},
      count: rows.length,
      columns,
      rows,
    };
    return {
      buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf8'),
      contentType: 'application/json; charset=utf-8',
      extension: 'json',
      filename: `${baseName}.json`,
    };
  }

  if (!pdfService || typeof (pdfService as any).renderTabularReportPdf !== 'function') {
    throw new Error('PDF renderer is unavailable for report export.');
  }
  const buffer = await pdfService.renderTabularReportPdf({
    title,
    schoolName: input.schoolName,
    columns,
    rows,
    generatedAt,
  });
  return {
    buffer,
    contentType: 'application/pdf',
    extension: 'pdf',
    filename: `${baseName}.pdf`,
  };
}
