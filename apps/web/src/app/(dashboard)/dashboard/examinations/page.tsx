'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DateField } from '@/components/ui/date-field';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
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
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  Calendar,
  CalendarPlus,
  ClipboardList,
  Eye,
  EyeOff,
  PencilLine,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react';

const PERIOD_STATUSES = ['DRAFT', 'SCHEDULED', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'ARCHIVED'];
const PUBLISHABLE_PERIOD_STATUSES = ['SCHEDULED', 'ACTIVE', 'COMPLETED'];
const SESSION_STATUSES = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
const PAGE_SIZE = 10;
const NOT_PROVIDED = '-';

interface AcademicYear {
  id: string;
  name: string;
  code?: string;
  startDate?: string;
  endDate?: string;
  isCurrent?: boolean;
}

interface Term {
  id: string;
  name: string;
  startDate?: string;
  endDate?: string;
  status?: string;
}

interface ExamPeriod {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  status: string;
  isPublished: boolean;
  startDate: string;
  endDate: string;
  academicYearId: string;
  termId?: string | null;
  academicYear?: { id: string; name: string } | null;
  term?: { id: string; name: string } | null;
  _count?: { sessions: number };
}

interface NamedRef {
  id: string;
  name: string;
  code?: string;
}

interface ExamSession {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  status: string;
  instructions?: string | null;
  classId: string;
  sectionId?: string | null;
  subjectId: string;
  roomId?: string | null;
  invigilatorId?: string | null;
  class?: NamedRef | null;
  section?: NamedRef | null;
  subject?: NamedRef | null;
  room?: NamedRef | null;
  invigilator?: { id: string; firstName: string; lastName: string; email?: string } | null;
}

interface TeacherOption {
  id: string;
  userId?: string | null;
  firstName: string;
  lastName: string;
}

function toDateInput(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function formatDate(value?: string | null) {
  if (!value) return NOT_PROVIDED;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return NOT_PROVIDED;
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

function statusOptions(values: string[]) {
  return values.map((value) => ({ value, label: humanizeStatus(value) }));
}

export default function ExaminationsPage() {
  const { activeSchoolId } = useAuth();

  const [periods, setPeriods] = useState<ExamPeriod[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [loadingPeriods, setLoadingPeriods] = useState(true);
  const [periodsError, setPeriodsError] = useState('');

  const [activeTab, setActiveTab] = useState('periods');
  const [periodSearch, setPeriodSearch] = useState('');
  const [periodYearFilter, setPeriodYearFilter] = useState('');
  const [periodStatusFilter, setPeriodStatusFilter] = useState('');
  const [periodPage, setPeriodPage] = useState(1);

  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sessionsError, setSessionsError] = useState('');
  const [sessionSearch, setSessionSearch] = useState('');
  const [sessionStatusFilter, setSessionStatusFilter] = useState('');
  const [sessionPage, setSessionPage] = useState(1);

  const [periodModal, setPeriodModal] = useState<{ open: boolean; period: ExamPeriod | null }>({
    open: false,
    period: null,
  });
  const [sessionModal, setSessionModal] = useState<{ open: boolean; session: ExamSession | null }>({
    open: false,
    session: null,
  });
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadPeriods = useCallback(async () => {
    setLoadingPeriods(true);
    setPeriodsError('');
    try {
      const [periodData, yearData] = await Promise.all([
        apiFetch('/results/exam-periods'),
        apiFetch('/academic-years').catch(() => []),
      ]);
      setPeriods(Array.isArray(periodData) ? periodData : []);
      setYears(Array.isArray(yearData) ? yearData : []);
    } catch (err) {
      setPeriods([]);
      setPeriodsError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoadingPeriods(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadPeriods();
  }, [activeSchoolId, loadPeriods]);

  const loadSessions = useCallback(async (periodId: string) => {
    if (!periodId) {
      setSessions([]);
      return;
    }
    setLoadingSessions(true);
    setSessionsError('');
    try {
      const data = await apiFetch(`/results/exam-periods/${periodId}/sessions`);
      setSessions(Array.isArray(data) ? data : []);
    } catch (err) {
      setSessions([]);
      setSessionsError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedPeriodId) {
      setSessions([]);
      return;
    }
    void loadSessions(selectedPeriodId);
  }, [selectedPeriodId, loadSessions]);

  // Keep a valid selection for the schedule tab without fighting the user.
  useEffect(() => {
    if (selectedPeriodId && periods.some((period) => period.id === selectedPeriodId)) return;
    setSelectedPeriodId(periods[0]?.id ?? '');
  }, [periods, selectedPeriodId]);

  const selectedPeriod = useMemo(
    () => periods.find((period) => period.id === selectedPeriodId) ?? null,
    [periods, selectedPeriodId],
  );

  const filteredPeriods = useMemo(() => {
    const needle = periodSearch.trim().toLowerCase();
    return periods.filter((period) => {
      if (periodYearFilter && period.academicYearId !== periodYearFilter) return false;
      if (periodStatusFilter && period.status !== periodStatusFilter) return false;
      if (!needle) return true;
      return (
        period.name.toLowerCase().includes(needle) ||
        period.code.toLowerCase().includes(needle) ||
        (period.academicYear?.name ?? '').toLowerCase().includes(needle) ||
        (period.term?.name ?? '').toLowerCase().includes(needle)
      );
    });
  }, [periods, periodSearch, periodYearFilter, periodStatusFilter]);

  const pagedPeriods = useMemo(
    () => filteredPeriods.slice((periodPage - 1) * PAGE_SIZE, periodPage * PAGE_SIZE),
    [filteredPeriods, periodPage],
  );

  const filteredSessions = useMemo(() => {
    const needle = sessionSearch.trim().toLowerCase();
    return sessions.filter((session) => {
      if (sessionStatusFilter && session.status !== sessionStatusFilter) return false;
      if (!needle) return true;
      return (
        (session.subject?.name ?? '').toLowerCase().includes(needle) ||
        (session.class?.name ?? '').toLowerCase().includes(needle) ||
        (session.section?.name ?? '').toLowerCase().includes(needle) ||
        (session.room?.name ?? '').toLowerCase().includes(needle) ||
        `${session.invigilator?.firstName ?? ''} ${session.invigilator?.lastName ?? ''}`
          .toLowerCase()
          .includes(needle)
      );
    });
  }, [sessions, sessionSearch, sessionStatusFilter]);

  const pagedSessions = useMemo(
    () => filteredSessions.slice((sessionPage - 1) * PAGE_SIZE, sessionPage * PAGE_SIZE),
    [filteredSessions, sessionPage],
  );

  useEffect(() => {
    setPeriodPage(1);
  }, [periodSearch, periodYearFilter, periodStatusFilter]);

  useEffect(() => {
    setSessionPage(1);
  }, [sessionSearch, sessionStatusFilter, selectedPeriodId]);

  const publishedPeriods = periods.filter((period) => period.isPublished).length;
  const scheduledSessions = sessions.filter((session) => session.status !== 'CANCELLED').length;

  async function togglePublish(period: ExamPeriod) {
    setBusyId(period.id);
    try {
      await apiFetch(`/results/exam-periods/${period.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublished: !period.isPublished }),
      });
      showFeedback(
        'SUCCESS',
        period.isPublished
          ? `"${period.name}" is no longer visible to students.`
          : `"${period.name}" is now visible to students.`,
      );
      await loadPeriods();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Examinations"
        title="Examinations & sessions"
        description="Create examination periods, schedule each subject sitting, and control when the timetable becomes visible to students."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadPeriods()}
              disabled={loadingPeriods}
              leftIcon={<RefreshCw className={`h-4 w-4 ${loadingPeriods ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setPeriodModal({ open: true, period: null })}
            >
              New period
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-overline">Periods</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{periods.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">Recorded in this school</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Published</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{publishedPeriods}</p>
          <p className="mt-1 text-xs text-muted-foreground">Visible to students</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Sessions</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{scheduledSessions}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {selectedPeriod ? `In ${selectedPeriod.name}` : 'Select a period'}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Academic years</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{years.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">Available for periods</p>
        </Card>
      </div>

      <Tabs
        tabs={[
          { id: 'periods', label: 'Examination periods' },
          { id: 'schedule', label: 'Schedule & sessions' },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      >
        <TabsContent value="periods">
          <div className="space-y-4">
            <FilterBar
              activeCount={
                (periodSearch ? 1 : 0) + (periodYearFilter ? 1 : 0) + (periodStatusFilter ? 1 : 0)
              }
              onReset={() => {
                setPeriodSearch('');
                setPeriodYearFilter('');
                setPeriodStatusFilter('');
              }}
            >
              <div className="w-full sm:w-72">
                <SearchField
                  value={periodSearch}
                  onValueChange={setPeriodSearch}
                  placeholder="Search name, code or year…"
                  aria-label="Search examination periods"
                />
              </div>
              <div className="w-full sm:w-56">
                <Select
                  label="Academic year"
                  value={periodYearFilter}
                  onChange={(event) => setPeriodYearFilter(event.target.value)}
                  options={[
                    { value: '', label: 'All academic years' },
                    ...years.map((year) => ({ value: year.id, label: year.name })),
                  ]}
                />
              </div>
              <div className="w-full sm:w-48">
                <Select
                  label="Status"
                  value={periodStatusFilter}
                  onChange={(event) => setPeriodStatusFilter(event.target.value)}
                  options={[
                    { value: '', label: 'All statuses' },
                    ...statusOptions(PERIOD_STATUSES),
                  ]}
                />
              </div>
            </FilterBar>

            {loadingPeriods ? (
              <Card className="p-4 sm:p-6">
                <SkeletonTable rows={6} />
              </Card>
            ) : periodsError ? (
              <Card className="p-4 sm:p-6">
                <ErrorState
                  title="Examination periods could not be loaded"
                  description={periodsError}
                  action={
                    <Button variant="outline" size="sm" onClick={() => void loadPeriods()}>
                      Try again
                    </Button>
                  }
                />
              </Card>
            ) : filteredPeriods.length === 0 ? (
              <Card className="p-4 sm:p-6">
                <EmptyState
                  icon={<ClipboardList className="h-6 w-6" />}
                  title={
                    periods.length === 0 ? 'No examination periods yet' : 'No matching periods'
                  }
                  description={
                    periods.length === 0
                      ? 'Create an examination period for an academic year and term, then schedule each subject sitting inside it.'
                      : 'Clear the filters or try a different search.'
                  }
                  actionButton={
                    periods.length === 0 ? (
                      <Button
                        leftIcon={<Plus className="h-4 w-4" />}
                        onClick={() => setPeriodModal({ open: true, period: null })}
                      >
                        New period
                      </Button>
                    ) : undefined
                  }
                />
              </Card>
            ) : (
              <>
                <Card className="overflow-hidden">
                  <TableContainer className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Period</TableHead>
                          <TableHead>Academic year</TableHead>
                          <TableHead>Term</TableHead>
                          <TableHead>Window</TableHead>
                          <TableHead align="right">Sessions</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Students</TableHead>
                          <TableHead align="right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedPeriods.map((period) => (
                          <TableRow key={period.id}>
                            <TableCell className="font-medium text-foreground">
                              {period.name}
                              <span className="block font-mono text-xs text-muted-foreground">
                                {period.code}
                              </span>
                            </TableCell>
                            <TableCell>{period.academicYear?.name ?? NOT_PROVIDED}</TableCell>
                            <TableCell>{period.term?.name ?? 'Whole year'}</TableCell>
                            <TableCell className="whitespace-nowrap text-muted-foreground">
                              {formatDate(period.startDate)} - {formatDate(period.endDate)}
                            </TableCell>
                            <TableCell align="right">{period._count?.sessions ?? 0}</TableCell>
                            <TableCell>
                              <StatusBadge status={period.status} />
                            </TableCell>
                            <TableCell>
                              <StatusBadge
                                status={period.isPublished ? 'PUBLISHED' : 'DRAFT'}
                                label={period.isPublished ? 'Visible' : 'Hidden'}
                              />
                            </TableCell>
                            <TableCell align="right">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <Button
                                  variant="outline"
                                  size="xs"
                                  onClick={() => {
                                    setSelectedPeriodId(period.id);
                                    setActiveTab('schedule');
                                  }}
                                >
                                  Schedule
                                </Button>
                                <Button
                                  variant="outline"
                                  size="xs"
                                  leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                                  onClick={() => setPeriodModal({ open: true, period })}
                                >
                                  Edit
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  isLoading={busyId === period.id}
                                  disabled={
                                    !period.isPublished &&
                                    !PUBLISHABLE_PERIOD_STATUSES.includes(period.status)
                                  }
                                  tooltip={
                                    !period.isPublished &&
                                    !PUBLISHABLE_PERIOD_STATUSES.includes(period.status)
                                      ? `Set the status to scheduled, active or completed before publishing "${period.name}".`
                                      : undefined
                                  }
                                  leftIcon={
                                    period.isPublished ? (
                                      <EyeOff className="h-3.5 w-3.5" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5" />
                                    )
                                  }
                                  onClick={() => void togglePublish(period)}
                                >
                                  {period.isPublished ? 'Hide' : 'Publish'}
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Card>
                <Pagination
                  page={periodPage}
                  pageSize={PAGE_SIZE}
                  total={filteredPeriods.length}
                  onPageChange={setPeriodPage}
                />
              </>
            )}
          </div>
        </TabsContent>

        <TabsContent value="schedule">
          <div className="space-y-4">
            {periods.length === 0 && !loadingPeriods ? (
              <Card className="p-4 sm:p-6">
                <EmptyState
                  icon={<Calendar className="h-6 w-6" />}
                  title="No examination period to schedule"
                  description="Create an examination period first - every scheduled sitting must belong to one."
                  actionButton={
                    <Button
                      leftIcon={<Plus className="h-4 w-4" />}
                      onClick={() => setPeriodModal({ open: true, period: null })}
                    >
                      New period
                    </Button>
                  }
                />
              </Card>
            ) : (
              <>
                <FilterBar
                  activeCount={
                    (sessionSearch ? 1 : 0) + (sessionStatusFilter ? 1 : 0) + (selectedPeriodId ? 1 : 0)
                  }
                  onReset={() => {
                    setSessionSearch('');
                    setSessionStatusFilter('');
                    setSelectedPeriodId('');
                  }}
                >
                  <div className="w-full sm:w-72">
                    <Select
                      label="Examination period"
                      value={selectedPeriodId}
                      placeholder="Select a period"
                      onChange={(event) => setSelectedPeriodId(event.target.value)}
                      options={periods.map((period) => ({
                        value: period.id,
                        label: period.name,
                        description: `${period.code} · ${formatDate(period.startDate)} - ${formatDate(
                          period.endDate,
                        )}`,
                      }))}
                    />
                  </div>
                  <div className="w-full sm:w-64">
                    <SearchField
                      value={sessionSearch}
                      onValueChange={setSessionSearch}
                      placeholder="Search subject, class, room…"
                      aria-label="Search examination sessions"
                    />
                  </div>
                  <div className="w-full sm:w-48">
                    <Select
                      label="Status"
                      value={sessionStatusFilter}
                      onChange={(event) => setSessionStatusFilter(event.target.value)}
                      options={[
                        { value: '', label: 'All statuses' },
                        ...statusOptions(SESSION_STATUSES),
                      ]}
                    />
                  </div>
                </FilterBar>

                {selectedPeriod && !selectedPeriod.isPublished && (
                  <Alert type="info" title="Not yet visible to students">
                    {selectedPeriod.name} is hidden from the student portal. Publish the period on
                    the &ldquo;Examination periods&rdquo; tab once the schedule is final.
                  </Alert>
                )}

                {loadingSessions ? (
                  <Card className="p-4 sm:p-6">
                    <SkeletonTable rows={5} />
                  </Card>
                ) : sessionsError ? (
                  <Card className="p-4 sm:p-6">
                    <ErrorState
                      title="The schedule could not be loaded"
                      description={sessionsError}
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void loadSessions(selectedPeriodId)}
                        >
                          Try again
                        </Button>
                      }
                    />
                  </Card>
                ) : filteredSessions.length === 0 ? (
                  <Card className="p-4 sm:p-6">
                    <EmptyState
                      icon={<Users className="h-6 w-6" />}
                      title={
                        sessions.length === 0 ? 'No sittings scheduled' : 'No matching sittings'
                      }
                      description={
                        sessions.length === 0
                          ? 'Schedule each subject sitting for a class inside this examination period.'
                          : 'Clear the filters or try a different search.'
                      }
                      actionButton={
                        sessions.length === 0 && selectedPeriodId ? (
                          <Button
                            leftIcon={<CalendarPlus className="h-4 w-4" />}
                            onClick={() => setSessionModal({ open: true, session: null })}
                          >
                            Schedule sitting
                          </Button>
                        ) : undefined
                      }
                    />
                  </Card>
                ) : (
                  <>
                    <Card className="overflow-hidden">
                      <TableContainer className="rounded-none border-0">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Date</TableHead>
                              <TableHead>Time</TableHead>
                              <TableHead>Class</TableHead>
                              <TableHead>Subject</TableHead>
                              <TableHead>Room</TableHead>
                              <TableHead>Invigilator</TableHead>
                              <TableHead>Status</TableHead>
                              <TableHead align="right">Actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {pagedSessions.length === 0 ? (
                              <TableEmptyRow colSpan={8}>
                                <EmptyState
                                  icon={<ClipboardList className="h-6 w-6" />}
                                  title="No sittings on this page"
                                  description="Go back to an earlier page or clear the filters."
                                />
                              </TableEmptyRow>
                            ) : (
                              pagedSessions.map((session) => (
                                <TableRow key={session.id}>
                                  <TableCell className="whitespace-nowrap">
                                    {formatDate(session.date)}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap text-muted-foreground">
                                    {session.startTime} - {session.endTime}
                                  </TableCell>
                                  <TableCell>
                                    {session.class?.name ?? NOT_PROVIDED}
                                    {session.section?.name ? (
                                      <span className="block text-xs text-muted-foreground">
                                        {session.section.name}
                                      </span>
                                    ) : null}
                                  </TableCell>
                                  <TableCell className="font-medium text-foreground">
                                    {session.subject?.name ?? NOT_PROVIDED}
                                    {session.subject?.code ? (
                                      <span className="block font-mono text-xs text-muted-foreground">
                                        {session.subject.code}
                                      </span>
                                    ) : null}
                                  </TableCell>
                                  <TableCell className="text-muted-foreground">
                                    {session.room?.name ?? NOT_PROVIDED}
                                  </TableCell>
                                  <TableCell className="text-muted-foreground">
                                    {session.invigilator
                                      ? `${session.invigilator.firstName} ${session.invigilator.lastName}`
                                      : NOT_PROVIDED}
                                  </TableCell>
                                  <TableCell>
                                    <StatusBadge status={session.status} />
                                  </TableCell>
                                  <TableCell align="right">
                                    <Button
                                      variant="outline"
                                      size="xs"
                                      leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                                      onClick={() =>
                                        setSessionModal({ open: true, session })
                                      }
                                    >
                                      Edit
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    </Card>
                    <Pagination
                      page={sessionPage}
                      pageSize={PAGE_SIZE}
                      total={filteredSessions.length}
                      onPageChange={setSessionPage}
                    />
                  </>
                )}

                {selectedPeriodId && !loadingSessions && !sessionsError && sessions.length > 0 && (
                  <div className="flex justify-end">
                    <Button
                      leftIcon={<CalendarPlus className="h-4 w-4" />}
                      onClick={() => setSessionModal({ open: true, session: null })}
                    >
                      Schedule sitting
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {periodModal.open && (
        <PeriodFormModal
          period={periodModal.period}
          years={years}
          onClose={() => setPeriodModal({ open: false, period: null })}
          onSaved={() => {
            setPeriodModal({ open: false, period: null });
            void loadPeriods();
          }}
        />
      )}

      {sessionModal.open && selectedPeriod && (
        <SessionFormModal
          period={selectedPeriod}
          session={sessionModal.session}
          onClose={() => setSessionModal({ open: false, session: null })}
          onSaved={() => {
            setSessionModal({ open: false, session: null });
            void loadSessions(selectedPeriod.id);
          }}
        />
      )}
    </div>
  );
}

function PeriodFormModal({
  period,
  years,
  onClose,
  onSaved,
}: {
  period: ExamPeriod | null;
  years: AcademicYear[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [terms, setTerms] = useState<Term[]>([]);
  const [loadingTerms, setLoadingTerms] = useState(false);
  const [form, setForm] = useState({
    name: period?.name ?? '',
    code: period?.code ?? '',
    academicYearId: period?.academicYearId ?? '',
    termId: period?.termId ?? '',
    startDate: toDateInput(period?.startDate),
    endDate: toDateInput(period?.endDate),
    description: period?.description ?? '',
    status: period?.status ?? 'DRAFT',
    isPublished: period?.isPublished ?? false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Default to the current academic year when creating.
  useEffect(() => {
    if (period || form.academicYearId || years.length === 0) return;
    const current = years.find((year) => year.isCurrent) ?? years[0];
    setForm((previous) => ({ ...previous, academicYearId: current.id }));
  }, [period, years, form.academicYearId]);

  useEffect(() => {
    if (!form.academicYearId) {
      setTerms([]);
      return;
    }
    let cancelled = false;
    setLoadingTerms(true);
    apiFetch(`/academic-terms/by-year/${form.academicYearId}`)
      .then((data) => {
        if (cancelled) return;
        const list: Term[] = Array.isArray(data) ? data : [];
        setTerms(list);
        setForm((previous) =>
          list.some((term) => term.id === previous.termId) ? previous : { ...previous, termId: '' },
        );
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingTerms(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.academicYearId]);

  const selectedYear = years.find((year) => year.id === form.academicYearId) ?? null;
  const selectedTerm = terms.find((term) => term.id === form.termId) ?? null;
  const windowStart = toDateInput(selectedTerm?.startDate ?? selectedYear?.startDate);
  const windowEnd = toDateInput(selectedTerm?.endDate ?? selectedYear?.endDate);
  const publishable = PUBLISHABLE_PERIOD_STATUSES.includes(form.status);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');

    if (!form.name.trim() || !form.code.trim()) {
      setError('Name and code are required.');
      return;
    }
    if (!form.academicYearId) {
      setError('Select the academic year this examination belongs to.');
      return;
    }
    if (!form.startDate || !form.endDate) {
      setError('Both the start and end dates are required.');
      return;
    }
    if (form.endDate < form.startDate) {
      setError('The end date cannot be before the start date.');
      return;
    }
    if (windowStart && form.startDate < windowStart) {
      setError(`The start date must be on or after ${windowStart}.`);
      return;
    }
    if (windowEnd && form.endDate > windowEnd) {
      setError(`The end date must be on or before ${windowEnd}.`);
      return;
    }
    if (form.isPublished && !publishable) {
      setError('A draft or cancelled period cannot be published. Change the status first.');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        code: form.code.trim(),
        academicYearId: form.academicYearId,
        termId: form.termId || null,
        description: form.description.trim() || null,
        startDate: new Date(`${form.startDate}T00:00:00.000Z`).toISOString(),
        endDate: new Date(`${form.endDate}T00:00:00.000Z`).toISOString(),
        status: form.status,
        isPublished: publishable ? form.isPublished : false,
      };
      await apiFetch(period ? `/results/exam-periods/${period.id}` : '/results/exam-periods', {
        method: period ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      showFeedback('SUCCESS', period ? 'Examination period updated.' : 'Examination period created.');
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
      onClose={onClose}
      title={period ? 'Edit examination period' : 'New examination period'}
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="exam-period-form" isLoading={saving}>
            {period ? 'Save changes' : 'Create period'}
          </Button>
        </>
      }
    >
      <form id="exam-period-form" onSubmit={submit} className="space-y-4">
        {error && (
          <Alert type="error" title="This period could not be saved">
            {error}
          </Alert>
        )}

        {years.length === 0 && (
          <Alert type="warning" title="No academic years">
            Create an academic year under Academics before recording an examination period.
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Period name"
            required
            placeholder="End of term examination"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Code"
            required
            placeholder="EOT-2026"
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Select
            label="Academic year"
            required
            value={form.academicYearId}
            placeholder={years.length ? 'Select academic year' : 'No academic years'}
            disabled={years.length === 0}
            onChange={(event) =>
              setForm({ ...form, academicYearId: event.target.value, termId: '' })
            }
            options={years.map((year) => ({
              value: year.id,
              label: year.name,
              description: year.isCurrent ? 'Current year' : undefined,
            }))}
          />
          <Select
            label="Term"
            value={form.termId}
            loading={loadingTerms}
            placeholder={
              !form.academicYearId
                ? 'Select an academic year first'
                : terms.length
                  ? 'Whole academic year'
                  : 'No terms for this year'
            }
            disabled={!form.academicYearId || terms.length === 0}
            onChange={(event) => setForm({ ...form, termId: event.target.value })}
            options={[
              { value: '', label: 'Whole academic year' },
              ...terms.map((term) => ({ value: term.id, label: term.name })),
            ]}
          />
          <DateField
            label="Start date"
            required
            value={form.startDate}
            min={windowStart || undefined}
            max={windowEnd || undefined}
            helperText={
              windowStart ? `Earliest allowed: ${windowStart}` : 'Select an academic year first'
            }
            onChange={(value) => setForm({ ...form, startDate: value })}
          />
          <DateField
            label="End date"
            required
            value={form.endDate}
            min={form.startDate || windowStart || undefined}
            max={windowEnd || undefined}
            helperText={windowEnd ? `Latest allowed: ${windowEnd}` : undefined}
            onChange={(value) => setForm({ ...form, endDate: value })}
          />
          <Select
            label="Status"
            value={form.status}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
            options={statusOptions(PERIOD_STATUSES)}
          />
          <Select
            label="Student visibility"
            value={form.isPublished ? 'PUBLISHED' : 'HIDDEN'}
            disabled={!publishable}
            helperText={
              publishable
                ? 'Published periods appear in the student examinations page.'
                : 'Schedule or activate the period before publishing it.'
            }
            onChange={(event) =>
              setForm({ ...form, isPublished: event.target.value === 'PUBLISHED' })
            }
            options={[
              { value: 'HIDDEN', label: 'Hidden from students' },
              { value: 'PUBLISHED', label: 'Visible to students' },
            ]}
          />
        </div>

        <Textarea
          label="Description"
          rows={3}
          placeholder="Optional notes about this examination period"
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />
      </form>
    </Modal>
  );
}

function SessionFormModal({
  period,
  session,
  onClose,
  onSaved,
}: {
  period: ExamPeriod;
  session: ExamSession | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [classes, setClasses] = useState<NamedRef[]>([]);
  const [sections, setSections] = useState<NamedRef[]>([]);
  const [subjects, setSubjects] = useState<NamedRef[]>([]);
  const [classSubjectIds, setClassSubjectIds] = useState<string[] | null>(null);
  const [rooms, setRooms] = useState<NamedRef[]>([]);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');

  const [form, setForm] = useState({
    classId: session?.classId ?? '',
    sectionId: session?.sectionId ?? '',
    subjectId: session?.subjectId ?? '',
    date: toDateInput(session?.date),
    startTime: session?.startTime ?? '09:00',
    endTime: session?.endTime ?? '11:00',
    roomId: session?.roomId ?? '',
    invigilatorId: session?.invigilatorId ?? '',
    instructions: session?.instructions ?? '',
    status: session?.status ?? 'SCHEDULED',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);
    setOptionsError('');
    try {
      const [classData, subjectData, roomData, teacherData] = await Promise.all([
        apiFetch('/classes'),
        apiFetch('/subjects'),
        apiFetch('/timetable/rooms').catch(() => []),
        apiFetch('/teachers?limit=200').catch(() => ({ items: [] })),
      ]);
      setClasses(Array.isArray(classData) ? classData : []);
      setSubjects(
        (Array.isArray(subjectData) ? subjectData : []).filter(
          (subject: any) => subject.isActive !== false,
        ),
      );
      setRooms(Array.isArray(roomData) ? roomData : []);
      const teacherItems = Array.isArray((teacherData as any)?.items)
        ? (teacherData as any).items
        : Array.isArray(teacherData)
          ? (teacherData as any)
          : [];
      setTeachers(teacherItems.filter((teacher: TeacherOption) => Boolean(teacher.userId)));
    } catch (err) {
      setOptionsError(ApiError.getStandardErrorMessage(err));
    } finally {
      setOptionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    if (!form.classId) {
      setSections([]);
      setClassSubjectIds(null);
      return;
    }
    let cancelled = false;
    Promise.all([
      apiFetch(`/sections/by-class/${form.classId}`).catch(() => []),
      apiFetch(`/class-subjects/by-class/${form.classId}`).catch(() => null),
    ]).then(([sectionData, assignmentData]) => {
      if (cancelled) return;
      setSections(
        (Array.isArray(sectionData) ? sectionData : []).filter(
          (section: any) => section.isActive !== false,
        ),
      );
      // A null result means the class-subject list is unavailable to this role;
      // fall back to every active subject and let the API enforce the rule.
      setClassSubjectIds(
        Array.isArray(assignmentData)
          ? assignmentData.map((assignment: any) => assignment.subjectId)
          : null,
      );
      setForm((previous) => {
        const stillValid =
          !previous.subjectId ||
          !Array.isArray(assignmentData) ||
          assignmentData.some((assignment: any) => assignment.subjectId === previous.subjectId);
        return stillValid ? previous : { ...previous, subjectId: '' };
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.classId]);

  const availableSubjects =
    classSubjectIds && classSubjectIds.length
      ? subjects.filter((subject) => classSubjectIds!.includes(subject.id))
      : subjects;

  const periodStart = toDateInput(period.startDate);
  const periodEnd = toDateInput(period.endDate);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');

    if (!form.classId || !form.subjectId) {
      setError('Select the class and the subject being examined.');
      return;
    }
    if (!form.date) {
      setError('Select the examination date.');
      return;
    }
    if (periodStart && form.date < periodStart) {
      setError(`The date must be on or after ${periodStart}.`);
      return;
    }
    if (periodEnd && form.date > periodEnd) {
      setError(`The date must be on or before ${periodEnd}.`);
      return;
    }
    if (!form.startTime || !form.endTime) {
      setError('Both the start and end times are required.');
      return;
    }
    if (form.endTime <= form.startTime) {
      setError('The end time must be after the start time.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        classId: form.classId,
        sectionId: form.sectionId || null,
        subjectId: form.subjectId,
        date: new Date(`${form.date}T00:00:00.000Z`).toISOString(),
        startTime: form.startTime,
        endTime: form.endTime,
        roomId: form.roomId || null,
        invigilatorId: form.invigilatorId || null,
        instructions: form.instructions.trim() || null,
        status: form.status,
      };
      await apiFetch(
        session
          ? `/results/exam-sessions/${session.id}`
          : `/results/exam-periods/${period.id}/sessions`,
        {
          method: session ? 'PATCH' : 'POST',
          body: JSON.stringify(payload),
        },
      );
      showFeedback('SUCCESS', session ? 'Sitting updated.' : 'Sitting scheduled.');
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
      onClose={onClose}
      title={session ? 'Edit sitting' : 'Schedule sitting'}
      description={`${period.name} · ${formatDate(period.startDate)} - ${formatDate(period.endDate)}`}
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="exam-session-form"
            isLoading={saving}
            disabled={optionsLoading || Boolean(optionsError)}
          >
            {session ? 'Save changes' : 'Schedule sitting'}
          </Button>
        </>
      }
    >
      {optionsLoading ? (
        <div className="space-y-3">
          <SkeletonTable rows={4} />
        </div>
      ) : optionsError ? (
        <ErrorState
          title="The scheduling options could not be loaded"
          description={optionsError}
          action={
            <Button variant="outline" size="sm" onClick={() => void loadOptions()}>
              Try again
            </Button>
          }
        />
      ) : (
        <form id="exam-session-form" onSubmit={submit} className="space-y-4">
          {error && (
            <Alert type="error" title="This sitting could not be saved">
              {error}
            </Alert>
          )}

          {classes.length === 0 && (
            <Alert type="warning" title="No classes">
              Create a class under Academics before scheduling an examination.
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Class"
              required
              value={form.classId}
              placeholder={classes.length ? 'Select class' : 'No classes'}
              disabled={classes.length === 0}
              onChange={(event) =>
                setForm({ ...form, classId: event.target.value, sectionId: '', subjectId: '' })
              }
              options={classes.map((clazz) => ({
                value: clazz.id,
                label: clazz.name,
                description: clazz.code,
              }))}
            />
            <Select
              label="Section"
              value={form.sectionId}
              placeholder={
                !form.classId
                  ? 'Select a class first'
                  : sections.length
                    ? 'All sections'
                    : 'No sections for this class'
              }
              disabled={!form.classId || sections.length === 0}
              onChange={(event) => setForm({ ...form, sectionId: event.target.value })}
              options={[
                { value: '', label: 'All sections' },
                ...sections.map((section) => ({ value: section.id, label: section.name })),
              ]}
            />
            <Select
              label="Subject"
              required
              value={form.subjectId}
              placeholder={
                !form.classId
                  ? 'Select a class first'
                  : availableSubjects.length
                    ? 'Select subject'
                    : 'No subjects for this class'
              }
              disabled={!form.classId || availableSubjects.length === 0}
              helperText={
                form.classId && classSubjectIds && classSubjectIds.length === 0
                  ? 'This class has no assigned subjects yet - showing every active subject.'
                  : undefined
              }
              onChange={(event) => setForm({ ...form, subjectId: event.target.value })}
              options={availableSubjects.map((subject) => ({
                value: subject.id,
                label: subject.name,
                description: subject.code,
              }))}
            />
            <Select
              label="Status"
              value={form.status}
              onChange={(event) => setForm({ ...form, status: event.target.value })}
              options={statusOptions(SESSION_STATUSES)}
            />
            <DateField
              label="Date"
              required
              value={form.date}
              min={periodStart || undefined}
              max={periodEnd || undefined}
              onChange={(value) => setForm({ ...form, date: value })}
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Start time"
                type="time"
                required
                value={form.startTime}
                onChange={(event) => setForm({ ...form, startTime: event.target.value })}
              />
              <Input
                label="End time"
                type="time"
                required
                value={form.endTime}
                onChange={(event) => setForm({ ...form, endTime: event.target.value })}
              />
            </div>
            <Select
              label="Room"
              value={form.roomId}
              placeholder={rooms.length ? 'No room assigned' : 'No rooms available'}
              disabled={rooms.length === 0}
              onChange={(event) => setForm({ ...form, roomId: event.target.value })}
              options={[
                { value: '', label: 'No room assigned' },
                ...rooms.map((room) => ({
                  value: room.id,
                  label: room.name,
                  description: room.code,
                })),
              ]}
            />
            <Select
              label="Invigilator"
              value={form.invigilatorId}
              placeholder={teachers.length ? 'No invigilator assigned' : 'No teachers available'}
              disabled={teachers.length === 0}
              onChange={(event) => setForm({ ...form, invigilatorId: event.target.value })}
              options={[
                { value: '', label: 'No invigilator assigned' },
                ...teachers.map((teacher) => ({
                  value: teacher.userId as string,
                  label: `${teacher.firstName} ${teacher.lastName}`,
                })),
              ]}
            />
          </div>

          <Textarea
            label="Instructions to candidates"
            rows={3}
            placeholder="Reporting time, materials allowed, seating rules…"
            helperText="Shown on the student examinations page for this sitting."
            value={form.instructions}
            onChange={(event) => setForm({ ...form, instructions: event.target.value })}
          />
        </form>
      )}
    </Modal>
  );
}
