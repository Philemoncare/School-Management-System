'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import {
  Users,
  GraduationCap,
  Calendar,
  Activity,
  ArrowRight,
  ShieldCheck,
  Clock,
  AlertCircle,
  Loader2,
  Download,
  Building2,
  Globe,
  DollarSign,
  Layers,
  CreditCard,
  FileSpreadsheet,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';

export default function SchoolOverviewPage() {
  const [data, setData] = useState<any>(null);
  const [school, setSchool] = useState<any>(null);
  const [subscription, setSubscription] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notices, setNotices] = useState<string[]>([]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    const [metricsResult, schoolResult, subscriptionResult] = await Promise.allSettled([
      apiFetch('/schools/dashboard/metrics'),
      apiFetch('/schools/me'),
      apiFetch('/subscriptions/my-subscription'),
    ]);

    const messages: string[] = [];

    if (metricsResult.status === 'fulfilled') {
      setData(metricsResult.value);
    } else {
      setData(null);
      messages.push(
        metricsResult.reason?.message || 'Institutional metrics could not be loaded.',
      );
    }

    if (schoolResult.status === 'fulfilled') {
      setSchool(schoolResult.value);
    } else {
      setSchool(null);
    }

    if (subscriptionResult.status === 'fulfilled') {
      setSubscription(subscriptionResult.value);
    } else {
      setSubscription(null);
    }

    setNotices(messages);
    setError(messages[0] ?? '');
    setLoading(false);
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  function exportReport() {
    if (!data) return;
    const rows: string[][] = [
      ['Section', 'Metric', 'Value'],
      ['Institution', 'Name', school?.name ?? '—'],
      ['Institution', 'Timezone', school?.timezone ?? '—'],
      ['Institution', 'Currency', school?.currency ?? '—'],
      ['Academic', 'Academic year', data?.academicContext?.year ?? '—'],
      ['Academic', 'Current term', data?.academicContext?.term ?? '—'],
      ['Population', 'Active students', String(data?.stats?.students ?? 0)],
      ['Population', 'Active teachers', String(data?.stats?.teachers ?? 0)],
      ['Population', 'Active staff', String(data?.stats?.staff ?? 0)],
      ['Population', 'Active classes', String(data?.stats?.activeClasses ?? 0)],
      ['Attendance', "Today's attendance rate", String(data?.stats?.attendanceRate ?? '0%')],
      ['Finance', 'Total invoiced', String(data?.stats?.totalInvoiced ?? 0)],
      ['Finance', 'Outstanding fees', String(data?.stats?.outstandingFees ?? 0)],
      ['Subscription', 'Plan', subscription?.plan?.name ?? 'No active plan'],
      ['Subscription', 'Status', subscription?.status ?? '—'],
      ['Subscription', 'Renews', subscription?.currentPeriodEnd ?? '—'],
    ];

    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `institution-overview-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-forest-700" />
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Loading institutional overview…
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8 p-4 sm:p-6 lg:p-8">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Building2 className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Institution Intelligence
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            Institutional Overview
          </h1>
          <p className="mt-1 text-xs font-medium text-muted-foreground">
            Comprehensive system health, academic context, and platform entitlement metadata.
          </p>
        </div>

        <Button
          variant="outline"
          onClick={exportReport}
          disabled={!data}
          className="gap-2 font-bold shadow-2xs"
        >
          <FileSpreadsheet size={16} className="text-forest-700" /> Export CSV Report
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} /> {notices.join(' ')}
          </span>
          <Button variant="outline" size="sm" onClick={loadOverview}>
            Try again
          </Button>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Managed Institution Profile Card */}
        <div className="rounded-2xl border border-border/80 bg-card p-6 shadow-2xs sm:p-8">
          <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-forest-700 text-2xl font-extrabold text-white shadow-md">
            {(school?.name ?? 'S').slice(0, 1).toUpperCase()}
          </div>
          <h2 className="text-xl font-bold text-foreground">
            {school?.name ?? 'School profile unavailable'}
          </h2>
          <p className="mt-1 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
            Managed Institution Workspace
          </p>

          <div className="mt-8 space-y-4">
            <DetailRow
              label="System Status"
              value={error ? 'Metrics Unavailable' : 'Operational'}
              color={error ? 'text-danger-600' : 'text-success-600'}
            />
            <DetailRow label="Academic Year" value={data?.academicContext?.year ?? 'Not configured'} />
            <DetailRow label="Current Term" value={data?.academicContext?.term ?? 'Not configured'} />
            <DetailRow label="Timezone" value={school?.timezone ?? 'UTC'} />
            <DetailRow label="Primary Currency" value={school?.currency ?? 'GH₵'} />
          </div>
        </div>

        {/* Operational Stats Grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-2">
          <OverviewCard
            title="Total Student Population"
            value={data?.stats?.students || 0}
            sub="Active admitted learners"
            icon={<Users className="w-5 h-5 text-forest-700" />}
            link="/dashboard/students"
          />
          <OverviewCard
            title="Academic Staff"
            value={data?.stats?.teachers || 0}
            sub="Active teaching staff"
            icon={<GraduationCap className="w-5 h-5 text-terracotta-600" />}
            link="/dashboard/teachers"
          />
          <OverviewCard
            title="Active Class Streams"
            value={data?.stats?.activeClasses || 0}
            sub="Configured classroom streams"
            icon={<Calendar className="w-5 h-5 text-emerald-600" />}
            link="/dashboard/academics/classes"
          />
          <OverviewCard
            title="Today's Attendance Rate"
            value={data?.stats?.attendanceRate || '0%'}
            sub="Daily roll call compliance"
            icon={<Activity className="w-5 h-5 text-amber-600" />}
            link="/dashboard/attendance"
          />
        </div>
      </div>

      {/* Subscription Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-charcoal-950 p-6 text-white shadow-md sm:p-8">
        <div className="relative z-10 flex flex-col justify-between gap-6 md:flex-row md:items-center">
          <div className="max-w-xl">
            <div className="mb-4 flex items-center gap-2">
              <ShieldCheck className="text-forest-400" size={28} />
              <span className="rounded-full border border-forest-600 bg-forest-900/80 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-sage-200">
                Platform Subscription Entitlement
              </span>
            </div>
            <h3 className="mb-2 text-2xl font-black text-white sm:text-3xl">
              {subscription?.plan?.name ?? 'Active Institution Plan'}
            </h3>
            <p className="text-xs font-medium leading-relaxed text-warm-300">
              {subscription
                ? `Subscription Status: ${String(subscription.status).replace(/_/g, ' ').toUpperCase()}${
                    subscription.currentPeriodEnd
                      ? ` • Renewal Date: ${new Date(
                          subscription.currentPeriodEnd,
                        ).toLocaleDateString()}`
                      : ''
                  }`
                : 'This institution is operating under an active workspace license. Visit billing to view or manage entitlements.'}
            </p>
          </div>
          <div className="flex shrink-0 gap-3">
            <Link
              href="/dashboard/billing"
              className="rounded-xl bg-white px-5 py-3 text-xs font-bold uppercase tracking-wider text-charcoal-900 transition-colors hover:bg-warm-100 shadow-sm"
            >
              Manage Subscription
            </Link>
          </div>
        </div>
        <div className="absolute right-0 top-0 h-64 w-64 -translate-y-1/2 translate-x-1/2 rounded-full bg-forest-600/10 blur-3xl" />
      </div>
    </div>
  );
}

function DetailRow({ label, value, color = 'text-foreground' }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/40 pb-3 last:border-0 last:pb-0">
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className={`truncate text-xs font-extrabold ${color}`}>{value || '—'}</span>
    </div>
  );
}

function OverviewCard({ title, value, sub, icon, link }: { title: string; value: string | number; sub: string; icon: React.ReactNode; link: string }) {
  return (
    <Link
      href={link}
      className="group flex flex-col justify-between rounded-2xl border border-border/80 bg-card p-6 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-forest-500/40 hover:shadow-md"
    >
      <div>
        <div className="mb-4 flex items-start justify-between">
          <div className="rounded-xl bg-muted/60 p-3 transition-transform duration-200 group-hover:scale-110">
            {icon}
          </div>
          <div className="p-1.5 text-muted-foreground transition-colors group-hover:text-forest-700">
            <ArrowRight size={18} />
          </div>
        </div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{title}</p>
        <p className="mt-1 text-3xl font-extrabold text-foreground">{value ?? '0'}</p>
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
        <Clock size={12} /> {sub}
      </p>
    </Link>
  );
}
