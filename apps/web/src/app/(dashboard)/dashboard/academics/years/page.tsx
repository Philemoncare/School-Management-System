'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { EmptyState } from '@/components/ui/empty-state';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  CalendarRange,
  CheckCircle2,
  Loader2,
  PencilLine,
  Plus,
  RefreshCw,
  Calendar,
  Clock,
  Check,
  Layers,
  Sparkles,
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
  terms?: Term[];
  _count?: { terms: number; enrollments: number };
}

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
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editYear, setEditYear] = useState<AcademicYear | null>(null);
  const [termsYear, setTermsYear] = useState<AcademicYear | null>(null);
  const [activatingId, setActivatingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/academic-years');
      setYears(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setYears([]);
      setError(err?.message || 'Could not load academic years.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function makeCurrent(year: AcademicYear) {
    if (!canManage || year.isCurrent) return;
    if (!window.confirm(`Make ${year.name} the current active academic year?`)) return;
    setActivatingId(year.id);
    try {
      await apiFetch(`/academic-years/${year.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCurrent: true }),
      });
      showFeedback('SUCCESS', `${year.name} is now the current academic year.`);
      await load();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not update the current academic year.');
    } finally {
      setActivatingId(null);
    }
  }

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <CalendarRange className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Calendar Management
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            Academic Years & Terms
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Configure academic sessions and active terms. Exactly one year can be designated as current.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={load}
            disabled={loading}
            className="gap-2 font-bold"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} /> Refresh
          </Button>
          {canManage && (
            <Button onClick={() => setCreateOpen(true)} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2">
              <Plus size={16} /> Create Academic Year
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={load}>
            Try again
          </Button>
        </div>
      )}

      {loading && years.length === 0 ? (
        <div className="flex h-64 items-center justify-center gap-2 text-sm font-semibold text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-forest-700" /> Loading academic years…
        </div>
      ) : years.length === 0 && !error ? (
        <EmptyState
          icon={<CalendarRange className="h-8 w-8" />}
          title="No academic years defined"
          description="Create the first academic year, then add its terms so classes, attendance and results have a active calendar session."
          actionButton={
            canManage ? (
              <Button onClick={() => setCreateOpen(true)} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2">
                <Plus size={16} /> Create Academic Year
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-border/60">
              <thead className="bg-muted/30">
                <tr>
                  {['Year Session', 'Code', 'Duration Period', 'Terms', 'Status', 'Actions'].map((heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className={`px-5 py-4 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground ${
                        heading === 'Actions' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {years.map((year) => (
                  <tr key={year.id} className={year.isCurrent ? 'bg-forest-50/20' : 'hover:bg-muted/20 transition-colors'}>
                    <td className="whitespace-nowrap px-5 py-4">
                      <div className="flex items-center gap-2.5">
                        <span className="text-sm font-bold text-foreground">{year.name}</span>
                        {year.isCurrent && (
                          <span className="rounded-full bg-forest-800 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-white shadow-2xs">
                            Current Session
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 font-mono text-xs font-bold text-muted-foreground">
                      {year.code}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs font-medium text-muted-foreground">
                      {formatDate(year.startDate)} – {formatDate(year.endDate)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs font-bold text-foreground">
                      <span className="inline-flex items-center gap-1.5 bg-muted/60 px-2.5 py-1 rounded-lg">
                        <Layers className="w-3.5 h-3.5 text-forest-700" />
                        {year._count?.terms ?? year.terms?.length ?? 0} { (year._count?.terms ?? year.terms?.length ?? 0) === 1 ? 'Term' : 'Terms' }
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase ${
                          year.status === 'ACTIVE'
                            ? 'bg-success-50 text-success-700 border border-success-200'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {year.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-right text-xs font-bold">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {canManage && !year.isCurrent && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => makeCurrent(year)}
                            isLoading={activatingId === year.id}
                            className="text-forest-700 hover:bg-forest-50"
                          >
                            Set Active
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => setTermsYear(year)}
                          className="font-bold"
                        >
                          Manage Terms
                        </Button>
                        {canManage && (
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => setEditYear(year)}
                            className="font-bold gap-1"
                          >
                            <PencilLine size={12} /> Edit
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {createOpen && (
        <YearFormModal
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            load();
          }}
        />
      )}

      {editYear && (
        <YearFormModal
          year={editYear}
          onClose={() => setEditYear(null)}
          onSaved={() => {
            setEditYear(null);
            load();
          }}
        />
      )}

      {termsYear && (
        <TermsModal
          year={termsYear}
          canManage={canManage}
          onClose={() => setTermsYear(null)}
          onChanged={load}
        />
      )}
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
  const [form, setForm] = useState({
    name: year?.name ?? '',
    code: year?.code ?? '',
    startDate: toInputDate(year?.startDate),
    endDate: toInputDate(year?.endDate),
    status: year?.status ?? 'ACTIVE',
    isCurrent: year?.isCurrent ?? false,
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
    if (!form.startDate || !form.endDate) {
      setError('Start and end dates are required.');
      return;
    }
    if (new Date(form.endDate) <= new Date(form.startDate)) {
      setError('The end date must be after the start date.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        startDate: form.startDate,
        endDate: form.endDate,
        status: form.status,
        isCurrent: form.isCurrent,
      };
      await apiFetch(year ? `/academic-years/${year.id}` : '/academic-years', {
        method: year ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      showFeedback('SUCCESS', year ? 'Academic year updated.' : 'Academic year created.');
      onSaved();
    } catch (err: any) {
      setError(err?.message || 'Could not save the academic year.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={year ? 'Edit Academic Year' : 'Create Academic Year'}
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="year-form" isLoading={saving} className="bg-forest-700 hover:bg-forest-800 text-white font-bold">
            {year ? 'Save Changes' : 'Create Academic Year'}
          </Button>
        </>
      }
    >
      <form id="year-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-xl bg-danger-50 p-3.5 text-xs font-bold text-danger-700">
            {error}
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Year Name *"
            required
            placeholder="e.g. 2026/2027"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Code *"
            required
            placeholder="e.g. 2026-2027"
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Input
            label="Start Date *"
            type="date"
            required
            value={form.startDate}
            onChange={(event) => setForm({ ...form, startDate: event.target.value })}
          />
          <Input
            label="End Date *"
            type="date"
            required
            value={form.endDate}
            onChange={(event) => setForm({ ...form, endDate: event.target.value })}
          />
          <Select
            label="Status"
            value={form.status}
            options={[
              { value: 'DRAFT', label: 'Draft' },
              { value: 'UPCOMING', label: 'Upcoming' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'COMPLETED', label: 'Completed' },
              { value: 'ARCHIVED', label: 'Archived' },
            ]}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />
          <label className="flex items-center gap-2.5 self-end pb-2.5 text-xs font-bold text-foreground">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-border text-forest-700 focus:ring-forest-600"
              checked={form.isCurrent}
              onChange={(event) => setForm({ ...form, isCurrent: event.target.checked })}
            />
            Make this the current year
          </label>
        </div>
        <p className="text-xs font-medium text-muted-foreground">
          Setting a year as current clears the current flag from the other years in this school.
        </p>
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
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    code: '',
    sequence: '',
    startDate: '',
    endDate: '',
    status: 'ACTIVE',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch(`/academic-terms/by-year/${year.id}`);
      const list: Term[] = Array.isArray(data) ? data : [];
      setTerms(list);
      setForm((previous) => ({
        ...previous,
        sequence: previous.sequence || String(list.length + 1),
      }));
    } catch (err: any) {
      setTerms([]);
      setError(err?.message || 'Could not load terms for this year.');
    } finally {
      setLoading(false);
    }
  }, [year.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function createTerm(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.code.trim() || !form.sequence) {
      setFormError('Name, code and sequence are required.');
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
    setFormError('');
    try {
      await apiFetch('/academic-terms', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: year.id,
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          sequence: Number(form.sequence),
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
        status: 'ACTIVE',
      });
      await load();
      onChanged();
    } catch (err: any) {
      setFormError(err?.message || 'Could not create the term.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen onClose={onClose} title={`Academic Terms • ${year.name}`} size="xl">
      <div className="space-y-5">
        {loading ? (
          <p className="flex items-center gap-2 py-6 text-xs font-semibold text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-forest-700" /> Loading terms…
          </p>
        ) : error ? (
          <div role="alert" className="flex flex-col gap-3 rounded-xl bg-danger-50 p-3.5 text-xs font-bold text-danger-700 sm:flex-row sm:items-center sm:justify-between">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={load}>
              Try again
            </Button>
          </div>
        ) : terms.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs font-semibold text-muted-foreground">
            No academic terms have been added to this academic year yet.
          </p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-2xl border border-border bg-card overflow-hidden">
            {terms.map((term) => (
              <li key={term.id} className="flex flex-wrap items-center justify-between gap-2 p-3.5 text-sm">
                <div>
                  <p className="font-bold text-foreground">
                    {term.sequence}. {term.name}{' '}
                    <span className="font-mono text-xs font-semibold text-muted-foreground">({term.code})</span>
                  </p>
                  <p className="text-xs font-medium text-muted-foreground">
                    {formatDate(term.startDate)} – {formatDate(term.endDate)}
                  </p>
                </div>
                <span className="rounded-full bg-forest-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-forest-800 border border-forest-200">
                  {term.status}
                </span>
              </li>
            ))}
          </ul>
        )}

        {canManage && (
          <form onSubmit={createTerm} className="space-y-4 rounded-2xl border border-border bg-muted/20 p-4 sm:p-5">
            <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              <CheckCircle2 size={14} className="text-forest-700" /> Add New Term
            </h3>
            {formError && (
              <p role="alert" className="rounded-xl bg-danger-50 p-3 text-xs font-bold text-danger-700">
                {formError}
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input
                label="Term Name *"
                required
                placeholder="e.g. Term 1"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
              <Input
                label="Code *"
                required
                placeholder="e.g. T1"
                value={form.code}
                onChange={(event) => setForm({ ...form, code: event.target.value })}
              />
              <Input
                label="Sequence *"
                type="number"
                min={1}
                required
                value={form.sequence}
                onChange={(event) => setForm({ ...form, sequence: event.target.value })}
              />
              <Input
                label="Start Date *"
                type="date"
                required
                value={form.startDate}
                onChange={(event) => setForm({ ...form, startDate: event.target.value })}
              />
              <Input
                label="End Date *"
                type="date"
                required
                value={form.endDate}
                onChange={(event) => setForm({ ...form, endDate: event.target.value })}
              />
              <Select
                label="Status"
                value={form.status}
                options={[
                  { value: 'UPCOMING', label: 'Upcoming' },
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'COMPLETED', label: 'Completed' },
                ]}
                onChange={(event) => setForm({ ...form, status: event.target.value })}
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" isLoading={saving} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-1.5">
                <Plus size={14} /> Add Term
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
