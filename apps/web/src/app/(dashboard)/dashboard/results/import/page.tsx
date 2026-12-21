'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { FileUpload } from '@/components/ui/file-upload';
import { Input, Select } from '@/components/ui/input';
import { LoadingSpinner, SkeletonTable } from '@/components/ui/loading-state';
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

const MAX_FILE_BYTES = 5 * 1024 * 1024;

const TEMPLATE_HEADERS = ['Student number', 'Subject code', 'Percentage', 'Grade', 'Remark'];
const TEMPLATE_EXAMPLE = ['STU-001', 'MATH', '85', '', 'Excellent'];

interface AcademicYear {
  id: string;
  name: string;
  isCurrent: boolean;
}

interface Term {
  id: string;
  name: string;
  academicYearId: string;
}

interface ClassOption {
  id: string;
  name: string;
}

interface RawRow {
  studentIdentifier: string;
  subjectIdentifier: string;
  percentage: number;
  grade?: string;
  remark?: string;
}

interface ValidatedRow {
  rowIndex: number;
  studentId: string | null;
  subjectId: string | null;
  enrollmentId: string | null;
  percentage: number | null;
  grade: string | null;
  remark: string | null;
  errors: string[];
  warnings: string[];
  isValid: boolean;
}

type Phase = 'configure' | 'preview' | 'result';

function detectDelimiter(text: string): string {
  const first = text.split('\n').slice(0, 5).join('\n');
  const commas = (first.match(/,/g) || []).length;
  const tabs = (first.match(/\t/g) || []).length;
  const semis = (first.match(/;/g) || []).length;
  if (tabs > commas && tabs > semis) return '\t';
  if (semis > commas) return ';';
  return ',';
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let current: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        current.push(field.trim());
        field = '';
      } else if (ch === '\n' || (ch === '\r' && text[i + 1] === '\n')) {
        current.push(field.trim());
        if (current.some((c) => c !== '')) rows.push(current);
        current = [];
        field = '';
        if (ch === '\r') i++;
      } else {
        field += ch;
      }
    }
  }
  current.push(field.trim());
  if (current.some((c) => c !== '')) rows.push(current);
  return rows;
}

function toObjects(matrix: string[][]): Record<string, string>[] {
  if (matrix.length < 2) return [];
  const headers = matrix[0].map((h) => h.toLowerCase().trim());
  return matrix.slice(1).map((row) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = (row[i] || '').trim();
    });
    return obj;
  });
}

function mapRow(obj: Record<string, string>): RawRow | null {
  const studentId = obj['student number'] || obj['studentnumber'] || obj['student id'] || obj['studentid'] || obj['index number'] || obj['admission number'] || '';
  const subjectId = obj['subject code'] || obj['subjectcode'] || obj['subject'] || obj['subject name'] || obj['subjectname'] || '';
  const pctStr = obj['percentage'] || obj['score'] || obj['percent'] || '';
  const grade = obj['grade'] || '';
  const remark = obj['remark'] || obj['remarks'] || '';

  if (!studentId && !subjectId && !pctStr) return null;

  const pct = parseFloat(pctStr);
  return {
    studentIdentifier: studentId,
    subjectIdentifier: subjectId,
    percentage: isNaN(pct) ? -1 : pct,
    grade: grade || undefined,
    remark: remark || undefined,
  };
}

export default function BulkResultImportPage() {
  const { activeSchoolId } = useAuth();
  const [phase, setPhase] = useState<Phase>('configure');
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);

  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedTermId, setSelectedTermId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');

  const [rawRows, setRawRows] = useState<RawRow[]>([]);
  const [validatedRows, setValidatedRows] = useState<ValidatedRow[]>([]);
  const [validating, setValidating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; skipped: number } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const loadMeta = useCallback(async () => {
    setLoadingMeta(true);
    try {
      const [yearsData, classesData]: any = await Promise.all([
        apiFetch('/academic-years'),
        apiFetch('/classes'),
      ]);
      const years = Array.isArray(yearsData) ? yearsData : yearsData?.items || [];
      setAcademicYears(years);
      const currentYear = years.find((y: AcademicYear) => y.isCurrent);
      if (currentYear) setSelectedYearId(currentYear.id);

      const classesList = Array.isArray(classesData) ? classesData : classesData?.items || [];
      setClasses(classesList);
    } catch {
      showFeedback('ERROR', 'Failed to load academic years and classes.');
    } finally {
      setLoadingMeta(false);
    }
  }, []);

  useEffect(() => {
    if (activeSchoolId) void loadMeta();
  }, [activeSchoolId, loadMeta]);

  useEffect(() => {
    if (!selectedYearId) {
      setTerms([]);
      setSelectedTermId('');
      return;
    }
    apiFetch(`/academic-terms/by-year/${selectedYearId}`)
      .then((data: any) => {
        const t = Array.isArray(data) ? data : data?.items || [];
        setTerms(t);
        setSelectedTermId('');
      })
      .catch(() => {
        setTerms([]);
        setSelectedTermId('');
      });
  }, [selectedYearId]);

  function downloadTemplate() {
    const header = TEMPLATE_HEADERS.join(',');
    const example = TEMPLATE_EXAMPLE.join(',');
    const csv = `${header}\n${example}`;
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'result-import-template.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function handleFiles(files: File[]) {
    setFileError(null);
    const file = files[0];
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError('File is too large. Maximum size is 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const delimiter = detectDelimiter(text);
        const matrix = parseDelimited(text, delimiter);
        const objects = toObjects(matrix);
        const rows = objects.map(mapRow).filter((r): r is RawRow => r !== null);
        if (rows.length === 0) {
          setFileError('No valid data rows found. Check your CSV headers.');
          return;
        }
        setRawRows(rows);
        showFeedback('SUCCESS', `Loaded ${rows.length} rows from file.`);
      } catch {
        setFileError('Failed to parse file. Ensure it is a valid CSV.');
      }
    };
    reader.readAsText(file);
  }

  async function handleValidate() {
    if (!selectedYearId || !selectedClassId) {
      showFeedback('ERROR', 'Select an academic year and class.');
      return;
    }
    if (rawRows.length === 0) {
      showFeedback('ERROR', 'Upload a CSV file first.');
      return;
    }
    setValidating(true);
    try {
      const result: any = await apiFetch('/results/import/validate', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: selectedYearId,
          termId: selectedTermId || undefined,
          classId: selectedClassId,
          rows: rawRows,
        }),
      });
      setValidatedRows(result.rows || []);
      setPhase('preview');
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setValidating(false);
    }
  }

  async function handleImport() {
    setImporting(true);
    try {
      const result: any = await apiFetch('/results/import', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: selectedYearId,
          termId: selectedTermId || undefined,
          classId: selectedClassId,
          rows: rawRows,
        }),
      });
      setImportResult({ imported: result.imported, skipped: result.skipped });
      setPhase('result');
      showFeedback('SUCCESS', `Imported ${result.imported} results. ${result.skipped} skipped.`);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setImporting(false);
    }
  }

  function resetAll() {
    setPhase('configure');
    setRawRows([]);
    setValidatedRows([]);
    setImportResult(null);
    setFileError(null);
  }

  const yearOptions = [
    { value: '', label: 'Select academic year' },
    ...academicYears.map((y) => ({ value: y.id, label: y.name + (y.isCurrent ? ' (current)' : '') })),
  ];
  const termOptions = [
    { value: '', label: 'All terms (optional)' },
    ...terms.map((t) => ({ value: t.id, label: t.name })),
  ];
  const classOptions = [
    { value: '', label: 'Select class' },
    ...classes.map((c) => ({ value: c.id, label: c.name })),
  ];

  const validCount = validatedRows.filter((r) => r.isValid).length;
  const invalidCount = validatedRows.length - validCount;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Results"
        title="Bulk result import"
        description="Import subject results from a CSV file. Results are created as drafts and can be calculated, published, or voided later."
        actions={
          <div className="flex items-center gap-2">
            <Link href="/dashboard/results" className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
              <ArrowLeft className="h-4 w-4" />
              Back to results
            </Link>
          </div>
        }
      />

      {phase === 'configure' && (
        <Card>
          <CardContent className="space-y-5 p-5">
            <Alert type="info" compact>
              Download the template CSV, fill in student numbers, subject codes, and percentages, then upload the file.
              You can preview and fix errors before importing.
            </Alert>

            {loadingMeta ? (
              <SkeletonTable rows={3} />
            ) : (
              <div className="grid gap-4 sm:grid-cols-3">
                <Select label="Academic year" value={selectedYearId} onChange={(e) => setSelectedYearId(e.target.value)} options={yearOptions} />
                <Select label="Term (optional)" value={selectedTermId} onChange={(e) => setSelectedTermId(e.target.value)} options={termOptions} />
                <Select label="Class" value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} options={classOptions} />
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <Button variant="outline" size="sm" onClick={downloadTemplate} leftIcon={<Download className="h-4 w-4" />}>
                  Download template
                </Button>
                <span className="text-xs text-muted-foreground">CSV format: {TEMPLATE_HEADERS.join(', ')}</span>
              </div>

              <FileUpload
                accept=".csv,.tsv,.txt"
                maxSize={MAX_FILE_BYTES}
                onFilesChange={(files) => handleFiles(files)}
                label="Upload results CSV"
                helperText="Drag and drop or click to upload (max 5 MB)"
              />

              {fileError && (
                <Alert type="error" compact>
                  {fileError}
                </Alert>
              )}

              {rawRows.length > 0 && (
                <div className="flex items-center gap-3">
                  <Badge variant="info">{rawRows.length} rows loaded</Badge>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleValidate}
                    disabled={!selectedYearId || !selectedClassId}
                    isLoading={validating}
                    leftIcon={<RefreshCw className="h-4 w-4" />}
                  >
                    Validate rows
                  </Button>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {phase === 'preview' && (
        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Badge variant="success">{validCount} valid</Badge>
                {invalidCount > 0 && <Badge variant="error">{invalidCount} invalid</Badge>}
                <span className="text-sm text-muted-foreground">{validatedRows.length} total rows</span>
              </div>
              <Button variant="outline" size="sm" onClick={resetAll}>
                Start over
              </Button>
            </div>

            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Score</TableHead>
                    <TableHead>Grade</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {validatedRows.length === 0 ? (
                    <TableEmptyRow colSpan={6}>No rows</TableEmptyRow>
                  ) : (
                    validatedRows.slice(0, 200).map((row) => {
                      const raw = rawRows[row.rowIndex];
                      return (
                        <TableRow key={row.rowIndex}>
                          <TableCell>{row.rowIndex + 1}</TableCell>
                          <TableCell>{raw?.studentIdentifier || '-'}</TableCell>
                          <TableCell>{raw?.subjectIdentifier || '-'}</TableCell>
                          <TableCell>{row.percentage != null ? `${row.percentage}%` : '-'}</TableCell>
                          <TableCell>{row.grade || (row.percentage != null ? 'Auto' : '-')}</TableCell>
                          <TableCell>
                            {row.isValid ? (
                              <Badge variant="success">
                                <CheckCircle2 className="mr-1 h-3 w-3" />
                                Valid
                              </Badge>
                            ) : (
                              <div className="space-y-0.5">
                                {row.errors.map((err, i) => (
                                  <div key={i} className="flex items-center gap-1 text-xs text-destructive">
                                    <XCircle className="h-3 w-3" />
                                    {err}
                                  </div>
                                ))}
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {validatedRows.length > 200 && (
              <p className="text-xs text-muted-foreground">Showing first 200 rows. {validatedRows.length - 200} more rows will be imported.</p>
            )}

            <div className="flex items-center gap-3 border-t border-border pt-4">
              <Button
                variant="primary"
                onClick={handleImport}
                disabled={validCount === 0}
                isLoading={importing}
                leftIcon={<Upload className="h-4 w-4" />}
              >
                Import {validCount} valid results
              </Button>
              <Button variant="outline" onClick={resetAll}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {phase === 'result' && importResult && (
        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-8 w-8 text-success" />
              <div>
                <h3 className="text-lg font-semibold">Import complete</h3>
                <p className="text-sm text-muted-foreground">
                  {importResult.imported} results imported as drafts. {importResult.skipped} rows skipped.
                </p>
              </div>
            </div>
            <Alert type="info" compact>
              Imported results are in DRAFT status. Go to the Results page to calculate, publish, or manage them.
            </Alert>
            <div className="flex items-center gap-3">
              <Link href="/dashboard/results" className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                Go to results
              </Link>
              <Button variant="outline" onClick={resetAll}>
                Import more
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
