'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Briefcase, PencilLine, Plus, RefreshCw, Users } from 'lucide-react';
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
import { Badge } from '@/components/ui/badge';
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

interface Position {
  id: string;
  name: string;
  description?: string | null;
  departmentId?: string | null;
  department?: { id: string; name: string } | null;
  _count?: { staff: number; teachers: number };
}

interface Department {
  id: string;
  name: string;
}

export default function PositionsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['HR_OFFICER', 'SCHOOL_ADMIN'].includes(role));

  const [positions, setPositions] = useState<Position[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Position | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [positionData, departmentData] = await Promise.all([
        apiFetch('/hr/positions'),
        apiFetch('/hr/departments'),
      ]);
      setPositions(Array.isArray(positionData) ? (positionData as Position[]) : []);
      setDepartments(Array.isArray(departmentData) ? (departmentData as Department[]) : []);
    } catch (err) {
      setPositions([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return positions.filter((position) => {
      if (departmentFilter === 'UNASSIGNED' && position.departmentId) return false;
      if (
        departmentFilter !== 'ALL' &&
        departmentFilter !== 'UNASSIGNED' &&
        position.departmentId !== departmentFilter
      ) {
        return false;
      }
      if (!needle) return true;
      return (
        position.name.toLowerCase().includes(needle) ||
        (position.department?.name ?? '').toLowerCase().includes(needle) ||
        (position.description ?? '').toLowerCase().includes(needle)
      );
    });
  }, [positions, search, departmentFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, departmentFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * pageSize, page * pageSize),
    [visible, page, pageSize],
  );

  const activeFilters = (search.trim() ? 1 : 0) + (departmentFilter !== 'ALL' ? 1 : 0);

  function openCreate() {
    setEditing(null);
    setModalOpen(true);
  }

  function openEdit(position: Position) {
    setEditing(position);
    setModalOpen(true);
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Human resources"
        title="Positions"
        description="Job titles used when employing teachers and support staff."
        actions={
          <>
            <Button
              variant="outline"
              onClick={load}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canManage && (
              <Button onClick={openCreate} leftIcon={<Plus className="h-4 w-4" />}>
                New position
              </Button>
            )}
          </>
        }
      >
        <Link
          href="/dashboard/hr"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to human resources
        </Link>
      </PageHeader>

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setDepartmentFilter('ALL');
        }}
      >
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search by title, department or description"
          aria-label="Search positions"
          containerClassName="sm:w-72"
        />
        <Select
          label="Department"
          value={departmentFilter}
          onChange={(event) => setDepartmentFilter(event.target.value)}
          searchable={departments.length > 10}
          options={[
            { value: 'ALL', label: 'All departments' },
            { value: 'UNASSIGNED', label: 'No department' },
            ...departments.map((department) => ({
              value: department.id,
              label: department.name,
            })),
          ]}
          className="sm:w-56"
        />
      </FilterBar>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load positions"
              description={error}
              action={
                <Button variant="outline" onClick={load}>
                  Try again
                </Button>
              }
            />
          ) : (
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Position</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>People</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      {positions.length === 0 ? (
                        <EmptyState
                          icon={<Briefcase className="h-6 w-6" />}
                          title="No positions defined"
                          description="Create job titles such as Teacher, Bursar or Librarian before recording employment."
                          actionButton={
                            canManage ? (
                              <Button onClick={openCreate} leftIcon={<Plus className="h-4 w-4" />}>
                                Create position
                              </Button>
                            ) : undefined
                          }
                        />
                      ) : (
                        <EmptyState
                          title="No positions match these filters"
                          description="Change the search text or department to see other positions."
                          actionButton={
                            <Button
                              variant="outline"
                              onClick={() => {
                                setSearch('');
                                setDepartmentFilter('ALL');
                              }}
                            >
                              Clear filters
                            </Button>
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    paged.map((position) => {
                      const people = (position._count?.staff ?? 0) + (position._count?.teachers ?? 0);
                      return (
                        <TableRow key={position.id}>
                          <TableCell className="font-medium text-foreground">
                            {position.name}
                          </TableCell>
                          <TableCell>
                            {position.department ? (
                              <Badge variant="neutral">{position.department.name}</Badge>
                            ) : (
                              <span className="text-sm text-muted-foreground">Unassigned</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                              <Users className="h-4 w-4 text-muted-foreground" />
                              {people}
                            </span>
                          </TableCell>
                          <TableCell className="max-w-xs">
                            <span className="line-clamp-2 text-sm text-muted-foreground">
                              {position.description || '—'}
                            </span>
                          </TableCell>
                          <TableCell align="right">
                            {canManage ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openEdit(position)}
                                leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                              >
                                Edit
                              </Button>
                            ) : (
                              <span className="text-sm text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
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

      {modalOpen && (
        <PositionModal
          position={editing ?? undefined}
          departments={departments}
          onClose={() => {
            setModalOpen(false);
            setEditing(null);
          }}
          onSaved={() => {
            setModalOpen(false);
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function PositionModal({
  position,
  departments,
  onClose,
  onSaved,
}: {
  position?: Position;
  departments: Department[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(position?.name ?? '');
  const [departmentId, setDepartmentId] = useState(position?.departmentId ?? '');
  const [description, setDescription] = useState(position?.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setError('Enter a position name.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      // An empty string clears the department / description on update; on create
      // the field is simply omitted.
      await apiFetch(position ? `/hr/positions/${position.id}` : '/hr/positions', {
        method: position ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: name.trim(),
          departmentId: position ? departmentId : departmentId || undefined,
          description: position ? description.trim() : description.trim() || undefined,
        }),
      });
      showFeedback('SUCCESS', position ? 'Position updated.' : 'Position created.');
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
      title={position ? 'Edit position' : 'New position'}
      size="md"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="position-form" isLoading={saving}>
            {position ? 'Save changes' : 'Create position'}
          </Button>
        </>
      }
    >
      <form id="position-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
            {error}
          </p>
        )}
        <Input
          label="Position name"
          required
          placeholder="Senior Science Teacher"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Select
          label="Department"
          value={departmentId}
          onChange={(event) => setDepartmentId(event.target.value)}
          searchable={departments.length > 10}
          options={[
            { value: '', label: 'No department' },
            ...departments.map((department) => ({
              value: department.id,
              label: department.name,
            })),
          ]}
        />
        <Textarea
          label="Description"
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Responsibilities or grade notes for this role."
        />
      </form>
    </Modal>
  );
}
