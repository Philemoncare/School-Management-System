'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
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
import { Calculator, FileText, History, RefreshCw, UploadCloud } from 'lucide-react';

const ANNUAL = '__ANNUAL__';
const PAGE_SIZE = 20;

interface NamedRef {
  id: string;
  name: string;
}

interface TermRef extends NamedRef {
  status?: string;
}

interface SubjectResultRow {
  id: string;
  studentId: string;
  academicYearId: string;
  termId: string | null;
  percentage: number;
  weightedScore: number;
  grade: string;
  gradePoint: number | null;
  remark: string | null;
  status: string;
  calculatedAt: string | null;
  publishedAt: string | null;
  student?: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    studentNumber?: string | null;
  };
  subject?: { id: string; name?: string | null; code?: string | null };
  class?: { id: string; name?: string | null } | null;
  term?: { id: string; name?: string | null } | null;
}

interface HistoryGroup {
  id: string;
  academicYear?: { id: string; name?: string | null } | null;
  term?: { id: string; name?: string | null } | null;
  class?: { id: string; name?: string | null } | null;
  totalStudents: number;
  published: number;
  generated: number;
  draft: number;
  locked: number;
  lastPublishedAt: string | null;
}

function fullName(student?: SubjectResultRow['student']) {
  if (!student) return 'Student';
  return [student.firstName, student.lastName].filter(Boolean).join(' ') || 'Student';
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function ResultsCommandCenterPage() {
  const { activeSchoolId } = useAuth();
  const router = useRouter();

  const [years, setYears] = useState<NamedRef[]>([]);
  const [terms, setTerms] = useState<TermRef[]>([]);
  const [classes, setClasses] = useState<NamedRef[]>([]);
  const [referenceLoading, setReferenceLoading] = useState(true);
  const [referenceError, setReferenceError] = useState('');

  const [academicYearId, setAcademicYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [classId, setClassId] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [rows, setRows] = useState<SubjectResultRow[]>([]);
  const [history, setHistory] = useState<HistoryGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);

  const [confirmAction, setConfirmAction] = useState<'calculate' | 'publish' | null>(null);
  const [processing, setProcessing] = useState(false);

  const loadReference = useCallback(async () => {
    setReferenceLoading(true);
    setReferenceError('');
    try {
      const [yearData, classData] = await Promise.all([
        apiFetch('/academic-years'),
        apiFetch('/classes'),
      ]);
      const yearList: any[] = Array.isArray(yearData) ? yearData : [];
      const classList: any[] = Array.isArray(classData) ? classData : [];
      setYears(yearList.map((year) => ({ id: year.id, name: year.name })));
      setClasses(classList.map((item) => ({ id: item.id, name: item.name })));
      setAcademicYearId((current) => {
        if (current) return current;
        const preferred = yearList.find((year) => year.isCurrent) || yearList[0];
        return preferred?.id || '';
      });
    } catch (err) {
      setReferenceError(ApiError.getStandardErrorMessage(err));
    } finally {
      setReferenceLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadReference();
  }, [activeSchoolId, loadReference]);

  useEffect(() => {
    if (!activeSchoolId || !academicYearId) {
      setTerms([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/academic-terms/by-year/${academicYearId}`)
      .then((data: any) => {
        if (cancelled) return;
        const list: any[] = Array.isArray(data) ? data : [];
        setTerms(list.map((term) => ({ id: term.id, name: term.name, status: term.status })));
        setTermId((current) => {
          if (current) return current;
          const active = list.find((term) => term.status === 'ACTIVE') || list[0];
          return active?.id || ANNUAL;
        });
      })
      .catch(() => {
        if (cancelled) return;
        setTerms([]);
        setTermId(ANNUAL);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, academicYearId]);

  const loadResults = useCallback(async () => {
    if (!academicYearId || !termId) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ academicYearId });
      params.set('termId', termId === ANNUAL ? '' : termId);
      if (classId) params.set('classId', classId);
      if (search.trim()) params.set('search', search.trim());
      const [resultData, historyData] = await Promise.all([
        apiFetch(`/results/subject-results?${params.toString()}`),
        apiFetch(`/results/history?academicYearId=${academicYearId}`).catch(() => []),
      ]);
      const list: any[] = Array.isArray(resultData) ? resultData : [];
      setRows(list as SubjectResultRow[]);
      setHistory(Array.isArray(historyData) ? historyData : []);
    } catch (err) {
      setRows([]);
      setHistory([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [academicYearId, termId, classId, search]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadResults();
  }, [activeSchoolId, loadResults]);

  useEffect(() => {
    setPage(1);
  }, [academicYearId, termId, classId, search, statusFilter]);

  const visibleRows = useMemo(() => {
    const scoped = rows.filter((row) => {
      if (termId === ANNUAL) return !row.termId;
      return true;
    });
    return statusFilter ? scoped.filter((row) => row.status === statusFilter) : scoped;
  }, [rows, termId, statusFilter]);

  const pagedRows = useMemo(
    () => visibleRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visibleRows, page],
  );

  const summary = useMemo(() => {
    const students = new Set(visibleRows.map((row) => row.studentId));
    const published = visibleRows.filter((row) => row.status === 'PUBLISHED').length;
    const locked = visibleRows.filter((row) => row.status === 'LOCKED').length;
    return {
      students: students.size,
      rows: visibleRows.length,
      published,
      awaiting: visibleRows.length - published - locked,
    };
  }, [visibleRows]);

  const scopeReady = Boolean(academicYearId && termId);
  const scopeLabel = useMemo(() => {
    const year = years.find((item) => item.id === academicYearId)?.name || 'academic year';
    const term = termId === ANNUAL ? 'annual results' : terms.find((item) => item.id === termId)?.name || 'term';
    const klass = classId ? classes.find((item) => item.id === classId)?.name || 'class' : 'All classes';
    return `${klass} · ${term} · ${year}`;
  }, [years, terms, classes, academicYearId, termId, classId]);

  const activeFilters = [classId, search.trim(), statusFilter].filter(Boolean).length;

  async function runAction(action: 'calculate' | 'publish') {
    if (!scopeReady) return;
    setProcessing(true);
    try {
      const response: any = await apiFetch(action === 'calculate' ? '/results/calculate' : '/results/publish', {
        method: 'POST',
        body: JSON.stringify({
          classId: classId || null,
          academicYearId,
          termId: termId === ANNUAL ? null : termId,
        }),
      });
      const nothingHappened =
        (action === 'publish' && Number(response?.published ?? 0) === 0) ||
        (action === 'calculate' && Number(response?.subjectResults ?? 0) === 0);
      showFeedback(
        nothingHappened ? 'WARNING' : 'SUCCESS',
        response?.message || (action === 'calculate' ? 'Results calculated' : 'Results published'),
      );
      setConfirmAction(null);
      await loadResults();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Results"
        description="Calculate class results from published assessments, review every subject score and publish them to students and guardians."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadResults()}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push('/dashboard/results/corrections')}
              leftIcon={<History className="h-4 w-4" />}
            >
              Corrections
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => router.push('/dashboard/report-cards/generate')}
              leftIcon={<FileText className="h-4 w-4" />}
            >
              Report cards
            </Button>
          </>
        }
      />

      {referenceError ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Academic setup could not be loaded"
            description={referenceError}
            action={
              <Button variant="outline" size="sm" onClick={() => void loadReference()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Result processing</CardTitle>
            <CardDescription>
              Choose an academic year and term. Leave Class as All classes to calculate or publish across the school,
              or select one class to narrow the scope.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <FilterBar
              activeCount={activeFilters}
              onReset={() => {
                setClassId('');
                setSearch('');
                setStatusFilter('');
              }}
            >
              <div className="w-full sm:w-56">
                <Select
                  label="Academic year"
                  value={academicYearId}
                  loading={referenceLoading}
                  onChange={(event) => {
                    setAcademicYearId(event.target.value);
                    setTermId('');
                  }}
                  options={years.map((year) => ({ value: year.id, label: year.name }))}
                  placeholder="Select a year"
                />
              </div>
              <div className="w-full sm:w-56">
                <Select
                  label="Term"
                  value={termId}
                  onChange={(event) => setTermId(event.target.value)}
                  options={[
                    ...terms.map((term) => ({ value: term.id, label: term.name })),
                    { value: ANNUAL, label: 'Annual (no term)' },
                  ]}
                  placeholder="Select a term"
                />
              </div>
              <div className="w-full sm:w-56">
                <Select
                  label="Class"
                  value={classId}
                  loading={referenceLoading}
                  onChange={(event) => setClassId(event.target.value)}
                  options={classes.map((item) => ({ value: item.id, label: item.name }))}
                  placeholder="All classes (optional)"
                />
              </div>
              <div className="w-full sm:w-56">
                <Select
                  label="Status"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  options={[
                    { value: '', label: 'All statuses' },
                    { value: 'DRAFT', label: 'Draft' },
                    { value: 'CALCULATED', label: 'Calculated' },
                    { value: 'UNDER_REVIEW', label: 'Under review' },
                    { value: 'APPROVED', label: 'Approved' },
                    { value: 'PUBLISHED', label: 'Published' },
                    { value: 'LOCKED', label: 'Locked' },
                    { value: 'WITHDRAWN', label: 'Withdrawn' },
                  ]}
                />
              </div>
              <div className="w-full sm:w-64">
                <SearchField
                  value={search}
                  onValueChange={setSearch}
                  placeholder="Search student or number"
                />
              </div>
            </FilterBar>

            {!scopeReady ? (
              <Alert type="info" compact>
                Select an academic year and term to calculate or publish results.
              </Alert>
            ) : rows.length === 0 ? (
              <Alert type="info" compact>
                No calculated subject results found for <strong>{scopeLabel}</strong>. Click <strong>Calculate results</strong> below to compute subject grades and overall GPA from published assessment scores.
              </Alert>
            ) : (
              <Alert type="warning" compact>
                Calculating rewrites stored scores for <strong>{scopeLabel}</strong> and resets draft results. Once ready, click <strong>Publish results</strong> to release them to students and guardians.
              </Alert>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                disabled={!scopeReady}
                isLoading={processing && confirmAction === 'calculate'}
                leftIcon={<Calculator className="h-4 w-4" />}
                onClick={() => setConfirmAction('calculate')}
              >
                Calculate results
              </Button>
              <Button
                variant="primary"
                disabled={!scopeReady || summary.awaiting === 0}
                isLoading={processing && confirmAction === 'publish'}
                leftIcon={<UploadCloud className="h-4 w-4" />}
                onClick={() => setConfirmAction('publish')}
              >
                Publish results
              </Button>
              {scopeReady ? (
                <span className="text-xs text-muted-foreground">
                  {summary.awaiting === 0
                    ? 'No results are awaiting publication. Calculate results first.'
                    : `Scope: ${scopeLabel}`}
                </span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <p className="text-overline">Students</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{summary.students}</p>
          <p className="mt-1 text-xs text-muted-foreground">With subject results in this scope</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Subject results</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{summary.rows}</p>
          <p className="mt-1 text-xs text-muted-foreground">Rows returned by the API</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Awaiting publication</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{summary.awaiting}</p>
          <p className="mt-1 text-xs text-muted-foreground">Not published or locked</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Published</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{summary.published}</p>
          <p className="mt-1 text-xs text-muted-foreground">Visible to students and guardians</p>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <h2 className="text-base font-semibold text-foreground">Result review</h2>
          <p className="text-xs text-muted-foreground">
            Every subject result returned for the selected period, with the status stored by the school.
          </p>
        </div>
        {loading ? (
          <div className="p-4 sm:p-6">
            <SkeletonTable rows={6} />
          </div>
        ) : error ? (
          <div className="p-4 sm:p-6">
            <ErrorState
              title="Results could not be loaded"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void loadResults()}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead align="right">Score</TableHead>
                    <TableHead>Grade</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Published</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedRows.length === 0 ? (
                    <TableEmptyRow colSpan={7}>
                      <EmptyState
                        title="No subject results for this scope"
                        description="Calculate results for a class, or widen the filters above."
                      />
                    </TableEmptyRow>
                  ) : (
                    pagedRows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="font-medium text-foreground">
                          {fullName(row.student)}
                          {row.student?.studentNumber ? (
                            <span className="block text-xs text-muted-foreground">{row.student.studentNumber}</span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {row.subject?.name || 'Subject'}
                          {row.subject?.code ? (
                            <span className="ml-1 text-xs text-muted-foreground">({row.subject.code})</span>
                          ) : null}
                        </TableCell>
                        <TableCell>{row.class?.name || '—'}</TableCell>
                        <TableCell align="right">{Number(row.percentage ?? 0).toFixed(1)}%</TableCell>
                        <TableCell>
                          <Badge variant="secondary">{row.grade}</Badge>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={row.status} />
                        </TableCell>
                        <TableCell className="text-muted-foreground">{formatDateTime(row.publishedAt)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            {visibleRows.length > 0 ? (
              <div className="border-t border-border px-4 py-3">
                <Pagination
                  page={page}
                  pageSize={PAGE_SIZE}
                  total={visibleRows.length}
                  onPageChange={setPage}
                />
              </div>
            ) : null}
          </>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-base font-semibold text-foreground">Report card batches</h2>
            <p className="text-xs text-muted-foreground">Grouped from the report cards stored for this academic year.</p>
          </div>
          <Button variant="link" size="sm" onClick={() => router.push('/dashboard/results/history')}>
            Full history
          </Button>
        </div>
        {loading ? (
          <div className="p-4 sm:p-6">
            <SkeletonTable rows={4} />
          </div>
        ) : history.length === 0 ? (
          <EmptyState
            title="No report cards yet"
            description="Generate report cards for a class to see its publication status here."
          />
        ) : (
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead>Term</TableHead>
                  <TableHead>Academic year</TableHead>
                  <TableHead align="right">Cards</TableHead>
                  <TableHead align="right">Published</TableHead>
                  <TableHead align="right">Generated</TableHead>
                  <TableHead align="right">Locked</TableHead>
                  <TableHead>Last published</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.slice(0, 8).map((group) => (
                  <TableRow key={group.id}>
                    <TableCell className="font-medium text-foreground">{group.class?.name || '—'}</TableCell>
                    <TableCell>{group.term?.name || 'Annual'}</TableCell>
                    <TableCell>{group.academicYear?.name || '—'}</TableCell>
                    <TableCell align="right">{group.totalStudents}</TableCell>
                    <TableCell align="right">{group.published}</TableCell>
                    <TableCell align="right">{group.generated}</TableCell>
                    <TableCell align="right">{group.locked}</TableCell>
                    <TableCell className="text-muted-foreground">{formatDateTime(group.lastPublishedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      <ConfirmDialog
        isOpen={confirmAction !== null}
        onClose={() => (processing ? undefined : setConfirmAction(null))}
        onConfirm={() => confirmAction && void runAction(confirmAction)}
        title={confirmAction === 'publish' ? 'Publish results' : 'Calculate results'}
        description={
          confirmAction === 'publish'
            ? `Publishing makes ${scopeLabel} visible to students and guardians. Only results that are not already published or locked are changed.`
            : `Calculating rewrites the stored scores for ${scopeLabel} from published assessments and re-ranks the class. Published results in this scope return to the calculated state until you publish again.`
        }
        confirmLabel={confirmAction === 'publish' ? 'Publish results' : 'Calculate results'}
        isLoading={processing}
      />
    </div>
  );
}
