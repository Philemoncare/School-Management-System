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
  Info,
  Medal,
  RefreshCw,
  Target,
  TrendingUp,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DateField } from '@/components/ui/date-field';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/input';
import { LoadingSpinner, Spinner } from '@/components/ui/loading-state';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AchievementTimeline,
  AssignmentCompletionChart,
  AttendanceConsistencyChart,
  formatPercent,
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

function Section({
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
    <Card className={className}>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          {icon && <span className="mt-0.5 shrink-0 text-primary">{icon}</span>}
          <div className="min-w-0">
            <CardTitle>{title}</CardTitle>
            {description && <CardDescription className="mt-0.5">{description}</CardDescription>}
          </div>
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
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
    neutral: '',
    forest: 'border-sage-200 bg-sage-50',
    amber: 'border-warning-200 bg-warning-50',
    terracotta: 'border-terracotta-200 bg-terracotta-50',
  };
  return (
    <Card className={`p-4 sm:p-5 ${tones[tone]}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-overline">{label}</p>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-border bg-card text-primary">
          {icon}
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">{value}</p>
      {children && <div className="mt-2 space-y-1.5 text-xs leading-relaxed text-muted-foreground">{children}</div>}
    </Card>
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
      <Card className="p-4 sm:p-6">
        <LoadingSpinner label="Loading verified records…" />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Card className="p-4 sm:p-6">
        <ErrorState
          title="Could not load progress data"
          description={error}
          action={
            onRetry ? (
              <Button
                variant="outline"
                size="sm"
                onClick={onRetry}
                leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              >
                Try again
              </Button>
            ) : undefined
          }
        />
      </Card>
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
  const activeFilterCount = [
    filters.academicYearId,
    filters.termId,
    filters.subjectId,
    filters.from,
    filters.to,
  ].filter(Boolean).length;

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
      <PageHeader
        title={title}
        description={subtitle}
        actions={
          <>
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Spinner />
                Refreshing…
              </span>
            )}
            {developmentHref && (
              <Link
                href={developmentHref}
                className="inline-flex h-9 items-center gap-2 rounded-control border border-input bg-card px-3 text-sm font-medium text-foreground shadow-surface transition-colors hover:border-warm-400 hover:bg-muted"
              >
                {developmentLabel}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </>
        }
      >
        {student && (
          <p className="text-overline text-primary">
            {student.fullName} · {student.className || 'No active class'}
            {student.sectionName ? ` / ${student.sectionName}` : ''}
            {student.academicYearName ? ` · ${student.academicYearName}` : ''}
          </p>
        )}

        <FilterBar className="mt-3" onReset={resetFilters} activeCount={activeFilterCount}>
          <div className="min-w-[180px] flex-1">
            <Select
              label="Academic year"
              value={selectedYear}
              onChange={(event) => changeFilter({ academicYearId: event.target.value })}
              options={
                (filterOptions?.academicYears || []).length === 0
                  ? [{ value: '', label: 'No academic years' }]
                  : (filterOptions?.academicYears || []).map((year: any) => ({
                      value: year.id,
                      label: `${year.name}${year.isCurrent ? ' (current)' : ''}`,
                    }))
              }
            />
          </div>
          <div className="min-w-[180px] flex-1">
            <Select
              label="Term"
              value={filters.termId || ''}
              onChange={(event) => changeFilter({ termId: event.target.value })}
              options={[
                { value: '', label: 'All terms in year' },
                ...availableTerms.map((term: any) => ({ value: term.id, label: term.name })),
              ]}
            />
          </div>
          <div className="min-w-[180px] flex-1">
            <Select
              label="Subject"
              value={filters.subjectId || ''}
              onChange={(event) => changeFilter({ subjectId: event.target.value })}
              options={[
                { value: '', label: 'All subjects' },
                ...(filterOptions?.subjects || []).map((subject: any) => ({
                  value: subject.id,
                  label: subject.name,
                })),
              ]}
            />
          </div>
          <div className="min-w-[160px] flex-1">
            <DateField
              label="From"
              value={filters.from || ''}
              onChange={(value) => changeFilter({ from: value })}
            />
          </div>
          <div className="min-w-[160px] flex-1">
            <DateField label="To" value={filters.to || ''} onChange={(value) => changeFilter({ to: value })} />
          </div>
        </FilterBar>

        {error && (
          <p role="alert" className="mt-3 rounded-control border border-danger-200 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-800">
            {error}
          </p>
        )}
      </PageHeader>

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
              <p className="font-medium text-foreground">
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
                <p className="font-medium text-foreground">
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
              <EyeOff size={13} className="mt-0.5 shrink-0" aria-hidden="true" /> Class position is hidden by your school&apos;s reporting policy.
            </p>
          ) : (
            <p>Class position will appear after overall results with ranking are published for this period.</p>
          )}
        </SummaryCard>
      </div>

      {/* Growth indicators */}
      <Section
        title="Growth indicators"
        description="Indicators activate only when real records exist. Missing data never lowers your profile — it simply shows what is not recorded yet."
        icon={<Target size={18} />}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(data.growthIndicators || []).map((indicator: any) => (
            <div
              key={indicator.key}
              className={`rounded-surface border p-3.5 ${
                indicator.available ? 'border-border bg-muted/40' : 'border-dashed border-border bg-card'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{indicator.label}</p>
                  <p className={`mt-0.5 text-overline ${indicator.available ? 'text-primary' : 'text-muted-foreground'}`}>
                    {indicator.statusLabel}
                  </p>
                </div>
                {indicator.available && indicator.value !== null && indicator.value !== undefined && (
                  <span className="text-base font-semibold tabular-nums text-foreground">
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
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{indicator.detail}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* Insights */}
      <Section
        title="Personalised insights"
        description="Deterministic observations computed from your verified records — no predictions, estimates or invented scores."
        icon={<Info size={18} />}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(data.insights || []).map((insight: any, index: number) => (
            <div
              key={`${insight.type}-${index}`}
              className={`flex items-start gap-3 rounded-surface border p-3.5 ${
                insight.type === 'attention'
                  ? 'border-danger-200 bg-danger-50/60'
                  : insight.type === 'strength' || insight.type === 'improvement'
                    ? 'border-success-200 bg-success-50/60'
                    : 'border-border bg-muted/40'
              }`}
            >
              <span className="mt-0.5 shrink-0">
                <InsightIcon type={insight.type} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{insight.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{insight.description}</p>
              </div>
            </div>
          ))}
        </div>
      </Section>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section
          title="Performance trend"
          description="Verified assessment scores and published subject results over time. Hover or focus a point for exact details."
          icon={<TrendingUp size={18} />}
          className="xl:col-span-2"
        >
          <PerformanceTrendChart points={data.trendPoints || []} />
          {(data.trendPoints || []).length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-forest-600" aria-hidden="true" /> Verified score or published result (%)
              </span>
              <span>Showing {data.trendPoints.length} point{data.trendPoints.length === 1 ? '' : 's'} for the selected filters.</span>
            </div>
          )}
        </Section>

        <Section
          title="Subject comparison"
          description="Latest verified score per subject, with a marker showing the previous score where available."
          icon={<BarChart3 size={18} />}
        >
          <SubjectComparisonChart subjects={data.subjectPerformance || []} />
        </Section>

        <Section
          title="Attendance consistency"
          description="Monthly attendance rate across recorded sessions in the selected period."
          icon={<CalendarCheck size={18} />}
        >
          <AttendanceConsistencyChart timeline={data.attendance?.timeline || []} />
        </Section>

        <Section
          title="Term comparison"
          description="Average performance per term from published overall or subject results."
          icon={<BarChart3 size={18} />}
        >
          <TermComparisonChart terms={data.termComparison || []} />
        </Section>

        <Section
          title="Assignment completion"
          description="Published assignments for your class and your recorded submissions."
          icon={<ClipboardList size={18} />}
        >
          <AssignmentCompletionChart summary={data.assignments} />
        </Section>
      </div>

      {/* Subject detail + highlights */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Section
          title="Subject-by-subject performance"
          description="Current score, previous comparison and improvement status for each subject with verified records."
          icon={<BookOpen size={18} />}
          className="xl:col-span-2"
        >
          {subjectPerformanceHasData(data.subjectPerformance) ? (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    {['Subject', 'Current', 'Previous', 'Change', 'Trend', 'Status'].map((heading) => (
                      <TableHead key={heading}>{heading}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data.subjectPerformance || []).map((subject: any) => (
                    <TableRow
                      key={subject.subjectId}
                      className={subject.needsImprovement ? 'bg-danger-50/40' : undefined}
                    >
                      <TableCell>
                        <p className="text-sm font-semibold text-foreground">{subject.subjectName}</p>
                        <p className="text-xs text-muted-foreground">
                          {subject.source === 'SUBJECT_RESULT'
                            ? 'Published result'
                            : `${subject.assessmentsCount} verified assessment${subject.assessmentsCount === 1 ? '' : 's'}`}
                        </p>
                      </TableCell>
                      <TableCell className="font-semibold tabular-nums">
                        {formatPercent(subject.currentPercentage, 1)}
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {formatPercent(subject.previousPercentage, 1)}
                      </TableCell>
                      <TableCell
                        className={`font-semibold tabular-nums ${
                          subject.change === null
                            ? 'text-muted-foreground'
                            : subject.change > 0
                              ? 'text-success-700'
                              : subject.change < 0
                                ? 'text-danger-700'
                                : 'text-muted-foreground'
                        }`}
                      >
                        {subject.change === null ? '—' : `${subject.change > 0 ? '+' : ''}${subject.change}`}
                      </TableCell>
                      <TableCell>
                        <TrendPill direction={subject.trend} label={subject.trendLabel} />
                      </TableCell>
                      <TableCell>
                        {subject.needsImprovement ? (
                          <Badge variant="error">Needs improvement</Badge>
                        ) : subject.currentPercentage === null ? (
                          <span className="text-xs text-muted-foreground">No score yet</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-success-700">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> On track
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <EmptyState
              title="No subject results yet"
              description="When your teachers publish subject results or validate assessment scores, each subject will appear here with its trend and comparison."
            />
          )}
        </Section>

        <div className="space-y-6">
          <Section title="Highest & lowest results" icon={<Award size={18} />}>
            {summary.highestResult || summary.lowestResult ? (
              <div className="space-y-3">
                {summary.highestResult && (
                  <div className="rounded-surface border border-success-200 bg-success-50/60 p-3">
                    <p className="text-overline text-success-700">Highest result</p>
                    <p className="mt-1 text-sm font-semibold text-foreground">{summary.highestResult.subjectName}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatPercent(summary.highestResult.percentage, 1)}
                      {summary.highestResult.grade ? ` · Grade ${summary.highestResult.grade}` : ''}
                      {summary.highestResult.termName ? ` · ${summary.highestResult.termName}` : ''}
                    </p>
                  </div>
                )}
                {summary.lowestResult && (
                  <div className="rounded-surface border border-border bg-muted/40 p-3">
                    <p className="text-overline">Lowest result</p>
                    <p className="mt-1 text-sm font-semibold text-foreground">{summary.lowestResult.subjectName}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatPercent(summary.lowestResult.percentage, 1)}
                      {summary.lowestResult.grade ? ` · Grade ${summary.lowestResult.grade}` : ''}
                      {summary.lowestResult.termName ? ` · ${summary.lowestResult.termName}` : ''}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <EmptyState
                className="py-6"
                title="No results published yet"
                description="Highest and lowest results will appear once at least one subject result is published."
              />
            )}
          </Section>

          <Section title="Best subjects" icon={<Target size={18} />}>
            {(summary.bestSubjects || []).length > 0 ? (
              <ol className="space-y-2">
                {summary.bestSubjects.map((subject: any, index: number) => (
                  <li
                    key={subject.subjectId}
                    className="flex items-center justify-between gap-2 rounded-surface border border-border bg-muted/40 px-3 py-2"
                  >
                    <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-2xs font-semibold text-primary-foreground">
                        {index + 1}
                      </span>
                      <span className="truncate">{subject.subjectName}</span>
                    </span>
                    <span className="text-sm font-semibold tabular-nums text-primary">
                      {formatPercent(subject.currentPercentage, 1)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState
                className="py-6"
                title="No strongest subjects yet"
                description="Your strongest subjects will be highlighted when verified scores are available."
              />
            )}
          </Section>

          <Section title="Improvement subjects" icon={<TrendingUp size={18} />}>
            {(summary.improvementSubjects || []).length > 0 ? (
              <ul className="space-y-2">
                {summary.improvementSubjects.map((subject: any) => (
                  <li
                    key={subject.subjectId}
                    className="flex items-center justify-between gap-2 rounded-surface border border-success-200 bg-success-50/60 px-3 py-2"
                  >
                    <span className="min-w-0 truncate text-sm font-medium text-foreground">{subject.subjectName}</span>
                    <span className="text-sm font-semibold tabular-nums text-success-700">+{subject.change} pts</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                className="py-6"
                title="No improvement recorded yet"
                description="Subjects showing improvement will appear when a later result is compared with a previous one."
              />
            )}
          </Section>
        </div>
      </div>

      {/* Needs attention */}
      <Section
        title="Subjects needing attention"
        description="Calculated from low current scores or significant declines in verified records. Ask your teacher for feedback and consider setting a personal goal."
        icon={<AlertCircle size={18} />}
      >
        {(summary.subjectsNeedingImprovement || []).length > 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {summary.subjectsNeedingImprovement.map((subject: any) => (
              <div key={subject.subjectId} className="rounded-surface border border-danger-200 bg-danger-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">{subject.subjectName}</p>
                  <span className="text-sm font-semibold tabular-nums text-danger-800">
                    {formatPercent(subject.currentPercentage, 1)}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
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
          <EmptyState
            title="No subjects flagged for improvement"
            description="No published subject currently meets the attention criteria. This does not hide missing data — subjects without verified scores are shown separately above."
          />
        )}
      </Section>

      {/* Recent achievements preview */}
      <Section title="Recent achievements" icon={<Award size={18} />}>
        <AchievementTimeline achievements={data.achievements || []} compact />
      </Section>
    </div>
  );
}

function subjectPerformanceHasData(subjects: any[] | undefined) {
  return Array.isArray(subjects) && subjects.some((subject) => subject.currentPercentage !== null && subject.currentPercentage !== undefined);
}
