'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import { AvatarUploader } from '@/components/teacher/avatar';
import {
  AlertCircle,
  ArrowUpRight,
  BadgeCheck,
  BookMarked,
  CalendarDays,
  ClipboardCheck,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Sparkles,
  Target,
} from 'lucide-react';

type Duty = {
  id?: string;
  duty: string;
  label?: string;
  description?: string;
  href?: string;
};

type Component = {
  key: string;
  label: string;
  value: number | null;
  weight: number;
  detail: string;
};

type Workspace = {
  teacher: {
    id: string;
    firstName: string;
    lastName: string;
    middleName?: string | null;
    employeeId?: string | null;
    email?: string | null;
    phone?: string | null;
    specialization?: string | null;
    photoUrl?: string | null;
    photoAssetId?: string | null;
    status?: string;
    dateOfJoining?: string | null;
    department?: { id: string; name: string } | null;
    position?: { id: string; name: string } | null;
  };
  duties: Duty[];
  summary: {
    score: number | null;
    band: string;
    classes: number;
    subjects: number;
    students: number;
    scoresEntered: number;
    attendanceSessions: number;
    tasks: { total: number; completed: number; onTime: number; overdue: number };
    review: { rating?: number | null; reviewPeriod?: string | null } | null;
    components: Component[];
  };
};

type Assignment = {
  id: string;
  subject: { name: string };
  section: { name: string; class: { name: string } };
};

const BAND_STYLES: Record<string, { label: string; className: string }> = {
  EXCELLENT: { label: 'Excellent', className: 'bg-success-100 text-success-800' },
  GOOD: { label: 'Good', className: 'bg-forest-50 text-forest-800' },
  FAIR: { label: 'Fair', className: 'bg-warning-100 text-warning-800' },
  NEEDS_SUPPORT: { label: 'Needs support', className: 'bg-danger-50 text-danger-700' },
  NO_DATA: { label: 'Building up', className: 'bg-warm-100 text-warm-700' },
};

export default function TeacherProfilePage() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    setError('');
    try {
      const [workspaceData, teaching] = await Promise.all([
        apiFetch('/teacher-portal/workspace'),
        apiFetch('/teacher-portal/assignments').catch(() => []),
      ]);
      setWorkspace(workspaceData);
      setAssignments(Array.isArray(teaching) ? teaching : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load your profile.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const uniqueSections = useMemo(
    () => new Set(assignments.map((item) => `${item.section.class.name}-${item.section.name}`)),
    [assignments],
  );
  const uniqueSubjects = useMemo(
    () => Array.from(new Set(assignments.map((item) => item.subject.name))),
    [assignments],
  );

  async function updatePhoto(photoAssetId: string | null, photoUrl: string | null) {
    await apiFetch('/teacher-portal/photo', {
      method: 'PATCH',
      body: JSON.stringify({ photoAssetId: photoAssetId ?? '' }),
    });
    setWorkspace((current) =>
      current
        ? {
            ...current,
            teacher: { ...current.teacher, photoUrl, photoAssetId: photoAssetId ?? null },
          }
        : current,
    );
    showFeedback('SUCCESS', photoUrl ? 'Profile photo updated.' : 'Profile photo removed.');
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm font-medium text-warm-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading your profile…
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="mx-auto max-w-5xl p-8">
        <div className="flex items-start gap-3 rounded-xl border border-danger-200 bg-danger-50 p-5 text-danger-700">
          <AlertCircle size={20} className="mt-0.5 shrink-0" />
          <div className="space-y-3">
            <p className="text-sm font-semibold">{error || 'Your profile could not be loaded.'}</p>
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
  const band = BAND_STYLES[summary.band] || BAND_STYLES.NO_DATA;
  const joined = teacher.dateOfJoining
    ? new Date(teacher.dateOfJoining).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section className="overflow-hidden rounded-3xl border border-warm-200 bg-card shadow-xs">
        <div className="h-24 bg-gradient-to-r from-forest-800 via-forest-700 to-sage-500" />
        <div className="flex flex-col gap-5 px-5 pb-6 sm:px-8">
          <div className="-mt-12 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-end gap-4">
              <AvatarUploader
                purpose="TEACHER_PHOTO"
                photoUrl={teacher.photoUrl}
                firstName={teacher.firstName}
                lastName={teacher.lastName}
                onChange={updatePhoto}
                size={104}
              />
              <div className="pb-1">
                <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
                  {teacher.firstName} {teacher.middleName ? `${teacher.middleName} ` : ''}
                  {teacher.lastName}
                </h1>
                <p className="mt-1 text-xs font-semibold text-warm-500">
                  {teacher.employeeId ? `Staff ID ${teacher.employeeId}` : 'Faculty member'}
                  {teacher.department?.name ? ` · ${teacher.department.name}` : ''}
                  {teacher.position?.name ? ` · ${teacher.position.name}` : ''}
                </p>
              </div>
            </div>
            <button
              onClick={() => load(true)}
              className="inline-flex items-center gap-2 self-start rounded-lg border border-warm-200 px-3 py-1.5 text-xs font-semibold text-warm-600 transition hover:bg-warm-50 sm:self-auto"
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <InfoTile label="Official email" value={teacher.email || 'Not provided'} icon={<Mail size={15} />} />
            <InfoTile label="Phone number" value={teacher.phone || 'Not provided'} icon={<Phone size={15} />} />
            <InfoTile
              label="Specialization"
              value={teacher.specialization || 'Not set'}
              icon={<BookMarked size={15} />}
            />
            <InfoTile
              label="Joined"
              value={joined || 'Not recorded'}
              icon={<CalendarDays size={15} />}
            />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="space-y-6 lg:col-span-2">
          <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
            <div className="mb-5 flex items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
                  <Target size={16} className="text-forest-700" /> Work score
                </h2>
                <p className="mt-0.5 text-xs text-warm-500">
                  How your attendance, tasks and reviews add up.
                </p>
              </div>
              <span className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide ${band.className}`}>
                {band.label}
              </span>
            </div>

            <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
              <ScoreDial score={summary.score} />
              <div className="grid flex-1 grid-cols-2 gap-3">
                <MiniStat label="Classes" value={summary.classes} />
                <MiniStat label="Students" value={summary.students} />
                <MiniStat label="Scores entered" value={summary.scoresEntered} />
                <MiniStat label="Tasks done" value={`${summary.tasks.completed}/${summary.tasks.total}`} />
              </div>
            </div>

            <div className="mt-6 space-y-3">
              {summary.components.map((component) => (
                <div key={component.key}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-charcoal-900">{component.label}</span>
                    <span className="font-bold text-warm-600">
                      {component.value === null ? '-' : `${component.value}%`}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-warm-100">
                    <div
                      className="h-full rounded-full bg-forest-600 transition-all"
                      style={{ width: `${component.value ?? 0}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-warm-500">{component.detail}</p>
                </div>
              ))}
            </div>
            {summary.tasks.overdue > 0 && (
              <p className="mt-4 rounded-lg bg-warning-50 px-3 py-2 text-[11px] font-semibold text-warning-800">
                {summary.tasks.overdue} task{summary.tasks.overdue === 1 ? '' : 's'} past the deadline.
                Clear them to lift your score.
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
            <h2 className="mb-1 flex items-center gap-2 text-sm font-bold text-charcoal-900">
              <BadgeCheck size={16} className="text-forest-700" /> Teaching assignments
            </h2>
            <p className="mb-4 text-xs text-warm-500">
              {uniqueSections.size} section{uniqueSections.size === 1 ? '' : 's'} across{' '}
              {uniqueSubjects.length} subject{uniqueSubjects.length === 1 ? '' : 's'}.
            </p>
            {assignments.length === 0 ? (
              <p className="rounded-lg bg-warm-50 px-3 py-3 text-sm font-medium text-warm-500">
                No teaching assignments recorded yet. Ask your academic coordinator to assign classes.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {assignments.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-xl border border-warm-100 bg-ivory-50 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-charcoal-900">
                        {item.subject.name}
                      </p>
                      <p className="truncate text-[11px] text-warm-500">
                        {item.section.class.name} · {item.section.name}
                      </p>
                    </div>
                    <Link
                      href="/teacher/students"
                      className="text-warm-400 transition hover:text-forest-700"
                      aria-label="View students"
                    >
                      <ArrowUpRight size={16} />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <aside className="space-y-6">
          <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
            <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
              <Sparkles size={16} className="text-forest-700" /> Your duties
            </h2>
            <p className="mt-1 text-xs text-warm-500">
              Extra responsibilities assigned by your school. These unlock shortcuts in your workspace.
            </p>
            {duties.length === 0 ? (
              <p className="mt-4 rounded-lg bg-warm-50 px-3 py-3 text-sm font-medium text-warm-500">
                No extra duties assigned right now. Your school admin or HR can add them.
              </p>
            ) : (
              <div className="mt-4 space-y-2">
                {duties.map((duty) => (
                  <Link
                    key={duty.duty}
                    href={duty.href || '/teacher/dashboard'}
                    className="flex items-start gap-3 rounded-xl border border-warm-100 bg-ivory-50 px-3 py-3 transition hover:border-forest-200 hover:bg-forest-50/50"
                  >
                    <ClipboardCheck size={16} className="mt-0.5 shrink-0 text-forest-700" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-charcoal-900">
                        {duty.label || duty.duty}
                      </span>
                      {duty.description && (
                        <span className="block text-[11px] leading-snug text-warm-500">
                          {duty.description}
                        </span>
                      )}
                    </span>
                    <ArrowUpRight size={14} className="mt-1 shrink-0 text-warm-400" />
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
            <h3 className="text-sm font-bold text-charcoal-900">This term</h3>
            <dl className="mt-3 space-y-2.5 text-sm">
              <Row label="Attendance sessions" value={summary.attendanceSessions} />
              <Row label="Tasks on time" value={`${summary.tasks.onTime}/${summary.tasks.completed}`} />
              <Row
                label="Latest review"
                value={
                  summary.review?.rating != null
                    ? `${Number(summary.review.rating).toFixed(1)} / 5`
                    : 'Not yet'
                }
              />
            </dl>
            <Link
              href="/teacher/tasks"
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-forest-700 hover:underline"
            >
              Open my tasks <ArrowUpRight size={14} />
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}

function ScoreDial({ score }: { score: number | null }) {
  const value = score ?? 0;
  const circumference = 2 * Math.PI * 52;
  const offset = circumference - (value / 100) * circumference;
  return (
    <div className="relative h-32 w-32 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeWidth="10" className="text-warm-100" />
        <circle
          cx="60"
          cy="60"
          r="52"
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="text-forest-600 transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold text-charcoal-900">{score === null ? '-' : score}</span>
        <span className="text-[10px] font-bold uppercase tracking-wide text-warm-400">out of 100</span>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-warm-100 bg-ivory-50 px-3 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wide text-warm-400">{label}</p>
      <p className="mt-0.5 text-lg font-bold text-charcoal-900">{value}</p>
    </div>
  );
}

function InfoTile({
  label,
  value,
  icon,
}: {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-warm-100 bg-ivory-50 px-3 py-2.5">
      <span className="mt-0.5 text-warm-400">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wide text-warm-400">{label}</p>
        <p className="truncate text-sm font-semibold text-charcoal-900">{value}</p>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-warm-500">{label}</dt>
      <dd className="font-semibold text-charcoal-900">{value}</dd>
    </div>
  );
}
