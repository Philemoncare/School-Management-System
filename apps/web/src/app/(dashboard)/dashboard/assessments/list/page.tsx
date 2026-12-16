'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DateField } from '@/components/ui/date-field';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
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
import { Textarea } from '@/components/ui/textarea';
import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  PencilLine,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';

const PAGE_SIZE = 10;
const NOT_PROVIDED = '—';

/**
 * Mirrors `EDITABLE_STATUSES` in apps/api/src/assessments/assessments.service.ts
 * and scores.service.ts: an assessment may only be edited, and its scores saved,
 * while it sits in one of these statuses.
 */
const EDITABLE_STATUSES = ['DRAFT', 'SCHEDULED', 'OPEN', 'SUBMISSION_OPEN'];
const APPROVABLE_STATUSES = ['SUBMITTED', 'UNDER_REVIEW'];

const STATUS_OPTIONS = [
  'DRAFT',
  'SCHEDULED',
  'OPEN',
  'SUBMISSION_OPEN',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'PUBLISHED',
  'LOCKED',
  'CANCELLED',
];

type StatusAction = 'submit' | 'approve' | 'publish';

const ACTION_COPY: Record<
  StatusAction,
  { title: string; description: string; confirmLabel: string; success: string }
> = {
  submit: {
    title: 'Submit this assessment?',
    description:
      'The scores are locked for teachers and the assessment moves to review. You can still reopen it later if the backend allows it.',
    confirmLabel: 'Submit for review',
    success: 'Assessment submitted for review.',
  },
  approve: {
    title: 'Approve this assessment?',
    description:
      'Approving confirms the entered scores are final. Only an approved assessment can be published.',
    confirmLabel: 'Approve',
    success: 'Assessment approved.',
  },
  publish: {
    title: 'Publish this assessment?',
    description: 'Published scores become visible in the results and report cards.',
    confirmLabel: 'Publish',
    success: 'Assessment published.',
  },
};

interface Option {
  id: string;
  name: string;
  code?: string;
  isCurrent?: boolean;
  status?: string;
  isActive?: boolean;
  schoolId?: string | null;
}

interface Assessment {
  id: string;
  name: string;
  code: string;
  status: string;
  totalMarks: number;
  weight: number;
  startDate?: string | null;
  endDate?: string | null;
  description?: string | null;
  assessmentType?: { id?: string; name: string } | null;
  class?: { id?: string; name: string } | null;
  section?: { id?: string; name: string } | null;
  subject?: { id?: string; name: string } | null;
  academicYear?: { id?: string; name: string } | null;
  term?: { id?: string; name: string } | null;
  _count?: { scores: number };
}

const today = () => new Date().toISOString().slice(0, 10);

const toDateInput = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};

export default function AssessmentsListPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER'].includes(role));

  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editAssessment, setEditAssessment] = useState<Assessment | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ action: StatusAction; assessment: Assessment } | null>(
    null,
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/assessments');
      setAssessments(Array.isArray(data) ? data : []);
    } catch (err) {
      setAssessments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void load();
  }, [activeSchoolId, load]);

  const classOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const assessment of assessments) {
      const id = assessment.class?.id;
      if (id && assessment.class?.name) map.set(id, assessment.class.name);
    }
    return Array.from(map, ([value, label]) => ({ value, label })).sort((a, b) =>
      a.label.localeCompare(b.label),
    );
  }, [assessments]);

  const subjectOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const assessment of assessments) {
      const id = assessment.subject?.id;
      if (id && assessment.subject?.name) map.set(id, assessment.subject.name);
    }
    return Array.from(map, ([value, label]) => ({ value, label })).sort((a, b) =>
      a.label.localeCompare(b.label),
    );
  }, [assessments]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return assessments.filter((assessment) => {
      if (statusFilter && assessment.status !== statusFilter) return false;
      if (classFilter && assessment.class?.id !== classFilter) return false;
      if (subjectFilter && assessment.subject?.id !== subjectFilter) return false;
      if (!needle) return true;
      return (
        assessment.name.toLowerCase().includes(needle) ||
        assessment.code.toLowerCase().includes(needle) ||
        (assessment.subject?.name ?? '').toLowerCase().includes(needle) ||
        (assessment.class?.name ?? '').toLowerCase().includes(needle) ||
        (assessment.assessmentType?.name ?? '').toLowerCase().includes(needle)
      );
    });
  }, [assessments, statusFilter, classFilter, subjectFilter, search]);

  const paged = useMemo(
    () => visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visible, page],
  );

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, classFilter, subjectFilter]);

  const awaitingReview = assessments.filter((item) =>
    ['SUBMITTED', 'UNDER_REVIEW'].includes(item.status),
  ).length;
  const published = assessments.filter((item) => item.status === 'PUBLISHED').length;

  async function runStatusAction(action: StatusAction, assessment: Assessment) {
    setBusyId(assessment.id);
    try {
      if (action === 'approve') {
        await apiFetch(`/assessments/${assessment.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'APPROVED' }),
        });
      } else {
        await apiFetch(`/assessments/${assessment.id}/${action}`, { method: 'POST' });
      }
      showFeedback('SUCCESS', ACTION_COPY[action].success);
      setPending(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const activeFilters =
    (search ? 1 : 0) + (statusFilter ? 1 : 0) + (classFilter ? 1 : 0) + (subjectFilter ? 1 : 0);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/assessments"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Examination hub
      </Link>

      <PageHeader
        badge="Assessments"
        title="Assessments"
        description="Create assessments, enter scores, then submit, approve and publish the results."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              disabled={loading}
              leftIcon={<RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
            {canManage && (
              <Button size="sm" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                New assessment
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-overline">Assessments</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{assessments.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">Recorded in this school</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Awaiting review</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{awaitingReview}</p>
          <p className="mt-1 text-xs text-muted-foreground">Submitted or under review</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Published</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{published}</p>
          <p className="mt-1 text-xs text-muted-foreground">Visible in results</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Scores entered</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">
            {assessments.reduce((sum, item) => sum + (item._count?.scores ?? 0), 0)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Across every assessment</p>
        </Card>
      </div>

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setStatusFilter('');
          setClassFilter('');
          setSubjectFilter('');
        }}
      >
        <div className="w-full sm:w-72">
          <SearchField
            value={search}
            onValueChange={setSearch}
            placeholder="Search name, code, subject or class…"
            aria-label="Search assessments"
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            label="Status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            options={[
              { value: '', label: 'All statuses' },
              ...STATUS_OPTIONS.map((status) => ({ value: status, label: humanizeStatus(status) })),
            ]}
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            label="Class"
            value={classFilter}
            disabled={classOptions.length === 0}
            onChange={(event) => setClassFilter(event.target.value)}
            options={[
              { value: '', label: 'All classes' },
              ...classOptions,
            ]}
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            label="Subject"
            value={subjectFilter}
            disabled={subjectOptions.length === 0}
            onChange={(event) => setSubjectFilter(event.target.value)}
            options={[
              { value: '', label: 'All subjects' },
              ...subjectOptions,
            ]}
          />
        </div>
      </FilterBar>

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={6} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Assessments could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : visible.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<ClipboardList className="h-6 w-6" />}
            title={activeFilters ? 'No matching assessments' : 'No assessments yet'}
            description={
              activeFilters
                ? 'Clear the filters or try a different search.'
                : 'Create an assessment for a class and subject, then enter scores and publish the results.'
            }
            actionButton={
              activeFilters ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('');
                    setClassFilter('');
                    setSubjectFilter('');
                  }}
                >
                  Clear filters
                </Button>
              ) : canManage ? (
                <Button onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                  New assessment
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Assessment</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Term</TableHead>
                    <TableHead align="right">Marks</TableHead>
                    <TableHead align="right">Scores</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={8}>
                      <EmptyState
                        icon={<ClipboardList className="h-6 w-6" />}
                        title="No assessments on this page"
                        description="Go back to an earlier page or clear the filters."
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((assessment) => {
                      const editable = EDITABLE_STATUSES.includes(assessment.status);
                      return (
                        <TableRow key={assessment.id}>
                          <TableCell className="font-medium text-foreground">
                            {assessment.name}
                            <span className="block text-xs text-muted-foreground">
                              {assessment.assessmentType?.name ?? 'Assessment'} ·{' '}
                              <span className="font-mono">{assessment.code}</span>
                            </span>
                          </TableCell>
                          <TableCell>
                            {assessment.class?.name ?? NOT_PROVIDED}
                            {assessment.section?.name ? (
                              <span className="block text-xs text-muted-foreground">
                                {assessment.section.name}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {assessment.subject?.name ?? NOT_PROVIDED}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {assessment.term?.name ?? 'Whole year'}
                            {assessment.academicYear?.name ? (
                              <span className="block text-xs text-muted-foreground">
                                {assessment.academicYear.name}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell align="right">
                            {Number(assessment.totalMarks)}
                            <span className="block text-xs text-muted-foreground">
                              weight {Number(assessment.weight ?? 1).toFixed(2)}
                            </span>
                          </TableCell>
                          <TableCell align="right" className="text-muted-foreground">
                            {assessment._count?.scores ?? 0}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={assessment.status} />
                          </TableCell>
                          <TableCell align="right">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <Link href={`/dashboard/assessments/${assessment.id}/scores`}>
                                <Button
                                  variant="outline"
                                  size="xs"
                                  leftIcon={<BarChart3 className="h-3.5 w-3.5" />}
                                >
                                  Scores
                                </Button>
                              </Link>
                              {canManage && editable && (
                                <Button
                                  variant="outline"
                                  size="xs"
                                  leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                                  onClick={() => setEditAssessment(assessment)}
                                >
                                  Edit
                                </Button>
                              )}
                              {canManage && editable && (
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  leftIcon={<Send className="h-3.5 w-3.5" />}
                                  onClick={() => setPending({ action: 'submit', assessment })}
                                >
                                  Submit
                                </Button>
                              )}
                              {canManage && APPROVABLE_STATUSES.includes(assessment.status) && (
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                                  onClick={() => setPending({ action: 'approve', assessment })}
                                >
                                  Approve
                                </Button>
                              )}
                              {canManage && assessment.status === 'APPROVED' && (
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  leftIcon={<UploadCloud className="h-3.5 w-3.5" />}
                                  onClick={() => setPending({ action: 'publish', assessment })}
                                >
                                  Publish
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>

          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={visible.length}
            onPageChange={setPage}
          />
        </>
      )}

      {createOpen && (
        <AssessmentFormModal
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            void load();
          }}
        />
      )}

      {editAssessment && (
        <AssessmentFormModal
          assessment={editAssessment}
          onClose={() => setEditAssessment(null)}
          onSaved={() => {
            setEditAssessment(null);
            void load();
          }}
        />
      )}

      {pending && (
        <ConfirmDialog
          isOpen
          onClose={() => setPending(null)}
          onConfirm={() => void runStatusAction(pending.action, pending.assessment)}
          title={ACTION_COPY[pending.action].title}
          description={`${pending.assessment.name} — ${ACTION_COPY[pending.action].description}`}
          confirmLabel={ACTION_COPY[pending.action].confirmLabel}
          isLoading={busyId === pending.assessment.id}
        />
      )}
    </div>
  );
}

function AssessmentFormModal({
  assessment,
  onClose,
  onSaved,
}: {
  assessment?: Assessment;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [years, setYears] = useState<Option[]>([]);
  const [terms, setTerms] = useState<Option[]>([]);
  const [types, setTypes] = useState<Option[]>([]);
  const [classes, setClasses] = useState<Option[]>([]);
  const [sections, setSections] = useState<Option[]>([]);
  const [subjects, setSubjects] = useState<Option[]>([]);
  const [classSubjectIds, setClassSubjectIds] = useState<string[] | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(!assessment);
  const [optionsError, setOptionsError] = useState('');

  const [form, setForm] = useState({
    academicYearId: '',
    termId: '',
    assessmentTypeId: '',
    name: assessment?.name ?? '',
    code: assessment?.code ?? '',
    classId: '',
    sectionId: '',
    subjectId: '',
    totalMarks: assessment ? String(assessment.totalMarks) : '100',
    weight: assessment ? String(assessment.weight ?? 1) : '1',
    startDate: assessment ? toDateInput(assessment.startDate) : today(),
    endDate: assessment ? toDateInput(assessment.endDate) : '',
    description: assessment?.description ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);
    setOptionsError('');
    try {
      const [yearData, typeData, classData, subjectData] = await Promise.all([
        apiFetch('/academic-years'),
        apiFetch('/assessments/types'),
        apiFetch('/classes'),
        apiFetch('/subjects'),
      ]);
      const yearList: Option[] = Array.isArray(yearData) ? yearData : [];
      // The API only accepts assessment types owned by this school, so system
      // types (schoolId === null) must not be offered here.
      const typeList: Option[] = (Array.isArray(typeData) ? typeData : []).filter(
        (type: Option) => Boolean(type.schoolId) && type.isActive !== false,
      );
      setYears(yearList);
      setTypes(typeList);
      setClasses(Array.isArray(classData) ? classData : []);
      setSubjects(
        (Array.isArray(subjectData) ? subjectData : []).filter(
          (subject: Option) => subject.isActive !== false,
        ),
      );
      const current = yearList.find((year) => year.isCurrent) ?? yearList[0];
      setForm((previous) => ({
        ...previous,
        academicYearId: current?.id ?? '',
        assessmentTypeId: typeList[0]?.id ?? '',
      }));
    } catch (err) {
      setOptionsError(ApiError.getStandardErrorMessage(err));
    } finally {
      setOptionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (assessment) return;
    void loadOptions();
  }, [assessment, loadOptions]);

  useEffect(() => {
    if (assessment) return;
    setTerms([]);
    setForm((previous) => ({ ...previous, termId: '' }));
    if (!form.academicYearId) return;
    let cancelled = false;
    apiFetch(`/academic-terms/by-year/${form.academicYearId}`)
      .then((data) => {
        if (cancelled) return;
        const list: Option[] = Array.isArray(data) ? data : [];
        setTerms(list);
        const active = list.find((term) => term.status === 'ACTIVE');
        if (active) setForm((previous) => ({ ...previous, termId: active.id }));
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.academicYearId]);

  useEffect(() => {
    if (assessment) return;
    setSections([]);
    setClassSubjectIds(null);
    setForm((previous) => ({ ...previous, sectionId: '', subjectId: '' }));
    if (!form.classId) return;
    let cancelled = false;
    Promise.all([
      apiFetch(`/sections/by-class/${form.classId}`).catch(() => []),
      apiFetch(`/class-subjects/by-class/${form.classId}`).catch(() => null),
    ]).then(([sectionData, assignmentData]) => {
      if (cancelled) return;
      setSections(
        (Array.isArray(sectionData) ? sectionData : []).filter(
          (section: Option) => section.isActive !== false,
        ),
      );
      // A null result means the class-subject list is unavailable to this role;
      // fall back to every active subject and let the API enforce the rule.
      setClassSubjectIds(
        Array.isArray(assignmentData)
          ? assignmentData.map((assignment: any) => assignment.subjectId)
          : null,
      );
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.classId]);

  const availableSubjects =
    classSubjectIds && classSubjectIds.length
      ? subjects.filter((subject) => classSubjectIds!.includes(subject.id))
      : subjects;

  const recordedScores = assessment?._count?.scores ?? 0;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');

    if (!form.name.trim() || !form.code.trim()) {
      setError('Name and code are required.');
      return;
    }
    const totalMarks = Number(form.totalMarks);
    if (!form.totalMarks.trim() || !Number.isFinite(totalMarks) || totalMarks <= 0) {
      setError('Total marks must be greater than zero.');
      return;
    }
    if (form.weight.trim() !== '') {
      const weight = Number(form.weight);
      if (!Number.isFinite(weight) || weight < 0 || weight > 1) {
        setError('Weight must be between 0 and 1 (0.4 means 40% of the term score).');
        return;
      }
    }
    if (!assessment) {
      if (!form.academicYearId || !form.assessmentTypeId || !form.classId || !form.subjectId) {
        setError('Academic year, type, class and subject are required.');
        return;
      }
      if (form.startDate && form.endDate && form.endDate < form.startDate) {
        setError('The end date cannot be before the start date.');
        return;
      }
    }

    setSaving(true);
    try {
      if (assessment) {
        await apiFetch(`/assessments/${assessment.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name.trim(),
            code: form.code.trim(),
            // `null` clears the description; `undefined` would be ignored and
            // silently keep the old text.
            description: form.description.trim() || null,
            ...(recordedScores === 0 ? { totalMarks } : {}),
            ...(form.weight.trim() === '' ? {} : { weight: Number(form.weight) }),
          }),
        });
        showFeedback('SUCCESS', 'Assessment updated.');
      } else {
        await apiFetch('/assessments', {
          method: 'POST',
          body: JSON.stringify({
            academicYearId: form.academicYearId,
            termId: form.termId || undefined,
            assessmentTypeId: form.assessmentTypeId,
            name: form.name.trim(),
            code: form.code.trim(),
            classId: form.classId,
            sectionId: form.sectionId || undefined,
            subjectId: form.subjectId,
            totalMarks,
            weight: form.weight.trim() === '' ? undefined : Number(form.weight),
            startDate: form.startDate || undefined,
            endDate: form.endDate || undefined,
            description: form.description.trim() || undefined,
          }),
        });
        showFeedback('SUCCESS', 'Assessment created.');
      }
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={assessment ? 'Edit assessment' : 'New assessment'}
      description={
        assessment
          ? `${assessment.code} · ${humanizeStatus(assessment.status)}`
          : 'Choose the class, subject and evaluation type this assessment belongs to.'
      }
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="assessment-form"
            isLoading={saving}
            disabled={optionsLoading || Boolean(optionsError)}
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
          >
            {assessment ? 'Save changes' : 'Create assessment'}
          </Button>
        </>
      }
    >
      {optionsLoading ? (
        <SkeletonTable rows={4} />
      ) : optionsError ? (
        <ErrorState
          title="The assessment options could not be loaded"
          description={optionsError}
          action={
            <Button variant="outline" size="sm" onClick={() => void loadOptions()}>
              Try again
            </Button>
          }
        />
      ) : (
        <form id="assessment-form" onSubmit={submit} className="space-y-4">
          {error && (
            <Alert type="error" title="This assessment could not be saved">
              {error}
            </Alert>
          )}

          {!assessment && types.length === 0 && (
            <Alert type="warning" title="No school assessment types">
              Assessments can only use evaluation types created by this school. Create one under
              Assessments → Evaluation types first.
            </Alert>
          )}

          {!assessment && classes.length === 0 && (
            <Alert type="warning" title="No classes">
              Create a class under Academics before creating an assessment.
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {!assessment && (
              <>
                <Select
                  label="Academic year"
                  required
                  value={form.academicYearId}
                  placeholder={years.length ? 'Select year' : 'No academic years'}
                  disabled={years.length === 0}
                  onChange={(event) => setForm({ ...form, academicYearId: event.target.value })}
                  options={years.map((year) => ({
                    value: year.id,
                    label: year.name,
                    description: year.isCurrent ? 'Current year' : undefined,
                  }))}
                />
                <Select
                  label="Term"
                  value={form.termId}
                  placeholder={
                    !form.academicYearId
                      ? 'Select an academic year first'
                      : terms.length
                        ? 'Whole academic year'
                        : 'No terms for this year'
                  }
                  disabled={!form.academicYearId || terms.length === 0}
                  onChange={(event) => setForm({ ...form, termId: event.target.value })}
                  options={
                    terms.length
                      ? [
                          { value: '', label: 'Whole academic year' },
                          ...terms.map((term) => ({ value: term.id, label: term.name })),
                        ]
                      : []
                  }
                />
                <Select
                  label="Evaluation type"
                  required
                  value={form.assessmentTypeId}
                  placeholder={types.length ? 'Select type' : 'Create a type first'}
                  disabled={types.length === 0}
                  onChange={(event) => setForm({ ...form, assessmentTypeId: event.target.value })}
                  options={types.map((type) => ({
                    value: type.id,
                    label: type.name,
                    description: type.code,
                  }))}
                />
                <Select
                  label="Class"
                  required
                  value={form.classId}
                  placeholder={classes.length ? 'Select class' : 'No classes'}
                  disabled={classes.length === 0}
                  onChange={(event) => setForm({ ...form, classId: event.target.value })}
                  options={classes.map((clazz) => ({
                    value: clazz.id,
                    label: clazz.name,
                    description: clazz.code,
                    disabled: clazz.isActive === false,
                  }))}
                />
                <Select
                  label="Section"
                  value={form.sectionId}
                  placeholder={
                    !form.classId
                      ? 'Select a class first'
                      : sections.length
                        ? 'All sections'
                        : 'No active sections'
                  }
                  disabled={!form.classId || sections.length === 0}
                  onChange={(event) => setForm({ ...form, sectionId: event.target.value })}
                  options={
                    sections.length
                      ? [
                          { value: '', label: 'All sections' },
                          ...sections.map((section) => ({ value: section.id, label: section.name })),
                        ]
                      : []
                  }
                />
                <Select
                  label="Subject"
                  required
                  value={form.subjectId}
                  placeholder={
                    !form.classId
                      ? 'Select a class first'
                      : availableSubjects.length
                        ? 'Select subject'
                        : 'No subjects for this class'
                  }
                  disabled={!form.classId || availableSubjects.length === 0}
                  helperText={
                    form.classId && classSubjectIds && classSubjectIds.length === 0
                      ? 'This class has no assigned subjects yet — showing every active subject.'
                      : undefined
                  }
                  onChange={(event) => setForm({ ...form, subjectId: event.target.value })}
                  options={availableSubjects.map((subject) => ({
                    value: subject.id,
                    label: subject.name,
                    description: subject.code,
                  }))}
                />
              </>
            )}

            <Input
              label="Assessment name"
              required
              placeholder="Mid-term test"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
            <Input
              label="Code"
              required
              placeholder="MID-T1"
              value={form.code}
              onChange={(event) => setForm({ ...form, code: event.target.value })}
            />
            <Input
              label="Total marks"
              type="number"
              min={1}
              step="any"
              required
              disabled={Boolean(assessment) && recordedScores > 0}
              helperText={
                assessment && recordedScores > 0
                  ? `${recordedScores} score${recordedScores === 1 ? ' has' : 's have'} already been recorded, so the total can no longer change.`
                  : undefined
              }
              value={form.totalMarks}
              onChange={(event) => setForm({ ...form, totalMarks: event.target.value })}
            />
            <Input
              label="Weight"
              type="number"
              min={0}
              max={1}
              step="0.01"
              helperText="0.4 means 40% of the term score."
              value={form.weight}
              onChange={(event) => setForm({ ...form, weight: event.target.value })}
            />
            {!assessment && (
              <>
                <DateField
                  label="Start date"
                  value={form.startDate}
                  max={form.endDate || undefined}
                  onChange={(value) => setForm({ ...form, startDate: value })}
                />
                <DateField
                  label="End date"
                  value={form.endDate}
                  min={form.startDate || undefined}
                  onChange={(value) => setForm({ ...form, endDate: value })}
                />
              </>
            )}
          </div>

          <Textarea
            label="Description"
            rows={3}
            placeholder="Optional description shown to teachers"
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
          />
        </form>
      )}
    </Modal>
  );
}
