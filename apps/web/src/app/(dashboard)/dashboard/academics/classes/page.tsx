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
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
import { StatusBadge } from '@/components/ui/badge';
import { Tabs, TabsContent } from '@/components/ui/tabs';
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
  BookOpen,
  GraduationCap,
  Layers,
  PencilLine,
  Plus,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';

interface Section {
  id: string;
  name: string;
  code: string;
  capacity?: number | null;
  isActive: boolean;
}

interface ClassRow {
  id: string;
  name: string;
  code: string;
  level: number;
  description?: string | null;
  isActive: boolean;
  _count?: { sections: number; enrollments: number };
}

interface Subject {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
}

interface AssignedSubject {
  id: string;
  classId: string;
  subjectId: string;
  sectionId?: string | null;
  subject: Subject;
}

const STATUS_FILTERS = [
  { value: 'ALL', label: 'All classes' },
  { value: 'ACTIVE', label: 'Active only' },
  { value: 'INACTIVE', label: 'Inactive only' },
];

export default function ClassesPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [createOpen, setCreateOpen] = useState(false);
  const [editClass, setEditClass] = useState<ClassRow | null>(null);
  const [detailClass, setDetailClass] = useState<ClassRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/classes');
      setClasses(Array.isArray(data) ? (data as ClassRow[]) : []);
    } catch (err) {
      setClasses([]);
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
    return classes.filter((clazz) => {
      if (statusFilter === 'ACTIVE' && !clazz.isActive) return false;
      if (statusFilter === 'INACTIVE' && clazz.isActive) return false;
      if (!needle) return true;
      return (
        clazz.name.toLowerCase().includes(needle) ||
        clazz.code.toLowerCase().includes(needle) ||
        (clazz.description ?? '').toLowerCase().includes(needle)
      );
    });
  }, [classes, search, statusFilter]);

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

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academics"
        title="Classes"
        description="Grade levels, their streams (sections) and the subjects taught in each class."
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
                Add class
              </Button>
            )}
          </>
        }
      />

      <FilterBar activeCount={activeFilters} onReset={resetFilters}>
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search by class name, code or description"
          aria-label="Search classes"
          containerClassName="sm:w-80"
        />
        <Select
          label="Status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={STATUS_FILTERS}
          className="sm:w-48"
        />
      </FilterBar>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load classes"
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
                    <TableHead>Class</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Level</TableHead>
                    <TableHead>Sections</TableHead>
                    <TableHead>Enrollments</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={7}>
                      {classes.length === 0 ? (
                        <EmptyState
                          icon={<GraduationCap className="h-6 w-6" />}
                          title="No classes yet"
                          description="Add the grade levels this school runs, then add sections and subjects so students can be enrolled."
                          actionButton={
                            canManage ? (
                              <Button
                                size="sm"
                                onClick={() => setCreateOpen(true)}
                                leftIcon={<Plus className="h-4 w-4" />}
                              >
                                Add class
                              </Button>
                            ) : undefined
                          }
                        />
                      ) : (
                        <EmptyState
                          title="No classes match these filters"
                          description="Change the search text or status filter to see other classes."
                          actionButton={
                            <Button variant="outline" size="sm" onClick={resetFilters}>
                              Clear filters
                            </Button>
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    paged.map((clazz) => (
                      <TableRow key={clazz.id}>
                        <TableCell className="max-w-xs">
                          <p className="font-medium text-foreground">{clazz.name}</p>
                          {clazz.description && (
                            <p className="line-clamp-1 text-xs text-muted-foreground">
                              {clazz.description}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {clazz.code}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{clazz.level}</TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                            <Layers className="h-4 w-4 text-muted-foreground" />
                            {clazz._count?.sections ?? 0}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                            <Users className="h-4 w-4 text-muted-foreground" />
                            {clazz._count?.enrollments ?? 0}
                          </span>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={clazz.isActive ? 'ACTIVE' : 'INACTIVE'} />
                        </TableCell>
                        <TableCell align="right">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => setDetailClass(clazz)}
                              leftIcon={<Layers className="h-3.5 w-3.5" />}
                            >
                              Structure
                            </Button>
                            {canManage && (
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => setEditClass(clazz)}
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
        <ClassFormModal
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            void load();
          }}
        />
      )}

      {editClass && (
        <ClassFormModal
          clazz={editClass}
          onClose={() => setEditClass(null)}
          onSaved={() => {
            setEditClass(null);
            void load();
          }}
        />
      )}

      {detailClass && (
        <ClassDetailModal
          clazz={detailClass}
          canManage={canManage}
          onClose={() => setDetailClass(null)}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}

function ClassFormModal({
  clazz,
  onClose,
  onSaved,
}: {
  clazz?: ClassRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = Boolean(clazz);
  const [form, setForm] = useState({
    name: clazz?.name ?? '',
    code: clazz?.code ?? '',
    level: clazz ? String(clazz.level) : '',
    description: clazz?.description ?? '',
    isActive: clazz?.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim()) {
      setError('Class name and code are required.');
      return;
    }
    const parsedLevel = form.level.trim() === '' ? undefined : Number(form.level);
    if (parsedLevel !== undefined && (!Number.isInteger(parsedLevel) || parsedLevel < 0)) {
      setError('Level must be a whole number of zero or more.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch(isEdit ? `/classes/${clazz!.id}` : '/classes', {
        method: isEdit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          // On edit an empty level / description clears the stored value; on
          // create the fields are omitted so the API derives the next level.
          ...(isEdit
            ? { description: form.description.trim(), level: parsedLevel ?? 0 }
            : {
                ...(parsedLevel !== undefined ? { level: parsedLevel } : {}),
                ...(form.description.trim()
                  ? { description: form.description.trim() }
                  : {}),
              }),
          isActive: form.isActive,
        }),
      });
      showFeedback('SUCCESS', isEdit ? 'Class updated.' : 'Class created.');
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
      title={isEdit ? 'Edit class' : 'Add class'}
      size="md"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="class-form" isLoading={saving}>
            {isEdit ? 'Save changes' : 'Create class'}
          </Button>
        </>
      }
    >
      <form id="class-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Class name"
            required
            placeholder="JHS 1"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Code"
            required
            placeholder="JHS1"
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Input
            label="Level"
            type="number"
            min={0}
            step={1}
            placeholder="1"
            helperText="Order used when listing classes."
            value={form.level}
            onChange={(event) => setForm({ ...form, level: event.target.value })}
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
          placeholder="Optional notes about this class"
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />
      </form>
    </Modal>
  );
}

function ClassDetailModal({
  clazz,
  canManage,
  onClose,
  onChanged,
}: {
  clazz: ClassRow;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [tab, setTab] = useState<'sections' | 'subjects'>('sections');
  const [sections, setSections] = useState<Section[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [assigned, setAssigned] = useState<AssignedSubject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [sectionForm, setSectionForm] = useState({ name: '', code: '', capacity: '' });
  const [savingSection, setSavingSection] = useState(false);
  const [sectionError, setSectionError] = useState<string | null>(null);
  const [editSection, setEditSection] = useState<Section | null>(null);

  const [subjectId, setSubjectId] = useState('');
  const [savingSubject, setSavingSubject] = useState(false);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [removalTarget, setRemovalTarget] = useState<AssignedSubject | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sectionData, assignmentData, subjectData] = await Promise.all([
        apiFetch(`/sections/by-class/${clazz.id}`),
        apiFetch(`/class-subjects/by-class/${clazz.id}`),
        apiFetch('/subjects'),
      ]);
      setSections(Array.isArray(sectionData) ? (sectionData as Section[]) : []);
      setAssigned(Array.isArray(assignmentData) ? (assignmentData as AssignedSubject[]) : []);
      setSubjects(Array.isArray(subjectData) ? (subjectData as Subject[]) : []);
    } catch (err) {
      setSections([]);
      setAssigned([]);
      setSubjects([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [clazz.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addSection(event: React.FormEvent) {
    event.preventDefault();
    if (savingSection) return;
    if (!sectionForm.name.trim() || !sectionForm.code.trim()) {
      setSectionError('Section name and code are required.');
      return;
    }
    const capacity = sectionForm.capacity.trim() === '' ? undefined : Number(sectionForm.capacity);
    if (capacity !== undefined && (!Number.isInteger(capacity) || capacity < 1)) {
      setSectionError('Capacity must be a whole number of at least 1.');
      return;
    }

    setSavingSection(true);
    setSectionError(null);
    try {
      await apiFetch('/sections', {
        method: 'POST',
        body: JSON.stringify({
          classId: clazz.id,
          name: sectionForm.name.trim(),
          code: sectionForm.code.trim().toUpperCase(),
          ...(capacity !== undefined ? { capacity } : {}),
        }),
      });
      showFeedback('SUCCESS', 'Section added.');
      setSectionForm({ name: '', code: '', capacity: '' });
      await load();
      onChanged();
    } catch (err) {
      setSectionError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSavingSection(false);
    }
  }

  async function toggleSection(section: Section) {
    if (!canManage) return;
    setBusyId(section.id);
    try {
      await apiFetch(`/sections/${section.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !section.isActive }),
      });
      showFeedback('SUCCESS', `Section ${section.isActive ? 'deactivated' : 'reactivated'}.`);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function assignSubject(event: React.FormEvent) {
    event.preventDefault();
    if (savingSubject) return;
    if (!subjectId) {
      setSubjectError('Select a subject to assign.');
      return;
    }
    setSavingSubject(true);
    setSubjectError(null);
    try {
      await apiFetch('/class-subjects', {
        method: 'POST',
        body: JSON.stringify({ classId: clazz.id, subjectId }),
      });
      showFeedback('SUCCESS', 'Subject assigned to this class.');
      setSubjectId('');
      await load();
    } catch (err) {
      setSubjectError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSavingSubject(false);
    }
  }

  async function confirmRemoveSubject() {
    const assignment = removalTarget;
    if (!assignment) return;
    setBusyId(assignment.id);
    try {
      await apiFetch(`/class-subjects/${assignment.id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', `${assignment.subject.name} removed from ${clazz.name}.`);
      setRemovalTarget(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const unassigned = useMemo(
    () => subjects.filter((subject) => !assigned.some((item) => item.subjectId === subject.id)),
    [subjects, assigned],
  );

  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        title={`${clazz.name} · structure`}
        description={`${clazz.code} · Level ${clazz.level}`}
        size="xl"
      >
        <Tabs
          activeTab={tab}
          onChange={(id) => setTab(id as 'sections' | 'subjects')}
          tabs={[
            {
              id: 'sections',
              label: `Sections (${sections.length})`,
              icon: <Users className="h-4 w-4" />,
            },
            {
              id: 'subjects',
              label: `Subjects (${assigned.length})`,
              icon: <BookOpen className="h-4 w-4" />,
            },
          ]}
        >
          {loading ? (
            <LoadingSpinner label="Loading class structure…" />
          ) : error ? (
            <ErrorState
              title="Could not load the class structure"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void load()}>
                  Try again
                </Button>
              }
            />
          ) : (
            <>
              <TabsContent value="sections" className="space-y-4">
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Section</TableHead>
                        <TableHead>Code</TableHead>
                        <TableHead>Capacity</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead align="right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sections.length === 0 ? (
                        <TableEmptyRow colSpan={5}>
                          <EmptyState
                            title="No sections yet"
                            description="A class can run without streams, but sections let you split large cohorts."
                          />
                        </TableEmptyRow>
                      ) : (
                        sections.map((section) => (
                          <TableRow key={section.id}>
                            <TableCell className="font-medium text-foreground">
                              {section.name}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-muted-foreground">
                              {section.code}
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {section.capacity ? `${section.capacity} seats` : 'No limit set'}
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={section.isActive ? 'ACTIVE' : 'INACTIVE'} />
                            </TableCell>
                            <TableCell align="right">
                              {canManage ? (
                                <div className="flex flex-wrap items-center justify-end gap-2">
                                  <Button
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => setEditSection(section)}
                                    leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                                  >
                                    Edit
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="xs"
                                    onClick={() => void toggleSection(section)}
                                    isLoading={busyId === section.id}
                                  >
                                    {section.isActive ? 'Deactivate' : 'Reactivate'}
                                  </Button>
                                </div>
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

                {canManage && (
                  <form
                    onSubmit={addSection}
                    className="space-y-3 rounded-surface border border-border bg-muted p-4"
                  >
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Add a section
                    </p>
                    {sectionError && <Alert type="error">{sectionError}</Alert>}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <Input
                        label="Name"
                        required
                        placeholder="Section A"
                        value={sectionForm.name}
                        onChange={(event) =>
                          setSectionForm({ ...sectionForm, name: event.target.value })
                        }
                      />
                      <Input
                        label="Code"
                        required
                        placeholder="A"
                        value={sectionForm.code}
                        onChange={(event) =>
                          setSectionForm({ ...sectionForm, code: event.target.value })
                        }
                      />
                      <Input
                        label="Capacity"
                        type="number"
                        min={1}
                        step={1}
                        value={sectionForm.capacity}
                        onChange={(event) =>
                          setSectionForm({ ...sectionForm, capacity: event.target.value })
                        }
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        size="sm"
                        isLoading={savingSection}
                        leftIcon={<Plus className="h-4 w-4" />}
                      >
                        Add section
                      </Button>
                    </div>
                  </form>
                )}
              </TabsContent>

              <TabsContent value="subjects" className="space-y-4">
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Subject</TableHead>
                        <TableHead>Code</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead align="right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {assigned.length === 0 ? (
                        <TableEmptyRow colSpan={4}>
                          <EmptyState
                            title="No subjects assigned"
                            description="Assign the subjects this class is taught so assessments and results can be recorded against them."
                          />
                        </TableEmptyRow>
                      ) : (
                        assigned.map((assignment) => (
                          <TableRow key={assignment.id}>
                            <TableCell className="font-medium text-foreground">
                              {assignment.subject.name}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-muted-foreground">
                              {assignment.subject.code}
                            </TableCell>
                            <TableCell>
                              <StatusBadge
                                status={assignment.subject.isActive ? 'ACTIVE' : 'INACTIVE'}
                              />
                            </TableCell>
                            <TableCell align="right">
                              {canManage ? (
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => setRemovalTarget(assignment)}
                                  isLoading={busyId === assignment.id}
                                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                                >
                                  Remove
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

                {canManage && (
                  <form
                    onSubmit={assignSubject}
                    className="space-y-3 rounded-surface border border-border bg-muted p-4"
                  >
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Assign a subject
                    </p>
                    {subjectError && <Alert type="error">{subjectError}</Alert>}
                    {subjects.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        No subjects exist yet. Create subjects on the Subjects page, then assign
                        them to this class.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        <div className="flex-1">
                          <Select
                            label="Subject"
                            value={subjectId}
                            searchable={unassigned.length > 10}
                            disabled={unassigned.length === 0}
                            placeholder={
                              unassigned.length
                                ? 'Select a subject'
                                : 'Every subject is already assigned'
                            }
                            options={unassigned.map((subject) => ({
                              value: subject.id,
                              label: `${subject.name} (${subject.code})`,
                            }))}
                            onChange={(event) => setSubjectId(event.target.value)}
                          />
                        </div>
                        <Button
                          type="submit"
                          size="sm"
                          isLoading={savingSubject}
                          disabled={unassigned.length === 0}
                          leftIcon={<Plus className="h-4 w-4" />}
                        >
                          Assign
                        </Button>
                      </div>
                    )}
                  </form>
                )}
              </TabsContent>
            </>
          )}
        </Tabs>
      </Modal>

      {editSection && (
        <SectionFormModal
          section={editSection}
          onClose={() => setEditSection(null)}
          onSaved={async () => {
            setEditSection(null);
            await load();
            onChanged();
          }}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(removalTarget)}
        onClose={() => setRemovalTarget(null)}
        onConfirm={() => void confirmRemoveSubject()}
        title="Remove subject from class"
        description={
          removalTarget
            ? `Remove ${removalTarget.subject.name} from ${clazz.name}? Existing results already recorded against it are not deleted.`
            : undefined
        }
        confirmLabel="Remove subject"
        variant="danger"
        isLoading={Boolean(removalTarget) && busyId === removalTarget?.id}
      />
    </>
  );
}

function SectionFormModal({
  section,
  onClose,
  onSaved,
}: {
  section: Section;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState({
    name: section.name,
    code: section.code,
    capacity: section.capacity ? String(section.capacity) : '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim()) {
      setError('Section name and code are required.');
      return;
    }
    const capacity = form.capacity.trim() === '' ? null : Number(form.capacity);
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1)) {
      setError('Capacity must be a whole number of at least 1.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/sections/${section.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          capacity,
        }),
      });
      showFeedback('SUCCESS', 'Section updated.');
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
      title={`Edit section · ${section.name}`}
      size="md"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="section-form" isLoading={saving}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="section-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Name"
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
        </div>
        <Input
          label="Capacity"
          type="number"
          min={1}
          step={1}
          helperText="Leave empty to remove the capacity limit."
          value={form.capacity}
          onChange={(event) => setForm({ ...form, capacity: event.target.value })}
        />
      </form>
    </Modal>
  );
}
