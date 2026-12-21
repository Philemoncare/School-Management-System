'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  BookOpen,
  Building2,
  PencilLine,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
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
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
import { DepartmentModal } from '@/components/hr/department-modal';

type DetailTab = 'overview' | 'members' | 'subjects' | 'classes' | 'performance';

const DETAIL_TABS: Array<{ id: DetailTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'members', label: 'Members' },
  { id: 'subjects', label: 'Subjects' },
  { id: 'classes', label: 'Classes' },
  { id: 'performance', label: 'Performance' },
];

const TYPE_OPTIONS = [
  { value: 'ALL', label: 'All types' },
  { value: 'ACADEMIC', label: 'Academic' },
  { value: 'ADMINISTRATIVE', label: 'Administrative' },
];

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active only' },
  { value: 'INACTIVE', label: 'Inactive only' },
];

function asArray<T>(value: any): T[] {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.data)) return value.data;
  return [];
}

function personName(person: any) {
  if (!person) return '';
  return `${person.firstName || ''} ${person.lastName || ''}`.trim();
}

function percent(value: unknown) {
  return value == null ? '-' : `${value}%`;
}

export default function DepartmentsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  // Matches the @Roles guards on the department write endpoints.
  const canManage = roles.some((role) => ['HR_OFFICER', 'SCHOOL_ADMIN'].includes(role));

  const [departments, setDepartments] = useState<any[]>([]);
  const [people, setPeople] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [optionsWarning, setOptionsWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<any>(null);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [busy, setBusy] = useState('');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [memberToAdd, setMemberToAdd] = useState('');
  const [headValue, setHeadValue] = useState('');
  const [pendingRemoval, setPendingRemoval] = useState<{
    memberType: 'TEACHER' | 'STAFF';
    memberId: string;
    name: string;
  } | null>(null);
  const [pendingStatus, setPendingStatus] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setOptionsWarning(null);
    try {
      const [departmentData, directoryData, subjectData, classData] = await Promise.all([
        apiFetch('/hr/departments'),
        apiFetch('/hr/staff').catch(() => null),
        apiFetch('/subjects').catch(() => null),
        apiFetch('/classes').catch(() => null),
      ]);
      setDepartments(asArray(departmentData));
      setPeople(asArray(directoryData));
      setSubjects(asArray(subjectData));
      setClasses(asArray(classData));

      const missing: string[] = [];
      if (!Array.isArray(directoryData)) missing.push('the staff directory');
      if (!Array.isArray(subjectData)) missing.push('subjects');
      if (!Array.isArray(classData)) missing.push('classes');
      setOptionsWarning(
        missing.length
          ? `Could not load ${missing.join(', ')}. Assignment controls that need them are disabled.`
          : null,
      );
    } catch (err) {
      setDepartments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const data = await apiFetch(`/hr/departments/${id}`);
      setDetail(data);
      setSelectedSubjectIds((data?.subjects || []).map((subject: any) => subject.id));
      setSelectedClassIds((data?.classes || []).map((klass: any) => klass.id));
      setHeadValue(
        data?.headStaffId
          ? `staff:${data.headStaffId}`
          : data?.headTeacherId
            ? `teacher:${data.headTeacherId}`
            : '',
      );
      setMemberToAdd('');
    } catch (err) {
      setDetail(null);
      setDetailError(ApiError.getStandardErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  function openDetail(id: string) {
    setDetailId(id);
    setDetail(null);
    setDetailTab('overview');
    void loadDetail(id);
  }

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return departments.filter((department) => {
      if (typeFilter !== 'ALL' && department.type !== typeFilter) return false;
      if (statusFilter === 'ACTIVE' && !department.isActive) return false;
      if (statusFilter === 'INACTIVE' && department.isActive) return false;
      if (!needle) return true;
      return (
        String(department.name ?? '')
          .toLowerCase()
          .includes(needle) ||
        String(department.code ?? '')
          .toLowerCase()
          .includes(needle) ||
        String(department.description ?? '')
          .toLowerCase()
          .includes(needle)
      );
    });
  }, [departments, search, typeFilter, statusFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * pageSize, page * pageSize),
    [visible, page, pageSize],
  );

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, statusFilter]);

  const stats = useMemo(
    () => ({
      total: departments.length,
      academic: departments.filter((item) => item.type === 'ACADEMIC').length,
      administrative: departments.filter((item) => item.type === 'ADMINISTRATIVE').length,
      active: departments.filter((item) => item.isActive).length,
    }),
    [departments],
  );

  const activeFilters =
    (search.trim() ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0);

  const memberOptions = useMemo(() => {
    const teacherIds = new Set((detail?.teachers || []).map((item: any) => item.id));
    const staffIds = new Set((detail?.staff || []).map((item: any) => item.id));
    return people
      .filter(
        (person) =>
          !(person.type === 'TEACHER' ? teacherIds.has(person.id) : staffIds.has(person.id)),
      )
      .map((person) => ({
        value: `${person.type}:${person.id}`,
        label: `${personName(person)} (${person.type === 'TEACHER' ? 'Teacher' : 'Staff'})`,
        description: person.employeeId || undefined,
      }));
  }, [detail, people]);

  const headOptions = useMemo(
    () => [
      { value: '', label: 'No head assigned' },
      ...people.map((person) => ({
        value: `${person.type === 'STAFF' ? 'staff' : 'teacher'}:${person.id}`,
        label: `${personName(person)} (${person.type === 'STAFF' ? 'Staff' : 'Teacher'})`,
        description: person.employeeId || undefined,
      })),
    ],
    [people],
  );

  async function toggleStatus(department: any) {
    setBusy(`status-${department.id}`);
    try {
      await apiFetch(`/hr/departments/${department.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !department.isActive }),
      });
      showFeedback(
        'SUCCESS',
        `${department.name} ${department.isActive ? 'deactivated' : 'activated'}.`,
      );
      setPendingStatus(null);
      await load();
      if (detailId === department.id) await loadDetail(department.id);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function saveHead() {
    if (!detailId) return;
    const [headType, headId] = headValue ? headValue.split(':') : ['', ''];
    setBusy('head');
    try {
      const updated = await apiFetch(`/hr/departments/${detailId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          // Empty strings clear the head on both sides.
          headStaffId: headType === 'staff' ? headId : '',
          headTeacherId: headType === 'teacher' ? headId : '',
        }),
      });
      setDetail(updated);
      setHeadValue(
        updated?.headStaffId
          ? `staff:${updated.headStaffId}`
          : updated?.headTeacherId
            ? `teacher:${updated.headTeacherId}`
            : '',
      );
      showFeedback('SUCCESS', 'Head of department updated.');
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function addMember() {
    if (!detailId || !memberToAdd) return;
    const [memberType, memberId] = memberToAdd.split(':') as ['TEACHER' | 'STAFF', string];
    setBusy('member-add');
    try {
      const updated = await apiFetch(`/hr/departments/${detailId}/members`, {
        method: 'POST',
        body: JSON.stringify({ memberType, memberId }),
      });
      setDetail(updated);
      setMemberToAdd('');
      showFeedback('SUCCESS', 'Member assigned to department.');
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function removeMember() {
    if (!detailId || !pendingRemoval) return;
    setBusy(`member-${pendingRemoval.memberId}`);
    try {
      const updated = await apiFetch(
        `/hr/departments/${detailId}/members/${pendingRemoval.memberType}/${pendingRemoval.memberId}`,
        { method: 'DELETE' },
      );
      setDetail(updated);
      showFeedback('SUCCESS', 'Member removed from department.');
      setPendingRemoval(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function saveAssignments(kind: 'subjects' | 'classes') {
    if (!detailId) return;
    setBusy(kind);
    try {
      const updated = await apiFetch(`/hr/departments/${detailId}/${kind}`, {
        method: 'PUT',
        body: JSON.stringify(
          kind === 'subjects'
            ? { subjectIds: selectedSubjectIds }
            : { classIds: selectedClassIds },
        ),
      });
      setDetail(updated);
      setSelectedSubjectIds((updated?.subjects || []).map((item: any) => item.id));
      setSelectedClassIds((updated?.classes || []).map((item: any) => item.id));
      showFeedback('SUCCESS', `${kind === 'subjects' ? 'Subjects' : 'Classes'} updated.`);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  function toggleSelection(
    id: string,
    selected: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
  ) {
    setter(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  }

  const detailMembers = useMemo(() => {
    const teachers = (detail?.teachers || []).map((item: any) => ({ ...item, memberType: 'TEACHER' }));
    const staff = (detail?.staff || []).map((item: any) => ({ ...item, memberType: 'STAFF' }));
    return [...teachers, ...staff].sort((a, b) =>
      personName(a).localeCompare(personName(b)),
    );
  }, [detail]);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Human resources"
        title="Departments"
        description="Organise teaching and administrative departments, their heads, members, subjects and classes."
        actions={
          <>
            <Link href="/dashboard/hr">
              <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                HR overview
              </Button>
            </Link>
            <Button
              variant="outline"
              onClick={load}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canManage && (
              <Button onClick={() => setCreating(true)} leftIcon={<Plus className="h-4 w-4" />}>
                New department
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Departments" value={stats.total} icon={<Building2 className="h-4 w-4" />} />
        <MetricCard label="Academic" value={stats.academic} icon={<BookOpen className="h-4 w-4" />} />
        <MetricCard label="Administrative" value={stats.administrative} icon={<Users className="h-4 w-4" />} />
        <MetricCard label="Active" value={stats.active} icon={<Power className="h-4 w-4" />} />
      </div>

      {optionsWarning && (
        <Alert type="warning" title="Some reference data is unavailable">
          {optionsWarning}
        </Alert>
      )}

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setTypeFilter('ALL');
          setStatusFilter('ALL');
        }}
      >
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search departments"
          aria-label="Search departments"
          containerClassName="sm:w-72"
        />
        <Select
          label="Type"
          value={typeFilter}
          options={TYPE_OPTIONS}
          onChange={(event) => setTypeFilter(event.target.value)}
          className="sm:w-48"
        />
        <Select
          label="Status"
          value={statusFilter}
          options={STATUS_OPTIONS}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="sm:w-48"
        />
      </FilterBar>

      <Card>
        <CardHeader>
          <CardTitle>Department directory</CardTitle>
          <CardDescription>
            {visible.length} department{visible.length === 1 ? '' : 's'} match the current filters.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load departments"
              description={error}
              action={
                <Button variant="outline" onClick={load}>
                  Try again
                </Button>
              }
            />
          ) : (
            <>
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Department</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Head</TableHead>
                      <TableHead align="right">Members</TableHead>
                      <TableHead align="right">Subjects</TableHead>
                      <TableHead align="right">Classes</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paged.length ? (
                      paged.map((department) => (
                        <TableRow key={department.id}>
                          <TableCell>
                            <p className="font-medium text-foreground">{department.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {department.code}
                              {department.description ? ` · ${department.description}` : ''}
                            </p>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {humanizeStatus(department.type)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {personName(department.headStaff || department.headTeacher) ||
                              'Not assigned'}
                          </TableCell>
                          <TableCell align="right" className="text-foreground">
                            {Number(department._count?.teachers ?? 0) +
                              Number(department._count?.staff ?? 0)}
                          </TableCell>
                          <TableCell align="right" className="text-foreground">
                            {Number(department._count?.subjects ?? 0)}
                          </TableCell>
                          <TableCell align="right" className="text-foreground">
                            {Number(department._count?.classes ?? 0)}
                          </TableCell>
                          <TableCell>
                            <StatusBadge
                              status={department.isActive ? 'ACTIVE' : 'INACTIVE'}
                              label={department.isActive ? 'Active' : 'Inactive'}
                            />
                          </TableCell>
                          <TableCell align="right">
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="ghost" onClick={() => openDetail(department.id)}>
                                Open
                              </Button>
                              {canManage && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setEditing(department)}
                                    leftIcon={<PencilLine className="h-4 w-4" />}
                                  >
                                    Edit
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    isLoading={busy === `status-${department.id}`}
                                    onClick={() => setPendingStatus(department)}
                                    leftIcon={<Power className="h-4 w-4" />}
                                  >
                                    {department.isActive ? 'Deactivate' : 'Activate'}
                                  </Button>
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableEmptyRow colSpan={8}>
                        <EmptyState
                          icon={<Building2 className="h-6 w-6" />}
                          title="No departments found"
                          description={
                            activeFilters
                              ? 'No department matches the current filters.'
                              : 'Create the first department to organise staff and subjects.'
                          }
                          actionButton={
                            canManage && !activeFilters ? (
                              <Button onClick={() => setCreating(true)}>New department</Button>
                            ) : undefined
                          }
                        />
                      </TableEmptyRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>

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
            </>
          )}
        </CardContent>
      </Card>

      {(creating || editing) && (
        <DepartmentModal
          isOpen
          department={editing}
          people={people}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={async (saved) => {
            setCreating(false);
            setEditing(null);
            await load();
            if (saved?.id && detailId === saved.id) await loadDetail(saved.id);
          }}
        />
      )}

      {detailId && (
        <Modal
          isOpen
          onClose={() => setDetailId(null)}
          title={detail?.name || 'Department'}
          description={detail ? `${detail.code} · ${humanizeStatus(detail.type)}` : undefined}
          size="xl"
        >
          {detailLoading ? (
            <SkeletonTable rows={6} />
          ) : detailError || !detail ? (
            <ErrorState
              title="Could not load this department"
              description={detailError || 'Department not found.'}
              action={
                <Button variant="outline" onClick={() => loadDetail(detailId)}>
                  Try again
                </Button>
              }
            />
          ) : (
            <Tabs
              tabs={DETAIL_TABS}
              activeTab={detailTab}
              onChange={(id) => setDetailTab(id as DetailTab)}
            >
              <TabsContent value="overview">
                <div className="space-y-5">
                  <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Status
                      </dt>
                      <dd className="mt-1">
                        <StatusBadge
                          status={detail.isActive ? 'ACTIVE' : 'INACTIVE'}
                          label={detail.isActive ? 'Active' : 'Inactive'}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Members
                      </dt>
                      <dd className="mt-1 text-sm text-foreground">
                        {Number(detail._count?.teachers ?? 0)} teachers ·{' '}
                        {Number(detail._count?.staff ?? 0)} staff
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Positions
                      </dt>
                      <dd className="mt-1 text-sm text-foreground">
                        {Number(detail._count?.positions ?? 0)}
                      </dd>
                    </div>
                  </dl>

                  {detail.description && (
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Description
                      </p>
                      <p className="mt-1 text-sm text-foreground">{detail.description}</p>
                    </div>
                  )}

                  <div className="border-t border-border pt-4">
                    <p className="text-sm font-semibold text-foreground">Head of department</p>
                    {canManage ? (
                      <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-end">
                        <Select
                          label="Head"
                          value={headValue}
                          searchable={headOptions.length > 10}
                          disabled={people.length === 0}
                          placeholder={people.length === 0 ? 'Directory unavailable' : 'No head assigned'}
                          options={headOptions}
                          onChange={(event) => setHeadValue(event.target.value)}
                          className="sm:w-80"
                        />
                        <Button onClick={saveHead} isLoading={busy === 'head'}>
                          Save head
                        </Button>
                      </div>
                    ) : (
                      <p className="mt-1 text-sm text-foreground">
                        {personName(detail.headStaff || detail.headTeacher) || 'Not assigned'}
                      </p>
                    )}
                  </div>

                  {detail.positions?.length > 0 && (
                    <div className="border-t border-border pt-4">
                      <p className="text-sm font-semibold text-foreground">Positions</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {detail.positions.map((position: any) => (
                          <Badge key={position.id} variant="neutral">
                            {position.name}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="members">
                <div className="space-y-4">
                  {canManage && (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                      <Select
                        label="Add a member"
                        value={memberToAdd}
                        searchable={memberOptions.length > 10}
                        disabled={memberOptions.length === 0}
                        placeholder={
                          memberOptions.length === 0
                            ? 'Everyone is already assigned'
                            : 'Select a teacher or staff member'
                        }
                        options={memberOptions}
                        onChange={(event) => setMemberToAdd(event.target.value)}
                        className="sm:w-80"
                      />
                      <Button
                        onClick={addMember}
                        disabled={!memberToAdd}
                        isLoading={busy === 'member-add'}
                      >
                        Add member
                      </Button>
                    </div>
                  )}

                  <TableContainer>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Name</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Role</TableHead>
                          <TableHead>Status</TableHead>
                          {canManage && <TableHead align="right">Action</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detailMembers.length ? (
                          detailMembers.map((member: any) => (
                            <TableRow key={`${member.memberType}-${member.id}`}>
                              <TableCell>
                                <p className="font-medium text-foreground">{personName(member)}</p>
                                <p className="text-xs text-muted-foreground">
                                  {member.employeeId || '-'}
                                </p>
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {member.memberType === 'TEACHER' ? 'Teacher' : 'Staff'}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {member.specialization || member.designation || '-'}
                              </TableCell>
                              <TableCell>
                                <StatusBadge status={member.status} />
                              </TableCell>
                              {canManage && (
                                <TableCell align="right">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    isLoading={busy === `member-${member.id}`}
                                    onClick={() =>
                                      setPendingRemoval({
                                        memberType: member.memberType,
                                        memberId: member.id,
                                        name: personName(member),
                                      })
                                    }
                                    leftIcon={<Trash2 className="h-4 w-4" />}
                                  >
                                    Remove
                                  </Button>
                                </TableCell>
                              )}
                            </TableRow>
                          ))
                        ) : (
                          <TableEmptyRow colSpan={canManage ? 5 : 4}>
                            <EmptyState
                              icon={<Users className="h-6 w-6" />}
                              title="No members yet"
                              description="Assign teachers and staff to this department."
                            />
                          </TableEmptyRow>
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </div>
              </TabsContent>

              <TabsContent value="subjects">
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Tick the subjects this department owns. Saving replaces the current selection.
                  </p>
                  {subjects.length === 0 ? (
                    <EmptyState
                      icon={<BookOpen className="h-6 w-6" />}
                      title="Subjects are unavailable"
                      description="The subject list could not be loaded, so assignments cannot be changed here."
                    />
                  ) : (
                    <>
                      <div className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                        {subjects.map((subject: any) => {
                          const checked = selectedSubjectIds.includes(subject.id);
                          return (
                            <label
                              key={subject.id}
                              className={`flex cursor-pointer items-start gap-2.5 rounded-control border px-3 py-2.5 text-sm transition-colors ${
                                checked
                                  ? 'border-primary bg-primary/5'
                                  : 'border-border bg-card hover:bg-muted'
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4"
                                checked={checked}
                                disabled={!canManage}
                                onChange={() =>
                                  toggleSelection(
                                    subject.id,
                                    selectedSubjectIds,
                                    setSelectedSubjectIds,
                                  )
                                }
                              />
                              <span className="min-w-0">
                                <span className="block font-medium text-foreground">
                                  {subject.name}
                                </span>
                                <span className="block text-xs text-muted-foreground">
                                  {subject.code}
                                  {subject.isActive === false ? ' · Inactive' : ''}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      {canManage && (
                        <div className="flex justify-end">
                          <Button
                            onClick={() => saveAssignments('subjects')}
                            isLoading={busy === 'subjects'}
                          >
                            Save subjects
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="classes">
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Tick the classes this department oversees. Saving replaces the current selection.
                  </p>
                  {classes.length === 0 ? (
                    <EmptyState
                      icon={<Building2 className="h-6 w-6" />}
                      title="Classes are unavailable"
                      description="The class list could not be loaded, so assignments cannot be changed here."
                    />
                  ) : (
                    <>
                      <div className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                        {classes.map((klass: any) => {
                          const checked = selectedClassIds.includes(klass.id);
                          return (
                            <label
                              key={klass.id}
                              className={`flex cursor-pointer items-start gap-2.5 rounded-control border px-3 py-2.5 text-sm transition-colors ${
                                checked
                                  ? 'border-primary bg-primary/5'
                                  : 'border-border bg-card hover:bg-muted'
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4"
                                checked={checked}
                                disabled={!canManage}
                                onChange={() =>
                                  toggleSelection(klass.id, selectedClassIds, setSelectedClassIds)
                                }
                              />
                              <span className="min-w-0">
                                <span className="block font-medium text-foreground">
                                  {klass.name}
                                </span>
                                <span className="block text-xs text-muted-foreground">
                                  {klass.code}
                                  {klass.isActive === false ? ' · Inactive' : ''}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      {canManage && (
                        <div className="flex justify-end">
                          <Button
                            onClick={() => saveAssignments('classes')}
                            isLoading={busy === 'classes'}
                          >
                            Save classes
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="performance">
                <div className="space-y-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <MetricCard
                      label="Average score"
                      value={percent(detail.performance?.averagePercentage)}
                    />
                    <MetricCard
                      label="Attendance rate"
                      value={percent(detail.performance?.attendanceRate)}
                    />
                    <MetricCard
                      label="Active students"
                      value={Number(detail.performance?.activeStudents ?? 0)}
                    />
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-foreground">
                      Subject performance
                    </h3>
                    <TableContainer>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Subject</TableHead>
                            <TableHead align="right">Average</TableHead>
                            <TableHead align="right">Results</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {detail.performance?.subjectPerformance?.length ? (
                            detail.performance.subjectPerformance.map((row: any) => (
                              <TableRow key={row.subjectId}>
                                <TableCell className="text-foreground">{row.name}</TableCell>
                                <TableCell align="right" className="text-foreground">
                                  {percent(row.averagePercentage)}
                                </TableCell>
                                <TableCell align="right" className="text-muted-foreground">
                                  {Number(row.resultCount ?? 0)}
                                </TableCell>
                              </TableRow>
                            ))
                          ) : (
                            <TableEmptyRow colSpan={3}>
                              <EmptyState
                                title="No subject results yet"
                                description="Approved results for this department's subjects appear here."
                              />
                            </TableEmptyRow>
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-foreground">
                      Class performance
                    </h3>
                    <TableContainer>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Class</TableHead>
                            <TableHead align="right">Average</TableHead>
                            <TableHead align="right">Results</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {detail.performance?.classPerformance?.length ? (
                            detail.performance.classPerformance.map((row: any) => (
                              <TableRow key={row.classId}>
                                <TableCell className="text-foreground">{row.name}</TableCell>
                                <TableCell align="right" className="text-foreground">
                                  {percent(row.averagePercentage)}
                                </TableCell>
                                <TableCell align="right" className="text-muted-foreground">
                                  {Number(row.resultCount ?? 0)}
                                </TableCell>
                              </TableRow>
                            ))
                          ) : (
                            <TableEmptyRow colSpan={3}>
                              <EmptyState
                                title="No class results yet"
                                description="Approved results for this department's classes appear here."
                              />
                            </TableEmptyRow>
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          )}
        </Modal>
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingRemoval)}
        onClose={() => (busy.startsWith('member-') ? undefined : setPendingRemoval(null))}
        onConfirm={removeMember}
        title={`Remove ${pendingRemoval?.name ?? 'member'}?`}
        description="The person stays in the school directory but is no longer part of this department."
        confirmLabel="Remove"
        variant="danger"
        isLoading={busy.startsWith('member-')}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingStatus)}
        onClose={() => setPendingStatus(null)}
        onConfirm={() => (pendingStatus ? toggleStatus(pendingStatus) : undefined)}
        title={
          pendingStatus?.isActive
            ? `Deactivate ${pendingStatus.name}?`
            : `Activate ${pendingStatus?.name ?? 'department'}?`
        }
        description={
          pendingStatus?.isActive
            ? 'Inactive departments stay on record but are hidden from new assignments.'
            : 'The department becomes available for assignments again.'
        }
        confirmLabel={pendingStatus?.isActive ? 'Deactivate' : 'Activate'}
        variant={pendingStatus?.isActive ? 'danger' : 'primary'}
        isLoading={Boolean(pendingStatus) && busy === `status-${pendingStatus?.id}`}
      />
    </div>
  );
}

function MetricCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          {icon && <span className="text-muted-foreground">{icon}</span>}
        </div>
        <p className="mt-2 text-2xl font-semibold text-foreground">{value}</p>
      </CardContent>
    </Card>
  );
}
