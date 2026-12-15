'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, apiFetchBlob } from '@/lib/api/client';
import { Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  Printer,
  Search,
  Users,
  XCircle,
} from 'lucide-react';

const STATUS_STYLES: Record<string, string> = {
  PRESENT: 'bg-success-50 text-success-700',
  ABSENT: 'bg-danger-50 text-danger-700',
  LATE: 'bg-warning-50 text-warning-700',
  EXCUSED: 'bg-sage-50 text-forest-700',
  LEFT_EARLY: 'bg-purple-50 text-purple-700',
  AUTHORIZED_ABSENCE: 'bg-slate-100 text-slate-700',
};

const SOURCE_LABELS: Record<string, string> = {
  MANUAL: 'Manual',
  BIOMETRIC: 'Fingerprint',
  SYSTEM: 'System',
};

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  studentNumber: string;
}

export default function AttendanceReportsPage() {
  const [report, setReport] = useState<any>(null);
  const [classes, setClasses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const [period, setPeriod] = useState('daily');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [classId, setClassId] = useState('');
  const [source, setSource] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<StudentOption | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentResults, setStudentResults] = useState<StudentOption[]>([]);
  const [studentSearching, setStudentSearching] = useState(false);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set('period', period);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (classId) params.set('classId', classId);
    if (source) params.set('source', source);
    if (selectedStudent) params.set('studentId', selectedStudent.id);
    return params.toString();
  }, [period, startDate, endDate, classId, source, selectedStudent]);

  useEffect(() => {
    apiFetch('/classes').then((data) => setClasses(Array.isArray(data) ? data : [])).catch(() => setClasses([]));
  }, []);

  useEffect(() => {
    if (!studentSearch.trim() || studentSearch.trim().length < 2) {
      setStudentResults([]);
      return;
    }
    const timeout = setTimeout(async () => {
      setStudentSearching(true);
      try {
        const data = await apiFetch(
          `/students?search=${encodeURIComponent(studentSearch.trim())}&limit=6`,
        );
        setStudentResults(Array.isArray(data?.items) ? data.items : []);
      } catch {
        setStudentResults([]);
      } finally {
        setStudentSearching(false);
      }
    }, 300);
    return () => clearTimeout(timeout);
  }, [studentSearch]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch(`/attendance/reports/summary?${query}`);
      setReport(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load attendance report.');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      void loadReport();
    }, 250);
    return () => clearTimeout(timeout);
  }, [loadReport]);

  async function download(format: 'csv' | 'excel' | 'pdf') {
    setExporting(true);
    try {
      const params = new URLSearchParams(query);
      if (format !== 'csv') params.set('format', format);
      const { blob, filename } = await apiFetchBlob(`/attendance/reports/export?${params.toString()}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const ext = format === 'excel' ? 'xlsx' : format;
      link.download = filename || `attendance-report-${new Date().toISOString().slice(0, 10)}.${ext}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not export the report.');
    } finally {
      setExporting(false);
    }
  }

  const summary = report?.summary;
  const analyticsDays =
    report?.analytics?.kpis?.daysCovered ?? report?.analytics?.dataQuality?.daysCovered ?? 0;
  const analyticsStudents =
    report?.analytics?.kpis?.studentsCount ?? report?.analytics?.dataQuality?.uniqueStudents ?? 0;

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between print:hidden">
        <div>
          <Link
            href="/dashboard/attendance"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-warm-600 hover:text-charcoal-900"
          >
            <ArrowLeft size={14} /> Attendance
          </Link>
          <h1 className="flex items-center gap-3 text-2xl font-black tracking-tight text-charcoal-900 sm:text-3xl">
            <FileSpreadsheet className="text-forest-700" size={28} /> Attendance Reports
          </h1>
          <p className="mt-1 text-sm font-medium text-warm-500">
            Daily, weekly, monthly and term summaries with manual versus fingerprint breakdowns.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => window.print()}
            leftIcon={<Printer size={14} />}
          >
            Print
          </Button>
          <Button
            variant="outline"
            onClick={() => download('csv')}
            disabled={exporting}
            leftIcon={
              exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />
            }
          >
            CSV
          </Button>
          <Button
            variant="outline"
            onClick={() => download('excel')}
            disabled={exporting}
            leftIcon={<FileSpreadsheet size={14} />}
          >
            Excel
          </Button>
          <Button
            variant="outline"
            onClick={() => download('pdf')}
            disabled={exporting}
            leftIcon={<Download size={14} />}
          >
            PDF
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-danger-700 print:hidden">
          <XCircle size={18} className="mt-0.5 shrink-0" />
          <p className="text-sm font-semibold">{error}</p>
        </div>
      )}

      <div className="rounded-2xl border border-warm-200 bg-card p-4 shadow-sm print:hidden">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Select
            label="Report period"
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="term">Term</option>
          </Select>
          <div className="flex items-center gap-2 self-end rounded-2xl border border-warm-200 px-3">
            <Calendar size={15} className="text-warm-400" />
            <input
              aria-label="Start date"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="w-full bg-transparent py-3 text-xs font-semibold text-warm-700 outline-none"
            />
            <span className="text-warm-300">to</span>
            <input
              aria-label="End date"
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              className="w-full bg-transparent py-3 text-xs font-semibold text-warm-700 outline-none"
            />
          </div>
          <Select
            label="Class"
            value={classId}
            onChange={(event) => setClassId(event.target.value)}
          >
            <option value="">All classes</option>
            {classes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
          <Select
            label="Method"
            value={source}
            onChange={(event) => setSource(event.target.value)}
          >
            <option value="">All methods (manual, fingerprint, automatic)</option>
            <option value="MANUAL">Manual roll call</option>
            <option value="BIOMETRIC">Fingerprint</option>
            <option value="SYSTEM">Automatic absence</option>
          </Select>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="relative">
            <label className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
              Student history (optional)
            </label>
            <div className="mt-1.5 flex items-center gap-2 rounded-2xl border border-warm-200 px-3 py-2">
              <Search size={14} className="text-warm-400" />
              <input
                value={selectedStudent ? `${selectedStudent.firstName} ${selectedStudent.lastName} (${selectedStudent.studentNumber})` : studentSearch}
                onChange={(event) => {
                  setSelectedStudent(null);
                  setStudentSearch(event.target.value);
                }}
                placeholder="Search student by name or number…"
                className="w-full bg-transparent text-xs font-semibold outline-none"
              />
              {selectedStudent && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStudent(null);
                    setStudentSearch('');
                  }}
                  className="text-[10px] font-bold text-forest-700"
                >
                  Clear
                </button>
              )}
            </div>
            {studentSearching && (
              <p className="mt-1 text-[10px] font-semibold text-warm-500">Searching…</p>
            )}
            {studentResults.length > 0 && !selectedStudent && (
              <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-warm-200 bg-card shadow-lg">
                {studentResults.map((student) => (
                  <button
                    key={student.id}
                    type="button"
                    onClick={() => {
                      setSelectedStudent(student);
                      setStudentResults([]);
                    }}
                    className="block w-full border-b border-warm-100 px-3 py-2 text-left text-xs font-semibold hover:bg-ivory-50 last:border-0"
                  >
                    {student.firstName} {student.lastName} · {student.studentNumber}
                  </button>
                ))}
              </div>
            )}
          </div>
          {report?.generatedAt && (
            <p className="self-end text-[11px] font-medium text-warm-500">
              Generated {new Date(report.generatedAt).toLocaleString()} · {report.policy.timezone} ·
              late after {report.policy.lateGraceMinutes} min
            </p>
          )}
        </div>
      </div>

      {loading && !report ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm font-semibold text-warm-500">
          <Loader2 className="animate-spin text-forest-700" size={20} /> Building report…
        </div>
      ) : summary ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <ReportStat label="Student-day records" value={summary.totalRecords} />
            <ReportStat label="Present" value={summary.present} tone="text-success-700" />
            <ReportStat label="Absent" value={summary.absent} tone="text-danger-700" />
            <ReportStat label="Late" value={summary.late} tone="text-warning-700" />
            <ReportStat label="Excused" value={summary.excused} tone="text-forest-700" />
            <ReportStat label="Attendance rate" value={`${summary.attendanceRate}%`} tone="text-forest-700" />
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] font-bold uppercase tracking-wide text-warm-600">
            <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-sky-700">
              Manual {summary.manual}
            </span>
            <span className="rounded-full border border-forest-200 bg-forest-50 px-3 py-1 text-forest-700">
              Fingerprint {summary.biometric}
            </span>
            <span className="rounded-full border border-warm-200 bg-ivory-50 px-3 py-1">
              System {summary.system}
            </span>
            <span className="rounded-full border border-warning-200 bg-warning-50 px-3 py-1 text-warning-700">
              Missing clock-out {summary.missingClockOut}
            </span>
            {(summary.leftEarly ?? 0) > 0 && (
              <span className="rounded-full border border-purple-200 bg-purple-50 px-3 py-1 text-purple-700">
                Left early {summary.leftEarly}
              </span>
            )}
            {(summary.authorizedAbsence ?? 0) > 0 && (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-slate-700">
                Authorized absence {summary.authorizedAbsence}
              </span>
            )}
          </div>

          {report.dataQuality && report.dataQuality.supersededRecordCount > 0 && (
            <div className="flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 print:hidden">
              <Info size={18} className="mt-0.5 shrink-0 text-sky-700" />
              <div className="space-y-0.5 text-xs text-sky-900">
                <p className="font-black">
                  {report.dataQuality.rawRecordCount} raw entries merged into {report.dataQuality.effectiveRecordCount} student-day records
                </p>
                <p className="font-medium leading-relaxed">
                  Each student is counted once per day. {report.dataQuality.supersededSystemRecords > 0
                    ? `${report.dataQuality.supersededSystemRecords} earlier automatic absence mark(s) were superseded by later attendance, and all figures below use the final record.`
                    : 'Duplicate entries were merged and all figures below use the final record.'}
                </p>
              </div>
            </div>
          )}

          {report.analyticsEngine === 'python' && report.analytics ? (
            <div className="space-y-5">
              <div className="overflow-hidden rounded-2xl border border-forest-200 bg-gradient-to-br from-forest-50/70 to-card shadow-sm">
                <div className="flex flex-col gap-1 border-b border-forest-100 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-sm font-black text-charcoal-900">Attendance analysis &amp; insights</h2>
                    <p className="text-[11px] font-medium text-warm-500">
                      Based on {analyticsDays} recorded {analyticsDays === 1 ? 'day' : 'days'},
                      {' '}{analyticsStudents} {analyticsStudents === 1 ? 'student' : 'students'}
                      {' '}and {report.analytics.recordCount ?? 0} student-day records · pandas {report.analytics.libraries?.pandas}, numpy {report.analytics.libraries?.numpy}, matplotlib {report.analytics.libraries?.matplotlib}
                    </p>
                  </div>
                  <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-forest-700 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                    Python analytics
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-12">
                  <div className="space-y-3 lg:col-span-5">
                    <h3 className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">What the data shows</h3>
                    <ul className="space-y-2">
                      {(report.analytics.insights || []).map((insight: string, index: number) => (
                        <li key={index} className="flex items-start gap-2 rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-medium text-charcoal-900">
                          <Info size={14} className="mt-0.5 shrink-0 text-forest-700" />
                          <span>{insight}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-warm-200 bg-card p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">Average daily rate</p>
                        <p className="mt-1 text-lg font-black text-forest-700">{report.analytics.kpis?.averageDailyRate ?? 0}%</p>
                        <p className="text-[10px] font-medium text-warm-400">
                          {analyticsDays === 1 ? '1 day recorded' : `${analyticsDays} days recorded`}
                        </p>
                      </div>
                      <div className="rounded-xl border border-warm-200 bg-card p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">Weekly change</p>
                        {typeof report.analytics.kpis?.weeklyChange === 'number' ? (
                          <>
                            <p className={`mt-1 text-lg font-black ${report.analytics.kpis.weeklyChange < 0 ? 'text-danger-700' : 'text-forest-700'}`}>
                              {report.analytics.kpis.weeklyChange > 0 ? '+' : ''}{report.analytics.kpis.weeklyChange} pts
                            </p>
                            <p className="text-[10px] font-medium text-warm-400">vs previous week</p>
                          </>
                        ) : (
                          <>
                            <p className="mt-1 text-sm font-black text-warm-500">Not enough data</p>
                            <p className="text-[10px] font-medium text-warm-400">Needs at least 2 weeks</p>
                          </>
                        )}
                      </div>
                      <div className="rounded-xl border border-warm-200 bg-card p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">Chronic absentees</p>
                        {report.analytics.kpis?.chronicEvaluable ? (
                          <>
                            <p className="mt-1 text-lg font-black text-danger-700">{report.analytics.kpis?.chronicStudents ?? 0}</p>
                            <p className="text-[10px] font-medium text-warm-400">3+ absences or 20%+ rate</p>
                          </>
                        ) : (
                          <>
                            <p className="mt-1 text-sm font-black text-warm-500">Not enough data</p>
                            <p className="text-[10px] font-medium text-warm-400">Needs {report.analytics.kpis?.chronicDaysRequired ?? 5}+ school days</p>
                          </>
                        )}
                      </div>
                      <div className="rounded-xl border border-warm-200 bg-card p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">Avg minutes late</p>
                        <p className="mt-1 text-lg font-black text-warning-700">{report.analytics.kpis?.averageMinutesLate ?? 0}</p>
                        <p className="text-[10px] font-medium text-warm-400">minutes per late arrival</p>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:col-span-7">
                    {(report.analytics.charts || []).map((chart: any) => (
                      <figure key={chart.key} className="overflow-hidden rounded-xl border border-warm-200 bg-card p-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={chart.image} alt={chart.title} className="w-full rounded-lg" />
                        <figcaption className="mt-2">
                          <p className="text-xs font-bold text-charcoal-900">{chart.title}</p>
                          <p className="text-[10px] font-medium text-warm-500">{chart.description}</p>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-warning-200 bg-warning-50 p-4 text-xs font-semibold text-warning-800">
              {report.analyticsWarning || 'Python analytics are unavailable for this report.'}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
              <div className="border-b border-warm-100 p-4">
                <h2 className="text-sm font-black text-charcoal-900">Period breakdown</h2>
                <p className="text-[11px] font-medium text-warm-500">Grouped by {report.period}</p>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-warm-100 text-xs">
                  <thead className="bg-ivory-50 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Period</th>
                      <th className="px-4 py-2.5 text-right">Present</th>
                      <th className="px-4 py-2.5 text-right">Absent</th>
                      <th className="px-4 py-2.5 text-right">Late</th>
                      <th className="px-4 py-2.5 text-right">Excused</th>
                      <th className="px-4 py-2.5 text-right">Manual / Bio</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-warm-100">
                    {(report.breakdown || []).map((row: any) => (
                      <tr key={row.key}>
                        <td className="px-4 py-2.5 font-semibold text-charcoal-900">{row.label}</td>
                        <td className="px-4 py-2.5 text-right text-success-700">{row.present}</td>
                        <td className="px-4 py-2.5 text-right text-danger-700">{row.absent}</td>
                        <td className="px-4 py-2.5 text-right text-warning-700">{row.late}</td>
                        <td className="px-4 py-2.5 text-right text-forest-700">{row.excused}</td>
                        <td className="px-4 py-2.5 text-right text-warm-600">
                          {row.manual} / {row.biometric}
                        </td>
                      </tr>
                    ))}
                    {(report.breakdown || []).length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-warm-500">
                          No records in this range.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
              <div className="border-b border-warm-100 p-4">
                <h2 className="text-sm font-black text-charcoal-900">Class breakdown</h2>
                <p className="text-[11px] font-medium text-warm-500">Attendance rate per class</p>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-warm-100 text-xs">
                  <thead className="bg-ivory-50 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Class</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                      <th className="px-4 py-2.5 text-right">Present</th>
                      <th className="px-4 py-2.5 text-right">Absent</th>
                      <th className="px-4 py-2.5 text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-warm-100">
                    {(report.classBreakdown || []).map((row: any) => (
                      <tr key={row.classId}>
                        <td className="px-4 py-2.5 font-semibold text-charcoal-900">{row.className}</td>
                        <td className="px-4 py-2.5 text-right text-warm-600">{row.total}</td>
                        <td className="px-4 py-2.5 text-right text-success-700">{row.present}</td>
                        <td className="px-4 py-2.5 text-right text-danger-700">{row.absent}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-forest-700">
                          {row.attendanceRate}%
                        </td>
                      </tr>
                    ))}
                    {(report.classBreakdown || []).length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-warm-500">
                          No class records yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            {[
              { title: 'Daily summary', rows: report.daily || [] },
              { title: 'Weekly trends', rows: report.weekly || [] },
              { title: 'Monthly trends', rows: report.monthly || [] },
            ].map((group) => (
              <div key={group.title} className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
                <div className="border-b border-warm-100 p-4">
                  <h2 className="text-sm font-black text-charcoal-900">{group.title}</h2>
                </div>
                <div className="max-h-72 overflow-auto">
                  <table className="min-w-full divide-y divide-warm-100 text-xs">
                    <thead className="bg-ivory-50 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                      <tr>
                        <th className="px-3 py-2 text-left">Period</th>
                        <th className="px-3 py-2 text-right">Total</th>
                        <th className="px-3 py-2 text-right">Present</th>
                        <th className="px-3 py-2 text-right">Absent</th>
                        <th className="px-3 py-2 text-right">Late</th>
                        <th className="px-3 py-2 text-right">Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-warm-100">
                      {group.rows.slice(-12).map((row: any) => (
                        <tr key={row.key}>
                          <td className="px-3 py-2 font-semibold text-charcoal-900">{row.label}</td>
                          <td className="px-3 py-2 text-right">{row.total}</td>
                          <td className="px-3 py-2 text-right text-success-700">{row.present}</td>
                          <td className="px-3 py-2 text-right text-danger-700">{row.absent}</td>
                          <td className="px-3 py-2 text-right text-warning-700">{row.late}</td>
                          <td className="px-3 py-2 text-right font-bold text-forest-700">{row.attendanceRate}%</td>
                        </tr>
                      ))}
                      {group.rows.length === 0 && (
                        <tr><td colSpan={6} className="px-3 py-6 text-center text-warm-500">No records.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
              <div className="border-b border-warm-100 p-4">
                <h2 className="text-sm font-black text-charcoal-900">Late-arrival patterns</h2>
                <p className="text-[11px] font-medium text-warm-500">
                  {report.latePatterns?.totalLate ?? 0} late arrivals · average {report.latePatterns?.averageMinutesLate ?? 0} minutes late
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">By weekday</h3>
                  <table className="min-w-full text-xs">
                    <tbody className="divide-y divide-warm-100">
                      {(report.latePatterns?.byWeekday || []).filter((row: any) => row.count > 0).map((row: any) => (
                        <tr key={row.weekday}>
                          <td className="py-1.5 font-semibold text-charcoal-900">{row.weekday}</td>
                          <td className="py-1.5 text-right text-warning-700">{row.count} late</td>
                          <td className="py-1.5 text-right text-warm-600">{row.averageMinutesLate} min avg</td>
                        </tr>
                      ))}
                      {(report.latePatterns?.byWeekday || []).every((row: any) => row.count === 0) && (
                        <tr><td className="py-4 text-center text-warm-500">No late arrivals recorded.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div>
                  <h3 className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Top late students</h3>
                  <table className="min-w-full text-xs">
                    <tbody className="divide-y divide-warm-100">
                      {(report.latePatterns?.topStudents || []).map((row: any) => (
                        <tr key={row.studentId}>
                          <td className="py-1.5 font-semibold text-charcoal-900">{row.studentName}</td>
                          <td className="py-1.5 text-right text-warning-700">{row.lateCount} late</td>
                          <td className="py-1.5 text-right text-warm-600">{row.averageMinutesLate} min</td>
                        </tr>
                      ))}
                      {(report.latePatterns?.topStudents || []).length === 0 && (
                        <tr><td className="py-4 text-center text-warm-500">No late arrivals.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
              <div className="border-b border-warm-100 p-4">
                <h2 className="text-sm font-black text-charcoal-900">Manual vs biometric attendance</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-warm-100 text-xs">
                  <thead className="bg-ivory-50 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Method</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                      <th className="px-4 py-2.5 text-right">Present</th>
                      <th className="px-4 py-2.5 text-right">Late</th>
                      <th className="px-4 py-2.5 text-right">Absent</th>
                      <th className="px-4 py-2.5 text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-warm-100">
                    {(report.sourceStats || []).map((row: any) => (
                      <tr key={row.source}>
                        <td className="px-4 py-2.5 font-semibold text-charcoal-900">{SOURCE_LABELS[row.source] || row.source}</td>
                        <td className="px-4 py-2.5 text-right">{row.total}</td>
                        <td className="px-4 py-2.5 text-right text-success-700">{row.present}</td>
                        <td className="px-4 py-2.5 text-right text-warning-700">{row.late}</td>
                        <td className="px-4 py-2.5 text-right text-danger-700">{row.absent}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-forest-700">{row.attendanceRate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-warm-100 px-4 py-2 text-[11px] font-semibold text-warm-600">
                Biometric share of recorded sessions: {report.biometricVsManual?.biometricShare ?? 0}%
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
            <div className="border-b border-warm-100 p-4">
              <h2 className="text-sm font-black text-charcoal-900">Absence frequency</h2>
              <p className="text-[11px] font-medium text-warm-500">Students with the highest number of absences in this range</p>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-warm-100 text-xs">
                <thead className="bg-ivory-50 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Student</th>
                    <th className="px-4 py-2.5 text-left">Class</th>
                    <th className="px-4 py-2.5 text-right">Absences</th>
                    <th className="px-4 py-2.5 text-right">Days recorded</th>
                    <th className="px-4 py-2.5 text-right">Absence rate</th>
                    <th className="px-4 py-2.5 text-right">Chronic</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm-100">
                  {(report.absenceFrequency || []).slice(0, 20).map((row: any) => (
                    <tr key={row.studentId}>
                      <td className="px-4 py-2.5 font-semibold text-charcoal-900">
                        {row.studentName}
                        <span className="ml-1 text-[10px] text-warm-400">{row.studentNumber}</span>
                      </td>
                      <td className="px-4 py-2.5 text-warm-600">{row.className}</td>
                      <td className="px-4 py-2.5 text-right text-danger-700">{row.absences}</td>
                      <td className="px-4 py-2.5 text-right text-warm-600">{row.totalRecords}</td>
                      <td className="px-4 py-2.5 text-right font-bold text-charcoal-900">{row.absenceRate}%</td>
                      <td className="px-4 py-2.5 text-right">
                        {row.chronic ? (
                          <span className="rounded-full bg-danger-50 px-2 py-0.5 text-[10px] font-bold text-danger-700">Chronic</span>
                        ) : (
                          <span className="text-warm-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {(report.absenceFrequency || []).length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-warm-500">No absences in this range.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-warning-200/70 bg-warning-50/40 p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <Clock size={16} className="text-warning-700" />
              <h2 className="text-sm font-black text-charcoal-900">
                Students not clocked in · {report.notClockedIn?.date} ({report.notClockedIn?.count ?? 0})
              </h2>
            </div>
            {(report.notClockedIn?.items || []).length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {report.notClockedIn.items.map((item: any) => (
                  <span
                    key={item.studentId}
                    className="rounded-full border border-warning-200 bg-card px-2.5 py-1 text-[11px] font-semibold text-warm-700"
                  >
                    {item.student.firstName} {item.student.lastName} · {item.className}
                    {item.sectionName ? ` / ${item.sectionName}` : ''}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[11px] font-medium text-warm-500">
                Every actively enrolled student has a present or late record for that day.
              </p>
            )}
          </div>

          {report.studentHistory && (
            <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
              <div className="border-b border-warm-100 p-4">
                <h2 className="text-sm font-black text-charcoal-900">
                  Individual history · {selectedStudent?.firstName} {selectedStudent?.lastName}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-warm-100 text-xs">
                  <thead className="bg-ivory-50 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                    <tr>
                      {['Date', 'Class', 'Status', 'Method', 'In', 'Out', 'Late min', 'Correction reason'].map((heading) => (
                        <th key={heading} className="px-4 py-2.5 text-left">
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-warm-100">
                    {report.studentHistory.map((row: any) => (
                      <tr key={row.id}>
                        <td className="px-4 py-2.5 font-medium text-warm-600">
                          {new Date(row.date).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-2.5 text-warm-600">
                          {row.className}
                          {row.sectionName ? ` / ${row.sectionName}` : ''}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_STYLES[row.status] || 'bg-warm-100'}`}>
                            {row.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-warm-600">{SOURCE_LABELS[row.source] || row.source}</td>
                        <td className="px-4 py-2.5 text-warm-600">
                          {row.checkInTime ? new Date(row.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-warm-600">
                          {row.checkOutTime ? new Date(row.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-warm-600">{row.minutesLate ?? '—'}</td>
                        <td className="max-w-[220px] px-4 py-2.5 text-warm-600">{row.correctionReason || row.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
            <div className="flex flex-col gap-1 border-b border-warm-100 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-black text-charcoal-900">Attendance records</h2>
                <p className="text-[11px] font-medium text-warm-500">
                  Showing up to 1,000 rows; download CSV for the matching register export.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-warm-500">
                <Users size={13} /> {report.records?.length ?? 0} rows
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-warm-100 text-xs">
                <thead className="bg-ivory-50 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                  <tr>
                    {['Date', 'Student', 'Class', 'Status', 'Method', 'In / Out', 'Correction'].map((heading) => (
                      <th key={heading} className="px-4 py-2.5 text-left">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm-100">
                  {(report.records || []).map((record: any) => (
                    <tr key={record.id}>
                      <td className="px-4 py-2.5 font-medium text-warm-600">
                        {new Date(record.date).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-charcoal-900">
                          {record.student.firstName} {record.student.lastName}
                        </p>
                        <p className="text-[10px] text-warm-400">{record.student.studentNumber}</p>
                      </td>
                      <td className="px-4 py-2.5 text-warm-600">
                        {record.className}
                        {record.sectionName ? ` / ${record.sectionName}` : ''}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_STYLES[record.status] || 'bg-warm-100'}`}>
                          {record.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-warm-600">
                        {SOURCE_LABELS[record.source] || record.source}
                        {record.deviceName ? ` · ${record.deviceName}` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-warm-600">
                        {record.checkInTime ? new Date(record.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                        {' / '}
                        {record.checkOutTime ? new Date(record.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                      </td>
                      <td className="max-w-[220px] px-4 py-2.5 text-warm-600">
                        {record.correctionReason || '—'}
                      </td>
                    </tr>
                  ))}
                  {(report.records || []).length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-warm-500">
                        No attendance records match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ReportStat({
  label,
  value,
  tone = 'text-charcoal-900',
}: {
  label: string;
  value: string | number;
  tone?: string;
}) {
  return (
    <div className="rounded-2xl border border-warm-200 bg-card p-4 shadow-sm">
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">{label}</p>
      <p className={`mt-1 text-2xl font-black tracking-tight ${tone}`}>{value}</p>
    </div>
  );
}
