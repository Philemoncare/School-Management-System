'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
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
import { ClipboardCheck, RefreshCw } from 'lucide-react';

interface ExamPeriodRef {
  id?: string | null;
  name?: string | null;
  code?: string | null;
  status?: string | null;
}

interface ExamAttendance {
  status?: string | null;
  remarks?: string | null;
}

interface ExaminationSession {
  id: string;
  date?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  instructions?: string | null;
  status?: string | null;
  subject?: { name?: string | null; code?: string | null } | null;
  room?: { name?: string | null } | null;
  period?: ExamPeriodRef | null;
  attendance?: ExamAttendance[] | null;
}

const PAGE_SIZE = 10;
const NOT_PROVIDED = 'Not provided';

function formatDate(value?: string | null) {
  if (!value) return NOT_PROVIDED;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return NOT_PROVIDED;
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

function timeRange(session: ExaminationSession) {
  const start = session.startTime?.trim();
  const end = session.endTime?.trim();
  if (start && end) return `${start} – ${end}`;
  return start || end || NOT_PROVIDED;
}

export default function StudentExaminations() {
  const { activeSchoolId } = useAuth();
  const [sessions, setSessions] = useState<ExaminationSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [periodId, setPeriodId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setSessions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/student/examinations');
      setSessions(Array.isArray(data) ? data : []);
    } catch (err) {
      setSessions([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const periodOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const session of sessions) {
      const id = session.period?.id;
      if (id && !seen.has(id)) seen.set(id, session.period?.name || NOT_PROVIDED);
    }
    return Array.from(seen, ([value, label]) => ({ value, label }));
  }, [sessions]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return sessions.filter((session) => {
      if (periodId && session.period?.id !== periodId) return false;
      if (!needle) return true;
      const haystack = [
        session.subject?.name,
        session.subject?.code,
        session.room?.name,
        session.period?.name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [periodId, search, sessions]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const activeFilterCount = (search.trim() ? 1 : 0) + (periodId ? 1 : 0);

  function resetFilters() {
    setSearch('');
    setPeriodId('');
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Academics"
        title="Examinations"
        description="The examination sessions scheduled for your class, with your own attendance record where one has been taken."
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
            title="Examinations could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : sessions.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<ClipboardCheck className="h-6 w-6" />}
            title="No examinations scheduled"
            description="Examination sessions appear here once your school publishes an exam timetable for your class."
          />
        </Card>
      ) : (
        <>
          <FilterBar activeCount={activeFilterCount} onReset={resetFilters}>
            <div className="sm:w-72">
              <SearchField
                value={search}
                onValueChange={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
                debounceMs={250}
                placeholder="Search subject, room or exam period…"
                aria-label="Search examinations"
              />
            </div>
            <div className="sm:w-64">
              <Select
                label="Exam period"
                value={periodId}
                onChange={(event) => {
                  setPeriodId(event.target.value);
                  setPage(1);
                }}
                options={[{ value: '', label: 'All exam periods' }, ...periodOptions]}
              />
            </div>
          </FilterBar>

          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Room</TableHead>
                  <TableHead>Exam period</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>My attendance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 ? (
                  <TableEmptyRow colSpan={7}>
                    <EmptyState
                      title="No examinations match your search"
                      description="Try a different subject, room or exam period."
                      actionButton={
                        <Button variant="outline" size="sm" onClick={resetFilters}>
                          Clear search and filters
                        </Button>
                      }
                    />
                  </TableEmptyRow>
                ) : (
                  visible.map((session) => {
                    const attendance = session.attendance?.[0];
                    return (
                      <TableRow key={session.id}>
                        <TableCell>
                          <p className="font-medium text-foreground">
                            {session.subject?.name || NOT_PROVIDED}
                          </p>
                          {session.subject?.code && (
                            <p className="text-xs text-muted-foreground">{session.subject.code}</p>
                          )}
                          {session.instructions && (
                            <p className="mt-1 max-w-prose text-xs text-muted-foreground">
                              {session.instructions}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{formatDate(session.date)}</TableCell>
                        <TableCell className="whitespace-nowrap">{timeRange(session)}</TableCell>
                        <TableCell>{session.room?.name || NOT_PROVIDED}</TableCell>
                        <TableCell>
                          <p className="font-medium text-foreground">
                            {session.period?.name || NOT_PROVIDED}
                          </p>
                          {session.period?.code && (
                            <p className="text-xs text-muted-foreground">{session.period.code}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={session.status} />
                        </TableCell>
                        <TableCell>
                          {attendance ? (
                            <div className="space-y-1">
                              <StatusBadge status={attendance.status} />
                              {attendance.remarks && (
                                <p className="max-w-prose text-xs text-muted-foreground">
                                  {attendance.remarks}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">Not recorded</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </TableContainer>

          <Pagination
            page={safePage}
            pageSize={pageSize}
            total={filtered.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            pageSizeOptions={[10, 25, 50]}
          />
        </>
      )}
    </div>
  );
}
