'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/input';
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
import { BarChart3, ClipboardCopy, ExternalLink, RefreshCw, Send, Users } from 'lucide-react';

const PAGE_SIZE = 10;
const SHARE_PAGE_SIZE = 5;

interface NamedRef {
  id: string;
  name: string;
}

interface OverviewStudent {
  id: string;
  studentId: string;
  name: string;
  studentNumber: string | null;
  classId: string;
  className: string;
  sectionId: string | null;
  sectionName: string | null;
  averagePercentage: number;
  position: number | null;
  totalStudents: number | null;
  remark: string | null;
  attendanceRate: number;
  attendance: { total?: number } | null;
  subjectCount: number;
}

interface Overview {
  academicYear: { id: string; name: string };
  term: { id: string; name: string } | null;
  access: {
    restricted: boolean;
    assignedClassIds: string[];
    message?: string;
  };
  generatedAt: string;
  summary: {
    studentCount: number;
    classAverage: number;
    attendanceRate: number;
    topPerformers: number;
    needsSupport: number;
  };
  classes: Array<{
    classId: string;
    className: string;
    sectionId: string | null;
    sectionName: string | null;
    studentCount: number;
    averagePercentage: number;
    attendanceRate: number;
  }>;
  subjects: Array<{
    subjectId: string;
    subject: string;
    averagePercentage: number;
    passRate: number;
    entries: number;
  }>;
  students: OverviewStudent[];
}

interface StudentDetail {
  student: {
    id: string;
    name: string;
    studentNumber: string | null;
    admissionNumber: string | null;
    status: string;
    className: string | null;
    sectionName: string | null;
    academicYear: string | null;
    term: string | null;
  };
  history: Array<{
    academicYearId: string;
    academicYear: string;
    termId: string | null;
    termName: string;
    className: string | null;
    sectionName: string | null;
    overall: {
      averagePercentage: number;
      position: number | null;
      totalStudents: number | null;
      remark: string | null;
    } | null;
    subjects: Array<{ subjectId: string; subject: string; percentage: number; grade: string; remark: string | null }>;
  }>;
  attendance: {
    total: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    leftEarly: number;
    authorizedAbsence: number;
    attendanceRate: number;
  };
  assessments: Array<{
    id: string;
    assessment: string;
    subject: string;
    percentage: number;
    recordedAt: string;
  }>;
  assessmentSummary: {
    count: number;
    averagePercentage: number;
  };
}

interface ShareRecord {
  id: string;
  studentName: string | null;
  period: string;
  title: string;
  fromDate: string | null;
  toDate: string | null;
  status: string;
  expiresAt: string;
  viewCount: number;
  publicUrl: string | null;
  pdfUrl?: string | null;
  delivery?: {
    sent?: boolean;
    status?: string;
    recipients?: number;
    error?: string;
    message?: string;
  } | null;
  createdAt: string;
}

interface ShareResult {
  share: ShareRecord;
  delivery: { sent: boolean; status: string; message?: string; error?: string; recipients?: number };
  publicUrl: string;
}

interface ScheduleConfig {
  enabled: boolean;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'TERM';
  channels: string[];
  expiresInDays: number;
  classIds: string[];
  lastRunAt: string | null;
}

const FREQUENCIES = [
  { value: 'DAILY', label: 'Daily' },
  { value: 'WEEKLY', label: 'Weekly' },
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'TERM', label: 'Per term' },
];

const PERIODS = [
  { value: 'DAILY', label: 'Daily' },
  { value: 'WEEKLY', label: 'Weekly' },
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'TERM', label: 'Whole term' },
];

const EXPIRY_OPTIONS = [1, 3, 7, 14, 30, 90];

function formatDateTime(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

export default function ResultsPerformancePage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canShare = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR', 'ADMIN'].includes(role));
  const canManageSchedule = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN'].includes(role));

  const [years, setYears] = useState<NamedRef[]>([]);
  const [terms, setTerms] = useState<NamedRef[]>([]);
  const [classes, setClasses] = useState<NamedRef[]>([]);
  const [sections, setSections] = useState<NamedRef[]>([]);
  const [academicYearId, setAcademicYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [detail, setDetail] = useState<StudentDetail | null>(null);
  const [detailStudentId, setDetailStudentId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [sharePeriod, setSharePeriod] = useState('WEEKLY');
  const [shareChannels, setShareChannels] = useState<string[]>(['EMAIL']);
  const [shareExpiry, setShareExpiry] = useState(14);
  const [sharing, setSharing] = useState(false);
  const [shareResult, setShareResult] = useState<ShareResult | null>(null);
  const [shareError, setShareError] = useState('');

  const [shares, setShares] = useState<ShareRecord[]>([]);
  const [sharesLoading, setSharesLoading] = useState(false);
  const [sharesError, setSharesError] = useState('');
  const [sharePage, setSharePage] = useState(1);
  const [revokeTarget, setRevokeTarget] = useState<ShareRecord | null>(null);
  const [revoking, setRevoking] = useState(false);

  const [schedule, setSchedule] = useState<ScheduleConfig | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleError, setScheduleError] = useState('');

  useEffect(() => {
    if (!activeSchoolId) return;
    let cancelled = false;
    Promise.all([apiFetch('/academic-years'), apiFetch('/classes')])
      .then(([yearData, classData]: any[]) => {
        if (cancelled) return;
        const yearList: any[] = Array.isArray(yearData) ? yearData : [];
        setYears(yearList.map((year) => ({ id: year.id, name: year.name })));
        setClasses(
          (Array.isArray(classData) ? classData : []).map((item: any) => ({ id: item.id, name: item.name })),
        );
        const preferred = yearList.find((year) => year.isCurrent) || yearList[0];
        if (preferred) setAcademicYearId((current) => current || preferred.id);
      })
      .catch((err) => {
        if (!cancelled) setError(ApiError.getStandardErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId]);

  useEffect(() => {
    if (!activeSchoolId || !academicYearId) {
      setTerms([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/academic-terms/by-year/${academicYearId}`)
      .then((data: any) => {
        if (cancelled) return;
        setTerms((Array.isArray(data) ? data : []).map((term: any) => ({ id: term.id, name: term.name })));
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, academicYearId]);

  useEffect(() => {
    if (!activeSchoolId || !classId) {
      setSections([]);
      setSectionId('');
      return;
    }
    let cancelled = false;
    apiFetch(`/sections/by-class/${classId}`)
      .then((data: any) => {
        if (cancelled) return;
        setSections(
          (Array.isArray(data) ? data : []).map((section: any) => ({ id: section.id, name: section.name })),
        );
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, classId]);

  const loadOverview = useCallback(async () => {
    if (!academicYearId) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ academicYearId });
      if (termId) params.set('termId', termId);
      if (classId) params.set('classId', classId);
      if (sectionId) params.set('sectionId', sectionId);
      const data = await apiFetch(`/results/performance/overview?${params.toString()}`);
      setOverview(data as Overview);
    } catch (err) {
      setOverview(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [academicYearId, termId, classId, sectionId]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadOverview();
  }, [activeSchoolId, loadOverview]);

  const loadShares = useCallback(async () => {
    if (!canShare) return;
    setSharesLoading(true);
    setSharesError('');
    try {
      const data = await apiFetch('/results/performance/shares');
      setShares(Array.isArray(data) ? data : []);
    } catch (err) {
      setShares([]);
      setSharesError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSharesLoading(false);
    }
  }, [canShare]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadShares();
  }, [activeSchoolId, loadShares]);

  const loadSchedule = useCallback(async () => {
    if (!canManageSchedule) return;
    setScheduleLoading(true);
    setScheduleError('');
    try {
      const data = await apiFetch('/results/performance/report-schedule');
      setSchedule(data as ScheduleConfig);
    } catch (err) {
      setSchedule(null);
      setScheduleError(ApiError.getStandardErrorMessage(err));
    } finally {
      setScheduleLoading(false);
    }
  }, [canManageSchedule]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadSchedule();
  }, [activeSchoolId, loadSchedule]);

  useEffect(() => {
    setPage(1);
  }, [academicYearId, termId, classId, sectionId, search]);

  const visibleStudents = useMemo(() => {
    const list = overview?.students ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter((student) =>
      [student.name, student.studentNumber, student.className, student.sectionName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [overview, search]);

  const pagedStudents = useMemo(
    () => visibleStudents.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visibleStudents, page],
  );

  const pagedShares = useMemo(
    () => shares.slice((sharePage - 1) * SHARE_PAGE_SIZE, sharePage * SHARE_PAGE_SIZE),
    [shares, sharePage],
  );

  async function openStudent(studentId: string) {
    setDetailStudentId(studentId);
    setDetail(null);
    setDetailError('');
    setShareResult(null);
    setShareError('');
    setDetailLoading(true);
    try {
      const params = new URLSearchParams();
      if (academicYearId) params.set('academicYearId', academicYearId);
      if (termId) params.set('termId', termId);
      const data = await apiFetch(`/results/performance/students/${studentId}?${params.toString()}`);
      setDetail(data as StudentDetail);
      setSharePeriod(termId ? 'TERM' : 'WEEKLY');
    } catch (err) {
      setDetailError(ApiError.getStandardErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeStudent() {
    if (sharing) return;
    setDetailStudentId(null);
    setDetail(null);
    setDetailError('');
    setShareResult(null);
    setShareError('');
  }

  function toggleChannel(channel: string) {
    setShareChannels((previous) =>
      previous.includes(channel) ? previous.filter((item) => item !== channel) : [...previous, channel],
    );
  }

  async function createShare() {
    if (!detailStudentId) return;
    setSharing(true);
    setShareError('');
    setShareResult(null);
    try {
      const result = (await apiFetch('/results/performance/shares', {
        method: 'POST',
        body: JSON.stringify({
          studentId: detailStudentId,
          academicYearId: academicYearId || undefined,
          termId: termId || undefined,
          period: sharePeriod,
          channels: shareChannels,
          expiresInDays: shareExpiry,
        }),
      })) as ShareResult;
      setShareResult(result);
      showFeedback('SUCCESS', result.delivery?.sent ? 'Performance report sent to guardians.' : 'Private report link created.');
      await loadShares();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setShareError(message);
      showFeedback('ERROR', message);
    } finally {
      setSharing(false);
    }
  }

  async function revokeShare() {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await apiFetch(`/results/performance/shares/${revokeTarget.id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Shared report link revoked.');
      setRevokeTarget(null);
      await loadShares();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setRevoking(false);
    }
  }

  async function copyLink(url?: string | null) {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showFeedback('SUCCESS', 'Link copied to the clipboard.');
    } catch {
      showFeedback('ERROR', 'The link could not be copied automatically. Open it and copy it from the address bar.');
    }
  }

  async function saveSchedule() {
    if (!schedule) return;
    setScheduleSaving(true);
    setScheduleError('');
    try {
      const data = (await apiFetch('/results/performance/report-schedule', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: schedule.enabled,
          frequency: schedule.frequency,
          channels: schedule.channels,
          expiresInDays: schedule.expiresInDays,
          classIds: schedule.classIds,
        }),
      })) as ScheduleConfig;
      setSchedule(data);
      showFeedback('SUCCESS', 'Automated guardian report schedule saved.');
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setScheduleError(message);
      showFeedback('ERROR', message);
    } finally {
      setScheduleSaving(false);
    }
  }

  function toggleScheduleChannel(channel: string) {
    setSchedule((previous) =>
      previous
        ? {
            ...previous,
            channels: previous.channels.includes(channel)
              ? previous.channels.filter((item) => item !== channel)
              : [...previous.channels, channel],
          }
        : previous,
    );
  }

  function toggleScheduleClass(id: string) {
    setSchedule((previous) =>
      previous
        ? {
            ...previous,
            classIds: previous.classIds.includes(id)
              ? previous.classIds.filter((item) => item !== id)
              : [...previous.classIds, id],
          }
        : previous,
    );
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Performance reports"
        description="Whole-student performance across published results, assessments and attendance, with private report links for guardians."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadOverview()}
            isLoading={loading}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Refresh
          </Button>
        }
      />

      <Card className="p-4 sm:p-5">
        <FilterBar
          activeCount={[termId, classId, sectionId, search.trim()].filter(Boolean).length}
          onReset={() => {
            setTermId('');
            setClassId('');
            setSectionId('');
            setSearch('');
          }}
        >
          <div className="w-full sm:w-52">
            <Select
              label="Academic year"
              value={academicYearId}
              onChange={(event) => {
                setAcademicYearId(event.target.value);
                setTermId('');
              }}
              options={years.map((year) => ({ value: year.id, label: year.name }))}
              placeholder="Select a year"
            />
          </div>
          <div className="w-full sm:w-52">
            <Select
              label="Term"
              value={termId}
              onChange={(event) => setTermId(event.target.value)}
              options={[{ value: '', label: 'Current term' }, ...terms.map((term) => ({ value: term.id, label: term.name }))]}
            />
          </div>
          <div className="w-full sm:w-52">
            <Select
              label="Class"
              value={classId}
              onChange={(event) => {
                setClassId(event.target.value);
                setSectionId('');
              }}
              options={[{ value: '', label: 'All classes' }, ...classes.map((item) => ({ value: item.id, label: item.name }))]}
            />
          </div>
          <div className="w-full sm:w-52">
            <Select
              label="Section"
              value={sectionId}
              onChange={(event) => setSectionId(event.target.value)}
              options={[{ value: '', label: 'All sections' }, ...sections.map((section) => ({ value: section.id, label: section.name }))]}
              disabled={!classId}
            />
          </div>
          <div className="w-full sm:w-64">
            <SearchField value={search} onValueChange={setSearch} placeholder="Search students" />
          </div>
        </FilterBar>
      </Card>

      {overview?.access?.restricted ? (
        <Alert type="warning" compact>
          Teaching access: you are viewing students in the classes and sections assigned to you.
          {overview.access.message ? ` ${overview.access.message}` : ''}
        </Alert>
      ) : null}

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={6} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Performance could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void loadOverview()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : overview ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Card className="p-4">
              <p className="text-overline">Students</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{overview.summary.studentCount}</p>
              <p className="mt-1 text-xs text-muted-foreground">With published results</p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Class average</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{overview.summary.classAverage}%</p>
              <p className="mt-1 text-xs text-muted-foreground">Across the selected scope</p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Attendance</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{overview.summary.attendanceRate}%</p>
              <p className="mt-1 text-xs text-muted-foreground">Recorded sessions</p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Strong (70%+)</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{overview.summary.topPerformers}</p>
              <p className="mt-1 text-xs text-muted-foreground">Students at 70% or above</p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Needs support</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{overview.summary.needsSupport}</p>
              <p className="mt-1 text-xs text-muted-foreground">Students below 50%</p>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 py-3 sm:px-5">
              <h2 className="text-base font-semibold text-foreground">Students</h2>
              <p className="text-xs text-muted-foreground">
                {overview.academicYear?.name}
                {overview.term ? ` · ${overview.term.name}` : ''} · generated {formatDateTime(overview.generatedAt)}
              </p>
            </div>
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead align="right">Average</TableHead>
                    <TableHead align="right">Position</TableHead>
                    <TableHead align="right">Attendance</TableHead>
                    <TableHead align="right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedStudents.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      <EmptyState
                        icon={<Users className="h-6 w-6" />}
                        title="No published results found"
                        description={
                          overview.access?.message ||
                          'Publish results for this period, or choose another year, term or class.'
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    pagedStudents.map((student) => (
                      <TableRow key={student.id}>
                        <TableCell className="font-medium text-foreground">
                          {student.name}
                          {student.studentNumber ? (
                            <span className="block text-xs text-muted-foreground">{student.studentNumber}</span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {student.className}
                          {student.sectionName ? ` · ${student.sectionName}` : ''}
                        </TableCell>
                        <TableCell align="right">{student.averagePercentage}%</TableCell>
                        <TableCell align="right">
                          {student.position ?? '-'}
                          {student.totalStudents ? ` / ${student.totalStudents}` : ''}
                        </TableCell>
                        <TableCell align="right">
                          {student.attendance?.total ? `${student.attendanceRate}%` : '-'}
                        </TableCell>
                        <TableCell align="right">
                          <Button size="xs" variant="outline" onClick={() => void openStudent(student.studentId)}>
                            {canShare ? 'View & send' : 'View'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            {visibleStudents.length > 0 ? (
              <div className="border-t border-border px-4 py-3">
                <Pagination page={page} pageSize={PAGE_SIZE} total={visibleStudents.length} onPageChange={setPage} />
              </div>
            ) : null}
          </Card>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="overflow-hidden">
              <div className="border-b border-border px-4 py-3 sm:px-5">
                <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <BarChart3 className="h-4 w-4" aria-hidden="true" />
                  Subject performance
                </h2>
              </div>
              {overview.subjects.length === 0 ? (
                <EmptyState
                  title="No published subject results"
                  description="Subject averages appear once results are published for this period."
                />
              ) : (
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Subject</TableHead>
                        <TableHead align="right">Average</TableHead>
                        <TableHead align="right">Pass rate</TableHead>
                        <TableHead align="right">Entries</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {overview.subjects.map((subject) => (
                        <TableRow key={subject.subjectId}>
                          <TableCell className="font-medium text-foreground">{subject.subject}</TableCell>
                          <TableCell align="right">{subject.averagePercentage}%</TableCell>
                          <TableCell align="right">{subject.passRate}%</TableCell>
                          <TableCell align="right">{subject.entries}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Card>

            <Card className="overflow-hidden">
              <div className="border-b border-border px-4 py-3 sm:px-5">
                <h2 className="text-base font-semibold text-foreground">Class overview</h2>
              </div>
              {overview.classes.length === 0 ? (
                <EmptyState title="No classes to summarise" description="Choose a period with published results." />
              ) : (
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Class</TableHead>
                        <TableHead align="right">Students</TableHead>
                        <TableHead align="right">Average</TableHead>
                        <TableHead align="right">Attendance</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {overview.classes.map((klass) => (
                        <TableRow key={`${klass.classId}:${klass.sectionId || 'all'}`}>
                          <TableCell className="font-medium text-foreground">
                            {klass.className}
                            {klass.sectionName ? ` · ${klass.sectionName}` : ''}
                          </TableCell>
                          <TableCell align="right">{klass.studentCount}</TableCell>
                          <TableCell align="right">{klass.averagePercentage}%</TableCell>
                          <TableCell align="right">{klass.attendanceRate}%</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Card>
          </div>
        </>
      ) : null}

      {canShare ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
            <div>
              <h2 className="text-base font-semibold text-foreground">Shared report links</h2>
              <p className="text-xs text-muted-foreground">
                Links expire automatically and can be revoked at any time.
              </p>
            </div>
            <Button
              variant="outline"
              size="xs"
              onClick={() => void loadShares()}
              isLoading={sharesLoading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
          </div>
          {sharesLoading ? (
            <div className="p-4 sm:p-6">
              <SkeletonTable rows={4} />
            </div>
          ) : sharesError ? (
            <div className="p-4 sm:p-6">
              <ErrorState
                title="Shared links could not be loaded"
                description={sharesError}
                action={
                  <Button variant="outline" size="sm" onClick={() => void loadShares()}>
                    Try again
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Report</TableHead>
                      <TableHead>Delivery</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="right">Views</TableHead>
                      <TableHead align="right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pagedShares.length === 0 ? (
                      <TableEmptyRow colSpan={6}>
                        <EmptyState
                          title="No performance reports shared"
                          description="Open a student and create a private report link to share it with their guardians."
                        />
                      </TableEmptyRow>
                    ) : (
                      pagedShares.map((share) => (
                        <TableRow key={share.id}>
                          <TableCell className="font-medium text-foreground">
                            {share.studentName || 'Student'}
                            <span className="block text-xs text-muted-foreground">
                              {formatDateTime(share.createdAt)}
                            </span>
                          </TableCell>
                          <TableCell>
                            {share.title}
                            <span className="block text-xs text-muted-foreground">
                              {share.fromDate || '-'} - {share.toDate || '-'}
                            </span>
                          </TableCell>
                          <TableCell>
                            {share.delivery?.sent ? (
                              <span className="text-sm text-foreground">
                                {share.delivery.status}
                                {share.delivery.recipients ? ` · ${share.delivery.recipients} recipient(s)` : ''}
                              </span>
                            ) : share.delivery?.error ? (
                              <span className="text-sm text-muted-foreground">Failed: {share.delivery.error}</span>
                            ) : (
                              <span className="text-sm text-muted-foreground">Link only</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={share.status} />
                            <span className="mt-1 block text-xs text-muted-foreground">
                              expires {formatDateTime(share.expiresAt)}
                            </span>
                          </TableCell>
                          <TableCell align="right">{share.viewCount}</TableCell>
                          <TableCell align="right">
                            <div className="flex justify-end gap-2">
                              {share.publicUrl && share.status === 'ACTIVE' ? (
                                <>
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    leftIcon={<ClipboardCopy className="h-3.5 w-3.5" />}
                                    onClick={() => void copyLink(share.publicUrl)}
                                  >
                                    Copy
                                  </Button>
                                  <a
                                    href={share.publicUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-input px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                    Open
                                  </a>
                                </>
                              ) : null}
                              {share.status === 'ACTIVE' ? (
                                <Button size="xs" variant="danger" onClick={() => setRevokeTarget(share)}>
                                  Revoke
                                </Button>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
              {shares.length > 0 ? (
                <div className="border-t border-border px-4 py-3">
                  <Pagination
                    page={sharePage}
                    pageSize={SHARE_PAGE_SIZE}
                    total={shares.length}
                    onPageChange={setSharePage}
                  />
                </div>
              ) : null}
            </>
          )}
        </Card>
      ) : null}

      {canManageSchedule ? (
        <Card>
          <CardHeader>
            <CardTitle>Automated guardian reports</CardTitle>
            <CardDescription>
              Send every eligible student&apos;s performance report to their guardians on a schedule. Students without
              published results, attendance or assessment data are skipped, and a student is never sent a duplicate for
              the same window.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {scheduleLoading ? (
              <SkeletonTable rows={3} />
            ) : scheduleError ? (
              <ErrorState
                title="The schedule could not be loaded"
                description={scheduleError}
                action={
                  <Button variant="outline" size="sm" onClick={() => void loadSchedule()}>
                    Try again
                  </Button>
                }
              />
            ) : schedule ? (
              <>
                <label className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={schedule.enabled}
                    onChange={(event) =>
                      setSchedule((previous) => (previous ? { ...previous, enabled: event.target.checked } : previous))
                    }
                  />
                  Enable automated sending
                </label>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Select
                    label="Frequency"
                    value={schedule.frequency}
                    disabled={!schedule.enabled}
                    onChange={(event) =>
                      setSchedule((previous) =>
                        previous ? { ...previous, frequency: event.target.value as ScheduleConfig['frequency'] } : previous,
                      )
                    }
                    options={FREQUENCIES}
                  />
                  <Select
                    label="Links expire in"
                    value={String(schedule.expiresInDays)}
                    disabled={!schedule.enabled}
                    onChange={(event) =>
                      setSchedule((previous) =>
                        previous ? { ...previous, expiresInDays: Number(event.target.value) } : previous,
                      )
                    }
                    options={EXPIRY_OPTIONS.map((days) => ({
                      value: String(days),
                      label: `${days} day${days === 1 ? '' : 's'}`,
                    }))}
                  />
                  <div>
                    <p className="mb-2 text-sm font-medium text-foreground">Channels</p>
                    <div className="flex flex-wrap gap-2">
                      {['EMAIL', 'SMS'].map((channel) => (
                        <Button
                          key={channel}
                          type="button"
                          size="sm"
                          disabled={!schedule.enabled}
                          variant={schedule.channels.includes(channel) ? 'primary' : 'outline'}
                          onClick={() => toggleScheduleChannel(channel)}
                        >
                          {channel === 'EMAIL' ? 'Email' : 'SMS link'}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-sm font-medium text-foreground">
                    Classes (leave empty for the whole school)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {classes.map((klass) => (
                      <Button
                        key={klass.id}
                        type="button"
                        size="xs"
                        disabled={!schedule.enabled}
                        variant={schedule.classIds.includes(klass.id) ? 'primary' : 'outline'}
                        onClick={() => toggleScheduleClass(klass.id)}
                      >
                        {klass.name}
                      </Button>
                    ))}
                    {classes.length === 0 ? (
                      <span className="text-xs text-muted-foreground">No classes found.</span>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button onClick={() => void saveSchedule()} isLoading={scheduleSaving}>
                    Save schedule
                  </Button>
                  {schedule.lastRunAt ? (
                    <span className="text-xs text-muted-foreground">
                      Last run: {formatDateTime(schedule.lastRunAt)}
                    </span>
                  ) : null}
                </div>
              </>
            ) : (
              <EmptyState
                title="Schedule unavailable"
                description="The automated report schedule could not be read for this school."
              />
            )}
          </CardContent>
        </Card>
      ) : null}

      <Modal
        isOpen={detailStudentId !== null}
        onClose={closeStudent}
        size="xl"
        title={detail?.student?.name || 'Student performance'}
        description={
          detail
            ? [detail.student.studentNumber, detail.student.className, detail.student.sectionName]
                .filter(Boolean)
                .join(' · ')
            : 'Loading the whole performance record…'
        }
      >
        {detailLoading ? (
          <SkeletonTable rows={5} />
        ) : detailError ? (
          <ErrorState
            title="This student could not be loaded"
            description={detailError}
            action={
              <Button variant="outline" size="sm" onClick={() => detailStudentId && void openStudent(detailStudentId)}>
                Try again
              </Button>
            }
          />
        ) : detail ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Card className="p-3">
                <p className="text-overline">Attendance</p>
                <p className="mt-1 text-xl font-semibold text-foreground">
                  {detail.attendance?.total ? `${detail.attendance.attendanceRate}%` : '-'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {detail.attendance?.present ?? 0} present · {detail.attendance?.absent ?? 0} absent
                </p>
              </Card>
              <Card className="p-3">
                <p className="text-overline">Latest standing</p>
                <p className="mt-1 text-xl font-semibold text-foreground">
                  {detail.history?.[0]?.overall ? `${detail.history[0].overall.averagePercentage}%` : '-'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {detail.history?.[0]?.termName || 'No published term yet'}
                </p>
              </Card>
              <Card className="p-3">
                <p className="text-overline">Assessments</p>
                <p className="mt-1 text-xl font-semibold text-foreground">
                  {detail.assessmentSummary?.count ? `${detail.assessmentSummary.averagePercentage}%` : '-'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {detail.assessmentSummary?.count ?? 0} recorded score(s)
                </p>
              </Card>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">Result history</h3>
              {detail.history?.length ? (
                <div className="space-y-3">
                  {detail.history.map((entry) => (
                    <Card key={`${entry.academicYearId}:${entry.termId || 'none'}`} className="overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
                        <div>
                          <p className="text-sm font-medium text-foreground">
                            {entry.academicYear} · {entry.termName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {[entry.className, entry.sectionName].filter(Boolean).join(' · ') || 'Class'}
                          </p>
                        </div>
                        {entry.overall ? (
                          <Badge variant="secondary">
                            {entry.overall.averagePercentage}%
                            {entry.overall.position ? ` · pos ${entry.overall.position}` : ''}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">Subject results only</span>
                        )}
                      </div>
                      {entry.subjects?.length ? (
                        <TableContainer>
                          <Table>
                            <TableBody>
                              {entry.subjects.map((subject) => (
                                <TableRow key={subject.subjectId}>
                                  <TableCell>{subject.subject}</TableCell>
                                  <TableCell align="right">{subject.percentage}%</TableCell>
                                  <TableCell align="right">{subject.grade}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      ) : (
                        <p className="px-4 py-3 text-xs text-muted-foreground">No subject results published.</p>
                      )}
                    </Card>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No published results yet.</p>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">Recent assessments</h3>
              {detail.assessments?.length ? (
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Assessment</TableHead>
                        <TableHead>Subject</TableHead>
                        <TableHead align="right">Percentage</TableHead>
                        <TableHead>Recorded</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detail.assessments.slice(0, 12).map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="font-medium text-foreground">{row.assessment}</TableCell>
                          <TableCell>{row.subject}</TableCell>
                          <TableCell align="right">{row.percentage}%</TableCell>
                          <TableCell className="text-muted-foreground">{formatDateTime(row.recordedAt)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              ) : (
                <p className="text-sm text-muted-foreground">No recorded assessment scores yet.</p>
              )}
            </div>

            {canShare ? (
              <Card>
                <CardHeader>
                  <CardTitle>Send a performance report to guardians</CardTitle>
                  <CardDescription>
                    Creates a private PDF report link and sends it through the school&apos;s email or SMS provider.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Select
                      label="Report period"
                      value={sharePeriod}
                      onChange={(event) => setSharePeriod(event.target.value)}
                      options={PERIODS}
                    />
                    <Select
                      label="Link expires in"
                      value={String(shareExpiry)}
                      onChange={(event) => setShareExpiry(Number(event.target.value))}
                      options={EXPIRY_OPTIONS.map((days) => ({
                        value: String(days),
                        label: `${days} day${days === 1 ? '' : 's'}`,
                      }))}
                    />
                  </div>
                  <div>
                    <p className="mb-2 text-sm font-medium text-foreground">Channels</p>
                    <div className="flex flex-wrap gap-2">
                      {['EMAIL', 'SMS'].map((channel) => (
                        <Button
                          key={channel}
                          type="button"
                          size="sm"
                          variant={shareChannels.includes(channel) ? 'primary' : 'outline'}
                          onClick={() => toggleChannel(channel)}
                        >
                          {channel === 'EMAIL' ? 'Email' : 'SMS link'}
                        </Button>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {shareChannels.length === 0
                        ? 'No channel selected: a private link is created without sending it.'
                        : 'Guardians without an email or phone on file are skipped and reported honestly.'}
                    </p>
                  </div>

                  <Button
                    onClick={() => void createShare()}
                    isLoading={sharing}
                    leftIcon={<Send className="h-4 w-4" />}
                  >
                    {shareChannels.length === 0 ? 'Create private link' : 'Generate PDF link & send'}
                  </Button>

                  {shareError ? (
                    <Alert type="error" compact>
                      {shareError}
                    </Alert>
                  ) : null}

                  {shareResult ? (
                    <div className="space-y-2 rounded-md border border-border p-3">
                      <p className="text-sm text-foreground">
                        {shareResult.delivery?.sent
                          ? shareResult.delivery.message ||
                            `Sent to ${shareResult.delivery.recipients ?? 0} guardian recipient(s).`
                          : shareResult.delivery?.error
                            ? shareResult.delivery.message || shareResult.delivery.error
                            : shareResult.delivery?.message || 'Link created.'}
                      </p>
                      <p className="break-all font-mono text-xs text-muted-foreground">{shareResult.publicUrl}</p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="xs"
                          variant="outline"
                          leftIcon={<ClipboardCopy className="h-3.5 w-3.5" />}
                          onClick={() => void copyLink(shareResult.publicUrl)}
                        >
                          Copy link
                        </Button>
                        <a
                          href={shareResult.publicUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-input px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          Open report
                        </a>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        isOpen={revokeTarget !== null}
        onClose={() => (revoking ? undefined : setRevokeTarget(null))}
        onConfirm={() => void revokeShare()}
        title="Revoke this report link"
        description="Guardians will no longer be able to open this performance report."
        confirmLabel="Revoke link"
        variant="danger"
        isLoading={revoking}
      />
    </div>
  );
}
