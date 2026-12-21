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
import { Textarea } from '@/components/ui/textarea';
import { Modal } from '@/components/ui/modal';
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
import { SkeletonTable } from '@/components/ui/loading-state';
import { ErrorState } from '@/components/ui/error-state';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert } from '@/components/ui/alert';
import {
  BookOpen,
  Check,
  Library,
  ListChecks,
  PencilLine,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  GHANA_SUBJECTS,
  GHANA_SUBJECT_LEVEL_LABEL,
  type GhanaSubjectTemplate,
} from '@/config/ghana-subjects';

interface Subject {
  id: string;
  name: string;
  code: string;
  shortName?: string | null;
  description?: string | null;
  subjectType: string;
  isActive: boolean;
}

/** Mirrors the `SubjectType` enum in the Prisma schema. */
const SUBJECT_TYPES = [
  { value: 'CORE', label: 'Core' },
  { value: 'ELECTIVE', label: 'Elective' },
  { value: 'PRACTICAL', label: 'Practical' },
  { value: 'EXTRACURRICULAR', label: 'Extracurricular' },
  { value: 'OTHER', label: 'Other' },
];

const TYPE_VARIANTS: Record<string, 'brand' | 'warning' | 'info' | 'neutral'> = {
  CORE: 'brand',
  ELECTIVE: 'warning',
  PRACTICAL: 'info',
  EXTRACURRICULAR: 'info',
  OTHER: 'neutral',
};

const TYPE_FILTERS = [{ value: 'ALL', label: 'All types' }, ...SUBJECT_TYPES];

const STATUS_FILTERS = [
  { value: 'ALL', label: 'All subjects' },
  { value: 'ACTIVE', label: 'Active only' },
  { value: 'INACTIVE', label: 'Inactive only' },
];

export default function SubjectsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [createOpen, setCreateOpen] = useState(false);
  const [editSubject, setEditSubject] = useState<Subject | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/subjects');
      setSubjects(Array.isArray(data) ? (data as Subject[]) : []);
    } catch (err) {
      setSubjects([]);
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
    return subjects.filter((subject) => {
      if (typeFilter !== 'ALL' && subject.subjectType !== typeFilter) return false;
      if (statusFilter === 'ACTIVE' && !subject.isActive) return false;
      if (statusFilter === 'INACTIVE' && subject.isActive) return false;
      if (!needle) return true;
      return (
        subject.name.toLowerCase().includes(needle) ||
        subject.code.toLowerCase().includes(needle) ||
        (subject.shortName ?? '').toLowerCase().includes(needle) ||
        (subject.description ?? '').toLowerCase().includes(needle)
      );
    });
  }, [subjects, search, typeFilter, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, statusFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * pageSize, page * pageSize),
    [visible, page, pageSize],
  );

  const activeFilters =
    (search.trim() ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0);

  function resetFilters() {
    setSearch('');
    setTypeFilter('ALL');
    setStatusFilter('ALL');
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academics"
        title="Subjects"
        description="The curriculum catalogue used by classes, assessments and results."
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
              <Button
                size="sm"
                onClick={() => setCreateOpen(true)}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                Add subject
              </Button>
            )}
          </>
        }
      />

      <FilterBar activeCount={activeFilters} onReset={resetFilters}>
        <SearchField
          label="Search"
          value={search}
          onValueChange={setSearch}
          placeholder="Search by subject name, code or short name"
          aria-label="Search subjects"
          containerClassName="flex-1 min-w-[240px]"
        />
        <Select
          label="Type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          options={TYPE_FILTERS}
          containerClassName="w-full sm:w-48"
        />
        <Select
          label="Status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={STATUS_FILTERS}
          containerClassName="w-full sm:w-48"
        />
      </FilterBar>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load subjects"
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
                    <TableHead>Subject</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      {subjects.length === 0 ? (
                        <EmptyState
                          icon={<BookOpen className="h-6 w-6" />}
                          title="No subjects yet"
                          description="Add the subjects taught in this school, then assign them to classes from the Classes page."
                          actionButton={
                            canManage ? (
                              <Button
                                size="sm"
                                onClick={() => setCreateOpen(true)}
                                leftIcon={<Plus className="h-4 w-4" />}
                              >
                                Add subject
                              </Button>
                            ) : undefined
                          }
                        />
                      ) : (
                        <EmptyState
                          title="No subjects match these filters"
                          description="Change the search text, type or status to see other subjects."
                          actionButton={
                            <Button variant="outline" size="sm" onClick={resetFilters}>
                              Clear filters
                            </Button>
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    paged.map((subject) => (
                      <TableRow key={subject.id}>
                        <TableCell className="max-w-sm">
                          <p className="font-medium text-foreground">{subject.name}</p>
                          {subject.description && (
                            <p className="line-clamp-1 text-xs text-muted-foreground">
                              {subject.description}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                          {subject.code}
                          {subject.shortName ? ` · ${subject.shortName}` : ''}
                        </TableCell>
                        <TableCell>
                          <Badge variant={TYPE_VARIANTS[subject.subjectType] ?? 'neutral'}>
                            {SUBJECT_TYPES.find((type) => type.value === subject.subjectType)
                              ?.label ?? subject.subjectType}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={subject.isActive ? 'ACTIVE' : 'INACTIVE'} />
                        </TableCell>
                        <TableCell align="right">
                          {canManage ? (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => setEditSubject(subject)}
                              leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                            >
                              Edit
                            </Button>
                          ) : (
                            <span className="text-sm text-muted-foreground">-</span>
                          )}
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
        <SubjectFormModal
          existingCodes={subjects.map((subject) => subject.code)}
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            void load();
          }}
        />
      )}

      {editSubject && (
        <SubjectFormModal
          subject={editSubject}
          onClose={() => setEditSubject(null)}
          onSaved={() => {
            setEditSubject(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function SubjectFormModal({
  subject,
  existingCodes = [],
  onClose,
  onSaved,
}: {
  subject?: Subject;
  existingCodes?: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = Boolean(subject);
  const [form, setForm] = useState({
    name: subject?.name ?? '',
    code: subject?.code ?? '',
    shortName: subject?.shortName ?? '',
    description: subject?.description ?? '',
    subjectType: subject?.subjectType ?? 'CORE',
    isActive: subject?.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showStandards, setShowStandards] = useState(!subject);
  const [standardSearch, setStandardSearch] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);

  const addedCodes = useMemo(
    () => new Set(existingCodes.map((code) => code.trim().toUpperCase())),
    [existingCodes],
  );

  const visibleTemplates = useMemo(() => {
    const needle = standardSearch.trim().toLowerCase();
    if (!needle) return GHANA_SUBJECTS;
    return GHANA_SUBJECTS.filter(
      (template) =>
        template.name.toLowerCase().includes(needle) ||
        template.code.toLowerCase().includes(needle) ||
        template.shortName.toLowerCase().includes(needle),
    );
  }, [standardSearch]);

  const standardGroups = [
    { key: 'BOTH' as const, label: 'Primary & JHS' },
    { key: 'PRIMARY' as const, label: 'Primary (Basic 1-6)' },
    { key: 'JHS' as const, label: 'JHS (Basic 7-9)' },
    { key: 'SHS' as const, label: 'Senior High School' },
    { key: 'TVET' as const, label: 'TVET / NVTI' },
    { key: 'TERTIARY' as const, label: 'Tertiary' },
  ];

  function applyTemplate(template: GhanaSubjectTemplate) {
    setForm((previous) => ({
      ...previous,
      name: template.name,
      code: template.code,
      shortName: template.shortName,
      subjectType: template.subjectType,
    }));
    setShowStandards(false);
    setStandardSearch('');
    setError(null);
  }

  async function addAllMissing() {
    if (bulkSaving) return;
    const missing = GHANA_SUBJECTS.filter(
      (template) => !addedCodes.has(template.code.toUpperCase()),
    );
    if (!missing.length) {
      showFeedback('INFO', 'Every standard Ghana subject is already in the catalogue.');
      return;
    }

    setBulkSaving(true);
    let created = 0;
    let skipped = 0;
    let failed = 0;
    let lastError = '';

    for (const template of missing) {
      try {
        await apiFetch('/subjects', {
          method: 'POST',
          body: JSON.stringify({
            name: template.name,
            code: template.code,
            shortName: template.shortName,
            subjectType: template.subjectType,
            isActive: true,
          }),
        });
        created += 1;
      } catch (err) {
        const message = ApiError.getStandardErrorMessage(err);
        const lowered = message.toLowerCase();
        if (lowered.includes('already') || lowered.includes('exist') || lowered.includes('unique')) {
          skipped += 1;
        } else {
          failed += 1;
          lastError = message;
        }
      }
    }

    setBulkSaving(false);

    if (created > 0) {
      showFeedback(
        'SUCCESS',
        `${created} standard subject${created === 1 ? '' : 's'} added${
          skipped ? `, ${skipped} already existed` : ''
        }${failed ? `, ${failed} could not be added` : ''}.`,
      );
      onSaved();
      return;
    }

    showFeedback(
      failed ? 'ERROR' : 'INFO',
      failed
        ? `No subjects were added. ${failed} request${failed === 1 ? '' : 's'} failed${
            lastError ? `: ${lastError}` : '.'
          }`
        : 'All standard subjects are already in the catalogue.',
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim()) {
      setError('Subject name and code are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch(isEdit ? `/subjects/${subject!.id}` : '/subjects', {
        method: isEdit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          // On edit an empty value clears the stored field; on create it is omitted.
          ...(isEdit
            ? { shortName: form.shortName.trim(), description: form.description.trim() }
            : {
                ...(form.shortName.trim() ? { shortName: form.shortName.trim() } : {}),
                ...(form.description.trim()
                  ? { description: form.description.trim() }
                  : {}),
              }),
          subjectType: form.subjectType,
          isActive: form.isActive,
        }),
      });
      showFeedback('SUCCESS', isEdit ? 'Subject updated.' : 'Subject created.');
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
      onClose={saving || bulkSaving ? () => undefined : onClose}
      title={isEdit ? 'Edit subject' : 'Add subject'}
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving || bulkSaving}>
            Cancel
          </Button>
          <Button type="submit" form="subject-form" isLoading={saving} disabled={bulkSaving}>
            {isEdit ? 'Save changes' : 'Create subject'}
          </Button>
        </>
      }
    >
      <form id="subject-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}

        {!isEdit && (
          <div className="space-y-3 rounded-surface border border-border bg-muted p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-surface bg-primary text-primary-foreground">
                  <Library className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">Standard Ghana subjects</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    Standard Ghana subjects from the NaCCA curriculum covering Primary, JHS, SHS,
                    TVET and Tertiary levels. Pick one to fill the form, or add every missing
                    subject at once.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowStandards((open) => !open)}
                  leftIcon={<ListChecks className="h-4 w-4" />}
                >
                  {showStandards ? 'Hide list' : 'Browse list'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void addAllMissing()}
                  isLoading={bulkSaving}
                  leftIcon={<Plus className="h-4 w-4" />}
                >
                  Add all missing
                </Button>
              </div>
            </div>

            {showStandards && (
              <div className="overflow-hidden rounded-surface border border-border bg-card">
                <div className="border-b border-border p-2">
                  <SearchField
                    value={standardSearch}
                    onValueChange={setStandardSearch}
                    placeholder="Search standard subjects"
                    aria-label="Search standard Ghana subjects"
                  />
                </div>
                <div className="max-h-72 space-y-4 overflow-y-auto p-3">
                  {standardGroups.map((group) => {
                    const items = visibleTemplates.filter(
                      (template) => template.level === group.key,
                    );
                    if (!items.length) return null;
                    return (
                      <div key={group.key}>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {group.label}
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {items.map((template) => {
                            const added = addedCodes.has(template.code.toUpperCase());
                            const selected =
                              form.code.trim().toUpperCase() === template.code.toUpperCase();
                            return (
                              <button
                                key={template.code}
                                type="button"
                                disabled={added}
                                onClick={() => applyTemplate(template)}
                                className={`flex items-center justify-between gap-2 rounded-surface border px-3 py-2 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 ${
                                  added
                                    ? 'cursor-not-allowed border-border bg-muted opacity-70'
                                    : selected
                                      ? 'border-primary bg-muted'
                                      : 'border-border bg-card hover:bg-muted'
                                }`}
                              >
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-medium text-foreground">
                                    {template.name}
                                  </span>
                                  <span className="block text-xs text-muted-foreground">
                                    {template.code} · {template.shortName} ·{' '}
                                    {GHANA_SUBJECT_LEVEL_LABEL[template.level]}
                                  </span>
                                </span>
                                <span className="shrink-0 text-muted-foreground">
                                  {added ? (
                                    <Badge variant="neutral">Added</Badge>
                                  ) : selected ? (
                                    <Check className="h-4 w-4 text-primary" />
                                  ) : (
                                    <Plus className="h-4 w-4" />
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                  {!visibleTemplates.length && (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                      No standard subject matches “{standardSearch.trim()}”.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Subject name"
            required
            placeholder="Integrated Science"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Code"
            required
            placeholder="SCI"
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Input
            label="Short name"
            placeholder="Science"
            value={form.shortName}
            onChange={(event) => setForm({ ...form, shortName: event.target.value })}
          />
          <Select
            label="Type"
            value={form.subjectType}
            options={SUBJECT_TYPES}
            onChange={(event) => setForm({ ...form, subjectType: event.target.value })}
          />
          <Select
            label="Status"
            value={form.isActive ? 'ACTIVE' : 'INACTIVE'}
            options={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
            onChange={(event) => setForm({ ...form, isActive: event.target.value === 'ACTIVE' })}
          />
        </div>
        <Textarea
          label="Description"
          rows={3}
          placeholder="Optional description"
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />
      </form>
    </Modal>
  );
}
