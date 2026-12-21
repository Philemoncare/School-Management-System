'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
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
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import { Textarea } from '@/components/ui/textarea';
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
import {
  Activity,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  History,
  RefreshCw,
  Send,
  Undo2,
  UploadCloud,
  AlertTriangle,
  XCircle,
} from 'lucide-react';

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
  classification?: string | null;
  isIncomplete?: boolean;
  credits?: number | null;
  status: string;
  calculatedAt: string | null;
  publishedAt: string | null;
  returnedReason?: string | null;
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

interface CompletionAssessment {
  assessmentId: string;
  assessmentName: string;
  assessmentCode: string | null;
  subjectId: string;
  category: string;
  categoryName: string;
  status: string;
  totalMarks: number | null;
  componentCount: number;
  expectedEntries: number;
  enteredCount: number;
  absentCount: number;
  excusedCount: number;
  exemptedCount: number;
  notEnteredCount: number;
  completionPercent: number;
  studentsWithMarks: number;
  studentsMissingMarks: number;
  isComplete: boolean;
}

interface CompletionSubject {
  subjectId: string;
  assessmentCount: number;
  allAssessmentsComplete: boolean;
  resultsCount: number;
  expectedResults: number;
  allResultsCalculated: boolean;
  allResultsApproved: boolean;
  incompleteCount: number;
}

interface CompletionSummary {
  allAssessmentsComplete: boolean;
  allStudentsHaveResults: boolean;
  noIncompleteResults: boolean;
  canCalculate: boolean;
  canSubmit: boolean;
  canApprove: boolean;
  canPublish: boolean;
}

interface CompletionData {
  classId: string;
  academicYearId: string;
  termId: string | null;
  studentCount: number;
  subjectCount: number;
  assessmentCount: number;
  assessments: CompletionAssessment[];
  perSubject: CompletionSubject[];
  subjectResultStatus: Record<string, number>;
  overallResultStatus: Record<string, number>;
  studentsWithoutResults: number;
  incompleteResults: number;
  summary: CompletionSummary;
}

interface SubjectRef {
  id: string;
  name: string;
}

function fullName(student?: SubjectResultRow['student']) {
  if (!student) return 'Student';
  return [student.firstName, student.lastName].filter(Boolean).join(' ') || 'Student';
}

function formatDateTime(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

type ResultAction = 'calculate' | 'submit' | 'review' | 'approve' | 'publish' | 'void';

const ACTION_ENDPOINTS: Record<ResultAction, string> = {
  calculate: '/results/calculate',
  submit: '/results/workflow/submit',
  review: '/results/workflow/review',
  approve: '/results/workflow/approve',
  publish: '/results/publish',
  void: '/results/void',
};

export default function ResultsCommandCenterPage() {
  const { user, activeSchoolId } = useAuth();
  const router = useRouter();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'PRINCIPAL'].includes(role),
  );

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

  const [confirmAction, setConfirmAction] = useState<ResultAction | null>(null);
  const [processing, setProcessing] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const [completion, setCompletion] = useState<CompletionData | null>(null);
  const [completionLoading, setCompletionLoading] = useState(false);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [subjects, setSubjects] = useState<SubjectRef[]>([]);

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

  const loadCompletion = useCallback(async () => {
    if (!academicYearId || !termId || !classId) {
      setCompletion(null);
      return;
    }
    setCompletionLoading(true);
    try {
      const termParam = termId === ANNUAL ? '' : termId;
      const params = new URLSearchParams({ classId, academicYearId });
      if (termParam) params.set('termId', termParam);
      const data: any = await apiFetch(`/results/completion?${params.toString()}`);
      setCompletion(data as CompletionData);
    } catch {
      setCompletion(null);
    } finally {
      setCompletionLoading(false);
    }
  }, [academicYearId, termId, classId]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadCompletion();
  }, [activeSchoolId, loadCompletion]);

  useEffect(() => {
    if (!completion) {
      setSubjects([]);
      return;
    }
    const seen = new Map<string, string>();
    for (const a of completion.assessments) {
      if (!seen.has(a.subjectId)) {
        seen.set(a.subjectId, a.categoryName || a.subjectId);
      }
    }
    setSubjects([...seen.entries()].map(([id, name]) => ({ id, name })));
  }, [completion]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadResults();
  }, [activeSchoolId, loadResults]);

  useEffect(() => {
    setPage(1);
  }, [academicYearId, termId, classId, search, statusFilter]);

  const scopedRows = useMemo(
    () =>
      rows.filter((row) => {
        if (termId === ANNUAL) return !row.termId;
        return true;
      }),
    [rows, termId],
  );

  const visibleRows = useMemo(
    () => (statusFilter ? scopedRows.filter((row) => row.status === statusFilter) : scopedRows),
    [scopedRows, statusFilter],
  );

  const pagedRows = useMemo(
    () => visibleRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visibleRows, page],
  );

  const summary = useMemo(() => {
    const students = new Set(scopedRows.map((row) => row.studentId));
    const count = (statuses: string[]) =>
      scopedRows.filter((row) => statuses.includes(row.status)).length;
    return {
      students: students.size,
      rows: scopedRows.length,
      calculated: count(['DRAFT', 'CALCULATED']),
      submitted: count(['SUBMITTED']),
      underReview: count(['UNDER_REVIEW']),
      approved: count(['APPROVED']),
      published: count(['PUBLISHED', 'LOCKED']),
      incomplete: scopedRows.filter((row) => row.isIncomplete).length,
    };
  }, [scopedRows]);

  const scopeReady = Boolean(academicYearId && termId);
  const scopeLabel = useMemo(() => {
    const year = years.find((item) => item.id === academicYearId)?.name || 'academic year';
    const term = termId === ANNUAL ? 'annual results' : terms.find((item) => item.id === termId)?.name || 'term';
    const klass = classId ? classes.find((item) => item.id === classId)?.name || 'class' : 'All classes';
    return `${klass} · ${term} · ${year}`;
  }, [years, terms, classes, academicYearId, termId, classId]);

  const activeFilters = [classId, search.trim(), statusFilter].filter(Boolean).length;

  async function runAction(action: ResultAction) {
    if (!scopeReady) return;
    setProcessing(true);
    try {
      const response: any = await apiFetch(ACTION_ENDPOINTS[action], {
        method: 'POST',
        body: JSON.stringify({
          classId: classId || null,
          academicYearId,
          termId: termId === ANNUAL ? null : termId,
        }),
      });
      const affected =
        action === 'publish'
          ? Number(response?.published ?? 0)
          : action === 'void'
            ? Number(response?.voided ?? 0)
            : action === 'calculate'
              ? Number(response?.subjectResults ?? 0)
              : Number(response?.subjectResults ?? 0) + Number(response?.overallResults ?? 0);
      showFeedback(
        affected === 0 ? 'WARNING' : 'SUCCESS',
        response?.message || 'Result action completed',
      );
      setConfirmAction(null);
      await Promise.all([loadResults(), loadCompletion()]);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  }

  async function returnResults() {
    if (!scopeReady || rejecting) return;
    if (rejectReason.trim().length < 3) {
      showFeedback('ERROR', 'Enter a return reason of at least 3 characters.');
      return;
    }
    setRejecting(true);
    try {
      const response: any = await apiFetch('/results/workflow/reject', {
        method: 'POST',
        body: JSON.stringify({
          classId: classId || null,
          academicYearId,
          termId: termId === ANNUAL ? null : termId,
          reason: rejectReason.trim(),
        }),
      });
      showFeedback('SUCCESS', response?.message || 'Results returned for correction.');
      setRejectOpen(false);
      setRejectReason('');
      await loadResults();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setRejecting(false);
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
              variant="outline"
              size="sm"
              onClick={() => router.push('/dashboard/results/import')}
              leftIcon={<UploadCloud className="h-4 w-4" />}
            >
              Import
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
                    { value: 'SUBMITTED', label: 'Submitted' },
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
                Select an academic year and term to calculate, review or publish results.
              </Alert>
            ) : rows.length === 0 ? (
              <Alert type="info" compact>
                No calculated subject results found for <strong>{scopeLabel}</strong>. Click <strong>Calculate results</strong> below to compute subject grades from published assessment scores using the effective grading policy.
              </Alert>
            ) : (
              <Alert type={summary.incomplete > 0 ? 'warning' : 'info'} compact>
                Workflow: Calculated → Submitted → Under review → Approved → Published. Calculating
                recalculates drafts for <strong>{scopeLabel}</strong>; published results keep their
                stored snapshots unless an authorised correction is approved. Only approved, complete
                results can be published.
                {summary.incomplete > 0
                  ? ` ${summary.incomplete} result${summary.incomplete === 1 ? '' : 's'} in this scope are incomplete (missing marks) and cannot be approved or published.`
                  : ''}
              </Alert>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {canManage && (
                <>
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
                    variant="outline"
                    disabled={!scopeReady || summary.calculated === 0}
                    isLoading={processing && confirmAction === 'submit'}
                    leftIcon={<Send className="h-4 w-4" />}
                    onClick={() => setConfirmAction('submit')}
                  >
                    Submit for review
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!scopeReady || summary.submitted === 0}
                    isLoading={processing && confirmAction === 'review'}
                    leftIcon={<ClipboardCheck className="h-4 w-4" />}
                    onClick={() => setConfirmAction('review')}
                  >
                    Start review
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!scopeReady || summary.underReview === 0}
                    isLoading={processing && confirmAction === 'approve'}
                    leftIcon={<CheckCircle2 className="h-4 w-4" />}
                    onClick={() => setConfirmAction('approve')}
                  >
                    Approve results
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!scopeReady || summary.submitted + summary.underReview === 0}
                    leftIcon={<Undo2 className="h-4 w-4" />}
                    onClick={() => setRejectOpen(true)}
                  >
                    Return with reason
                  </Button>
                  <Button
                    variant="primary"
                    disabled={!scopeReady || summary.approved === 0}
                    isLoading={processing && confirmAction === 'publish'}
                    leftIcon={<UploadCloud className="h-4 w-4" />}
                    onClick={() => setConfirmAction('publish')}
                  >
                    Publish results
                  </Button>
                  <Button
                    variant="danger"
                    disabled={!scopeReady}
                    isLoading={processing && confirmAction === 'void'}
                    leftIcon={<XCircle className="h-4 w-4" />}
                    onClick={() => setConfirmAction('void')}
                  >
                    Void results
                  </Button>
                </>
              )}
              {!canManage && scopeReady ? (
                <span className="text-xs text-muted-foreground">
                  Result workflow actions are available to school administrators, principals and academic coordinators.
                </span>
              ) : null}
            </div>
            {canManage && scopeReady ? (
              <p className="text-xs text-muted-foreground">
                {summary.approved === 0
                  ? `Scope: ${scopeLabel} · ${summary.calculated} calculated, ${summary.submitted} submitted, ${summary.underReview} under review, ${summary.approved} approved.`
                  : `Scope: ${scopeLabel} · ${summary.approved} approved result${summary.approved === 1 ? '' : 's'} ready to publish.`}
              </p>
            ) : null}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
        <Card className="p-4">
          <p className="text-overline">Students</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{summary.students}</p>
          <p className="mt-1 text-xs text-muted-foreground">With results in this scope</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Subject results</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{summary.rows}</p>
          <p className="mt-1 text-xs text-muted-foreground">Rows returned by the API</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Calculated</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{summary.calculated}</p>
          <p className="mt-1 text-xs text-muted-foreground">Ready to submit for review</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">In review</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">
            {summary.submitted + summary.underReview}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {summary.submitted} submitted · {summary.underReview} under review
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Approved</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{summary.approved}</p>
          <p className="mt-1 text-xs text-muted-foreground">Ready to publish</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Published</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{summary.published}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {summary.incomplete > 0 ? `${summary.incomplete} incomplete` : 'Visible to students'}
          </p>
        </Card>
      </div>

      {scopeReady && classId ? (
        <Card className="overflow-hidden">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 border-b border-border px-4 py-3 text-left sm:px-5"
            onClick={() => setCompletionOpen((prev) => !prev)}
          >
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <Activity className="h-4 w-4 text-muted-foreground" />
                Assessment completion
              </h2>
              <p className="text-xs text-muted-foreground">
                Mark entry progress and workflow readiness for the selected class.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {completion && (
                <div className="flex items-center gap-1.5">
                  {completion.summary.allAssessmentsComplete ? (
                    <Badge variant="success">All marks entered</Badge>
                  ) : (
                    <Badge variant="warning">Marks pending</Badge>
                  )}
                </div>
              )}
              <span className="text-xs text-muted-foreground">{completionOpen ? 'Collapse' : 'Expand'}</span>
            </div>
          </button>

          {completionOpen && (
            <div className="space-y-4 p-4 sm:p-5">
              {completionLoading ? (
                <div className="space-y-3">
                  <div className="h-4 w-48 animate-pulse rounded bg-muted" />
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="h-16 animate-pulse rounded bg-muted" />
                    ))}
                  </div>
                </div>
              ) : !completion ? (
                <Alert type="info" compact>
                  Select a specific class to see assessment completion and workflow readiness.
                </Alert>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-overline">Students</p>
                      <p className="mt-1 text-xl font-semibold">{completion.studentCount}</p>
                    </div>
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-overline">Assessments</p>
                      <p className="mt-1 text-xl font-semibold">{completion.assessmentCount}</p>
                    </div>
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-overline">Incomplete results</p>
                      <p className="mt-1 text-xl font-semibold">{completion.incompleteResults}</p>
                    </div>
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-overline">Missing results</p>
                      <p className="mt-1 text-xl font-semibold">{completion.studentsWithoutResults}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Badge variant={completion.summary.canCalculate ? 'success' : 'secondary'}>
                      {completion.summary.canCalculate ? 'Ready to calculate' : 'Cannot calculate'}
                    </Badge>
                    <Badge variant={completion.summary.canSubmit ? 'success' : 'secondary'}>
                      {completion.summary.canSubmit ? 'Ready to submit' : 'Cannot submit'}
                    </Badge>
                    <Badge variant={completion.summary.canApprove ? 'success' : 'secondary'}>
                      {completion.summary.canApprove ? 'Ready to approve' : 'Cannot approve'}
                    </Badge>
                    <Badge variant={completion.summary.canPublish ? 'success' : 'secondary'}>
                      {completion.summary.canPublish ? 'Ready to publish' : 'Cannot publish'}
                    </Badge>
                  </div>

                  {!completion.summary.allAssessmentsComplete && (
                    <Alert type="warning" compact>
                      <AlertTriangle className="mr-1.5 h-4 w-4" />
                      Some assessments still have missing marks. Complete mark entry before calculating results.
                    </Alert>
                  )}

                  <div>
                    <h3 className="mb-2 text-sm font-medium text-foreground">Assessment progress</h3>
                    <div className="space-y-2">
                      {completion.assessments.map((assessment) => (
                        <div key={assessment.assessmentId} className="rounded-lg border border-border p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground">
                                {assessment.assessmentName}
                                {assessment.assessmentCode ? (
                                  <span className="ml-1 text-xs text-muted-foreground">({assessment.assessmentCode})</span>
                                ) : null}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {assessment.categoryName || assessment.category} · {assessment.componentCount} component{assessment.componentCount === 1 ? '' : 's'}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              {assessment.isComplete ? (
                                <Badge variant="success">Complete</Badge>
                              ) : (
                                <Badge variant="warning">{assessment.completionPercent}%</Badge>
                              )}
                            </div>
                          </div>
                          <div className="mt-2">
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className={`h-full rounded-full transition-all ${assessment.isComplete ? 'bg-green-500' : 'bg-amber-500'}`}
                                style={{ width: `${assessment.completionPercent}%` }}
                              />
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                              <span>{assessment.enteredCount}/{assessment.expectedEntries} entered</span>
                              {assessment.absentCount > 0 && <span>{assessment.absentCount} absent</span>}
                              {assessment.excusedCount > 0 && <span>{assessment.excusedCount} excused</span>}
                              {assessment.exemptedCount > 0 && <span>{assessment.exemptedCount} exempted</span>}
                              {assessment.notEnteredCount > 0 && <span>{assessment.notEnteredCount} not entered</span>}
                            </div>
                          </div>
                        </div>
                      ))}
                      {completion.assessments.length === 0 && (
                        <p className="text-sm text-muted-foreground">No assessments defined for this class and period.</p>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </Card>
      ) : null}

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
                        <TableCell>{row.class?.name || '-'}</TableCell>
                        <TableCell align="right">{Number(row.percentage ?? 0).toFixed(1)}%</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="secondary">{row.grade}</Badge>
                            {row.gradePoint != null && (
                              <span className="text-[11px] text-muted-foreground">
                                {Number(row.gradePoint).toFixed(2)} pts
                              </span>
                            )}
                          </div>
                          {row.classification ? (
                            <span className="mt-0.5 block text-[11px] text-muted-foreground">
                              {row.classification}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={row.status} />
                            {row.isIncomplete && (
                              <Badge variant="warning">Incomplete</Badge>
                            )}
                          </div>
                          {row.returnedReason ? (
                            <span
                              className="mt-1 block max-w-[220px] truncate text-[11px] text-muted-foreground"
                              title={row.returnedReason}
                            >
                              Returned: {row.returnedReason}
                            </span>
                          ) : null}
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
                    <TableCell className="font-medium text-foreground">{group.class?.name || '-'}</TableCell>
                    <TableCell>{group.term?.name || 'Annual'}</TableCell>
                    <TableCell>{group.academicYear?.name || '-'}</TableCell>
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
        title={CONFIRM_COPY[confirmAction ?? 'calculate'].title}
        description={CONFIRM_COPY[confirmAction ?? 'calculate'].description(scopeLabel)}
        confirmLabel={CONFIRM_COPY[confirmAction ?? 'calculate'].confirmLabel}
        isLoading={processing}
      />

      <Modal
        isOpen={rejectOpen}
        onClose={() => (rejecting ? undefined : setRejectOpen(false))}
        title="Return results with a reason"
        description={`Submitted and under-review results for ${scopeLabel} return to Calculated so staff can correct them.`}
        size="md"
        footerActions={
          <>
            <Button
              variant="outline"
              onClick={() => setRejectOpen(false)}
              disabled={rejecting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={rejecting}
              onClick={() => void returnResults()}
              leftIcon={<Undo2 className="h-4 w-4" />}
            >
              Return results
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Alert type="info" compact>
            The reason is stored in the audit trail and shown to staff as the returned reason.
            Published results are not changed.
          </Alert>
          <Textarea
            label="Reason for returning"
            required
            rows={3}
            placeholder="e.g. Mathematics CA scores for JHS 2B are missing; please verify and resubmit."
            value={rejectReason}
            onChange={(event) => setRejectReason(event.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}

const CONFIRM_COPY: Record<
  ResultAction,
  { title: string; description: (scope: string) => string; confirmLabel: string }
> = {
  calculate: {
    title: 'Calculate results',
    description: (scope) =>
      `Recalculate draft results for ${scope} from published assessments using the school's effective grading policy. Approved, published and other protected results are left unchanged.`,
    confirmLabel: 'Calculate results',
  },
  submit: {
    title: 'Submit results for review',
    description: (scope) =>
      `Move calculated results for ${scope} to Submitted. Staff can no longer edit them until a reviewer returns them with a reason.`,
    confirmLabel: 'Submit for review',
  },
  review: {
    title: 'Start review',
    description: (scope) =>
      `Move submitted results for ${scope} to Under review so approvers can check them against the source scores.`,
    confirmLabel: 'Start review',
  },
  approve: {
    title: 'Approve results',
    description: (scope) =>
      `Approve under-review, complete results for ${scope}. Incomplete results with missing marks are blocked and remain unapproved.`,
    confirmLabel: 'Approve results',
  },
  publish: {
    title: 'Publish results',
    description: (scope) =>
      `Publish approved, complete results for ${scope} so students and guardians can see them. Unapproved or incomplete results are not published.`,
    confirmLabel: 'Publish results',
  },
  void: {
    title: 'Void results',
    description: (scope) =>
      `Withdraw all results for ${scope} by marking them as Withdrawn. Voided results are hidden from students and parents. Locked results are protected and will not be affected.`,
    confirmLabel: 'Void results',
  },
};
