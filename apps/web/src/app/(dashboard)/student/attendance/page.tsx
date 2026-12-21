'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import {
  AlertCircle,
  Calendar,
  CheckCircle,
  FileQuestion,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Input, Select } from '@/components/ui/input';

const STATUS_OPTIONS = [
  'ALL',
  'PRESENT',
  'ABSENT',
  'LATE',
  'EXCUSED',
  'LEFT_EARLY',
  'AUTHORIZED_ABSENCE',
];

const STATUS_STYLES: Record<string, string> = {
  PRESENT: 'border-success-100 bg-success-50 text-success-700',
  ABSENT: 'border-danger-100 bg-danger-50 text-danger-700',
  LATE: 'border-warning-100 bg-warning-50 text-warning-700',
  EXCUSED: 'border-sage-100 bg-sage-50 text-forest-800',
  LEFT_EARLY: 'border-warning-100 bg-warning-50 text-warning-700',
  AUTHORIZED_ABSENCE: 'border-warm-200 bg-ivory-50 text-warm-600',
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-lg border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${
        STATUS_STYLES[status] || 'border-warm-200 bg-ivory-50 text-warm-600'
      }`}
    >
      {String(status || 'UNKNOWN').replace(/_/g, ' ')}
    </span>
  );
}

export default function StudentAttendance() {
  const { activeSchoolId } = useAuth();
  const [records, setRecords] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!activeSchoolId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch('/student/attendance/summary')
      .then((data: any) => {
        if (cancelled) return;
        setRecords(Array.isArray(data?.records) ? data.records : []);
        setSummary(data?.summary || null);
      })
      .catch((err) => {
        if (cancelled) return;
        setRecords([]);
        setSummary(null);
        setError(err instanceof Error ? err.message : 'Could not load attendance records.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, reloadKey]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return records.filter((record) => {
      if (status !== 'ALL' && record.status !== status) return false;
      if (!term) return true;
      const haystack = [
        record.session?.subject?.name,
        record.session?.class?.name,
        record.session?.section?.name,
        record.session?.sessionType,
        record.reason,
        record.remarks,
        record.session?.date ? String(record.session.date).slice(0, 10) : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [records, status, search]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-xs font-semibold text-warm-500">
        <Loader2 className="animate-spin text-forest-700" size={18} /> Loading attendance…
      </div>
    );
  }

  const total = summary?.totalRecords ?? 0;
  const rate =
    summary && total > 0 ? `${Number(summary.attendanceRate || 0).toFixed(1)}%` : '-';

  const stats = [
    { label: 'Recorded days', value: total, hint: 'Student-day records' },
    { label: 'Present', value: summary?.present ?? 0, hint: `${summary?.rates?.present ?? 0}%` },
    { label: 'Late', value: summary?.late ?? 0, hint: `${summary?.rates?.late ?? 0}%` },
    { label: 'Excused', value: summary?.excused ?? 0, hint: `${summary?.rates?.excused ?? 0}%` },
    { label: 'Absent', value: summary?.absent ?? 0, hint: `${summary?.rates?.absent ?? 0}%` },
    {
      label: 'Attendance rate',
      value: rate,
      hint: 'Present + late + left early',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-warm-100 bg-card p-5 shadow-xs sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            <CheckCircle className="text-success-600" />
            My Attendance Record
          </h1>
          <p className="mt-1 text-sm text-warm-500">
            Review your official daily and subject-level attendance logs.
          </p>
          <p className="mt-2 max-w-2xl text-xs font-medium text-warm-500">
            Attendance rate counts present, late and left-early records as attended out of
            recorded student-days. Excused absences are never counted as present, and days with
            no register are not counted as attended.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold text-warm-600 shadow-xs transition hover:bg-ivory-50"
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-medium text-danger-800"
        >
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map((item) => (
          <div key={item.label} className="rounded-2xl border border-warm-200 bg-card p-4 shadow-xs">
            <p className="text-[11px] font-bold uppercase tracking-wide text-warm-400">
              {item.label}
            </p>
            <p className="mt-1 text-xl font-semibold text-charcoal-900">{item.value}</p>
            <p className="mt-0.5 text-[11px] font-medium text-warm-500">{item.hint}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-warm-400"
          />
          <Input
            aria-label="Search attendance records"
            placeholder="Search subject, class, date or remark"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
          />
        </div>
        <div className="w-full sm:w-auto">
          <Select
            aria-label="Filter by status"
            label="Filter by status"
            value={status}
            placeholder="All statuses"
            options={STATUS_OPTIONS.map((option) => ({
              value: option,
              label: option === 'ALL' ? 'All statuses' : option.replace(/_/g, ' '),
            }))}
            onChange={(event) => setStatus(event.target.value)}
            className="w-full sm:w-auto sm:min-w-[170px]"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-warm-100 bg-card shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="border-b border-warm-100 bg-ivory-50 text-[11px] font-bold uppercase tracking-wider text-warm-400">
                <th className="p-4">Date</th>
                <th className="p-4">Class</th>
                <th className="p-4">Session</th>
                <th className="p-4">Subject</th>
                <th className="p-4">Status</th>
                <th className="p-4">Check In</th>
                <th className="p-4">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-50 text-sm font-medium text-warm-700">
              {filtered.map((record) => (
                <tr key={record.id} className="transition-colors hover:bg-ivory-50/50">
                  <td className="p-4 font-bold text-charcoal-900">
                    {record.session?.date
                      ? new Date(record.session.date).toLocaleDateString('en-US', {
                          dateStyle: 'medium',
                        })
                      : '-'}
                  </td>
                  <td className="p-4 text-xs">
                    {[record.session?.class?.name, record.session?.section?.name]
                      .filter(Boolean)
                      .join(' ') || '-'}
                  </td>
                  <td className="p-4 text-xs text-warm-500">
                    {record.session?.sessionType || 'DAILY'}
                  </td>
                  <td className="p-4 text-xs">
                    {record.session?.subject?.name || 'General Daily Roll'}
                  </td>
                  <td className="p-4">
                    <StatusBadge status={record.status} />
                  </td>
                  <td className="p-4 text-xs text-warm-500">
                    {record.checkInTime
                      ? new Date(record.checkInTime).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '-'}
                  </td>
                  <td className="p-4 text-xs text-warm-500">
                    {record.reason || record.remarks || '-'}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-12 text-center font-medium italic text-warm-400">
                    {records.length === 0 ? (
                      <>
                        <Calendar className="mx-auto mb-2 text-warm-200" size={40} />
                        No attendance records found yet.
                      </>
                    ) : (
                      <>
                        <FileQuestion className="mx-auto mb-2 text-warm-200" size={40} />
                        No records match the current search or status filter.
                      </>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
