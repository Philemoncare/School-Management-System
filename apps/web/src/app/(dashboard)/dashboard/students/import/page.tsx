'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  RefreshCw,
  Upload,
  Users,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { FileUpload } from '@/components/ui/file-upload';
import { Input, Select } from '@/components/ui/input';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { Pagination } from '@/components/ui/pagination';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableEmptyRow,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';

const MAX_ROWS = 1000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const PREVIEW_PAGE_SIZE = 50;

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

const TEMPLATE_EXAMPLE = [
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

const EDITABLE_COLUMNS: Array<{
  key: string;
  label: string;
  type?: string;
  width: string;
  placeholder?: string;
}> = [
  { key: 'firstName', label: 'First name', width: 'w-28' },
  { key: 'middleName', label: 'Middle name', width: 'w-28' },
  { key: 'lastName', label: 'Last name', width: 'w-28' },
  { key: 'dateOfBirth', label: 'Date of birth', type: 'date', width: 'w-36' },
  { key: 'gender', label: 'Gender', width: 'w-24' },
  { key: 'photoUrl', label: 'Photo URL', width: 'w-32', placeholder: 'https://…' },
  { key: 'studentNumber', label: 'Student no.', width: 'w-28' },
  { key: 'admissionNumber', label: 'Admission no.', width: 'w-28' },
  { key: 'className', label: 'Class', width: 'w-32' },
  { key: 'sectionName', label: 'Section', width: 'w-24' },
  { key: 'guardianName', label: 'Guardian', width: 'w-32' },
  { key: 'guardianPhone', label: 'Phone', width: 'w-32' },
  { key: 'guardianEmail', label: 'Email', width: 'w-32' },
  { key: 'guardianRelation', label: 'Relationship', width: 'w-28' },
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

interface ImportResult {
  created: number;
  failed: number;
  skipped: number;
  students: Array<{ id: string; name: string; studentNumber: string; index: number }>;
  errors: Array<{ index: number; message: string }>;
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

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function StudentImportPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canImport = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST'].includes(role),
  );

  const [fileName, setFileName] = useState('');
  const [pasteValue, setPasteValue] = useState('');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [rowFilter, setRowFilter] = useState<'all' | 'invalid' | 'valid'>('all');
  const [page, setPage] = useState(1);
  const [uploadResetKey, setUploadResetKey] = useState(0);

  function reportError(message: string) {
    setError(message);
    showFeedback('ERROR', message);
  }

  function downloadTemplate() {
    const csv = [TEMPLATE_HEADERS.join(','), TEMPLATE_EXAMPLE.join(',')].join('\r\n');
    downloadBlob(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      'schoolma-student-import-template.csv',
    );
  }

  async function runValidation(rows: Array<Record<string, string>>) {
    if (rows.length === 0) {
      reportError('No rows were found to validate.');
      return;
    }
    if (rows.length > MAX_ROWS) {
      reportError(`Import at most ${MAX_ROWS} students at a time. This file has ${rows.length}.`);
      return;
    }
    setValidating(true);
    setError('');
    try {
      const data: PreviewResult = await apiFetch('/students/import/validate', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      setPreview(data);
      setDirty(false);
      setPage(1);
      if (!data?.summary?.total) {
        reportError('No rows were found to validate.');
      }
    } catch (err) {
      setPreview(null);
      reportError(ApiError.getStandardErrorMessage(err));
    } finally {
      setValidating(false);
    }
  }

  function ingestText(text: string, name: string) {
    setResult(null);
    setError('');
    const objects = toObjects(parseDelimited(text.replace(/^\uFEFF/, '')));
    if (objects.length === 0) {
      reportError(
        'That file did not contain any student rows. Check the first row contains column names.',
      );
      return;
    }
    setFileName(name);
    void runValidation(objects);
  }

  async function handleFile(file: File | undefined | null) {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      reportError('Keep the file under 5 MB (about 1,000 students).');
      setUploadResetKey((key) => key + 1);
      return;
    }
    try {
      const text = await file.text();
      ingestText(text, file.name);
    } catch {
      reportError('That file could not be read.');
      setUploadResetKey((key) => key + 1);
    }
  }

  function updateCell(index: number, key: string, value: string) {
    setDirty(true);
    setPreview((current) => {
      if (!current) return current;
      return {
        ...current,
        rows: current.rows.map((row) => {
          if (row.index !== index) return row;
          const values = { ...row.values, [key]: value };
          // A section belongs to a class, so a stale section would only produce
          // a "section not found" warning on the next validation pass.
          if (key === 'className') values.sectionName = '';
          return { ...row, values };
        }),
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
          values: { ...row.values, className, sectionName: '' },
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
      const data: ImportResult = await apiFetch('/students/import', {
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
    } catch (err) {
      reportError(ApiError.getStandardErrorMessage(err));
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
    setRowFilter('all');
    setPage(1);
    setUploadResetKey((key) => key + 1);
  }

  const filteredRows = useMemo(() => {
    if (!preview) return [];
    if (rowFilter === 'invalid') return preview.rows.filter((row) => row.errors.length > 0);
    if (rowFilter === 'valid') return preview.rows.filter((row) => row.errors.length === 0);
    return preview.rows;
  }, [preview, rowFilter]);

  const pagedRows = useMemo(
    () => filteredRows.slice((page - 1) * PREVIEW_PAGE_SIZE, page * PREVIEW_PAGE_SIZE),
    [filteredRows, page],
  );

  if (!canImport) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <Card>
          <CardContent className="p-6 text-center">
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">Not available for your role</h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              Only a school administrator, principal or receptionist can import students.
            </p>
            <div className="mt-5 flex justify-center">
              <Link href="/dashboard/students">
                <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                  Back to students
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const recognized = preview?.columns.filter((column) => column.field) ?? [];
  const ignored = preview?.columns.filter((column) => !column.field) ?? [];

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Students"
        title="Import students"
        description="Upload a CSV or spreadsheet export, correct anything that looks wrong, then save. Partial files are fine - only the columns you have are required."
        actions={
          <>
            <Link href="/dashboard/students">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Back to directory
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={downloadTemplate}
              leftIcon={<Download className="h-4 w-4" />}
            >
              Download template
            </Button>
          </>
        }
      />

      {error ? (
        <Alert type="error" title="Import problem">
          {error}
        </Alert>
      ) : null}

      {!preview && !result && (
        <Card>
          <CardHeader>
            <CardTitle>Choose your source</CardTitle>
            <CardDescription>
              .csv, .tsv and .txt files are read directly. From Excel, use “Save as → CSV” first.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {validating ? (
              <LoadingSpinner label="Reading your file…" />
            ) : (
              <>
                <FileUpload
                  key={uploadResetKey}
                  label="Student file"
                  accept=".csv,.tsv,.txt,text/csv,text/plain"
                  maxSize={MAX_FILE_BYTES}
                  helperText={`Up to ${MAX_ROWS} students per import.`}
                  onFilesChange={(files) => void handleFile(files[0])}
                />

                <div className="space-y-2">
                  <Textarea
                    label="Or paste rows from a spreadsheet"
                    rows={6}
                    value={pasteValue}
                    onChange={(event) => setPasteValue(event.target.value)}
                    placeholder={
                      'First name\tLast name\tClass\tGuardian phone\nAma\tMensah\tBasic 4\t0244000000'
                    }
                    className="font-mono text-xs"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!pasteValue.trim() || validating}
                      onClick={() => ingestText(pasteValue, 'Pasted rows')}
                    >
                      Check pasted rows
                    </Button>
                  </div>
                </div>

                <div className="grid gap-4 rounded-surface border border-border bg-muted/40 p-4 text-sm sm:grid-cols-3">
                  <div>
                    <p className="font-semibold text-foreground">Required minimum</p>
                    <p className="mt-1 text-muted-foreground">
                      First name, last name and date of birth.
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">Nice to include</p>
                    <p className="mt-1 text-muted-foreground">
                      Class, guardian name, phone and email.
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">Editable</p>
                    <p className="mt-1 text-muted-foreground">
                      Every imported row can be corrected before saving.
                    </p>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {preview && !result && (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <SummaryCard label="Rows found" value={preview.summary.total} />
            <SummaryCard label="Ready" value={preview.summary.valid} tone="success" />
            <SummaryCard
              label="Needs fixing"
              value={preview.summary.invalid}
              tone={preview.summary.invalid > 0 ? 'warning' : undefined}
            />
            <SummaryCard label="Duplicates" value={preview.summary.duplicates} />
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle>{fileName || 'Uploaded rows'}</CardTitle>
                  <CardDescription>
                    Academic year:{' '}
                    <span className="font-medium text-foreground">
                      {preview.academicYear?.name ??
                        'none - students will be created without a class'}
                    </span>
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={reset} disabled={importing}>
                    Start over
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleValidateAgain()}
                    isLoading={validating}
                    leftIcon={<RefreshCw className="h-4 w-4" />}
                  >
                    Re-check
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {recognized.length || ignored.length ? (
                <div className="flex flex-wrap items-center gap-2">
                  {recognized.map((column) => (
                    <Badge key={`ok-${column.source}`} variant="success">
                      {column.source} → {column.field}
                    </Badge>
                  ))}
                  {ignored.map((column) => (
                    <Badge key={`skip-${column.source}`} variant="neutral">
                      {column.source} (ignored)
                    </Badge>
                  ))}
                </div>
              ) : null}

              <div className="flex flex-wrap items-end gap-3 border-t border-border pt-4">
                <div className="w-full sm:w-64">
                  <Select
                    label="Set class for every row"
                    value=""
                    searchable={preview.classes.length > 10}
                    placeholder="Choose a class…"
                    options={preview.classes.map((clazz) => ({
                      value: clazz.name,
                      label: clazz.code ? `${clazz.name} (${clazz.code})` : clazz.name,
                    }))}
                    onChange={(event) => {
                      setClassForAll(event.target.value);
                      setPage(1);
                    }}
                  />
                </div>
                <div className="w-full sm:w-56">
                  <Select
                    label="Show rows"
                    value={rowFilter}
                    options={[
                      { value: 'all', label: 'All rows' },
                      { value: 'invalid', label: 'Needs fixing' },
                      { value: 'valid', label: 'Ready' },
                    ]}
                    onChange={(event) => {
                      setRowFilter(event.target.value as 'all' | 'invalid' | 'valid');
                      setPage(1);
                    }}
                  />
                </div>
                <p className="pb-2 text-xs text-muted-foreground">
                  Editing a cell marks the preview for re-checking; saving validates every row
                  again.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Status</TableHead>
                    {EDITABLE_COLUMNS.map((column) => (
                      <TableHead key={column.key}>{column.label}</TableHead>
                    ))}
                    <TableHead>Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedRows.length === 0 ? (
                    <TableEmptyRow colSpan={EDITABLE_COLUMNS.length + 3}>
                      <EmptyState
                        title="No rows to show"
                        description="Change the row filter above to see the rest of the file."
                        actionButton={
                          <Button variant="outline" onClick={() => setRowFilter('all')}>
                            Show all rows
                          </Button>
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    pagedRows.map((row) => {
                      const ok = row.errors.length === 0;
                      return (
                        <TableRow key={row.index}>
                          <TableCell density="compact" className="font-mono text-xs text-muted-foreground">
                            {row.index + 1}
                          </TableCell>
                          <TableCell density="compact">
                            {ok ? (
                              <Badge variant="success">Ready</Badge>
                            ) : (
                              <Badge variant="error">Fix</Badge>
                            )}
                          </TableCell>
                          {EDITABLE_COLUMNS.map((column) => (
                            <TableCell key={column.key} density="compact">
                              <Input
                                type={column.type ?? 'text'}
                                aria-label={`${column.label} for row ${row.index + 1}`}
                                placeholder={column.placeholder}
                                list={column.key === 'className' ? 'class-options' : undefined}
                                value={row.values[column.key] ?? ''}
                                onChange={(event) =>
                                  updateCell(row.index, column.key, event.target.value)
                                }
                                className={`h-8 text-xs ${column.width}`}
                              />
                            </TableCell>
                          ))}
                          <TableCell density="compact" className="max-w-[260px] align-top">
                            {row.errors.map((message) => (
                              <p key={`e-${message}`} className="text-xs font-medium text-destructive">
                                {message}
                              </p>
                            ))}
                            {row.warnings.map((message) => (
                              <p key={`w-${message}`} className="text-xs text-warning-800">
                                {message}
                              </p>
                            ))}
                            {ok && row.warnings.length === 0 ? (
                              <span className="text-xs text-muted-foreground">Looks good</span>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            <datalist id="class-options">
              {preview.classes.map((clazz) => (
                <option key={clazz.id} value={clazz.name} />
              ))}
            </datalist>
            {filteredRows.length > PREVIEW_PAGE_SIZE ? (
              <div className="border-t border-border px-4 py-3">
                <Pagination
                  page={page}
                  pageSize={PREVIEW_PAGE_SIZE}
                  total={filteredRows.length}
                  onPageChange={setPage}
                  pageSizeOptions={[25, 50, 100]}
                />
              </div>
            ) : null}
          </Card>

          <div className="flex flex-col items-stretch justify-end gap-3 sm:flex-row sm:items-center">
            <p className="flex-1 text-xs text-muted-foreground">
              {dirty
                ? 'You edited some cells. Re-check to refresh the counts, or import now - every row is validated again before saving.'
                : `${preview.summary.valid} of ${preview.summary.total} rows are ready. Rows with errors are skipped and reported after saving.`}
            </p>
            <Button
              size="lg"
              onClick={() => void handleImport()}
              isLoading={importing}
              leftIcon={<Upload className="h-4 w-4" />}
            >
              {dirty
                ? 'Import valid rows'
                : `Import ${preview.summary.valid} student${preview.summary.valid === 1 ? '' : 's'}`}
            </Button>
          </div>
        </>
      )}

      {result && (
        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-surface bg-success-50 text-success-600">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <CardTitle>Import complete</CardTitle>
                <CardDescription>
                  {result.created} student{result.created === 1 ? '' : 's'} created
                  {result.failed > 0 ? `, ${result.failed} skipped` : ''}.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {result.students?.length ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-foreground">Students created</h3>
                <ul className="flex flex-wrap gap-2">
                  {result.students.slice(0, 25).map((student) => (
                    <li key={student.id}>
                      <Link href={`/dashboard/students/${student.id}`}>
                        <Badge variant="outline">{student.name}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
                {result.students.length > 25 ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    and {result.students.length - 25} more in the student directory.
                  </p>
                ) : null}
              </div>
            ) : null}

            {result.errors?.length ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-foreground">Rows that were skipped</h3>
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Row</TableHead>
                        <TableHead>Reason</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {result.errors.map((item) => (
                        <TableRow key={`skip-${item.index}`}>
                          <TableCell density="compact" className="font-mono text-xs">
                            {item.index + 1}
                          </TableCell>
                          <TableCell density="compact">{item.message}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </div>
            ) : null}

            <div className="flex flex-col gap-3 sm:flex-row">
              <Link href="/dashboard/students">
                <Button leftIcon={<Users className="h-4 w-4" />}>View students</Button>
              </Link>
              <Button variant="outline" onClick={reset}>
                Import another file
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: 'success' | 'warning';
}) {
  const toneClass =
    tone === 'success'
      ? 'text-success-700'
      : tone === 'warning'
        ? 'text-warning-800'
        : 'text-foreground';
  return (
    <Card className="p-4">
      <p className="text-overline">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${toneClass}`}>{value}</p>
    </Card>
  );
}
