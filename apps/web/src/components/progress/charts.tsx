'use client';

import React, { useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Inbox,
  TrendingDown,
  TrendingUp,
  Minus,
} from 'lucide-react';

export function formatPercent(value: number | null | undefined, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return `${Number(value).toFixed(digits)}%`;
}

export function formatShortDate(value?: string | Date | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function TrendPill({
  direction,
  delta,
  label,
  className = '',
}: {
  direction?: string | null;
  delta?: number | null;
  label?: string | null;
  className?: string;
}) {
  const dir = direction || 'INSUFFICIENT_DATA';
  const tone =
    dir === 'IMPROVING'
      ? 'border-success-200 bg-success-50 text-success-800'
      : dir === 'DECLINING'
        ? 'border-danger-200 bg-danger-50 text-danger-800'
        : dir === 'STABLE'
          ? 'border-sage-200 bg-sage-50 text-forest-800'
          : 'border-warm-200 bg-ivory-50 text-warm-600';
  const Icon = dir === 'IMPROVING' ? TrendingUp : dir === 'DECLINING' ? TrendingDown : dir === 'STABLE' ? Minus : Activity;
  const text =
    label ||
    (dir === 'IMPROVING'
      ? 'Improving'
      : dir === 'DECLINING'
        ? 'Needs attention'
        : dir === 'STABLE'
          ? 'Stable'
          : 'Not enough data');
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${tone} ${className}`}
      title={delta !== null && delta !== undefined ? `Change: ${delta > 0 ? '+' : ''}${delta} points` : undefined}
    >
      <Icon size={12} aria-hidden="true" />
      {text}
      {delta !== null && delta !== undefined && (
        <span className="tabular-nums">
          ({delta > 0 ? '+' : ''}
          {delta})
        </span>
      )}
    </span>
  );
}

function ChartEmpty({ message }: { message: string }) {
  return (
    <div className="flex min-h-[170px] flex-col items-center justify-center rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 px-4 py-8 text-center">
      <Inbox size={26} className="mb-2 text-warm-300" aria-hidden="true" />
      <p className="max-w-sm text-xs font-medium leading-relaxed text-warm-500">{message}</p>
    </div>
  );
}

export function PerformanceTrendChart({
  points,
  emptyMessage = 'No verified assessment scores or published results yet. Your trend line will appear after your teachers publish results for this period.',
}: {
  points: any[];
  emptyMessage?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const width = 760;
  const height = 290;
  const pad = { top: 24, right: 22, bottom: 58, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const safePoints = points || [];
  const xLabelIndexes =
    safePoints.length <= 4
      ? safePoints.map((_: any, i: number) => i)
      : Array.from(new Set([0, Math.floor((safePoints.length - 1) / 2), safePoints.length - 1]));

  if (safePoints.length === 0) {
    return <ChartEmpty message={emptyMessage} />;
  }

  const coords = safePoints.map((point: any, index: number) => {
    const x = safePoints.length === 1 ? pad.left + plotW / 2 : pad.left + (index / (safePoints.length - 1)) * plotW;
    const pct = Math.max(0, Math.min(100, Number(point.percentage) || 0));
    const y = pad.top + plotH - (pct / 100) * plotH;
    return { x, y, point, index };
  });
  const linePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const areaPath = `M ${coords[0].x} ${pad.top + plotH} L ${coords
    .map((c) => `${c.x} ${c.y}`)
    .join(' L ')} L ${coords[coords.length - 1].x} ${pad.top + plotH} Z`;
  const activeCoord = active !== null ? coords[active] : null;

  return (
    <div className="relative w-full overflow-x-auto" onMouseLeave={() => setActive(null)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full min-w-[540px]"
        role="img"
        aria-label={`Performance trend across ${safePoints.length} verified results. Use left and right arrow keys on points for details.`}
      >
        <title>Performance trend</title>
        {[0, 25, 50, 75, 100].map((tick) => {
          const y = pad.top + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#e7e2d8" strokeWidth={1} strokeDasharray={tick === 0 ? undefined : '4 5'} />
              <text x={pad.left - 10} y={y + 4} textAnchor="end" className="fill-warm-400" fontSize="10" fontWeight="700">
                {tick}%
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill="#2f6b4f" opacity="0.08" />
        <polyline points={linePoints} fill="none" stroke="#2f6b4f" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {coords.map(({ x, y, point, index }) => {
          const isActive = active === index;
          return (
            <g
              key={point.id || index}
              tabIndex={0}
              role="button"
              aria-label={`${point.label}: ${formatPercent(point.percentage, 1)} on ${formatShortDate(point.date)}`}
              onMouseEnter={() => setActive(index)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(null)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight') setActive(Math.min(safePoints.length - 1, index + 1));
                if (event.key === 'ArrowLeft') setActive(Math.max(0, index - 1));
              }}
              className="cursor-pointer outline-none"
            >
              <circle cx={x} cy={y} r={isActive ? 7 : 4.5} fill="#ffffff" stroke="#2f6b4f" strokeWidth={isActive ? 3 : 2} />
              <circle cx={x} cy={y} r={12} fill="transparent" />
              <title>
                {`${point.label} · ${point.subjectName}\n${formatPercent(point.percentage, 1)} · ${formatShortDate(point.date)}${point.grade ? ` · ${point.grade}` : ''}`}
              </title>
            </g>
          );
        })}
        {xLabelIndexes.map((i) => {
          const c = coords[i];
          return (
            <text key={i} x={c.x} y={height - 30} textAnchor="middle" className="fill-warm-500" fontSize="10" fontWeight="600">
              {formatShortDate(c.point.date)}
            </text>
          );
        })}
        <text x={pad.left} y={height - 10} className="fill-warm-400" fontSize="9" fontWeight="600">
          {safePoints.length} verified result{safePoints.length === 1 ? '' : 's'}
        </text>
      </svg>
      {activeCoord && (
        <div
          className="pointer-events-none absolute top-2 z-10 w-56 rounded-xl border border-warm-200 bg-card p-3 shadow-lg"
          style={{
            left: `clamp(8px, ${(activeCoord.x / width) * 100}%, calc(100% - 232px))`,
          }}
        >
          <p className="text-[10px] font-extrabold uppercase tracking-wide text-forest-700">{activeCoord.point.type}</p>
          <p className="mt-0.5 text-xs font-bold text-charcoal-900">{activeCoord.point.label}</p>
          <p className="text-[11px] font-semibold text-warm-500">{activeCoord.point.subjectName}</p>
          <div className="mt-2 flex items-center justify-between text-xs font-bold text-charcoal-900">
            <span>{formatPercent(activeCoord.point.percentage, 1)}</span>
            <span className="text-[10px] font-semibold text-warm-400">{formatShortDate(activeCoord.point.date)}</span>
          </div>
          {activeCoord.point.grade && <p className="mt-1 text-[11px] font-semibold text-warm-500">Grade {activeCoord.point.grade}</p>}
        </div>
      )}
    </div>
  );
}

export function SubjectComparisonChart({ subjects }: { subjects: any[] }) {
  const rows = (subjects || []).filter((s) => s.currentPercentage !== null && s.currentPercentage !== undefined);
  if (rows.length === 0) {
    return (
      <ChartEmpty message="Subject comparison appears once at least one subject has a published result or verified assessment score." />
    );
  }
  return (
    <div className="space-y-3" role="list" aria-label="Subject comparison">
      {rows.map((subject) => {
        const value = Math.max(0, Math.min(100, Number(subject.currentPercentage) || 0));
        const previous =
          subject.previousPercentage !== null && subject.previousPercentage !== undefined
            ? Math.max(0, Math.min(100, Number(subject.previousPercentage)))
            : null;
        return (
          <div key={subject.subjectId} role="listitem" className="rounded-xl border border-warm-100 bg-ivory-50/40 p-3">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-charcoal-900">{subject.subjectName}</p>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-warm-400">
                  {subject.source === 'SUBJECT_RESULT' ? 'Published subject result' : 'Verified assessments'} · {subject.assessmentsCount} score{subject.assessmentsCount === 1 ? '' : 's'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-black tabular-nums text-charcoal-900">{formatPercent(subject.currentPercentage, 1)}</span>
                <TrendPill direction={subject.trend} delta={subject.change} label={subject.trendLabel} />
              </div>
            </div>
            <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-warm-100" title={`${subject.subjectName}: ${formatPercent(subject.currentPercentage, 1)}`}>
              <div
                className={`h-full rounded-full ${subject.needsImprovement ? 'bg-terracotta-500' : 'bg-forest-600'}`}
                style={{ width: `${value}%` }}
              />
              {previous !== null && (
                <div
                  className="absolute top-0 h-full w-0.5 bg-charcoal-500/70"
                  style={{ left: `${previous}%` }}
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold text-warm-500">
              <span>
                {previous !== null ? `Previous: ${formatPercent(previous, 1)} (dark marker)` : 'No previous comparison yet'}
              </span>
              {subject.needsImprovement && <span className="text-danger-700">Needs improvement</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AttendanceConsistencyChart({ timeline, emptyMessage }: { timeline: any[]; emptyMessage?: string }) {
  const [active, setActive] = useState<number | null>(null);
  if (!timeline || timeline.length === 0) {
    return (
      <ChartEmpty
        message={emptyMessage || 'Attendance consistency appears after your teacher marks the first register for the selected period.'}
      />
    );
  }
  const width = 720;
  const height = 225;
  const pad = { top: 20, right: 16, bottom: 48, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const step = plotW / timeline.length;
  const barW = Math.min(46, Math.max(14, step * 0.52));
  const activeItem = active !== null ? timeline[active] : null;
  return (
    <div className="relative w-full overflow-x-auto" onMouseLeave={() => setActive(null)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full min-w-[480px]"
        role="img"
        aria-label="Attendance rate by month for the selected period."
      >
        <title>Attendance consistency over time</title>
        {[0, 50, 100].map((tick) => {
          const y = pad.top + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#e7e2d8" strokeDasharray={tick === 0 ? undefined : '4 5'} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="10" fontWeight="700" className="fill-warm-400">
                {tick}%
              </text>
            </g>
          );
        })}
        {timeline.map((item, index) => {
          const rate = Math.max(0, Math.min(100, Number(item.rate) || 0));
          const h = (rate / 100) * plotH;
          const x = pad.left + index * step + (step - barW) / 2;
          const y = pad.top + plotH - h;
          return (
            <g
              key={item.key || index}
              tabIndex={0}
              role="button"
              aria-label={`${item.label}: ${formatPercent(item.rate, 1)}, ${item.present} present, ${item.absent} absent, ${item.late} late, ${item.excused} excused`}
              onMouseEnter={() => setActive(index)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(null)}
              className="cursor-pointer outline-none"
            >
              <rect x={x} y={y} width={barW} height={h} rx={5} fill={active === index ? '#214e3a' : '#3f7d5f'} />
              <text x={x + barW / 2} y={pad.top + plotH + 16} textAnchor="middle" fontSize="10" fontWeight="600" className="fill-warm-500">
                {item.label}
              </text>
              <text x={x + barW / 2} y={Math.max(pad.top + 10, y - 6)} textAnchor="middle" fontSize="9" fontWeight="700" className="fill-charcoal-800">
                {formatPercent(item.rate, 0)}
              </text>
              <title>{`${item.label}: ${formatPercent(item.rate, 1)} attendance`}</title>
            </g>
          );
        })}
      </svg>
      {activeItem && (
        <div className="pointer-events-none absolute right-2 top-2 z-10 w-44 rounded-xl border border-warm-200 bg-card p-3 text-[11px] shadow-lg">
          <p className="font-bold text-charcoal-900">{activeItem.label}</p>
          <p className="mt-0.5 font-semibold text-forest-700">{formatPercent(activeItem.rate, 1)} attendance rate</p>
          <div className="mt-2 grid grid-cols-2 gap-1 font-medium text-warm-600">
            <span>Present: {activeItem.present}</span>
            <span>Late: {activeItem.late}</span>
            <span>Absent: {activeItem.absent}</span>
            <span>Excused: {activeItem.excused}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function TermComparisonChart({ terms }: { terms: any[] }) {
  const rows = (terms || []).filter((term) => term.average !== null && term.average !== undefined);
  if (rows.length === 0) {
    return <ChartEmpty message="Term-by-term comparison will appear after published results exist for one or more terms." />;
  }
  const width = 720;
  const height = 235;
  const pad = { top: 24, right: 18, bottom: 54, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const step = plotW / rows.length;
  const barW = Math.min(72, Math.max(24, step * 0.48));
  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full min-w-[440px]" role="img" aria-label="Average performance by term.">
        <title>Term comparison</title>
        {[0, 50, 100].map((tick) => {
          const y = pad.top + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#e7e2d8" strokeDasharray={tick === 0 ? undefined : '4 5'} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="10" fontWeight="700" className="fill-warm-400">
                {tick}%
              </text>
            </g>
          );
        })}
        {rows.map((term, index) => {
          const avg = Math.max(0, Math.min(100, Number(term.average) || 0));
          const h = (avg / 100) * plotH;
          const x = pad.left + index * step + (step - barW) / 2;
          const y = pad.top + plotH - h;
          const label = term.termName || 'Term';
          return (
            <g key={term.termId || `${term.termName}-${index}`}>
              <rect x={x} y={y} width={barW} height={h} rx={6} fill="#3f7d5f">
                <title>{`${label}: ${formatPercent(term.average, 1)}${term.change !== null && term.change !== undefined ? ` (${term.change > 0 ? '+' : ''}${term.change} points)` : ''}`}</title>
              </rect>
              <text x={x + barW / 2} y={Math.max(pad.top + 11, y - 7)} textAnchor="middle" fontSize="10" fontWeight="700" className="fill-charcoal-900">
                {formatPercent(term.average, 1)}
              </text>
              <text x={x + barW / 2} y={pad.top + plotH + 17} textAnchor="middle" fontSize="10" fontWeight="600" className="fill-warm-500">
                {label}
              </text>
              {term.change !== null && term.change !== undefined && (
                <text
                  x={x + barW / 2}
                  y={pad.top + plotH + 32}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  className={term.change > 0 ? 'fill-success-700' : term.change < 0 ? 'fill-danger-700' : 'fill-warm-500'}
                >
                  {term.change > 0 ? '+' : ''}
                  {term.change} pts
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function AssignmentCompletionChart({ summary }: { summary: any }) {
  if (!summary?.available) {
    return (
      <ChartEmpty message="Assignment completion appears after your teachers publish assignments for your class. Submitted work will be tracked automatically." />
    );
  }
  const rate = Number(summary.completionRate) || 0;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const dash = (Math.max(0, Math.min(100, rate)) / 100) * circumference;
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:justify-center">
      <svg viewBox="0 0 150 150" className="h-36 w-36 shrink-0" role="img" aria-label={`Assignment completion: ${formatPercent(rate, 1)}. ${summary.completed} of ${summary.total} submitted.`}>
        <title>Assignment completion</title>
        <circle cx="75" cy="75" r={radius} fill="none" stroke="#e7e2d8" strokeWidth={16} />
        <circle
          cx="75"
          cy="75"
          r={radius}
          fill="none"
          stroke="#3f7d5f"
          strokeWidth={16}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference - dash}`}
          transform="rotate(-90 75 75)"
        />
        <text x="75" y="72" textAnchor="middle" fontSize="24" fontWeight="800" className="fill-charcoal-900">
          {Math.round(rate)}%
        </text>
        <text x="75" y="91" textAnchor="middle" fontSize="9" fontWeight="700" className="fill-warm-500">
          COMPLETED
        </text>
      </svg>
      <div className="w-full max-w-xs space-y-2">
        <LegendRow label="Submitted" value={summary.completed} tone="bg-forest-600" />
        <LegendRow label="Pending" value={Math.max(0, Number(summary.pending) - Number(summary.overdue || 0))} tone="bg-warning-500" />
        <LegendRow label="Overdue" value={summary.overdue} tone="bg-danger-500" />
        <LegendRow label="Late submissions" value={summary.late} tone="bg-terracotta-500" />
        <p className="pt-1 text-[11px] font-medium leading-relaxed text-warm-500">
          {summary.completed} of {summary.total} published assignment{summary.total === 1 ? '' : 's'} submitted.
        </p>
      </div>
    </div>
  );
}

function LegendRow({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-warm-100 bg-ivory-50/50 px-3 py-1.5">
      <span className="flex items-center gap-2 text-xs font-semibold text-charcoal-800">
        <span className={`h-2.5 w-2.5 rounded-full ${tone}`} aria-hidden="true" />
        {label}
      </span>
      <span className="text-xs font-bold tabular-nums text-charcoal-900">{value ?? 0}</span>
    </div>
  );
}

export function AchievementTimeline({ achievements, compact = false }: { achievements: any[]; compact?: boolean }) {
  if (!achievements || achievements.length === 0) {
    return (
      <ChartEmpty message="Achievements, certificates and extracurricular recognitions published by your school will appear here." />
    );
  }
  return (
    <ol className="relative space-y-4 border-l-2 border-sage-200 pl-5" aria-label="Achievement timeline">
      {(compact ? achievements.slice(0, 3) : achievements).map((item) => (
        <li key={item.id} className="relative">
          <span className="absolute -left-[27px] top-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-card bg-forest-600" aria-hidden="true" />
          <div className="rounded-xl border border-warm-100 bg-ivory-50/50 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="text-sm font-bold text-charcoal-900">{item.title}</p>
              <span className="rounded-full border border-sage-200 bg-sage-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-forest-700">
                {String(item.category || 'OTHER').replace(/_/g, ' ')}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] font-semibold text-warm-500">{formatShortDate(item.achievedOn)}</p>
            {item.description && <p className="mt-1.5 text-xs font-medium leading-relaxed text-warm-600">{item.description}</p>}
            {item.certificateUrl && (
              <a
                href={item.certificateUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 underline hover:text-forest-900"
              >
                View certificate <ExternalLink size={11} />
              </a>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function InsightIcon({ type }: { type: string }) {
  if (type === 'strength' || type === 'improvement') return <Award size={16} className="text-forest-700" aria-hidden="true" />;
  if (type === 'attention') return <TrendingDown size={16} className="text-terracotta-600" aria-hidden="true" />;
  return <BarChart3 size={16} className="text-warm-500" aria-hidden="true" />;
}

export function EmptyBlock({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 px-4 py-8 text-center">
      <CheckCircle2 size={24} className="mb-2 text-warm-300" aria-hidden="true" />
      <p className="text-sm font-bold text-charcoal-900">{title}</p>
      <p className="mt-1 max-w-sm text-xs font-medium leading-relaxed text-warm-500">{description}</p>
    </div>
  );
}
