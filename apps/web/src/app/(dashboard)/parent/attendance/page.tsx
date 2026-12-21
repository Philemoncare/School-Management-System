'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Calendar as CalendarIcon,
  Download,
  Inbox,
  Lock,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Input, Select } from '@/components/ui/input';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { useChild } from '@/context/child-context';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';

const STATUS_OPTIONS = [
  'ALL',
  'PRESENT',
  'ABSENT',
  'LATE',
  'EXCUSED',
  'LEFT_EARLY',
  'AUTHORIZED_ABSENCE',
];

export default function ParentAttendance() {
  const { activeChild, loading: childLoading } = useChild();
  const { activeSchoolId } = useAuth();
  const [attendance, setAttendance] = useState<any[]>([]);
  const [serverSummary, setServerSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');

  async function load() {
    if (!activeChild || !activeSchoolId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const data = await apiFetch(`/parent/children/${activeChild.id}/attendance/summary`);
      setAttendance(Array.isArray(data?.records) ? data.records : []);
      setServerSummary(data?.summary || null);
    } catch (err) {
      setAttendance([]);
      setServerSummary(null);
      if (err instanceof ApiError && err.isPermissionDenied()) setDenied(true);
      else setError(err instanceof Error ? err.message : 'Could not load attendance records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChild?.id, activeSchoolId]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return attendance.filter((record) => {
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
  }, [attendance, status, search]);

  const summary = useMemo(() => {
    if (serverSummary) return serverSummary;
    const counts: Record<string, number> = {};
    for (const record of attendance) counts[record.status] = (counts[record.status] || 0) + 1;
    const total = attendance.length;
    const counted = (counts.PRESENT || 0) + (counts.LATE || 0) + (counts.LEFT_EARLY || 0);
    return {
      totalRecords: total,
      present: counts.PRESENT || 0,
      absent: counts.ABSENT || 0,
      late: counts.LATE || 0,
      excused: counts.EXCUSED || 0,
      leftEarly: counts.LEFT_EARLY || 0,
      attendanceRate: total ? Number(((counted / total) * 100).toFixed(1)) : 0,
      rates: {},
    };
  }, [serverSummary, attendance]);

  function exportCsv() {
    if (filtered.length === 0) return;
    const rows = [
      ['Date', 'Class', 'Session', 'Subject', 'Status', 'Check In', 'Remarks'],
      ...filtered.map((record) => [
        record.session?.date ? new Date(record.session.date).toISOString().slice(0, 10) : '',
        [record.session?.class?.name, record.session?.section?.name].filter(Boolean).join(' '),
        record.session?.sessionType || '',
        record.session?.subject?.name || '',
        record.status || '',
        record.checkInTime ? new Date(record.checkInTime).toLocaleTimeString() : '',
        (record.reason || record.remarks || '').replace(/"/g, '""'),
      ]),
    ];
    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell)}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `attendance-${activeChild?.firstName || 'child'}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (childLoading || (loading && !!activeChild)) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-xs font-semibold text-warm-500">
        <RefreshCw size={16} className="animate-spin" /> Loading attendance records…
      </div>
    );
  }

  if (!activeChild) {
    return (
      <EmptyState
        title="No child linked yet"
        description="Your school has not linked a student record to this guardian account. Contact the school office to complete the link."
        icon={<Inbox className="h-8 w-8" />}
        actionButton={
          <Link href="/parent/children">
            <Button variant="outline" size="sm">
              Family Overview
            </Button>
          </Link>
        }
      />
    );
  }

  if (denied) {
    return (
      <EmptyState
        title="Attendance is not available"
        description="Your account does not have permission to view this child's attendance records."
        icon={<Lock className="h-8 w-8" />}
      />
    );
  }

  const total = summary.totalRecords ?? attendance.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Attendance History
          </h1>
          <p className="mt-0.5 text-xs font-medium text-warm-500 sm:text-sm">
            Attendance records for {activeChild.firstName} {activeChild.lastName}.
          </p>
          <p className="mt-2 max-w-2xl text-xs font-medium text-warm-500">
            Attendance rate counts present, late and left-early records as attended out of
            recorded student-days. Excused absences are not counted as present, and unrecorded
            days are not counted as attended.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={filtered.length === 0}
            leftIcon={<Download size={15} />}
          >
            Export CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={load}
            isLoading={loading}
            leftIcon={<RefreshCw size={15} />}
          >
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-medium text-danger-800"
        >
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Recorded', value: total, hint: 'Student-day records' },
          { label: 'Present', value: summary.present ?? 0, hint: `${summary.rates?.present ?? 0}%` },
          { label: 'Late', value: summary.late ?? 0, hint: `${summary.rates?.late ?? 0}%` },
          { label: 'Excused', value: summary.excused ?? 0, hint: `${summary.rates?.excused ?? 0}%` },
          { label: 'Absent', value: summary.absent ?? 0, hint: `${summary.rates?.absent ?? 0}%` },
          {
            label: 'Attendance rate',
            value: total > 0 ? `${Number(summary.attendanceRate || 0).toFixed(1)}%` : '-',
            hint: 'Present + late + left early',
          },
        ].map((item) => (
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
            id="attendance-status"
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

      {attendance.length === 0 ? (
        <EmptyState
          title="No attendance recorded yet"
          description="Attendance will appear here as soon as your child's teacher marks a class register."
          icon={<CalendarIcon className="h-8 w-8" />}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No records match this filter"
          description="Try searching by a different subject or selecting another attendance status."
          icon={<CalendarIcon className="h-8 w-8" />}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b border-warm-200 bg-ivory-50">
                  <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-warm-500 sm:px-6">
                    Date
                  </th>
                  <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-warm-500 sm:px-6">
                    Class
                  </th>
                  <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-warm-500 sm:px-6">
                    Session / Subject
                  </th>
                  <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-warm-500 sm:px-6">
                    Status
                  </th>
                  <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-warm-500 sm:px-6">
                    Check In
                  </th>
                  <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-warm-500 sm:px-6">
                    Remarks
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-100">
                {filtered.map((record) => (
                  <tr key={record.id} className="transition-colors hover:bg-ivory-50/60">
                    <td className="px-4 py-3 sm:px-6 sm:py-4">
                      <span className="text-xs font-semibold text-charcoal-900 sm:text-sm">
                        {record.session?.date
                          ? new Date(record.session.date).toLocaleDateString()
                          : '-'}
                      </span>
                    </td>
                    <td className="px-4 py-3 sm:px-6 sm:py-4">
                      <span className="text-xs font-medium text-charcoal-900">
                        {[record.session?.class?.name, record.session?.section?.name]
                          .filter(Boolean)
                          .join(' ') || '-'}
                      </span>
                    </td>
                    <td className="px-4 py-3 sm:px-6 sm:py-4">
                      <span className="text-xs font-semibold text-charcoal-900 sm:text-sm">
                        {record.session?.sessionType || 'School day'}
                      </span>
                      <p className="text-[11px] font-medium uppercase text-warm-500">
                        {record.session?.subject?.name || 'General'}
                      </p>
                    </td>
                    <td className="px-4 py-3 sm:px-6 sm:py-4">
                      <StatusBadge status={record.status} />
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-warm-500 sm:px-6 sm:py-4">
                      {record.checkInTime
                        ? new Date(record.checkInTime).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-xs text-warm-500 sm:px-6 sm:py-4">
                      {record.reason || record.remarks || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    PRESENT: 'bg-success-50 text-success-700 border-success-100',
    ABSENT: 'bg-danger-50 text-danger-700 border-danger-100',
    LATE: 'bg-warning-50 text-warning-700 border-warning-100',
    EXCUSED: 'bg-sage-50 text-forest-800 border-sage-100',
    LEFT_EARLY: 'bg-warning-50 text-warning-700 border-warning-100',
    AUTHORIZED_ABSENCE: 'border-warm-200 bg-ivory-50 text-warm-600',
  };

  return (
    <span
      className={`inline-flex rounded-lg border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${
        styles[status] || 'border-warm-200 bg-ivory-50 text-warm-600'
      }`}
    >
      {status ? status.replace(/_/g, ' ') : 'UNKNOWN'}
    </span>
  );
}
