'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { EmptyState } from '@/components/ui/empty-state';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  ArrowLeft,
  BookOpen,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Loader2,
  PencilLine,
  Plus,
  Power,
  RefreshCw,
  Search,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';

interface Department {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  type: 'ACADEMIC' | 'ADMINISTRATIVE';
  isActive: boolean;
  headStaffId?: string | null;
  headTeacherId?: string | null;
  headStaff?: { id: string; firstName: string; lastName: string } | null;
  headTeacher?: { id: string; firstName: string; lastName: string } | null;
  _count?: {
    staff: number;
    teachers: number;
    positions: number;
    subjects?: number;
    classes?: number;
  };
}

interface DirectoryEntry {
  id: string;
  firstName: string;
  lastName: string;
  type: 'STAFF' | 'TEACHER';
}

interface SubjectOption {
  id: string;
  name: string;
  code: string;
  subjectType?: string;
  isActive?: boolean;
}

interface ClassOption {
  id: string;
  name: string;
  code: string;
  level?: number | string;
  isActive?: boolean;
}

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

export default function DepartmentsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['HR_OFFICER', 'SCHOOL_ADMIN', 'ADMIN'].includes(role));

  const [departments, setDepartments] = useState<Department[]>([]);
  const [people, setPeople] = useState<DirectoryEntry[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [busy, setBusy] = useState('');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [departmentData, directoryData, subjectData, classData] = await Promise.all([
        apiFetch('/hr/departments'),
        apiFetch('/hr/staff').catch(() => []),
        apiFetch('/subjects').catch(() => []),
        apiFetch('/classes').catch(() => []),
      ]);
      setDepartments(asArray<Department>(departmentData));
      setPeople(asArray<DirectoryEntry>(directoryData));
      setSubjects(asArray<SubjectOption>(subjectData));
      setClasses(asArray<ClassOption>(classData));
    } catch (err: any) {
      setDepartments([]);
      setError(err?.message || 'Could not load departments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setDetailError('');
    try {
      const data = await apiFetch(`/hr/departments/${id}`);
      setDetail(data);
      setSelectedSubjectIds((data.subjects || []).map((subject: any) => subject.id));
      setSelectedClassIds((data.classes || []).map((klass: any) => klass.id));
    } catch (err: any) {
      setDetailError(err?.message || 'Could not load department details.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  function openDetail(id: string) {
    setDetailId(id);
    setDetail(null);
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
        department.name.toLowerCase().includes(needle) ||
        department.code.toLowerCase().includes(needle) ||
        (department.description ?? '').toLowerCase().includes(needle)
      );
    });
  }, [departments, search, typeFilter, statusFilter]);

  const stats = useMemo(
    () => ({
      total: departments.length,
      academic: departments.filter((item) => item.type === 'ACADEMIC').length,
      administrative: departments.filter((item) => item.type === 'ADMINISTRATIVE').length,
      active: departments.filter((item) => item.isActive).length,
    }),
    [departments],
  );

  async function toggleStatus(department: Department) {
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
      await load();
      if (detailId === department.id) await loadDetail(department.id);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not update department status.');
    } finally {
      setBusy('');
    }
  }

  async function addMember(memberType: 'TEACHER' | 'STAFF', memberId: string) {
    if (!detailId || !memberId) return;
    setBusy('member-add');
    try {
      const updated = await apiFetch(`/hr/departments/${detailId}/members`, {
        method: 'POST',
        body: JSON.stringify({ memberType, memberId }),
      });
      setDetail(updated);
      showFeedback('SUCCESS', 'Member assigned to department.');
      await load();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not assign member.');
    } finally {
      setBusy('');
    }
  }

  async function removeMember(memberType: 'TEACHER' | 'STAFF', memberId: string) {
    if (!detailId) return;
    setBusy(`member-${memberId}`);
    try {
      const updated = await apiFetch(
        `/hr/departments/${detailId}/members/${memberType}/${memberId}`,
        { method: 'DELETE' },
      );
      setDetail(updated);
      showFeedback('SUCCESS', 'Member removed from department.');
      await load();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not remove member.');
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
      setSelectedSubjectIds((updated.subjects || []).map((item: any) => item.id));
      setSelectedClassIds((updated.classes || []).map((item: any) => item.id));
      showFeedback('SUCCESS', `${kind === 'subjects' ? 'Subjects' : 'Classes'} updated.`);
      await load();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || `Could not update ${kind}.`);
    } finally {
      setBusy('');
    }
  }

  const detailMembers = useMemo(() => {
    const teacherIds = new Set((detail?.teachers || []).map((t: any) => t.id));
    const staffIds = new Set((detail?.staff || []).map((s: any) => s.id));
    return {
      availableTeachers: people.filter((p) => p.type === 'TEACHER' && !teacherIds.has(p.id)),
      availableStaff: people.filter((p) => p.type === 'STAFF' && !staffIds.has(p.id)),
    };
  }, [detail, people]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            href="/dashboard/hr"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-warm-600 hover:text-charcoal-900"
          >
            <ArrowLeft size={14} /> Human resources
          </Link>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-charcoal-900">
            <Building2 className="text-forest-700" size={26} /> Departments
          </h1>
          <p className="mt-1 text-sm font-medium text-warm-500">
            Manage academic and administrative departments, department heads, teachers, staff,
            subjects, classes and performance.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={load}
            disabled={loading}
            leftIcon={<RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />}
          >
            Refresh
          </Button>
          {canManage && (
            <Button size="sm" onClick={() => setCreating(true)} leftIcon={<Plus size={16} />}>
              New department
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Total departments" value={stats.total} icon={<Building2 size={16} />} />
        <StatTile label="Academic" value={stats.academic} icon={<BookOpen size={16} />} />
        <StatTile label="Administrative" value={stats.administrative} icon={<Users size={16} />} />
        <StatTile label="Active" value={stats.active} icon={<CheckCircle2 size={16} />} />
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-warm-200 bg-card p-3 sm:flex-row sm:items-center">
        <div className="flex-1">
          <Input
            type="search"
            aria-label="Search departments"
            placeholder="Search by name, code or description…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            leftIcon={<Search size={16} />}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:w-[340px]">
          <Select
            aria-label="Filter by department type"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            options={[
              { value: 'ALL', label: 'All types' },
              { value: 'ACADEMIC', label: 'Academic' },
              { value: 'ADMINISTRATIVE', label: 'Administrative' },
            ]}
          />
          <Select
            aria-label="Filter by department status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            options={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
              { value: 'ALL', label: 'All statuses' },
            ]}
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm font-semibold text-danger-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={load}>
            Try again
          </Button>
        </div>
      )}

      {loading && departments.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm font-medium text-warm-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading departments…
        </div>
      ) : departments.length === 0 && !error ? (
        <EmptyState
          icon={<Building2 className="h-8 w-8" />}
          title="No departments yet"
          description="Create academic or administrative departments to organise teachers, staff, subjects and classes."
          actionButton={
            canManage ? (
              <Button onClick={() => setCreating(true)} leftIcon={<Plus size={16} />}>
                Create department
              </Button>
            ) : undefined
          }
        />
      ) : visible.length === 0 && !error ? (
        <EmptyState
          icon={<Search className="h-8 w-8" />}
          title="No matching departments"
          description="Try a different search, type or status filter."
          actionButton={
            <Button
              variant="outline"
              onClick={() => {
                setSearch('');
                setTypeFilter('ALL');
                setStatusFilter('ALL');
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((department) => {
            const head = department.headStaff ?? department.headTeacher ?? null;
            const memberCount =
              (department._count?.staff ?? 0) + (department._count?.teachers ?? 0);
            return (
              <section
                key={department.id}
                className={`flex flex-col rounded-2xl border bg-card p-5 shadow-xs transition hover:shadow-sm ${
                  department.isActive ? 'border-warm-200' : 'border-warm-200 opacity-70'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sage-50 text-forest-700">
                    <Building2 size={18} />
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        department.type === 'ACADEMIC'
                          ? 'border-forest-200 bg-forest-50 text-forest-800'
                          : 'border-terracotta-200 bg-terracotta-50 text-terracotta-800'
                      }`}
                    >
                      {department.type === 'ACADEMIC' ? 'Academic' : 'Administrative'}
                    </span>
                    <span className="rounded-md bg-warm-100 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-warm-600">
                      {department.code}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openDetail(department.id)}
                  className="mt-4 text-left"
                >
                  <h2 className="text-base font-bold text-charcoal-900 hover:text-forest-800">
                    {department.name}
                  </h2>
                </button>
                <p className="mt-1 line-clamp-2 min-h-[2rem] text-xs text-warm-500">
                  {department.description || 'No description recorded.'}
                </p>

                <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-ivory-100 pt-4 text-xs">
                  <div className="col-span-2 flex items-center gap-2 text-warm-600">
                    <User size={14} className="text-warm-400" />
                    <dt className="sr-only">Department head</dt>
                    <dd>{head ? personName(head) : 'No head assigned'}</dd>
                  </div>
                  <div className="flex items-center gap-2 text-warm-600">
                    <Users size={14} className="text-warm-400" />
                    <dd>{memberCount} member{memberCount === 1 ? '' : 's'}</dd>
                  </div>
                  <div className="flex items-center gap-2 text-warm-600">
                    <BookOpen size={14} className="text-warm-400" />
                    <dd>{department._count?.subjects ?? 0} subject{(department._count?.subjects ?? 0) === 1 ? '' : 's'}</dd>
                  </div>
                  {!department.isActive && (
                    <div className="col-span-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-warm-500">
                      <Power size={13} /> Inactive department
                    </div>
                  )}
                </dl>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ivory-100 pt-4">
                  <Button size="xs" onClick={() => openDetail(department.id)}>
                    View department
                  </Button>
                  {canManage && (
                    <>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => setEditing(department)}
                        leftIcon={<PencilLine size={12} />}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => toggleStatus(department)}
                        disabled={busy === `status-${department.id}`}
                        leftIcon={<Power size={12} />}
                      >
                        {department.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {(creating || editing) && (
        <DepartmentModal
          department={editing ?? undefined}
          people={people}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={async (saved: any) => {
            setCreating(false);
            setEditing(null);
            await load();
            if (saved?.id && detailId === saved.id) await loadDetail(saved.id);
          }}
        />
      )}

      {detailId && (
        <div className="fixed inset-0 z-[80] flex justify-end">
          <div
            className="absolute inset-0 bg-charcoal-950/40"
            onClick={() => setDetailId(null)}
            aria-hidden="true"
          />
          <aside className="relative flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-warm-200 bg-card shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-warm-200 px-5 py-4">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  {detail?.type === 'ADMINISTRATIVE' ? 'Administrative department' : 'Academic department'}
                </p>
                <h2 className="truncate text-lg font-bold text-charcoal-900">
                  {detail?.name || 'Loading department…'}
                </h2>
                {detail?.code && (
                  <p className="font-mono text-xs font-semibold text-warm-500">{detail.code}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailId(null)}
                className="rounded-lg p-2 text-warm-500 hover:bg-warm-100 hover:text-charcoal-900"
                aria-label="Close department details"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-5">
              {detailLoading && (
                <div className="flex items-center gap-2 py-10 text-sm font-medium text-warm-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading department…
                </div>
              )}
              {detailError && (
                <div className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-xs font-semibold text-danger-600">
                  {detailError}
                </div>
              )}
              {detail && !detailLoading && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        detail.isActive
                          ? 'border-success-200 bg-success-50 text-success-700'
                          : 'border-warm-200 bg-warm-100 text-warm-600'
                      }`}
                    >
                      {detail.isActive ? 'Active' : 'Inactive'}
                    </span>
                    {canManage && (
                      <>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setEditing(detail)}
                          leftIcon={<PencilLine size={12} />}
                        >
                          Edit details
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => toggleStatus(detail)}
                          disabled={busy === `status-${detail.id}`}
                          leftIcon={<Power size={12} />}
                        >
                          {detail.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </>
                    )}
                  </div>

                  {detail.description && (
                    <p className="text-sm text-warm-600">{detail.description}</p>
                  )}

                  {(() => {
                    const performance = detail.performance || {};
                    return (
                      <section className="space-y-3">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-warm-500">
                          Department performance
                        </h3>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <MiniMetric
                            label="Average score"
                            value={
                              performance.averagePercentage == null
                                ? '—'
                                : `${performance.averagePercentage}%`
                            }
                          />
                          <MiniMetric
                            label="Active students"
                            value={performance.activeStudents ?? 0}
                          />
                          <MiniMetric
                            label="Attendance"
                            value={
                              performance.attendanceRate == null
                                ? '—'
                                : `${performance.attendanceRate}%`
                            }
                          />
                          <MiniMetric label="Results" value={performance.resultCount ?? 0} />
                        </div>
                        {(performance.subjectPerformance?.length ?? 0) > 0 && (
                          <div className="overflow-hidden rounded-xl border border-warm-200">
                            <table className="min-w-full divide-y divide-warm-100 text-xs">
                              <thead className="bg-ivory-50">
                                <tr>
                                  <th className="px-3 py-2 text-left font-bold text-warm-600">Subject</th>
                                  <th className="px-3 py-2 text-right font-bold text-warm-600">Average</th>
                                  <th className="px-3 py-2 text-right font-bold text-warm-600">Results</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-warm-100">
                                {performance.subjectPerformance.map((row: any) => (
                                  <tr key={row.subjectId}>
                                    <td className="px-3 py-2 font-semibold text-charcoal-900">
                                      {row.name} <span className="text-warm-400">({row.code})</span>
                                    </td>
                                    <td className="px-3 py-2 text-right">
                                      {row.averagePercentage == null ? '—' : `${row.averagePercentage}%`}
                                    </td>
                                    <td className="px-3 py-2 text-right">{row.resultCount}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {(performance.classPerformance?.length ?? 0) > 0 && (
                          <div className="overflow-hidden rounded-xl border border-warm-200">
                            <table className="min-w-full divide-y divide-warm-100 text-xs">
                              <thead className="bg-ivory-50">
                                <tr>
                                  <th className="px-3 py-2 text-left font-bold text-warm-600">Class</th>
                                  <th className="px-3 py-2 text-right font-bold text-warm-600">Average</th>
                                  <th className="px-3 py-2 text-right font-bold text-warm-600">Results</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-warm-100">
                                {performance.classPerformance.map((row: any) => (
                                  <tr key={row.classId}>
                                    <td className="px-3 py-2 font-semibold text-charcoal-900">
                                      {row.name} <span className="text-warm-400">({row.code})</span>
                                    </td>
                                    <td className="px-3 py-2 text-right">
                                      {row.averagePercentage == null ? '—' : `${row.averagePercentage}%`}
                                    </td>
                                    <td className="px-3 py-2 text-right">{row.resultCount}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </section>
                    );
                  })()}

                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-warm-500">
                        Department head
                      </h3>
                    </div>
                    <div className="rounded-xl border border-warm-200 bg-ivory-50 p-3 text-sm">
                      {detail.headStaff || detail.headTeacher ? (
                        <div className="flex items-center gap-2">
                          <User size={15} className="text-forest-700" />
                          <span className="font-semibold text-charcoal-900">
                            {personName(detail.headStaff || detail.headTeacher)}
                          </span>
                          <span className="text-xs text-warm-500">
                            {detail.headStaff ? 'Staff' : 'Teacher'}
                          </span>
                        </div>
                      ) : (
                        <span className="text-warm-500">No head assigned.</span>
                      )}
                    </div>
                  </section>

                  <section className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-warm-500">
                      Members ({detail.teachers?.length ?? 0} teachers · {detail.staff?.length ?? 0} staff)
                    </h3>

                    {canManage && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <Select
                          aria-label="Assign teacher to department"
                          value=""
                          disabled={busy === 'member-add'}
                          onChange={(event) => {
                            if (event.target.value) {
                              void addMember('TEACHER', event.target.value);
                            }
                          }}
                          options={[
                            { value: '', label: `Add teacher (${detailMembers.availableTeachers.length} available)` },
                            ...detailMembers.availableTeachers.map((person) => ({
                              value: person.id,
                              label: `${personName(person)}`,
                            })),
                          ]}
                        />
                        <Select
                          aria-label="Assign staff to department"
                          value=""
                          disabled={busy === 'member-add'}
                          onChange={(event) => {
                            if (event.target.value) {
                              void addMember('STAFF', event.target.value);
                            }
                          }}
                          options={[
                            { value: '', label: `Add staff (${detailMembers.availableStaff.length} available)` },
                            ...detailMembers.availableStaff.map((person) => ({
                              value: person.id,
                              label: `${personName(person)}`,
                            })),
                          ]}
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {[...(detail.teachers || []).map((item: any) => ({ ...item, memberType: 'TEACHER' as const })),
                        ...(detail.staff || []).map((item: any) => ({ ...item, memberType: 'STAFF' as const }))].map(
                        (member: any) => (
                          <div
                            key={`${member.memberType}-${member.id}`}
                            className="flex items-center justify-between gap-2 rounded-lg border border-warm-200 bg-card px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-charcoal-900">
                                {personName(member)}
                              </p>
                              <p className="truncate text-[11px] text-warm-500">
                                {member.memberType === 'TEACHER' ? 'Teacher' : 'Staff'}
                                {member.employeeId ? ` · ${member.employeeId}` : ''}
                                {member.specialization || member.designation
                                  ? ` · ${member.specialization || member.designation}`
                                  : ''}
                              </p>
                            </div>
                            {canManage && (
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => removeMember(member.memberType, member.id)}
                                disabled={busy === `member-${member.id}`}
                                leftIcon={<Trash2 size={12} />}
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                        ),
                      )}
                      {(detail.teachers?.length ?? 0) + (detail.staff?.length ?? 0) === 0 && (
                        <p className="rounded-lg border border-dashed border-warm-200 p-3 text-xs text-warm-500">
                          No teachers or staff assigned yet.
                        </p>
                      )}
                    </div>
                  </section>

                  {detail.type === 'ACADEMIC' && (
                    <>
                      <section className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-warm-500">
                            Department subjects ({selectedSubjectIds.length})
                          </h3>
                          {canManage && (
                            <Button
                              size="xs"
                              onClick={() => saveAssignments('subjects')}
                              isLoading={busy === 'subjects'}
                            >
                              Save subjects
                            </Button>
                          )}
                        </div>
                        <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-warm-200 p-2 sm:grid-cols-2">
                          {subjects.length === 0 && (
                            <p className="p-2 text-xs text-warm-500">No subjects found.</p>
                          )}
                          {subjects.map((subject) => {
                            const checked = selectedSubjectIds.includes(subject.id);
                            return (
                              <label
                                key={subject.id}
                                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-ivory-50"
                              >
                                <input
                                  type="checkbox"
                                  disabled={!canManage}
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedSubjectIds((prev) =>
                                      checked
                                        ? prev.filter((id) => id !== subject.id)
                                        : [...prev, subject.id],
                                    )
                                  }
                                  className="h-4 w-4 accent-forest-700"
                                />
                                <span className="font-semibold text-charcoal-900">{subject.name}</span>
                                <span className="text-warm-400">{subject.code}</span>
                              </label>
                            );
                          })}
                        </div>
                      </section>

                      <section className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-warm-500">
                            Classes ({selectedClassIds.length})
                          </h3>
                          {canManage && (
                            <Button
                              size="xs"
                              onClick={() => saveAssignments('classes')}
                              isLoading={busy === 'classes'}
                            >
                              Save classes
                            </Button>
                          )}
                        </div>
                        <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-warm-200 p-2 sm:grid-cols-2">
                          {classes.length === 0 && (
                            <p className="p-2 text-xs text-warm-500">No classes found.</p>
                          )}
                          {classes.map((klass) => {
                            const checked = selectedClassIds.includes(klass.id);
                            return (
                              <label
                                key={klass.id}
                                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-ivory-50"
                              >
                                <input
                                  type="checkbox"
                                  disabled={!canManage}
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedClassIds((prev) =>
                                      checked
                                        ? prev.filter((id) => id !== klass.id)
                                        : [...prev, klass.id],
                                    )
                                  }
                                  className="h-4 w-4 accent-forest-700"
                                />
                                <span className="font-semibold text-charcoal-900">{klass.name}</span>
                                <span className="text-warm-400">{klass.code}</span>
                              </label>
                            );
                          })}
                        </div>
                      </section>
                    </>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

function StatTile({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-warm-200 bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">{label}</p>
        <span className="text-forest-700">{icon}</span>
      </div>
      <p className="mt-1 text-2xl font-bold text-charcoal-900">{value}</p>
    </div>
  );
}

function MiniMetric({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-warm-200 bg-ivory-50 p-3">
      <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">{label}</p>
      <p className="mt-0.5 text-lg font-bold text-charcoal-900">{value}</p>
    </div>
  );
}

function DepartmentModal({
  department,
  people,
  onClose,
  onSaved,
}: {
  department?: Department;
  people: DirectoryEntry[];
  onClose: () => void;
  onSaved: (saved?: any) => void;
}) {
  const currentHead = department?.headStaffId
    ? `staff:${department.headStaffId}`
    : department?.headTeacherId
      ? `teacher:${department.headTeacherId}`
      : '';

  const [form, setForm] = useState({
    name: department?.name ?? '',
    code: department?.code ?? '',
    type: department?.type ?? 'ACADEMIC',
    description: department?.description ?? '',
    head: currentHead,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const headOptions = [
    { value: '', label: 'No head assigned' },
    ...people.map((person) => ({
      value: `${person.type === 'STAFF' ? 'staff' : 'teacher'}:${person.id}`,
      label: `${personName(person)} (${person.type === 'STAFF' ? 'Staff' : 'Teacher'})`,
    })),
  ];

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim()) {
      setError('Department name and code are required.');
      return;
    }

    const [headType, headId] = form.head ? form.head.split(':') : ['', ''];
    setSaving(true);
    setError('');
    try {
      const saved = await apiFetch(
        department ? `/hr/departments/${department.id}` : '/hr/departments',
        {
          method: department ? 'PATCH' : 'POST',
          body: JSON.stringify({
            name: form.name.trim(),
            code: form.code.trim().toUpperCase(),
            type: form.type,
            description: form.description.trim() || undefined,
            headStaffId: headType === 'staff' ? headId : null,
            headTeacherId: headType === 'teacher' ? headId : null,
          }),
        },
      );
      showFeedback('SUCCESS', department ? 'Department updated.' : 'Department created.');
      onSaved(saved);
    } catch (err: any) {
      setError(err?.message || 'Could not save the department.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={department ? 'Edit department' : 'New department'}
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="department-form" isLoading={saving}>
            {department ? 'Save changes' : 'Create department'}
          </Button>
        </>
      }
    >
      <form id="department-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-lg bg-danger-50 p-3 text-xs font-semibold text-danger-700">
            {error}
          </p>
        )}
        <Input
          label="Department name *"
          required
          placeholder="e.g. Science, Business, Finance Office"
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Code *"
            required
            placeholder="SCI"
            helperText="2–12 letters, numbers or hyphens; unique per school."
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Select
            label="Department type"
            value={form.type}
            onChange={(event) => setForm({ ...form, type: event.target.value as any })}
            options={[
              { value: 'ACADEMIC', label: 'Academic department' },
              { value: 'ADMINISTRATIVE', label: 'Administrative department' },
            ]}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="department-head" className="block text-xs font-semibold text-charcoal-800">
            Head of department
          </label>
          <Select
            id="department-head"
            placeholder="No head of department"
            value={form.head}
            options={headOptions}
            onChange={(event) => setForm({ ...form, head: event.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <label
            htmlFor="department-description"
            className="block text-xs font-semibold text-charcoal-800"
          >
            Description
          </label>
          <textarea
            id="department-description"
            rows={3}
            className="w-full resize-none rounded-lg border border-warm-300 bg-card p-3 text-sm text-charcoal-900 placeholder:text-warm-400 focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-600/20"
            placeholder="What this department is responsible for."
            value={form.description ?? ''}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
          />
        </div>
      </form>
    </Modal>
  );
}
