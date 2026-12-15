'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  Filter,
  Flag,
  Loader2,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import {
  AchievementTimeline,
  EmptyBlock,
  formatPercent,
  formatShortDate,
} from './charts';
import type { ProgressFilterState } from './progress-dashboard';

const GOAL_CATEGORIES = [
  { value: 'ACADEMIC', label: 'Academic subject' },
  { value: 'ATTENDANCE', label: 'Attendance' },
  { value: 'ASSIGNMENT', label: 'Assignment completion' },
  { value: 'PERSONAL_DEVELOPMENT', label: 'Personal development' },
  { value: 'GENERAL', label: 'General goal' },
];

const GOAL_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Active',
  COMPLETED: 'Completed',
  PAUSED: 'Paused',
  CANCELLED: 'Cancelled',
};

type Goal = {
  id: string;
  title: string;
  description?: string | null;
  category: string;
  subjectId?: string | null;
  subjectName?: string | null;
  targetValue?: number | null;
  targetUnit?: string | null;
  targetDate?: string | null;
  status: string;
  completedAt?: string | null;
  currentValue?: number | null;
  supportingLabel?: string | null;
  progressSupported?: boolean;
  progressPercent?: number | null;
  progressNote?: string | null;
};

interface Props {
  data: any;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  filters?: ProgressFilterState;
  onFilterChange?: (next: ProgressFilterState) => void;
  title?: string;
  subtitle?: string;
  showGoals?: boolean;
  onCreateGoal?: (payload: any) => Promise<void>;
  onUpdateGoal?: (goalId: string, payload: any) => Promise<void>;
  onDeleteGoal?: (goalId: string) => Promise<void>;
  children?: React.ReactNode;
}

function Section({
  title,
  description,
  icon,
  action,
  children,
}: {
  title: string;
  description?: string;
  icon: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-warm-100 p-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 shrink-0 text-forest-700">{icon}</span>
          <div>
            <h2 className="text-sm font-bold text-charcoal-900 sm:text-base">{title}</h2>
            {description && <p className="mt-0.5 text-[11px] font-medium leading-relaxed text-warm-500">{description}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

const emptyGoalForm = {
  title: '',
  description: '',
  category: 'ACADEMIC',
  subjectId: '',
  targetValue: '',
  targetDate: '',
};

export default function DevelopmentView({
  data,
  loading = false,
  error = null,
  onRetry,
  filters = {},
  onFilterChange,
  title = 'Development & Engagement',
  subtitle = 'Personal goals, upcoming exams, teacher feedback, shared learning resources and important school updates.',
  showGoals = true,
  onCreateGoal,
  onUpdateGoal,
  onDeleteGoal,
  children,
}: Props) {
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [goalForm, setGoalForm] = useState({ ...emptyGoalForm });
  const [goalError, setGoalError] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);
  const [busyGoalId, setBusyGoalId] = useState<string | null>(null);

  useEffect(() => {
    if (!goalModalOpen) {
      setEditingGoal(null);
      setGoalForm({ ...emptyGoalForm });
      setGoalError('');
    }
  }, [goalModalOpen]);

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-warm-200 bg-card py-20 text-center">
        <Loader2 className="animate-spin text-forest-700" size={28} />
        <p className="text-xs font-semibold text-warm-500">Loading development records…</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-danger-200 bg-danger-50 p-6 text-center">
        <AlertCircle className="mx-auto mb-2 text-danger-600" size={28} />
        <p className="text-sm font-bold text-danger-800">Could not load development records</p>
        <p className="mx-auto mt-1 max-w-md text-xs font-medium text-danger-700">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white hover:bg-forest-800"
          >
            <RefreshCw size={14} /> Try again
          </button>
        )}
      </div>
    );
  }

  if (!data) return null;

  const progress = data.progress || {};
  const filterOptions = progress.filterOptions || { academicYears: [], terms: [], subjects: [] };
  const selectedYear = filters.academicYearId || progress.filters?.academicYearId || '';
  const availableTerms = (filterOptions.terms || []).filter(
    (term: any) => !selectedYear || term.academicYearId === selectedYear,
  );
  const goals: Goal[] = showGoals ? data.goals || [] : [];
  const feedback: any[] = data.feedback || [];
  const resources: any[] = data.resources || [];
  const upcomingExams: any[] = data.upcomingExams || [];
  const upcomingEvents: any[] = data.upcomingEvents || [];
  const announcements: any[] = data.announcements || [];
  const timeline: any[] = data.activityTimeline || [];
  const attention: any[] = data.subjectsNeedingAttention || [];

  function changeFilter(patch: Partial<ProgressFilterState>) {
    if (!onFilterChange) return;
    const next: ProgressFilterState = { ...filters, ...patch };
    if (patch.academicYearId !== undefined && patch.academicYearId !== filters.academicYearId) {
      next.termId = '';
    }
    onFilterChange(next);
  }

  function openCreateGoal() {
    setEditingGoal(null);
    setGoalForm({ ...emptyGoalForm });
    setGoalError('');
    setGoalModalOpen(true);
  }

  function openEditGoal(goal: Goal) {
    setEditingGoal(goal);
    setGoalForm({
      title: goal.title || '',
      description: goal.description || '',
      category: goal.category || 'ACADEMIC',
      subjectId: goal.subjectId || '',
      targetValue: goal.targetValue !== null && goal.targetValue !== undefined ? String(goal.targetValue) : '',
      targetDate: goal.targetDate ? new Date(goal.targetDate).toISOString().slice(0, 10) : '',
    });
    setGoalError('');
    setGoalModalOpen(true);
  }

  async function submitGoal() {
    const isEdit = Boolean(editingGoal);
    const titleValue = goalForm.title.trim();
    if (!titleValue) {
      setGoalError('Enter a goal title.');
      return;
    }
    if (goalForm.category === 'ACADEMIC' && !goalForm.subjectId) {
      setGoalError('Choose the subject this academic goal applies to so progress can be tracked from verified scores.');
      return;
    }
    if (goalForm.targetValue !== '' && (Number.isNaN(Number(goalForm.targetValue)) || Number(goalForm.targetValue) <= 0)) {
      setGoalError('Target value must be a positive number.');
      return;
    }
    if (
      ['ACADEMIC', 'ATTENDANCE', 'ASSIGNMENT'].includes(goalForm.category) &&
      goalForm.targetValue !== '' &&
      Number(goalForm.targetValue) > 100
    ) {
      setGoalError('Percentage targets cannot be above 100.');
      return;
    }
    const payload: any = {
      title: titleValue,
      description: goalForm.description.trim() || null,
      category: goalForm.category,
      subjectId: goalForm.category === 'ACADEMIC' ? goalForm.subjectId || null : null,
      targetValue: goalForm.targetValue === '' ? null : Number(goalForm.targetValue),
      targetDate: goalForm.targetDate || null,
    };
    setSavingGoal(true);
    setGoalError('');
    try {
      if (isEdit && editingGoal) {
        if (onUpdateGoal) await onUpdateGoal(editingGoal.id, payload);
      } else if (onCreateGoal) {
        await onCreateGoal(payload);
      }
      setGoalModalOpen(false);
    } catch (err: any) {
      setGoalError(err?.message || 'Could not save the goal.');
    } finally {
      setSavingGoal(false);
    }
  }

  async function updateGoalStatus(goal: Goal, status: string) {
    if (!onUpdateGoal) return;
    setBusyGoalId(goal.id);
    try {
      await onUpdateGoal(goal.id, { status });
    } finally {
      setBusyGoalId(null);
    }
  }

  async function removeGoal(goalId: string) {
    if (!onDeleteGoal) return;
    if (!window.confirm('Delete this goal? This cannot be undone.')) return;
    setBusyGoalId(goalId);
    try {
      await onDeleteGoal(goalId);
    } finally {
      setBusyGoalId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-black tracking-tight text-charcoal-900 sm:text-2xl">{title}</h1>
              {loading && <Loader2 size={16} className="animate-spin text-forest-700" aria-label="Refreshing" />}
            </div>
            <p className="mt-1 max-w-2xl text-xs font-medium leading-relaxed text-warm-500">{subtitle}</p>
            {data.student && (
              <p className="mt-2 text-[11px] font-bold uppercase tracking-wide text-forest-700">
                {data.student.fullName} · {data.student.className || 'No active class'}
                {data.student.sectionName ? ` / ${data.student.sectionName}` : ''}
                {data.student.academicYearName ? ` · ${data.student.academicYearName}` : ''}
              </p>
            )}
          </div>
        </div>

        {onFilterChange && (
          <div className="mt-5 grid grid-cols-1 gap-3 border-t border-warm-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                <Filter size={11} /> Academic year
              </span>
              <select
                value={selectedYear}
                onChange={(event) => changeFilter({ academicYearId: event.target.value })}
                className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
              >
                {(filterOptions.academicYears || []).length === 0 && <option value="">No academic years</option>}
                {(filterOptions.academicYears || []).map((year: any) => (
                  <option key={year.id} value={year.id}>
                    {year.name}
                    {year.isCurrent ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Term</span>
              <select
                value={filters.termId || ''}
                onChange={(event) => changeFilter({ termId: event.target.value })}
                className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
              >
                <option value="">All terms in year</option>
                {availableTerms.map((term: any) => (
                  <option key={term.id} value={term.id}>
                    {term.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Subject</span>
              <select
                value={filters.subjectId || ''}
                onChange={(event) => changeFilter({ subjectId: event.target.value })}
                className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
              >
                <option value="">All subjects</option>
                {(filterOptions.subjects || []).map((subject: any) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => onFilterChange({})}
                className="inline-flex h-10 w-full items-center justify-center gap-1 rounded-xl border border-warm-200 bg-ivory-50 px-3 text-[11px] font-bold text-warm-600 transition hover:bg-warm-100"
              >
                <RotateCcw size={13} /> Reset filters
              </button>
            </div>
          </div>
        )}
        {error && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-[11px] font-semibold text-danger-800">
            <AlertCircle size={14} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}
      </div>

      {children}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {showGoals && (
            <Section
              title="My academic goals"
              description="Set personal targets. Progress is measured only from published school records, never estimated."
              icon={<Target size={18} />}
              action={
                onCreateGoal ? (
                  <button
                    type="button"
                    onClick={openCreateGoal}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-3 py-2 text-[11px] font-bold text-white transition hover:bg-forest-800"
                  >
                    <Plus size={14} /> New goal
                  </button>
                ) : undefined
              }
            >
              {goals.length === 0 ? (
                <EmptyBlock
                  title="No personal goals yet"
                  description="Create a target such as raising your Mathematics score or improving attendance. You can track it against your real records and mark it complete whenever you achieve it."
                />
              ) : (
                <div className="space-y-3">
                  {goals.map((goal) => (
                    <div key={goal.id} className="rounded-xl border border-warm-200 bg-ivory-50/40 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-charcoal-900">{goal.title}</p>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                                goal.status === 'COMPLETED'
                                  ? 'border-sage-200 bg-sage-50 text-forest-700'
                                  : goal.status === 'CANCELLED'
                                    ? 'border-warm-200 bg-warm-100 text-warm-600'
                                    : goal.status === 'PAUSED'
                                      ? 'border-warning-200 bg-warning-50 text-warning-800'
                                      : 'border-forest-200 bg-forest-50 text-forest-800'
                              }`}
                            >
                              {GOAL_STATUS_LABELS[goal.status] || goal.status}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] font-semibold text-warm-500">
                            {GOAL_CATEGORIES.find((item) => item.value === goal.category)?.label || goal.category}
                            {goal.subjectName ? ` · ${goal.subjectName}` : ''}
                            {goal.targetDate ? ` · Target date ${formatShortDate(goal.targetDate)}` : ''}
                          </p>
                          {goal.description && (
                            <p className="mt-1.5 text-xs font-medium leading-relaxed text-warm-600">{goal.description}</p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {goal.status !== 'COMPLETED' && onUpdateGoal && (
                            <button
                              type="button"
                              disabled={busyGoalId === goal.id}
                              onClick={() => void updateGoalStatus(goal, 'COMPLETED')}
                              className="inline-flex items-center gap-1 rounded-lg border border-sage-200 bg-sage-50 px-2 py-1.5 text-[10px] font-bold text-forest-800 hover:bg-sage-100 disabled:opacity-50"
                            >
                              <CheckCircle2 size={12} /> Complete
                            </button>
                          )}
                          {goal.status === 'COMPLETED' && onUpdateGoal && (
                            <button
                              type="button"
                              disabled={busyGoalId === goal.id}
                              onClick={() => void updateGoalStatus(goal, 'ACTIVE')}
                              className="inline-flex items-center gap-1 rounded-lg border border-warm-200 bg-card px-2 py-1.5 text-[10px] font-bold text-warm-600 hover:bg-warm-100 disabled:opacity-50"
                            >
                              Reopen
                            </button>
                          )}
                          {onUpdateGoal && (
                            <button
                              type="button"
                              onClick={() => openEditGoal(goal)}
                              className="inline-flex items-center gap-1 rounded-lg border border-warm-200 bg-card px-2 py-1.5 text-[10px] font-bold text-warm-600 hover:bg-warm-100"
                            >
                              <Pencil size={12} /> Edit
                            </button>
                          )}
                          {onDeleteGoal && (
                            <button
                              type="button"
                              disabled={busyGoalId === goal.id}
                              onClick={() => void removeGoal(goal.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-danger-200 bg-danger-50 px-2 py-1.5 text-[10px] font-bold text-danger-700 hover:bg-danger-100 disabled:opacity-50"
                            >
                              <Trash2 size={12} /> Delete
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-3">
                        {goal.progressSupported && goal.progressPercent !== null && goal.progressPercent !== undefined ? (
                          <>
                            <div className="flex items-center justify-between text-[10px] font-bold text-warm-600">
                              <span>{goal.supportingLabel || 'Current progress'}</span>
                              <span className="tabular-nums">
                                {formatPercent(goal.currentValue, 1)} / {goal.targetValue}{goal.targetUnit || ''} · {goal.progressPercent}%
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-warm-100">
                              <div
                                className="h-full rounded-full bg-forest-600 transition-all"
                                style={{ width: `${Math.max(0, Math.min(100, goal.progressPercent))}%` }}
                              />
                            </div>
                          </>
                        ) : (
                          <p className="rounded-lg border border-dashed border-warm-200 bg-card px-3 py-2 text-[11px] font-medium leading-relaxed text-warm-500">
                            {goal.progressPercent === 100
                              ? 'Marked completed by you.'
                              : goal.progressNote || 'Progress tracking activates when linked school records are published.'}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          )}

          <Section
            title="Upcoming examinations"
            description="Published examination timetable sessions for your class and enrolled subjects."
            icon={<CalendarClock size={18} />}
          >
            {upcomingExams.length === 0 ? (
              <EmptyBlock
                title="No upcoming examinations published"
                description="When your school publishes an examination timetable for your class, each paper will appear here with its date, time, venue and instructions."
              />
            ) : (
              <div className="space-y-3">
                {upcomingExams.map((exam) => (
                  <div key={exam.id} className="flex flex-col gap-2 rounded-xl border border-warm-200 bg-ivory-50/40 p-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-sm font-bold text-charcoal-900">{exam.subjectName}</p>
                      <p className="mt-0.5 text-[11px] font-semibold text-warm-500">
                        {exam.examPeriodName ? `${exam.examPeriodName} · ` : ''}
                        {formatShortDate(exam.date)}
                        {exam.startTime ? ` · ${exam.startTime}` : ''}
                        {exam.endTime ? `–${exam.endTime}` : ''}
                      </p>
                      {exam.instructions && (
                        <p className="mt-1.5 text-[11px] font-medium leading-relaxed text-warm-600">{exam.instructions}</p>
                      )}
                    </div>
                    <span className="inline-flex w-fit items-center gap-1 rounded-lg border border-warm-200 bg-card px-2.5 py-1 text-[10px] font-bold text-warm-600">
                      {exam.roomName ? `Room: ${exam.roomName}` : 'Venue to be confirmed'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section
            title="Teacher feedback & approved remarks"
            description="Feedback shared by your teachers and remarks published on your report card."
            icon={<MessageSquare size={18} />}
          >
            {feedback.length === 0 ? (
              <EmptyBlock
                title="No teacher feedback published yet"
                description="When a teacher shares feedback or your report card remarks are published, they will appear here."
              />
            ) : (
              <div className="space-y-3">
                {feedback.map((item) => (
                  <div key={item.id} className="rounded-xl border border-warm-200 bg-ivory-50/40 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-charcoal-900">{item.title}</p>
                        <p className="mt-0.5 text-[11px] font-semibold text-warm-500">
                          {item.teacherName || 'Teacher'}
                          {item.subjectName ? ` · ${item.subjectName}` : ''}
                          {item.termName ? ` · ${item.termName}` : ''}
                        </p>
                      </div>
                      <span className="rounded-full border border-warm-200 bg-card px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warm-500">
                        {(item.category || 'FEEDBACK').replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-line text-xs font-medium leading-relaxed text-charcoal-800">{item.content}</p>
                    {item.publishedAt && (
                      <p className="mt-2 text-[10px] font-semibold text-warm-400">{formatShortDate(item.publishedAt)}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section
            title="Shared learning resources"
            description="Materials shared by your teachers for your class, section or subjects."
            icon={<BookOpen size={18} />}
          >
            {resources.length === 0 ? (
              <EmptyBlock
                title="No learning resources shared yet"
                description="When teachers publish notes, videos, practice papers or useful links for your class, they will be listed here."
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {resources.map((resource) => (
                  <a
                    key={resource.id}
                    href={resource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group rounded-xl border border-warm-200 bg-ivory-50/40 p-4 transition hover:border-forest-300 hover:bg-sage-50/50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-charcoal-900 group-hover:text-forest-800">{resource.title}</p>
                      <ExternalLink size={14} className="mt-0.5 shrink-0 text-warm-400 group-hover:text-forest-700" />
                    </div>
                    {resource.description && (
                      <p className="mt-1 text-[11px] font-medium leading-relaxed text-warm-600">{resource.description}</p>
                    )}
                    <p className="mt-2 text-[10px] font-bold uppercase tracking-wide text-warm-400">
                      {String(resource.type || 'RESOURCE').replace(/_/g, ' ')}
                      {resource.subjectName ? ` · ${resource.subjectName}` : ''}
                      {resource.teacherName ? ` · ${resource.teacherName}` : ''}
                    </p>
                  </a>
                ))}
              </div>
            )}
          </Section>

          <Section
            title="Achievements & certificates"
            description="Recognitions recorded by your school with optional certificate links."
            icon={<Award size={18} />}
          >
            <AchievementTimeline achievements={data.achievements || []} />
          </Section>
        </div>

        <div className="space-y-6">
          <Section
            title="Subjects needing attention"
            description="Based on published scores or declines in verified records."
            icon={<Flag size={18} />}
          >
            {attention.length === 0 ? (
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-xs font-medium leading-relaxed text-warm-500">
                No subjects are currently flagged. Subjects with missing data are not treated as weak.
              </p>
            ) : (
              <ul className="space-y-2">
                {attention.map((subject: any) => (
                  <li key={subject.subjectId} className="rounded-xl border border-terracotta-200 bg-terracotta-50/50 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-charcoal-900">{subject.subjectName}</p>
                      <span className="text-xs font-black tabular-nums text-terracotta-800">{formatPercent(subject.currentPercentage, 1)}</span>
                    </div>
                    {subject.change !== null && subject.change < 0 && (
                      <p className="mt-1 text-[10px] font-semibold text-warm-600">
                        Down {Math.abs(subject.change)} points compared with the previous score.
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Upcoming events"
            description="Published school calendar events and examinations."
            icon={<Calendar size={18} />}
          >
            {upcomingEvents.length === 0 ? (
              <EmptyBlock
                title="No upcoming events"
                description="School calendar events and examination sessions will appear here once published."
              />
            ) : (
              <ul className="space-y-2">
                {upcomingEvents.map((event) => (
                  <li key={event.id} className="rounded-xl border border-warm-200 bg-ivory-50/40 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-charcoal-900">{event.title}</p>
                      <span className="shrink-0 rounded-full border border-warm-200 bg-card px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-warm-500">
                        {String(event.type || 'EVENT').replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] font-semibold text-warm-500">
                      {formatShortDate(event.date)}
                      {event.endDate && new Date(event.endDate).getTime() !== new Date(event.date).getTime()
                        ? ` – ${formatShortDate(event.endDate)}`
                        : ''}
                      {event.startTime ? ` · ${event.startTime}` : ''}
                    </p>
                    {event.subtitle && <p className="mt-1 text-[11px] font-medium leading-relaxed text-warm-600">{event.subtitle}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Announcements"
            description="Published notices for students and your class."
            icon={<Megaphone size={18} />}
          >
            {announcements.length === 0 ? (
              <EmptyBlock
                title="No announcements yet"
                description="Important school notices will appear here when published."
              />
            ) : (
              <ul className="space-y-3">
                {announcements.map((item) => (
                  <li key={item.id} className="rounded-xl border border-warm-200 bg-ivory-50/40 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-charcoal-900">{item.title}</p>
                      {item.priority && item.priority !== 'NORMAL' && (
                        <span className="shrink-0 rounded-full border border-warning-200 bg-warning-50 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-warning-800">
                          {item.priority}
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-[11px] font-medium leading-relaxed text-warm-600">{item.content}</p>
                    <p className="mt-2 text-[10px] font-semibold text-warm-400">
                      {formatShortDate(item.publishAt || item.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Activity timeline"
            description="Recent verified milestones from your records."
            icon={<ClipboardList size={18} />}
          >
            {timeline.length === 0 ? (
              <EmptyBlock
                title="No activity recorded yet"
                description="Results, feedback, achievements and completed goals will appear here as they are added."
              />
            ) : (
              <ol className="relative space-y-4 border-l border-warm-200 pl-4">
                {timeline.map((entry) => (
                  <li key={entry.id} className="relative">
                    <span className="absolute -left-[22px] top-1 h-2.5 w-2.5 rounded-full border-2 border-card bg-forest-600" />
                    <p className="text-[10px] font-bold uppercase tracking-wide text-warm-400">
                      {formatShortDate(entry.date)} · {String(entry.type || 'UPDATE').replace(/_/g, ' ')}
                    </p>
                    <p className="mt-0.5 text-xs font-bold text-charcoal-900">{entry.title}</p>
                    {entry.description && (
                      <p className="mt-0.5 line-clamp-2 text-[11px] font-medium leading-relaxed text-warm-500">{entry.description}</p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>
      </div>

      {showGoals && (
        <Modal
          isOpen={goalModalOpen}
          onClose={() => !savingGoal && setGoalModalOpen(false)}
          title={editingGoal ? 'Edit personal goal' : 'New personal goal'}
          size="md"
          footerActions={
            <>
              <button
                type="button"
                disabled={savingGoal}
                onClick={() => setGoalModalOpen(false)}
                className="rounded-xl border border-warm-200 bg-card px-4 py-2 text-xs font-bold text-warm-600 hover:bg-warm-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingGoal}
                onClick={() => void submitGoal()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white hover:bg-forest-800 disabled:opacity-60"
              >
                {savingGoal && <Loader2 size={13} className="animate-spin" />}
                {editingGoal ? 'Save changes' : 'Create goal'}
              </button>
            </>
          }
        >
          <div className="space-y-3">
            {goalError && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-[11px] font-semibold text-danger-800">
                <AlertCircle size={14} className="mt-0.5 shrink-0" /> {goalError}
              </div>
            )}
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Goal title *</span>
              <input
                value={goalForm.title}
                onChange={(event) => setGoalForm((prev) => ({ ...prev, title: event.target.value }))}
                maxLength={120}
                placeholder="e.g. Raise Mathematics average to 80%"
                className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Category</span>
                <select
                  value={goalForm.category}
                  onChange={(event) => setGoalForm((prev) => ({ ...prev, category: event.target.value, subjectId: event.target.value === 'ACADEMIC' ? prev.subjectId : '' }))}
                  className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
                >
                  {GOAL_CATEGORIES.map((category) => (
                    <option key={category.value} value={category.value}>
                      {category.label}
                    </option>
                  ))}
                </select>
              </label>
              {goalForm.category === 'ACADEMIC' && (
                <label className="block">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Subject *</span>
                  <select
                    value={goalForm.subjectId}
                    onChange={(event) => setGoalForm((prev) => ({ ...prev, subjectId: event.target.value }))}
                    className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
                  >
                    <option value="">Select subject</option>
                    {(filterOptions.subjects || []).map((subject: any) => (
                      <option key={subject.id} value={subject.id}>
                        {subject.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                  Target value {['ACADEMIC', 'ATTENDANCE', 'ASSIGNMENT'].includes(goalForm.category) ? '(%)' : '(optional)'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={goalForm.category === 'ACADEMIC' || goalForm.category === 'ATTENDANCE' || goalForm.category === 'ASSIGNMENT' ? 100 : 1000}
                  step="0.1"
                  value={goalForm.targetValue}
                  onChange={(event) => setGoalForm((prev) => ({ ...prev, targetValue: event.target.value }))}
                  placeholder="80"
                  className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
                />
              </label>
              <label className="block">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Target date (optional)</span>
                <input
                  type="date"
                  value={goalForm.targetDate}
                  onChange={(event) => setGoalForm((prev) => ({ ...prev, targetDate: event.target.value }))}
                  className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Notes (optional)</span>
              <textarea
                value={goalForm.description}
                onChange={(event) => setGoalForm((prev) => ({ ...prev, description: event.target.value }))}
                rows={3}
                maxLength={500}
                placeholder="What steps will you take to reach this goal?"
                className="mt-1 w-full rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-medium text-charcoal-900 outline-none focus:border-forest-500"
              />
            </label>
            <p className="rounded-xl border border-warm-100 bg-ivory-50/60 px-3 py-2 text-[11px] font-medium leading-relaxed text-warm-500">
              Progress for academic subject goals comes from your latest verified score in that subject; attendance goals use your real attendance rate; assignment goals use your real submission rate.
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
