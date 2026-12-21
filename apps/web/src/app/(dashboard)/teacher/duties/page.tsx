'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  AlertCircle,
  ArrowUpRight,
  BadgeCheck,
  BookMarked,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  FolderOpen,
  HeartPulse,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';

type Duty = {
  duty: string;
  label?: string;
  description?: string;
  href?: string;
};

type Workspace = {
  teacher: { firstName: string; lastName: string; photoUrl?: string | null };
  duties: Duty[];
  summary: {
    score: number | null;
    band: string;
    tasks: { total: number; completed: number; overdue: number };
  };
};

const DUTY_ICONS: Record<string, React.ReactNode> = {
  ATTENDANCE_OFFICER: <CalendarCheck size={18} />,
  RESULTS_OFFICER: <ClipboardList size={18} />,
  LIBRARY_OFFICER: <BookMarked size={18} />,
  DISCIPLINE_OFFICER: <ShieldCheck size={18} />,
  HEALTH_OFFICER: <HeartPulse size={18} />,
  RESOURCE_OFFICER: <FolderOpen size={18} />,
};

const BAND_LABELS: Record<string, string> = {
  EXCELLENT: 'Excellent',
  GOOD: 'Good',
  FAIR: 'Fair',
  NEEDS_SUPPORT: 'Needs support',
  NO_DATA: 'Building up',
};

export default function TeacherDutiesPage() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      setWorkspace(await apiFetch('/teacher-portal/workspace'));
    } catch (err: any) {
      setError(err?.message || 'Unable to load your duties.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm font-medium text-warm-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading your duties…
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <div className="flex items-start gap-3 rounded-xl border border-danger-200 bg-danger-50 p-5 text-danger-700">
          <AlertCircle size={20} className="mt-0.5 shrink-0" />
          <div className="space-y-3">
            <p className="text-sm font-semibold">{error || 'Your duties could not be loaded.'}</p>
            <button
              onClick={() => load()}
              className="inline-flex items-center gap-2 rounded-lg bg-danger-600 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <RefreshCw size={14} /> Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { teacher, duties, summary } = workspace;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-forest-700">
            Daily responsibilities
          </p>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl mt-1">
            My Duties
          </h1>
          <p className="mt-1 max-w-xl text-sm text-warm-500">
            Extra tasks your school assigned to your account. Open a duty to record today&apos;s
            work.
          </p>
        </div>
        <button
          onClick={() => load(true)}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-warm-200 bg-card px-3 py-1.5 text-xs font-semibold text-warm-600 transition hover:bg-warm-50 sm:self-auto"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryTile
          icon={<ClipboardCheck size={16} />}
          label="Assigned duties"
          value={duties.length}
        />
        <SummaryTile
          icon={<Target size={16} />}
          label="Work score"
          value={summary.score === null ? '-' : `${summary.score} / 100`}
          hint={BAND_LABELS[summary.band] || summary.band}
        />
        <SummaryTile
          icon={<ClipboardList size={16} />}
          label="Open tasks"
          value={Math.max(0, summary.tasks.total - summary.tasks.completed)}
          hint={summary.tasks.overdue > 0 ? `${summary.tasks.overdue} overdue` : 'On track'}
          tone={summary.tasks.overdue > 0 ? 'warn' : 'good'}
        />
      </div>

      {duties.length === 0 ? (
        <div className="rounded-3xl border border-warm-200 bg-card p-8 text-center shadow-xs">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-forest-50 text-forest-700">
            <Sparkles size={22} />
          </span>
          <h2 className="mt-4 text-lg font-bold text-charcoal-900">No extra duties yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-warm-500">
            Your school admin or HR can assign duties like attendance, results or library officer.
            When they do, the shortcuts appear here every day.
          </p>
          <Link
            href="/teacher/profile"
            className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-forest-700 hover:underline"
          >
            View my profile <ArrowUpRight size={14} />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {duties.map((duty) => (
            <Link
              key={duty.duty}
              href={duty.href || '/teacher/dashboard'}
              className="group flex flex-col rounded-2xl border border-warm-200 bg-card p-5 shadow-xs transition hover:border-forest-200 hover:bg-forest-50/40"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest-50 text-forest-700">
                  {DUTY_ICONS[duty.duty] || <BadgeCheck size={18} />}
                </span>
                <ArrowUpRight
                  size={16}
                  className="text-warm-300 transition group-hover:text-forest-700"
                />
              </div>
              <h2 className="mt-3 text-sm font-bold text-charcoal-900">
                {duty.label || duty.duty.replace(/_/g, ' ')}
              </h2>
              <p className="mt-1 flex-1 text-xs leading-relaxed text-warm-500">
                {duty.description || 'Open this duty to continue today’s task.'}
              </p>
              <span className="mt-3 text-[11px] font-semibold text-forest-700">Open duty</span>
            </Link>
          ))}
        </div>
      )}

      <div className="rounded-2xl border border-warm-200 bg-ivory-50 p-4 text-xs leading-relaxed text-warm-500">
        Duties add daily shortcuts only. Your base teacher role, classes and permissions stay the
        same. School admin or HR can change duties at any time.
      </div>
    </div>
  );
}

function SummaryTile({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'good' | 'warn';
}) {
  return (
    <div className="rounded-2xl border border-warm-200 bg-card px-4 py-3.5 shadow-xs">
      <div className="flex items-center gap-2 text-warm-400">
        {icon}
        <span className="text-[10px] font-bold uppercase tracking-wider">{label}</span>
      </div>
      <p
        className={`mt-1.5 text-xl font-bold ${
          tone === 'warn' ? 'text-warning-700' : 'text-charcoal-900'
        }`}
      >
        {value}
      </p>
      {hint && (
        <p
          className={`mt-0.5 text-[11px] font-semibold ${
            tone === 'warn' ? 'text-warning-700' : 'text-warm-400'
          }`}
        >
          {hint}
        </p>
      )}
    </div>
  );
}
