'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch, apiFetchBlob, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { SearchField } from '@/components/ui/search-field';
import { FilterBar } from '@/components/ui/filter-bar';
import { Pagination } from '@/components/ui/pagination';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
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
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react';
import { formatDateOnly, schoolTimeValue } from '../_lib/school-time';

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  studentNumber: string;
}

interface ReportSummary {
  totalRecords: number;
  rawRecords: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  leftEarly: number;
  authorizedAbsence: number;
  other: number;
  attendanceRate: number;
  absenceRate: number;
  manual: number;
  biometric: number;
  system: number;
  missingClockOut: number;
}

interface BucketRow {
  key: string;
  label: string;
  total: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  manual: number;
  biometric: number;
  attendanceRate?: number;
}

interface ClassRow {
  classId: string;
  className: string;
  total: number;
  present: number;
  absent: number;
  attendanceRate: number;
}

interface SourceStatRow {
  source: string;
  total: number;
  present: number;
  late: number;
  absent: number;
  attendanceRate: number;
}

interface LateWeekdayRow {
  weekday: string;
  count: number;
  averageMinutesLate: number;
}

interface LateStudentRow {
  studentId: string;
  studentName: string;
  lateCount: number;
  averageMinutesLate: number;
}

interface AbsenceRow {
  studentId: string;
  studentName: string;
  studentNumber: string;
  className: string;
  totalRecords: number;
  absences: number;
  absenceRate: number;
  chronic: boolean;
}

interface NotClockedInItem {
  studentId: string;
  student: { id: string; firstName: string; lastName: string; studentNumber: string };
  className: string;
  sectionName?: string | null;
}

interface StudentHistoryRow {
  id: string;
  date: string;
  status: string;
  source: string;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  minutesLate?: number | null;
  reason?: string | null;
  correctionReason?: string | null;
  className: string;
  sectionName?: string | null;
}

interface ReportRecordRow {
  id: string;
  date: string;
  status: string;
  source: string;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  minutesLate?: number | null;
  remarks?: string | null;
  correctionReason?: string | null;
  student: { id: string; firstName: string; lastName: string; studentNumber: string };
  className: string;
  sectionName?: string | null;
  subjectName?: string | null;
  deviceName?: string | null;
}

interface AnalyticsKpis {
  averageDailyRate?: number;
  weeklyChange?: number | null;
  chronicStudents?: number;
  chronicEvaluable?: boolean;
  chronicDaysRequired?: number;
  averageMinutesLate?: number;
  daysCovered?: number;
  studentsCount?: number;
}

interface AttendanceReport {
  generatedAt: string;
  period: string;
  policy: { timezone: string; lateGraceMinutes: number };
  summary: ReportSummary;
  dataQuality?: {
    rawRecordCount: number;
    effectiveRecordCount: number;
    supersededRecordCount: number;
    supersededSystemRecords: number;
    daysCovered: number;
    uniqueStudents: number;
  };
  breakdown: BucketRow[];
  classBreakdown: ClassRow[];
  daily: BucketRow[];
  weekly: BucketRow[];
  monthly: BucketRow[];
  latePatterns?: {
    totalLate: number;
    averageMinutesLate: number;
    byWeekday: LateWeekdayRow[];
    topStudents: LateStudentRow[];
  };
  absenceFrequency: AbsenceRow[];
  sourceStats: SourceStatRow[];
  biometricVsManual?: { biometricShare: number };
  notClockedIn?: { date: string; count: number; items: NotClockedInItem[] };
  missingAttendance?: { date: string; count: number; items: NotClockedInItem[] };
  studentHistory?: StudentHistoryRow[];
  records: ReportRecordRow[];
  analyticsEngine?: string;
  analytics?: {
    recordCount?: number;
    libraries?: Record<string, string>;
    kpis?: AnalyticsKpis;
    insights?: string[];
    charts?: { key: string; title: string; description: string; image: string }[];
    dataQuality?: { daysCovered?: number; uniqueStudents?: number };
  } | null;
  analyticsWarning?: string | null;
}

const PERIOD_OPTIONS = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'term', label: 'Term' },
];

const SOURCE_LABELS: Record<string, string> = {
  MANUAL: 'Manual roll call',
  BIOMETRIC: 'Fingerprint',
  SYSTEM: 'Automatic absence',
};

const RECORD_PAGE_SIZE = 25;

export default function AttendanceReportsPage() {
  const [report, setReport] = useState<AttendanceReport | null>(null);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [academicYears, setAcademicYears] = useState<{ id: string; name: string }[]>([]);
  const [terms, setTerms] = useState<{ id: string; name: string }[]>([]);
  const [sections, setSections] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');

  const [period, setPeriod] = useState('daily');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [academicYearId, setAcademicYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [source, setSource] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<StudentOption | null>(null);
  const [studentQuery, setStudentQuery] = useState('');
  const [studentResults, setStudentResults] = useState<StudentOption[]>([]);
  const [studentSearching, setStudentSearching] = useState(false);
  const [recordPage, setRecordPage] = useState(1);
  const [recordPageSize, setRecordPageSize] = useState(RECORD_PAGE_SIZE);

  const requestSeq = useRef(0);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set('period', period);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (academicYearId) params.set('academicYearId', academicYearId);
    if (termId) params.set('termId', termId);
    if (classId) params.set('classId', classId);
    if (sectionId) params.set('sectionId', sectionId);
    if (source) params.set('source', source);
    if (selectedStudent) params.set('studentId', selectedStudent.id);
    return params.toString();
  }, [
    period,
    startDate,
    endDate,
    academicYearId,
    termId,
    classId,
    sectionId,
    source,
    selectedStudent,
  ]);

  const rangeInvalid = Boolean(startDate && endDate && startDate > endDate);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/classes')
      .then((data) => {
        if (!cancelled) setClasses(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setClasses([]);
      });
    apiFetch('/academic-years')
      .then((data) => {
        if (!cancelled) setAcademicYears(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setAcademicYears([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!academicYearId) {
      setTerms([]);
      setTermId('');
      return;
    }
    let cancelled = false;
    setTermId('');
    apiFetch(`/academic-terms/by-year/${academicYearId}`)
      .then((data) => {
        if (!cancelled) setTerms(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [academicYearId]);

  useEffect(() => {
    if (!classId) {
      setSections([]);
      setSectionId('');
      return;
    }
    let cancelled = false;
    setSectionId('');
    apiFetch(`/sections/by-class/${classId}`)
      .then((data) => {
        if (!cancelled) setSections(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  useEffect(() => {
    const term = studentQuery.trim();
    if (selectedStudent || term.length < 2) {
      setStudentResults([]);
      return;
    }
    let cancelled = false;
    const timeout = setTimeout(async () => {
      setStudentSearching(true);
      try {
        const data = await apiFetch(`/students?search=${encodeURIComponent(term)}&limit=6`);
        if (!cancelled) setStudentResults(Array.isArray(data?.items) ? data.items : []);
      } catch {
        if (!cancelled) setStudentResults([]);
      } finally {
        if (!cancelled) setStudentSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [studentQuery, selectedStudent]);

  const loadReport = useCallback(
    async (silent = false) => {
      if (rangeInvalid) {
        setReport(null);
        setError('The start date must be on or before the end date.');
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const seq = ++requestSeq.current;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const data = await apiFetch(`/attendance/reports/summary?${query}`);
        if (seq !== requestSeq.current) return;
        setReport(data as AttendanceReport);
      } catch (err) {
        if (seq !== requestSeq.current) return;
        setReport(null);
        setError(ApiError.getStandardErrorMessage(err));
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [query, rangeInvalid],
  );

  useEffect(() => {
    const timeout = setTimeout(() => {
      void loadReport();
    }, 250);
    return () => clearTimeout(timeout);
  }, [loadReport]);

  useEffect(() => {
    setRecordPage(1);
  }, [query, recordPageSize]);

  async function download(format: 'csv' | 'excel' | 'pdf') {
    if (exporting) return;
    setExporting(format);
    try {
      const params = new URLSearchParams(query);
      if (format !== 'csv') params.set('format', format);
      const { blob, filename } = await apiFetchBlob(
        `/attendance/reports/export?${params.toString()}`,
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const ext = format === 'excel' ? 'xlsx' : format;
      link.download = filename || `attendance-report-${new Date().toISOString().slice(0, 10)}.${ext}`;
      link.click();
      URL.revokeObjectURL(url);
      showFeedback('SUCCESS', `Report exported as ${format === 'excel' ? 'Excel' : format.toUpperCase()}.`);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setExporting('');
    }
  }

  function resetFilters() {
    setPeriod('daily');
    setStartDate('');
    setEndDate('');
    setAcademicYearId('');
    setTermId('');
    setClassId('');
    setSectionId('');
    setSource('');
    setSelectedStudent(null);
    setStudentQuery('');
    setStudentResults([]);
  }

  const activeFilterCount = [
    period !== 'daily',
    startDate,
    endDate,
    academicYearId,
    termId,
    classId,
    sectionId,
    source,
    selectedStudent,
  ].filter(Boolean).length;

  const summary = report?.summary;
  const timezone = report?.policy?.timezone;
  const analytics = report?.analytics ?? null;
  const analyticsDays =
    analytics?.kpis?.daysCovered ?? analytics?.dataQuality?.daysCovered ?? 0;
  const analyticsStudents =
    analytics?.kpis?.studentsCount ?? analytics?.dataQuality?.uniqueStudents ?? 0;

  const records = report?.records ?? [];
  const recordRows = useMemo(
    () => records.slice((recordPage - 1) * recordPageSize, recordPage * recordPageSize),
    [records, recordPage, recordPageSize],
  );

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Attendance"
        title="Attendance reports"
        description="Daily, weekly, monthly and term summaries with manual versus fingerprint breakdowns."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadReport(true)}
              isLoading={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              leftIcon={<Printer className="h-4 w-4" />}
            >
              Print
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void download('csv')}
              isLoading={exporting === 'csv'}
              disabled={Boolean(exporting) && exporting !== 'csv'}
              leftIcon={<Download className="h-4 w-4" />}
            >
              CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void download('excel')}
              isLoading={exporting === 'excel'}
              disabled={Boolean(exporting) && exporting !== 'excel'}
              leftIcon={<FileSpreadsheet className="h-4 w-4" />}
            >
              Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void download('pdf')}
              isLoading={exporting === 'pdf'}
              disabled={Boolean(exporting) && exporting !== 'pdf'}
              leftIcon={<Download className="h-4 w-4" />}
            >
              PDF
            </Button>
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

      <div className="print:hidden">
        <FilterBar activeCount={activeFilterCount} onReset={resetFilters}>
          <div className="w-full sm:w-40">
            <Select
              label="Report period"
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              options={PERIOD_OPTIONS}
            />
          </div>
          <div className="w-full sm:w-44">
            <DateField
              label="From"
              value={startDate}
              onChange={setStartDate}
              max={endDate || undefined}
            />
          </div>
          <div className="w-full sm:w-44">
            <DateField
              label="To"
              value={endDate}
              onChange={setEndDate}
              min={startDate || undefined}
            />
          </div>
          <div className="w-full sm:w-48">
            <Select
              label="Academic year"
              value={academicYearId}
              placeholder="All years"
              onChange={(event) => setAcademicYearId(event.target.value)}
              options={[
                { value: '', label: 'All years' },
                ...academicYears.map((item) => ({
                  value: item.id,
                  label: item.name || 'Academic year',
                })),
              ]}
            />
          </div>
          <div className="w-full sm:w-44">
            <Select
              label="Term"
              value={termId}
              placeholder="All terms"
              disabled={!academicYearId || terms.length === 0}
              onChange={(event) => setTermId(event.target.value)}
              options={[
                { value: '', label: academicYearId ? 'All terms' : 'Select year first' },
                ...terms.map((item) => ({
                  value: item.id,
                  label: item.name || 'Term',
                })),
              ]}
            />
          </div>
          <div className="w-full sm:w-52">
            <Select
              label="Class"
              value={classId}
              placeholder="All classes"
              onChange={(event) => setClassId(event.target.value)}
              options={[
                { value: '', label: 'All classes' },
                ...classes.map((item) => ({ value: item.id, label: item.name })),
              ]}
            />
          </div>
          <div className="w-full sm:w-44">
            <Select
              label="Section"
              value={sectionId}
              placeholder="All sections"
              disabled={!classId || sections.length === 0}
              onChange={(event) => setSectionId(event.target.value)}
              options={[
                { value: '', label: classId ? 'All sections' : 'Select class first' },
                ...sections.map((item) => ({
                  value: item.id,
                  label: item.name || 'Section',
                })),
              ]}
            />
          </div>
          <div className="w-full sm:w-56">
            <Select
              label="Method"
              value={source}
              placeholder="All methods"
              onChange={(event) => setSource(event.target.value)}
              options={[
                { value: '', label: 'All methods' },
                ...Object.entries(SOURCE_LABELS).map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
          <div className="w-full sm:min-w-[240px] sm:flex-1">
            <label className="mb-1.5 block text-sm font-medium leading-none text-foreground">
              Individual student (optional)
            </label>
            {selectedStudent ? (
              <div className="flex h-10 items-center justify-between gap-2 rounded-control border border-input bg-card px-3">
                <span className="truncate text-sm">
                  {selectedStudent.firstName} {selectedStudent.lastName} ·{' '}
                  {selectedStudent.studentNumber}
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setSelectedStudent(null);
                    setStudentQuery('');
                  }}
                >
                  Clear
                </Button>
              </div>
            ) : (
              <SearchField
                value={studentQuery}
                onValueChange={setStudentQuery}
                placeholder="Search by name or student number"
              />
            )}
          </div>
        </FilterBar>

        {!selectedStudent && studentQuery.trim().length >= 2 ? (
          <Card className="mt-2">
            <CardContent className="space-y-1 p-3">
              {studentSearching ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">Searching students…</p>
              ) : studentResults.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">
                  No student matched “{studentQuery.trim()}”.
                </p>
              ) : (
                studentResults.map((student) => (
                  <button
                    key={student.id}
                    type="button"
                    onClick={() => {
                      setSelectedStudent(student);
                      setStudentResults([]);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-control px-2 py-2 text-left text-sm hover:bg-muted"
                  >
                    <span>
                      {student.firstName} {student.lastName}
                    </span>
                    <span className="text-xs text-muted-foreground">{student.studentNumber}</span>
                  </button>
                ))
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>

      {error ? (
        <Card>
          <ErrorState
            title="Could not build the attendance report"
            description={error}
            action={
              <Button variant="outline" onClick={() => void loadReport()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : null}

      {loading ? (
        <Card>
          <CardContent className="p-4 sm:p-5">
            <SkeletonTable rows={8} />
          </CardContent>
        </Card>
      ) : !report || !summary ? (
        error ? null : (
          <Card>
            <EmptyState
              icon={<FileSpreadsheet className="h-6 w-6" />}
              title="No report available"
              description="Choose a period, date range or class to build an attendance report."
              actionButton={
                activeFilterCount ? (
                  <Button variant="outline" onClick={resetFilters}>
                    Reset filters
                  </Button>
                ) : undefined
              }
            />
          </Card>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              Generated {new Date(report.generatedAt).toLocaleString()} · timezone {timezone} · late
              after {report.policy?.lateGraceMinutes ?? 0} min
            </span>
            {refreshing ? <span>Refreshing…</span> : null}
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <StatTile label="Student-day records" value={summary.totalRecords} />
            <StatTile label="Present" value={summary.present} />
            <StatTile label="Absent" value={summary.absent} />
            <StatTile label="Late" value={summary.late} />
            <StatTile label="Excused" value={summary.excused} />
            <StatTile label="Attendance rate" value={`${summary.attendanceRate}%`} />
          </div>

          <p className="text-xs text-muted-foreground">
            Period selected: <span className="font-medium capitalize">{period}</span>. Attendance
            rate = (present + late + left early) ÷ recorded student-days. Excused and authorized
            absences are not counted as present, and days without a register are not treated as
            present.
          </p>

          <div className="flex flex-wrap gap-1.5">
            <Badge variant="info">Manual {summary.manual}</Badge>
            <Badge variant="brand">Fingerprint {summary.biometric}</Badge>
            <Badge variant="neutral">Automatic {summary.system}</Badge>
            <Badge variant="warning">Missing clock-out {summary.missingClockOut}</Badge>
            {summary.leftEarly > 0 ? <Badge variant="neutral">Left early {summary.leftEarly}</Badge> : null}
            {summary.authorizedAbsence > 0 ? (
              <Badge variant="neutral">Authorized absence {summary.authorizedAbsence}</Badge>
            ) : null}
            {report.missingAttendance && report.missingAttendance.count > 0 ? (
              <Badge variant="warning">
                Missing attendance {report.missingAttendance.count} on {report.missingAttendance.date}
              </Badge>
            ) : null}
          </div>

          {report.dataQuality && report.dataQuality.supersededRecordCount > 0 ? (
            <Alert type="info" title="Duplicate entries were merged">
              {report.dataQuality.rawRecordCount} raw entries were collapsed into{' '}
              {report.dataQuality.effectiveRecordCount} student-day records, so each student is
              counted once per day.
              {report.dataQuality.supersededSystemRecords > 0
                ? ` ${report.dataQuality.supersededSystemRecords} earlier automatic absence mark(s) were superseded by later attendance, and every figure below uses the final record.`
                : ' Every figure below uses the final record.'}
            </Alert>
          ) : null}

          {report.analyticsEngine === 'python' && analytics ? (
            <Card>
              <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <CardTitle>Attendance analysis and insights</CardTitle>
                  <CardDescription>
                    Based on {analyticsDays} recorded {analyticsDays === 1 ? 'day' : 'days'},{' '}
                    {analyticsStudents} {analyticsStudents === 1 ? 'student' : 'students'} and{' '}
                    {analytics.recordCount ?? 0} student-day records · pandas{' '}
                    {analytics.libraries?.pandas}, numpy {analytics.libraries?.numpy}, matplotlib{' '}
                    {analytics.libraries?.matplotlib}
                  </CardDescription>
                </div>
                <Badge variant="brand">Python analytics</Badge>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="space-y-3 lg:col-span-5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      What the data shows
                    </p>
                    <ul className="space-y-2">
                      {(analytics.insights ?? []).map((insight, index) => (
                        <li
                          key={index}
                          className="rounded-surface border border-border px-3 py-2 text-sm"
                        >
                          {insight}
                        </li>
                      ))}
                    </ul>
                    <div className="grid grid-cols-2 gap-2">
                      <MiniStat
                        label="Average daily rate"
                        value={`${analytics.kpis?.averageDailyRate ?? 0}%`}
                        hint={`${analyticsDays} ${analyticsDays === 1 ? 'day' : 'days'} recorded`}
                      />
                      {typeof analytics.kpis?.weeklyChange === 'number' ? (
                        <MiniStat
                          label="Weekly change"
                          value={`${analytics.kpis.weeklyChange > 0 ? '+' : ''}${analytics.kpis.weeklyChange} pts`}
                          hint="vs previous week"
                        />
                      ) : (
                        <MiniStat label="Weekly change" value="Not enough data" hint="Needs 2 weeks" />
                      )}
                      {analytics.kpis?.chronicEvaluable ? (
                        <MiniStat
                          label="Chronic absentees"
                          value={analytics.kpis?.chronicStudents ?? 0}
                          hint="3+ absences or 20%+ rate"
                        />
                      ) : (
                        <MiniStat
                          label="Chronic absentees"
                          value="Not enough data"
                          hint={`Needs ${analytics.kpis?.chronicDaysRequired ?? 5}+ school days`}
                        />
                      )}
                      <MiniStat
                        label="Avg minutes late"
                        value={analytics.kpis?.averageMinutesLate ?? 0}
                        hint="minutes per late arrival"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:col-span-7">
                    {(analytics.charts ?? []).map((chart) => (
                      <figure
                        key={chart.key}
                        className="overflow-hidden rounded-surface border border-border p-3"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={chart.image} alt={chart.title} className="w-full rounded-control" />
                        <figcaption className="mt-2">
                          <p className="text-sm font-medium text-foreground">{chart.title}</p>
                          <p className="text-xs text-muted-foreground">{chart.description}</p>
                        </figcaption>
                      </figure>
                    ))}
                    {(analytics.charts ?? []).length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        The analytics service returned no charts for this range.
                      </p>
                    ) : null}
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Alert type="warning">
              {report.analyticsWarning ||
                'Python analytics are unavailable for this report, so charts and trend analysis are not shown.'}
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <BreakdownCard
              title="Period breakdown"
              description={`Grouped by ${report.period}`}
              rows={report.breakdown ?? []}
            />
            <Card>
              <CardHeader>
                <CardTitle>Class breakdown</CardTitle>
                <CardDescription>Attendance rate per class</CardDescription>
              </CardHeader>
              <CardContent>
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Class</TableHead>
                        <TableHead align="right">Total</TableHead>
                        <TableHead align="right">Present</TableHead>
                        <TableHead align="right">Absent</TableHead>
                        <TableHead align="right">Rate</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(report.classBreakdown ?? []).map((row) => (
                        <TableRow key={row.classId}>
                          <TableCell className="font-medium">{row.className}</TableCell>
                          <TableCell align="right">{row.total}</TableCell>
                          <TableCell align="right">{row.present}</TableCell>
                          <TableCell align="right">{row.absent}</TableCell>
                          <TableCell align="right" className="font-semibold">
                            {row.attendanceRate}%
                          </TableCell>
                        </TableRow>
                      ))}
                      {(report.classBreakdown ?? []).length === 0 ? (
                        <TableEmptyRow colSpan={5}>No class records yet.</TableEmptyRow>
                      ) : null}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <TrendCard title="Daily summary" rows={report.daily ?? []} />
            <TrendCard title="Weekly trends" rows={report.weekly ?? []} />
            <TrendCard title="Monthly trends" rows={report.monthly ?? []} />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Late-arrival patterns</CardTitle>
                <CardDescription>
                  {report.latePatterns?.totalLate ?? 0} late arrivals · average{' '}
                  {report.latePatterns?.averageMinutesLate ?? 0} minutes late
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    By weekday
                  </p>
                  <TableContainer>
                    <Table>
                      <TableBody>
                        {(report.latePatterns?.byWeekday ?? [])
                          .filter((row) => row.count > 0)
                          .map((row) => (
                            <TableRow key={row.weekday}>
                              <TableCell density="compact" className="font-medium">
                                {row.weekday}
                              </TableCell>
                              <TableCell density="compact" align="right">
                                {row.count} late
                              </TableCell>
                              <TableCell density="compact" align="right">
                                {row.averageMinutesLate} min avg
                              </TableCell>
                            </TableRow>
                          ))}
                        {(report.latePatterns?.byWeekday ?? []).every((row) => row.count === 0) ? (
                          <TableEmptyRow colSpan={3}>No late arrivals recorded.</TableEmptyRow>
                        ) : null}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </div>
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Top late students
                  </p>
                  <TableContainer>
                    <Table>
                      <TableBody>
                        {(report.latePatterns?.topStudents ?? []).map((row) => (
                          <TableRow key={row.studentId}>
                            <TableCell density="compact" className="font-medium">
                              {row.studentName}
                            </TableCell>
                            <TableCell density="compact" align="right">
                              {row.lateCount} late
                            </TableCell>
                            <TableCell density="compact" align="right">
                              {row.averageMinutesLate} min
                            </TableCell>
                          </TableRow>
                        ))}
                        {(report.latePatterns?.topStudents ?? []).length === 0 ? (
                          <TableEmptyRow colSpan={3}>No late arrivals.</TableEmptyRow>
                        ) : null}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Manual versus fingerprint attendance</CardTitle>
                <CardDescription>
                  Biometric share of recorded sessions: {report.biometricVsManual?.biometricShare ?? 0}%
                </CardDescription>
              </CardHeader>
              <CardContent>
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Method</TableHead>
                        <TableHead align="right">Total</TableHead>
                        <TableHead align="right">Present</TableHead>
                        <TableHead align="right">Late</TableHead>
                        <TableHead align="right">Absent</TableHead>
                        <TableHead align="right">Rate</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(report.sourceStats ?? []).map((row) => (
                        <TableRow key={row.source}>
                          <TableCell className="font-medium">
                            {SOURCE_LABELS[row.source] ?? row.source}
                          </TableCell>
                          <TableCell align="right">{row.total}</TableCell>
                          <TableCell align="right">{row.present}</TableCell>
                          <TableCell align="right">{row.late}</TableCell>
                          <TableCell align="right">{row.absent}</TableCell>
                          <TableCell align="right" className="font-semibold">
                            {row.attendanceRate}%
                          </TableCell>
                        </TableRow>
                      ))}
                      {(report.sourceStats ?? []).length === 0 ? (
                        <TableEmptyRow colSpan={6}>No records in this range.</TableEmptyRow>
                      ) : null}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Absence frequency</CardTitle>
              <CardDescription>
                Students with the highest number of absences in this range
              </CardDescription>
            </CardHeader>
            <CardContent>
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead align="right">Absences</TableHead>
                      <TableHead align="right">Days recorded</TableHead>
                      <TableHead align="right">Absence rate</TableHead>
                      <TableHead align="right">Chronic</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(report.absenceFrequency ?? []).slice(0, 20).map((row) => (
                      <TableRow key={row.studentId}>
                        <TableCell>
                          <span className="font-medium">{row.studentName}</span>
                          <span className="ml-1 text-xs text-muted-foreground">
                            {row.studentNumber}
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{row.className}</TableCell>
                        <TableCell align="right">{row.absences}</TableCell>
                        <TableCell align="right">{row.totalRecords}</TableCell>
                        <TableCell align="right" className="font-semibold">
                          {row.absenceRate}%
                        </TableCell>
                        <TableCell align="right">
                          {row.chronic ? <Badge variant="error">Chronic</Badge> : '-'}
                        </TableCell>
                      </TableRow>
                    ))}
                    {(report.absenceFrequency ?? []).length === 0 ? (
                      <TableEmptyRow colSpan={6}>No absences in this range.</TableEmptyRow>
                    ) : null}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                Students not clocked in · {report.notClockedIn?.date} (
                {report.notClockedIn?.count ?? 0})
              </CardTitle>
              <CardDescription>
                Actively enrolled students with no present or late record for that day.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {(report.notClockedIn?.items ?? []).length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {(report.notClockedIn?.items ?? []).map((item) => (
                    <Badge key={item.studentId} variant="outline">
                      {item.student.firstName} {item.student.lastName} · {item.className}
                      {item.sectionName ? ` / ${item.sectionName}` : ''}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Every actively enrolled student has a present or late record for that day.
                </p>
              )}
            </CardContent>
          </Card>

          {report.studentHistory ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  Individual history · {selectedStudent?.firstName} {selectedStudent?.lastName}
                </CardTitle>
                <CardDescription>
                  One row per recorded day for the selected student.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Class</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead>In</TableHead>
                        <TableHead>Out</TableHead>
                        <TableHead align="right">Late min</TableHead>
                        <TableHead>Reason</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.studentHistory.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="whitespace-nowrap">
                            {formatDateOnly(row.date)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {row.className}
                            {row.sectionName ? ` / ${row.sectionName}` : ''}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={row.status} />
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {SOURCE_LABELS[row.source] ?? row.source}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {row.checkInTime ? schoolTimeValue(row.checkInTime, timezone) : '-'}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {row.checkOutTime ? schoolTimeValue(row.checkOutTime, timezone) : '-'}
                          </TableCell>
                          <TableCell align="right">{row.minutesLate ?? '-'}</TableCell>
                          <TableCell className="max-w-[220px] text-muted-foreground">
                            {row.correctionReason || row.reason || '-'}
                          </TableCell>
                        </TableRow>
                      ))}
                      {report.studentHistory.length === 0 ? (
                        <TableEmptyRow colSpan={8}>
                          No records for this student in the selected range.
                        </TableEmptyRow>
                      ) : null}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Attendance records</CardTitle>
                <CardDescription>
                  The report returns up to 1,000 rows; export CSV, Excel or PDF for the complete
                  matching register.
                </CardDescription>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Users className="h-3.5 w-3.5" aria-hidden="true" /> {records.length} rows
              </span>
            </CardHeader>
            <CardContent className="space-y-4">
              {records.length === 0 ? (
                <EmptyState
                  icon={<UserCheck className="h-6 w-6" />}
                  title="No attendance records match these filters"
                  description="Widen the date range or clear the class and method filters."
                  actionButton={
                    activeFilterCount ? (
                      <Button variant="outline" onClick={resetFilters}>
                        Reset filters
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
                          <TableHead>Student</TableHead>
                          <TableHead>Class</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Method</TableHead>
                          <TableHead>In / out</TableHead>
                          <TableHead>Correction</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {recordRows.map((record) => (
                          <TableRow key={record.id}>
                            <TableCell className="whitespace-nowrap">
                              {formatDateOnly(record.date)}
                            </TableCell>
                            <TableCell>
                              <p className="font-medium">
                                {record.student.firstName} {record.student.lastName}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {record.student.studentNumber}
                              </p>
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {record.className}
                              {record.sectionName ? ` / ${record.sectionName}` : ''}
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={record.status} />
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {SOURCE_LABELS[record.source] ?? record.source}
                              {record.deviceName ? ` · ${record.deviceName}` : ''}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-muted-foreground">
                              {record.checkInTime ? schoolTimeValue(record.checkInTime, timezone) : '-'}
                              {' / '}
                              {record.checkOutTime
                                ? schoolTimeValue(record.checkOutTime, timezone)
                                : '-'}
                            </TableCell>
                            <TableCell className="max-w-[220px] text-muted-foreground">
                              {record.correctionReason || '-'}
                            </TableCell>
                          </TableRow>
                        ))}
                        {recordRows.length === 0 ? (
                          <TableEmptyRow colSpan={7}>No records on this page.</TableEmptyRow>
                        ) : null}
                      </TableBody>
                    </Table>
                  </TableContainer>

                  <Pagination
                    page={recordPage}
                    pageSize={recordPageSize}
                    total={records.length}
                    onPageChange={setRecordPage}
                    onPageSizeChange={setRecordPageSize}
                    isLoading={refreshing}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: string | number }) {
  return (
    <Card variant="plain" className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
    </Card>
  );
}

function MiniStat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint: string;
}) {
  return (
    <div className="rounded-surface border border-border p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold text-foreground">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function BreakdownCard({
  title,
  description,
  rows,
}: {
  title: string;
  description: string;
  rows: BucketRow[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <TableContainer>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead align="right">Present</TableHead>
                <TableHead align="right">Absent</TableHead>
                <TableHead align="right">Late</TableHead>
                <TableHead align="right">Excused</TableHead>
                <TableHead align="right">Manual / fingerprint</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="font-medium">{row.label}</TableCell>
                  <TableCell align="right">{row.present}</TableCell>
                  <TableCell align="right">{row.absent}</TableCell>
                  <TableCell align="right">{row.late}</TableCell>
                  <TableCell align="right">{row.excused}</TableCell>
                  <TableCell align="right" className="text-muted-foreground">
                    {row.manual} / {row.biometric}
                  </TableCell>
                </TableRow>
              ))}
              {rows.length === 0 ? (
                <TableEmptyRow colSpan={6}>No records in this range.</TableEmptyRow>
              ) : null}
            </TableBody>
          </Table>
        </TableContainer>
      </CardContent>
    </Card>
  );
}

function TrendCard({ title, rows }: { title: string; rows: BucketRow[] }) {
  const visible = rows.slice(-12);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {rows.length > 12 ? `Most recent 12 of ${rows.length} periods` : `${rows.length} period(s)`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <TableContainer>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead align="right">Total</TableHead>
                <TableHead align="right">Present</TableHead>
                <TableHead align="right">Absent</TableHead>
                <TableHead align="right">Late</TableHead>
                <TableHead align="right">Rate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => (
                <TableRow key={row.key}>
                  <TableCell density="compact" className="font-medium">
                    {row.label}
                  </TableCell>
                  <TableCell density="compact" align="right">
                    {row.total}
                  </TableCell>
                  <TableCell density="compact" align="right">
                    {row.present}
                  </TableCell>
                  <TableCell density="compact" align="right">
                    {row.absent}
                  </TableCell>
                  <TableCell density="compact" align="right">
                    {row.late}
                  </TableCell>
                  <TableCell density="compact" align="right" className="font-semibold">
                    {row.attendanceRate ?? 0}%
                  </TableCell>
                </TableRow>
              ))}
              {visible.length === 0 ? (
                <TableEmptyRow colSpan={6}>No records.</TableEmptyRow>
              ) : null}
            </TableBody>
          </Table>
        </TableContainer>
      </CardContent>
    </Card>
  );
}
