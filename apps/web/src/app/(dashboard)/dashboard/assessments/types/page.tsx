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
import { ArrowLeft, Layers, PencilLine, Plus, RefreshCw } from 'lucide-react';

const PAGE_SIZE = 10;

/** Values of the `AssessmentCategory` enum in apps/api/prisma/schema.prisma. */
const CATEGORIES = [
  'CONTINUOUS_ASSESSMENT',
  'CLASS_TEST',
  'QUIZ',
  'ASSIGNMENT',
  'PROJECT',
  'PRACTICAL',
  'ORAL',
  'COURSEWORK',
  'MIDTERM',
  'MOCK',
  'FINAL_EXAM',
  'OTHER',
];

interface AssessmentType {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  category: string;
  isActive: boolean;
  schoolId?: string | null;
}

export default function AssessmentTypesPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [types, setTypes] = useState<AssessmentType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editType, setEditType] = useState<AssessmentType | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingToggle, setPendingToggle] = useState<AssessmentType | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/assessments/types');
      setTypes(Array.isArray(data) ? data : []);
    } catch (err) {
      setTypes([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void load();
  }, [activeSchoolId, load]);

  async function toggleActive(type: AssessmentType) {
    if (!canManage || !type.schoolId) return;
    setBusyId(type.id);
    try {
      await apiFetch(`/assessments/types/${type.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !type.isActive }),
      });
      showFeedback(
        'SUCCESS',
        type.isActive
          ? `"${type.name}" is no longer offered when creating assessments.`
          : `"${type.name}" is available again.`,
      );
      setPendingToggle(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return types.filter((type) => {
      if (categoryFilter && type.category !== categoryFilter) return false;
      if (statusFilter === 'ACTIVE' && !type.isActive) return false;
      if (statusFilter === 'INACTIVE' && type.isActive) return false;
      if (!needle) return true;
      return (
        type.name.toLowerCase().includes(needle) ||
        type.code.toLowerCase().includes(needle) ||
        (type.description ?? '').toLowerCase().includes(needle) ||
        type.category.toLowerCase().includes(needle)
      );
    });
  }, [types, search, categoryFilter, statusFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visible, page],
  );

  useEffect(() => {
    setPage(1);
  }, [search, categoryFilter, statusFilter]);

  const activeFilters = (search ? 1 : 0) + (categoryFilter ? 1 : 0) + (statusFilter ? 1 : 0);
  const schoolOwned = types.filter((type) => Boolean(type.schoolId)).length;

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
        title="Evaluation types"
        description="Categories used when creating assessments, such as an examination, a quiz or continuous assessment."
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
                New category
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-overline">Types</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{types.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">Available to this school</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">School owned</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{schoolOwned}</p>
          <p className="mt-1 text-xs text-muted-foreground">Editable by your school</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Active</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">
            {types.filter((type) => type.isActive).length}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Offered when creating assessments</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Inactive</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">
            {types.filter((type) => !type.isActive).length}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Hidden from new assessments</p>
        </Card>
      </div>

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setCategoryFilter('');
          setStatusFilter('');
        }}
      >
        <div className="w-full sm:w-72">
          <SearchField
            value={search}
            onValueChange={setSearch}
            placeholder="Search name, code or description…"
            aria-label="Search evaluation types"
          />
        </div>
        <div className="w-full sm:w-56">
          <Select
            label="Category"
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            options={[
              { value: '', label: 'All categories' },
              ...CATEGORIES.map((category) => ({ value: category, label: humanizeStatus(category) })),
            ]}
          />
        </div>
        <div className="w-full sm:w-40">
          <Select
            label="Status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            options={[
              { value: '', label: 'All statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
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
            title="Evaluation types could not be loaded"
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
            icon={<Layers className="h-6 w-6" />}
            title={activeFilters ? 'No matching categories' : 'No evaluation types yet'}
            description={
              activeFilters
                ? 'Clear the filters or try a different search.'
                : 'Create categories such as Exam, Quiz or Assignment before creating assessments.'
            }
            actionButton={
              activeFilters ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setCategoryFilter('');
                    setStatusFilter('');
                  }}
                >
                  Clear filters
                </Button>
              ) : canManage ? (
                <Button onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                  New category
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
                    <TableHead>Name &amp; code</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      <EmptyState
                        icon={<Layers className="h-6 w-6" />}
                        title="No categories on this page"
                        description="Go back to an earlier page or clear the filters."
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((type) => (
                      <TableRow key={type.id}>
                        <TableCell className="font-medium text-foreground">
                          {type.name}
                          <span className="block font-mono text-xs text-muted-foreground">
                            {type.code}
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {humanizeStatus(type.category)}
                        </TableCell>
                        <TableCell className="max-w-xs text-muted-foreground">
                          <span className="line-clamp-2">{type.description || 'No description'}</span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {type.schoolId ? 'This school' : 'System default'}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={type.isActive ? 'ACTIVE' : 'INACTIVE'} />
                        </TableCell>
                        <TableCell align="right">
                          {!type.schoolId ? (
                            <span className="text-xs text-muted-foreground">Read-only</span>
                          ) : canManage ? (
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <Button
                                variant="outline"
                                size="xs"
                                leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                                onClick={() => setEditType(type)}
                              >
                                Edit
                              </Button>
                              <Button
                                variant="ghost"
                                size="xs"
                                isLoading={busyId === type.id}
                                onClick={() => setPendingToggle(type)}
                              >
                                {type.isActive ? 'Deactivate' : 'Reactivate'}
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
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
        <TypeFormModal
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            void load();
          }}
        />
      )}

      {editType && (
        <TypeFormModal
          type={editType}
          onClose={() => setEditType(null)}
          onSaved={() => {
            setEditType(null);
            void load();
          }}
        />
      )}

      {pendingToggle && (
        <ConfirmDialog
          isOpen
          onClose={() => setPendingToggle(null)}
          onConfirm={() => void toggleActive(pendingToggle)}
          title={pendingToggle.isActive ? 'Deactivate this category?' : 'Reactivate this category?'}
          description={
            pendingToggle.isActive
              ? `"${pendingToggle.name}" will no longer be offered when creating new assessments. Existing assessments keep their type.`
              : `"${pendingToggle.name}" will be offered again when creating assessments.`
          }
          confirmLabel={pendingToggle.isActive ? 'Deactivate' : 'Reactivate'}
          isLoading={busyId === pendingToggle.id}
        />
      )}
    </div>
  );
}

function TypeFormModal({
  type,
  onClose,
  onSaved,
}: {
  type?: AssessmentType;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    name: type?.name ?? '',
    code: type?.code ?? '',
    description: type?.description ?? '',
    category: type?.category ?? 'CONTINUOUS_ASSESSMENT',
    isActive: type?.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim()) {
      setError('Name and code are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch(type ? `/assessments/types/${type.id}` : '/assessments/types', {
        method: type ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          // `null` clears the description; `undefined` would be ignored and
          // silently keep the old text.
          description: form.description.trim() || null,
          category: form.category,
          isActive: form.isActive,
        }),
      });
      showFeedback('SUCCESS', type ? 'Evaluation type updated.' : 'Evaluation type created.');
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
      title={type ? 'Edit evaluation type' : 'New evaluation type'}
      description="The category decides how the assessment is grouped in reports. It can be changed later."
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="assessment-type-form" isLoading={saving}>
            {type ? 'Save changes' : 'Create type'}
          </Button>
        </>
      }
    >
      <form id="assessment-type-form" onSubmit={submit} className="space-y-4">
        {error && (
          <Alert type="error" title="This category could not be saved">
            {error}
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Name"
            required
            placeholder="Mid-term examination"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Code"
            required
            placeholder="MIDTERM"
            helperText="Must be unique within the school."
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Select
            label="Category"
            value={form.category}
            onChange={(event) => setForm({ ...form, category: event.target.value })}
            options={CATEGORIES.map((category) => ({
              value: category,
              label: humanizeStatus(category),
            }))}
          />
          <Select
            label="Status"
            value={form.isActive ? 'ACTIVE' : 'INACTIVE'}
            helperText="Inactive types are hidden when creating assessments."
            onChange={(event) => setForm({ ...form, isActive: event.target.value === 'ACTIVE' })}
            options={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
          />
        </div>

        <Textarea
          label="Description"
          rows={3}
          placeholder="Optional description shown to staff"
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />
      </form>
    </Modal>
  );
}
