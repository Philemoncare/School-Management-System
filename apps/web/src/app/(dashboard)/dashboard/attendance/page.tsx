'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import {
  TableContainer,
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
  TableEmptyRow,
} from '@/components/ui/table';
import { StatusBadge } from '@/components/ui/badge';
import { SkeletonTable } from '@/components/ui/loading-state';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import {
  AlertTriangle,
  BellRing,
  CalendarCheck,
  ChevronRight,
  ClipboardCheck,
  FileSpreadsheet,
  Fingerprint,
  History,
  Plus,
  RefreshCw,
  Send,
} from 'lucide-react';
import { formatDateOnly, schoolToday } from './_lib/school-time';

interface SessionRow {
  id: string;
  date: string;
  sessionType: string;
  status: string;
  class?: { id: string; name: string } | null;
  section?: { id: string; name: string } | null;
  subject?: { id: string; name: string } | null;
  teacher?: { id: string; firstName: string; lastName: string } | null;
  academicYear?: { id: string; name: string } | null;
  term?: { id: string; name: string } | null;
  _count?: { records: number };
}

const NAV_MODULES = [
  {
    name: 'Roll call sessions',
    description: 'Create a register for a class, period and date, then mark the roll.',
    href: '/dashboard/attendance/sessions',
    icon: ClipboardCheck,
  },
  {
    name: 'Audit & history',
    description: 'Every attendance record with its method, correction reason and audit trail.',
    href: '/dashboard/attendance/history',
    icon: History,
  },
  {
    name: 'Reports & exports',
    description: 'Summaries, class breakdowns and CSV, Excel or PDF exports.',
    href: '/dashboard/attendance/reports',
    icon: FileSpreadsheet,
  },
  {
    name: 'Guardian notifications',
    description: 'Delivery log for the alerts sent to guardians, with retries and batch dispatch.',
    href: '/dashboard/attendance/notifications',
    icon: Send,
  },
  {
    name: 'Alerts',
    description: 'Students not clocked in, unmatched fingerprint events and device sync failures.',
    href: '/dashboard/attendance/alerts',
    icon: BellRing,
  },
];

export default function AttendanceDashboardPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManageDevices = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [report, setReport] = useState<any>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [schoolDate, setSchoolDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const policy = await apiFetch('/attendance/settings');
      const today = schoolToday(policy?.timezone);
      setSchoolDate(today);
      const params = new URLSearchParams({
        period: 'daily',
        startDate: today,
        endDate: today,
        date: today,
      });
      const [reportData, sessionData] = await Promise.all([
        apiFetch(`/attendance/reports/summary?${params.toString()}`),
        apiFetch('/attendance/sessions?take=8'),
      ]);
      setReport(reportData);
      setSessions(Array.isArray(sessionData) ? sessionData : []);
    } catch (err) {
      setReport(null);
      setSessions([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = report?.summary;
  const modules = useMemo(
    () =>
      canManageDevices
        ? [
            ...NAV_MODULES,
            {
              name: 'Fingerprint devices',
              description: 'Register terminals, enroll students, rotate tokens and manage retention.',
              href: '/dashboard/attendance/devices',
              icon: Fingerprint,
            },
          ]
        : NAV_MODULES,
    [canManageDevices],
  );

  const stats = [
    { label: 'Attendance rate', value: summary ? `${summary.attendanceRate}%` : '—' },
    { label: 'Records marked', value: summary ? summary.totalRecords : '—' },
    { label: 'Present', value: summary ? summary.present : '—' },
    { label: 'Late', value: summary ? summary.late : '—' },
    { label: 'Absent', value: summary ? summary.absent : '—' },
    { label: 'Excused', value: summary ? summary.excused : '—' },
  ];

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Attendance"
        title="Attendance & presence"
        description="Daily roll call, audit history, guardian alerts and fingerprint devices for your school."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load(true)}
              isLoading={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Link href="/dashboard/attendance/sessions">
              <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                Take roll call
              </Button>
            </Link>
          </>
        }
      />

      {error ? (
        <Card>
          <ErrorState
            title="Could not load today's attendance"
            description={error}
            action={
              <Button variant="outline" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : null}

      <section aria-label="Today's attendance">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">Today</h2>
          <p className="text-xs text-muted-foreground">
            {schoolDate ? `School date ${formatDateOnly(`${schoolDate}T00:00:00.000Z`)}` : 'Loading school date…'}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {stats.map((stat) => (
            <Card key={stat.label} variant="plain">
              <CardContent className="p-4">
                <p className="text-xs font-medium text-muted-foreground">{stat.label}</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  {loading ? '…' : stat.value}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {!loading && !error && report?.notClockedIn ? (
        <Card variant="plain">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning-600" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {report.notClockedIn.count} student{report.notClockedIn.count === 1 ? '' : 's'} without a present or late record
                </p>
                <p className="text-xs text-muted-foreground">
                  Enrolled students with no clock-in for {report.notClockedIn.date}.
                </p>
              </div>
            </div>
            <Link href="/dashboard/attendance/alerts">
              <Button variant="outline" size="sm">
                Review alerts
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <section aria-label="Attendance modules">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {modules.map((module) => (
            <Link key={module.href} href={module.href} className="group block">
              <Card hoverable className="h-full">
                <CardContent className="flex h-full items-start gap-3 p-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                    <module.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-foreground">{module.name}</span>
                    <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                      {module.description}
                    </span>
                  </span>
                  <ChevronRight
                    className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Recent roll call sessions</CardTitle>
            <CardDescription>
              Each register is linked to a class, teacher and academic period.
            </CardDescription>
          </div>
          <Link href="/dashboard/attendance/sessions">
            <Button variant="outline" size="sm">
              View all sessions
            </Button>
          </Link>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <SkeletonTable rows={5} />
          ) : sessions.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck className="h-6 w-6" />}
              title="No attendance sessions yet"
              description="Create a session for a class and date, then mark students present, absent or late."
              actionButton={
                <Link href="/dashboard/attendance/sessions">
                  <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                    Create a session
                  </Button>
                </Link>
              }
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Class / section</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Teacher</TableHead>
                    <TableHead>Academic period</TableHead>
                    <TableHead align="right">Marked</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sessions.map((session) => (
                    <TableRow key={session.id}>
                      <TableCell className="whitespace-nowrap">{formatDateOnly(session.date)}</TableCell>
                      <TableCell>
                        {session.class?.name ?? '—'}
                        {session.section?.name ? ` · ${session.section.name}` : ''}
                      </TableCell>
                      <TableCell>{session.subject?.name ?? 'General roll call'}</TableCell>
                      <TableCell>
                        {session.teacher
                          ? `${session.teacher.firstName} ${session.teacher.lastName}`
                          : 'Not assigned'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {session.academicYear?.name ?? '—'}
                        {session.term?.name ? ` · ${session.term.name}` : ''}
                      </TableCell>
                      <TableCell align="right">{session._count?.records ?? 0}</TableCell>
                      <TableCell>
                        <StatusBadge status={session.status} />
                      </TableCell>
                      <TableCell align="right">
                        <Link href={`/dashboard/attendance/sessions/${session.id}`}>
                          <Button size="xs" variant="outline">
                            Open sheet
                          </Button>
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                  {sessions.length === 0 ? (
                    <TableEmptyRow colSpan={8}>No sessions found.</TableEmptyRow>
                  ) : null}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
