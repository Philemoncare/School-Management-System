'use client';

import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Flag,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Target,
  Trash2,
} from 'lucide-react';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DateField } from '@/components/ui/date-field';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
import { LoadingSpinner, Spinner } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader } from '@/components/layout/page-header';
import { ApiError } from '@/lib/api/client';
import { AchievementTimeline, formatPercent, formatShortDate } from './charts';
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
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 shrink-0 text-primary">{icon}</span>
          <div className="min-w-0">
            <CardTitle>{title}</CardTitle>
            {description && <CardDescription className="mt-0.5">{description}</CardDescription>}
          </div>
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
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
  const [goalActionError, setGoalActionError] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);
  const [busyGoalId, setBusyGoalId] = useState<string | null>(null);
  const [goalPendingDelete, setGoalPendingDelete] = useState<Goal | null>(null);

  useEffect(() => {
    if (!goalModalOpen) {
      setEditingGoal(null);
      setGoalForm({ ...emptyGoalForm });
      setGoalError('');
    }
  }, [goalModalOpen]);

  if (loading && !data) {
    return (
      <Card className="p-4 sm:p-6">
        <LoadingSpinner label="Loading development records…" />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Card className="p-4 sm:p-6">
        <ErrorState
          title="Could not load development records"
          description={error}
          action={
            onRetry ? (
              <Button
                variant="outline"
                size="sm"
                onClick={onRetry}
                leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              >
                Try again
              </Button>
            ) : undefined
          }
        />
      </Card>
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
  const activeFilterCount = [
    filters.academicYearId,
    filters.termId,
    filters.subjectId,
    filters.from,
    filters.to,
  ].filter(Boolean).length;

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
    } catch (err) {
      setGoalError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSavingGoal(false);
    }
  }

  async function updateGoalStatus(goal: Goal, status: string) {
    if (!onUpdateGoal) return;
    setBusyGoalId(goal.id);
    setGoalActionError('');
    try {
      await onUpdateGoal(goal.id, { status });
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setGoalActionError(message);
      showFeedback('ERROR', message, { title: 'Goal not updated' });
    } finally {
      setBusyGoalId(null);
    }
  }

  async function confirmDeleteGoal() {
    const goal = goalPendingDelete;
    if (!goal || !onDeleteGoal) return;
    setBusyGoalId(goal.id);
    setGoalActionError('');
    try {
      await onDeleteGoal(goal.id);
      setGoalPendingDelete(null);
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setGoalActionError(message);
      showFeedback('ERROR', message, { title: 'Goal not deleted' });
    } finally {
      setBusyGoalId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={subtitle}
        actions={
          loading ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Spinner />
              Refreshing…
            </span>
          ) : undefined
        }
      >
        {data.student && (
          <p className="text-overline text-primary">
            {data.student.fullName} · {data.student.className || 'No active class'}
            {data.student.sectionName ? ` / ${data.student.sectionName}` : ''}
            {data.student.academicYearName ? ` · ${data.student.academicYearName}` : ''}
          </p>
        )}

        {onFilterChange && (
          <FilterBar className="mt-3" onReset={() => onFilterChange({})} activeCount={activeFilterCount}>
            <div className="min-w-[180px] flex-1">
              <Select
                label="Academic year"
                value={selectedYear}
                onChange={(event) => changeFilter({ academicYearId: event.target.value })}
                options={
                  (filterOptions.academicYears || []).length === 0
                    ? [{ value: '', label: 'No academic years' }]
                    : (filterOptions.academicYears || []).map((year: any) => ({
                        value: year.id,
                        label: `${year.name}${year.isCurrent ? ' (current)' : ''}`,
                      }))
                }
              />
            </div>
            <div className="min-w-[180px] flex-1">
              <Select
                label="Term"
                value={filters.termId || ''}
                onChange={(event) => changeFilter({ termId: event.target.value })}
                options={[
                  { value: '', label: 'All terms in year' },
                  ...availableTerms.map((term: any) => ({ value: term.id, label: term.name })),
                ]}
              />
            </div>
            <div className="min-w-[180px] flex-1">
              <Select
                label="Subject"
                value={filters.subjectId || ''}
                onChange={(event) => changeFilter({ subjectId: event.target.value })}
                options={[
                  { value: '', label: 'All subjects' },
                  ...(filterOptions.subjects || []).map((subject: any) => ({
                    value: subject.id,
                    label: subject.name,
                  })),
                ]}
              />
            </div>
          </FilterBar>
        )}

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-control border border-danger-200 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-800"
          >
            {error}
          </p>
        )}
      </PageHeader>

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
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={openCreateGoal}
                    leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  >
                    New goal
                  </Button>
                ) : undefined
              }
            >
              {goalActionError && (
                <Alert type="error" className="mb-3">
                  {goalActionError}
                </Alert>
              )}
              {goals.length === 0 ? (
                <EmptyState
                  title="No personal goals yet"
                  description="Create a target such as raising your Mathematics score or improving attendance. You can track it against your real records and mark it complete whenever you achieve it."
                />
              ) : (
                <div className="space-y-3">
                  {goals.map((goal) => (
                    <div key={goal.id} className="rounded-surface border border-border bg-muted/40 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-foreground">{goal.title}</p>
                            <Badge
                              variant={
                                goal.status === 'COMPLETED'
                                  ? 'success'
                                  : goal.status === 'CANCELLED'
                                    ? 'neutral'
                                    : goal.status === 'PAUSED'
                                      ? 'warning'
                                      : 'secondary'
                              }
                            >
                              {GOAL_STATUS_LABELS[goal.status] || goal.status}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {GOAL_CATEGORIES.find((item) => item.value === goal.category)?.label || goal.category}
                            {goal.subjectName ? ` · ${goal.subjectName}` : ''}
                            {goal.targetDate ? ` · Target date ${formatShortDate(goal.targetDate)}` : ''}
                          </p>
                          {goal.description && (
                            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{goal.description}</p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {goal.status !== 'COMPLETED' && onUpdateGoal && (
                            <Button
                              variant="success"
                              size="xs"
                              isLoading={busyGoalId === goal.id}
                              onClick={() => void updateGoalStatus(goal, 'COMPLETED')}
                              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              Complete
                            </Button>
                          )}
                          {goal.status === 'COMPLETED' && onUpdateGoal && (
                            <Button
                              variant="outline"
                              size="xs"
                              isLoading={busyGoalId === goal.id}
                              onClick={() => void updateGoalStatus(goal, 'ACTIVE')}
                            >
                              Reopen
                            </Button>
                          )}
                          {onUpdateGoal && (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => openEditGoal(goal)}
                              leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              Edit
                            </Button>
                          )}
                          {onDeleteGoal && (
                            <Button
                              variant="danger"
                              size="xs"
                              isLoading={busyGoalId === goal.id}
                              onClick={() => setGoalPendingDelete(goal)}
                              leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              Delete
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className="mt-3">
                        {goal.progressSupported && goal.progressPercent !== null && goal.progressPercent !== undefined ? (
                          <>
                            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                              <span>{goal.supportingLabel || 'Current progress'}</span>
                              <span className="tabular-nums">
                                {formatPercent(goal.currentValue, 1)} / {goal.targetValue}{goal.targetUnit || ''} · {goal.progressPercent}%
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary transition-all"
                                style={{ width: `${Math.max(0, Math.min(100, goal.progressPercent))}%` }}
                              />
                            </div>
                          </>
                        ) : (
                          <p className="rounded-control border border-dashed border-border bg-card px-3 py-2 text-xs leading-relaxed text-muted-foreground">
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
              <EmptyState
                title="No upcoming examinations published"
                description="When your school publishes an examination timetable for your class, each paper will appear here with its date, time, venue and instructions."
              />
            ) : (
              <div className="space-y-3">
                {upcomingExams.map((exam) => (
                  <div
                    key={exam.id}
                    className="flex flex-col gap-2 rounded-surface border border-border bg-muted/40 p-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">{exam.subjectName}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {exam.examPeriodName ? `${exam.examPeriodName} · ` : ''}
                        {formatShortDate(exam.date)}
                        {exam.startTime ? ` · ${exam.startTime}` : ''}
                        {exam.endTime ? `–${exam.endTime}` : ''}
                      </p>
                      {exam.instructions && (
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{exam.instructions}</p>
                      )}
                    </div>
                    <Badge variant="outline" className="w-fit shrink-0">
                      {exam.roomName ? `Room: ${exam.roomName}` : 'Venue to be confirmed'}
                    </Badge>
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
              <EmptyState
                title="No teacher feedback published yet"
                description="When a teacher shares feedback or your report card remarks are published, they will appear here."
              />
            ) : (
              <div className="space-y-3">
                {feedback.map((item) => (
                  <div key={item.id} className="rounded-surface border border-border bg-muted/40 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">{item.title}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {item.teacherName || 'Teacher'}
                          {item.subjectName ? ` · ${item.subjectName}` : ''}
                          {item.termName ? ` · ${item.termName}` : ''}
                        </p>
                      </div>
                      <Badge variant="neutral">
                        {String(item.category || 'FEEDBACK').replace(/_/g, ' ')}
                      </Badge>
                    </div>
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-foreground">{item.content}</p>
                    {item.publishedAt && (
                      <p className="mt-2 text-xs text-muted-foreground">{formatShortDate(item.publishedAt)}</p>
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
              <EmptyState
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
                    className="group rounded-surface border border-border bg-muted/40 p-4 transition-colors hover:border-primary/40 hover:bg-accent"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground group-hover:text-primary">{resource.title}</p>
                      <ExternalLink
                        size={14}
                        className="mt-0.5 shrink-0 text-muted-foreground group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </div>
                    {resource.description && (
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{resource.description}</p>
                    )}
                    <p className="mt-2 text-overline">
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
              <EmptyState
                className="py-6"
                title="No subjects flagged"
                description="No subjects are currently flagged. Subjects with missing data are not treated as weak."
              />
            ) : (
              <ul className="space-y-2">
                {attention.map((subject: any) => (
                  <li key={subject.subjectId} className="rounded-surface border border-danger-200 bg-danger-50/50 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground">{subject.subjectName}</p>
                      <span className="text-sm font-semibold tabular-nums text-danger-800">
                        {formatPercent(subject.currentPercentage, 1)}
                      </span>
                    </div>
                    {subject.change !== null && subject.change < 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">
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
              <EmptyState
                className="py-6"
                title="No upcoming events"
                description="School calendar events and examination sessions will appear here once published."
              />
            ) : (
              <ul className="space-y-2">
                {upcomingEvents.map((event) => (
                  <li key={event.id} className="rounded-surface border border-border bg-muted/40 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground">{event.title}</p>
                      <Badge variant="neutral" className="shrink-0">
                        {String(event.type || 'EVENT').replace(/_/g, ' ')}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatShortDate(event.date)}
                      {event.endDate && new Date(event.endDate).getTime() !== new Date(event.date).getTime()
                        ? ` – ${formatShortDate(event.endDate)}`
                        : ''}
                      {event.startTime ? ` · ${event.startTime}` : ''}
                    </p>
                    {event.subtitle && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{event.subtitle}</p>}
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
              <EmptyState
                className="py-6"
                title="No announcements yet"
                description="Important school notices will appear here when published."
              />
            ) : (
              <ul className="space-y-3">
                {announcements.map((item) => (
                  <li key={item.id} className="rounded-surface border border-border bg-muted/40 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground">{item.title}</p>
                      {item.priority && item.priority !== 'NORMAL' && (
                        <Badge variant="warning" className="shrink-0">
                          {item.priority}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{item.content}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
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
              <EmptyState
                className="py-6"
                title="No activity recorded yet"
                description="Results, feedback, achievements and completed goals will appear here as they are added."
              />
            ) : (
              <ol className="relative space-y-4 border-l border-border pl-4">
                {timeline.map((entry) => (
                  <li key={entry.id} className="relative">
                    <span className="absolute -left-[22px] top-1 h-2.5 w-2.5 rounded-full border-2 border-card bg-primary" aria-hidden="true" />
                    <p className="text-overline">
                      {formatShortDate(entry.date)} · {String(entry.type || 'UPDATE').replace(/_/g, ' ')}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-foreground">{entry.title}</p>
                    {entry.description && (
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{entry.description}</p>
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
              <Button variant="outline" onClick={() => setGoalModalOpen(false)} disabled={savingGoal}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void submitGoal()} isLoading={savingGoal}>
                {editingGoal ? 'Save changes' : 'Create goal'}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {goalError && <Alert type="error">{goalError}</Alert>}
            <Input
              label="Goal title"
              required
              value={goalForm.title}
              onChange={(event) => setGoalForm((prev) => ({ ...prev, title: event.target.value }))}
              maxLength={120}
              placeholder="e.g. Raise Mathematics average to 80%"
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label="Category"
                value={goalForm.category}
                onChange={(event) =>
                  setGoalForm((prev) => ({
                    ...prev,
                    category: event.target.value,
                    subjectId: event.target.value === 'ACADEMIC' ? prev.subjectId : '',
                  }))
                }
                options={GOAL_CATEGORIES}
              />
              {goalForm.category === 'ACADEMIC' && (
                <Select
                  label="Subject"
                  required
                  value={goalForm.subjectId}
                  onChange={(event) => setGoalForm((prev) => ({ ...prev, subjectId: event.target.value }))}
                  options={[
                    { value: '', label: 'Select subject' },
                    ...(filterOptions.subjects || []).map((subject: any) => ({
                      value: subject.id,
                      label: subject.name,
                    })),
                  ]}
                />
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label={`Target value ${['ACADEMIC', 'ATTENDANCE', 'ASSIGNMENT'].includes(goalForm.category) ? '(%)' : '(optional)'}`}
                type="number"
                min={0}
                max={['ACADEMIC', 'ATTENDANCE', 'ASSIGNMENT'].includes(goalForm.category) ? 100 : 1000}
                step="0.1"
                value={goalForm.targetValue}
                onChange={(event) => setGoalForm((prev) => ({ ...prev, targetValue: event.target.value }))}
                placeholder="80"
              />
              <DateField
                label="Target date (optional)"
                value={goalForm.targetDate}
                onChange={(value) => setGoalForm((prev) => ({ ...prev, targetDate: value }))}
              />
            </div>
            <Textarea
              label="Notes (optional)"
              value={goalForm.description}
              onChange={(event) => setGoalForm((prev) => ({ ...prev, description: event.target.value }))}
              rows={3}
              maxLength={500}
              placeholder="What steps will you take to reach this goal?"
            />
            <p className="rounded-control border border-border bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              Progress for academic subject goals comes from your latest verified score in that subject; attendance goals use your real attendance rate; assignment goals use your real submission rate.
            </p>
          </div>
        </Modal>
      )}

      {showGoals && (
        <ConfirmDialog
          isOpen={Boolean(goalPendingDelete)}
          onClose={() => setGoalPendingDelete(null)}
          onConfirm={() => void confirmDeleteGoal()}
          title="Delete goal"
          description="Delete this goal? This cannot be undone."
          confirmLabel="Delete goal"
          cancelLabel="Cancel"
          variant="danger"
          isLoading={Boolean(goalPendingDelete && busyGoalId === goalPendingDelete.id)}
        />
      )}
    </div>
  );
}
