'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  Calendar,
  Clock,
  Plus,
  Loader2,
  AlertCircle,
  CheckCircle,
  ClipboardList,
  FileText,
  RefreshCw,
} from 'lucide-react';

type ExamPeriod = {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  status: string;
  startDate: string;
  endDate: string;
  academicYear?: { name?: string } | null;
};

type AcademicYear = {
  id: string;
  name: string;
};

const EMPTY_FORM = {
  name: '',
  code: '',
  academicYearId: '',
  startDate: '',
  endDate: '',
  description: '',
};

export default function ExaminationsDashboard() {
  const [data, setData] = useState<ExamPeriod[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadPeriods = useCallback(() => {
    setError('');
    return apiFetch('/results/exam-periods')
      .then((rows) => setData(Array.isArray(rows) ? rows : []))
      .catch((err: any) => {
        setData([]);
        setError(err?.message || 'Unable to load examination periods.');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    void loadPeriods();
    apiFetch('/academic-years')
      .then((rows) => setAcademicYears(Array.isArray(rows) ? rows : []))
      .catch(() => setAcademicYears([]));
  }, [loadPeriods]);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    if (!form.name.trim() || !form.code.trim() || !form.academicYearId || !form.startDate || !form.endDate) {
      setFormError('Please provide a name, code, academic year and both dates.');
      return;
    }
    if (new Date(form.endDate) < new Date(form.startDate)) {
      setFormError('The end date cannot be before the start date.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/results/exam-periods', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim(),
          academicYearId: form.academicYearId,
          description: form.description.trim() || undefined,
          startDate: new Date(form.startDate).toISOString(),
          endDate: new Date(form.endDate).toISOString(),
        }),
      });
      setForm(EMPTY_FORM);
      setShowForm(false);
      await loadPeriods();
    } catch (err: any) {
      setFormError(err?.message || 'Unable to create the examination period.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
        <Loader2 className="animate-spin text-forest-700" size={24} /> Loading examination periods…
      </div>
    );
  }

  const activeCount = data.filter((period) =>
    ['ACTIVE', 'OPEN', 'SUBMISSION_OPEN'].includes(String(period.status).toUpperCase()),
  ).length;
  const draftCount = data.filter((period) => String(period.status).toUpperCase() === 'DRAFT').length;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-charcoal-900 tracking-tight sm:text-3xl">Examinations & Sessions</h1>
          <p className="text-warm-500 mt-1 font-medium text-sm">Manage formal examination periods and schedules.</p>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => void loadPeriods()}
            className="rounded-xl border border-warm-200 bg-card px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-warm-600 hover:bg-ivory-50 transition-all flex items-center gap-2"
          >
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError('');
              setShowForm((value) => !value);
            }}
            className="bg-forest-700 text-white px-5 py-2.5 rounded-xl font-semibold text-xs uppercase tracking-wide hover:bg-forest-800 transition-all shadow-xs shadow-sage-200 flex items-center gap-2"
          >
            <Plus size={16} /> {showForm ? 'Close' : 'New Exam Period'}
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-warm-200 bg-card p-5 sm:p-6 shadow-sm space-y-4"
        >
          <h2 className="text-sm font-semibold uppercase tracking-wide text-charcoal-900">Create Examination Period</h2>
          {formError && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-xs font-semibold text-danger-700">
              <AlertCircle size={15} /> {formError}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="exam-name" className="block text-xs font-semibold text-charcoal-700 mb-1">Name</label>
              <input
                id="exam-name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="e.g. End of Term Examination"
                className="w-full rounded-xl border border-warm-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="exam-code" className="block text-xs font-semibold text-charcoal-700 mb-1">Code</label>
              <input
                id="exam-code"
                value={form.code}
                onChange={(event) => setForm({ ...form, code: event.target.value })}
                placeholder="e.g. EOT-2026"
                className="w-full rounded-xl border border-warm-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="exam-year" className="block text-xs font-semibold text-charcoal-700 mb-1">Academic Year</label>
              <select
                id="exam-year"
                value={form.academicYearId}
                onChange={(event) => setForm({ ...form, academicYearId: event.target.value })}
                className="w-full rounded-xl border border-warm-200 px-3 py-2 text-sm bg-card"
              >
                <option value="">Select academic year</option>
                {academicYears.map((year) => (
                  <option key={year.id} value={year.id}>{year.name}</option>
                ))}
              </select>
              {academicYears.length === 0 && (
                <p className="mt-1 text-[11px] text-warm-500">Create an academic year first in Academics.</p>
              )}
            </div>
            <div>
              <label htmlFor="exam-description" className="block text-xs font-semibold text-charcoal-700 mb-1">Description (optional)</label>
              <input
                id="exam-description"
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                className="w-full rounded-xl border border-warm-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="exam-start" className="block text-xs font-semibold text-charcoal-700 mb-1">Start Date</label>
              <input
                id="exam-start"
                type="date"
                value={form.startDate}
                onChange={(event) => setForm({ ...form, startDate: event.target.value })}
                className="w-full rounded-xl border border-warm-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="exam-end" className="block text-xs font-semibold text-charcoal-700 mb-1">End Date</label>
              <input
                id="exam-end"
                type="date"
                value={form.endDate}
                onChange={(event) => setForm({ ...form, endDate: event.target.value })}
                className="w-full rounded-xl border border-warm-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-forest-700 px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-white hover:bg-forest-800 disabled:opacity-50"
            >
              {submitting ? 'Creating…' : 'Create Period'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              disabled={submitting}
              className="rounded-xl border border-warm-200 px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-warm-600 hover:bg-ivory-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-xs font-semibold text-danger-700">
          <span className="flex items-center gap-2"><AlertCircle size={16} /> {error}</span>
          <button type="button" onClick={() => void loadPeriods()} className="rounded-lg border border-danger-300 px-3 py-1.5 font-bold">
            Try again
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <KpiCard title="Examination Periods" value={data.length} sub="Recorded periods" icon={<Calendar className="text-forest-700" />} color="bg-sage-50" />
        <KpiCard title="Active Periods" value={activeCount} sub="Open for scheduling" icon={<Clock className="text-warning-600" />} color="bg-warning-50" />
        <KpiCard title="Draft Periods" value={draftCount} sub="Awaiting opening" icon={<CheckCircle className="text-success-600" />} color="bg-success-50" />
      </div>

      <div className="bg-card border border-warm-200 rounded-xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-warm-100 flex items-center justify-between bg-ivory-50/50">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-charcoal-900">Examination Registry</h3>
          <span className="text-xs font-semibold text-warm-500">{data.length} period{data.length === 1 ? '' : 's'}</span>
        </div>

        <div className="p-5 sm:p-8">
          {data.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {data.map((period) => (
                <div key={period.id} className="p-6 border border-warm-100 rounded-xl bg-ivory-50/50 hover:bg-card hover:shadow-xs transition-all group">
                  <div className="flex justify-between items-start mb-5">
                    <div className="p-3 bg-card rounded-2xl shadow-sm group-hover:bg-forest-700 group-hover:text-white transition-all">
                      <Calendar size={24} />
                    </div>
                    <span className={`px-3 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wide ${
                      period.status === 'ACTIVE' ? 'bg-success-100 text-success-700' :
                      period.status === 'COMPLETED' ? 'bg-sage-100 text-forest-800' : 'bg-warm-200 text-warm-600'
                    }`}>{String(period.status).replace(/_/g, ' ')}</span>
                  </div>

                  <h4 className="text-lg font-semibold text-charcoal-900">{period.name}</h4>
                  <p className="text-[11px] font-bold text-warm-400 uppercase tracking-wide mt-1 flex items-center gap-2">
                    <FileText size={12} /> {period.code}{period.academicYear?.name ? ` • ${period.academicYear.name}` : ''}
                  </p>

                  <div className="mt-6 grid grid-cols-2 gap-4">
                    <div className="p-3 bg-card rounded-2xl border border-warm-100">
                      <p className="text-[11px] font-semibold text-warm-400 uppercase tracking-wide">Start Date</p>
                      <p className="text-sm font-semibold text-charcoal-900">{new Date(period.startDate).toLocaleDateString()}</p>
                    </div>
                    <div className="p-3 bg-card rounded-2xl border border-warm-100">
                      <p className="text-[11px] font-semibold text-warm-400 uppercase tracking-wide">End Date</p>
                      <p className="text-sm font-semibold text-charcoal-900">{new Date(period.endDate).toLocaleDateString()}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-16 text-center border-2 border-dashed border-warm-100 rounded-xl space-y-4">
              <ClipboardList className="mx-auto text-warm-200" size={56} />
              <h3 className="text-lg font-semibold text-charcoal-900">No Examination Periods</h3>
              <p className="text-warm-500 max-w-sm mx-auto font-medium">
                Create an examination period to record when formal examinations take place.
              </p>
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className="inline-block text-[11px] font-semibold text-forest-700 uppercase tracking-wide border border-sage-200 px-6 py-3 rounded-2xl hover:bg-sage-50 transition-all"
              >
                Create First Period
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function KpiCard({ title, value, sub, icon, color }: any) {
  return (
    <div className="bg-card border border-warm-200 rounded-xl p-6 shadow-sm flex flex-col gap-4 hover:shadow-md transition-shadow">
      <div className={`p-3 rounded-2xl w-fit ${color}`}>{icon}</div>
      <div>
        <p className="text-[11px] font-semibold text-warm-400 uppercase tracking-wide mb-1">{title}</p>
        <p className="text-3xl font-semibold text-charcoal-900">{value}</p>
        <p className="text-[11px] font-bold text-warm-400 mt-1">{sub}</p>
      </div>
    </div>
  );
}
