'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Upload,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';

const TEMPLATE_HEADERS = [
  'First name',
  'Middle name',
  'Last name',
  'Date of birth',
  'Gender',
  'Photo URL',
  'Admission number',
  'Class',
  'Section',
  'Guardian name',
  'Guardian phone',
  'Guardian email',
  'Relationship',
];

const EDITABLE_COLUMNS: Array<{ key: string; label: string; placeholder?: string; type?: string }> = [
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'dateOfBirth', label: 'Date of birth', type: 'date' },
  { key: 'gender', label: 'Gender' },
  { key: 'photoUrl', label: 'Photo URL', placeholder: 'https://…' },
  { key: 'studentNumber', label: 'Student no.' },
  { key: 'admissionNumber', label: 'Admission no.' },
  { key: 'className', label: 'Class' },
  { key: 'sectionName', label: 'Section' },
  { key: 'guardianName', label: 'Guardian' },
  { key: 'guardianPhone', label: 'Phone' },
  { key: 'guardianEmail', label: 'Email' },
];

interface PreviewRow {
  index: number;
  values: Record<string, string>;
  errors: string[];
  warnings: string[];
}

interface PreviewResult {
  academicYear: { id: string; name: string } | null;
  classes: Array<{ id: string; name: string; code: string }>;
  years: Array<{ id: string; name: string; isCurrent: boolean }>;
  columns: Array<{ source: string; field: string | null }>;
  rows: PreviewRow[];
  summary: { total: number; valid: number; invalid: number; duplicates: number };
}

function detectDelimiter(text: string): string {
  const line = text.split(/\r?\n/, 1)[0] ?? '';
  const counts = [
    { delimiter: '\t', count: (line.match(/\t/g) ?? []).length },
    { delimiter: ',', count: (line.match(/,/g) ?? []).length },
    { delimiter: ';', count: (line.match(/;/g) ?? []).length },
  ].sort((a, b) => b.count - a.count);
  return counts[0].count > 0 ? counts[0].delimiter : ',';
}

function parseDelimited(text: string): string[][] {
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') {
      cell += char;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((value) => value.trim() !== ''));
}

function toObjects(matrix: string[][]): Array<Record<string, string>> {
  const [headerRow, ...dataRows] = matrix;
  if (!headerRow) return [];
  const headers = headerRow.map((header, index) => header.trim() || `Column ${index + 1}`);
  return dataRows.map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = (cells[index] ?? '').trim();
    });
    return record;
  });
}

export default function StudentImportPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canImport = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST'].includes(role),
  );

  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [pasteValue, setPasteValue] = useState('');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<any>(null);
  const [dragging, setDragging] = useState(false);

  function downloadTemplate() {
    const example = [
      'Ama',
      'Akosua',
      'Mensah',
      '2015-04-12',
      'Female',
      '',
      'ADM-2026-001',
      'Basic 4',
      'A',
      'Grace Mensah',
      '0244000000',
      'grace@example.com',
      'Mother',
    ];
    const csv = [TEMPLATE_HEADERS.join(','), example.join(',')].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'schoolma-student-import-template.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function ingestText(text: string, name: string) {
    setError('');
    setResult(null);
    const objects = toObjects(parseDelimited(text.replace(/^\uFEFF/, '')));
    if (objects.length === 0) {
      setError('That file did not contain any student rows. Check the first row contains column names.');
      return;
    }
    setFileName(name);
    void runValidation(objects);
  }

  async function handleFile(file: File | undefined | null) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Keep the file under 5 MB (about 1,000 students).');
      return;
    }
    const text = await file.text();
    ingestText(text, file.name);
  }

  async function runValidation(rows: Array<Record<string, string>>) {
    if (rows.length === 0) {
      setError('No rows were found to validate.');
      return;
    }
    setValidating(true);
    setError('');
    try {
      const data = await apiFetch('/students/import/validate', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      setPreview(data);
      setDirty(false);
      if (data?.summary?.total === 0) {
        setError('No rows were found to validate.');
      }
    } catch (err: any) {
      setError(err?.message || 'The file could not be validated.');
      setPreview(null);
    } finally {
      setValidating(false);
    }
  }

  function updateCell(index: number, key: string, value: string) {
    setDirty(true);
    setPreview((current) => {
      if (!current) return current;
      return {
        ...current,
        rows: current.rows.map((row) =>
          row.index === index ? { ...row, values: { ...row.values, [key]: value } } : row,
        ),
      };
    });
  }

  function setClassForAll(className: string) {
    if (!className) return;
    setDirty(true);
    setPreview((current) => {
      if (!current) return current;
      return {
        ...current,
        rows: current.rows.map((row) => ({
          ...row,
          values: { ...row.values, className },
        })),
      };
    });
  }

  async function handleValidateAgain() {
    if (!preview) return;
    await runValidation(preview.rows.map((row) => row.values));
  }

  async function handleImport() {
    if (!preview || importing) return;
    setImporting(true);
    setError('');
    try {
      const data = await apiFetch('/students/import', {
        method: 'POST',
        body: JSON.stringify({ rows: preview.rows.map((row) => row.values) }),
      });
      setResult(data);
      const created = data?.created ?? 0;
      const failed = data?.failed ?? 0;
      showFeedback(
        created > 0 ? 'SUCCESS' : 'WARNING',
        `${created} student${created === 1 ? '' : 's'} imported${
          failed > 0 ? `, ${failed} row${failed === 1 ? '' : 's'} skipped` : ''
        }.`,
      );
    } catch (err: any) {
      setError(err?.message || 'The import could not be completed.');
    } finally {
      setImporting(false);
    }
  }

  function reset() {
    setFileName('');
    setPasteValue('');
    setPreview(null);
    setResult(null);
    setError('');
    setDirty(false);
    if (fileInput.current) fileInput.current.value = '';
  }

  if (!canImport) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-12 text-center">
        <h1 className="text-xl font-bold text-charcoal-900">Not available for your role</h1>
        <p className="text-sm text-warm-500">
          Only a school administrator, principal, or receptionist can import students.
        </p>
        <Link href="/dashboard/students" className="text-sm font-semibold text-forest-700 underline">
          Back to students
        </Link>
      </div>
    );
  }

  const recognized = preview?.columns.filter((column) => column.field) ?? [];
  const ignored = preview?.columns.filter((column) => !column.field) ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/students"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-warm-200 bg-card text-warm-600 transition-colors hover:text-charcoal-900"
          aria-label="Back to students"
        >
          <ArrowLeft size={18} />
        </Link>
        <div className="flex-1">
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-charcoal-900 sm:text-3xl">
            <UploadCloud className="h-6 w-6 text-forest-700" />
            Import students
          </h1>
          <p className="mt-0.5 text-xs font-medium text-warm-500 sm:text-sm">
            Upload a CSV or Excel export, fix anything that looks wrong, then save. Partial files
            are fine — only the columns you have are required.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadTemplate}
          className="hidden items-center gap-2 rounded-xl border border-warm-200 bg-card px-3.5 py-2 text-xs font-bold text-warm-600 transition-colors hover:bg-warm-50 sm:inline-flex"
        >
          <Download size={14} /> Template
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm font-semibold text-danger-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {!preview && !result && (
        <section className="space-y-5 rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-8">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              void handleFile(event.dataTransfer.files?.[0]);
            }}
            className={`flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-10 text-center transition-colors ${
              dragging ? 'border-forest-500 bg-sage-50' : 'border-warm-200 bg-ivory-50'
            }`}
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-forest-700 text-white shadow-lg shadow-sage-200">
              <FileSpreadsheet size={26} />
            </div>
            <div>
              <p className="text-sm font-bold text-charcoal-900">Drop a CSV or Excel export here</p>
              <p className="mt-1 text-xs text-warm-500">
                .csv, .tsv and .txt work directly. In Excel, use “Save as → CSV” first.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                onClick={() => fileInput.current?.click()}
                leftIcon={<Upload size={15} />}
              >
                Choose file
              </Button>
              <button
                type="button"
                onClick={downloadTemplate}
                className="inline-flex items-center gap-2 rounded-xl border border-warm-200 bg-card px-4 py-2.5 text-xs font-bold text-warm-600 transition-colors hover:bg-warm-50 sm:hidden"
              >
                <Download size={14} /> Download template
              </button>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              className="hidden"
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">
              Or paste rows from a spreadsheet
            </p>
            <textarea
              rows={6}
              value={pasteValue}
              onChange={(event) => setPasteValue(event.target.value)}
              placeholder={'First name\tLast name\tClass\tGuardian phone\nAma\tMensah\tBasic 4\t0244000000'}
              className="w-full rounded-xl border border-warm-200 bg-ivory-50 px-4 py-3 font-mono text-xs text-charcoal-900 outline-none transition-all focus:border-forest-500 focus:ring-4 focus:ring-sage-50"
            />
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={!pasteValue.trim() || validating}
                isLoading={validating}
                onClick={() => ingestText(pasteValue, 'Pasted rows')}
              >
                Check pasted rows
              </Button>
            </div>
          </div>

          <div className="grid gap-3 rounded-xl bg-ivory-50 p-4 text-xs text-warm-600 sm:grid-cols-3">
            <div>
              <p className="font-bold text-charcoal-900">Required minimum</p>
              <p>First name, last name and date of birth.</p>
            </div>
            <div>
              <p className="font-bold text-charcoal-900">Nice to include</p>
              <p>Class, guardian name, phone and email.</p>
            </div>
            <div>
              <p className="font-bold text-charcoal-900">Editable</p>
              <p>Every imported row can be corrected before saving.</p>
            </div>
          </div>
        </section>
      )}

      {preview && !result && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <SummaryCard label="Rows found" value={preview.summary.total} icon={<Users size={16} />} />
            <SummaryCard
              label="Ready"
              value={preview.summary.valid}
              tone="success"
              icon={<CheckCircle2 size={16} />}
            />
            <SummaryCard
              label="Needs fixing"
              value={preview.summary.invalid}
              tone={preview.summary.invalid > 0 ? 'warning' : undefined}
              icon={<AlertTriangle size={16} />}
            />
            <SummaryCard label="Duplicates" value={preview.summary.duplicates} icon={<X size={16} />} />
          </div>

          <section className="space-y-3 rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-charcoal-900">{fileName || 'Uploaded rows'}</p>
                <p className="text-xs text-warm-500">
                  Academic year:{' '}
                  <span className="font-semibold text-charcoal-900">
                    {preview.academicYear?.name ?? 'none — students will be created without a class'}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={reset} disabled={importing}>
                  Start over
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleValidateAgain}
                  isLoading={validating}
                  leftIcon={<RefreshCw size={14} />}
                >
                  Re-check
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {recognized.map((column) => (
                <span
                  key={column.source}
                  className="rounded-full border border-sage-200 bg-sage-50 px-2.5 py-1 font-semibold text-forest-800"
                >
                  {column.source} → {column.field}
                </span>
              ))}
              {ignored.map((column) => (
                <span
                  key={column.source}
                  className="rounded-full border border-warm-200 bg-warm-50 px-2.5 py-1 font-semibold text-warm-500"
                  title="This column will be ignored"
                >
                  {column.source} (ignored)
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-end gap-3 border-t border-warm-100 pt-3">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">
                Set class for every row
                <select
                  defaultValue=""
                  onChange={(event) => {
                    setClassForAll(event.target.value);
                    event.target.value = '';
                  }}
                  className="mt-1 block rounded-lg border border-warm-200 bg-ivory-50 px-3 py-2 text-xs font-semibold text-charcoal-900"
                >
                  <option value="">Choose a class…</option>
                  {preview.classes.map((clazz) => (
                    <option key={clazz.id} value={clazz.name}>
                      {clazz.name}
                      {clazz.code ? ` (${clazz.code})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <p className="pb-2 text-[11px] text-warm-500">
                Editing a cell marks it for re-checking; saving validates every row again.
              </p>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
            <div className="max-h-[60vh] overflow-auto">
              <table className="w-full min-w-[1180px] border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-ivory-100">
                  <tr>
                    <th className="whitespace-nowrap px-3 py-2.5 font-bold text-warm-600">#</th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-bold text-warm-600">Status</th>
                    {EDITABLE_COLUMNS.map((column) => (
                      <th key={column.key} className="whitespace-nowrap px-2 py-2.5 font-bold text-warm-600">
                        {column.label}
                      </th>
                    ))}
                    <th className="px-3 py-2.5 font-bold text-warm-600">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => {
                    const ok = row.errors.length === 0;
                    return (
                      <tr key={row.index} className={ok ? 'border-t border-warm-100' : 'border-t border-warm-100 bg-danger-50/40'}>
                        <td className="px-3 py-2 font-mono text-[11px] text-warm-400">{row.index + 1}</td>
                        <td className="px-3 py-2">
                          {ok ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-success-100 px-2 py-0.5 text-[10px] font-bold uppercase text-success-800">
                              <CheckCircle2 size={11} /> Ready
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-danger-100 px-2 py-0.5 text-[10px] font-bold uppercase text-danger-700">
                              <AlertTriangle size={11} /> Fix
                            </span>
                          )}
                        </td>
                        {EDITABLE_COLUMNS.map((column) => (
                          <td key={column.key} className="px-1.5 py-1.5">
                            {column.key === 'className' ? (
                              <>
                                <input
                                  list={`class-options`}
                                  value={row.values[column.key] ?? ''}
                                  onChange={(event) => updateCell(row.index, column.key, event.target.value)}
                                  className="w-32 rounded-lg border border-warm-200 bg-white px-2 py-1.5 text-xs text-charcoal-900 outline-none focus:border-forest-500"
                                />
                              </>
                            ) : (
                              <input
                                type={column.type ?? 'text'}
                                value={row.values[column.key] ?? ''}
                                onChange={(event) => updateCell(row.index, column.key, event.target.value)}
                                className={`rounded-lg border bg-white px-2 py-1.5 text-xs text-charcoal-900 outline-none focus:border-forest-500 ${
                                  column.key === 'firstName' || column.key === 'lastName' || column.key === 'dateOfBirth'
                                    ? 'w-28'
                                    : 'w-32'
                                }`}
                              />
                            )}
                          </td>
                        ))}
                        <td className="max-w-[240px] px-3 py-2">
                          {row.errors.map((message) => (
                            <p key={message} className="text-[11px] font-semibold text-danger-700">
                              {message}
                            </p>
                          ))}
                          {row.warnings.map((message) => (
                            <p key={message} className="text-[11px] font-semibold text-warning-700">
                              {message}
                            </p>
                          ))}
                          {ok && row.warnings.length === 0 && (
                            <span className="text-[11px] text-warm-400">Looks good</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <datalist id="class-options">
              {preview.classes.map((clazz) => (
                <option key={clazz.id} value={clazz.name} />
              ))}
            </datalist>
          </section>

          <div className="flex flex-col items-stretch justify-end gap-3 sm:flex-row">
            <p className="flex-1 self-center text-xs text-warm-500">
              {dirty
                ? 'You edited some cells. Re-check to refresh the counts, or import now — every row is validated again before saving.'
                : `${preview.summary.valid} of ${preview.summary.total} rows are ready. Rows with errors are skipped and reported after saving.`}
            </p>
            <Button
              size="lg"
              onClick={handleImport}
              isLoading={importing}
              leftIcon={<Upload size={16} />}
            >
              {dirty
                ? 'Import valid rows'
                : `Import ${preview.summary.valid} student${preview.summary.valid === 1 ? '' : 's'}`}
            </Button>
          </div>
        </>
      )}

      {result && (
        <section className="space-y-5 rounded-2xl border border-sage-200 bg-sage-50/60 p-6 shadow-xs sm:p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-forest-700 text-white">
              <CheckCircle2 size={24} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-forest-950">Import complete</h2>
              <p className="mt-1 text-sm text-forest-800/70">
                {result.created} student{result.created === 1 ? '' : 's'} created
                {result.failed > 0 ? `, ${result.failed} skipped` : ''}.
              </p>
            </div>
          </div>

          {result.errors?.length > 0 && (
            <div className="rounded-xl border border-warning-200 bg-card p-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-warning-700">
                Rows that were skipped
              </p>
              <ul className="space-y-1 text-xs text-warm-700">
                {result.errors.map((item: any) => (
                  <li key={item.index}>
                    <span className="font-mono text-warm-400">Row {item.index + 1}:</span>{' '}
                    {item.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row">
            <Link
              href="/dashboard/students"
              className="inline-flex items-center justify-center rounded-xl bg-forest-800 px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-forest-900"
            >
              View students
            </Link>
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center justify-center rounded-xl border border-warm-200 bg-card px-5 py-2.5 text-xs font-bold text-warm-600 transition-colors hover:bg-warm-50"
            >
              Import another file
            </button>
          </div>
        </section>
      )}

      {validating && !preview && (
        <div className="flex items-center justify-center gap-2 py-16 text-sm font-medium text-warm-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Reading your file…
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone?: 'success' | 'warning';
}) {
  const toneClass =
    tone === 'success'
      ? 'border-success-200 bg-success-50 text-success-800'
      : tone === 'warning'
        ? 'border-warning-200 bg-warning-50 text-warning-800'
        : 'border-warm-200 bg-card text-charcoal-900';
  return (
    <div className={`rounded-2xl border p-4 ${toneClass}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-70">
        {icon} {label}
      </div>
      <p className="mt-2 text-2xl font-bold leading-none">{value}</p>
    </div>
  );
}
