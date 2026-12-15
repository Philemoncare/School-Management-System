'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  EyeOff,
  Filter,
  Info,
  Loader2,
  Medal,
  RefreshCw,
  RotateCcw,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  AchievementTimeline,
  AssignmentCompletionChart,
  AttendanceConsistencyChart,
  EmptyBlock,
  formatPercent,
  formatShortDate,
  InsightIcon,
  PerformanceTrendChart,
  SubjectComparisonChart,
  TermComparisonChart,
  TrendPill,
} from './charts';

export type ProgressFilterState = {
  academicYearId?: string;
  termId?: string;
  subjectId?: string;
  from?: string;
  to?: string;
};

interface Props {
  data: any;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  filters: ProgressFilterState;
  onFilterChange: (next: ProgressFilterState) => void;
  title?: string;
  subtitle?: string;
  developmentHref?: string;
  developmentLabel?: string;
}

function Card({
  title,
  description,
  icon,
  action,
  children,
  className = '',
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-warm-100 p-5">
        <div className="flex min-w-0 items-start gap-2.5">
          {icon && <span className="mt-0.5 shrink-0 text-forest-700">{icon}</span>}
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-charcoal-900 sm:text-base">{title}</h2>
            {description && <p className="mt-0.5 text-[11px] font-medium leading-relaxed text-warm-500">{description}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  tone = 'neutral',
  children,
}: {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  tone?: 'neutral' | 'forest' | 'amber' | 'terracotta';
  children?: React.ReactNode;
}) {
  const tones: Record<string, string> = {
    neutral: 'bg-card border-warm-200',
    forest: 'bg-sage-50 border-sage-200',
    amber: 'bg-warning-50 border-warning-200',
    terracotta: 'bg-terracotta-50 border-terracotta-200',
  };
  return (
    <div className={`rounded-2xl border p-4 shadow-xs sm:p-5 ${tones[tone]}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">{label}</p>
        <span className="rounded-lg border border-warm-200/70 bg-card p-1.5 text-forest-700">{icon}</span>
      </div>
      <div className="mt-2 text-2xl font-black tabular-nums tracking-tight text-charcoal-900">{value}</div>
      {children && <div className="mt-2 space-y-1.5 text-[11px] font-medium leading-relaxed text-warm-600">{children}</div>}
    </div>
  );
}

export default function ProgressDashboard({
  data,
  loading = false,
  error = null,
  onRetry,
  filters,
  onFilterChange,
  title = 'Academic Progress',
  subtitle = 'Every figure is calculated from verified assessment scores, published results, attendance registers and assignment submissions.',
  developmentHref,
  developmentLabel = 'Open Development & Feedback',
}: Props) {
  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-warm-200 bg-card py-20 text-center">
        <Loader2 className="animate-spin text-forest-700" size={28} />
        <p className="text-xs font-semibold text-warm-500">Loading verified records…</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-danger-200 bg-danger-50 p-6 text-center">
        <AlertCircle className="mx-auto mb-2 text-danger-600" size={28} />
        <p className="text-sm font-bold text-danger-800">Could not load progress data</p>
        <p className="mx-auto mt-1 max-w-md text-xs font-medium text-danger-700">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white hover:bg-forest-800"
          >
            <RefreshCw size={14} /> Try again
          </button>
        )}
      </div>
    );
  }

  if (!data) return null;

  const { summary, filterOptions, student } = data;
  const selectedYear = filters.academicYearId || data.filters?.academicYearId || '';
  const availableTerms = (filterOptions?.terms || []).filter(
    (term: any) => !selectedYear || term.academicYearId === selectedYear,
  );
  const hasAcademicData = Boolean(summary?.hasAcademicData);
  const position = summary?.classPosition;

  function changeFilter(patch: Partial<ProgressFilterState>) {
    const next: ProgressFilterState = { ...filters, ...patch };
    if (patch.academicYearId !== undefined && patch.academicYearId !== filters.academicYearId) {
      next.termId = '';
    }
    onFilterChange(next);
  }

  function resetFilters() {
    onFilterChange({});
  }

  return (
    <div className="space-y-6">
      {/* Header & filters */}
      <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-black tracking-tight text-charcoal-900 sm:text-2xl">{title}</h1>
              {loading && <Loader2 size={16} className="animate-spin text-forest-700" aria-label="Refreshing progress data" />}
            </div>
            <p className="mt-1 max-w-2xl text-xs font-medium leading-relaxed text-warm-500">{subtitle}</p>
            {student && (
              <p className="mt-2 text-[11px] font-bold uppercase tracking-wide text-forest-700">
                {student.fullName} · {student.className || 'No active class'}
                {student.sectionName ? ` / ${student.sectionName}` : ''}
                {student.academicYearName ? ` · ${student.academicYearName}` : ''}
              </p>
            )}
          </div>
          {developmentHref && (
            <Link
              href={developmentHref}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-2 text-xs font-bold text-forest-800 transition hover:bg-forest-100"
            >
              {developmentLabel} <ArrowRight size={14} />
            </Link>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-warm-100 pt-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block">
            <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
              <Filter size={11} /> Academic year
            </span>
            <select
              value={selectedYear}
              onChange={(event) => changeFilter({ academicYearId: event.target.value })}
              className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
            >
              {(filterOptions?.academicYears || []).length === 0 && <option value="">No academic years</option>}
              {(filterOptions?.academicYears || []).map((year: any) => (
                <option key={year.id} value={year.id}>
                  {year.name}
                  {year.isCurrent ? ' (current)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Term</span>
            <select
              value={filters.termId || ''}
              onChange={(event) => changeFilter({ termId: event.target.value })}
              className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
            >
              <option value="">All terms in year</option>
              {availableTerms.map((term: any) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Subject</span>
            <select
              value={filters.subjectId || ''}
              onChange={(event) => changeFilter({ subjectId: event.target.value })}
              className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
            >
              <option value="">All subjects</option>
              {(filterOptions?.subjects || []).map((subject: any) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">From</span>
            <input
              type="date"
              value={filters.from || ''}
              onChange={(event) => changeFilter({ from: event.target.value })}
              className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
            />
          </label>
          <div className="flex items-end gap-2">
            <label className="block flex-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">To</span>
              <input
                type="date"
                value={filters.to || ''}
                onChange={(event) => changeFilter({ to: event.target.value })}
                className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
              />
            </label>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-warm-200 bg-ivory-50 px-3 text-[11px] font-bold text-warm-600 transition hover:bg-warm-100"
              title="Reset all filters"
            >
              <RotateCcw size={13} /> Reset
            </button>
          </div>
        </div>
        {error && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-[11px] font-semibold text-danger-800">
            <AlertCircle size={14} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Overall average"
          value={hasAcademicData ? formatPercent(summary.overallAverage, 1) : '—'}
          icon={<TrendingUp size={15} />}
          tone="forest"
        >
          {hasAcademicData ? (
            <>
              <TrendPill direction={summary.trend} delta={summary.change} label={summary.trendLabel} />
              <p>
                {summary.change !== null && summary.change !== undefined
                  ? `Previous: ${formatPercent(summary.previousAverage, 1)} · ${summary.change > 0 ? '+' : ''}${summary.change} points change`
                  : 'More than one published period is needed to compare change.'}
              </p>
            </>
          ) : (
            <p>Published results or verified assessment scores will appear here once released by your school.</p>
          )}
        </SummaryCard>

        <SummaryCard
          label="Attendance rate"
          value={data.attendance?.available ? formatPercent(data.attendance.rate, 1) : '—'}
          icon={<CalendarCheck size={15} />}
        >
          {data.attendance?.available ? (
            <>
              <p className="font-bold text-charcoal-800">
                {data.attendance.consistency === 'EXCELLENT'
                  ? 'Excellent consistency'
                  : data.attendance.consistency === 'GOOD'
                    ? 'Good consistency'
                    : data.attendance.consistency === 'NEEDS_ATTENTION'
                      ? 'Needs attention'
                      : 'Low consistency'}
              </p>
              <p>
                {data.attendance.present + data.attendance.late} present/late of {data.attendance.totalRecords} sessions · {data.attendance.absent} absent · {data.attendance.late} late · {data.attendance.excused} excused
              </p>
              {data.attendance.change !== null && data.attendance.change !== undefined && (
                <p className="font-semibold text-charcoal-700">
                  {data.attendance.change > 0 ? '+' : ''}
                  {data.attendance.change} points vs {data.attendance.previousTermName || 'previous term'}
                </p>
              )}
            </>
          ) : (
            <p>Attendance consistency appears after the first register is marked for the selected period.</p>
          )}
        </SummaryCard>

        <SummaryCard
          label="Assignment completion"
          value={data.assignments?.available ? formatPercent(data.assignments.completionRate, 0) : '—'}
          icon={<ClipboardList size={15} />}
        >
          {data.assignments?.available ? (
            <>
              <p>
                {data.assignments.completed} of {data.assignments.total} submitted
              </p>
              <p>
                {data.assignments.pending} pending
                {data.assignments.overdue ? ` · ${data.assignments.overdue} overdue` : ''}
                {data.assignments.late ? ` · ${data.assignments.late} late` : ''}
              </p>
            </>
          ) : (
            <p>Assignments shared by your teachers will appear here with submission status.</p>
          )}
        </SummaryCard>

        <SummaryCard
          label="Class position"
          value={position ? `${position.position}${position.totalStudents ? ` / ${position.totalStudents}` : ''}` : '—'}
          icon={<Medal size={15} />}
          tone={position ? 'amber' : 'neutral'}
        >
          {position ? (
            <p>
              {position.termName ? position.termName : 'Latest published period'} · visible because your school permits position on reports.
            </p>
          ) : summary?.positionPolicyEnabled === false ? (
            <p className="flex items-start gap-1.5">
              <EyeOff size={13} className="mt-0.5 shrink-0" /> Class position is hidden by your school&apos;s reporting policy.
            </p>
          ) : (
            <p>Class position will appear after overall results with ranking are published for this period.</p>
          )}
        </SummaryCard>
      </div>

      {/* Growth indicators */}
      <Card
        title="Growth indicators"
        description="Indicators activate only when real records exist. Missing data never lowers your profile — it simply shows what is not recorded yet."
        icon={<Target size={18} />}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(data.growthIndicators || []).map((indicator: any) => (
            <div
              key={indicator.key}
              className={`rounded-xl border p-3.5 ${
                indicator.available ? 'border-warm-200 bg-ivory-50/50' : 'border-dashed border-warm-200 bg-card'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-charcoal-900">{indicator.label}</p>
                  <p className={`mt-0.5 text-[10px] font-extrabold uppercase tracking-wide ${indicator.available ? 'text-forest-700' : 'text-warm-400'}`}>
                    {indicator.statusLabel}
                  </p>
                </div>
                {indicator.available && indicator.value !== null && indicator.value !== undefined && (
                  <span className="text-base font-black tabular-nums text-charcoal-900">
                    {indicator.key === 'academics' || indicator.key === 'attendance' || indicator.key === 'assignments'
                      ? formatPercent(indicator.value, indicator.key === 'assignments' ? 0 : 1)
                      : indicator.value}
                  </span>
                )}
              </div>
              {indicator.available && indicator.change !== null && indicator.change !== undefined && (
                <div className="mt-2">
                  <TrendPill direction={indicator.direction} delta={indicator.change} />
                </div>
              )}
              <p className="mt-2 text-[11px] font-medium leading-relaxed text-warm-500">{indicator.detail}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Insights */}
      <Card
        title="Personalised insights"
        description="Deterministic observations computed from your verified records — no predictions, estimates or invented scores."
        icon={<Info size={18} />}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(data.insights || []).map((insight: any, index: number) => (
            <div
              key={`${insight.type}-${index}`}
              className={`flex items-start gap-3 rounded-xl border p-3.5 ${
                insight.type === 'attention'
                  ? 'border-terracotta-200 bg-terracotta-50/60'
                  : insight.type === 'strength' || insight.type === 'improvement'
                    ? 'border-sage-200 bg-sage-50/60'
                    : 'border-warm-200 bg-ivory-50/50'
              }`}
            >
              <span className="mt-0.5 shrink-0">
                <InsightIcon type={insight.type} />
              </span>
              <div>
                <p className="text-xs font-bold text-charcoal-900">{insight.title}</p>
                <p className="mt-1 text-[11px] font-medium leading-relaxed text-warm-600">{insight.description}</p>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card
          title="Performance trend"
          description="Verified assessment scores and published subject results over time. Hover or focus a point for exact details."
          icon={<TrendingUp size={18} />}
          className="xl:col-span-2"
        >
          <PerformanceTrendChart points={data.trendPoints || []} />
          {(data.trendPoints || []).length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-4 text-[10px] font-semibold text-warm-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-forest-600" /> Verified score or published result (%)
              </span>
              <span>Showing {data.trendPoints.length} point{data.trendPoints.length === 1 ? '' : 's'} for the selected filters.</span>
            </div>
          )}
        </Card>

        <Card
          title="Subject comparison"
          description="Latest verified score per subject, with a marker showing the previous score where available."
          icon={<BarChart3 size={18} />}
        >
          <SubjectComparisonChart subjects={data.subjectPerformance || []} />
        </Card>

        <Card
          title="Attendance consistency"
          description="Monthly attendance rate across recorded sessions in the selected period."
          icon={<CalendarCheck size={18} />}
        >
          <AttendanceConsistencyChart timeline={data.attendance?.timeline || []} />
        </Card>

        <Card
          title="Term comparison"
          description="Average performance per term from published overall or subject results."
          icon={<BarChart3 size={18} />}
        >
          <TermComparisonChart terms={data.termComparison || []} />
        </Card>

        <Card
          title="Assignment completion"
          description="Published assignments for your class and your recorded submissions."
          icon={<ClipboardList size={18} />}
        >
          <AssignmentCompletionChart summary={data.assignments} />
        </Card>
      </div>

      {/* Subject detail + highlights */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card
          title="Subject-by-subject performance"
          description="Current score, previous comparison and improvement status for each subject with verified records."
          icon={<BookOpen size={18} />}
          className="xl:col-span-2"
        >
          {subjectPerformanceHasData(data.subjectPerformance) ? (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-warm-200 text-left">
                <thead>
                  <tr>
                    {['Subject', 'Current', 'Previous', 'Change', 'Trend', 'Status'].map((heading) => (
                      <th key={heading} className="px-3 py-2 text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm-100">
                  {(data.subjectPerformance || []).map((subject: any) => (
                    <tr key={subject.subjectId} className={subject.needsImprovement ? 'bg-terracotta-50/40' : 'hover:bg-ivory-50/60'}>
                      <td className="px-3 py-3">
                        <p className="text-xs font-bold text-charcoal-900">{subject.subjectName}</p>
                        <p className="text-[10px] font-semibold text-warm-400">
                          {subject.source === 'SUBJECT_RESULT' ? 'Published result' : `${subject.assessmentsCount} verified assessment${subject.assessmentsCount === 1 ? '' : 's'}`}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-xs font-black tabular-nums text-charcoal-900">{formatPercent(subject.currentPercentage, 1)}</td>
                      <td className="px-3 py-3 text-xs font-semibold tabular-nums text-warm-500">{formatPercent(subject.previousPercentage, 1)}</td>
                      <td className={`px-3 py-3 text-xs font-bold tabular-nums ${subject.change === null ? 'text-warm-400' : subject.change > 0 ? 'text-success-700' : subject.change < 0 ? 'text-danger-700' : 'text-warm-600'}`}>
                        {subject.change === null ? '—' : `${subject.change > 0 ? '+' : ''}${subject.change}`}
                      </td>
                      <td className="px-3 py-3">
                        <TrendPill direction={subject.trend} label={subject.trendLabel} />
                      </td>
                      <td className="px-3 py-3">
                        {subject.needsImprovement ? (
                          <span className="rounded-full border border-terracotta-200 bg-terracotta-50 px-2 py-0.5 text-[10px] font-bold text-terracotta-800">
                            Needs improvement
                          </span>
                        ) : subject.currentPercentage === null ? (
                          <span className="text-[10px] font-semibold text-warm-400">No score yet</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-forest-700">
                            <CheckCircle2 size={11} /> On track
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyBlock
              title="No subject results yet"
              description="When your teachers publish subject results or validate assessment scores, each subject will appear here with its trend and comparison."
            />
          )}
        </Card>

        <div className="space-y-6">
          <Card title="Highest & lowest results" icon={<Award size={18} />}>
            {summary.highestResult || summary.lowestResult ? (
              <div className="space-y-3">
                {summary.highestResult && (
                  <div className="rounded-xl border border-sage-200 bg-sage-50/60 p-3">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-forest-700">Highest result</p>
                    <p className="mt-1 text-sm font-bold text-charcoal-900">{summary.highestResult.subjectName}</p>
                    <p className="text-xs font-semibold text-warm-600">
                      {formatPercent(summary.highestResult.percentage, 1)}
                      {summary.highestResult.grade ? ` · Grade ${summary.highestResult.grade}` : ''}
                      {summary.highestResult.termName ? ` · ${summary.highestResult.termName}` : ''}
                    </p>
                  </div>
                )}
                {summary.lowestResult && (
                  <div className="rounded-xl border border-warm-200 bg-ivory-50/60 p-3">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Lowest result</p>
                    <p className="mt-1 text-sm font-bold text-charcoal-900">{summary.lowestResult.subjectName}</p>
                    <p className="text-xs font-semibold text-warm-600">
                      {formatPercent(summary.lowestResult.percentage, 1)}
                      {summary.lowestResult.grade ? ` · Grade ${summary.lowestResult.grade}` : ''}
                      {summary.lowestResult.termName ? ` · ${summary.lowestResult.termName}` : ''}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-xs font-medium leading-relaxed text-warm-500">
                Highest and lowest results will appear once at least one subject result is published.
              </p>
            )}
          </Card>

          <Card title="Best subjects" icon={<Target size={18} />}>
            {(summary.bestSubjects || []).length > 0 ? (
              <ol className="space-y-2">
                {summary.bestSubjects.map((subject: any, index: number) => (
                  <li key={subject.subjectId} className="flex items-center justify-between gap-2 rounded-xl border border-warm-100 bg-ivory-50/50 px-3 py-2">
                    <span className="flex items-center gap-2 text-xs font-bold text-charcoal-900">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-forest-700 text-[10px] font-black text-white">{index + 1}</span>
                      {subject.subjectName}
                    </span>
                    <span className="text-xs font-black tabular-nums text-forest-700">{formatPercent(subject.currentPercentage, 1)}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-xs font-medium leading-relaxed text-warm-500">
                Your strongest subjects will be highlighted when verified scores are available.
              </p>
            )}
          </Card>

          <Card title="Improvement subjects" icon={<TrendingUp size={18} />}>
            {(summary.improvementSubjects || []).length > 0 ? (
              <ul className="space-y-2">
                {summary.improvementSubjects.map((subject: any) => (
                  <li key={subject.subjectId} className="flex items-center justify-between gap-2 rounded-xl border border-sage-100 bg-sage-50/60 px-3 py-2">
                    <span className="text-xs font-bold text-charcoal-900">{subject.subjectName}</span>
                    <span className="text-xs font-black tabular-nums text-forest-700">+{subject.change} pts</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-xs font-medium leading-relaxed text-warm-500">
                Subjects showing improvement will appear when a later result is compared with a previous one.
              </p>
            )}
          </Card>
        </div>
      </div>

      {/* Needs attention */}
      <Card
        title="Subjects needing attention"
        description="Calculated from low current scores or significant declines in verified records. Ask your teacher for feedback and consider setting a personal goal."
        icon={<AlertCircle size={18} />}
      >
        {(summary.subjectsNeedingImprovement || []).length > 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {summary.subjectsNeedingImprovement.map((subject: any) => (
              <div key={subject.subjectId} className="rounded-xl border border-terracotta-200 bg-terracotta-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-charcoal-900">{subject.subjectName}</p>
                  <span className="text-sm font-black tabular-nums text-terracotta-800">{formatPercent(subject.currentPercentage, 1)}</span>
                </div>
                <p className="mt-1 text-[11px] font-medium leading-relaxed text-warm-600">
                  {subject.change !== null && subject.change < 0
                    ? `Down ${Math.abs(subject.change)} points from ${formatPercent(subject.previousPercentage, 1)}.`
                    : 'Below the school attention threshold. Review feedback and practice materials for this subject.'}
                </p>
                <div className="mt-2">
                  <TrendPill direction={subject.trend} delta={subject.change} label={subject.trendLabel} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyBlock
            title="No subjects flagged for improvement"
            description="No published subject currently meets the attention criteria. This does not hide missing data — subjects without verified scores are shown separately above."
          />
        )}
      </Card>

      {/* Recent achievements preview */}
      <Card title="Recent achievements" icon={<Award size={18} />}>
        <AchievementTimeline achievements={data.achievements || []} compact />
      </Card>
    </div>
  );
}

function subjectPerformanceHasData(subjects: any[] | undefined) {
  return Array.isArray(subjects) && subjects.some((subject) => subject.currentPercentage !== null && subject.currentPercentage !== undefined);
}
