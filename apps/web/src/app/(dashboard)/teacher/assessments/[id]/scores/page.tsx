'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { humanizeStatus } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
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
import {
  ArrowLeft,
  RefreshCw,
  Save,
  Send,
  Users,
} from 'lucide-react';

const PAGE_SIZE = 25;
const NOT_PROVIDED = '\u2014';

const EDITABLE_STATUSES = ['DRAFT', 'SCHEDULED', 'OPEN', 'SUBMISSION_OPEN'];
const SCORE_STATUSES = ['NOT_ENTERED', 'SUBMITTED', 'ABSENT', 'EXCUSED', 'EXEMPTED'];

interface Student {
  id: string;
  firstName: string;
  lastName: string;
  studentNumber?: string | null;
}

interface Row {
  studentId: string;
  student: Student;
  rawScore: string;
  status: string;
  remarks: string;
  saved: boolean;
}

interface AssessmentInfo {
  id: string;
  name: string;
  code: string;
  status: string;
  totalMarks: number;
  weight: number;
  assessmentType?: { name: string } | null;
  class?: { name: string } | null;
  section?: { name: string } | null;
  subject?: { name: string } | null;
  academicYear?: { name: string } | null;
  term?: { name: string } | null;
}

export default function TeacherScoreEntryPage() {
  const params = useParams();
  const rawId = params?.id;
  const assessmentId = Array.isArray(rawId) ? rawId[0] : rawId;

  const [assessment, setAssessment] = useState<AssessmentInfo | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [changedIds, setChangedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pendingSubmit, setPendingSubmit] = useState(false);

  const load = useCallback(async () => {
    if (!assessmentId) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch(`/assessments/${assessmentId}/scores`);
      setAssessment(data?.assessment ?? null);
      const saved = new Map<string, any>(
        (data?.scores ?? []).map((score: any) => [score.studentId, score]),
      );
      const seen = new Set<string>();
      const list: Row[] = [];
      for (const entry of data?.students ?? []) {
        const student = entry?.student;
        if (!student?.id || seen.has(student.id)) continue;
        seen.add(student.id);
        const score = saved.get(student.id);
        list.push({
          studentId: student.id,
          student,
          rawScore: score?.rawScore == null ? '' : String(score.rawScore),
          status: score?.status ?? 'NOT_ENTERED',
          remarks: score?.remarks ?? '',
          saved: Boolean(score),
        });
      }
      setRows(list);
      setChangedIds([]);
    } catch (err) {
      setAssessment(null);
      setRows([]);
      setChangedIds([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [assessmentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalMarks = Number(assessment?.totalMarks ?? 0);
  const status = assessment?.status ?? '';
  const editable = EDITABLE_STATUSES.includes(status);
  const dirty = changedIds.length > 0;

  function updateRow(studentId: string, patch: Partial<Row>) {
    setRows((previous) =>
      previous.map((row) => (row.studentId === studentId ? { ...row, ...patch } : row)),
    );
    setChangedIds((previous) => (previous.includes(studentId) ? previous : [...previous, studentId]));
  }

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter && row.status !== statusFilter) return false;
      if (!needle) return true;
      return (
        `${row.student.firstName} ${row.student.lastName}`.toLowerCase().includes(needle) ||
        `${row.student.lastName} ${row.student.firstName}`.toLowerCase().includes(needle) ||
        (row.student.studentNumber ?? '').toLowerCase().includes(needle)
      );
    });
  }, [rows, search, statusFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visible, page],
  );

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const scoredRows = rows.filter((row) => row.rawScore !== '' && !Number.isNaN(Number(row.rawScore)));
  const recorded = rows.filter((row) => row.saved).length;
  const average = scoredRows.length
    ? scoredRows.reduce((sum, row) => sum + Number(row.rawScore), 0) / scoredRows.length
    : null;

  function validate(): string | null {
    for (const studentId of changedIds) {
      const row = rows.find((item) => item.studentId === studentId);
      if (!row || row.rawScore === '') continue;
      const value = Number(row.rawScore);
      const name = `${row.student.firstName} ${row.student.lastName}`;
      if (Number.isNaN(value)) return `Enter a valid score for ${name}.`;
      if (value < 0 || value > totalMarks) {
        return `The score for ${name} must be between 0 and ${totalMarks}.`;
      }
    }
    return null;
  }

  async function saveScores() {
    if (saving || !assessmentId) return;
    if (!editable) {
      showFeedback('ERROR', `Scores cannot be changed while this assessment is ${humanizeStatus(status).toLowerCase()}.`);
      return;
    }
    const problem = validate();
    if (problem) {
      showFeedback('ERROR', problem);
      return;
    }
    const payloadRows = changedIds
      .map((studentId) => rows.find((row) => row.studentId === studentId))
      .filter((row): row is Row => Boolean(row))
      .filter(
        (row) =>
          row.saved ||
          row.rawScore !== '' ||
          row.status !== 'NOT_ENTERED' ||
          row.remarks.trim() !== '',
      );

    if (payloadRows.length === 0) {
      showFeedback('INFO', 'There is nothing to save.');
      return;
    }

    setSaving(true);
    try {
      const scores = payloadRows.map((row) => ({
        studentId: row.studentId,
        rawScore: row.rawScore === '' ? undefined : Number(row.rawScore),
        status: row.status,
        remarks: row.remarks.trim() || null,
      }));
      const result = await apiFetch(`/assessments/${assessmentId}/bulk-mark`, {
        method: 'POST',
        body: JSON.stringify({ scores }),
      });
      const written = Array.isArray(result) ? result.length : scores.length;
      showFeedback('SUCCESS', `Saved ${written} score${written === 1 ? '' : 's'}.`);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function submitForReview() {
    if (!assessmentId || busy) return;
    if (dirty) {
      showFeedback('WARNING', 'Save the scores before submitting for review.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/assessments/${assessmentId}/submit`, { method: 'POST' });
      showFeedback('SUCCESS', 'Assessment submitted for admin review.');
      setPendingSubmit(false);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const activeFilters = (search ? 1 : 0) + (statusFilter ? 1 : 0);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={8} />
        </Card>
      </div>
    );
  }

  if (error || !assessment) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <Link
          href="/teacher/assessments"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to my assessments
        </Link>
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="This score sheet is not available"
            description={error || 'The assessment could not be found.'}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" onClick={() => void load()} leftIcon={<RefreshCw className="h-4 w-4" />}>
                  Try again
                </Button>
                <Link href="/teacher/assessments">
                  <Button>Back to assessments</Button>
                </Link>
              </div>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <Link
        href="/teacher/assessments"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to my assessments
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {assessment.name}
            </h1>
            <span
              className={`rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-wide ${
                assessment.status === 'PUBLISHED'
                  ? 'bg-success-100 text-success-700'
                  : assessment.status === 'DRAFT'
                    ? 'bg-warm-100 text-warm-600'
                    : 'bg-sage-100 text-forest-800'
              }`}
            >
              {String(assessment.status).replace(/_/g, ' ')}
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {assessment.class?.name ?? NOT_PROVIDED}
            {assessment.section?.name ? ` \u00b7 ${assessment.section.name}` : ''}
            {' '}\u00b7 {assessment.subject?.name ?? NOT_PROVIDED}
            {' '}\u00b7 {assessment.assessmentType?.name ?? 'Assessment'}
            {' '}\u00b7 Max {totalMarks} marks
            {assessment.term?.name ? ` \u00b7 ${assessment.term.name}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => (dirty ? showFeedback('WARNING', 'Save your changes first.') : void load())}
            disabled={saving}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Refresh
          </Button>
          {editable && (
            <Button
              size="sm"
              onClick={() => void saveScores()}
              isLoading={saving}
              disabled={rows.length === 0}
              leftIcon={<Save className="h-4 w-4" />}
            >
              Save scores
            </Button>
          )}
          {editable && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPendingSubmit(true)}
              disabled={busy}
              leftIcon={<Send className="h-4 w-4" />}
            >
              Submit for review
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-overline">Students</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{rows.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">Active enrollments</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Recorded</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{recorded}</p>
          <p className="mt-1 text-xs text-muted-foreground">Rows already saved</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Total marks</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{totalMarks}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Weight {Number(assessment.weight ?? 1).toFixed(2)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Average</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">
            {average == null ? NOT_PROVIDED : average.toFixed(1)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {average == null || totalMarks === 0
              ? 'No marks entered yet'
              : `${((average / totalMarks) * 100).toFixed(1)}% of the total`}
          </p>
        </Card>
      </div>

      {!editable && (
        <Alert type="warning" title={`Scores are read-only while this assessment is ${humanizeStatus(status).toLowerCase()}`}>
          Scores can only be entered while an assessment is a draft, scheduled, open or open for submission.
        </Alert>
      )}

      {dirty && (
        <Alert type="info" title="You have unsaved changes" compact>
          {changedIds.length} row{changedIds.length === 1 ? '' : 's'} changed. Saving applies to
          every change, including rows on other pages.
        </Alert>
      )}

      {rows.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No eligible students"
            description="No active enrollments match this assessment's class, section and academic year. Enroll students first, then return to enter scores."
          />
        </Card>
      ) : (
        <>
          <FilterBar
            activeCount={activeFilters}
            onReset={() => {
              setSearch('');
              setStatusFilter('');
            }}
          >
            <div className="w-full sm:w-72">
              <SearchField
                value={search}
                onValueChange={setSearch}
                placeholder="Search student name or number\u2026"
                aria-label="Search students on this score sheet"
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                label="Score status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                options={[
                  { value: '', label: 'All statuses' },
                  ...SCORE_STATUSES.map((value) => ({ value, label: humanizeStatus(value) })),
                ]}
              />
            </div>
          </FilterBar>

          <Card className="overflow-hidden">
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Score (0\u2013{totalMarks})</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Remarks</TableHead>
                    <TableHead align="right">State</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      <EmptyState
                        icon={<Users className="h-6 w-6" />}
                        title="No students on this page"
                        description="Clear the filters or go back to an earlier page."
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((row) => {
                      const changed = changedIds.includes(row.studentId);
                      const disabled = !editable;
                      return (
                        <TableRow key={row.studentId}>
                          <TableCell className="font-medium text-foreground">
                            {row.student.lastName}, {row.student.firstName}
                            <span className="block font-mono text-xs text-muted-foreground">
                              {row.student.studentNumber ?? NOT_PROVIDED}
                            </span>
                          </TableCell>
                          <TableCell>
                            <div className="w-32">
                              <Input
                                type="number"
                                min={0}
                                max={totalMarks}
                                step="0.5"
                                aria-label={`Score for ${row.student.firstName} ${row.student.lastName}`}
                                value={row.rawScore}
                                disabled={disabled}
                                placeholder={NOT_PROVIDED}
                                onChange={(event) =>
                                  updateRow(row.studentId, {
                                    rawScore: event.target.value,
                                    status:
                                      row.status === 'NOT_ENTERED'
                                        ? event.target.value === ''
                                          ? 'NOT_ENTERED'
                                          : 'SUBMITTED'
                                        : row.status,
                                  })
                                }
                              />
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="w-40">
                              <Select
                                aria-label={`Score status for ${row.student.firstName} ${row.student.lastName}`}
                                value={row.status}
                                disabled={disabled}
                                onChange={(event) =>
                                  updateRow(row.studentId, { status: event.target.value })
                                }
                                options={SCORE_STATUSES.map((value) => ({
                                  value,
                                  label: humanizeStatus(value),
                                }))}
                              />
                            </div>
                          </TableCell>
                          <TableCell>
                            <Input
                              aria-label={`Remarks for ${row.student.firstName} ${row.student.lastName}`}
                              placeholder="Optional remark"
                              value={row.remarks}
                              disabled={disabled}
                              onChange={(event) =>
                                updateRow(row.studentId, { remarks: event.target.value })
                              }
                            />
                          </TableCell>
                          <TableCell align="right" className="text-xs text-muted-foreground">
                            {changed ? 'Unsaved' : row.saved ? 'Saved' : NOT_PROVIDED}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {editable && (
              <div className="flex flex-col gap-2 border-t border-border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <p className="text-xs text-muted-foreground">
                  {dirty
                    ? `${changedIds.length} unsaved row${changedIds.length === 1 ? '' : 's'}.`
                    : 'All changes are saved.'}
                </p>
                <Button
                  size="sm"
                  onClick={() => void saveScores()}
                  isLoading={saving}
                  leftIcon={<Save className="h-4 w-4" />}
                >
                  Save scores
                </Button>
              </div>
            )}
          </Card>

          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={visible.length}
            onPageChange={setPage}
          />
        </>
      )}

      {pendingSubmit && (
        <ConfirmDialog
          isOpen
          onClose={() => setPendingSubmit(false)}
          onConfirm={() => void submitForReview()}
          title="Submit this assessment for review?"
          description="The scores move to review and can no longer be edited here. Make sure all scores are saved before submitting."
          confirmLabel="Submit for review"
          isLoading={busy}
        />
      )}
    </div>
  );
}
