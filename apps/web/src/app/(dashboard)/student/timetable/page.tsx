'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Calendar, Coffee, RefreshCw } from 'lucide-react';

interface PeriodRef {
  name?: string | null;
  periodNumber?: number | null;
  isBreak?: boolean | null;
}

interface TimetableEntry {
  id: string;
  dayOfWeek: number;
  startTime?: string | null;
  endTime?: string | null;
  subject?: { name?: string | null; code?: string | null } | null;
  teacher?: { firstName?: string | null; middleName?: string | null; lastName?: string | null } | null;
  room?: { name?: string | null } | null;
  period?: PeriodRef | null;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};
const NOT_PROVIDED = 'Not provided';

function parseMinutes(time?: string | null) {
  if (!time) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}

function schoolClock(timezone?: string | null) {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || undefined,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const weekday = parts.find((part) => part.type === 'weekday')?.value ?? '';
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    const day = WEEKDAY_INDEX[weekday];
    if (day !== undefined && Number.isFinite(hour) && Number.isFinite(minute)) {
      return { day, minutes: hour * 60 + minute };
    }
  } catch {
    // Fall back to the browser clock when the stored time zone is not usable.
  }
  return { day: now.getDay(), minutes: now.getHours() * 60 + now.getMinutes() };
}

function teacherName(teacher?: TimetableEntry['teacher']) {
  if (!teacher) return NOT_PROVIDED;
  const name = [teacher.firstName, teacher.middleName, teacher.lastName]
    .filter(Boolean)
    .join(' ')
    .trim();
  return name || NOT_PROVIDED;
}

function timeRange(entry: TimetableEntry) {
  const start = entry.startTime?.trim();
  const end = entry.endTime?.trim();
  if (start && end) return `${start} – ${end}`;
  return start || end || NOT_PROVIDED;
}

export default function StudentTimetable() {
  const { activeSchoolId } = useAuth();
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dayFilter, setDayFilter] = useState('');
  const [clock, setClock] = useState<{ day: number; minutes: number } | null>(null);

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setEntries([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/student/timetable');
      setEntries(Array.isArray(data) ? data : []);
      try {
        const school = await apiFetch('/student/school');
        setTimezone(typeof school?.timezone === 'string' ? school.timezone : null);
      } catch {
        setTimezone(null);
      }
    } catch (err) {
      setEntries([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    function tick() {
      setClock(schoolClock(timezone));
    }
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [timezone]);

  const days = useMemo(() => {
    const present = new Set(entries.map((entry) => entry.dayOfWeek));
    return WEEK_ORDER.filter((day) => present.has(day));
  }, [entries]);

  const visibleDays = useMemo(
    () => (dayFilter === '' ? days : days.filter((day) => String(day) === dayFilter)),
    [days, dayFilter],
  );

  const classCount = useMemo(
    () => entries.filter((entry) => !entry.period?.isBreak).length,
    [entries],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Learning"
        title="My timetable"
        description="Every period scheduled for your class and section, with the room and teacher for each one."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            isLoading={loading}
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
        }
      />

      {loading ? (
        <SkeletonTable rows={6} />
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Timetable could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : entries.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<Calendar className="h-6 w-6" />}
            title="No timetable published yet"
            description="Your weekly schedule will appear here once your school publishes a timetable for your class and section."
          />
        </Card>
      ) : (
        <>
          <FilterBar
            activeCount={dayFilter ? 1 : 0}
            onReset={() => setDayFilter('')}
            resetLabel="Show all days"
          >
            <div className="sm:w-60">
              <Select
                label="Day"
                value={dayFilter}
                onChange={(event) => setDayFilter(event.target.value)}
                options={[
                  { value: '', label: 'All days' },
                  ...days.map((day) => ({ value: String(day), label: DAY_NAMES[day] })),
                ]}
              />
            </div>
            <p className="text-sm text-muted-foreground sm:pb-2.5">
              {classCount} {classCount === 1 ? 'class' : 'classes'} scheduled
              {timezone ? ` · times shown in ${timezone}` : ''}
            </p>
          </FilterBar>

          {visibleDays.map((day) => {
            const dayEntries = entries
              .filter((entry) => entry.dayOfWeek === day)
              .sort((first, second) => {
                const startA = parseMinutes(first.startTime);
                const startB = parseMinutes(second.startTime);
                if (startA === null || startB === null) return 0;
                return startA - startB;
              });
            const isToday = clock?.day === day;

            return (
              <section key={day} className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-foreground">{DAY_NAMES[day]}</h2>
                  {isToday && <Badge variant="brand">Today</Badge>}
                  <span className="text-sm text-muted-foreground">
                    {dayEntries.length} {dayEntries.length === 1 ? 'period' : 'periods'}
                  </span>
                </div>

                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Time</TableHead>
                        <TableHead>Period</TableHead>
                        <TableHead>Subject</TableHead>
                        <TableHead>Teacher</TableHead>
                        <TableHead>Room</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {dayEntries.map((entry) => {
                        const isBreak = Boolean(entry.period?.isBreak);
                        const start = parseMinutes(entry.startTime);
                        const end = parseMinutes(entry.endTime);
                        const isNow =
                          isToday &&
                          clock !== null &&
                          start !== null &&
                          end !== null &&
                          clock.minutes >= start &&
                          clock.minutes < end;

                        return (
                          <TableRow
                            key={entry.id}
                            className={isNow ? 'bg-forest-50 hover:bg-forest-50' : undefined}
                          >
                            <TableCell className="whitespace-nowrap">
                              <span className="font-medium text-foreground">{timeRange(entry)}</span>
                              {isNow && (
                                <Badge variant="brand" className="ml-2">
                                  Now
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <p className="font-medium text-foreground">
                                {entry.period?.name || NOT_PROVIDED}
                              </p>
                              {entry.period?.periodNumber !== null && entry.period?.periodNumber !== undefined && (
                                <p className="text-xs text-muted-foreground">
                                  Period {entry.period.periodNumber}
                                </p>
                              )}
                            </TableCell>
                            <TableCell>
                              {isBreak ? (
                                <span className="flex items-center gap-1.5 text-muted-foreground">
                                  <Coffee className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  Break
                                </span>
                              ) : (
                                <>
                                  <p className="font-medium text-foreground">
                                    {entry.subject?.name || NOT_PROVIDED}
                                  </p>
                                  {entry.subject?.code && (
                                    <p className="text-xs text-muted-foreground">{entry.subject.code}</p>
                                  )}
                                </>
                              )}
                            </TableCell>
                            <TableCell className={isBreak ? 'text-muted-foreground' : undefined}>
                              {isBreak ? '—' : teacherName(entry.teacher)}
                            </TableCell>
                            <TableCell className={isBreak ? 'text-muted-foreground' : undefined}>
                              {isBreak ? '—' : entry.room?.name || NOT_PROVIDED}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
