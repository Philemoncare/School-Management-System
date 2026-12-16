'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { SearchField } from '@/components/ui/search-field';
import { FilterBar } from '@/components/ui/filter-bar';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { StatusBadge } from '@/components/ui/badge';
import { SkeletonTable, LoadingSpinner } from '@/components/ui/loading-state';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Alert } from '@/components/ui/alert';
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
import { ArrowLeft, CalendarCheck, Plus, RefreshCw } from 'lucide-react';
import { formatDateOnly, schoolToday, wallClockToIso } from '../_lib/school-time';

interface SessionRow {
  id: string;
  date: string;
  sessionType: string;
  status: string;
  startTime?: string | null;
  endTime?: string | null;
  class?: { id: string; name: string } | null;
  section?: { id: string; name: string } | null;
  subject?: { id: string; name: string; code?: string } | null;
  teacher?: { id: string; firstName: string; lastName: string; employeeId?: string } | null;
  academicYear?: { id: string; name: string } | null;
  term?: { id: string; name: string } | null;
  _count?: { records: number };
}

const SESSION_TYPES = ['DAILY', 'MORNING', 'AFTERNOON', 'SUBJECT', 'PERIOD', 'EVENT', 'OTHER'];
const SESSION_STATUSES = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'LOCKED', 'CANCELLED'];
const PAGE_SIZE = 10;
const FETCH_LIMIT = 200;

export default function AttendanceSessionsPage() {
  const router = useRouter();
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canCreate = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER'].includes(role));

  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const [dateFilter, setDateFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ take: String(FETCH_LIMIT) });
        if (dateFilter) params.set('date', dateFilter);
        if (classFilter) params.set('classId', classFilter);
        if (statusFilter) params.set('status', statusFilter);
        const data = await apiFetch(`/attendance/sessions?${params.toString()}`);
        setSessions(Array.isArray(data) ? data : []);
      } catch (err) {
        setSessions([]);
        setError(ApiError.getStandardErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [dateFilter, classFilter, statusFilter],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiFetch('/classes')
      .then((data) => setClasses(Array.isArray(data) ? data : []))
      .catch(() => setClasses([]));
  }, []);

  useEffect(() => {
    setPage(1);
  }, [dateFilter, classFilter, statusFilter, search, pageSize]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return sessions;
    return sessions.filter((session) => {
      const haystack = [
        session.class?.name,
        session.section?.name,
        session.subject?.name,
        session.subject?.code,
        session.teacher ? `${session.teacher.firstName} ${session.teacher.lastName}` : '',
        session.teacher?.employeeId,
        session.academicYear?.name,
        session.term?.name,
        session.sessionType,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [sessions, search]);

  const pageRows = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page, pageSize],
  );

  const activeFilterCount = [dateFilter, classFilter, statusFilter, search.trim()].filter(Boolean).length;

  function resetFilters() {
    setDateFilter('');
    setClassFilter('');
    setStatusFilter('');
    setSearch('');
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Attendance"
        title="Roll call sessions"
        description="One register per class, date and period. Open a session to mark or correct the roll."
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
            {canCreate ? (
              <Button size="sm" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                Create session
              </Button>
            ) : null}
          </>
        }
      >
        <Link
          href="/dashboard/attendance"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to attendance
        </Link>
      </PageHeader>

      <FilterBar activeCount={activeFilterCount} onReset={resetFilters}>
        <div className="w-full sm:w-56">
          <DateField label="Date" value={dateFilter} onChange={setDateFilter} />
        </div>
        <div className="w-full sm:w-56">
          <Select
            label="Class"
            value={classFilter}
            placeholder="All classes"
            onChange={(event) => setClassFilter(event.target.value)}
            options={[
              { value: '', label: 'All classes' },
              ...classes.map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            label="Status"
            value={statusFilter}
            placeholder="All statuses"
            onChange={(event) => setStatusFilter(event.target.value)}
            options={[
              { value: '', label: 'All statuses' },
              ...SESSION_STATUSES.map((value) => ({ value, label: value.replace(/_/g, ' ') })),
            ]}
          />
        </div>
        <div className="w-full sm:min-w-[220px] sm:flex-1">
          <label className="mb-1.5 block text-sm font-medium leading-none text-foreground">
            Search loaded sessions
          </label>
          <SearchField
            value={search}
            onValueChange={setSearch}
            placeholder="Class, section, subject, teacher or period"
          />
        </div>
      </FilterBar>

      {error ? (
        <Card>
          <ErrorState
            title="Could not load attendance sessions"
            description={error}
            action={
              <Button variant="outline" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : null}

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck className="h-6 w-6" />}
              title={activeFilterCount ? 'No sessions match these filters' : 'No attendance sessions yet'}
              description={
                activeFilterCount
                  ? 'Adjust or reset the filters to see other sessions.'
                  : 'Create a session for a class and date, then mark students present, absent or late.'
              }
              actionButton={
                activeFilterCount ? (
                  <Button variant="outline" onClick={resetFilters}>
                    Reset filters
                  </Button>
                ) : canCreate ? (
                  <Button onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                    Create session
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Class / section</TableHead>
                      <TableHead>Subject</TableHead>
                      <TableHead>Teacher</TableHead>
                      <TableHead>Academic period</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead align="right">Marked</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map((session) => (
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
                        <TableCell className="text-xs text-muted-foreground">{session.sessionType}</TableCell>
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
                    {pageRows.length === 0 ? (
                      <TableEmptyRow colSpan={9}>No sessions on this page.</TableEmptyRow>
                    ) : null}
                  </TableBody>
                </Table>
              </TableContainer>

              <Pagination
                page={page}
                pageSize={pageSize}
                total={filtered.length}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                isLoading={refreshing}
              />
              <p className="text-xs text-muted-foreground">
                Showing the {Math.min(FETCH_LIMIT, sessions.length)} most recent sessions returned by the server.
                Use the date or class filter to narrow the result set.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {createOpen ? (
        <CreateSessionModal
          onClose={() => setCreateOpen(false)}
          onCreated={(id) => {
            setCreateOpen(false);
            router.push(`/dashboard/attendance/sessions/${id}`);
          }}
        />
      ) : null}
    </div>
  );
}

interface Option {
  id: string;
  name: string;
  code?: string;
  isCurrent?: boolean;
  status?: string;
  isActive?: boolean;
}

function CreateSessionModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [years, setYears] = useState<Option[]>([]);
  const [terms, setTerms] = useState<Option[]>([]);
  const [classes, setClasses] = useState<Option[]>([]);
  const [sections, setSections] = useState<Option[]>([]);
  const [subjects, setSubjects] = useState<Option[]>([]);
  const [teachers, setTeachers] = useState<{ id: string; label: string; employeeId?: string }[]>([]);
  const [teachersUnavailable, setTeachersUnavailable] = useState(false);
  const [classSubjectIds, setClassSubjectIds] = useState<string[] | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [timezone, setTimezone] = useState('UTC');
  const [form, setForm] = useState({
    academicYearId: '',
    termId: '',
    date: '',
    sessionType: 'DAILY',
    classId: '',
    sectionId: '',
    subjectId: '',
    teacherId: '',
    startTime: '',
    endTime: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setOptionsLoading(true);
      try {
        const [policy, yearData, classData, subjectData] = await Promise.all([
          apiFetch('/attendance/settings').catch(() => null),
          apiFetch('/academic-years'),
          apiFetch('/classes'),
          apiFetch('/subjects'),
        ]);
        if (cancelled) return;
        const zone = policy?.timezone || 'UTC';
        setTimezone(zone);
        const yearsList: Option[] = Array.isArray(yearData) ? yearData : [];
        setYears(yearsList);
        setClasses(Array.isArray(classData) ? classData : []);
        setSubjects(
          (Array.isArray(subjectData) ? subjectData : []).filter(
            (subject: any) => subject.isActive !== false,
          ),
        );
        const current = yearsList.find((year) => year.isCurrent) ?? yearsList[0];
        setForm((previous) => ({
          ...previous,
          academicYearId: current?.id ?? '',
          date: schoolToday(zone),
        }));

        // Teachers may only be listed by administrators; a teacher creating a
        // session is scoped to themselves by the API, so hide the field instead
        // of showing an empty control.
        try {
          const teacherData = await apiFetch('/teachers?limit=100');
          if (cancelled) return;
          const items = Array.isArray(teacherData?.items) ? teacherData.items : [];
          setTeachers(
            items.map((teacher: any) => ({
              id: teacher.id,
              label: `${teacher.firstName} ${teacher.lastName}`,
              employeeId: teacher.employeeId,
            })),
          );
        } catch {
          if (!cancelled) setTeachersUnavailable(true);
        }
      } catch (err) {
        if (!cancelled) setError(ApiError.getStandardErrorMessage(err));
      } finally {
        if (!cancelled) setOptionsLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setTerms([]);
    setForm((previous) => ({ ...previous, termId: '' }));
    if (!form.academicYearId) return;
    let cancelled = false;
    apiFetch(`/academic-terms/by-year/${form.academicYearId}`)
      .then((data) => {
        if (cancelled) return;
        const list: Option[] = Array.isArray(data) ? data : [];
        setTerms(list);
        const active = list.find((term) => term.status === 'ACTIVE') ?? list[0];
        if (active) setForm((previous) => ({ ...previous, termId: active.id }));
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [form.academicYearId]);

  useEffect(() => {
    setSections([]);
    setClassSubjectIds(null);
    setForm((previous) => ({ ...previous, sectionId: '', subjectId: '' }));
    if (!form.classId) return;
    let cancelled = false;
    Promise.all([
      apiFetch(`/sections/by-class/${form.classId}`),
      apiFetch(`/class-subjects/by-class/${form.classId}`),
    ])
      .then(([sectionData, assignmentData]) => {
        if (cancelled) return;
        setSections(
          (Array.isArray(sectionData) ? sectionData : []).filter(
            (section: any) => section.isActive !== false,
          ),
        );
        const assignments: any[] = Array.isArray(assignmentData) ? assignmentData : [];
        setClassSubjectIds(assignments.map((assignment) => assignment.subjectId));
      })
      .catch(() => {
        if (cancelled) return;
        setSections([]);
        setClassSubjectIds(null);
      });
    return () => {
      cancelled = true;
    };
  }, [form.classId]);

  const availableSubjects =
    classSubjectIds && classSubjectIds.length
      ? subjects.filter((subject) => classSubjectIds.includes(subject.id))
      : subjects;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.academicYearId || !form.classId || !form.date) {
      setError('Academic year, class and date are required.');
      return;
    }

    const startIso = form.startTime ? wallClockToIso(form.date, form.startTime, timezone) : null;
    const endIso = form.endTime ? wallClockToIso(form.date, form.endTime, timezone) : null;
    if (form.startTime && !startIso) {
      setError('Start time must be a 24-hour value such as 07:30.');
      return;
    }
    if (form.endTime && !endIso) {
      setError('End time must be a 24-hour value such as 15:00.');
      return;
    }
    if (startIso && endIso && new Date(endIso) <= new Date(startIso)) {
      setError('The end time must be after the start time.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const created = await apiFetch('/attendance/sessions', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: form.academicYearId,
          termId: form.termId || undefined,
          date: form.date,
          sessionType: form.sessionType,
          classId: form.classId,
          sectionId: form.sectionId || undefined,
          subjectId: form.subjectId || undefined,
          teacherId: form.teacherId || undefined,
          startTime: startIso ?? undefined,
          endTime: endIso ?? undefined,
        }),
      });
      showFeedback('SUCCESS', 'Attendance session created.');
      onCreated(created.id);
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Create attendance session"
      description="A class, date and period can only have one session."
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="session-form" isLoading={saving} leftIcon={<Plus className="h-4 w-4" />}>
            Create session
          </Button>
        </>
      }
    >
      {optionsLoading ? (
        <LoadingSpinner label="Loading academic setup…" />
      ) : (
        <form id="session-form" onSubmit={submit} className="space-y-4">
          {error ? <Alert type="error">{error}</Alert> : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Academic year"
              required
              value={form.academicYearId}
              placeholder="Select year"
              options={years.map((year) => ({
                value: year.id,
                label: `${year.name}${year.isCurrent ? ' (current)' : ''}`,
              }))}
              onChange={(event) => setForm({ ...form, academicYearId: event.target.value })}
            />
            <Select
              label="Term"
              value={form.termId}
              placeholder={terms.length ? 'Select term' : 'No terms for this year'}
              disabled={!terms.length}
              options={terms.map((term) => ({ value: term.id, label: term.name }))}
              onChange={(event) => setForm({ ...form, termId: event.target.value })}
            />
            <DateField
              label="Date"
              required
              value={form.date}
              onChange={(value) => setForm({ ...form, date: value })}
            />
            <Select
              label="Session type"
              value={form.sessionType}
              options={SESSION_TYPES.map((value) => ({
                value,
                label: value.charAt(0) + value.slice(1).toLowerCase(),
              }))}
              onChange={(event) => setForm({ ...form, sessionType: event.target.value })}
            />
            <Select
              label="Class"
              required
              value={form.classId}
              placeholder="Select class"
              options={classes.map((clazz) => ({
                value: clazz.id,
                label: clazz.name,
                description: clazz.code,
                disabled: clazz.isActive === false,
              }))}
              onChange={(event) => setForm({ ...form, classId: event.target.value })}
            />
            <Select
              label="Section"
              value={form.sectionId}
              placeholder={
                !form.classId
                  ? 'Select a class first'
                  : sections.length
                    ? 'All sections / no section'
                    : 'No active sections'
              }
              disabled={!form.classId || sections.length === 0}
              options={[
                { value: '', label: 'All sections / no section' },
                ...sections.map((section) => ({ value: section.id, label: section.name })),
              ]}
              onChange={(event) => setForm({ ...form, sectionId: event.target.value })}
            />
            <Select
              label="Subject"
              value={form.subjectId}
              placeholder={
                !form.classId
                  ? 'Select a class first'
                  : availableSubjects.length
                    ? 'Not subject-specific'
                    : 'No subjects for this class'
              }
              disabled={!form.classId || availableSubjects.length === 0}
              options={[
                { value: '', label: 'Not subject-specific' },
                ...availableSubjects.map((subject) => ({
                  value: subject.id,
                  label: subject.name,
                  description: subject.code,
                })),
              ]}
              helperText={
                form.classId && classSubjectIds && classSubjectIds.length === 0
                  ? 'This class has no assigned subjects yet — showing all active subjects.'
                  : undefined
              }
              onChange={(event) => setForm({ ...form, subjectId: event.target.value })}
            />
            <Select
              label="Teacher"
              value={form.teacherId}
              placeholder={teachersUnavailable ? 'Assigned automatically' : 'No teacher assigned'}
              disabled={teachersUnavailable || teachers.length === 0}
              options={[
                { value: '', label: 'No teacher assigned' },
                ...teachers.map((teacher) => ({
                  value: teacher.id,
                  label: teacher.label,
                  description: teacher.employeeId,
                })),
              ]}
              helperText={
                teachersUnavailable
                  ? 'Your account cannot list teachers, so the API assigns the session to you.'
                  : undefined
              }
              onChange={(event) => setForm({ ...form, teacherId: event.target.value })}
            />
            <Input
              label="Start time"
              type="time"
              value={form.startTime}
              onChange={(event) => setForm({ ...form, startTime: event.target.value })}
              helperText={`Interpreted in the school timezone (${timezone}).`}
            />
            <Input
              label="End time"
              type="time"
              value={form.endTime}
              onChange={(event) => setForm({ ...form, endTime: event.target.value })}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Attendance is entered on the session sheet after creation.
          </p>
        </form>
      )}
    </Modal>
  );
}
