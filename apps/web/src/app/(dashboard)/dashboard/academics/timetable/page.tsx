'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DateField } from '@/components/ui/date-field';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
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
  ArrowLeftRight,
  Bell,
  Calendar,
  Clock,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  User,
} from 'lucide-react';

type TabId = 'timetable' | 'bells' | 'substitutions';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'timetable', label: 'Weekly timetable' },
  { id: 'bells', label: 'Bell schedules' },
  { id: 'substitutions', label: 'Substitutions' },
];

const DAY_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  value: String(day),
  label: DAY_NAMES[day],
}));

const ENTRY_STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'REPLACED', label: 'Replaced' },
];

const PAGE_SIZE = 15;

interface NamedRef {
  id: string;
  name?: string | null;
  code?: string | null;
  isActive?: boolean;
}

interface YearRef {
  id: string;
  name?: string | null;
  isCurrent?: boolean;
  status?: string;
}

interface TeacherRef {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  employeeId?: string | null;
  status?: string | null;
}

interface RoomRef {
  id: string;
  name?: string | null;
  code?: string | null;
  status?: boolean;
}

interface PeriodRef {
  id: string;
  periodNumber?: number;
  name?: string | null;
  startTime: string;
  endTime: string;
  isBreak?: boolean;
  dayOfWeek?: number | null;
}

interface BellScheduleRef {
  id: string;
  academicYearId: string;
  termId?: string | null;
  name?: string | null;
  isActive?: boolean;
  periods?: PeriodRef[];
}

interface TimetableEntry {
  id: string;
  academicYearId: string;
  termId?: string | null;
  classId: string;
  sectionId?: string | null;
  subjectId: string;
  teacherId: string;
  roomId?: string | null;
  periodId?: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  status: string;
  class?: NamedRef | null;
  section?: NamedRef | null;
  subject?: NamedRef | null;
  teacher?: TeacherRef | null;
  room?: RoomRef | null;
  period?: PeriodRef | null;
}

interface Substitution {
  id: string;
  date: string;
  reason?: string | null;
  status: string;
  originalTeacher?: TeacherRef | null;
  substituteTeacher?: TeacherRef | null;
  timetableEntry?: TimetableEntry | null;
}

interface DashboardMetrics {
  totalRooms?: number;
  totalEntries?: number;
  activeSubstitutions?: number;
  currentCalendarEvents?: number;
}

interface Slot {
  key: string;
  label: string;
  startTime: string;
  endTime: string;
  periodId?: string;
  isBreak?: boolean;
}

interface ClashCandidate {
  dayOfWeek: number;
  periodId?: string;
  startTime: string;
  endTime: string;
  teacherId?: string;
  classId?: string;
  sectionId?: string;
  roomId?: string;
}

interface Clash {
  type: 'TEACHER' | 'CLASS' | 'ROOM';
  message: string;
  entry: TimetableEntry;
}

function teacherName(teacher?: TeacherRef | null) {
  if (!teacher) return 'Unassigned';
  return `${teacher.firstName ?? ''} ${teacher.lastName ?? ''}`.trim() || 'Unassigned';
}

function formatTimeRange(start?: string | null, end?: string | null) {
  if (!start && !end) return '-';
  return `${start ?? '-'}-${end ?? '-'}`;
}

function formatDate(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString();
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function collectPeriods(schedules: BellScheduleRef[], academicYearId: string) {
  if (!academicYearId) return [] as PeriodRef[];
  return schedules
    .filter((schedule) => schedule.academicYearId === academicYearId && schedule.isActive !== false)
    .flatMap((schedule) => schedule.periods ?? [])
    .filter((period) => !period.isBreak)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return (
    (bStart <= aStart && bEnd > aStart) ||
    (bStart < aEnd && bEnd >= aEnd) ||
    (bStart >= aStart && bEnd <= aEnd)
  );
}

/**
 * Mirrors the server's conflict rules (teacher, class/section and room) so a
 * clash is visible before the request is sent. The API remains authoritative.
 */
function findClashes(candidate: ClashCandidate, entries: TimetableEntry[]): Clash[] {
  if (!candidate.startTime || !candidate.endTime) return [];
  const clashes: Clash[] = [];

  for (const entry of entries) {
    if (entry.status === 'CANCELLED' || entry.status === 'REPLACED') continue;
    if (Number(entry.dayOfWeek) !== Number(candidate.dayOfWeek)) continue;

    const samePeriod = Boolean(candidate.periodId && entry.periodId && candidate.periodId === entry.periodId);
    if (!samePeriod && !timesOverlap(candidate.startTime, candidate.endTime, entry.startTime, entry.endTime)) {
      continue;
    }

    if (candidate.teacherId && entry.teacherId === candidate.teacherId) {
      clashes.push({
        type: 'TEACHER',
        message: `${teacherName(entry.teacher)} already teaches ${entry.subject?.name ?? 'a lesson'} to ${
          entry.class?.name ?? 'a class'
        } at ${formatTimeRange(entry.startTime, entry.endTime)}.`,
        entry,
      });
      continue;
    }

    if (
      candidate.classId &&
      entry.classId === candidate.classId &&
      (entry.sectionId ?? null) === (candidate.sectionId || null)
    ) {
      clashes.push({
        type: 'CLASS',
        message: `${entry.class?.name ?? 'This class'}${
          entry.section?.name ? ` ${entry.section.name}` : ''
        } already has ${entry.subject?.name ?? 'a lesson'} at ${formatTimeRange(entry.startTime, entry.endTime)}.`,
        entry,
      });
      continue;
    }

    if (candidate.roomId && entry.roomId === candidate.roomId) {
      clashes.push({
        type: 'ROOM',
        message: `${entry.room?.name ?? 'This room'} is already used by ${entry.class?.name ?? 'a class'} for ${
          entry.subject?.name ?? 'a lesson'
        } at ${formatTimeRange(entry.startTime, entry.endTime)}.`,
        entry,
      });
    }
  }

  return clashes;
}

async function fetchAllTeachers() {
  const items: TeacherRef[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const data: any = await apiFetch(`/teachers?limit=100&page=${page}`);
    items.push(...asArray<TeacherRef>(data?.items));
    totalPages = Number(data?.meta?.totalPages ?? 1) || 1;
    page += 1;
  } while (page <= totalPages && page <= 25);
  return items;
}

export default function TimetablePage() {
  const router = useRouter();
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.includes('SCHOOL_ADMIN') || roles.includes('TIMETABLE_OFFICER');
  const canSubstitute = canManage || roles.includes('ACADEMIC_COORDINATOR');

  const [activeTab, setActiveTab] = useState<TabId>('timetable');
  const [view, setView] = useState<'grid' | 'list'>('grid');

  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [years, setYears] = useState<YearRef[]>([]);
  const [classes, setClasses] = useState<NamedRef[]>([]);
  const [subjects, setSubjects] = useState<NamedRef[]>([]);
  const [teachers, setTeachers] = useState<TeacherRef[]>([]);
  const [rooms, setRooms] = useState<RoomRef[]>([]);
  const [bellSchedules, setBellSchedules] = useState<BellScheduleRef[]>([]);
  const [referenceLoading, setReferenceLoading] = useState(true);
  const [referenceError, setReferenceError] = useState('');

  const [yearId, setYearId] = useState('');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [sections, setSections] = useState<NamedRef[]>([]);
  const [sectionsLoading, setSectionsLoading] = useState(false);
  const [teacherFilter, setTeacherFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [entriesError, setEntriesError] = useState('');
  const [page, setPage] = useState(1);

  const [substitutions, setSubstitutions] = useState<Substitution[]>([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsError, setSubsError] = useState('');
  const [subsLoaded, setSubsLoaded] = useState(false);
  const [subSearch, setSubSearch] = useState('');

  const [reloadKey, setReloadKey] = useState(0);
  const [lessonModal, setLessonModal] = useState<{
    open: boolean;
    dayOfWeek?: number;
    periodId?: string;
    startTime?: string;
    endTime?: string;
  }>({
    open: false,
  });
  const [bellOpen, setBellOpen] = useState(false);
  const [substitutionOpen, setSubstitutionOpen] = useState(false);

  const reload = useCallback(() => {
    setSubsLoaded(false);
    setReloadKey((key) => key + 1);
  }, []);

  const loadReference = useCallback(async () => {
    setReferenceLoading(true);
    setReferenceError('');

    const results = await Promise.allSettled([
      apiFetch('/timetable/dashboard'),
      apiFetch('/academic-years'),
      apiFetch('/classes'),
      apiFetch('/subjects'),
      fetchAllTeachers(),
      apiFetch('/timetable/rooms'),
      apiFetch('/timetable/bell-schedules'),
    ]);

    const dashboard = results[0].status === 'fulfilled' ? (results[0].value as any) : null;
    const yearList = results[1].status === 'fulfilled' ? asArray<YearRef>(results[1].value) : [];
    const classList = results[2].status === 'fulfilled' ? asArray<NamedRef>(results[2].value) : [];
    const subjectList = results[3].status === 'fulfilled' ? asArray<NamedRef>(results[3].value) : [];
    const teacherList = results[4].status === 'fulfilled' ? (results[4].value as TeacherRef[]) : [];
    const roomList = results[5].status === 'fulfilled' ? asArray<RoomRef>(results[5].value) : [];
    const bellList = results[6].status === 'fulfilled' ? asArray<BellScheduleRef>(results[6].value) : [];

    setMetrics(dashboard?.metrics ?? null);
    setYears(yearList);
    setClasses(classList);
    setSubjects(subjectList);
    setTeachers(teacherList);
    setRooms(roomList);
    setBellSchedules(bellList);

    const failure = results.find((result) => result.status === 'rejected') as
      | PromiseRejectedResult
      | undefined;
    if (failure) {
      setReferenceError(ApiError.getStandardErrorMessage(failure.reason));
    }

    setYearId((current) => {
      if (current && yearList.some((year) => year.id === current)) return current;
      const preferred =
        yearList.find((year) => year.isCurrent) ??
        yearList.find((year) => year.status === 'ACTIVE') ??
        yearList[0];
      return preferred?.id ?? '';
    });

    setReferenceLoading(false);
  }, [reloadKey]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadReference();
  }, [activeSchoolId, loadReference]);

  useEffect(() => {
    if (!activeSchoolId || !classId) {
      setSections([]);
      setSectionsLoading(false);
      return;
    }
    let cancelled = false;
    setSectionsLoading(true);
    apiFetch(`/sections/by-class/${classId}`)
      .then((data: any) => {
        if (cancelled) return;
        setSections(asArray<NamedRef>(data).filter((section) => section.isActive !== false));
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      })
      .finally(() => {
        if (!cancelled) setSectionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, classId]);

  const loadEntries = useCallback(async () => {
    if (!activeSchoolId || !yearId) {
      setEntries([]);
      setEntriesLoading(false);
      return;
    }
    setEntriesLoading(true);
    setEntriesError('');
    try {
      const params = new URLSearchParams({ academicYearId: yearId });
      if (classId) params.set('classId', classId);
      if (sectionId) params.set('sectionId', sectionId);
      const data: any = await apiFetch(`/timetable/entries?${params.toString()}`);
      setEntries(asArray<TimetableEntry>(data));
    } catch (err) {
      setEntries([]);
      setEntriesError(ApiError.getStandardErrorMessage(err));
    } finally {
      setEntriesLoading(false);
    }
  }, [activeSchoolId, yearId, classId, sectionId, reloadKey]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  const loadSubstitutions = useCallback(async () => {
    if (!activeSchoolId) return;
    setSubsLoading(true);
    setSubsError('');
    try {
      const data: any = await apiFetch('/timetable/substitutions');
      setSubstitutions(asArray<Substitution>(data));
      setSubsLoaded(true);
    } catch (err) {
      setSubstitutions([]);
      setSubsError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSubsLoading(false);
    }
  }, [activeSchoolId, reloadKey]);

  useEffect(() => {
    if (activeTab !== 'substitutions' || subsLoaded) return;
    void loadSubstitutions();
  }, [activeTab, subsLoaded, loadSubstitutions]);

  useEffect(() => {
    setPage(1);
  }, [yearId, classId, sectionId, teacherFilter, statusFilter, search]);

  const activeYear = years.find((year) => year.id === yearId);
  const activeBellSchedule = useMemo(
    () =>
      bellSchedules.find((schedule) => schedule.academicYearId === yearId && schedule.isActive !== false) ??
      bellSchedules.find((schedule) => schedule.academicYearId === yearId) ??
      null,
    [bellSchedules, yearId],
  );

  const slots = useMemo(() => {
    const list: Slot[] = [];
    const seenTimes = new Set<string>();

    if (activeBellSchedule?.periods?.length) {
      for (const period of activeBellSchedule.periods) {
        seenTimes.add(`${period.startTime}-${period.endTime}`);
        list.push({
          key: period.id,
          label: period.name ?? '',
          startTime: period.startTime,
          endTime: period.endTime,
          periodId: period.id,
          isBreak: Boolean(period.isBreak),
        });
      }
    }

    for (const entry of entries) {
      const timeKey = `${entry.startTime}-${entry.endTime}`;
      if (seenTimes.has(timeKey)) continue;
      seenTimes.add(timeKey);
      list.push({
        key: timeKey,
        label: '',
        startTime: entry.startTime,
        endTime: entry.endTime,
      });
    }

    return list.sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [activeBellSchedule, entries]);

  const slotPeriodIds = useMemo(
    () => new Set(slots.map((slot) => slot.periodId).filter(Boolean) as string[]),
    [slots],
  );

  const visibleDays = useMemo(() => {
    const present = new Set(entries.map((entry) => Number(entry.dayOfWeek)));
    const base = [1, 2, 3, 4, 5];
    for (const day of [6, 7]) {
      if (present.has(day)) base.push(day);
    }
    return base;
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (teacherFilter && entry.teacherId !== teacherFilter) return false;
      if (statusFilter && entry.status !== statusFilter) return false;
      if (!needle) return true;
      const haystack = [
        entry.subject?.name,
        entry.subject?.code,
        entry.class?.name,
        entry.section?.name,
        teacherName(entry.teacher),
        entry.room?.name,
        entry.room?.code,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [entries, teacherFilter, statusFilter, search]);

  const pagedEntries = useMemo(
    () => filteredEntries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredEntries, page],
  );

  function entriesFor(day: number, slot: Slot) {
    return filteredEntries.filter((entry) => {
      if (Number(entry.dayOfWeek) !== day) return false;
      if (slot.periodId && entry.periodId === slot.periodId) return true;
      if (entry.periodId && slotPeriodIds.has(entry.periodId)) return false;
      return entry.startTime === slot.startTime && entry.endTime === slot.endTime;
    });
  }

  const visibleSubstitutions = useMemo(() => {
    const needle = subSearch.trim().toLowerCase();
    if (!needle) return substitutions;
    return substitutions.filter((substitution) => {
      const haystack = [
        substitution.timetableEntry?.subject?.name,
        substitution.timetableEntry?.class?.name,
        substitution.timetableEntry?.section?.name,
        teacherName(substitution.originalTeacher),
        teacherName(substitution.substituteTeacher),
        substitution.reason,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [substitutions, subSearch]);

  const activeFilterCount = [classId, sectionId, teacherFilter, statusFilter, search.trim()].filter(
    Boolean,
  ).length;

  const teachersForModal = useMemo(
    () => teachers.filter((teacher) => teacher.status === 'ACTIVE'),
    [teachers],
  );
  const roomsForModal = useMemo(() => rooms.filter((room) => room.status !== false), [rooms]);
  const activeClasses = useMemo(() => classes.filter((item) => item.isActive !== false), [classes]);

  const substitutionEntries = useMemo(
    () => entries.filter((entry) => entry.status !== 'CANCELLED' && entry.status !== 'REPLACED'),
    [entries],
  );

  function openLessonModal(defaults?: {
    dayOfWeek?: number;
    periodId?: string;
    startTime?: string;
    endTime?: string;
  }) {
    setLessonModal({
      open: true,
      dayOfWeek: defaults?.dayOfWeek,
      periodId: defaults?.periodId,
      startTime: defaults?.startTime,
      endTime: defaults?.endTime,
    });
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academics"
        title="Timetable"
        description="Build the weekly master timetable, define the bell schedule every lesson runs on and record teacher cover. Students only ever see published lessons."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={reload}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push('/dashboard/academics/calendar')}
              leftIcon={<Calendar className="h-4 w-4" />}
            >
              Academic calendar
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push('/dashboard/academics/rooms')}
              leftIcon={<MapPin className="h-4 w-4" />}
            >
              Room registry
            </Button>
            {canManage ? (
              <Button
                variant="primary"
                size="sm"
                disabled={!yearId}
                onClick={() => openLessonModal()}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                Add lesson
              </Button>
            ) : null}
          </>
        }
      />

      {referenceError ? (
        <Alert type="error" title="Some timetable data could not be loaded">
          <div className="space-y-3">
            <p>{referenceError}</p>
            <Button variant="outline" size="sm" onClick={reload}>
              Try again
            </Button>
          </div>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Published lessons"
          value={metrics?.totalEntries}
          hint="Visible to students"
          loading={referenceLoading}
        />
        <MetricCard
          label="Classrooms"
          value={metrics?.totalRooms}
          hint="Rooms in the registry"
          loading={referenceLoading}
        />
        <MetricCard
          label="Pending cover"
          value={metrics?.activeSubstitutions}
          hint="Substitutions awaiting a decision"
          loading={referenceLoading}
        />
        <MetricCard
          label="Events today"
          value={metrics?.currentCalendarEvents}
          hint="Academic calendar events"
          loading={referenceLoading}
        />
      </div>

      <Tabs
        tabs={TABS}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as TabId)}
      >
        <TabsContent value="timetable">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <CardTitle>Weekly timetable</CardTitle>
                  <CardDescription>
                    {activeBellSchedule
                      ? `Periods come from the "${activeBellSchedule.name}" bell schedule${
                          activeYear?.name ? ` for ${activeYear.name}` : ''
                        }.`
                      : 'No bell schedule is active for this academic year, so lessons are grouped by their own start and end times.'}
                  </CardDescription>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant={view === 'grid' ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => setView('grid')}
                    leftIcon={<LayoutGrid className="h-4 w-4" />}
                  >
                    Grid
                  </Button>
                  <Button
                    variant={view === 'list' ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => setView('list')}
                    leftIcon={<List className="h-4 w-4" />}
                  >
                    List
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <FilterBar
                activeCount={activeFilterCount}
                onReset={() => {
                  setClassId('');
                  setSectionId('');
                  setTeacherFilter('');
                  setStatusFilter('');
                  setSearch('');
                }}
              >
                <div className="w-full sm:w-52">
                  <Select
                    label="Academic year"
                    value={yearId}
                    loading={referenceLoading}
                    placeholder="Select a year"
                    options={years.map((year) => ({
                      value: year.id,
                      label: `${year.name ?? 'Year'}${year.isCurrent ? ' (current)' : ''}`,
                    }))}
                    onChange={(event) => {
                      setYearId(event.target.value);
                      setSectionId('');
                    }}
                  />
                </div>
                <div className="w-full sm:w-52">
                  <Select
                    label="Class"
                    value={classId}
                    placeholder="All classes"
                    options={classes.map((item) => ({ value: item.id, label: item.name ?? 'Class' }))}
                    onChange={(event) => {
                      setClassId(event.target.value);
                      setSectionId('');
                    }}
                  />
                </div>
                <div className="w-full sm:w-52">
                  <Select
                    label="Section"
                    value={sectionId}
                    loading={sectionsLoading}
                    disabled={!classId || sections.length === 0}
                    placeholder={classId ? 'All sections' : 'Select a class first'}
                    options={sections.map((section) => ({
                      value: section.id,
                      label: section.name ?? 'Section',
                    }))}
                    onChange={(event) => setSectionId(event.target.value)}
                  />
                </div>
                <div className="w-full sm:w-52">
                  <Select
                    label="Teacher"
                    value={teacherFilter}
                    searchable={teachers.length > 10}
                    placeholder="All teachers"
                    options={teachers.map((teacher) => ({
                      value: teacher.id,
                      label: teacherName(teacher),
                    }))}
                    onChange={(event) => setTeacherFilter(event.target.value)}
                  />
                </div>
                <div className="w-full sm:w-44">
                  <Select
                    label="Status"
                    value={statusFilter}
                    options={ENTRY_STATUS_OPTIONS}
                    onChange={(event) => setStatusFilter(event.target.value)}
                  />
                </div>
                <div className="w-full sm:w-64">
                  <SearchField
                    value={search}
                    onValueChange={setSearch}
                    placeholder="Search subject, teacher or room"
                    aria-label="Search lessons"
                  />
                </div>
              </FilterBar>

              {referenceLoading && years.length === 0 ? (
                <SkeletonTable rows={6} />
              ) : !yearId ? (
                <EmptyState
                  icon={<Calendar className="h-6 w-6" />}
                  title="No academic year selected"
                  description="Create or activate an academic year before building a timetable."
                  actionButton={
                    <Button
                      variant="outline"
                      onClick={() => router.push('/dashboard/academics/years')}
                    >
                      Manage academic years
                    </Button>
                  }
                />
              ) : entriesLoading ? (
                <SkeletonTable rows={6} />
              ) : entriesError ? (
                <ErrorState
                  title="Lessons could not be loaded"
                  description={entriesError}
                  action={
                    <Button variant="outline" size="sm" onClick={() => void loadEntries()}>
                      Try again
                    </Button>
                  }
                />
              ) : entries.length === 0 ? (
                <EmptyState
                  icon={<LayoutGrid className="h-6 w-6" />}
                  title="No lessons scheduled"
                  description={
                    activeBellSchedule
                      ? 'Add the first lesson for this academic year using the periods from the bell schedule.'
                      : 'Create a bell schedule first, then add the lessons that run on its periods.'
                  }
                  actionButton={
                    canManage ? (
                      <div className="flex flex-wrap justify-center gap-2">
                        {!activeBellSchedule ? (
                          <Button
                            variant="outline"
                            onClick={() => {
                              setActiveTab('bells');
                              setBellOpen(true);
                            }}
                          >
                            Create bell schedule
                          </Button>
                        ) : null}
                        <Button onClick={() => openLessonModal()} leftIcon={<Plus className="h-4 w-4" />}>
                          Add lesson
                        </Button>
                      </div>
                    ) : undefined
                  }
                />
              ) : filteredEntries.length === 0 ? (
                <EmptyState
                  icon={<LayoutGrid className="h-6 w-6" />}
                  title="No lessons match these filters"
                  description="Widen or reset the filters above to see the lessons stored for this academic year."
                  actionButton={
                    <Button
                      variant="outline"
                      onClick={() => {
                        setTeacherFilter('');
                        setStatusFilter('');
                        setSearch('');
                      }}
                    >
                      Reset filters
                    </Button>
                  }
                />
              ) : view === 'grid' ? (
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-40">Period</TableHead>
                        {visibleDays.map((day) => (
                          <TableHead key={day}>{DAY_NAMES[day]}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {slots.map((slot) => (
                        <TableRow key={slot.key}>
                          <TableCell className="align-top">
                            <p className="font-medium text-foreground">
                              {slot.label || formatTimeRange(slot.startTime, slot.endTime)}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {formatTimeRange(slot.startTime, slot.endTime)}
                            </p>
                            {slot.isBreak ? (
                              <Badge variant="neutral" className="mt-1">
                                Break
                              </Badge>
                            ) : null}
                          </TableCell>
                          {visibleDays.map((day) => {
                            const cellEntries = slot.isBreak ? [] : entriesFor(day, slot);
                            return (
                              <TableCell key={`${slot.key}-${day}`} className="align-top">
                                {cellEntries.length === 0 ? (
                                  slot.isBreak || !canManage ? (
                                    <span className="text-xs text-muted-foreground">-</span>
                                  ) : (
                                    <Button
                                      variant="ghost"
                                      size="xs"
                                      onClick={() =>
                                        openLessonModal({
                                          dayOfWeek: day,
                                          periodId: slot.periodId,
                                          startTime: slot.startTime,
                                          endTime: slot.endTime,
                                        })
                                      }
                                      leftIcon={<Plus className="h-3 w-3" />}
                                    >
                                      Add
                                    </Button>
                                  )
                                ) : (
                                  <div className="space-y-2">
                                    {cellEntries.map((entry) => (
                                      <div
                                        key={entry.id}
                                        className="rounded-control border border-border bg-muted/40 p-2"
                                      >
                                        <p className="text-sm font-medium text-foreground">
                                          {entry.subject?.name ?? 'Lesson'}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                          {entry.class?.name ?? 'Class'}
                                          {entry.section?.name ? ` · ${entry.section.name}` : ''}
                                        </p>
                                        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                                          <User className="h-3 w-3" aria-hidden="true" />
                                          {teacherName(entry.teacher)}
                                        </p>
                                        {entry.room?.code || entry.room?.name ? (
                                          <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                            <MapPin className="h-3 w-3" aria-hidden="true" />
                                            {entry.room?.code ?? entry.room?.name}
                                          </p>
                                        ) : null}
                                        <StatusBadge status={entry.status} className="mt-1" />
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              ) : (
                <>
                  <TableContainer>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Day</TableHead>
                          <TableHead>Time</TableHead>
                          <TableHead>Class</TableHead>
                          <TableHead>Subject</TableHead>
                          <TableHead>Teacher</TableHead>
                          <TableHead>Room</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedEntries.length === 0 ? (
                          <TableEmptyRow colSpan={7}>
                            <EmptyState
                              title="No lessons on this page"
                              description="Go back to the first page of results."
                            />
                          </TableEmptyRow>
                        ) : (
                          pagedEntries.map((entry) => (
                            <TableRow key={entry.id}>
                              <TableCell className="font-medium text-foreground">
                                {DAY_NAMES[Number(entry.dayOfWeek)] ?? '-'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                {formatTimeRange(entry.startTime, entry.endTime)}
                                {entry.period?.name ? (
                                  <span className="block text-xs text-muted-foreground">
                                    {entry.period.name}
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell>
                                {entry.class?.name ?? '-'}
                                {entry.section?.name ? (
                                  <span className="block text-xs text-muted-foreground">
                                    {entry.section.name}
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell>
                                {entry.subject?.name ?? '-'}
                                {entry.subject?.code ? (
                                  <span className="ml-1 text-xs text-muted-foreground">
                                    ({entry.subject.code})
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell>{teacherName(entry.teacher)}</TableCell>
                              <TableCell className="text-muted-foreground">
                                {entry.room?.name ?? '-'}
                              </TableCell>
                              <TableCell>
                                <StatusBadge status={entry.status} />
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {filteredEntries.length} lesson{filteredEntries.length === 1 ? '' : 's'} in this scope
                    </p>
                    <Pagination
                      page={page}
                      pageSize={PAGE_SIZE}
                      total={filteredEntries.length}
                      onPageChange={setPage}
                    />
                  </div>
                </>
              )}

              {canManage && yearId ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <p className="text-xs text-muted-foreground">
                    Lessons are created as published entries, so students see them immediately. The API rejects
                    teacher, class and room double-booking.
                  </p>
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => router.push('/dashboard/academics/timetable/new')}
                  >
                    Open the full entry form
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="bells">
          <div className="space-y-4">
            {referenceLoading ? (
              <Card className="p-4 sm:p-6">
                <SkeletonTable rows={5} />
              </Card>
            ) : bellSchedules.length === 0 ? (
              <Card className="p-4 sm:p-6">
                <EmptyState
                  icon={<Bell className="h-6 w-6" />}
                  title="No bell schedules yet"
                  description="A bell schedule defines the periods every lesson in the timetable runs on."
                  actionButton={
                    canManage ? (
                      <Button onClick={() => setBellOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                        Create the first bell schedule
                      </Button>
                    ) : undefined
                  }
                />
              </Card>
            ) : (
              bellSchedules.map((schedule) => {
                const year = years.find((item) => item.id === schedule.academicYearId);
                const periods = schedule.periods ?? [];
                return (
                  <Card key={schedule.id} className="overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
                      <div>
                        <h2 className="text-base font-semibold text-foreground">{schedule.name}</h2>
                        <p className="text-xs text-muted-foreground">
                          {year?.name ?? 'Academic year'} · {periods.length} period
                          {periods.length === 1 ? '' : 's'}
                        </p>
                      </div>
                      <StatusBadge
                        status={schedule.isActive ? 'ACTIVE' : 'INACTIVE'}
                        label={schedule.isActive ? 'Active' : 'Inactive'}
                      />
                    </div>
                    <TableContainer className="rounded-none border-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-20">#</TableHead>
                            <TableHead>Period</TableHead>
                            <TableHead>Start</TableHead>
                            <TableHead>End</TableHead>
                            <TableHead>Type</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {periods.length === 0 ? (
                            <TableEmptyRow colSpan={5}>
                              <EmptyState
                                title="No periods defined"
                                description="This bell schedule has no periods yet."
                              />
                            </TableEmptyRow>
                          ) : (
                            periods.map((period) => (
                              <TableRow key={period.id}>
                                <TableCell className="font-medium text-foreground">
                                  {period.periodNumber ?? '-'}
                                </TableCell>
                                <TableCell>{period.name ?? '-'}</TableCell>
                                <TableCell className="whitespace-nowrap">{period.startTime}</TableCell>
                                <TableCell className="whitespace-nowrap">{period.endTime}</TableCell>
                                <TableCell>
                                  <Badge variant={period.isBreak ? 'neutral' : 'success'}>
                                    {period.isBreak ? 'Break' : 'Lesson'}
                                  </Badge>
                                </TableCell>
                              </TableRow>
                            ))
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Card>
                );
              })
            )}

            {canManage && bellSchedules.length > 0 ? (
              <div>
                <Button onClick={() => setBellOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                  New bell schedule
                </Button>
              </div>
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="substitutions">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
              <div>
                <h2 className="text-base font-semibold text-foreground">Teacher substitutions</h2>
                <p className="text-xs text-muted-foreground">
                  Cover recorded against a timetable lesson. The substitute is checked for clashes before it is saved.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-full sm:w-64">
                  <SearchField
                    value={subSearch}
                    onValueChange={setSubSearch}
                    placeholder="Search teacher, class or subject"
                    aria-label="Search substitutions"
                  />
                </div>
                {canSubstitute ? (
                  <Button
                    size="sm"
                    onClick={() => setSubstitutionOpen(true)}
                    leftIcon={<ArrowLeftRight className="h-4 w-4" />}
                  >
                    Record substitution
                  </Button>
                ) : null}
              </div>
            </div>

            {subsLoading ? (
              <div className="p-4 sm:p-6">
                <SkeletonTable rows={5} />
              </div>
            ) : subsError ? (
              <div className="p-4 sm:p-6">
                <ErrorState
                  title="Substitutions could not be loaded"
                  description={subsError}
                  action={
                    <Button variant="outline" size="sm" onClick={() => void loadSubstitutions()}>
                      Try again
                    </Button>
                  }
                />
              </div>
            ) : substitutions.length === 0 ? (
              <div className="p-4 sm:p-6">
                <EmptyState
                  icon={<ArrowLeftRight className="h-6 w-6" />}
                  title="No substitutions recorded"
                  description="When a teacher is absent, record cover so the class still has a named teacher."
                  actionButton={
                    canSubstitute ? (
                      <Button
                        onClick={() => setSubstitutionOpen(true)}
                        leftIcon={<Plus className="h-4 w-4" />}
                      >
                        Record a substitution
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : visibleSubstitutions.length === 0 ? (
              <div className="p-4 sm:p-6">
                <EmptyState
                  icon={<ArrowLeftRight className="h-6 w-6" />}
                  title="No substitutions match this search"
                  description="Clear the search to see every recorded substitution."
                  actionButton={
                    <Button variant="outline" onClick={() => setSubSearch('')}>
                      Clear search
                    </Button>
                  }
                />
              </div>
            ) : (
              <TableContainer className="rounded-none border-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Lesson</TableHead>
                      <TableHead>Time</TableHead>
                      <TableHead>Original teacher</TableHead>
                      <TableHead>Substitute</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleSubstitutions.map((substitution) => (
                      <TableRow key={substitution.id}>
                        <TableCell className="whitespace-nowrap font-medium text-foreground">
                          {formatDate(substitution.date)}
                        </TableCell>
                        <TableCell>
                          <span className="font-medium text-foreground">
                            {substitution.timetableEntry?.subject?.name ?? 'Lesson'}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {substitution.timetableEntry?.class?.name ?? 'Class'}
                            {substitution.timetableEntry?.section?.name
                              ? ` · ${substitution.timetableEntry.section.name}`
                              : ''}
                            {substitution.timetableEntry?.dayOfWeek
                              ? ` · ${DAY_NAMES[Number(substitution.timetableEntry.dayOfWeek)] ?? ''}`
                              : ''}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {formatTimeRange(
                            substitution.timetableEntry?.startTime,
                            substitution.timetableEntry?.endTime,
                          )}
                        </TableCell>
                        <TableCell>{teacherName(substitution.originalTeacher)}</TableCell>
                        <TableCell className="font-medium text-foreground">
                          {teacherName(substitution.substituteTeacher)}
                        </TableCell>
                        <TableCell className="max-w-[220px] text-muted-foreground">
                          {substitution.reason || '-'}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={substitution.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {lessonModal.open ? (
        <LessonModal
          key={`${lessonModal.dayOfWeek ?? 'any'}-${lessonModal.periodId ?? 'any'}-${lessonModal.startTime ?? ''}`}
          years={years}
          classes={activeClasses}
          subjects={subjects}
          teachers={teachersForModal}
          rooms={roomsForModal}
          bellSchedules={bellSchedules}
          entries={entries}
          defaultYearId={yearId}
          defaultClassId={classId}
          defaultSectionId={sectionId}
          defaultDayOfWeek={lessonModal.dayOfWeek}
          defaultPeriodId={lessonModal.periodId}
          defaultStartTime={lessonModal.startTime}
          defaultEndTime={lessonModal.endTime}
          onClose={() => setLessonModal({ open: false })}
          onSaved={() => {
            setLessonModal({ open: false });
            showFeedback('SUCCESS', 'Lesson added to the timetable.');
            reload();
          }}
        />
      ) : null}

      {bellOpen ? (
        <BellScheduleModal
          years={years}
          defaultYearId={yearId}
          onClose={() => setBellOpen(false)}
          onSaved={() => {
            setBellOpen(false);
            showFeedback('SUCCESS', 'Bell schedule created.');
            reload();
          }}
        />
      ) : null}

      {substitutionOpen ? (
        <SubstitutionModal
          entries={substitutionEntries}
          teachers={teachersForModal}
          onClose={() => setSubstitutionOpen(false)}
          onSaved={() => {
            setSubstitutionOpen(false);
            showFeedback('SUCCESS', 'Substitution recorded.');
            setSubsLoaded(false);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  loading,
}: {
  label: string;
  value?: number;
  hint: string;
  loading: boolean;
}) {
  return (
    <Card className="p-4">
      <p className="text-overline">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-foreground">
        {loading && value === undefined ? '…' : value === undefined ? '-' : value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </Card>
  );
}

function LessonModal({
  years,
  classes,
  subjects,
  teachers,
  rooms,
  bellSchedules,
  entries,
  defaultYearId,
  defaultClassId,
  defaultSectionId,
  defaultDayOfWeek,
  defaultPeriodId,
  defaultStartTime,
  defaultEndTime,
  onClose,
  onSaved,
}: {
  years: YearRef[];
  classes: NamedRef[];
  subjects: NamedRef[];
  teachers: TeacherRef[];
  rooms: RoomRef[];
  bellSchedules: BellScheduleRef[];
  entries: TimetableEntry[];
  defaultYearId: string;
  defaultClassId: string;
  defaultSectionId: string;
  defaultDayOfWeek?: number;
  defaultPeriodId?: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const initialPeriods = useMemo(
    () => collectPeriods(bellSchedules, defaultYearId),
    [bellSchedules, defaultYearId],
  );
  const initialPeriod = initialPeriods.find((period) => period.id === defaultPeriodId);

  const [form, setForm] = useState({
    academicYearId: defaultYearId,
    termId: '',
    classId: defaultClassId,
    sectionId: defaultSectionId,
    subjectId: '',
    teacherId: '',
    roomId: '',
    dayOfWeek: defaultDayOfWeek ? String(defaultDayOfWeek) : '1',
    periodId: defaultPeriodId ?? '',
    startTime: initialPeriod?.startTime ?? defaultStartTime ?? '08:00',
    endTime: initialPeriod?.endTime ?? defaultEndTime ?? '08:45',
  });
  const [terms, setTerms] = useState<NamedRef[]>([]);
  const [sections, setSections] = useState<NamedRef[]>([]);
  const [classSubjectIds, setClassSubjectIds] = useState<string[] | null>(null);
  const [sectionsLoading, setSectionsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const periods = useMemo(
    () => collectPeriods(bellSchedules, form.academicYearId),
    [bellSchedules, form.academicYearId],
  );

  useEffect(() => {
    if (!form.academicYearId) {
      setTerms([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/academic-terms/by-year/${form.academicYearId}`)
      .then((data: any) => {
        if (!cancelled) setTerms(asArray<NamedRef>(data));
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [form.academicYearId]);

  useEffect(() => {
    if (!form.classId) {
      setSections([]);
      setSectionsLoading(false);
      return;
    }
    let cancelled = false;
    setSectionsLoading(true);
    apiFetch(`/sections/by-class/${form.classId}`)
      .then((data: any) => {
        if (cancelled) return;
        setSections(asArray<NamedRef>(data).filter((section) => section.isActive !== false));
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      })
      .finally(() => {
        if (!cancelled) setSectionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [form.classId]);

  // Subjects a class actually runs: class-wide allocations plus the ones that
  // belong to the selected section.
  useEffect(() => {
    if (!form.classId) {
      setClassSubjectIds(null);
      return;
    }
    let cancelled = false;
    const requests: Promise<any>[] = [apiFetch(`/class-subjects/by-class/${form.classId}`)];
    if (form.sectionId) {
      requests.push(
        apiFetch(`/class-subjects/by-class/${form.classId}?sectionId=${form.sectionId}`),
      );
    }
    Promise.allSettled(requests).then((results) => {
      if (cancelled) return;
      const ids = new Set<string>();
      let anyLoaded = false;
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        anyLoaded = true;
        for (const assignment of asArray<any>(result.value)) {
          if (assignment?.subjectId) ids.add(assignment.subjectId);
        }
      }
      setClassSubjectIds(anyLoaded ? Array.from(ids) : null);
    });
    return () => {
      cancelled = true;
    };
  }, [form.classId, form.sectionId]);

  const availableSubjects = useMemo(() => {
    const active = subjects.filter((subject) => subject.isActive !== false);
    if (classSubjectIds && classSubjectIds.length) {
      return active.filter((subject) => classSubjectIds.includes(subject.id));
    }
    return active;
  }, [subjects, classSubjectIds]);

  const clashes = useMemo(
    () =>
      findClashes(
        {
          dayOfWeek: Number(form.dayOfWeek),
          periodId: form.periodId || undefined,
          startTime: form.startTime,
          endTime: form.endTime,
          teacherId: form.teacherId || undefined,
          classId: form.classId || undefined,
          sectionId: form.sectionId || undefined,
          roomId: form.roomId || undefined,
        },
        entries,
      ),
    [form, entries],
  );

  function pickPeriod(periodId: string) {
    const period = periods.find((item) => item.id === periodId);
    setForm((current) => ({
      ...current,
      periodId,
      ...(period ? { startTime: period.startTime, endTime: period.endTime } : {}),
    }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.academicYearId || !form.classId || !form.subjectId || !form.teacherId) {
      setError('Academic year, class, subject and teacher are required.');
      return;
    }
    if (!form.startTime || !form.endTime || form.startTime >= form.endTime) {
      setError('The lesson must end after it starts.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch('/timetable/entries', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: form.academicYearId,
          termId: form.termId || undefined,
          classId: form.classId,
          sectionId: form.sectionId || undefined,
          subjectId: form.subjectId,
          teacherId: form.teacherId,
          roomId: form.roomId || undefined,
          periodId: form.periodId || undefined,
          dayOfWeek: Number(form.dayOfWeek),
          startTime: form.startTime,
          endTime: form.endTime,
        }),
      });
      onSaved();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Add lesson"
      description="Schedule one class period with its subject, teacher and room."
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="lesson-form" isLoading={saving}>
            Add lesson
          </Button>
        </>
      }
    >
      <form id="lesson-form" onSubmit={submit} className="space-y-4">
        {error ? (
          <Alert type="error" compact>
            {error}
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Academic year *"
            value={form.academicYearId}
            placeholder="Select academic year"
            options={years.map((year) => ({
              value: year.id,
              label: `${year.name ?? 'Year'}${year.isCurrent ? ' (current)' : ''}`,
            }))}
            onChange={(event) =>
              setForm({ ...form, academicYearId: event.target.value, termId: '', periodId: '' })
            }
          />
          <Select
            label="Term"
            value={form.termId}
            placeholder={terms.length ? 'Whole year' : 'No terms for this year'}
            options={[
              { value: '', label: 'Whole year' },
              ...terms.map((term) => ({ value: term.id, label: term.name ?? 'Term' })),
            ]}
            onChange={(event) => setForm({ ...form, termId: event.target.value })}
          />
          <Select
            label="Class *"
            value={form.classId}
            placeholder="Select class"
            options={classes.map((item) => ({
              value: item.id,
              label: item.name ?? 'Class',
              description: item.code ?? undefined,
            }))}
            onChange={(event) =>
              setForm({ ...form, classId: event.target.value, sectionId: '', subjectId: '' })
            }
          />
          <Select
            label="Section"
            value={form.sectionId}
            loading={sectionsLoading}
            placeholder={
              !form.classId
                ? 'Select a class first'
                : sections.length
                  ? 'Whole class'
                  : 'No sections'
            }
            disabled={!form.classId || sections.length === 0}
            options={[
              { value: '', label: 'Whole class' },
              ...sections.map((section) => ({
                value: section.id,
                label: section.name ?? 'Section',
                description: section.code ?? undefined,
              })),
            ]}
            onChange={(event) => setForm({ ...form, sectionId: event.target.value })}
          />
          <Select
            label="Subject *"
            value={form.subjectId}
            searchable={availableSubjects.length > 10}
            placeholder={
              !form.classId
                ? 'Select a class first'
                : availableSubjects.length
                  ? 'Select subject'
                  : 'No subjects for this class'
            }
            disabled={!form.classId || availableSubjects.length === 0}
            options={availableSubjects.map((subject) => ({
              value: subject.id,
              label: subject.name ?? 'Subject',
              description: subject.code ?? undefined,
            }))}
            helperText={
              form.classId && classSubjectIds && classSubjectIds.length === 0
                ? 'This class has no subject allocations yet - showing every active subject.'
                : undefined
            }
            onChange={(event) => setForm({ ...form, subjectId: event.target.value })}
          />
          <Select
            label="Teacher *"
            value={form.teacherId}
            searchable={teachers.length > 10}
            placeholder="Select teacher"
            options={teachers.map((teacher) => ({
              value: teacher.id,
              label: teacherName(teacher),
              description: teacher.employeeId ?? undefined,
            }))}
            emptyMessage="No active teachers registered yet."
            onChange={(event) => setForm({ ...form, teacherId: event.target.value })}
          />
          <Select
            label="Room"
            value={form.roomId}
            placeholder={rooms.length ? 'No room' : 'No rooms registered'}
            disabled={rooms.length === 0}
            options={[
              { value: '', label: 'No room' },
              ...rooms.map((room) => ({
                value: room.id,
                label: room.name ?? 'Room',
                description: room.code ?? undefined,
              })),
            ]}
            helperText="Optional. Manage rooms under Timetable → Room registry."
            onChange={(event) => setForm({ ...form, roomId: event.target.value })}
          />
          <Select
            label="Day *"
            value={form.dayOfWeek}
            options={DAY_OPTIONS}
            onChange={(event) => setForm({ ...form, dayOfWeek: event.target.value })}
          />
          <Select
            label="Bell period"
            value={form.periodId}
            options={[
              { value: '', label: periods.length ? 'Custom time' : 'No bell schedule' },
              ...periods.map((period) => ({
                value: period.id,
                label: `${period.name ?? 'Period'} (${period.startTime}-${period.endTime})`,
              })),
            ]}
            onChange={(event) => pickPeriod(event.target.value)}
          />
          <Input
            label="Start time *"
            type="time"
            required
            value={form.startTime}
            onChange={(event) => setForm({ ...form, startTime: event.target.value })}
          />
          <Input
            label="End time *"
            type="time"
            required
            value={form.endTime}
            onChange={(event) => setForm({ ...form, endTime: event.target.value })}
          />
        </div>

        {clashes.length > 0 ? (
          <Alert type="warning" title="Possible clash">
            <ul className="list-disc space-y-1 pl-4">
              {clashes.map((clash) => (
                <li key={`${clash.type}-${clash.entry.id}`}>{clash.message}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs">
              Checked against the {entries.length} lesson{entries.length === 1 ? '' : 's'} loaded for this
              academic year. The server performs the authoritative check.
            </p>
          </Alert>
        ) : null}
      </form>
    </Modal>
  );
}

interface PeriodDraft {
  periodNumber: string;
  name: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
}

function BellScheduleModal({
  years,
  defaultYearId,
  onClose,
  onSaved,
}: {
  years: YearRef[];
  defaultYearId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [academicYearId, setAcademicYearId] = useState(defaultYearId);
  const [termId, setTermId] = useState('');
  const [name, setName] = useState('Standard school day');
  const [terms, setTerms] = useState<NamedRef[]>([]);
  const [periods, setPeriods] = useState<PeriodDraft[]>([
    { periodNumber: '1', name: 'Period 1', startTime: '08:00', endTime: '08:45', isBreak: false },
    { periodNumber: '2', name: 'Period 2', startTime: '08:45', endTime: '09:30', isBreak: false },
    { periodNumber: '3', name: 'Break', startTime: '09:30', endTime: '10:00', isBreak: true },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!academicYearId) {
      setTerms([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/academic-terms/by-year/${academicYearId}`)
      .then((data: any) => {
        if (!cancelled) setTerms(asArray<NamedRef>(data));
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [academicYearId]);

  function updatePeriod(index: number, patch: Partial<PeriodDraft>) {
    setPeriods((current) =>
      current.map((period, position) => (position === index ? { ...period, ...patch } : period)),
    );
  }

  function addPeriod() {
    setPeriods((current) => {
      const last = current[current.length - 1];
      const nextNumber =
        current.reduce((max, period) => Math.max(max, Number(period.periodNumber) || 0), 0) + 1;
      return [
        ...current,
        {
          periodNumber: String(nextNumber),
          name: `Period ${nextNumber}`,
          startTime: last?.endTime || '08:00',
          endTime: last?.endTime || '08:45',
          isBreak: false,
        },
      ];
    });
  }

  function removePeriod(index: number) {
    setPeriods((current) => current.filter((_, position) => position !== index));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!academicYearId) {
      setError('Select an academic year.');
      return;
    }
    if (!name.trim()) {
      setError('Enter a name for the bell schedule.');
      return;
    }
    if (periods.length === 0) {
      setError('Add at least one period.');
      return;
    }
    const cleaned = periods.map((period) => ({
      periodNumber: Number(period.periodNumber),
      name: period.name.trim(),
      startTime: period.startTime,
      endTime: period.endTime,
      isBreak: period.isBreak,
      duration: 1,
    }));
    if (
      cleaned.some(
        (period) => !period.name || !Number.isInteger(period.periodNumber) || period.periodNumber < 1,
      )
    ) {
      setError('Every period needs a name and a positive number.');
      return;
    }
    if (
      cleaned.some(
        (period) => !period.startTime || !period.endTime || period.startTime >= period.endTime,
      )
    ) {
      setError('Every period must end after it starts.');
      return;
    }
    const numbers = new Set(cleaned.map((period) => period.periodNumber));
    if (numbers.size !== cleaned.length) {
      setError('Period numbers must be unique.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await apiFetch('/timetable/bell-schedules', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId,
          termId: termId || undefined,
          name: name.trim(),
          periods: cleaned,
        }),
      });
      onSaved();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="New bell schedule"
      description="Periods define the slots lessons are scheduled into."
      size="xl"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="bell-form" isLoading={saving}>
            Create bell schedule
          </Button>
        </>
      }
    >
      <form id="bell-form" onSubmit={submit} className="space-y-4">
        {error ? (
          <Alert type="error" compact>
            {error}
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Select
            label="Academic year *"
            value={academicYearId}
            placeholder="Select year"
            options={years.map((year) => ({ value: year.id, label: year.name ?? 'Year' }))}
            onChange={(event) => {
              setAcademicYearId(event.target.value);
              setTermId('');
            }}
          />
          <Select
            label="Term"
            value={termId}
            options={[
              { value: '', label: 'Whole year' },
              ...terms.map((term) => ({ value: term.id, label: term.name ?? 'Term' })),
            ]}
            onChange={(event) => setTermId(event.target.value)}
          />
          <Input
            label="Name *"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        <div className="space-y-3 rounded-surface border border-border p-3">
          <div className="flex items-center justify-between">
            <p className="text-overline">Periods</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addPeriod}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Add period
            </Button>
          </div>

          {periods.map((period, index) => (
            <div
              key={index}
              className="grid grid-cols-1 gap-3 rounded-control bg-muted/40 p-3 sm:grid-cols-12 sm:items-end"
            >
              <div className="sm:col-span-1">
                <Input
                  label="#"
                  type="number"
                  min={1}
                  value={period.periodNumber}
                  onChange={(event) => updatePeriod(index, { periodNumber: event.target.value })}
                />
              </div>
              <div className="sm:col-span-4">
                <Input
                  label="Name"
                  value={period.name}
                  onChange={(event) => updatePeriod(index, { name: event.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <Input
                  label="Start"
                  type="time"
                  value={period.startTime}
                  onChange={(event) => updatePeriod(index, { startTime: event.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <Input
                  label="End"
                  type="time"
                  value={period.endTime}
                  onChange={(event) => updatePeriod(index, { endTime: event.target.value })}
                />
              </div>
              <div className="flex items-center justify-between gap-2 sm:col-span-3">
                <label className="flex items-center gap-2 pb-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={period.isBreak}
                    onChange={(event) => updatePeriod(index, { isBreak: event.target.checked })}
                    className="h-4 w-4 rounded border-border"
                  />
                  Break
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove period ${period.periodNumber}`}
                  onClick={() => removePeriod(index)}
                  disabled={periods.length === 1}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </form>
    </Modal>
  );
}

function SubstitutionModal({
  entries,
  teachers,
  onClose,
  onSaved,
}: {
  entries: TimetableEntry[];
  teachers: TeacherRef[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [timetableEntryId, setTimetableEntryId] = useState('');
  const [substituteTeacherId, setSubstituteTeacherId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedEntry = entries.find((entry) => entry.id === timetableEntryId);
  const originalTeacherId = selectedEntry?.teacherId ?? '';
  const availableTeachers = teachers.filter((teacher) => teacher.id !== originalTeacherId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!selectedEntry) {
      setError('Select the lesson that needs cover.');
      return;
    }
    if (!substituteTeacherId) {
      setError('Select the substitute teacher.');
      return;
    }
    if (!date) {
      setError('Choose the date of the substitution.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch('/timetable/substitutions', {
        method: 'POST',
        body: JSON.stringify({
          timetableEntryId: selectedEntry.id,
          originalTeacherId,
          substituteTeacherId,
          date: new Date(`${date}T00:00:00`).toISOString(),
          reason: reason.trim() || undefined,
        }),
      });
      onSaved();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Record teacher substitution"
      description="Cover is recorded against a lesson already in the timetable."
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="substitution-form"
            isLoading={saving}
            disabled={entries.length === 0}
          >
            Record substitution
          </Button>
        </>
      }
    >
      <form id="substitution-form" onSubmit={submit} className="space-y-4">
        {error ? (
          <Alert type="error" compact>
            {error}
          </Alert>
        ) : null}

        {entries.length === 0 ? (
          <Alert type="warning" compact>
            Add timetable lessons for the selected academic year before recording a substitution.
          </Alert>
        ) : (
          <>
            <Select
              label="Lesson *"
              value={timetableEntryId}
              searchable={entries.length > 10}
              placeholder="Select lesson"
              options={entries.map((entry) => ({
                value: entry.id,
                label: `${entry.class?.name ?? 'Class'}${
                  entry.section?.name ? ` ${entry.section.name}` : ''
                } · ${entry.subject?.name ?? 'Subject'} · ${DAY_NAMES[Number(entry.dayOfWeek)] ?? ''} ${
                  entry.startTime
                }-${entry.endTime}`,
                description: teacherName(entry.teacher),
              }))}
              onChange={(event) => {
                setTimetableEntryId(event.target.value);
                setSubstituteTeacherId('');
              }}
            />

            {selectedEntry ? (
              <Alert type="info" compact>
                Original teacher: {teacherName(selectedEntry.teacher)} ·{' '}
                {DAY_NAMES[Number(selectedEntry.dayOfWeek)]} ·{' '}
                {formatTimeRange(selectedEntry.startTime, selectedEntry.endTime)}
                {selectedEntry.room?.name ? ` · ${selectedEntry.room.name}` : ''}
              </Alert>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Substitute teacher *"
                value={substituteTeacherId}
                searchable={availableTeachers.length > 10}
                placeholder="Select substitute"
                options={availableTeachers.map((teacher) => ({
                  value: teacher.id,
                  label: teacherName(teacher),
                  description: teacher.employeeId ?? undefined,
                }))}
                onChange={(event) => setSubstituteTeacherId(event.target.value)}
              />
              <DateField
                label="Date *"
                required
                value={date}
                onChange={setDate}
              />
            </div>

            <Textarea
              label="Reason"
              rows={3}
              value={reason}
              placeholder="e.g. Sick leave"
              onChange={(event) => setReason(event.target.value)}
            />
          </>
        )}
      </form>
    </Modal>
  );
}
