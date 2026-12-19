'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { useSchoolAppearance } from '@/hooks/use-school-appearance';
import { useRealtime, useRealtimeEvent } from '@/hooks/use-realtime';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable } from '@/components/ui/loading-state';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableEmptyRow,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Activity,
  ArrowUpRight,
  Bell,
  BookOpen,
  Building2,
  CalendarCheck,
  ClipboardList,
  CreditCard,
  GraduationCap,
  Layers,
  Megaphone,
  RefreshCw,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';

/* ------------------------------------------------------------------ types */

interface AuditActor {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
}

interface Announcement {
  id: string;
  title: string;
  content: string;
  targetAudience?: string | null;
  priority?: string | null;
  createdAt: string;
}

interface MetricsResponse {
  stats: {
    students: number;
    teachers: number;
    staff: number;
    activeClasses: number;
    attendanceRate: string;
    outstandingFees: number | string;
    totalInvoiced: number | string;
  };
  academicContext: { year: string; term: string };
  recentActivity: {
    id: string;
    action: string;
    module: string;
    userId?: string | null;
    user?: AuditActor | null;
    time: string;
  }[];
  announcements: Announcement[];
}

interface SchoolProfile {
  id: string;
  name: string;
  currency?: string | null;
  timezone?: string | null;
}

interface DepartmentSummary {
  id: string;
  name: string;
  isActive: boolean;
}

interface SubjectSummary {
  id: string;
  name: string;
  isActive?: boolean;
}

interface AttendanceClassRow {
  classId: string;
  className: string;
  present: number;
  absent: number;
  late: number;
  total: number;
  attendanceRate: number;
}

interface AttendanceReport {
  summary: {
    totalRecords: number;
    present: number;
    absent: number;
    late: number;
    excused: number;
    attendanceRate: number;
  };
  classBreakdown: AttendanceClassRow[];
  notClockedIn?: { date: string; count: number; items?: unknown[] };
  policy?: { timezone?: string | null };
}

interface ExamPeriod {
  id: string;
  name: string;
  code: string;
  status: string;
  startDate: string;
  endDate: string;
  academicYear?: { name?: string | null } | null;
  term?: { name?: string | null } | null;
  _count?: { sessions?: number };
}

interface PerformanceOverview {
  academicYear?: { id: string; name: string } | null;
  term?: { id: string; name: string } | null;
  summary: {
    studentCount: number;
    classAverage: number;
    attendanceRate: number;
    topPerformers: number;
    needsSupport: number;
  };
  access?: { restricted?: boolean; message?: string };
}

interface FinanceMetrics {
  totalBilled: number | string;
  totalCollected: number | string;
  outstanding: number | string;
  overdueCount: number;
  collectionRate: string | number;
  studentsWithBalance: number;
  unpaidInvoices: number;
  partiallyPaidInvoices: number;
}

interface ActivityEntry {
  id: string;
  action: string;
  module: string;
  createdAt: string;
  userId?: string | null;
  user?: AuditActor | null;
}

interface TaskStats {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
  overdue: number;
  submittedForReview: number;
  returnedForRevision: number;
  cancelled: number;
}

interface AdminTask {
  id: string;
  title: string;
  category: string;
  priority: string;
  status: string;
  dueDate: string;
  assignedTo?: { firstName?: string | null; lastName?: string | null } | null;
}

interface Section<T> {
  data: T | null;
  error: string | null;
}

interface DashboardState {
  metrics: Section<MetricsResponse>;
  school: Section<SchoolProfile>;
  departments: Section<DepartmentSummary[]>;
  subjects: Section<SubjectSummary[]>;
  attendance: Section<AttendanceReport>;
  exams: Section<ExamPeriod[]>;
  performance: Section<PerformanceOverview>;
  finance: Section<FinanceMetrics>;
  activity: Section<ActivityEntry[]>;
  taskStats: Section<TaskStats>;
  tasks: Section<AdminTask[]>;
}

type SectionKey = keyof DashboardState;

const EMPTY_STATE: DashboardState = {
  metrics: { data: null, error: null },
  school: { data: null, error: null },
  departments: { data: null, error: null },
  subjects: { data: null, error: null },
  attendance: { data: null, error: null },
  exams: { data: null, error: null },
  performance: { data: null, error: null },
  finance: { data: null, error: null },
  activity: { data: null, error: null },
  taskStats: { data: null, error: null },
  tasks: { data: null, error: null },
};

/* ---------------------------------------------------------------- helpers */

function todayKey() {
  const now = new Date();
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function money(value: string | number | null | undefined, currency?: string | null) {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = currency?.trim().toUpperCase();
  if (code && /^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: code,
        maximumFractionDigits: 2,
      }).format(safe);
    } catch {
      // Unknown currency code: fall back to a plain amount.
    }
  }
  return safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function actorName(user?: AuditActor | null) {
  if (!user) return 'System';
  const name = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
  return name || user.email || 'System';
}

function percent(value: string | number | null | undefined) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return '—';
  return `${amount.toFixed(1)}%`;
}

function toSection<T>(result: PromiseSettledResult<T>): Section<T> {
  if (result.status === 'fulfilled') {
    return { data: result.value, error: null };
  }
  return { data: null, error: ApiError.getStandardErrorMessage(result.reason) };
}

function isOpenTask(task: AdminTask) {
  return !['COMPLETED', 'CANCELLED'].includes(task.status);
}

/* ------------------------------------------------------------- components */

function MetricTile({
  label,
  value,
  hint,
  href,
  icon,
  loading,
}: {
  label: string;
  value: string;
  hint: string;
  href: string;
  icon: React.ReactNode;
  loading?: boolean;
}) {
  return (
    <Link href={href} className="group block">
      <Card className="h-full p-4 transition-colors group-hover:border-primary/40">
        <div className="flex items-start justify-between gap-3">
          <p className="text-overline">{label}</p>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
            {icon}
          </span>
        </div>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
          {loading ? <span className="inline-block h-6 w-20 animate-pulse rounded bg-muted" /> : value}
        </p>
        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
          {hint}
          <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
        </p>
      </Card>
    </Link>
  );
}

function SectionCard({
  title,
  description,
  href,
  linkLabel,
  icon,
  children,
}: {
  title: string;
  description?: string;
  href?: string;
  linkLabel?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            {icon}
            {title}
          </h2>
          {description && (
            <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        {href && (
          <Link
            href={href}
            className="shrink-0 text-xs font-medium text-primary underline-offset-4 hover:underline"
          >
            {linkLabel ?? 'View all'}
          </Link>
        )}
      </div>
      {children}
    </Card>
  );
}

function SectionMessage({
  error,
  onRetry,
  empty,
}: {
  error: string | null;
  onRetry: () => void;
  empty?: { title: string; description: string; icon?: React.ReactNode };
}) {
  if (error) {
    return (
      <ErrorState
        title="This section could not be loaded"
        description={error}
        action={
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        }
      />
    );
  }
  if (empty) {
    return (
      <EmptyState
        icon={empty.icon}
        title={empty.title}
        description={empty.description}
      />
    );
  }
  return null;
}

/* ------------------------------------------------------------------- page */

export default function SchoolDashboardPage() {
  const router = useRouter();
  const { user, activeSchoolId } = useAuth();
  const { appearance } = useSchoolAppearance();
  const { socket } = useRealtime();

  const [state, setState] = useState<DashboardState>(EMPTY_STATE);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const lastRealtimeRefresh = useRef(0);

  const roles = useMemo(
    () => collectUserRoles(user, activeSchoolId),
    [user, activeSchoolId],
  );
  const isSchoolAdmin =
    roles.includes('SCHOOL_ADMIN') && !roles.some((role) => role.startsWith('PLATFORM_'));

  const background = isSchoolAdmin && appearance?.backgroundImage ? appearance : null;
  const overlay = Math.min(100, Math.max(0, Number(background?.backgroundOverlay ?? 78)));

  const schoolName =
    state.school.data?.name ||
    user?.memberships?.find((m: any) => m.schoolId === activeSchoolId)?.school?.name ||
    user?.memberships?.[0]?.school?.name ||
    'School workspace';

  const currency = state.school.data?.currency ?? null;

  const load = useCallback(async () => {
    const day = todayKey();
    const results = await Promise.allSettled([
      apiFetch('/schools/dashboard/metrics') as Promise<MetricsResponse>,
      apiFetch('/schools/me') as Promise<SchoolProfile>,
      apiFetch('/hr/departments?includeInactive=false') as Promise<DepartmentSummary[]>,
      apiFetch('/subjects') as Promise<SubjectSummary[]>,
      apiFetch(`/attendance/reports/summary?startDate=${day}&endDate=${day}`) as Promise<AttendanceReport>,
      apiFetch('/results/exam-periods') as Promise<ExamPeriod[]>,
      apiFetch('/results/performance/overview') as Promise<PerformanceOverview>,
      apiFetch('/finance/dashboard') as Promise<{ metrics: FinanceMetrics }>,
      apiFetch('/schools/dashboard/activity') as Promise<ActivityEntry[]>,
      apiFetch('/teacher-tasks/stats') as Promise<TaskStats>,
      apiFetch('/teacher-tasks?limit=25') as Promise<{ items: AdminTask[] }>,
    ]);

    const [
      metricsResult,
      schoolResult,
      departmentsResult,
      subjectsResult,
      attendanceResult,
      examsResult,
      performanceResult,
      financeResult,
      activityResult,
      taskStatsResult,
      tasksResult,
    ] = results;

    const metrics = toSection(metricsResult);
    // The activity log is restricted to administrators; fall back to the
    // short feed embedded in the metrics payload rather than showing nothing.
    const activity: Section<ActivityEntry[]> =
      activityResult.status === 'fulfilled'
        ? { data: activityResult.value, error: null }
        : metrics.data
          ? {
              data: metrics.data.recentActivity.map((entry) => ({
                id: entry.id,
                action: entry.action,
                module: entry.module,
                createdAt: entry.time,
                userId: entry.userId ?? null,
                user: entry.user ?? null,
              })),
              error: null,
            }
          : { data: null, error: ApiError.getStandardErrorMessage(activityResult.reason) };

    setState({
      metrics,
      school: toSection(schoolResult),
      departments: toSection(departmentsResult),
      subjects: toSection(subjectsResult),
      attendance: toSection(attendanceResult),
      exams: toSection(examsResult),
      performance: toSection(performanceResult),
      finance:
        financeResult.status === 'fulfilled'
          ? { data: financeResult.value?.metrics ?? null, error: null }
          : { data: null, error: ApiError.getStandardErrorMessage(financeResult.reason) },
      activity,
      taskStats: toSection(taskStatsResult),
      tasks:
        tasksResult.status === 'fulfilled'
          ? { data: tasksResult.value?.items ?? [], error: null }
          : { data: null, error: ApiError.getStandardErrorMessage(tasksResult.reason) },
    });

    setHasLoadedOnce(true);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void load();
  }, [load]);

  const realtimeRefresh = useCallback(() => {
    const now = Date.now();
    if (now - lastRealtimeRefresh.current < 5000) return;
    lastRealtimeRefresh.current = now;
    void load();
  }, [load]);

  useRealtimeEvent(socket, 'STUDENT_CREATED', realtimeRefresh);
  useRealtimeEvent(socket, 'ATTENDANCE_UPDATED', realtimeRefresh);
  useRealtimeEvent(socket, 'dashboard:refresh', realtimeRefresh);
  useRealtimeEvent(socket, 'dashboard:finance:refresh', realtimeRefresh);

  /* ------------------------------------------------------------- derived */

  const metrics = state.metrics.data;
  const attendance = state.attendance.data;
  const performance = state.performance.data;
  const finance = state.finance.data;
  const taskStats = state.taskStats.data;

  const activeSubjects = useMemo(
    () => (state.subjects.data ?? []).filter((subject) => subject.isActive !== false),
    [state.subjects.data],
  );

  const openTasks = useMemo(() => {
    return [...(state.tasks.data ?? [])]
      .filter(isOpenTask)
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
      .slice(0, 6);
  }, [state.tasks.data]);

  const recentActivity = useMemo(
    () => (state.activity.data ?? []).slice(0, 8),
    [state.activity.data],
  );

  const examPeriods = useMemo(() => {
    return [...(state.exams.data ?? [])]
      .sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime())
      .slice(0, 6);
  }, [state.exams.data]);

  const attendanceClasses = useMemo(
    () => (attendance?.classBreakdown ?? []).slice(0, 6),
    [attendance],
  );

  const announcements = metrics?.announcements ?? [];

  const metricsFailed = !metrics && Boolean(state.metrics.error);

  const academicContext = metrics?.academicContext;
  const headerDescription = [
    schoolName,
    academicContext?.year && academicContext.year !== 'Not Set' ? academicContext.year : null,
    academicContext?.term && academicContext.term !== 'Not Set' ? academicContext.term : null,
  ]
    .filter(Boolean)
    .join(' · ');

  /* -------------------------------------------------------------- render */

  const pageBody = (
    <div className="space-y-6">
      <PageHeader
        badge="School administration"
        title="School dashboard"
        description={
          headerDescription ||
          'Live records for the active school: enrolment, attendance, examinations, finance and pending work.'
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              isLoading={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              leftIcon={<UserPlus className="h-4 w-4" />}
              onClick={() => router.push('/dashboard/students/new')}
            >
              Register student
            </Button>
          </>
        }
      />

      {metricsFailed ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Dashboard metrics could not be loaded"
            description={state.metrics.error ?? undefined}
            action={
              <Button variant="outline" size="sm" onClick={handleRefresh} isLoading={refreshing}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          {/* School structure */}
          <section aria-label="School structure" className="space-y-3">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <MetricTile
                label="Students"
                value={(metrics?.stats.students ?? 0).toLocaleString()}
                hint="Active enrolments"
                href="/dashboard/students"
                icon={<GraduationCap className="h-4 w-4" />}
                loading={loading}
              />
              <MetricTile
                label="Teachers"
                value={(metrics?.stats.teachers ?? 0).toLocaleString()}
                hint={`${(metrics?.stats.staff ?? 0).toLocaleString()} non-teaching staff`}
                href="/dashboard/hr/staff?type=TEACHER"
                icon={<Users className="h-4 w-4" />}
                loading={loading}
              />
              <MetricTile
                label="Active classes"
                value={(metrics?.stats.activeClasses ?? 0).toLocaleString()}
                hint="Class streams in use"
                href="/dashboard/academics/classes"
                icon={<Layers className="h-4 w-4" />}
                loading={loading}
              />
              <MetricTile
                label="Departments"
                value={
                  state.departments.data
                    ? state.departments.data.length.toLocaleString()
                    : state.departments.error
                      ? '—'
                      : '…'
                }
                hint="Active departments"
                href="/dashboard/hr/departments"
                icon={<Building2 className="h-4 w-4" />}
              />
              <MetricTile
                label="Subjects"
                value={
                  state.subjects.data
                    ? activeSubjects.length.toLocaleString()
                    : state.subjects.error
                      ? '—'
                      : '…'
                }
                hint="Active subjects"
                href="/dashboard/academics/subjects"
                icon={<BookOpen className="h-4 w-4" />}
              />
            </div>
            {(state.departments.error || state.subjects.error) && (
              <p className="text-xs text-muted-foreground">
                {state.departments.error ? `Departments: ${state.departments.error}. ` : ''}
                {state.subjects.error ? `Subjects: ${state.subjects.error}.` : ''}
              </p>
            )}
          </section>

          {/* Headline operational figures */}
          <section aria-label="Key figures" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricTile
              label="Attendance today"
              value={attendance ? percent(attendance.summary.attendanceRate) : state.attendance.error ? '—' : '…'}
              hint={
                attendance
                  ? `${attendance.summary.present.toLocaleString()} present · ${attendance.summary.absent.toLocaleString()} absent`
                  : 'Recorded roll call'
              }
              href="/dashboard/attendance"
              icon={<CalendarCheck className="h-4 w-4" />}
            />
            <MetricTile
              label="Class average"
              value={performance ? percent(performance.summary.classAverage) : state.performance.error ? '—' : '…'}
              hint={
                performance
                  ? `${performance.summary.studentCount.toLocaleString()} published results`
                  : 'Published results'
              }
              href="/dashboard/results/performance"
              icon={<TrendingUp className="h-4 w-4" />}
            />
            <MetricTile
              label="Fees collected"
              value={finance ? money(finance.totalCollected, currency) : state.finance.error ? '—' : '…'}
              hint={finance ? `${percent(finance.collectionRate)} of billed` : 'Recorded payments'}
              href="/dashboard/finance"
              icon={<CreditCard className="h-4 w-4" />}
            />
            <MetricTile
              label="Outstanding balance"
              value={finance ? money(finance.outstanding, currency) : state.finance.error ? '—' : '…'}
              hint={
                finance
                  ? `${finance.overdueCount.toLocaleString()} overdue invoice(s)`
                  : 'Unpaid invoices'
              }
              href="/dashboard/finance/invoices"
              icon={<CreditCard className="h-4 w-4" />}
            />
          </section>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {/* Attendance */}
            <SectionCard
              title="Attendance today"
              description={
                attendance
                  ? `${attendance.summary.totalRecords.toLocaleString()} record(s) for ${formatDate(new Date().toISOString())}`
                  : 'Roll call recorded for today'
              }
              href="/dashboard/attendance/reports"
              linkLabel="Attendance reports"
              icon={<CalendarCheck className="h-4 w-4" aria-hidden="true" />}
            >
              {state.attendance.error ? (
                <SectionMessage error={state.attendance.error} onRetry={handleRefresh} />
              ) : !attendance ? (
                <div className="p-4 sm:p-5">
                  <SkeletonTable rows={4} />
                </div>
              ) : attendance.summary.totalRecords === 0 ? (
                <SectionMessage
                  error={null}
                  onRetry={handleRefresh}
                  empty={{
                    title: 'No attendance recorded today',
                    description: 'Roll call has not been taken for any class today.',
                    icon: <CalendarCheck className="h-6 w-6" />,
                  }}
                />
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-3 border-b border-border px-4 py-3 sm:grid-cols-4 sm:px-5">
                    {[
                      { label: 'Present', value: attendance.summary.present },
                      { label: 'Late', value: attendance.summary.late },
                      { label: 'Absent', value: attendance.summary.absent },
                      { label: 'Excused', value: attendance.summary.excused },
                    ].map((entry) => (
                      <div key={entry.label}>
                        <dt className="text-overline">{entry.label}</dt>
                        <dd className="mt-0.5 text-lg font-semibold text-foreground">
                          {entry.value.toLocaleString()}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {attendance.notClockedIn && (
                    <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground sm:px-5">
                      {attendance.notClockedIn.count.toLocaleString()} enrolled student(s) have not
                      clocked in for {attendance.notClockedIn.date}.
                    </p>
                  )}
                  <TableContainer className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Class</TableHead>
                          <TableHead align="right">Present</TableHead>
                          <TableHead align="right">Absent</TableHead>
                          <TableHead align="right">Rate</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {attendanceClasses.length === 0 ? (
                          <TableEmptyRow colSpan={4}>
                            <p className="text-sm text-muted-foreground">
                              No class breakdown available for today.
                            </p>
                          </TableEmptyRow>
                        ) : (
                          attendanceClasses.map((row) => (
                            <TableRow key={row.classId}>
                              <TableCell className="font-medium text-foreground">
                                {row.className}
                              </TableCell>
                              <TableCell align="right">{row.present.toLocaleString()}</TableCell>
                              <TableCell align="right">{row.absent.toLocaleString()}</TableCell>
                              <TableCell align="right">{percent(row.attendanceRate)}</TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </>
              )}
            </SectionCard>

            {/* Examinations */}
            <SectionCard
              title="Examination activity"
              description="Examination periods configured for this school"
              href="/dashboard/examinations"
              linkLabel="Manage examinations"
              icon={<ClipboardList className="h-4 w-4" aria-hidden="true" />}
            >
              {state.exams.error ? (
                <SectionMessage error={state.exams.error} onRetry={handleRefresh} />
              ) : !state.exams.data ? (
                <div className="p-4 sm:p-5">
                  <SkeletonTable rows={4} />
                </div>
              ) : (
                <TableContainer className="rounded-none border-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Period</TableHead>
                        <TableHead>Term</TableHead>
                        <TableHead>Dates</TableHead>
                        <TableHead align="right">Sessions</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {examPeriods.length === 0 ? (
                        <TableEmptyRow colSpan={5}>
                          <EmptyState
                            icon={<ClipboardList className="h-6 w-6" />}
                            title="No examination periods"
                            description="Create an examination period to schedule assessments for this school."
                          />
                        </TableEmptyRow>
                      ) : (
                        examPeriods.map((period) => (
                          <TableRow key={period.id}>
                            <TableCell className="font-medium text-foreground">
                              {period.name}
                              <p className="text-xs font-normal text-muted-foreground">{period.code}</p>
                            </TableCell>
                            <TableCell>
                              {period.term?.name ?? period.academicYear?.name ?? '—'}
                            </TableCell>
                            <TableCell>
                              {formatDate(period.startDate)} – {formatDate(period.endDate)}
                            </TableCell>
                            <TableCell align="right">
                              {(period._count?.sessions ?? 0).toLocaleString()}
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={period.status} />
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </SectionCard>

            {/* Academic performance */}
            <SectionCard
              title="Academic performance"
              description={
                performance?.term?.name
                  ? `Published results for ${performance.term.name}`
                  : 'Published results for the current academic year'
              }
              href="/dashboard/results/performance"
              linkLabel="Performance reports"
              icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}
            >
              {state.performance.error ? (
                <SectionMessage error={state.performance.error} onRetry={handleRefresh} />
              ) : !performance ? (
                <div className="p-4 sm:p-5">
                  <SkeletonTable rows={3} />
                </div>
              ) : performance.summary.studentCount === 0 ? (
                <SectionMessage
                  error={null}
                  onRetry={handleRefresh}
                  empty={{
                    title: 'No published results yet',
                    description:
                      performance.access?.message ??
                      'Results appear here once they have been calculated and published.',
                    icon: <TrendingUp className="h-6 w-6" />,
                  }}
                />
              ) : (
                <dl className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4 sm:p-5">
                  {[
                    { label: 'Class average', value: percent(performance.summary.classAverage) },
                    {
                      label: 'Students assessed',
                      value: performance.summary.studentCount.toLocaleString(),
                    },
                    { label: 'Top performers', value: performance.summary.topPerformers.toLocaleString() },
                    { label: 'Needs support', value: performance.summary.needsSupport.toLocaleString() },
                  ].map((entry) => (
                    <div key={entry.label}>
                      <dt className="text-overline">{entry.label}</dt>
                      <dd className="mt-1 text-xl font-semibold text-foreground">{entry.value}</dd>
                    </div>
                  ))}
                  <div className="col-span-2 sm:col-span-4">
                    <p className="text-xs text-muted-foreground">
                      Attendance rate across assessed students: {percent(performance.summary.attendanceRate)}
                      {performance.academicYear?.name ? ` · ${performance.academicYear.name}` : ''}
                    </p>
                  </div>
                </dl>
              )}
            </SectionCard>

            {/* Finance */}
            <SectionCard
              title="Fee collection"
              description="Invoices, collections and outstanding balances"
              href="/dashboard/finance"
              linkLabel="Open finance"
              icon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
            >
              {state.finance.error ? (
                <SectionMessage error={state.finance.error} onRetry={handleRefresh} />
              ) : !finance ? (
                <div className="p-4 sm:p-5">
                  <SkeletonTable rows={3} />
                </div>
              ) : (
                <dl className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-3 sm:p-5">
                  {[
                    { label: 'Total billed', value: money(finance.totalBilled, currency) },
                    { label: 'Collected', value: money(finance.totalCollected, currency) },
                    { label: 'Outstanding', value: money(finance.outstanding, currency) },
                    { label: 'Collection rate', value: percent(finance.collectionRate) },
                    { label: 'Overdue invoices', value: finance.overdueCount.toLocaleString() },
                    { label: 'Students with balance', value: finance.studentsWithBalance.toLocaleString() },
                  ].map((entry) => (
                    <div key={entry.label}>
                      <dt className="text-overline">{entry.label}</dt>
                      <dd className="mt-1 text-lg font-semibold text-foreground">{entry.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </SectionCard>

            {/* Notices */}
            <SectionCard
              title="Important notices"
              description="Published announcements that have not expired"
              href="/dashboard/announcements"
              linkLabel="All announcements"
              icon={<Megaphone className="h-4 w-4" aria-hidden="true" />}
            >
              {state.metrics.error ? (
                <SectionMessage error={state.metrics.error} onRetry={handleRefresh} />
              ) : announcements.length === 0 ? (
                <SectionMessage
                  error={null}
                  onRetry={handleRefresh}
                  empty={{
                    title: 'No published notices',
                    description: 'Announcements published for this school will appear here.',
                    icon: <Bell className="h-6 w-6" />,
                  }}
                />
              ) : (
                <ul className="divide-y divide-border">
                  {announcements.map((notice) => (
                    <li key={notice.id} className="px-4 py-3 sm:px-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm font-medium text-foreground">{notice.title}</p>
                        <span className="text-xs text-muted-foreground">
                          {formatDate(notice.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {notice.content}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Audience: {humanizeStatus(notice.targetAudience ?? 'ALL')}
                        {notice.priority ? ` · ${humanizeStatus(notice.priority)} priority` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            {/* Pending administrative tasks */}
            <SectionCard
              title="Pending administrative tasks"
              description="Open assignments ordered by due date"
              href="/dashboard/tasks"
              linkLabel="Task management"
              icon={<ClipboardList className="h-4 w-4" aria-hidden="true" />}
            >
              {state.tasks.error || state.taskStats.error ? (
                <SectionMessage
                  error={state.tasks.error ?? state.taskStats.error}
                  onRetry={handleRefresh}
                />
              ) : !state.tasks.data ? (
                <div className="p-4 sm:p-5">
                  <SkeletonTable rows={4} />
                </div>
              ) : (
                <>
                  {taskStats && (
                    <dl className="grid grid-cols-2 gap-3 border-b border-border px-4 py-3 sm:grid-cols-4 sm:px-5">
                      {[
                        { label: 'Assigned', value: taskStats.pending },
                        { label: 'In progress', value: taskStats.inProgress },
                        { label: 'Awaiting review', value: taskStats.submittedForReview },
                        { label: 'Overdue', value: taskStats.overdue },
                      ].map((entry) => (
                        <div key={entry.label}>
                          <dt className="text-overline">{entry.label}</dt>
                          <dd className="mt-0.5 text-lg font-semibold text-foreground">
                            {entry.value.toLocaleString()}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <TableContainer className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Task</TableHead>
                          <TableHead>Assignee</TableHead>
                          <TableHead>Due</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {openTasks.length === 0 ? (
                          <TableEmptyRow colSpan={4}>
                            <EmptyState
                              icon={<ClipboardList className="h-6 w-6" />}
                              title="No open tasks"
                              description="Every assigned task is completed or cancelled."
                            />
                          </TableEmptyRow>
                        ) : (
                          openTasks.map((task) => (
                            <TableRow key={task.id}>
                              <TableCell className="font-medium text-foreground">
                                <Link
                                  href={`/dashboard/tasks/${task.id}`}
                                  className="underline-offset-4 hover:underline"
                                >
                                  {task.title}
                                </Link>
                                <p className="text-xs font-normal text-muted-foreground">
                                  {task.category}
                                </p>
                              </TableCell>
                              <TableCell>
                                {task.assignedTo
                                  ? `${task.assignedTo.firstName ?? ''} ${task.assignedTo.lastName ?? ''}`.trim() || '—'
                                  : '—'}
                              </TableCell>
                              <TableCell>{formatDate(task.dueDate)}</TableCell>
                              <TableCell>
                                <StatusBadge status={task.status} />
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </>
              )}
            </SectionCard>
          </div>

          {/* Recent activity */}
          <SectionCard
            title="Recent school activity"
            description="Most recent audited actions in this workspace"
            href="/dashboard/activity"
            linkLabel="Full audit log"
            icon={<Activity className="h-4 w-4" aria-hidden="true" />}
          >
            {state.activity.error ? (
              <SectionMessage error={state.activity.error} onRetry={handleRefresh} />
            ) : !state.activity.data ? (
              <div className="p-4 sm:p-5">
                <SkeletonTable rows={5} />
              </div>
            ) : (
              <TableContainer className="rounded-none border-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Action</TableHead>
                      <TableHead>Module</TableHead>
                      <TableHead>Actor</TableHead>
                      <TableHead align="right">When</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentActivity.length === 0 ? (
                      <TableEmptyRow colSpan={4}>
                        <EmptyState
                          icon={<Activity className="h-6 w-6" />}
                          title="No recorded activity"
                          description="Administrative actions are written to the audit log automatically."
                        />
                      </TableEmptyRow>
                    ) : (
                      recentActivity.map((entry) => (
                        <TableRow key={entry.id}>
                          <TableCell className="font-medium text-foreground">
                            {humanizeStatus(entry.action)}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={entry.module} label={humanizeStatus(entry.module)} />
                          </TableCell>
                          <TableCell>{actorName(entry.user)}</TableCell>
                          <TableCell align="right" className="text-muted-foreground">
                            {formatDateTime(entry.createdAt)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </SectionCard>
        </>
      )}

      {hasLoadedOnce && !metricsFailed && state.metrics.error && (
        <p className="text-xs text-muted-foreground">
          The dashboard could not be refreshed: {state.metrics.error}
        </p>
      )}
    </div>
  );

  if (!background) return pageBody;

  return (
    <div className="relative -m-4 min-h-[calc(100vh-8rem)] overflow-hidden sm:-m-6 lg:-m-8">
      <div
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
        aria-hidden="true"
        data-dashboard-background={background.id}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={background.backgroundImage || ''}
          alt=""
          className="h-full w-full scale-[1.03] object-cover blur-[3px]"
          style={{ objectPosition: background.backgroundPosition || 'center' }}
        />
        <div
          className="absolute inset-0"
          style={{ backgroundColor: `rgba(248, 246, 240, ${(overlay / 100).toFixed(2)})` }}
        />
      </div>
      <div className="relative z-10 p-4 sm:p-6 lg:p-8">{pageBody}</div>
    </div>
  );
}
