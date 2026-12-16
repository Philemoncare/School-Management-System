'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarClock,
  ClipboardList,
  Clock,
  CreditCard,
  GraduationCap,
  MessageSquare,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatGhs, formatGhsPesewas } from '@/lib/format/money';

function relativeTime(value: string) {
  if (!value) return '—';
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.max(1, Math.floor(diff / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function SuperAdminDashboard() {
  const [metrics, setMetrics] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [queues, setQueues] = useState<any>(null);
  const [billingSummary, setBillingSummary] = useState<any>(null);
  const [attendanceAlerts, setAttendanceAlerts] = useState<any>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [appliedRange, setAppliedRange] = useState({ from: '', to: '' });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadAll = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      const rangeQuery = new URLSearchParams();
      if (appliedRange.from) rangeQuery.set('from', appliedRange.from);
      if (appliedRange.to) rangeQuery.set('to', appliedRange.to);
      const rangeSuffix = rangeQuery.toString() ? `?${rangeQuery.toString()}` : '';
      const [metricsData, healthData, queueData, subscriptionsData, alertsData] = await Promise.all([
        apiFetch(`/super-admin/dashboard/metrics${rangeSuffix}`),
        apiFetch('/super-admin/monitoring/health'),
        apiFetch('/super-admin/monitoring/queues'),
        apiFetch('/super-admin/subscriptions?take=1').catch(() => null),
        apiFetch('/super-admin/attendance/notifications/overview?days=30').catch(() => null),
      ]);
      setMetrics(metricsData);
      setHealth(healthData);
      setQueues(queueData);
      setBillingSummary(subscriptionsData?.summary ?? null);
      setAttendanceAlerts(alertsData);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Unable to load platform metrics');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [appliedRange]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadAll(true), 500);
    };
    window.addEventListener('schoolma:platform-billing-updated', refresh);
    const interval = setInterval(refresh, 30000);
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener('schoolma:platform-billing-updated', refresh);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadAll]);

  const maxGrowth = Math.max(1, ...(metrics?.monthlyGrowth || []).map((item: any) => item.count));
  const summary = billingSummary || {};
  const revenueDisplay =
    summary.revenuePesewas !== undefined
      ? formatGhsPesewas(summary.revenuePesewas)
      : `${metrics?.revenue?.currency || 'GHS'} ${Number(metrics?.revenue?.mrr || 0).toLocaleString()}`;

  if (loading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm font-medium text-warm-500">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-forest-600 border-t-transparent" />
        Loading platform overview…
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-forest-700">
            Platform overview
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-charcoal-900">
            Super Admin
          </h1>
          <p className="mt-1 text-sm font-medium text-warm-500">
            Monitor schools, subscriptions, payments, and platform infrastructure.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadAll(true)}
            disabled={refreshing}
            leftIcon={<RefreshCw size={14} className={refreshing ? 'animate-spin' : undefined} />}
          >
            Refresh
          </Button>
          <Link href="/super-admin/schools?action=provision">
            <Button size="sm" leftIcon={<Plus size={15} />}>
              Provision School
            </Button>
          </Link>
        </div>
      </div>

      <form
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-warm-200 bg-card p-4 shadow-xs"
        onSubmit={(event) => {
          event.preventDefault();
          if (fromDate && toDate && fromDate > toDate) {
            setError('The start date must be on or before the end date.');
            return;
          }
          setError('');
          setAppliedRange({ from: fromDate, to: toDate });
        }}
      >
        <label className="text-xs font-semibold text-charcoal-800">
          From
          <input
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className="mt-1 block h-9 rounded-lg border border-warm-300 bg-card px-2.5 text-xs font-medium text-charcoal-900"
          />
        </label>
        <label className="text-xs font-semibold text-charcoal-800">
          To
          <input
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className="mt-1 block h-9 rounded-lg border border-warm-300 bg-card px-2.5 text-xs font-medium text-charcoal-900"
          />
        </label>
        <Button type="submit" size="sm" variant="outline">
          Apply range
        </Button>
        {(fromDate || toDate || appliedRange.from || appliedRange.to) && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setFromDate('');
              setToDate('');
              setAppliedRange({ from: '', to: '' });
            }}
          >
            Clear
          </Button>
        )}
        <span className="ml-auto text-[11px] font-medium text-warm-500">
          {appliedRange.from || appliedRange.to
            ? 'School metrics reflect the selected date range; live infrastructure health is always current.'
            : 'Showing all-time metrics.'}
        </span>
      </form>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle size={16} /> {error}
          </span>
          <Button variant="outline" size="sm" onClick={() => loadAll(true)}>
            Retry
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="Active Schools"
          value={metrics?.schools?.active ?? 0}
          subtitle={`${metrics?.schools?.total ?? 0} total · ${metrics?.schools?.suspended ?? 0} suspended`}
          icon={<Building2 className="h-4 w-4" />}
          href="/super-admin/schools"
        />
        <KpiCard
          title="Platform Users"
          value={metrics?.users?.total ?? 0}
          subtitle={`${metrics?.users?.active ?? 0} active accounts`}
          icon={<Users className="h-4 w-4" />}
          href="/super-admin/users"
        />
        <KpiCard
          title="Students"
          value={metrics?.students?.total ?? 0}
          subtitle="Student records across all schools"
          icon={<GraduationCap className="h-4 w-4" />}
          href="/super-admin/schools"
        />
        <KpiCard
          title="Teachers"
          value={metrics?.teachers?.total ?? 0}
          subtitle="Teacher records across all schools"
          icon={<Users className="h-4 w-4" />}
          href="/super-admin/schools"
        />
        <KpiCard
          title="SMS Delivered"
          value={metrics?.sms?.delivered ?? 0}
          subtitle={`${metrics?.sms?.total ?? 0} attempts · ${metrics?.sms?.failed ?? 0} failed`}
          icon={<MessageSquare className="h-4 w-4" />}
          href="/super-admin/sms"
          tone={Number(metrics?.sms?.failed || 0) > 0 ? 'warning' : 'default'}
        />
        <KpiCard
          title="Central SMS Balance"
          value={metrics?.sms?.centralBalance ?? 'Not synced'}
          subtitle={
            metrics?.sms?.centralBalanceError
              ? 'Balance check failed'
              : metrics?.sms?.gatewayConfigured
                ? 'Platform Arkesel gateway'
                : 'Gateway not configured'
          }
          icon={<Wallet className="h-4 w-4" />}
          href="/super-admin/sms"
          tone={metrics?.sms?.lowBalance ? 'warning' : 'default'}
        />
        <KpiCard
          title="Pending Approvals"
          value={metrics?.schools?.pending ?? 0}
          subtitle="Schools awaiting review"
          icon={<ClipboardList className="h-4 w-4" />}
          href="/super-admin/schools?status=PENDING"
          tone="warning"
        />
        <KpiCard
          title="System Health"
          value={
            health?.status === 'ok'
              ? 'Healthy'
              : health?.status === 'degraded'
                ? 'Degraded'
                : 'Offline'
          }
          subtitle={`Database latency ${health?.databaseLatencyMs ?? 0}ms`}
          icon={<Zap className="h-4 w-4" />}
          href="/super-admin/monitoring"
          tone={health?.status === 'ok' ? 'success' : 'warning'}
        />
      </div>

      {(metrics?.alerts?.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-warning-200 bg-warning-50/50 p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
              <AlertTriangle size={15} className="text-warning-700" /> System alerts
            </h2>
            <span className="text-[11px] font-semibold text-warning-800">
              {metrics.alerts.length} active
            </span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
            {(metrics.alerts as any[]).map((alert) => (
              <Link
                key={alert.id}
                href={alert.href || '/super-admin/monitoring'}
                className="flex items-start justify-between gap-3 rounded-xl border border-warning-200 bg-card px-3 py-2.5 transition-colors hover:border-warning-400"
              >
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-charcoal-900">{alert.title}</span>
                  <span className="mt-0.5 block text-[11px] font-medium text-warm-500">{alert.description}</span>
                </span>
                <span className="shrink-0 rounded-full border border-warning-200 bg-warning-50 px-2 py-0.5 text-[10px] font-bold uppercase text-warning-800">
                  {alert.severity}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-charcoal-900">Subscriptions &amp; Billing</h2>
            <p className="text-xs font-medium text-warm-500">
              Live snapshot across all schools. Updates automatically when payments are verified.
            </p>
          </div>
          <Link
            href="/super-admin/subscriptions"
            className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700 hover:underline"
          >
            View all <ArrowRight size={13} />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <BillingTile
            label="Subscribed Schools"
            value={summary.totalSubscribedSchools ?? summary.totalSubscriptions ?? 0}
            icon={<Building2 size={15} />}
            href="/super-admin/subscriptions"
          />
          <BillingTile
            label="Active"
            value={summary.active ?? summary.scopedActive ?? 0}
            tone="success"
            icon={<TrendingUp size={15} />}
            href="/super-admin/subscriptions?status=ACTIVE"
          />
          <BillingTile
            label="Expired"
            value={summary.expired ?? summary.scopedExpired ?? 0}
            tone="danger"
            icon={<Clock size={15} />}
            href="/super-admin/subscriptions?status=EXPIRED"
          />
          <BillingTile
            label="Pending Payments"
            value={summary.pendingPayments ?? 0}
            tone="warning"
            icon={<CreditCard size={15} />}
            href="/super-admin/payments?status=PENDING"
          />
          <BillingTile
            label="Cancelled"
            value={summary.cancelled ?? summary.scopedCancelled ?? 0}
            icon={<AlertTriangle size={15} />}
            href="/super-admin/subscriptions?status=CANCELLED"
          />
          <BillingTile
            label="Upcoming Renewals"
            value={summary.upcomingRenewals ?? 0}
            icon={<CalendarClock size={15} />}
            href="/super-admin/subscriptions"
          />
          <BillingTile
            label="Subscription Revenue"
            value={revenueDisplay}
            tone="success"
            icon={<Wallet size={15} />}
            href="/super-admin/payments"
          />
          <BillingTile
            label="Past Due / Trialing"
            value={(summary.pastDue ?? 0) + (summary.trialing ?? 0)}
            tone="warning"
            icon={<Activity size={15} />}
            href="/super-admin/subscriptions"
          />
          <BillingTile
            label="Outstanding Payments"
            value={formatGhs(metrics?.revenue?.outstanding || 0)}
            tone={Number(metrics?.revenue?.outstanding || 0) > 0 ? 'warning' : 'default'}
            icon={<CreditCard size={15} />}
            href="/super-admin/payments?status=OVERDUE"
          />
        </div>
      </section>

      {attendanceAlerts && (
        <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-charcoal-900">Attendance notifications · last 30 days</h2>
              <p className="text-xs font-medium text-warm-500">Platform-wide guardian alert delivery and SMS usage</p>
            </div>
            <Link href="/super-admin/attendance/notifications" className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700 hover:underline">
              Monitor <ArrowRight size={13} />
            </Link>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <BillingTile label="Total alerts" value={attendanceAlerts.totals?.notifications ?? 0} icon={<Activity size={15} />} href="/super-admin/attendance/notifications" />
            <BillingTile label="Delivered" value={attendanceAlerts.totals?.byStatus?.DELIVERED ?? 0} tone="success" icon={<TrendingUp size={15} />} href="/super-admin/attendance/notifications" />
            <BillingTile label="Failed" value={attendanceAlerts.totals?.byStatus?.FAILED ?? 0} tone="danger" icon={<AlertTriangle size={15} />} href="/super-admin/attendance/notifications" />
            <BillingTile label="SMS credits used" value={attendanceAlerts.totals?.smsCreditsUsed ?? 0} icon={<Wallet size={15} />} href="/super-admin/attendance/notifications" />
            <BillingTile label="Schools with alerts" value={(attendanceAlerts.schoolsWithAlerts || []).length} icon={<Building2 size={15} />} href="/super-admin/attendance/notifications" />
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
                  <TrendingUp className="h-4 w-4 text-forest-700" /> School onboarding growth
                </h3>
                <p className="mt-0.5 text-xs font-medium text-warm-500">
                  Monthly school registrations across the platform
                </p>
              </div>
              <span className="text-[11px] font-semibold text-warm-500">Last 6 months</span>
            </div>

            <div className="mt-5 flex h-[220px] items-end justify-around gap-2 rounded-xl border border-warm-200/70 bg-ivory-50 px-4 pb-6 pt-5">
              {(metrics?.monthlyGrowth || []).map((item: any) => (
                <div
                  key={item.month}
                  className="group flex h-full flex-1 flex-col items-center justify-end gap-2"
                >
                  <span className="text-[10px] font-semibold text-charcoal-700">
                    {item.count}
                  </span>
                  <div
                    className="w-8 rounded-t-md bg-forest-700 transition-colors group-hover:bg-forest-600 sm:w-11"
                    style={{ height: `${Math.max(8, (item.count / maxGrowth) * 100)}%` }}
                  />
                  <span className="text-[10px] font-medium uppercase text-warm-500">
                    {item.month}
                  </span>
                </div>
              ))}
              {(!metrics?.monthlyGrowth || metrics.monthlyGrowth.length === 0) && (
                <p className="my-auto text-xs font-medium text-warm-500">
                  No registration history recorded yet.
                </p>
              )}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <RecentSchoolsCard schools={metrics?.recentSchools || []} />
            <SecurityAlertsCard events={metrics?.recentSecurityEvents || []} />
          </div>
        </div>

        <div className="space-y-6">
          <SystemHealthCard health={health} />
          <QueueStatusCard queues={queues} />

          <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-warm-500">
              Quick links
            </h3>
            <div className="mt-3 space-y-2">
              <QuickLink
                href="/super-admin/payments"
                icon={<CreditCard size={16} />}
                label="Payments & Transactions"
                detail={`${metrics?.revenue?.currency || 'GHS'} ${Number(metrics?.revenue?.mrr || 0).toLocaleString()} MRR`}
              />
              <QuickLink
                href="/super-admin/subscriptions"
                icon={<Zap size={16} />}
                label="Subscriptions & Billing"
                detail={`${summary.active ?? metrics?.subscriptions?.active ?? 0} active subscriptions`}
              />
              <QuickLink
                href="/super-admin/departments"
                icon={<Building2 size={16} />}
                label="School Departments"
                detail="Academic and administrative departments"
              />
              <QuickLink
                href="/super-admin/audit"
                icon={<ShieldCheck size={16} />}
                label="Activity Logs"
                detail={`${metrics?.recentAuditLogs?.length ?? 0} recent audit actions`}
              />
            </div>
          </section>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs xl:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
                <CreditCard className="h-4 w-4 text-forest-700" /> Recent payment transactions
              </h3>
              <p className="mt-0.5 text-xs font-medium text-warm-500">
                Latest platform payments recorded in the selected period
              </p>
            </div>
            <Link href="/super-admin/payments" className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700 hover:underline">
              View all <ArrowRight size={13} />
            </Link>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead>
                <tr className="border-b border-warm-200 text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">School</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3">Provider</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 text-right">Date</th>
                </tr>
              </thead>
              <tbody>
                {(metrics?.recentTransactions || []).map((tx: any) => (
                  <tr key={tx.id} className="border-b border-warm-100 last:border-0">
                    <td className="py-2.5 pr-3 font-semibold text-charcoal-900">
                      {tx.paymentReference || tx.externalReference || tx.id.slice(0, 8)}
                    </td>
                    <td className="py-2.5 pr-3 text-charcoal-700">{tx.school?.name || '—'}</td>
                    <td className="py-2.5 pr-3 text-charcoal-700">{tx.plan?.name || '—'}</td>
                    <td className="py-2.5 pr-3 text-charcoal-700">
                      {tx.provider || '—'}{tx.mode ? ` / ${tx.mode}` : ''}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded-full border border-warm-200 bg-ivory-50 px-2 py-0.5 text-[10px] font-bold uppercase text-charcoal-700">
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-charcoal-900">
                      {formatGhsPesewas(tx.amountPesewas)}
                    </td>
                    <td className="py-2.5 text-right text-warm-500">
                      {tx.paymentDate ? new Date(tx.paymentDate).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))}
                {(metrics?.recentTransactions?.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs font-medium text-warm-500">
                      No payment transactions recorded in this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
              <Activity className="h-4 w-4 text-forest-700" /> Recent platform activity
            </h3>
            <Link href="/super-admin/audit" className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700 hover:underline">
              Audit log <ArrowRight size={13} />
            </Link>
          </div>
          <div className="mt-3 space-y-2">
            {(metrics?.recentAuditLogs || []).slice(0, 8).map((log: any) => (
              <div key={log.id} className="rounded-xl border border-warm-200/70 bg-ivory-50/60 px-3 py-2.5">
                <p className="truncate text-xs font-semibold text-charcoal-900">
                  {String(log.action || '').replace(/_/g, ' ')}
                </p>
                <p className="mt-0.5 truncate text-[11px] font-medium text-warm-500">
                  {log.actor?.email || log.userId || 'System'} · {relativeTime(log.createdAt)}
                </p>
              </div>
            ))}
            {(metrics?.recentAuditLogs?.length ?? 0) === 0 && (
              <p className="py-6 text-center text-xs font-medium text-warm-500">
                No audit activity recorded in this period.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  icon,
  href,
  tone = 'default',
}: {
  title: string;
  value: React.ReactNode;
  subtitle?: string;
  icon: React.ReactNode;
  href: string;
  tone?: 'default' | 'warning' | 'success';
}) {
  const toneClass =
    tone === 'warning'
      ? 'bg-warning-50 text-warning-800 border-warning-200'
      : tone === 'success'
        ? 'bg-success-50 text-success-800 border-success-200'
        : 'bg-forest-50 text-forest-700 border-forest-200';
  return (
    <Link
      href={href}
      className="group rounded-2xl border border-warm-200 bg-card p-5 shadow-xs transition-colors hover:border-forest-300"
    >
      <div className="flex items-start justify-between gap-3">
        <div className={`rounded-lg border p-2 ${toneClass}`}>{icon}</div>
        <ArrowUpRight className="h-4 w-4 text-warm-300 transition-colors group-hover:text-forest-700" />
      </div>
      <p className="mt-4 text-xs font-semibold text-warm-500">{title}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight text-charcoal-900">{value}</p>
      {subtitle && <p className="mt-1 text-[11px] font-medium text-warm-500">{subtitle}</p>}
    </Link>
  );
}

function BillingTile({
  label,
  value,
  icon,
  href,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  href: string;
  tone?: 'default' | 'warning' | 'success' | 'danger';
}) {
  const toneClass =
    tone === 'warning'
      ? 'text-warning-700'
      : tone === 'success'
        ? 'text-success-700'
        : tone === 'danger'
          ? 'text-danger-700'
          : 'text-forest-700';
  return (
    <Link
      href={href}
      className="rounded-xl border border-warm-200 bg-card px-4 py-3.5 shadow-xs transition-colors hover:border-forest-300"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-warm-500">{label}</span>
        <span className={toneClass}>{icon}</span>
      </div>
      <p className="mt-1.5 truncate text-lg font-bold tracking-tight text-charcoal-900">
        {value}
      </p>
    </Link>
  );
}

function QuickLink({
  href,
  icon,
  label,
  detail,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  detail: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 rounded-xl border border-warm-200/80 bg-ivory-50/60 px-3 py-2.5 transition-colors hover:border-forest-300 hover:bg-forest-50/50"
    >
      <span className="rounded-lg bg-forest-50 p-2 text-forest-700">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-charcoal-900">{label}</span>
        <span className="block truncate text-[11px] font-medium text-warm-500">{detail}</span>
      </span>
      <ArrowRight className="h-4 w-4 text-warm-300 group-hover:text-forest-700" />
    </Link>
  );
}

function SystemHealthCard({ health }: any) {
  const services = health?.services || {};
  return (
    <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-warm-500">
        <Server size={15} className="text-forest-700" /> Infrastructure health
      </h3>
      <div className="mt-3 space-y-2">
        <HealthItem label="API services" status={services.api || 'ok'} />
        <HealthItem label="PostgreSQL database" status={services.database || 'ok'} />
        <HealthItem label="Redis cache" status={services.redis || 'ok'} />
        <HealthItem label="Email delivery" status={services.email || 'ok'} />
      </div>
    </section>
  );
}

function HealthItem({ label, status }: { label: string; status: string }) {
  const healthy = ['up', 'ok', 'operational'].includes(String(status).toLowerCase());
  return (
    <div className="flex items-center justify-between rounded-xl border border-warm-200/70 bg-ivory-50/60 px-3 py-2.5">
      <span className="text-xs font-semibold text-charcoal-800">{label}</span>
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-semibold uppercase text-warm-500">
          {status || 'OK'}
        </span>
        <span
          className={`h-2 w-2 rounded-full ${healthy ? 'bg-success-500' : 'bg-warning-500'}`}
        />
      </div>
    </div>
  );
}

function QueueStatusCard({ queues }: any) {
  const notifications = queues?.notifications || {};
  const total =
    (notifications.waiting || 0) +
    (notifications.active || 0) +
    (notifications.completed || 0) +
    (notifications.failed || 0);
  return (
    <section className="rounded-2xl border border-charcoal-800 bg-charcoal-950 p-5 text-white shadow-xs">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sage-200">
          <Activity size={15} className="text-sage-300" /> Notification queue
        </h3>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
            queues?.available
              ? 'bg-emerald-500/15 text-emerald-300'
              : 'bg-amber-500/15 text-amber-300'
          }`}
        >
          {queues?.available ? 'Redis active' : 'Fallback'}
        </span>
      </div>

      {queues?.available === false && (
        <p className="mt-3 rounded-lg bg-white/10 p-2.5 text-[11px] font-medium text-warm-300">
          {queues.reason}
        </p>
      )}

      <div className="mt-4 space-y-3">
        <QueueRow label="Waiting jobs" value={notifications.waiting} total={total} color="bg-forest-400" />
        <QueueRow label="Active jobs" value={notifications.active} total={total} color="bg-amber-400" />
        <QueueRow label="Failed jobs" value={notifications.failed} total={total} color="bg-danger-400" />
      </div>

      <Link
        href="/super-admin/monitoring"
        className="mt-4 block text-center text-[11px] font-semibold text-sage-300 hover:text-white hover:underline"
      >
        Open monitoring →
      </Link>
    </section>
  );
}

function QueueRow({
  label,
  value,
  total,
  color,
}: {
  label: string;
  value?: number;
  total: number;
  color: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-warm-300">{label}</span>
        <span className="font-semibold text-white">{value ?? 0}</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className={`${color} h-1.5 rounded-full transition-all duration-300`}
          style={{ width: `${total ? Math.min(100, ((value || 0) / total) * 100) : 0}%` }}
        />
      </div>
    </div>
  );
}

function RecentSchoolsCard({ schools }: { schools: any[] }) {
  return (
    <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-warm-500">
        <Building2 className="h-4 w-4 text-forest-700" /> Recently provisioned
      </h3>
      <div className="mt-3 space-y-2">
        {schools.length === 0 && (
          <p className="py-6 text-center text-xs font-medium text-warm-500">
            No schools registered yet.
          </p>
        )}
        {schools.map((school: any) => (
          <Link
            key={school.id}
            href={`/super-admin/schools/${school.id}`}
            className="group flex items-center gap-3 rounded-xl border border-warm-200/70 bg-ivory-50/60 p-3 transition-colors hover:border-forest-300 hover:bg-forest-50/40"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-forest-700 text-xs font-bold text-white">
              {school.name?.[0] || 'S'}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-charcoal-900">
                {school.name}
              </span>
              <span className="mt-0.5 block truncate text-[11px] font-medium text-warm-500">
                Provisioned {relativeTime(school.createdAt)}
              </span>
            </span>
            <span className="shrink-0 rounded-full border border-forest-200 bg-forest-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-forest-800">
              {school.status}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function SecurityAlertsCard({ events }: { events: any[] }) {
  return (
    <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-warm-500">
        <ShieldCheck size={15} className="text-warning-700" /> Recent security events
      </h3>
      <div className="mt-3 space-y-2">
        {events.length === 0 && (
          <p className="py-6 text-center text-xs font-medium text-warm-500">
            No security events recorded.
          </p>
        )}
        {events.slice(0, 3).map((event: any) => (
          <div
            key={event.id}
            className="space-y-1 rounded-xl border border-warning-200/70 bg-warning-50/50 p-3"
          >
            <p className="text-xs font-semibold text-warning-900">
              {event.eventType?.replace(/_/g, ' ')}
            </p>
            <p className="text-[11px] font-medium text-warning-800">
              {event.user?.email || 'System User'} • {relativeTime(event.createdAt)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
