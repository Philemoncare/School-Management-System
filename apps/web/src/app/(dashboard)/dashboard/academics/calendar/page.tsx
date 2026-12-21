'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DateField } from '@/components/ui/date-field';
import { Modal } from '@/components/ui/modal';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
import { StatusBadge } from '@/components/ui/badge';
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
import { SkeletonTable } from '@/components/ui/loading-state';
import { ErrorState } from '@/components/ui/error-state';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert } from '@/components/ui/alert';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
} from 'lucide-react';

interface CalendarEvent {
  id: string;
  title: string;
  description?: string | null;
  startDate: string;
  endDate: string;
  type: string;
  status: string;
  academicYearId: string;
}

interface AcademicYear {
  id: string;
  name: string;
  isCurrent?: boolean;
}

/** Mirrors the `CalendarEventType` enum in the Prisma schema. */
const EVENT_TYPES = [
  { value: 'TEACHING_DAY', label: 'Teaching day' },
  { value: 'HOLIDAY', label: 'Holiday' },
  { value: 'BREAK', label: 'Break' },
  { value: 'EXAMINATION', label: 'Examination' },
  { value: 'ORIENTATION', label: 'Orientation' },
  { value: 'ADMISSION_EVENT', label: 'Admission event' },
  { value: 'GRADUATION', label: 'Graduation' },
  { value: 'STAFF_DEVELOPMENT', label: 'Staff development' },
  { value: 'SPECIAL_EVENT', label: 'Special event' },
  { value: 'OTHER', label: 'Other' },
];

const EVENT_TYPE_FILTERS = [{ value: 'ALL', label: 'All event types' }, ...EVENT_TYPES];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function eventTypeLabel(type: string) {
  return EVENT_TYPES.find((option) => option.value === type)?.label ?? type;
}

function dateKey(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export default function AcademicCalendarPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR'].includes(role));

  const [years, setYears] = useState<AcademicYear[]>([]);
  const [academicYearId, setAcademicYearId] = useState('');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [createOpen, setCreateOpen] = useState(false);
  const [draftDate, setDraftDate] = useState<string | null>(null);

  const loadYears = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const yearData = await apiFetch('/academic-years');
      const list: AcademicYear[] = Array.isArray(yearData) ? yearData : [];
      setYears(list);
      const preferred = list.find((year) => year.isCurrent) ?? list[0];
      setAcademicYearId((previous) =>
        previous && list.some((year) => year.id === previous) ? previous : preferred?.id ?? '',
      );
    } catch (err) {
      setYears([]);
      setAcademicYearId('');
      setEvents([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadEvents = useCallback(async (yearId: string) => {
    if (!yearId) {
      setEvents([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // The endpoint is scoped by academic year; omitting the parameter would
      // mix events from every session into one grid.
      const data = await apiFetch(`/timetable/calendar?academicYearId=${yearId}`);
      setEvents(Array.isArray(data) ? (data as CalendarEvent[]) : []);
    } catch (err) {
      setEvents([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadYears();
  }, [loadYears]);

  useEffect(() => {
    if (academicYearId) void loadEvents(academicYearId);
  }, [academicYearId, loadEvents]);

  const monthStart = useMemo(
    () => new Date(currentDate.getFullYear(), currentDate.getMonth(), 1),
    [currentDate],
  );
  const monthEnd = useMemo(
    () => new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0, 23, 59, 59, 999),
    [currentDate],
  );
  const leadingBlanks = monthStart.getDay();
  const daysInMonth = monthEnd.getDate();

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      const start = new Date(event.startDate);
      const end = new Date(event.endDate);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
      const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      const last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
      // Guard against malformed ranges and cap multi-day expansion.
      let guard = 0;
      while (cursor <= last && guard < 90) {
        const key = dateKey(cursor);
        map.set(key, [...(map.get(key) ?? []), event]);
        cursor.setDate(cursor.getDate() + 1);
        guard += 1;
      }
    }
    return map;
  }, [events]);

  const monthEvents = useMemo(
    () =>
      events
        .filter((event) => {
          const start = new Date(event.startDate);
          const end = new Date(event.endDate);
          return start <= monthEnd && end >= monthStart;
        })
        .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime()),
    [events, monthStart, monthEnd],
  );

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return events
      .filter((event) => {
        if (typeFilter !== 'ALL' && event.type !== typeFilter) return false;
        if (!needle) return true;
        return (
          event.title.toLowerCase().includes(needle) ||
          (event.description ?? '').toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
  }, [events, search, typeFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, academicYearId]);

  const paged = useMemo(
    () => visible.slice((page - 1) * pageSize, page * pageSize),
    [visible, page, pageSize],
  );

  const activeFilters = (search.trim() ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0);

  function changeMonth(offset: number) {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + offset, 1));
  }

  function openFor(date?: Date) {
    if (!canManage) return;
    setDraftDate(date ? dateKey(date) : null);
    setCreateOpen(true);
  }

  const noYears = !loading && !error && years.length === 0;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academics"
        title="Academic calendar"
        description="Schedule teaching days, holidays, examinations and school-wide events for an academic year."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void (academicYearId ? loadEvents(academicYearId) : loadYears())}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canManage && (
              <Button
                size="sm"
                onClick={() => openFor()}
                disabled={years.length === 0}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                Schedule event
              </Button>
            )}
          </>
        }
      />

      {noYears ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<CalendarIcon className="h-6 w-6" />}
              title="No academic year to schedule against"
              description="Calendar events belong to an academic year. Create one first, then come back to schedule teaching days, holidays and examinations."
              actionButton={
                <Link href="/dashboard/academics/years">
                  <Button size="sm">Go to academic years</Button>
                </Link>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <FilterBar
            activeCount={activeFilters}
            onReset={() => {
              setSearch('');
              setTypeFilter('ALL');
            }}
          >
            <Select
              label="Academic year"
              value={academicYearId}
              onChange={(event) => setAcademicYearId(event.target.value)}
              options={years.map((year) => ({
                value: year.id,
                label: year.isCurrent ? `${year.name} (current)` : year.name,
              }))}
              className="sm:w-64"
            />
            <SearchField
              value={search}
              onValueChange={setSearch}
              placeholder="Search events by title or description"
              aria-label="Search calendar events"
              containerClassName="sm:w-72"
            />
            <Select
              label="Event type"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
              options={EVENT_TYPE_FILTERS}
              className="sm:w-56"
            />
          </FilterBar>

          {error ? (
            <Card>
              <CardContent className="p-6">
                <ErrorState
                  title="Could not load the academic calendar"
                  description={error}
                  action={
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void (academicYearId ? loadEvents(academicYearId) : loadYears())
                      }
                    >
                      Try again
                    </Button>
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader className="flex-row items-center justify-between gap-3 sm:flex">
                  <div className="min-w-0">
                    <CardTitle>
                      {MONTHS[currentDate.getMonth()]} {currentDate.getFullYear()}
                    </CardTitle>
                    <CardDescription>
                      {monthEvents.length} event{monthEvents.length === 1 ? '' : 's'} this month
                    </CardDescription>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => changeMonth(-1)}
                      aria-label="Previous month"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setCurrentDate(new Date())}>
                      Today
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => changeMonth(1)}
                      aria-label="Next month"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <SkeletonTable rows={6} />
                  ) : (
                    <div className="overflow-hidden rounded-surface border border-border">
                      <div className="grid grid-cols-7 border-b border-border bg-muted/60">
                        {WEEKDAYS.map((day) => (
                          <div
                            key={day}
                            className="p-2 text-center text-xs font-semibold text-muted-foreground"
                          >
                            {day}
                          </div>
                        ))}
                      </div>
                      <div className="grid grid-cols-7 divide-x divide-y divide-border">
                        {Array.from({ length: leadingBlanks }).map((_, index) => (
                          <div key={`blank-${index}`} className="min-h-[92px] bg-muted/30" />
                        ))}
                        {Array.from({ length: daysInMonth }).map((_, index) => {
                          const dayNumber = index + 1;
                          const cellDate = new Date(
                            currentDate.getFullYear(),
                            currentDate.getMonth(),
                            dayNumber,
                          );
                          const dayEvents = eventsByDay.get(dateKey(cellDate)) ?? [];
                          const isToday = dateKey(cellDate) === dateKey(new Date());
                          const content = (
                            <>
                              <span
                                className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                                  isToday
                                    ? 'bg-primary text-primary-foreground'
                                    : 'text-muted-foreground'
                                }`}
                              >
                                {dayNumber}
                              </span>
                              <span className="mt-1 block space-y-1">
                                {dayEvents.slice(0, 2).map((event) => (
                                  <span
                                    key={`${event.id}-${dayNumber}`}
                                    className="block truncate rounded-control border border-border bg-muted px-1.5 py-0.5 text-2xs font-medium leading-tight text-foreground"
                                  >
                                    {event.title}
                                  </span>
                                ))}
                                {dayEvents.length > 2 && (
                                  <span className="block px-1 text-2xs font-medium text-muted-foreground">
                                    +{dayEvents.length - 2} more
                                  </span>
                                )}
                              </span>
                            </>
                          );

                          return canManage ? (
                            <button
                              key={dayNumber}
                              type="button"
                              onClick={() => openFor(cellDate)}
                              title={`Schedule an event on ${dayNumber} ${MONTHS[currentDate.getMonth()]}`}
                              className="min-h-[92px] bg-card p-1.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 sm:p-2"
                            >
                              {content}
                            </button>
                          ) : (
                            <div key={dayNumber} className="min-h-[92px] bg-card p-1.5 sm:p-2">
                              {content}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="lg:col-span-1">
                <CardHeader>
                  <CardTitle>Upcoming</CardTitle>
                  <CardDescription>Next events in this academic year.</CardDescription>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <SkeletonTable rows={4} />
                  ) : (
                    <UpcomingList events={visible} />
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {!error && (
            <Card>
              <CardHeader>
                <CardTitle>Scheduled events</CardTitle>
                <CardDescription>
                  Every event in the selected academic year that matches the filters.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {loading ? (
                  <SkeletonTable rows={6} />
                ) : (
                  <TableContainer className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Event</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Starts</TableHead>
                          <TableHead>Ends</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {paged.length === 0 ? (
                          <TableEmptyRow colSpan={5}>
                            {events.length === 0 ? (
                              <EmptyState
                                icon={<CalendarIcon className="h-6 w-6" />}
                                title="No events scheduled"
                                description="Schedule teaching days, holidays and examinations so staff and guardians can plan around them."
                                actionButton={
                                  canManage ? (
                                    <Button
                                      size="sm"
                                      onClick={() => openFor()}
                                      leftIcon={<Plus className="h-4 w-4" />}
                                    >
                                      Schedule event
                                    </Button>
                                  ) : undefined
                                }
                              />
                            ) : (
                              <EmptyState
                                title="No events match these filters"
                                description="Change the search text or event type to see other events."
                                actionButton={
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      setSearch('');
                                      setTypeFilter('ALL');
                                    }}
                                  >
                                    Clear filters
                                  </Button>
                                }
                              />
                            )}
                          </TableEmptyRow>
                        ) : (
                          paged.map((event) => (
                            <TableRow key={event.id}>
                              <TableCell className="max-w-sm">
                                <p className="font-medium text-foreground">{event.title}</p>
                                {event.description && (
                                  <p className="line-clamp-1 text-xs text-muted-foreground">
                                    {event.description}
                                  </p>
                                )}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {eventTypeLabel(event.type)}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-muted-foreground">
                                {formatDate(event.startDate)}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-muted-foreground">
                                {formatDate(event.endDate)}
                              </TableCell>
                              <TableCell>
                                <StatusBadge status={event.status} />
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </CardContent>
            </Card>
          )}

          {!loading && !error && visible.length > 0 && (
            <Pagination
              page={page}
              pageSize={pageSize}
              total={visible.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          )}
        </>
      )}

      {createOpen && (
        <CreateEventModal
          years={years}
          defaultYearId={academicYearId}
          initialDate={draftDate}
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            showFeedback('SUCCESS', 'Calendar event scheduled.');
            if (academicYearId) void loadEvents(academicYearId);
          }}
        />
      )}
    </div>
  );
}

function UpcomingList({ events }: { events: CalendarEvent[] }) {
  const upcoming = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return events
      .filter((event) => new Date(event.endDate) >= now)
      .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime())
      .slice(0, 8);
  }, [events]);

  if (upcoming.length === 0) {
    return (
      <EmptyState
        title="Nothing upcoming"
        description="Events that have not ended yet will appear here."
        className="py-6"
      />
    );
  }

  return (
    <ul className="divide-y divide-border">
      {upcoming.map((event) => {
        const start = new Date(event.startDate);
        return (
          <li key={event.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-[44px] text-center">
              <p className="text-lg font-semibold leading-none text-foreground">
                {start.getDate()}
              </p>
              <p className="mt-1 text-xs uppercase text-muted-foreground">
                {start.toLocaleString('default', { month: 'short' })}
              </p>
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{event.title}</p>
              <p className="text-xs text-muted-foreground">
                {eventTypeLabel(event.type)} · {formatDate(event.startDate)}
              </p>
              {event.description && (
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                  {event.description}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function CreateEventModal({
  years,
  defaultYearId,
  initialDate,
  onClose,
  onSaved,
}: {
  years: AcademicYear[];
  defaultYearId: string;
  initialDate: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const currentYear = years.find((year) => year.id === defaultYearId);
  const [form, setForm] = useState({
    academicYearId: defaultYearId || currentYear?.id || '',
    title: '',
    type: 'SPECIAL_EVENT',
    startDate: initialDate ?? dateKey(new Date()),
    endDate: initialDate ?? dateKey(new Date()),
    description: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.academicYearId) {
      setError('Select the academic year this event belongs to.');
      return;
    }
    if (!form.title.trim()) {
      setError('Enter an event title.');
      return;
    }
    if (!form.startDate || !form.endDate) {
      setError('Enter both a start and an end date.');
      return;
    }
    if (new Date(form.endDate) < new Date(form.startDate)) {
      setError('The end date cannot be before the start date.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch('/timetable/calendar', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: form.academicYearId,
          title: form.title.trim(),
          type: form.type,
          startDate: new Date(`${form.startDate}T08:00:00`).toISOString(),
          endDate: new Date(`${form.endDate}T17:00:00`).toISOString(),
          ...(form.description.trim() ? { description: form.description.trim() } : {}),
        }),
      });
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Schedule calendar event"
      description="Events are published immediately and appear on the calendar for the selected year."
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="calendar-event-form" isLoading={saving}>
            Schedule event
          </Button>
        </>
      }
    >
      <form id="calendar-event-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        {years.length === 0 && (
          <Alert type="warning">Create an academic year before scheduling calendar events.</Alert>
        )}
        <Select
          label="Academic year"
          required
          value={form.academicYearId}
          options={[
            { value: '', label: 'Select academic year' },
            ...years.map((year) => ({ value: year.id, label: year.name })),
          ]}
          onChange={(event) => setForm({ ...form, academicYearId: event.target.value })}
        />
        <Input
          label="Title"
          required
          placeholder="Mid-term examinations"
          value={form.title}
          onChange={(event) => setForm({ ...form, title: event.target.value })}
        />
        <Select
          label="Event type"
          value={form.type}
          options={EVENT_TYPES}
          onChange={(event) => setForm({ ...form, type: event.target.value })}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DateField
            label="Start date"
            required
            value={form.startDate}
            max={form.endDate || undefined}
            onChange={(value) =>
              setForm((previous) => ({
                ...previous,
                startDate: value,
                endDate: previous.endDate && previous.endDate < value ? value : previous.endDate,
              }))
            }
          />
          <DateField
            label="End date"
            required
            value={form.endDate}
            min={form.startDate || undefined}
            onChange={(value) => setForm({ ...form, endDate: value })}
          />
        </div>
        <Textarea
          label="Description"
          rows={3}
          placeholder="Optional details for staff, guardians and students."
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />
      </form>
    </Modal>
  );
}
