'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import {
  AlertCircle,
  BarChart3,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  Smartphone,
  TrendingUp,
  Users,
  X,
  XCircle,
} from 'lucide-react';

type Overview = {
  academicYear: { id: string; name: string };
  term: { id: string; name: string } | null;
  access: {
    restricted: boolean;
    teacherId: string | null;
    assignedClassIds: string[];
    assignedSectionIds: string[];
    assignedSubjectIds: string[];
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
  students: Array<{
    id: string;
    studentId: string;
    name: string;
    studentNumber: string | null;
    photoUrl: string | null;
    classId: string;
    className: string;
    sectionId: string | null;
    sectionName: string | null;
    averagePercentage: number;
    position: number | null;
    totalStudents: number | null;
    remark: string | null;
    attendanceRate: number;
    attendance: any;
    subjectCount: number;
    subjects: Array<{ subject: string; percentage: number; grade: string }>;
  }>;
};

type StudentDetail = {
  student: {
    id: string;
    name: string;
    studentNumber: string;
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
    subjects: Array<{
      subjectId: string;
      subject: string;
      percentage: number;
      grade: string;
      remark: string | null;
    }>;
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
    rawScore: number | null;
    maximumScore: number | null;
    percentage: number;
    recordedAt: string;
  }>;
  assessmentSummary: {
    count: number;
    averagePercentage: number;
    bySubject: Array<{ subject: string; averagePercentage: number; count: number }>;
  };
};

type ShareRecord = {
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
    smsRecipients?: number;
    error?: string;
    message?: string;
  } | null;
  createdAt: string;
};

type ShareResult = {
  share: ShareRecord;
  delivery: {
    sent: boolean;
    status: string;
    message?: string;
    error?: string;
    recipients?: number;
    smsRecipients?: number;
  };
  publicUrl: string;
};

type ScheduleConfig = {
  enabled: boolean;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'TERM';
  channels: string[];
  expiresInDays: number;
  classIds: string[];
  lastRunAt: string | null;
  lastRunTermId: string | null;
};

const FREQUENCIES = [
  { value: 'DAILY', label: 'Daily', hint: 'Every day' },
  { value: 'WEEKLY', label: 'Weekly', hint: 'Every 7 days' },
  { value: 'MONTHLY', label: 'Monthly', hint: 'Every 28 days' },
  { value: 'TERM', label: 'Per term', hint: 'Once per active term' },
];

const PERIODS = [
  { value: 'DAILY', label: 'Daily', hint: 'Today' },
  { value: 'WEEKLY', label: 'Weekly', hint: 'Last 7 days' },
  { value: 'MONTHLY', label: 'Monthly', hint: 'Last 30 days' },
  { value: 'TERM', label: 'Whole term', hint: 'Selected term' },
];

const DASHBOARD_ROLES = ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'];

function toneFor(value: number) {
  if (value >= 70) return 'text-emerald-700 bg-emerald-50 border-emerald-200';
  if (value >= 50) return 'text-amber-700 bg-amber-50 border-amber-200';
  return 'text-rose-700 bg-rose-50 border-rose-200';
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

export default function PerformanceWorkspace({
  allowSharing = false,
  title = 'Student Performance',
  description = 'Whole-student academic performance across subjects, terms, assessments and attendance.',
}: {
  allowSharing?: boolean;
  title?: string;
  description?: string;
}) {
  const [years, setYears] = useState<any[]>([]);
  const [terms, setTerms] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [filters, setFilters] = useState({ academicYearId: '', termId: '', classId: '' });
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [detail, setDetail] = useState<StudentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [sharePeriod, setSharePeriod] = useState('WEEKLY');
  const [shareChannels, setShareChannels] = useState<string[]>(['EMAIL']);
  const [shareExpiry, setShareExpiry] = useState(14);
  const [sharing, setSharing] = useState(false);
  const [shareResult, setShareResult] = useState<ShareResult | null>(null);
  const [shareError, setShareError] = useState('');
  const [shares, setShares] = useState<ShareRecord[]>([]);
  const [sharesError, setSharesError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManageSchedule = allowSharing && (roles.includes('SCHOOL_ADMIN') || roles.includes('PRINCIPAL'));

  const [schedule, setSchedule] = useState<ScheduleConfig | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleError, setScheduleError] = useState('');
  const [scheduleSaved, setScheduleSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([apiFetch('/academic-years'), apiFetch('/classes')])
      .then(([yearData, classData]) => {
        if (cancelled) return;
        const yearList = Array.isArray(yearData) ? yearData : [];
        setYears(yearList);
        setClasses(Array.isArray(classData) ? classData : []);
        const current = yearList.find((year: any) => year.isCurrent) || yearList[0];
        if (current) setFilters((prev) => ({ ...prev, academicYearId: current.id }));
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Unable to load academic years and classes.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!filters.academicYearId) return;
    let cancelled = false;
    apiFetch(`/academic-years/${filters.academicYearId}`)
      .then((data: any) => {
        if (!cancelled) setTerms(Array.isArray(data?.terms) ? data.terms : []);
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [filters.academicYearId]);

  const loadOverview = useCallback(async (silent = false) => {
    if (!filters.academicYearId) return;
    if (!silent) setLoading(true);
    setError('');
    const params = new URLSearchParams();
    if (filters.academicYearId) params.set('academicYearId', filters.academicYearId);
    if (filters.termId) params.set('termId', filters.termId);
    if (filters.classId) params.set('classId', filters.classId);
    try {
      const data = (await apiFetch(`/results/performance/overview?${params.toString()}`)) as Overview;
      setOverview(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load performance overview.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const loadShares = useCallback(async () => {
    if (!allowSharing) return;
    try {
      const data = (await apiFetch('/results/performance/shares')) as ShareRecord[];
      setShares(Array.isArray(data) ? data : []);
      setSharesError('');
    } catch (err: any) {
      setSharesError(err?.message || 'Unable to load shared report links.');
    }
  }, [allowSharing]);

  useEffect(() => {
    void loadShares();
  }, [loadShares]);

  const loadSchedule = useCallback(async () => {
    if (!canManageSchedule) return;
    setScheduleLoading(true);
    try {
      const data = (await apiFetch('/results/performance/report-schedule')) as ScheduleConfig;
      setSchedule(data);
      setScheduleError('');
    } catch (err: any) {
      setScheduleError(err?.message || 'Unable to load the automated report schedule.');
    } finally {
      setScheduleLoading(false);
    }
  }, [canManageSchedule]);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  const saveSchedule = async () => {
    if (!schedule) return;
    setScheduleSaving(true);
    setScheduleError('');
    setScheduleSaved(false);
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
      setScheduleSaved(true);
      setTimeout(() => setScheduleSaved(false), 3000);
    } catch (err: any) {
      setScheduleError(err?.message || 'Unable to save the automated report schedule.');
    } finally {
      setScheduleSaving(false);
    }
  };

  const toggleScheduleChannel = (channel: string) => {
    setSchedule((prev) =>
      prev
        ? {
            ...prev,
            channels: prev.channels.includes(channel)
              ? prev.channels.filter((item) => item !== channel)
              : [...prev.channels, channel],
          }
        : prev,
    );
  };

  const toggleScheduleClass = (classId: string) => {
    setSchedule((prev) =>
      prev
        ? {
            ...prev,
            classIds: prev.classIds.includes(classId)
              ? prev.classIds.filter((item) => item !== classId)
              : [...prev.classIds, classId],
          }
        : prev,
    );
  };

  const openStudent = async (studentId: string) => {
    setSelectedStudentId(studentId);
    setDetail(null);
    setDetailError('');
    setShareResult(null);
    setShareError('');
    setDetailLoading(true);
    const params = new URLSearchParams();
    if (filters.academicYearId) params.set('academicYearId', filters.academicYearId);
    if (filters.termId) params.set('termId', filters.termId);
    try {
      const data = (await apiFetch(
        `/results/performance/students/${studentId}?${params.toString()}`,
      )) as StudentDetail;
      setDetail(data);
      setSharePeriod(filters.termId ? 'TERM' : 'WEEKLY');
    } catch (err: any) {
      setDetailError(err?.message || 'Unable to load this student performance.');
    } finally {
      setDetailLoading(false);
    }
  };

  const closeStudent = () => {
    if (sharing) return;
    setSelectedStudentId(null);
    setDetail(null);
    setDetailError('');
    setShareResult(null);
    setShareError('');
  };

  const createShare = async () => {
    if (!selectedStudentId) return;
    setSharing(true);
    setShareError('');
    setShareResult(null);
    try {
      const result = (await apiFetch('/results/performance/shares', {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedStudentId,
          academicYearId: filters.academicYearId || undefined,
          termId: filters.termId || undefined,
          period: sharePeriod,
          channels: shareChannels,
          expiresInDays: shareExpiry,
        }),
      })) as ShareResult;
      setShareResult(result);
      await loadShares();
    } catch (err: any) {
      setShareError(err?.message || 'Unable to create the performance report share.');
    } finally {
      setSharing(false);
    }
  };

  const revokeShare = async (share: ShareRecord) => {
    if (
      !(await confirmAction({
        title: 'Revoke this private report link?',
        description: 'Guardians will no longer be able to open it.',
        confirmLabel: 'Revoke link',
        variant: 'danger',
      }))
    )
      return;
    try {
      await apiFetch(`/results/performance/shares/${share.id}`, { method: 'DELETE' });
      await loadShares();
    } catch (err: any) {
      setSharesError(err?.message || 'Unable to revoke this link.');
    }
  };

  const copyLink = async (share: { id: string; publicUrl?: string | null }, url?: string) => {
    const value = url || share.publicUrl;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(share.id);
      setTimeout(() => setCopiedId((current) => (current === share.id ? null : current)), 1800);
    } catch {
      setSharesError('Could not copy automatically. Open the link and copy it from the address bar.');
    }
  };

  const toggleChannel = (channel: string) => {
    setShareChannels((prev) =>
      prev.includes(channel) ? prev.filter((item) => item !== channel) : [...prev, channel],
    );
  };

  const selectedYear = useMemo(
    () => years.find((year) => year.id === filters.academicYearId),
    [years, filters.academicYearId],
  );

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-charcoal-900 tracking-tight flex items-center gap-2.5">
            <BarChart3 className="text-forest-700" size={28} />
            {title}
          </h1>
          <p className="text-warm-500 mt-1 font-medium text-sm">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filters.academicYearId}
            onChange={(event) =>
              setFilters((prev) => ({ ...prev, academicYearId: event.target.value, termId: '' }))
            }
            className="rounded-lg border border-warm-200 bg-white px-3 py-2 text-sm text-charcoal-900"
            aria-label="Academic year"
          >
            {years.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name}
              </option>
            ))}
          </select>
          <select
            value={filters.termId}
            onChange={(event) => setFilters((prev) => ({ ...prev, termId: event.target.value }))}
            className="rounded-lg border border-warm-200 bg-white px-3 py-2 text-sm text-charcoal-900"
            aria-label="Term"
          >
            <option value="">Current term</option>
            {terms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.name}
              </option>
            ))}
          </select>
          <select
            value={filters.classId}
            onChange={(event) => setFilters((prev) => ({ ...prev, classId: event.target.value }))}
            className="rounded-lg border border-warm-200 bg-white px-3 py-2 text-sm text-charcoal-900"
            aria-label="Class"
          >
            <option value="">{overview?.access?.restricted ? 'My assigned classes' : 'All classes'}</option>
            {classes
              .filter(
                (klass) =>
                  !overview?.access?.restricted ||
                  overview.access.assignedClassIds.includes(klass.id),
              )
              .map((klass) => (
                <option key={klass.id} value={klass.id}>
                  {klass.name}
                </option>
              ))}
          </select>
          <Button variant="outline" onClick={() => void loadOverview()} disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          </Button>
        </div>
      </div>

      {allowSharing && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-800">
          Open any student to view their whole performance and send a <strong>daily, weekly, monthly or term</strong>{' '}
          PDF report link to their parents by email or SMS. Sending uses the school&apos;s central messaging account.
        </div>
      )}

      {overview?.access?.restricted && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <strong>Teaching access:</strong> you are viewing students in the classes and sections you are assigned to.
          {overview.access.message ? ` ${overview.access.message}` : ''}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !overview ? (
        <div className="p-16 text-center">
          <Loader2 className="animate-spin mx-auto text-forest-700" size={36} />
        </div>
      ) : overview ? (
        <>
          <div className="grid grid-cols-2 xl:grid-cols-5 gap-3">
            {[
              { label: 'Students', value: String(overview.summary.studentCount), icon: Users },
              { label: 'Class Average', value: `${overview.summary.classAverage}%`, icon: TrendingUp },
              { label: 'Attendance', value: `${overview.summary.attendanceRate}%`, icon: CalendarDays },
              { label: 'Strong (70%+)', value: String(overview.summary.topPerformers), icon: CheckCircle2 },
              { label: 'Needs Support', value: String(overview.summary.needsSupport), icon: AlertCircle },
            ].map((card) => (
              <div key={card.label} className="rounded-xl border border-warm-200 bg-card p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-warm-400">{card.label}</p>
                  <card.icon className="w-4 h-4 text-warm-400" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-charcoal-900">{card.value}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2 rounded-xl border border-warm-200 bg-card shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-warm-100 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-charcoal-900">Students — whole performance</h2>
                  <p className="text-[11px] text-warm-500 mt-0.5">
                    {selectedYear?.name || overview.academicYear?.name}
                    {overview.term ? ` · ${overview.term.name}` : ''} · generated {formatDateTime(overview.generatedAt)}
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-warm-500">{overview.students.length} published record(s)</span>
              </div>
              {overview.students.length === 0 ? (
                <div className="p-10 text-center">
                  <FileText className="w-10 h-10 mx-auto text-warm-300" />
                  <p className="mt-3 text-sm font-semibold text-charcoal-900">No published results found</p>
                  <p className="text-xs text-warm-500 mt-1">
                    {overview.access.message ||
                      'Publish results for this term, or choose another year/term to review performance.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-ivory-50/70 text-[10px] uppercase tracking-wide text-warm-500">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-bold">Student</th>
                        <th className="px-4 py-2.5 text-left font-bold">Class</th>
                        <th className="px-4 py-2.5 text-right font-bold">Average</th>
                        <th className="px-4 py-2.5 text-right font-bold">Position</th>
                        <th className="px-4 py-2.5 text-right font-bold">Attendance</th>
                        <th className="px-4 py-2.5 text-right font-bold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-warm-100">
                      {overview.students.map((student) => (
                        <tr key={student.id} className="hover:bg-ivory-50/60">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-charcoal-900">{student.name}</p>
                            <p className="text-[11px] text-warm-500">{student.studentNumber || '—'}</p>
                          </td>
                          <td className="px-4 py-3 text-xs text-warm-600">
                            {student.className}
                            {student.sectionName ? ` · ${student.sectionName}` : ''}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${toneFor(student.averagePercentage)}`}>
                              {student.averagePercentage}%
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right text-xs text-warm-600">
                            {student.position ?? '—'}
                            {student.totalStudents ? ` / ${student.totalStudents}` : ''}
                          </td>
                          <td className="px-4 py-3 text-right text-xs font-semibold text-warm-700">
                            {student.attendance?.total ? `${student.attendanceRate}%` : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button size="sm" variant="outline" onClick={() => void openStudent(student.studentId)}>
                              {allowSharing ? 'View & Send' : 'View'}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-warm-200 bg-card p-5 shadow-sm">
                <h2 className="text-sm font-semibold text-charcoal-900">Subject performance</h2>
                {overview.subjects.length === 0 ? (
                  <p className="mt-3 text-xs text-warm-500">No published subject results yet.</p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {overview.subjects.map((subject) => (
                      <div key={subject.subjectId}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-charcoal-800 truncate pr-2">{subject.subject}</span>
                          <span className="font-semibold text-charcoal-900 shrink-0">{subject.averagePercentage}%</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-warm-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-forest-600"
                            style={{ width: `${Math.min(100, Math.max(0, subject.averagePercentage))}%` }}
                          />
                        </div>
                        <p className="text-[10px] text-warm-400 mt-0.5">
                          {subject.entries} entries · pass rate {subject.passRate}%
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-warm-200 bg-card p-5 shadow-sm">
                <h2 className="text-sm font-semibold text-charcoal-900">Class overview</h2>
                {overview.classes.length === 0 ? (
                  <p className="mt-3 text-xs text-warm-500">No classes to summarise yet.</p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {overview.classes.map((klass) => (
                      <div
                        key={`${klass.classId}:${klass.sectionId || 'all'}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-warm-100 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-charcoal-800 truncate">
                            {klass.className}
                            {klass.sectionName ? ` · ${klass.sectionName}` : ''}
                          </p>
                          <p className="text-[10px] text-warm-400">{klass.studentCount} student(s)</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-bold text-charcoal-900">{klass.averagePercentage}%</p>
                          <p className="text-[10px] text-warm-400">att. {klass.attendanceRate}%</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      ) : null}

      {canManageSchedule && (
        <div className="rounded-xl border border-warm-200 bg-card shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-warm-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-charcoal-900 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-forest-700" />
                Automated guardian reports
              </h2>
              <p className="text-[11px] text-warm-500 mt-0.5">
                Send every eligible student&apos;s performance report to their guardians automatically on a schedule.
                Students without published results, attendance or assessment data are skipped — no empty reports are
                sent, and a student already sent a report for the current window is not sent a duplicate.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void loadSchedule()} disabled={scheduleLoading}>
              {scheduleLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            </Button>
          </div>

          {scheduleError && <div className="px-5 py-3 text-xs text-rose-700 bg-rose-50">{scheduleError}</div>}

          {schedule ? (
            <div className="p-5 space-y-4">
              <label className="flex items-center gap-2.5 text-sm font-semibold text-charcoal-900">
                <input
                  type="checkbox"
                  checked={schedule.enabled}
                  onChange={(event) => setSchedule((prev) => (prev ? { ...prev, enabled: event.target.checked } : prev))}
                  className="w-4 h-4 rounded border-warm-300 text-forest-700 focus:ring-forest-500"
                />
                Enable automated sending
              </label>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500 mb-1.5">Frequency</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {FREQUENCIES.map((frequency) => (
                    <button
                      key={frequency.value}
                      type="button"
                      disabled={!schedule.enabled}
                      onClick={() =>
                        setSchedule((prev) =>
                          prev ? { ...prev, frequency: frequency.value as ScheduleConfig['frequency'] } : prev,
                        )
                      }
                      className={`rounded-lg border px-3 py-2 text-left transition-colors disabled:opacity-50 ${
                        schedule.frequency === frequency.value
                          ? 'border-forest-700 bg-white shadow-sm'
                          : 'border-warm-200 bg-white/60 hover:bg-white'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-charcoal-900">{frequency.label}</span>
                      <span className="block text-[10px] text-warm-400">{frequency.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!schedule.enabled}
                  onClick={() => toggleScheduleChannel('EMAIL')}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    schedule.channels.includes('EMAIL')
                      ? 'border-forest-700 bg-white text-forest-800'
                      : 'border-warm-200 bg-white/50 text-warm-500'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" /> Email
                </button>
                <button
                  type="button"
                  disabled={!schedule.enabled}
                  onClick={() => toggleScheduleChannel('SMS')}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    schedule.channels.includes('SMS')
                      ? 'border-forest-700 bg-white text-forest-800'
                      : 'border-warm-200 bg-white/50 text-warm-500'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" /> SMS link
                </button>
                <label className="ml-auto flex items-center gap-2 text-[11px] text-warm-600">
                  Links expire in
                  <select
                    value={schedule.expiresInDays}
                    disabled={!schedule.enabled}
                    onChange={(event) =>
                      setSchedule((prev) => (prev ? { ...prev, expiresInDays: Number(event.target.value) } : prev))
                    }
                    className="rounded-md border border-warm-200 bg-white px-2 py-1 text-xs disabled:opacity-50"
                  >
                    {[1, 3, 7, 14, 30, 90].map((days) => (
                      <option key={days} value={days}>
                        {days} day{days === 1 ? '' : 's'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500 mb-1.5">
                  Classes (leave empty for the whole school)
                </p>
                <div className="flex flex-wrap gap-2">
                  {classes.map((klass) => (
                    <button
                      key={klass.id}
                      type="button"
                      disabled={!schedule.enabled}
                      onClick={() => toggleScheduleClass(klass.id)}
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                        schedule.classIds.includes(klass.id)
                          ? 'border-forest-700 bg-forest-50 text-forest-800'
                          : 'border-warm-200 bg-white text-warm-600 hover:bg-warm-50'
                      }`}
                    >
                      {klass.name}
                    </button>
                  ))}
                  {classes.length === 0 && <p className="text-[11px] text-warm-400">No classes found.</p>}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <Button onClick={() => void saveSchedule()} disabled={scheduleSaving}>
                  {scheduleSaving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
                  Save schedule
                </Button>
                {scheduleSaved && (
                  <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Saved
                  </span>
                )}
                {schedule.lastRunAt && (
                  <span className="ml-auto text-[10px] text-warm-400">Last run: {formatDateTime(schedule.lastRunAt)}</span>
                )}
              </div>
            </div>
          ) : (
            !scheduleLoading && (
              <p className="px-5 py-6 text-xs text-warm-500">Unable to load the schedule settings.</p>
            )
          )}
        </div>
      )}

      {allowSharing && (
        <div className="rounded-xl border border-warm-200 bg-card shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-warm-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-charcoal-900">Shared report links</h2>
              <p className="text-[11px] text-warm-500 mt-0.5">
                Links expire automatically. Revoke a link at any time to stop access immediately.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void loadShares()}>
              <RefreshCw className="w-3.5 h-3.5" />
            </Button>
          </div>
          {sharesError && <div className="px-5 py-3 text-xs text-rose-700 bg-rose-50">{sharesError}</div>}
          {shares.length === 0 ? (
            <p className="px-5 py-6 text-xs text-warm-500">No performance reports have been shared yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-ivory-50/70 text-[10px] uppercase tracking-wide text-warm-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-bold">Student</th>
                    <th className="px-4 py-2.5 text-left font-bold">Report</th>
                    <th className="px-4 py-2.5 text-left font-bold">Delivery</th>
                    <th className="px-4 py-2.5 text-left font-bold">Expires</th>
                    <th className="px-4 py-2.5 text-right font-bold">Views</th>
                    <th className="px-4 py-2.5 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm-100">
                  {shares.map((share) => (
                    <tr key={share.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-charcoal-900">{share.studentName || 'Student'}</p>
                        <p className="text-[10px] text-warm-400">{formatDateTime(share.createdAt)}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-warm-600">
                        <p className="font-semibold text-charcoal-800">{share.title}</p>
                        <p className="text-[10px] text-warm-400">
                          {share.fromDate} — {share.toDate}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {share.delivery?.sent ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {share.delivery.status}
                            {share.delivery.recipients ? ` · ${share.delivery.recipients} recipient(s)` : ''}
                          </span>
                        ) : share.delivery?.error ? (
                          <span className="text-rose-700" title={share.delivery.error}>
                            Failed: {share.delivery.error.slice(0, 80)}
                          </span>
                        ) : (
                          <span className="text-warm-500">Link only</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            share.status === 'ACTIVE'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : share.status === 'EXPIRED'
                                ? 'border-amber-200 bg-amber-50 text-amber-700'
                                : 'border-rose-200 bg-rose-50 text-rose-700'
                          }`}
                        >
                          {share.status}
                        </span>
                        <p className="text-[10px] text-warm-400 mt-0.5">{formatDateTime(share.expiresAt)}</p>
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-warm-600">{share.viewCount}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {share.publicUrl && share.status === 'ACTIVE' && (
                            <>
                              <button
                                type="button"
                                onClick={() => void copyLink(share)}
                                className="rounded-md border border-warm-200 p-1.5 text-warm-600 hover:bg-warm-50"
                                title="Copy link"
                              >
                                {copiedId === share.id ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <ClipboardCopy className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <a
                                href={share.publicUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-md border border-warm-200 p-1.5 text-warm-600 hover:bg-warm-50"
                                title="Open link"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                              <a
                                href={share.pdfUrl || `${share.publicUrl.replace('/performance/view/', '/api/v1/public/performance/')}/pdf`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-md border border-warm-200 p-1.5 text-warm-600 hover:bg-warm-50"
                                title="Open PDF"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </a>
                            </>
                          )}
                          {share.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => void revokeShare(share)}
                              className="rounded-md border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                              title="Revoke link"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {selectedStudentId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" role="dialog" aria-modal="true">
          <div className="h-full w-full max-w-2xl overflow-y-auto bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-warm-200 bg-white px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-charcoal-900">
                  {detail?.student?.name || 'Student performance'}
                </h2>
                <p className="text-[11px] text-warm-500">
                  {detail
                    ? [
                        detail.student.studentNumber,
                        detail.student.className,
                        detail.student.sectionName,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'Loading whole performance…'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeStudent}
                className="rounded-lg p-2 text-warm-500 hover:bg-warm-100"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {detailLoading && (
                <div className="py-12 text-center">
                  <Loader2 className="w-8 h-8 mx-auto animate-spin text-forest-700" />
                </div>
              )}
              {detailError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                  {detailError}
                </div>
              )}

              {detail && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-warm-200 p-3">
                      <p className="text-[10px] font-bold uppercase text-warm-400">Attendance</p>
                      <p className="mt-1 text-xl font-semibold text-charcoal-900">
                        {detail.attendance?.total ? `${detail.attendance.attendanceRate}%` : '—'}
                      </p>
                      <p className="text-[10px] text-warm-500">
                        {detail.attendance?.present ?? 0} present · {detail.attendance?.absent ?? 0} absent
                      </p>
                    </div>
                    <div className="rounded-xl border border-warm-200 p-3">
                      <p className="text-[10px] font-bold uppercase text-warm-400">Latest standing</p>
                      <p className="mt-1 text-xl font-semibold text-charcoal-900">
                        {detail.history?.[0]?.overall
                          ? `${detail.history[0].overall.averagePercentage}%`
                          : '—'}
                      </p>
                      <p className="text-[10px] text-warm-500">
                        {detail.history?.[0]?.termName || 'No published term yet'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-warm-200 p-3">
                      <p className="text-[10px] font-bold uppercase text-warm-400">Assessments</p>
                      <p className="mt-1 text-xl font-semibold text-charcoal-900">
                        {detail.assessmentSummary?.count
                          ? `${detail.assessmentSummary.averagePercentage}%`
                          : '—'}
                      </p>
                      <p className="text-[10px] text-warm-500">
                        {detail.assessmentSummary?.count ?? 0} recorded score(s)
                      </p>
                    </div>
                  </div>

                  {detail.attendance?.total > 0 && (
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-warm-500 mb-2">
                        Attendance breakdown
                      </h3>
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        {[
                          ['Present', detail.attendance.present],
                          ['Late', detail.attendance.late],
                          ['Left early', detail.attendance.leftEarly],
                          ['Absent', detail.attendance.absent],
                          ['Excused', detail.attendance.excused],
                          ['Authorized absence', detail.attendance.authorizedAbsence],
                        ].map(([label, value]) => (
                          <span key={String(label)} className="rounded-full border border-warm-200 bg-ivory-50 px-2.5 py-1">
                            <span className="font-semibold text-charcoal-800">{String(value)}</span>{' '}
                            <span className="text-warm-500">{label}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-warm-500 mb-2">
                      Result history — whole performance
                    </h3>
                    {detail.history?.length ? (
                      <div className="space-y-3">
                        {detail.history.map((entry) => (
                          <div
                            key={`${entry.academicYearId}:${entry.termId || 'none'}`}
                            className="rounded-xl border border-warm-200 overflow-hidden"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 bg-ivory-50 px-4 py-2.5">
                              <div>
                                <p className="text-xs font-semibold text-charcoal-900">
                                  {entry.academicYear} · {entry.termName}
                                </p>
                                <p className="text-[10px] text-warm-500">
                                  {[entry.className, entry.sectionName].filter(Boolean).join(' · ') || 'Class'}
                                </p>
                              </div>
                              {entry.overall ? (
                                <div className="flex items-center gap-2">
                                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${toneFor(entry.overall.averagePercentage)}`}>
                                    {entry.overall.averagePercentage}%
                                  </span>
                                  {entry.overall.position ? (
                                    <span className="text-[11px] text-warm-500">
                                      Pos {entry.overall.position}
                                      {entry.overall.totalStudents ? `/${entry.overall.totalStudents}` : ''}
                                    </span>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="text-[10px] text-warm-400">Subject results only</span>
                              )}
                            </div>
                            {entry.overall?.remark && (
                              <p className="px-4 pt-2 text-[11px] text-warm-500">{entry.overall.remark}</p>
                            )}
                            {entry.subjects?.length ? (
                              <div className="divide-y divide-warm-100">
                                {entry.subjects.map((subject) => (
                                  <div key={subject.subjectId} className="flex items-center justify-between px-4 py-2">
                                    <span className="text-xs text-charcoal-800">{subject.subject}</span>
                                    <span className="text-xs font-semibold text-charcoal-900">
                                      {subject.percentage}%{' '}
                                      <span className="text-warm-400 font-normal">{subject.grade}</span>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="px-4 py-3 text-xs text-warm-400">No subject results published.</p>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-warm-500">No published results yet.</p>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-warm-500 mb-2">
                      Recent assessments
                    </h3>
                    {detail.assessments?.length ? (
                      <div className="rounded-xl border border-warm-200 divide-y divide-warm-100">
                        {detail.assessments.slice(0, 12).map((row) => (
                          <div key={row.id} className="flex items-center justify-between gap-3 px-4 py-2">
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-charcoal-800 truncate">{row.assessment}</p>
                              <p className="text-[10px] text-warm-400">
                                {row.subject} · {formatDateTime(row.recordedAt)}
                              </p>
                            </div>
                            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold shrink-0 ${toneFor(row.percentage)}`}>
                              {row.percentage}%
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-warm-500">No recorded assessment scores yet.</p>
                    )}
                  </div>

                  {allowSharing && (
                    <div className="rounded-xl border border-forest-200 bg-forest-50/50 p-4 space-y-3">
                      <h3 className="text-sm font-semibold text-charcoal-900 flex items-center gap-2">
                        <Send className="w-4 h-4 text-forest-700" />
                        Send performance report to parents
                      </h3>
                      <p className="text-[11px] text-warm-500">
                        Generates a secure PDF report link and sends it to this student&apos;s linked guardians through
                        the school&apos;s central email/SMS provider.
                      </p>

                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500 mb-1.5">
                          Report period
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {PERIODS.map((period) => (
                            <button
                              key={period.value}
                              type="button"
                              onClick={() => setSharePeriod(period.value)}
                              className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                                sharePeriod === period.value
                                  ? 'border-forest-700 bg-white shadow-sm'
                                  : 'border-warm-200 bg-white/60 hover:bg-white'
                              }`}
                            >
                              <span className="block text-xs font-semibold text-charcoal-900">{period.label}</span>
                              <span className="block text-[10px] text-warm-400">{period.hint}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleChannel('EMAIL')}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            shareChannels.includes('EMAIL')
                              ? 'border-forest-700 bg-white text-forest-800'
                              : 'border-warm-200 bg-white/50 text-warm-500'
                          }`}
                        >
                          <Mail className="w-3.5 h-3.5" /> Email
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleChannel('SMS')}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            shareChannels.includes('SMS')
                              ? 'border-forest-700 bg-white text-forest-800'
                              : 'border-warm-200 bg-white/50 text-warm-500'
                          }`}
                        >
                          <Smartphone className="w-3.5 h-3.5" /> SMS link
                        </button>
                        <label className="ml-auto flex items-center gap-2 text-[11px] text-warm-600">
                          Expires in
                          <select
                            value={shareExpiry}
                            onChange={(event) => setShareExpiry(Number(event.target.value))}
                            className="rounded-md border border-warm-200 bg-white px-2 py-1 text-xs"
                          >
                            {[1, 3, 7, 14, 30, 90].map((days) => (
                              <option key={days} value={days}>
                                {days} day{days === 1 ? '' : 's'}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <p className="text-[10px] text-warm-500">
                        {shareChannels.length === 0
                          ? 'No channel selected: a private link will be created without sending it.'
                          : 'If a guardian has no email/phone on file, that channel is skipped and reported honestly.'}
                      </p>

                      <Button onClick={() => void createShare()} disabled={sharing}>
                        {sharing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Send className="w-4 h-4 mr-2" />}
                        {shareChannels.length === 0 ? 'Create private link' : 'Generate PDF link & send'}
                      </Button>

                      {shareError && (
                        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                          {shareError}
                        </div>
                      )}

                      {shareResult && (
                        <div className="rounded-lg border border-warm-200 bg-white p-3 space-y-2">
                          {shareResult.delivery?.sent ? (
                            <p className="flex items-start gap-1.5 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                              {shareResult.delivery.message ||
                                `Sent to ${shareResult.delivery.recipients ?? 0} guardian recipient(s).`}
                            </p>
                          ) : shareResult.delivery?.error ? (
                            <p className="flex items-start gap-1.5 text-xs font-semibold text-rose-700">
                              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                              {shareResult.delivery.message || shareResult.delivery.error}
                            </p>
                          ) : (
                            <p className="text-xs text-warm-600">{shareResult.delivery?.message}</p>
                          )}
                          <div className="rounded-md bg-ivory-50 border border-warm-200 p-2">
                            <p className="text-[10px] font-bold uppercase text-warm-400 mb-1">Private report link</p>
                            <p className="text-[11px] text-charcoal-800 font-mono break-all">
                              {shareResult.publicUrl}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void copyLink({ id: shareResult.share.id }, shareResult.publicUrl)}
                            >
                              <ClipboardCopy className="w-3.5 h-3.5 mr-1.5" />
                              {copiedId === shareResult.share.id ? 'Copied' : 'Copy link'}
                            </Button>
                            <a
                              href={shareResult.publicUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 px-3 py-1.5 text-xs font-semibold text-charcoal-800 hover:bg-warm-50"
                            >
                              <ExternalLink className="w-3.5 h-3.5" /> Open report
                            </a>
                            <a
                              href={shareResult.share.pdfUrl || `${shareResult.publicUrl.replace('/performance/view/', '/api/v1/public/performance/')}/pdf`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 px-3 py-1.5 text-xs font-semibold text-charcoal-800 hover:bg-warm-50"
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </a>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
