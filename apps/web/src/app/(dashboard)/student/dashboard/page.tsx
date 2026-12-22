'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner } from '@/components/ui/loading-state';
import {
  ArrowRight,
  BookOpen,
  Bus,
  CalendarClock,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  FolderOpen,
  Megaphone,
  MessageSquare,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function timeAgo(dateish: string | Date | null | undefined) {
  if (!dateish) return '';
  const d = new Date(dateish);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function dueMinutes(time?: string | null) {
  if (!time) return 0;
  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

const QUICK_LINKS = [
  { label: 'Timetable', href: '/student/timetable', icon: Clock },
  { label: 'Results', href: '/student/results', icon: FileSpreadsheet },
  { label: 'Fees', href: '/student/fees', icon: Wallet },
  { label: 'Library', href: '/student/library', icon: BookOpen },
  { label: 'Resources', href: '/student/resources', icon: FolderOpen },
  { label: 'Transport', href: '/student/transport', icon: Bus },
];

export default function StudentDashboard() {
  const { activeSchoolId } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    if (!activeSchoolId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch('/student/dashboard');
      setData(result);
    } catch (err: any) {
      setError(err?.message || 'Could not load your dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSchoolId]);

  if (loading && !data) {
    return <LoadingSpinner label="Loading your dashboard…" />;
  }

  if (error && !data) {
    return (
      <div className="surface-panel mx-auto max-w-lg">
        <ErrorState
          title="Dashboard unavailable"
          description={error}
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => void load()}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  if (!data) return null;

  const {
    student,
    enrollment,
    school,
    classTeacher,
    progress,
    timetable = [],
    assignments = [],
    assessments = [],
    announcements = [],
    upcomingEvents = [],
  } = data;

  const summary = progress?.summary || {};
  const attendance = progress?.attendance || {};
  const pendingAssignments = assignments.filter((a: any) => (a.submissions || []).length === 0);
  const activeEnrollment = enrollment || student.enrollments?.[0] || null;
  const initials = `${student.firstName?.[0] || ''}${student.lastName?.[0] || ''}`.toUpperCase();
  const today = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const todayClasses = [...timetable].sort((a, b) => dueMinutes(a.startTime) - dueMinutes(b.startTime));
  const dueSoon = [
    ...assignments
      .filter((a: any) => (a.submissions || []).length === 0)
      .map((a: any) => ({
        id: `a-${a.id}`,
        kind: 'Assignment',
        title: a.title,
        detail: a.subject?.name || '',
        date: a.dueDate,
      })),
    ...assessments.map((x: any) => ({
      id: `s-${x.id}`,
      kind: 'Assessment',
      title: x.title,
      detail: x.subject?.name || '',
      date: x.startDate,
    })),
  ]
    .sort((x, y) => new Date(x.date || 0).getTime() - new Date(y.date || 0).getTime())
    .slice(0, 4);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Greeting */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          {student.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={student.photoUrl}
              alt=""
              className="h-12 w-12 shrink-0 rounded-surface border border-border object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-surface bg-accent text-sm font-bold text-accent-foreground">
              {initials || 'ST'}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {greeting()}, {student.firstName}
            </h1>
            <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
              {student.studentNumber || 'ID pending'} ·{' '}
              {activeEnrollment?.class?.name || 'No class'}
              {activeEnrollment?.section?.name ? ` ${activeEnrollment.section.name}` : ''} ·{' '}
              {activeEnrollment?.academicYear?.name || ''}
              {activeEnrollment?.term?.name ? ` · ${activeEnrollment.term.name}` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs font-medium text-muted-foreground">
          <span className="hidden sm:inline">{today}</span>
          <Link
            href="/student/progress"
            className="inline-flex items-center gap-1.5 rounded-control border border-border bg-card px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <TrendingUp size={14} aria-hidden="true" /> My progress
          </Link>
        </div>
      </header>

      {/* Three essentials */}
      <section
        className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        aria-label="Your key numbers"
      >
        <div className="surface-panel flex items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-overline">Attendance</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {attendance.available ? `${Number(attendance.rate ?? 0).toFixed(1)}%` : '—'}
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary" aria-hidden="true">
            <CalendarClock size={18} />
          </span>
        </div>
        <div className="surface-panel flex items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-overline">Overall average</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {summary.hasAcademicData ? `${Number(summary.overallAverage ?? 0).toFixed(1)}%` : '—'}
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary" aria-hidden="true">
            <TrendingUp size={18} />
          </span>
        </div>
        <div className="surface-panel flex items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-overline">To do</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {pendingAssignments.length}
              <span className="ml-1.5 text-xs font-medium text-muted-foreground">
                assignment{pendingAssignments.length === 1 ? '' : 's'} pending
              </span>
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary" aria-hidden="true">
            <ClipboardList size={18} />
          </span>
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        {/* Main column */}
        <div className="space-y-6">
          {/* Today */}
          <section className="surface-panel overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Clock size={16} className="text-primary" aria-hidden="true" /> Today
              </h2>
              <Link href="/student/timetable" className="text-xs font-semibold text-primary hover:underline">
                Full timetable
              </Link>
            </div>
            {todayClasses.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm font-medium text-muted-foreground">
                No lessons scheduled for today.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {todayClasses.map((entry: any) => (
                  <li key={entry.id} className="flex items-center gap-4 px-5 py-3.5">
                    <span className="w-24 shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
                      {entry.startTime || '—'} – {entry.endTime || ''}
                    </span>
                    <span className="h-9 w-1 shrink-0 rounded-full bg-primary/70" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {entry.subject?.name || 'Subject'}
                      </p>
                      <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
                        {entry.teacher
                          ? `${entry.teacher.firstName ?? ''} ${entry.teacher.lastName ?? ''}`.trim() || 'Teacher TBA'
                          : 'Teacher TBA'}
                        {entry.room?.name ? ` · ${entry.room.name}` : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Announcements */}
          <section className="surface-panel overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Megaphone size={16} className="text-primary" aria-hidden="true" /> Announcements
              </h2>
              <Link href="/student/announcements" className="text-xs font-semibold text-primary hover:underline">
                See all
              </Link>
            </div>
            {announcements.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm font-medium text-muted-foreground">
                Nothing new from {school?.name || 'your school'} right now.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {announcements.slice(0, 3).map((item: any) => (
                  <li key={item.id} className="px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-foreground">{item.title}</p>
                      <span className="shrink-0 text-2xs font-medium text-muted-foreground">
                        {timeAgo(item.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs font-medium leading-relaxed text-muted-foreground">
                      {item.content}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Due soon */}
          <section className="surface-panel overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <ClipboardList size={16} className="text-primary" aria-hidden="true" /> Coming up
              </h2>
              <Link href="/student/assignments" className="text-xs font-semibold text-primary hover:underline">
                All work
              </Link>
            </div>
            {dueSoon.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm font-medium text-muted-foreground">
                No assignments or assessments due. You are all caught up.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {dueSoon.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                      <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                        {item.detail}
                        {item.detail ? ' · ' : ''}
                        {item.kind}
                      </p>
                    </div>
                    <Badge variant={item.kind === 'Assignment' ? 'info' : 'neutral'} className="shrink-0">
                      {item.date ? timeAgo(item.date) : 'TBA'}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Aside column */}
        <aside className="space-y-6">
          {/* Quick links */}
          <section className="surface-panel overflow-hidden">
            <h2 className="border-b border-border px-5 py-3.5 text-sm font-semibold text-foreground">
              Quick links
            </h2>
            <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3">
              {QUICK_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="flex flex-col items-center gap-1.5 rounded-surface border border-border bg-muted/30 px-2 py-3.5 text-center transition-colors hover:border-primary/40 hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <link.icon size={18} className="text-primary" aria-hidden="true" />
                  <span className="text-2xs font-semibold text-foreground">{link.label}</span>
                </Link>
              ))}
            </div>
          </section>

          {/* Class teacher */}
          <section className="surface-panel p-5">
            <p className="text-overline">Your class teacher</p>
            <p className="mt-1.5 text-sm font-semibold text-foreground">
              {classTeacher?.name || 'Not assigned yet'}
            </p>
            {classTeacher?.specialization && (
              <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                {classTeacher.specialization}
              </p>
            )}
            {classTeacher && (
              <Link
                href="/student/messages"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
              >
                <MessageSquare size={13} aria-hidden="true" /> Send a message
              </Link>
            )}
          </section>

          {/* Events */}
          <section className="surface-panel overflow-hidden">
            <h2 className="border-b border-border px-5 py-3.5 text-sm font-semibold text-foreground">
              Upcoming events
            </h2>
            {upcomingEvents.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs font-medium text-muted-foreground">
                No events published yet.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {upcomingEvents.slice(0, 3).map((event: any) => (
                  <li key={event.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{event.title}</p>
                      <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                        {timeAgo(event.date)}
                        {event.startTime ? ` · ${event.startTime}` : ''}
                      </p>
                    </div>
                    <ArrowRight size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
