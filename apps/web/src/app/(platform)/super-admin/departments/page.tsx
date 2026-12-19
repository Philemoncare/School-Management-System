'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import {
  AlertCircle,
  BookOpen,
  Building2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GraduationCap,
  Loader2,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';

interface DepartmentRow {
  id: string;
  name: string;
  code: string;
  type: 'ACADEMIC' | 'ADMINISTRATIVE';
  isActive: boolean;
  school?: { id: string; name: string; code?: string; status?: string } | null;
  headTeacher?: { id: string; firstName: string; lastName: string } | null;
  headStaff?: { id: string; firstName: string; lastName: string } | null;
  _count?: { staff: number; teachers: number; positions: number; subjects?: number; classes?: number };
}

function personName(person: any) {
  if (!person) return '';
  return `${person.firstName || ''} ${person.lastName || ''}`.trim();
}

export default function SuperAdminDepartmentsPage() {
  const [data, setData] = useState<any>({ items: [], total: 0, summary: {}, schools: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const take = 25;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({
        skip: String((page - 1) * take),
        take: String(take),
        ...(debouncedSearch && { search: debouncedSearch }),
        ...(schoolId && { schoolId }),
        ...(type && { type }),
        ...(status && { status }),
      });
      setData(await apiFetch(`/super-admin/departments?${query}`));
    } catch (err: any) {
      setError(err.message || 'Unable to load school departments');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, schoolId, type, status]);

  useEffect(() => {
    load();
  }, [load]);

  const summary = data.summary || {};
  const items: DepartmentRow[] = data.items || [];
  const schools = data.schools || [];
  const schoolCount = useMemo(() => new Set(items.map((item) => item.school?.id)).size, [items]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <Building2 className="h-4 w-4 text-forest-700" />
            <span className="rounded-full border border-forest-200 bg-forest-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-forest-800">
              School Configurations
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            School Departments
          </h1>
          <p className="mt-0.5 text-sm text-warm-500">
            Cross-tenant view of academic and administrative departments, heads and assigned
            teachers, subjects and classes.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-2">
          <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} /> Refresh
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <Button size="xs" variant="outline" onClick={load}>
            Retry
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <SummaryTile label="All departments" value={summary.total ?? 0} />
        <SummaryTile label="Active" value={summary.active ?? 0} />
        <SummaryTile label="Academic" value={summary.academic ?? 0} />
        <SummaryTile label="Administrative" value={summary.administrative ?? 0} />
        <SummaryTile
          label="Schools covered"
          value={summary.schoolsWithDepartments ?? 0}
          detail={`${schoolCount} in view`}
        />
      </div>

      <div className="rounded-2xl border border-warm-200 bg-card shadow-xs">
        <div className="grid grid-cols-1 gap-3 border-b border-warm-200 p-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <Input
              type="search"
              aria-label="Search departments across schools"
              placeholder="Search department, code or school…"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              leftIcon={<Search size={16} />}
            />
          </div>
          <div className="md:col-span-3">
            <Select
              aria-label="Filter by school"
              value={schoolId}
              onChange={(event) => { setSchoolId(event.target.value); setPage(1); }}
              options={[
                { value: '', label: 'All schools' },
                ...schools.map((school: any) => ({
                  value: school.id,
                  label: `${school.name}${school.code ? ` (${school.code})` : ''}`,
                })),
              ]}
            />
          </div>
          <div className="md:col-span-2">
            <Select
              aria-label="Filter by department type"
              value={type}
              onChange={(event) => { setType(event.target.value); setPage(1); }}
              options={[
                { value: '', label: 'All types' },
                { value: 'ACADEMIC', label: 'Academic' },
                { value: 'ADMINISTRATIVE', label: 'Administrative' },
              ]}
            />
          </div>
          <div className="md:col-span-3">
            <Select
              aria-label="Filter by department status"
              value={status}
              onChange={(event) => { setStatus(event.target.value); setPage(1); }}
              options={[
                { value: '', label: 'All statuses' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
              ]}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-warm-200">
            <thead className="bg-ivory-50">
              <tr>
                <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  School
                </th>
                <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  Department
                </th>
                <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  Type
                </th>
                <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  Head
                </th>
                <th className="px-4 py-3 text-center text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  People
                </th>
                <th className="px-4 py-3 text-center text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  Subjects
                </th>
                <th className="px-4 py-3 text-center text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  Classes
                </th>
                <th className="px-4 py-3 text-center text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  Status
                </th>
                <th className="px-4 py-3 text-right text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  Open
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-100">
              {loading && (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-xs font-semibold text-warm-500">
                    <Loader2 className="mx-auto mb-2 animate-spin text-forest-700" size={20} />
                    Loading departments…
                  </td>
                </tr>
              )}
              {!loading && items.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-xs font-semibold text-warm-500">
                    No departments match these filters.
                  </td>
                </tr>
              )}
              {!loading &&
                items.map((department) => {
                  const head = department.headStaff || department.headTeacher;
                  const peopleCount =
                    (department._count?.staff ?? 0) + (department._count?.teachers ?? 0);
                  return (
                    <tr key={department.id} className="hover:bg-ivory-50/60">
                      <td className="px-4 py-3">
                        <Link
                          href={department.school?.id ? `/super-admin/schools/${department.school.id}` : '/super-admin/schools'}
                          className="text-xs font-bold text-charcoal-900 hover:text-forest-700"
                        >
                          {department.school?.name || '—'}
                        </Link>
                        <p className="font-mono text-[10px] font-bold uppercase text-warm-500">
                          {department.school?.code || ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs font-semibold text-charcoal-900">{department.name}</p>
                        <p className="font-mono text-[10px] text-warm-500">{department.code}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            department.type === 'ACADEMIC'
                              ? 'border-forest-200 bg-forest-50 text-forest-800'
                              : 'border-terracotta-200 bg-terracotta-50 text-terracotta-800'
                          }`}
                        >
                          {department.type === 'ACADEMIC' ? 'Academic' : 'Admin'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-warm-600">
                        {head ? personName(head) : <span className="text-warm-400">Unassigned</span>}
                      </td>
                      <td className="px-4 py-3 text-center text-xs font-semibold text-charcoal-900">
                        <span className="inline-flex items-center gap-1">
                          <Users size={13} className="text-warm-400" /> {peopleCount}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center text-xs font-semibold text-charcoal-900">
                        <span className="inline-flex items-center gap-1">
                          <BookOpen size={13} className="text-warm-400" />
                          {department._count?.subjects ?? 0}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center text-xs font-semibold text-charcoal-900">
                        <span className="inline-flex items-center gap-1">
                          <GraduationCap size={13} className="text-warm-400" />
                          {department._count?.classes ?? 0}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            department.isActive
                              ? 'bg-success-50 text-success-700'
                              : 'bg-warm-100 text-warm-600'
                          }`}
                        >
                          {department.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={department.school?.id ? `/super-admin/schools/${department.school.id}` : '/super-admin/schools'}
                          className="inline-flex rounded-lg p-2 text-warm-500 hover:bg-warm-100 hover:text-forest-700"
                          title="Open school"
                        >
                          <ExternalLink size={15} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-warm-200 px-4 py-3 text-xs font-semibold text-warm-500">
          <span>
            Showing {items.length} of {data.total ?? items.length} department{(data.total ?? items.length) === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Previous page"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page === 1 || loading}
              className="rounded-lg border border-warm-200 bg-card p-2 disabled:opacity-30"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="text-[11px] font-bold uppercase">
              Page {page} of {Math.max(1, Math.ceil((data.total ?? 0) / take))}
            </span>
            <button
              type="button"
              aria-label="Next page"
              onClick={() => setPage((value) => value + 1)}
              disabled={page * take >= (data.total ?? 0) || loading}
              className="rounded-lg border border-warm-200 bg-card p-2 disabled:opacity-30"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SummaryTile({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail?: string;
}) {
  return (
    <div className="rounded-2xl border border-warm-200 bg-card p-4">
      <p className="text-[10px] font-bold uppercase tracking-wider text-warm-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-charcoal-900">{value}</p>
      {detail && <p className="text-[11px] text-warm-500">{detail}</p>}
    </div>
  );
}
