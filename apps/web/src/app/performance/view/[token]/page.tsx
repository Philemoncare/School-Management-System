'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { API_URL } from '@/lib/api/client';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Download,
  GraduationCap,
  Printer,
  RefreshCw,
  TrendingUp,
  XCircle,
} from 'lucide-react';

type ShareSnapshot = {
  title: string;
  period: string;
  fromDate: string;
  toDate: string;
  generatedAt: string;
  school: {
    name: string;
    brandName?: string | null;
    logo?: string | null;
    motto?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    primaryColor?: string | null;
  };
  student: {
    name: string;
    studentNumber?: string | null;
    className?: string | null;
    sectionName?: string | null;
  };
  academicYear?: { name: string } | null;
  term?: { name: string } | null;
  summary: {
    attendanceRate: number;
    assessmentsCount: number;
    averageScore: number;
    standingAverage: number;
    subjectsCount?: number;
  };
  attendance: {
    total: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    leftEarly?: number;
    authorizedAbsence?: number;
    attendanceRate: number;
  };
  assessments: Array<{
    id: string;
    assessment: string;
    subject: string;
    rawScore?: number | null;
    maximumScore?: number | null;
    percentage: number;
    date?: string | null;
  }>;
  assessmentSummary?: {
    count: number;
    averagePercentage: number;
    bySubject: Array<{ subject: string; averagePercentage: number; count: number }>;
  };
  standing: {
    available: boolean;
    termName?: string | null;
    averagePercentage: number;
    position?: number | null;
    totalStudents?: number | null;
    remark?: string | null;
    subjects: Array<{ subject: string; percentage: number; grade?: string | null; remark?: string | null }>;
  };
  insights: string[];
};

type PublicPayload = {
  token: string;
  period: string;
  expiresAt: string;
  createdAt: string;
  viewCount: number;
  pdfUrl?: string;
  snapshot: ShareSnapshot;
};

function formatDateTime(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function scoreTone(value: number) {
  if (value >= 70) return 'text-emerald-700 bg-emerald-50 border-emerald-200';
  if (value >= 50) return 'text-amber-700 bg-amber-50 border-amber-200';
  return 'text-rose-700 bg-rose-50 border-rose-200';
}

export default function PublicPerformancePage() {
  const params = useParams<{ token: string }>();
  const token = Array.isArray(params?.token) ? params.token[0] : params?.token;
  const [data, setData] = useState<PublicPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`${API_URL}/public/performance/${encodeURIComponent(token)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(body?.message || 'This report link is not available.');
        }
        return body as PublicPayload;
      })
      .then((payload) => {
        if (!cancelled) setData(payload);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Unable to load this report.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  const snapshot = data?.snapshot;
  const accent = useMemo(() => {
    const color = snapshot?.school?.primaryColor || '';
    return /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#174d3c';
  }, [snapshot]);
  const pdfHref = token ? `${API_URL}/public/performance/${encodeURIComponent(token)}/pdf` : '#';

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <div
            className="mx-auto h-11 w-11 animate-spin rounded-full border-4 border-slate-200 border-t-transparent"
            style={{ borderTopColor: accent }}
          />
          <p className="mt-4 text-sm font-medium text-slate-600">Loading performance report…</p>
        </div>
      </div>
    );
  }

  if (error || !snapshot) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-xs">
          <AlertCircle className="w-10 h-10 mx-auto text-rose-500" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">Report unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">{error || 'This report link is not available.'}</p>
          <p className="mt-3 text-xs text-slate-500">
            Links expire automatically for privacy. Contact the school if you need a new link.
          </p>
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="mt-5 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-4 h-4" />
            Try again
          </button>
        </div>
      </div>
    );
  }

  const attendance = snapshot.attendance || ({} as ShareSnapshot['attendance']);
  const standing = snapshot.standing || ({} as ShareSnapshot['standing']);
  const assessments = snapshot.assessments || [];

  return (
    <div className="min-h-screen bg-slate-50 py-6 px-4 print:bg-white print:py-0 print:px-0">
      <style jsx global>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
        }
      `}</style>
      <main className="mx-auto max-w-5xl space-y-5">
        <div className="no-print flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
          >
            <Printer className="w-4 h-4" />
            Print
          </button>
          <a
            href={pdfHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold text-white shadow-xs"
            style={{ backgroundColor: accent }}
          >
            <Download className="w-4 h-4" />
            Open PDF
          </a>
        </div>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs print:border-0 print:shadow-none">
          <div className="h-2 w-full" style={{ backgroundColor: accent }} />
          <div className="p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
              {snapshot.school?.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={snapshot.school.logo}
                  alt={`${snapshot.school.name} logo`}
                  className="h-16 w-16 rounded-xl object-contain border border-slate-100 bg-white p-1"
                />
              ) : (
                <div
                  className="h-16 w-16 rounded-xl flex items-center justify-center text-white"
                  style={{ backgroundColor: accent }}
                >
                  <GraduationCap className="w-8 h-8" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                  {snapshot.school?.brandName || snapshot.school?.name}
                </h1>
                {snapshot.school?.motto && (
                  <p className="text-xs text-slate-500 italic mt-0.5">{snapshot.school.motto}</p>
                )}
                <p className="text-[11px] text-slate-400 mt-1">
                  {[snapshot.school?.address, snapshot.school?.phone, snapshot.school?.email]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="text-left sm:text-right">
                <span
                  className="inline-flex items-center rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white"
                  style={{ backgroundColor: accent }}
                >
                  {snapshot.title}
                </span>
                <p className="mt-2 text-xs text-slate-500">
                  {snapshot.fromDate} - {snapshot.toDate}
                </p>
                <p className="text-[11px] text-slate-400">Generated {formatDateTime(snapshot.generatedAt)}</p>
              </div>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Student</p>
                <p className="text-lg font-bold text-slate-900 mt-0.5">{snapshot.student?.name}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {[
                    snapshot.student?.studentNumber ? `ID ${snapshot.student.studentNumber}` : null,
                    snapshot.student?.className,
                    snapshot.student?.sectionName,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="text-xs text-slate-500 space-y-0.5 sm:text-right">
                {snapshot.academicYear?.name && (
                  <p className="flex sm:justify-end items-center gap-1.5">
                    <CalendarDays className="w-3.5 h-3.5" />
                    {snapshot.academicYear.name}
                    {snapshot.term?.name ? ` · ${snapshot.term.name}` : ''}
                  </p>
                )}
                <p className="flex sm:justify-end items-center gap-1.5">
                  <Clock3 className="w-3.5 h-3.5" />
                  Link expires {formatDateTime(data?.expiresAt)}
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-3 grid-cols-2 lg:grid-cols-4">
              {[
                {
                  label: 'Attendance Rate',
                  value: `${attendance.attendanceRate ?? 0}%`,
                  hint: `${attendance.total ?? 0} sessions`,
                  icon: CheckCircle2,
                },
                {
                  label: 'Period Average',
                  value: `${snapshot.summary?.averageScore ?? 0}%`,
                  hint: `${assessments.length} assessment${assessments.length === 1 ? '' : 's'}`,
                  icon: TrendingUp,
                },
                {
                  label: 'Published Average',
                  value: `${standing.averagePercentage ?? snapshot.summary?.standingAverage ?? 0}%`,
                  hint: standing.position ? `Position ${standing.position}${standing.totalStudents ? ` of ${standing.totalStudents}` : ''}` : 'Term standing',
                  icon: GraduationCap,
                },
                {
                  label: 'Subjects Reviewed',
                  value: String(snapshot.summary?.subjectsCount ?? standing.subjects?.length ?? 0),
                  hint: snapshot.term?.name || snapshot.academicYear?.name || '',
                  icon: CalendarDays,
                },
              ].map((card) => (
                <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{card.label}</p>
                    <card.icon className="w-4 h-4 text-slate-400" />
                  </div>
                  <p className="mt-1.5 text-2xl font-bold text-slate-900">{card.value}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">{card.hint}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {Array.isArray(snapshot.insights) && snapshot.insights.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs print:border-0 print:shadow-none">
            <h2 className="text-sm font-bold text-slate-900">Key insights</h2>
            <ul className="mt-3 space-y-2">
              {snapshot.insights.map((insight, index) => (
                <li key={index} className="flex items-start gap-2 text-sm text-slate-700">
                  <span className="mt-1.5 h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: accent }} />
                  <span>{insight}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs print:border-0 print:shadow-none">
            <h2 className="text-sm font-bold text-slate-900">Attendance breakdown</h2>
            {attendance.total > 0 ? (
              <>
                <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {[
                    { label: 'Present', value: attendance.present, tone: 'text-emerald-700' },
                    { label: 'Late', value: attendance.late, tone: 'text-amber-700' },
                    { label: 'Left early', value: attendance.leftEarly ?? 0, tone: 'text-orange-700' },
                    { label: 'Absent', value: attendance.absent, tone: 'text-rose-700' },
                    { label: 'Excused', value: attendance.excused, tone: 'text-sky-700' },
                    { label: 'Authorized absence', value: attendance.authorizedAbsence ?? 0, tone: 'text-slate-600' },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg border border-slate-200 p-3">
                      <p className={`text-lg font-bold ${item.tone}`}>{item.value}</p>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{item.label}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                    <span>Attendance rate</span>
                    <span className="font-semibold text-slate-800">{attendance.attendanceRate}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(0, attendance.attendanceRate || 0))}%`,
                        backgroundColor: accent,
                      }}
                    />
                  </div>
                </div>
              </>
            ) : (
              <p className="mt-3 text-sm text-slate-500">No attendance sessions were recorded in this period.</p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs print:border-0 print:shadow-none">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Academic standing{standing.termName ? ` - ${standing.termName}` : ''}
              </h2>
              {standing.available ? (
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${scoreTone(standing.averagePercentage || 0)}`}>
                  {standing.averagePercentage}%
                </span>
              ) : null}
            </div>
            {standing.available ? (
              <>
                {standing.remark && <p className="mt-2 text-xs text-slate-500">{standing.remark}</p>}
                {standing.subjects?.length ? (
                  <div className="mt-3 divide-y divide-slate-100">
                    {standing.subjects.map((subject) => (
                      <div key={subject.subject} className="flex items-center justify-between gap-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-800 truncate">{subject.subject}</p>
                          {subject.remark && (
                            <p className="text-[11px] text-slate-400 truncate">{subject.remark}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${scoreTone(subject.percentage)}`}>
                            {subject.percentage}%
                          </span>
                          {subject.grade && (
                            <span className="w-7 text-center text-xs font-bold text-slate-600">{subject.grade}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">No subject results were published for this period.</p>
                )}
              </>
            ) : (
              <p className="mt-3 text-sm text-slate-500">
                No results have been published for this scope yet. Assessment activity for the period is shown below.
              </p>
            )}
          </section>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs print:border-0 print:shadow-none">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Assessments in this period</h2>
            {assessments.length > 0 && (
              <span className="text-xs text-slate-500">
                Average {snapshot.assessmentSummary?.averagePercentage ?? snapshot.summary?.averageScore ?? 0}%
              </span>
            )}
          </div>
          {assessments.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No assessment scores were recorded in this period.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-200">
                    <th className="py-2 pr-3 font-bold">Assessment</th>
                    <th className="py-2 pr-3 font-bold">Subject</th>
                    <th className="py-2 pr-3 font-bold text-right">Score</th>
                    <th className="py-2 pr-3 font-bold text-right">%</th>
                    <th className="py-2 font-bold">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {assessments.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 pr-3 font-medium text-slate-800">{row.assessment}</td>
                      <td className="py-2 pr-3 text-slate-500">{row.subject}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">
                        {row.rawScore ?? '-'}
                        {row.maximumScore ? ` / ${row.maximumScore}` : ''}
                      </td>
                      <td className="py-2 pr-3 text-right">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${scoreTone(row.percentage)}`}>
                          {row.percentage}%
                        </span>
                      </td>
                      <td className="py-2 text-xs text-slate-500 whitespace-nowrap">
                        {row.date ? formatDateTime(row.date) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <footer className="px-2 pb-6 text-center text-[11px] text-slate-400">
          <p className="flex items-center justify-center gap-1.5">
            <XCircle className="w-3 h-3" />
            Private report link · {data?.viewCount ?? 0} view{data?.viewCount === 1 ? '' : 's'} so far
          </p>
          <p className="mt-1">
            This report is confidential and intended for the student&apos;s parent or guardian. Contact{' '}
            {snapshot.school?.name || 'the school'} for any clarification.
          </p>
        </footer>
      </main>
    </div>
  );
}
