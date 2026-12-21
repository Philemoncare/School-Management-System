'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import {
  AchievementTimeline,
  formatPercent,
  formatShortDate,
  TrendPill,
} from '@/components/progress/charts';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner } from '@/components/ui/loading-state';
import {
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  GraduationCap,
  Mail,
  Megaphone,
  MessageSquare,
  Phone,
  RefreshCw,
  Target,
  TrendingUp,
  User,
  Users,
} from 'lucide-react';

const panelLinkClass =
  'inline-flex items-center gap-1 rounded-control text-xs font-semibold text-primary hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40';

function Panel({
  title,
  icon,
  action,
  children,
  className = '',
}: {
  title: string;
  icon: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`surface-panel overflow-hidden ${className}`}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <span className="text-primary" aria-hidden="true">
            {icon}
          </span>
          {title}
        </h2>
        {action}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

function InlineEmpty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-surface border border-dashed border-border bg-muted/30 p-4 text-center text-xs font-medium text-muted-foreground">
      {children}
    </p>
  );
}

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
    return <LoadingSpinner label="Loading your student workspace…" />;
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
    guardian,
    profileCompletion,
    progress,
    timetable = [],
    assignments = [],
    assessments = [],
    announcements = [],
    notifications = [],
    recentAchievements = [],
    upcomingEvents = [],
    recentActivities = [],
    goals = [],
  } = data;

  const summary = progress?.summary || {};
  const attendance = progress?.attendance || {};
  const assignmentSummary = progress?.assignments || {};
  const subjects: any[] = progress?.subjectPerformance || [];
  const subjectRows = subjects.filter((row) => row.currentPercentage !== null);
  const initials = `${student.firstName?.[0] || ''}${student.lastName?.[0] || ''}`.toUpperCase();
  const activeEnrollment = enrollment || student.enrollments?.[0] || null;
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const pendingAssignments = assignments.filter((assignment: any) => (assignment.submissions || []).length === 0);
  const completion = profileCompletion || { percentage: 0, items: [], missing: [] };

  return (
    <div className="space-y-6">
      {/* Student header */}
      <section className="surface-panel overflow-hidden">
        <div className="flex flex-col gap-5 p-4 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <div className="shrink-0">
              {student.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={student.photoUrl}
                  alt={`${student.firstName} ${student.lastName}`}
                  className="h-16 w-16 rounded-surface border border-border object-cover sm:h-20 sm:w-20"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-surface bg-accent text-xl font-semibold text-accent-foreground sm:h-20 sm:w-20 sm:text-2xl">
                  {initials || 'ST'}
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-overline text-primary">{school?.name || 'Student Portal'}</p>
              <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl mt-0.5 truncate">
                {student.firstName} {student.middleName ? `${student.middleName} ` : ''}{student.lastName}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-muted-foreground">
                <span>{student.studentNumber || 'Student ID pending'}</span>
                <span aria-hidden>·</span>
                <span>
                  {activeEnrollment?.class?.name || 'No class'}
                  {activeEnrollment?.section?.name ? ` / ${activeEnrollment.section.name}` : ''}
                </span>
                <span aria-hidden>·</span>
                <span>{activeEnrollment?.academicYear?.name || 'No academic year'}</span>
                {activeEnrollment?.term?.name && (
                  <>
                    <span aria-hidden>·</span>
                    <span>{activeEnrollment.term.name}</span>
                  </>
                )}
              </p>
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Calendar size={12} aria-hidden="true" /> {today}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/student/profile"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <User size={14} aria-hidden="true" /> My Profile
            </Link>
            <Link
              href="/student/progress"
              className={buttonVariants({ variant: 'primary', size: 'sm' })}
            >
              <TrendingUp size={14} aria-hidden="true" /> Progress Analytics
            </Link>
            <Link
              href="/student/development"
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              <Target size={14} aria-hidden="true" /> Development
            </Link>
          </div>
        </div>

        {/* Quick overview */}
        <div className="grid grid-cols-2 gap-px border-t border-border bg-border lg:grid-cols-4">
          <div className="bg-card p-4 sm:p-5">
            <p className="text-overline">Overall average</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {summary.hasAcademicData ? formatPercent(summary.overallAverage, 1) : '-'}
            </p>
            {summary.hasAcademicData ? (
              <div className="mt-1.5"><TrendPill direction={summary.trend} delta={summary.change} label={summary.trendLabel} /></div>
            ) : (
              <p className="mt-1 text-xs font-medium text-muted-foreground">Published results pending</p>
            )}
          </div>
          <div className="bg-card p-4 sm:p-5">
            <p className="text-overline">Attendance</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {attendance.available ? formatPercent(attendance.rate, 1) : '-'}
            </p>
            <p className="mt-1 text-xs font-medium text-muted-foreground">
              {attendance.available ? `${attendance.present} present · ${attendance.late} late · ${attendance.absent} absent · ${attendance.excused} excused` : 'No attendance records yet'}
            </p>
          </div>
          <div className="bg-card p-4 sm:p-5">
            <p className="text-overline">Assignments</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {pendingAssignments.length} <span className="text-xs font-medium text-muted-foreground">pending</span>
            </p>
            <p className="mt-1 text-xs font-medium text-muted-foreground">
              {assignmentSummary.available ? `${assignmentSummary.completed}/${assignmentSummary.total} submitted (${expression(assignmentSummary.completionRate)}%)` : 'No assignments published yet'}
            </p>
          </div>
          <div className="bg-card p-4 sm:p-5">
            <p className="text-overline">Profile completion</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{completion.percentage}%</p>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${completion.percentage}%` }} />
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {/* Academic overview */}
          <Panel
            title="Academic overview"
            icon={<TrendingUp size={18} />}
            action={<Link href="/student/progress" className={panelLinkClass}>Full analytics <ArrowRight size={12} aria-hidden="true" /></Link>}
          >
            {subjectRows.length === 0 ? (
              <EmptyState
                className="py-8"
                icon={<BookOpen size={22} aria-hidden="true" />}
                title="No verified academic results yet"
                description="Your subject averages and trend will appear once your school publishes results or verifies assessment scores. Nothing is estimated before then."
              />
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {subjectRows.slice(0, 4).map((subject) => (
                    <div
                      key={subject.subjectId}
                      className={`rounded-surface border p-3.5 ${
                        subject.needsImprovement
                          ? 'border-warning-200 bg-warning-50/50'
                          : 'border-border bg-muted/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-foreground">{subject.subjectName}</p>
                        <span className="text-sm font-semibold tabular-nums text-foreground">{formatPercent(subject.currentPercentage, 1)}</span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className={`h-full rounded-full ${subject.needsImprovement ? 'bg-warning-500' : 'bg-primary'}`}
                          style={{ width: `${Math.max(2, Math.min(100, subject.currentPercentage))}%` }}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <TrendPill direction={subject.trend} delta={subject.change} label={subject.trendLabel} />
                        {subject.needsImprovement && <Badge variant="warning">Needs attention</Badge>}
                      </div>
                    </div>
                  ))}
                </div>
                {subjectRows.length > 4 && (
                  <p className="text-xs font-medium text-muted-foreground">
                    Showing 4 of {subjectRows.length} subjects with verified scores. Open progress analytics for the full comparison.
                  </p>
                )}
                {(summary.subjectsNeedingImprovement || []).length > 0 && (
                  <div className="rounded-surface border border-warning-200 bg-warning-50/60 p-3.5">
                    <p className="text-overline text-warning-800">Subjects needing attention</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {(summary.subjectsNeedingImprovement || []).map((subject: any) => subject.subjectName).join(', ')}
                    </p>
                  </div>
                )}
              </div>
            )}
          </Panel>

          {/* Attendance overview */}
          <Panel
            title="Attendance overview"
            icon={<CheckCircle2 size={18} />}
            action={<Link href="/student/attendance" className={panelLinkClass}>Attendance history <ArrowRight size={12} aria-hidden="true" /></Link>}
          >
            {attendance.available ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: 'Present', value: attendance.present, cls: 'text-success-700 bg-success-50 border-success-200' },
                    { label: 'Late', value: attendance.late, cls: 'text-warning-800 bg-warning-50 border-warning-200' },
                    { label: 'Absent', value: attendance.absent, cls: 'text-danger-700 bg-danger-50 border-danger-200' },
                    { label: 'Excused', value: attendance.excused, cls: 'text-muted-foreground bg-muted border-border' },
                  ].map((item) => (
                    <div key={item.label} className={`rounded-surface border p-3 ${item.cls}`}>
                      <p className="text-2xs font-semibold uppercase tracking-wide">{item.label}</p>
                      <p className="mt-0.5 text-xl font-semibold tabular-nums">{item.value}</p>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-medium text-muted-foreground">
                  <span>Attendance rate: <strong className="text-foreground">{formatPercent(attendance.rate, 1)}</strong></span>
                  <span>Consistency: <strong className="text-foreground">{String(attendance.consistency || 'NO_DATA').replace(/_/g, ' ')}</strong></span>
                  {attendance.absent > 0 && <span>{attendance.absent} session{attendance.absent === 1 ? '' : 's'} missed</span>}
                </div>
                {attendance.timeline?.length > 0 && (
                  <div className="flex items-end gap-2 overflow-x-auto pb-1" role="img" aria-label="Attendance rate by month">
                    {attendance.timeline.slice(-6).map((month: any) => (
                      <div key={month.key || month.label} className="flex min-w-[54px] flex-1 flex-col items-center gap-1">
                        <div className="flex h-16 w-full items-end rounded-control bg-muted px-1.5">
                          <div
                            className="w-full rounded-t-md bg-primary"
                            style={{ height: `${Math.max(4, Math.min(100, month.rate || 0))}%` }}
                            title={`${month.label || month.month}: ${formatPercent(month.rate, 1)}`}
                          />
                        </div>
                        <span className="text-2xs font-medium text-muted-foreground">{month.label || month.month}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <EmptyState
                className="py-8"
                icon={<Calendar size={22} aria-hidden="true" />}
                title="No attendance records yet"
                description="Your attendance summary will appear after your class register is marked."
              />
            )}
          </Panel>

          {/* Today's timetable */}
          <Panel
            title="Today's timetable"
            icon={<Clock size={18} />}
            action={<Link href="/student/timetable" className={panelLinkClass}>Full schedule <ArrowRight size={12} aria-hidden="true" /></Link>}
          >
            {timetable.length === 0 ? (
              <InlineEmpty>No timetable entries are scheduled for today.</InlineEmpty>
            ) : (
              <ul className="divide-y divide-border">
                {timetable.map((entry: any) => (
                  <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                    <div>
                      <p className="text-sm font-semibold text-foreground">{entry.subject?.name || 'Subject'}</p>
                      <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                        {entry.teacher ? `${entry.teacher.firstName} ${entry.teacher.lastName}` : 'Teacher'}
                        {entry.room?.name ? ` · ${entry.room.name}` : ''}
                      </p>
                    </div>
                    <span className="rounded-control border border-border bg-muted px-2.5 py-1 text-xs font-medium tabular-nums text-foreground">
                      {entry.startTime}-{entry.endTime}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* Assignments + assessments */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Panel
              title="Upcoming assignments"
              icon={<ClipboardList size={18} />}
              action={<Link href="/student/assignments" className={panelLinkClass}>All</Link>}
            >
              {assignments.length === 0 ? (
                <InlineEmpty>No assignments published yet.</InlineEmpty>
              ) : (
                <ul className="space-y-2.5">
                  {assignments.slice(0, 4).map((assignment: any) => {
                    const submitted = (assignment.submissions || []).length > 0;
                    return (
                      <li key={assignment.id} className="rounded-surface border border-border bg-muted/30 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-foreground">{assignment.title}</p>
                          <Badge variant={submitted ? 'success' : 'warning'} className="shrink-0">
                            {submitted ? 'Submitted' : 'Pending'}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs font-medium text-muted-foreground">
                          {assignment.subject?.name || 'Subject'} · Due {formatShortDate(assignment.dueDate)}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <Panel
              title="Upcoming assessments"
              icon={<FileText size={18} />}
              action={<Link href="/student/assessments" className={panelLinkClass}>All</Link>}
            >
              {assessments.length === 0 ? (
                <InlineEmpty>No assessments published yet.</InlineEmpty>
              ) : (
                <ul className="space-y-2.5">
                  {assessments.slice(0, 4).map((assessment: any) => (
                    <li key={assessment.id} className="rounded-surface border border-border bg-muted/30 p-3">
                      <p className="text-sm font-semibold text-foreground">{assessment.title}</p>
                      <p className="mt-1 text-xs font-medium text-muted-foreground">
                        {assessment.subject?.name || 'Subject'}
                        {assessment.startDate ? ` · ${formatShortDate(assessment.startDate)}` : ''}
                        {assessment.assessmentType ? ` · ${String(assessment.assessmentType).replace(/_/g, ' ')}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>

        {/* Right rail */}
        <div className="space-y-6">
          {/* Profile completion */}
          <Panel title="Complete your profile" icon={<User size={18} />}>
            <div className="flex items-center justify-between text-sm font-semibold text-foreground">
              <span>{completion.completedCount}/{completion.totalCount} items complete</span>
              <span className="tabular-nums text-primary">{completion.percentage}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${completion.percentage}%` }} />
            </div>
            {completion.missing?.length > 0 ? (
              <>
                <p className="mt-3 text-xs font-medium text-muted-foreground">Still missing:</p>
                <ul className="mt-1.5 space-y-1.5">
                  {completion.items?.filter((item: any) => !item.completed).slice(0, 5).map((item: any) => (
                    <li key={item.key} className="flex items-start justify-between gap-2 text-xs font-medium text-foreground">
                      <span>{item.label}</span>
                      <span className="shrink-0 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {item.editable ? 'You can edit' : 'School office'}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-3 text-xs font-medium text-success-700">Your profile is complete.</p>
            )}
            <Link href="/student/profile" className={`${panelLinkClass} mt-3`}>
              Update personal details <ArrowRight size={12} aria-hidden="true" />
            </Link>
          </Panel>

          {/* School & class teacher */}
          <Panel title="School & class teacher" icon={<Building2 size={18} />}>
            <div className="space-y-3">
              <div>
                <p className="text-sm font-semibold text-foreground">{school?.name || 'School name unavailable'}</p>
                {school?.motto && <p className="mt-0.5 text-xs font-medium italic text-muted-foreground">{school.motto}</p>}
                {school?.address && <p className="mt-1 text-xs font-medium text-muted-foreground">{school.address}</p>}
                <div className="mt-1.5 space-y-1 text-xs font-medium text-muted-foreground">
                  {school?.phone && (
                    <p className="flex items-center gap-1.5"><Phone size={11} aria-hidden="true" /> {school.phone}</p>
                  )}
                  {school?.email && (
                    <p className="flex items-center gap-1.5"><Mail size={11} aria-hidden="true" /> {school.email}</p>
                  )}
                </div>
              </div>
              <div className="rounded-surface border border-border bg-muted/30 p-3.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-control bg-accent text-primary" aria-hidden="true">
                    <GraduationCap size={16} />
                  </span>
                  <div>
                    <p className="text-overline">Class teacher</p>
                    <p className="text-sm font-semibold text-foreground">{classTeacher?.name || 'Not assigned yet'}</p>
                  </div>
                </div>
                {classTeacher && (
                  <div className="mt-2 space-y-1 text-xs font-medium text-muted-foreground">
                    {classTeacher.specialization && <p>{classTeacher.specialization}</p>}
                    {classTeacher.email && <p className="flex items-center gap-1.5"><Mail size={11} aria-hidden="true" /> {classTeacher.email}</p>}
                    {classTeacher.phone && <p className="flex items-center gap-1.5"><Phone size={11} aria-hidden="true" /> {classTeacher.phone}</p>}
                  </div>
                )}
              </div>
              {guardian && (
                <div className="rounded-surface border border-border bg-muted/30 p-3.5">
                  <p className="text-overline">
                    Primary guardian{guardian.relation ? ` · ${guardian.relation}` : ''}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-foreground">{guardian.name}</p>
                  {guardian.phone && <p className="mt-1 text-xs font-medium text-muted-foreground">{guardian.phone}</p>}
                </div>
              )}
            </div>
          </Panel>

          {/* Goals */}
          <Panel
            title="Personal goals"
            icon={<Target size={18} />}
            action={<Link href="/student/development" className={panelLinkClass}>Manage</Link>}
          >
            {goals.length === 0 ? (
              <InlineEmpty>No goals yet. Set a target to track your progress.</InlineEmpty>
            ) : (
              <ul className="space-y-3">
                {goals.map((goal: any) => (
                  <li key={goal.id}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">{goal.title}</p>
                      <span className="shrink-0 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">{goal.status}</span>
                    </div>
                    {goal.progressSupported && goal.progressPercent !== null ? (
                      <>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, goal.progressPercent))}%` }} />
                        </div>
                        <p className="mt-1 text-xs font-medium text-muted-foreground">
                          {formatPercent(goal.currentValue, 1)} / target {goal.targetValue}{goal.targetUnit || ''}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 text-xs font-medium text-muted-foreground">{goal.status === 'COMPLETED' ? 'Completed' : 'Tracking starts when records are published'}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* Recent achievements */}
          <Panel
            title="Recent achievements"
            icon={<Award size={18} />}
            action={<Link href="/student/development" className={panelLinkClass}>All</Link>}
          >
            {recentAchievements.length === 0 ? (
              <InlineEmpty>Achievements recorded by your school will appear here.</InlineEmpty>
            ) : (
              <AchievementTimeline achievements={recentAchievements} compact />
            )}
          </Panel>

          {/* Upcoming events */}
          <Panel title="Upcoming events" icon={<CalendarClock size={18} />}>
            {upcomingEvents.length === 0 ? (
              <InlineEmpty>No upcoming school events or examinations published.</InlineEmpty>
            ) : (
              <ul className="space-y-2">
                {upcomingEvents.slice(0, 5).map((event: any) => (
                  <li key={event.id} className="rounded-surface border border-border bg-muted/30 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground">{event.title}</p>
                      <span className="shrink-0 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {String(event.type || 'EVENT').replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                      {formatShortDate(event.date)}
                      {event.startTime ? ` · ${event.startTime}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* Announcements */}
          <Panel title="Announcements" icon={<Megaphone size={18} />}>
            {announcements.length === 0 ? (
              <InlineEmpty>No announcements published yet.</InlineEmpty>
            ) : (
              <ul className="space-y-3">
                {announcements.slice(0, 4).map((item: any) => (
                  <li key={item.id} className="rounded-surface border border-border bg-muted/30 p-3">
                    <p className="text-sm font-semibold text-foreground">{item.title}</p>
                    <p className="mt-1 line-clamp-3 whitespace-pre-line text-xs font-medium leading-relaxed text-muted-foreground">{item.content}</p>
                    <p className="mt-1.5 text-2xs font-medium text-muted-foreground">{formatShortDate(item.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* Activity */}
          <Panel title="Recent activity" icon={<Users size={18} />}>
            {recentActivities.length === 0 ? (
              <InlineEmpty>Your recent results, feedback and achievements will appear here.</InlineEmpty>
            ) : (
              <ol className="relative space-y-4 border-l border-border pl-4">
                {recentActivities.map((entry: any) => (
                  <li key={entry.id} className="relative">
                    <span className="absolute -left-[22px] top-1 h-2.5 w-2.5 rounded-full border-2 border-card bg-primary" aria-hidden="true" />
                    <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">{formatShortDate(entry.date)}</p>
                    <p className="mt-0.5 text-sm font-semibold text-foreground">{entry.title}</p>
                    {entry.description && <p className="mt-0.5 line-clamp-2 text-xs font-medium text-muted-foreground">{entry.description}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          {/* Notifications */}
          {notifications.length > 0 && (
            <Panel title="Notifications" icon={<MessageSquare size={18} />}>
              <ul className="space-y-2">
                {notifications.slice(0, 4).map((item: any) => (
                  <li key={item.id} className="rounded-surface border border-border bg-muted/30 p-3">
                    <p className="text-sm font-semibold text-foreground">{item.title}</p>
                    {item.message && <p className="mt-0.5 line-clamp-2 text-xs font-medium text-muted-foreground">{item.message}</p>}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function expression(value: number | null | undefined) {
  if (value === null || value === undefined) return '-';
  return Math.round(Number(value));
}
