'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { Modal } from '@/components/ui/modal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
import { Badge, StatusBadge } from '@/components/ui/badge';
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
import { SkeletonTable, LoadingSpinner } from '@/components/ui/loading-state';
import { ErrorState } from '@/components/ui/error-state';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert } from '@/components/ui/alert';
import {
  CalendarRange,
  Layers,
  PencilLine,
  Plus,
  RefreshCw,
} from 'lucide-react';

interface Term {
  id: string;
  name: string;
  code: string;
  sequence: number;
  startDate: string;
  endDate: string;
  status: string;
}

interface AcademicYear {
  id: string;
  name: string;
  code: string;
  startDate: string;
  endDate: string;
  status: string;
  isCurrent: boolean;
  _count?: { terms: number; enrollments: number };
}

/** Mirrors the `AcademicYearStatus` enum in the Prisma schema. */
const YEAR_STATUSES = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'UPCOMING', label: 'Upcoming' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'ARCHIVED', label: 'Archived' },
];

const YEAR_STATUS_FILTERS = [{ value: 'ALL', label: 'All statuses' }, ...YEAR_STATUSES];

/** Mirrors the `TermStatus` enum in the Prisma schema. */
const TERM_STATUSES = [
  { value: 'UPCOMING', label: 'Upcoming' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'COMPLETED', label: 'Completed' },
];

const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—';

const toInputDate = (value?: string | null) =>
  value ? new Date(value).toISOString().slice(0, 10) : '';

export default function AcademicYearsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [years, setYears] = useState<AcademicYear[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [createOpen, setCreateOpen] = useState(false);
  const [editYear, setEditYear] = useState<AcademicYear | null>(null);
  const [termsYear, setTermsYear] = useState<AcademicYear | null>(null);
  const [activateTarget, setActivateTarget] = useState<AcademicYear | null>(null);
  const [activating, setActivating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/academic-years');
      setYears(Array.isArray(data) ? (data as AcademicYear[]) : []);
    } catch (err) {
      setYears([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return years.filter((year) => {
      if (statusFilter !== 'ALL' && year.status !== statusFilter) return false;
      if (!needle) return true;
      return (
        year.name.toLowerCase().includes(needle) || year.code.toLowerCase().includes(needle)
      );
    });
  }, [years, search, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * pageSize, page * pageSize),
    [visible, page, pageSize],
  );

  const activeFilters = (search.trim() ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0);

  function resetFilters() {
    setSearch('');
    setStatusFilter('ALL');
  }

  async function confirmMakeCurrent() {
    const year = activateTarget;
    if (!year || activating) return;
    setActivating(true);
    try {
      await apiFetch(`/academic-years/${year.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCurrent: true }),
      });
      showFeedback('SUCCESS', `${year.name} is now the current academic year.`);
      setActivateTarget(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setActivating(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academics"
        title="Academic years & terms"
        description="Configure academic sessions and their terms. Exactly one year is designated as current."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canManage && (
              <Button size="sm" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                Create academic year
              </Button>
            )}
          </>
        }
      />

      <FilterBar activeCount={activeFilters} onReset={resetFilters}>
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search by year name or code"
          aria-label="Search academic years"
          containerClassName="sm:w-72"
        />
        <Select
          label="Status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={YEAR_STATUS_FILTERS}
          className="sm:w-52"
        />
      </FilterBar>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load academic years"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void load()}>
                  Try again
                </Button>
              }
            />
          ) : (
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Year session</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Terms</TableHead>
                    <TableHead>Enrollments</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={7}>
                      {years.length === 0 ? (
                        <EmptyState
                          icon={<CalendarRange className="h-6 w-6" />}
                          title="No academic years defined"
                          description="Create the first academic year, then add its terms so classes, attendance and results have an active calendar session."
                          actionButton={
                            canManage ? (
                              <Button
                                size="sm"
                                onClick={() => setCreateOpen(true)}
                                leftIcon={<Plus className="h-4 w-4" />}
                              >
                                Create academic year
                              </Button>
                            ) : undefined
                          }
                        />
                      ) : (
                        <EmptyState
                          title="No academic years match these filters"
                          description="Change the search text or status filter to see other sessions."
                          actionButton={
                            <Button variant="outline" size="sm" onClick={resetFilters}>
                              Clear filters
                            </Button>
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    paged.map((year) => (
                      <TableRow key={year.id}>
                        <TableCell className="whitespace-nowrap">
                          <span className="flex items-center gap-2 font-medium text-foreground">
                            {year.name}
                            {year.isCurrent && <Badge variant="brand">Current session</Badge>}
                          </span>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {year.code}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {formatDate(year.startDate)} – {formatDate(year.endDate)}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                            <Layers className="h-4 w-4 text-muted-foreground" />
                            {year._count?.terms ?? 0}
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {year._count?.enrollments ?? 0}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={year.status} />
                        </TableCell>
                        <TableCell align="right">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {canManage && !year.isCurrent && (
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => setActivateTarget(year)}
                              >
                                Set current
                              </Button>
                            )}
                            <Button variant="outline" size="xs" onClick={() => setTermsYear(year)}>
                              Terms
                            </Button>
                            {canManage && (
                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() => setEditYear(year)}
                                leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                              >
                                Edit
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {!loading && !error && visible.length > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={visible.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}

      {createOpen && (
        <YearFormModal
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            void load();
          }}
        />
      )}

      {editYear && (
        <YearFormModal
          year={editYear}
          onClose={() => setEditYear(null)}
          onSaved={() => {
            setEditYear(null);
            void load();
          }}
        />
      )}

      {termsYear && (
        <TermsModal
          year={termsYear}
          canManage={canManage}
          onClose={() => setTermsYear(null)}
          onChanged={() => void load()}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(activateTarget)}
        onClose={() => setActivateTarget(null)}
        onConfirm={() => void confirmMakeCurrent()}
        title="Set current academic year"
        description={
          activateTarget
            ? `Make ${activateTarget.name} the current academic year? The current flag is cleared from every other year in this school.`
            : undefined
        }
        confirmLabel="Set as current"
        isLoading={activating}
      />
    </div>
  );
}

function YearFormModal({
  year,
  onClose,
  onSaved,
}: {
  year?: AcademicYear;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = Boolean(year);
  const [form, setForm] = useState({
    name: year?.name ?? '',
    code: year?.code ?? '',
    startDate: toInputDate(year?.startDate),
    endDate: toInputDate(year?.endDate),
    status: year?.status ?? 'UPCOMING',
    isCurrent: year?.isCurrent ?? false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim()) {
      setError('Year name and code are required.');
      return;
    }
    if (!form.startDate || !form.endDate) {
      setError('Start and end dates are required.');
      return;
    }
    if (new Date(form.endDate) <= new Date(form.startDate)) {
      setError('The end date must be after the start date.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch(isEdit ? `/academic-years/${year!.id}` : '/academic-years', {
        method: isEdit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          startDate: form.startDate,
          endDate: form.endDate,
          status: form.status,
          isCurrent: form.isCurrent,
        }),
      });
      showFeedback('SUCCESS', isEdit ? 'Academic year updated.' : 'Academic year created.');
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
      onClose={saving ? () => undefined : onClose}
      title={isEdit ? 'Edit academic year' : 'Create academic year'}
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="year-form" isLoading={saving}>
            {isEdit ? 'Save changes' : 'Create academic year'}
          </Button>
        </>
      }
    >
      <form id="year-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Year name"
            required
            placeholder="2026/2027"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Code"
            required
            placeholder="2026-2027"
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <DateField
            label="Start date"
            required
            value={form.startDate}
            max={form.endDate || undefined}
            onChange={(value) => setForm({ ...form, startDate: value })}
          />
          <DateField
            label="End date"
            required
            value={form.endDate}
            min={form.startDate || undefined}
            onChange={(value) => setForm({ ...form, endDate: value })}
          />
          <Select
            label="Status"
            value={form.status}
            options={YEAR_STATUSES}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />
          <Select
            label="Current session"
            value={form.isCurrent ? 'YES' : 'NO'}
            options={[
              { value: 'NO', label: 'Not the current year' },
              { value: 'YES', label: 'Make this the current year' },
            ]}
            helperText="Setting a year as current clears the flag from the other years in this school."
            onChange={(event) => setForm({ ...form, isCurrent: event.target.value === 'YES' })}
          />
        </div>
        <Alert type="info">
          Academic year dates must not overlap another year, and a completed or archived year can
          never be re-opened.
        </Alert>
      </form>
    </Modal>
  );
}

function TermsModal({
  year,
  canManage,
  onClose,
  onChanged,
}: {
  year: AcademicYear;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [terms, setTerms] = useState<Term[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    code: '',
    sequence: '',
    startDate: '',
    endDate: '',
    status: 'UPCOMING',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editTerm, setEditTerm] = useState<Term | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch(`/academic-terms/by-year/${year.id}`);
      const list: Term[] = Array.isArray(data) ? data : [];
      setTerms(list);
      setForm((previous) => ({
        ...previous,
        sequence: previous.sequence || String(list.length + 1),
      }));
    } catch (err) {
      setTerms([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [year.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createTerm(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim() || !form.sequence.trim()) {
      setFormError('Term name, code and sequence are required.');
      return;
    }
    const sequence = Number(form.sequence);
    if (!Number.isInteger(sequence) || sequence < 1) {
      setFormError('Sequence must be a whole number of at least 1.');
      return;
    }
    if (!form.startDate || !form.endDate) {
      setFormError('Start and end dates are required.');
      return;
    }
    if (new Date(form.endDate) <= new Date(form.startDate)) {
      setFormError('The end date must be after the start date.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await apiFetch('/academic-terms', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: year.id,
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          sequence,
          startDate: form.startDate,
          endDate: form.endDate,
          status: form.status,
        }),
      });
      showFeedback('SUCCESS', 'Term added to the academic year.');
      setForm({
        name: '',
        code: '',
        sequence: String(terms.length + 2),
        startDate: '',
        endDate: '',
        status: 'UPCOMING',
      });
      await load();
      onChanged();
    } catch (err) {
      setFormError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        title={`Terms · ${year.name}`}
        description={`${formatDate(year.startDate)} – ${formatDate(year.endDate)}. Term dates must fall inside the academic year and cannot overlap.`}
        size="xl"
      >
        <div className="space-y-5">
          {loading ? (
            <LoadingSpinner label="Loading terms…" />
          ) : error ? (
            <ErrorState
              title="Could not load terms for this year"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void load()}>
                  Try again
                </Button>
              }
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sequence</TableHead>
                    <TableHead>Term</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {terms.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      <EmptyState
                        title="No terms yet"
                        description="Add the terms for this academic year so attendance, assessments and results can be scoped to them."
                      />
                    </TableEmptyRow>
                  ) : (
                    terms.map((term) => (
                      <TableRow key={term.id}>
                        <TableCell className="text-muted-foreground">{term.sequence}</TableCell>
                        <TableCell className="font-medium text-foreground">{term.name}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {term.code}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {formatDate(term.startDate)} – {formatDate(term.endDate)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={term.status} />
                        </TableCell>
                        <TableCell align="right">
                          {canManage ? (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => setEditTerm(term)}
                              leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                            >
                              Edit
                            </Button>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}

          {canManage && (
            <form
              onSubmit={createTerm}
              className="space-y-4 rounded-surface border border-border bg-muted p-4"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Add a term
              </p>
              {formError && <Alert type="error">{formError}</Alert>}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  label="Term name"
                  required
                  placeholder="Term 1"
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
                <Input
                  label="Code"
                  required
                  placeholder="T1"
                  value={form.code}
                  onChange={(event) => setForm({ ...form, code: event.target.value })}
                />
                <Input
                  label="Sequence"
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={form.sequence}
                  onChange={(event) => setForm({ ...form, sequence: event.target.value })}
                />
                <DateField
                  label="Start date"
                  required
                  value={form.startDate}
                  min={toInputDate(year.startDate)}
                  max={form.endDate || toInputDate(year.endDate)}
                  onChange={(value) => setForm({ ...form, startDate: value })}
                />
                <DateField
                  label="End date"
                  required
                  value={form.endDate}
                  min={form.startDate || toInputDate(year.startDate)}
                  max={toInputDate(year.endDate)}
                  onChange={(value) => setForm({ ...form, endDate: value })}
                />
                <Select
                  label="Status"
                  value={form.status}
                  options={TERM_STATUSES}
                  helperText="Only one term per year can be active."
                  onChange={(event) => setForm({ ...form, status: event.target.value })}
                />
              </div>
              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  isLoading={saving}
                  leftIcon={<Plus className="h-4 w-4" />}
                >
                  Add term
                </Button>
              </div>
            </form>
          )}
        </div>
      </Modal>

      {editTerm && (
        <TermFormModal
          term={editTerm}
          year={year}
          onClose={() => setEditTerm(null)}
          onSaved={async () => {
            setEditTerm(null);
            await load();
            onChanged();
          }}
        />
      )}
    </>
  );
}

function TermFormModal({
  term,
  year,
  onClose,
  onSaved,
}: {
  term: Term;
  year: AcademicYear;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState({
    name: term.name,
    code: term.code,
    sequence: String(term.sequence),
    startDate: toInputDate(term.startDate),
    endDate: toInputDate(term.endDate),
    status: term.status,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim() || !form.sequence.trim()) {
      setError('Term name, code and sequence are required.');
      return;
    }
    const sequence = Number(form.sequence);
    if (!Number.isInteger(sequence) || sequence < 1) {
      setError('Sequence must be a whole number of at least 1.');
      return;
    }
    if (!form.startDate || !form.endDate) {
      setError('Start and end dates are required.');
      return;
    }
    if (new Date(form.endDate) <= new Date(form.startDate)) {
      setError('The end date must be after the start date.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/academic-terms/${term.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          sequence,
          startDate: form.startDate,
          endDate: form.endDate,
          status: form.status,
        }),
      });
      showFeedback('SUCCESS', 'Term updated.');
      await onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title={`Edit term · ${term.name}`}
      description={`Term dates must fall inside ${year.name}.`}
      size="md"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="term-form" isLoading={saving}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="term-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Term name"
            required
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Code"
            required
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Input
            label="Sequence"
            type="number"
            min={1}
            step={1}
            required
            value={form.sequence}
            onChange={(event) => setForm({ ...form, sequence: event.target.value })}
          />
          <Select
            label="Status"
            value={form.status}
            options={TERM_STATUSES}
            helperText="Only one term per year can be active."
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />
          <DateField
            label="Start date"
            required
            value={form.startDate}
            min={toInputDate(year.startDate)}
            max={form.endDate || toInputDate(year.endDate)}
            onChange={(value) => setForm({ ...form, startDate: value })}
          />
          <DateField
            label="End date"
            required
            value={form.endDate}
            min={form.startDate || toInputDate(year.startDate)}
            max={toInputDate(year.endDate)}
            onChange={(value) => setForm({ ...form, endDate: value })}
          />
        </div>
      </form>
    </Modal>
  );
}
