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
import {
  AlertCircle,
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
    <section className={`overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs ${className}`}>
      <div className="flex items-center justify-between gap-3 border-b border-warm-100 p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900 sm:text-base">
          <span className="text-forest-700">{icon}</span>
          {title}
        </h2>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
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
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-24 text-center">
        <RefreshCw size={26} className="animate-spin text-forest-700" />
        <p className="text-xs font-semibold text-warm-500">Loading your student workspace…</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-danger-200 bg-danger-50 p-6 text-center">
        <AlertCircle className="mx-auto mb-2 text-danger-600" size={28} />
        <p className="text-sm font-bold text-danger-800">Dashboard unavailable</p>
        <p className="mt-1 text-xs font-medium text-danger-700">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white hover:bg-forest-800"
        >
          <RefreshCw size={14} /> Try again
        </button>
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
      {/* Hero */}
      <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
        <div className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <div className="shrink-0">
              {student.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={student.photoUrl}
                  alt={`${student.firstName} ${student.lastName}`}
                  className="h-16 w-16 rounded-2xl border border-warm-200 object-cover sm:h-20 sm:w-20"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-sage-50 text-xl font-black text-forest-800 sm:h-20 sm:w-20 sm:text-2xl">
                  {initials || 'ST'}
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-forest-700">{school?.name || 'Student Portal'}</p>
              <h1 className="mt-0.5 truncate text-xl font-black tracking-tight text-charcoal-900 sm:text-2xl">
                {student.firstName} {student.middleName ? `${student.middleName} ` : ''}{student.lastName}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-warm-600">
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
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-warm-500">
                <Calendar size={12} /> {today}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/student/profile" className="inline-flex items-center gap-1.5 rounded-xl border border-warm-200 bg-ivory-50 px-3.5 py-2 text-xs font-bold text-warm-700 hover:bg-warm-100">
              <User size={14} /> My Profile
            </Link>
            <Link href="/student/progress" className="inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-forest-800">
              <TrendingUp size={14} /> Progress Analytics
            </Link>
            <Link href="/student/development" className="inline-flex items-center gap-1.5 rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-2 text-xs font-bold text-forest-800 hover:bg-forest-100">
              <Target size={14} /> Development
            </Link>
          </div>
        </div>

        {/* Quick overview */}
        <div className="grid grid-cols-2 gap-px border-t border-warm-100 bg-warm-100 lg:grid-cols-4">
          <div className="bg-card p-4 sm:p-5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Overall average</p>
            <p className="mt-1 text-2xl font-black tabular-nums text-charcoal-900">
              {summary.hasAcademicData ? formatPercent(summary.overallAverage, 1) : '—'}
            </p>
            {summary.hasAcademicData ? (
              <div className="mt-1.5"><TrendPill direction={summary.trend} delta={summary.change} label={summary.trendLabel} /></div>
            ) : (
              <p className="mt-1 text-[10px] font-medium text-warm-400">Published results pending</p>
            )}
          </div>
          <div className="bg-card p-4 sm:p-5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Attendance</p>
            <p className="mt-1 text-2xl font-black tabular-nums text-charcoal-900">
              {attendance.available ? formatPercent(attendance.rate, 1) : '—'}
            </p>
            <p className="mt-1 text-[10px] font-semibold text-warm-500">
              {attendance.available ? `${attendance.present} present · ${attendance.late} late · ${attendance.absent} absent · ${attendance.excused} excused` : 'No attendance records yet'}
            </p>
          </div>
          <div className="bg-card p-4 sm:p-5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Assignments</p>
            <p className="mt-1 text-2xl font-black tabular-nums text-charcoal-900">
              {pendingAssignments.length} <span className="text-xs font-bold text-warm-400">pending</span>
            </p>
            <p className="mt-1 text-[10px] font-semibold text-warm-500">
              {assignmentSummary.available ? `${assignmentSummary.completed}/${assignmentSummary.total} submitted (${expression(assignmentSummary.completionRate)}%)` : 'No assignments published yet'}
            </p>
          </div>
          <div className="bg-card p-4 sm:p-5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Profile completion</p>
            <p className="mt-1 text-2xl font-black tabular-nums text-charcoal-900">{completion.percentage}%</p>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-warm-100">
              <div className="h-full rounded-full bg-forest-600" style={{ width: `${completion.percentage}%` }} />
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
            action={<Link href="/student/progress" className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 hover:underline">Full analytics <ArrowRight size={12} /></Link>}
          >
            {subjectRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-5 text-center">
                <BookOpen size={26} className="mx-auto mb-2 text-warm-300" />
                <p className="text-xs font-bold text-charcoal-900">No verified academic results yet</p>
                <p className="mx-auto mt-1 max-w-md text-[11px] font-medium leading-relaxed text-warm-500">
                  Your subject averages and trend will appear once your school publishes results or verifies assessment scores. Nothing is estimated before then.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {subjectRows.slice(0, 4).map((subject) => (
                    <div key={subject.subjectId} className={`rounded-xl border p-3.5 ${subject.needsImprovement ? 'border-terracotta-200 bg-terracotta-50/40' : 'border-warm-200 bg-ivory-50/40'}`}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-charcoal-900">{subject.subjectName}</p>
                        <span className="text-sm font-black tabular-nums text-charcoal-900">{formatPercent(subject.currentPercentage, 1)}</span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-warm-100">
                        <div
                          className={`h-full rounded-full ${subject.needsImprovement ? 'bg-terracotta-500' : 'bg-forest-600'}`}
                          style={{ width: `${Math.max(2, Math.min(100, subject.currentPercentage))}%` }}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <TrendPill direction={subject.trend} delta={subject.change} label={subject.trendLabel} />
                        {subject.needsImprovement && <span className="text-[10px] font-bold text-terracotta-800">Needs attention</span>}
                      </div>
                    </div>
                  ))}
                </div>
                {subjectRows.length > 4 && (
                  <p className="text-[11px] font-medium text-warm-500">
                    Showing 4 of {subjectRows.length} subjects with verified scores. Open progress analytics for the full comparison.
                  </p>
                )}
                {(summary.subjectsNeedingImprovement || []).length > 0 && (
                  <div className="rounded-xl border border-terracotta-200 bg-terracotta-50/50 p-3.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-terracotta-800">Subjects needing attention</p>
                    <p className="mt-1 text-xs font-semibold text-charcoal-900">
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
            action={<Link href="/student/attendance" className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 hover:underline">Attendance history <ArrowRight size={12} /></Link>}
          >
            {attendance.available ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: 'Present', value: attendance.present, cls: 'text-forest-700 bg-sage-50 border-sage-200' },
                    { label: 'Late', value: attendance.late, cls: 'text-warning-800 bg-warning-50 border-warning-200' },
                    { label: 'Absent', value: attendance.absent, cls: 'text-danger-700 bg-danger-50 border-danger-200' },
                    { label: 'Excused', value: attendance.excused, cls: 'text-charcoal-700 bg-warm-50 border-warm-200' },
                  ].map((item) => (
                    <div key={item.label} className={`rounded-xl border p-3 ${item.cls}`}>
                      <p className="text-[10px] font-extrabold uppercase tracking-wide">{item.label}</p>
                      <p className="mt-0.5 text-xl font-black tabular-nums">{item.value}</p>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] font-semibold text-warm-600">
                  <span>Attendance rate: <strong className="text-charcoal-900">{formatPercent(attendance.rate, 1)}</strong></span>
                  <span>Consistency: <strong className="text-charcoal-900">{String(attendance.consistency || 'NO_DATA').replace(/_/g, ' ')}</strong></span>
                  {attendance.absent > 0 && <span>{attendance.absent} session{attendance.absent === 1 ? '' : 's'} missed</span>}
                </div>
                {attendance.timeline?.length > 0 && (
                  <div className="flex items-end gap-2 overflow-x-auto pb-1">
                    {attendance.timeline.slice(-6).map((month: any) => (
                      <div key={month.key || month.label} className="flex min-w-[54px] flex-1 flex-col items-center gap-1">
                        <div className="flex h-16 w-full items-end rounded-lg bg-ivory-100 px-1.5">
                          <div
                            className="w-full rounded-t-md bg-forest-500"
                            style={{ height: `${Math.max(4, Math.min(100, month.rate || 0))}%` }}
                            title={`${month.label || month.month}: ${formatPercent(month.rate, 1)}`}
                          />
                        </div>
                        <span className="text-[9px] font-semibold text-warm-500">{month.label || month.month}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-5 text-center">
                <Calendar size={26} className="mx-auto mb-2 text-warm-300" />
                <p className="text-xs font-bold text-charcoal-900">No attendance records yet</p>
                <p className="mx-auto mt-1 max-w-md text-[11px] font-medium leading-relaxed text-warm-500">
                  Your attendance summary will appear after your class register is marked.
                </p>
              </div>
            )}
          </Panel>

          {/* Today's timetable */}
          <Panel
            title="Today's timetable"
            icon={<Clock size={18} />}
            action={<Link href="/student/timetable" className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 hover:underline">Full schedule <ArrowRight size={12} /></Link>}
          >
            {timetable.length === 0 ? (
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center text-xs font-medium text-warm-500">
                No timetable entries are scheduled for today.
              </p>
            ) : (
              <ul className="divide-y divide-warm-100">
                {timetable.map((entry: any) => (
                  <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <p className="text-xs font-bold text-charcoal-900">{entry.subject?.name || 'Subject'}</p>
                      <p className="mt-0.5 text-[11px] font-semibold text-warm-500">
                        {entry.teacher ? `${entry.teacher.firstName} ${entry.teacher.lastName}` : 'Teacher'}
                        {entry.room?.name ? ` · ${entry.room.name}` : ''}
                      </p>
                    </div>
                    <span className="rounded-lg border border-warm-200 bg-ivory-50 px-2.5 py-1 text-[11px] font-bold text-charcoal-700">
                      {entry.startTime}–{entry.endTime}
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
              action={<Link href="/student/assignments" className="text-[11px] font-bold text-forest-700 hover:underline">All</Link>}
            >
              {assignments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center text-xs font-medium text-warm-500">
                  No assignments published yet.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {assignments.slice(0, 4).map((assignment: any) => {
                    const submitted = (assignment.submissions || []).length > 0;
                    return (
                      <li key={assignment.id} className="rounded-xl border border-warm-100 bg-ivory-50/40 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-bold text-charcoal-900">{assignment.title}</p>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase ${submitted ? 'bg-sage-50 text-forest-700' : 'bg-warning-50 text-warning-800'}`}>
                            {submitted ? 'Submitted' : 'Pending'}
                          </span>
                        </div>
                        <p className="mt-1 text-[10px] font-semibold text-warm-500">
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
              action={<Link href="/student/assessments" className="text-[11px] font-bold text-forest-700 hover:underline">All</Link>}
            >
              {assessments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center text-xs font-medium text-warm-500">
                  No assessments published yet.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {assessments.slice(0, 4).map((assessment: any) => (
                    <li key={assessment.id} className="rounded-xl border border-warm-100 bg-ivory-50/40 p-3">
                      <p className="text-xs font-bold text-charcoal-900">{assessment.title}</p>
                      <p className="mt-1 text-[10px] font-semibold text-warm-500">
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
            <div className="flex items-center justify-between text-xs font-bold text-charcoal-900">
              <span>{completion.completedCount}/{completion.totalCount} items complete</span>
              <span className="tabular-nums text-forest-700">{completion.percentage}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-warm-100">
              <div className="h-full rounded-full bg-forest-600" style={{ width: `${completion.percentage}%` }} />
            </div>
            {completion.missing?.length > 0 ? (
              <>
                <p className="mt-3 text-[11px] font-semibold text-warm-500">Still missing:</p>
                <ul className="mt-1.5 space-y-1">
                  {completion.items?.filter((item: any) => !item.completed).slice(0, 5).map((item: any) => (
                    <li key={item.key} className="flex items-start justify-between gap-2 text-[11px] font-medium text-warm-600">
                      <span>{item.label}</span>
                      <span className="shrink-0 text-[9px] font-extrabold uppercase tracking-wide text-warm-400">
                        {item.editable ? 'You can edit' : 'School office'}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-3 text-[11px] font-semibold text-forest-700">Your profile is complete.</p>
            )}
            <Link href="/student/profile" className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 hover:underline">
              Update personal details <ArrowRight size={12} />
            </Link>
          </Panel>

          {/* School & class teacher */}
          <Panel title="School & class teacher" icon={<Building2 size={18} />}>
            <div className="space-y-3">
              <div>
                <p className="text-xs font-bold text-charcoal-900">{school?.name || 'School name unavailable'}</p>
                {school?.motto && <p className="mt-0.5 text-[11px] font-medium italic text-warm-500">{school.motto}</p>}
                {school?.address && <p className="mt-1 text-[11px] font-medium text-warm-500">{school.address}</p>}
                <div className="mt-1.5 space-y-1 text-[11px] font-medium text-warm-600">
                  {school?.phone && (
                    <p className="flex items-center gap-1.5"><Phone size={11} /> {school.phone}</p>
                  )}
                  {school?.email && (
                    <p className="flex items-center gap-1.5"><Mail size={11} /> {school.email}</p>
                  )}
                </div>
              </div>
              <div className="rounded-xl border border-warm-100 bg-ivory-50/50 p-3.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sage-50 text-forest-700"><GraduationCap size={16} /></span>
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-400">Class teacher</p>
                    <p className="text-xs font-bold text-charcoal-900">{classTeacher?.name || 'Not assigned yet'}</p>
                  </div>
                </div>
                {classTeacher && (
                  <div className="mt-2 space-y-1 text-[11px] font-medium text-warm-600">
                    {classTeacher.specialization && <p>{classTeacher.specialization}</p>}
                    {classTeacher.email && <p className="flex items-center gap-1.5"><Mail size={11} /> {classTeacher.email}</p>}
                    {classTeacher.phone && <p className="flex items-center gap-1.5"><Phone size={11} /> {classTeacher.phone}</p>}
                  </div>
                )}
              </div>
              {guardian && (
                <div className="rounded-xl border border-warm-100 bg-ivory-50/50 p-3.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                    Primary guardian{guardian.relation ? ` · ${guardian.relation}` : ''}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-charcoal-900">{guardian.name}</p>
                  {guardian.phone && <p className="mt-1 text-[11px] font-medium text-warm-600">{guardian.phone}</p>}
                </div>
              )}
            </div>
          </Panel>

          {/* Goals */}
          <Panel
            title="Personal goals"
            icon={<Target size={18} />}
            action={<Link href="/student/development" className="text-[11px] font-bold text-forest-700 hover:underline">Manage</Link>}
          >
            {goals.length === 0 ? (
              <div className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center">
                <p className="text-xs font-semibold text-warm-500">No goals yet. Set a target to track your progress.</p>
              </div>
            ) : (
              <ul className="space-y-3">
                {goals.map((goal: any) => (
                  <li key={goal.id}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-bold text-charcoal-900">{goal.title}</p>
                      <span className="shrink-0 text-[10px] font-bold uppercase text-warm-400">{goal.status}</span>
                    </div>
                    {goal.progressSupported && goal.progressPercent !== null ? (
                      <>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-warm-100">
                          <div className="h-full rounded-full bg-forest-600" style={{ width: `${Math.max(0, Math.min(100, goal.progressPercent))}%` }} />
                        </div>
                        <p className="mt-1 text-[10px] font-semibold text-warm-500">
                          {formatPercent(goal.currentValue, 1)} / target {goal.targetValue}{goal.targetUnit || ''}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 text-[10px] font-medium text-warm-500">{goal.status === 'COMPLETED' ? 'Completed' : 'Tracking starts when records are published'}</p>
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
            action={<Link href="/student/development" className="text-[11px] font-bold text-forest-700 hover:underline">All</Link>}
          >
            {recentAchievements.length === 0 ? (
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center text-xs font-medium text-warm-500">
                Achievements recorded by your school will appear here.
              </p>
            ) : (
              <AchievementTimeline achievements={recentAchievements} compact />
            )}
          </Panel>

          {/* Upcoming events */}
          <Panel title="Upcoming events" icon={<CalendarClock size={18} />}>
            {upcomingEvents.length === 0 ? (
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center text-xs font-medium text-warm-500">
                No upcoming school events or examinations published.
              </p>
            ) : (
              <ul className="space-y-2">
                {upcomingEvents.slice(0, 5).map((event: any) => (
                  <li key={event.id} className="rounded-xl border border-warm-100 bg-ivory-50/40 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-charcoal-900">{event.title}</p>
                      <span className="shrink-0 text-[9px] font-extrabold uppercase tracking-wide text-warm-400">
                        {String(event.type || 'EVENT').replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] font-semibold text-warm-500">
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
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center text-xs font-medium text-warm-500">
                No announcements published yet.
              </p>
            ) : (
              <ul className="space-y-3">
                {announcements.slice(0, 4).map((item: any) => (
                  <li key={item.id} className="rounded-xl border border-warm-100 bg-ivory-50/40 p-3">
                    <p className="text-xs font-bold text-charcoal-900">{item.title}</p>
                    <p className="mt-1 line-clamp-3 whitespace-pre-line text-[11px] font-medium leading-relaxed text-warm-600">{item.content}</p>
                    <p className="mt-1.5 text-[10px] font-semibold text-warm-400">{formatShortDate(item.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* Activity */}
          <Panel title="Recent activity" icon={<Users size={18} />}>
            {recentActivities.length === 0 ? (
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center text-xs font-medium text-warm-500">
                Your recent results, feedback and achievements will appear here.
              </p>
            ) : (
              <ol className="relative space-y-4 border-l border-warm-200 pl-4">
                {recentActivities.map((entry: any) => (
                  <li key={entry.id} className="relative">
                    <span className="absolute -left-[22px] top-1 h-2.5 w-2.5 rounded-full border-2 border-card bg-forest-600" />
                    <p className="text-[10px] font-bold uppercase tracking-wide text-warm-400">{formatShortDate(entry.date)}</p>
                    <p className="mt-0.5 text-xs font-bold text-charcoal-900">{entry.title}</p>
                    {entry.description && <p className="mt-0.5 line-clamp-2 text-[11px] font-medium text-warm-500">{entry.description}</p>}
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
                  <li key={item.id} className="rounded-xl border border-warm-100 bg-ivory-50/40 p-3">
                    <p className="text-xs font-bold text-charcoal-900">{item.title}</p>
                    {item.message && <p className="mt-0.5 line-clamp-2 text-[11px] font-medium text-warm-500">{item.message}</p>}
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
  if (value === null || value === undefined) return '—';
  return Math.round(Number(value));
}
