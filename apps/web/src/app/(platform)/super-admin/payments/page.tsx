'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  Loader2,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Wallet,
  Building2,
  Layers,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatGhsPesewas } from '@/lib/format/money';
import { showFeedback } from '@/components/layout/global-feedback';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles, isPlatformOperator } from '@/lib/auth/roles';

const invoiceStatuses = ['DRAFT', 'ISSUED', 'PAID', 'OVERDUE', 'VOID', 'CANCELLED'];
const paymentStatuses = ['PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'REFUNDED', 'CANCELLED'];
const momoProviders = [
  { value: '', label: 'All MoMo providers' },
  { value: 'MTN', label: 'MTN Mobile Money' },
  { value: 'TELECEL', label: 'Telecel Cash' },
  { value: 'AT', label: 'AT Money (AirtelTigo)' },
];
const modes = [
  { value: '', label: 'All modes' },
  { value: 'TEST', label: 'Paystack test' },
  { value: 'LIVE', label: 'Paystack live' },
  { value: 'SIMULATED', label: 'Developer simulator' },
];

function money(pesewas: unknown) {
  return formatGhsPesewas(Number(pesewas || 0));
}

export default function SuperAdminRevenue() {
  const { user, activeSchoolId } = useAuth();
  const canOperate = isPlatformOperator(collectUserRoles(user, activeSchoolId));
  const [voidingId, setVoidingId] = useState('');
  const [summary, setSummary] = useState<any>(null);
  const [tab, setTab] = useState<'invoices' | 'payments'>('invoices');
  const [data, setData] = useState<any>({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState('');
  const [momoProvider, setMomoProvider] = useState('');
  const [mode, setMode] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [planId, setPlanId] = useState('');
  const [schools, setSchools] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const take = 20;

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      setSummary(await apiFetch('/super-admin/billing/summary'));
    } catch (err: any) {
      setError(err.message || 'Unable to load billing summary');
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
    apiFetch('/super-admin/schools?take=200')
      .then((result) => setSchools(Array.isArray(result) ? result : result?.items || []))
      .catch(() => setSchools([]));
    apiFetch('/super-admin/plans')
      .then((result) => setPlans(Array.isArray(result) ? result : []))
      .catch(() => setPlans([]));
  }, [loadSummary]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({
        skip: String((page - 1) * take),
        take: String(take),
        ...(debouncedSearch && { search: debouncedSearch }),
        ...(status && { status }),
        ...(tab === 'payments' && momoProvider && { momoProvider }),
        ...(mode && { mode }),
        ...(from && { from }),
        ...(to && { to }),
        ...(schoolId && { schoolId }),
        ...(planId && { planId }),
      });
      setData(await apiFetch(`/super-admin/billing/${tab}?${query}`));
    } catch (err: any) {
      setError(err.message || 'Unable to load billing records');
    } finally {
      setLoading(false);
    }
  }, [tab, debouncedSearch, status, momoProvider, mode, from, to, schoolId, planId, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void loadData();
        void loadSummary();
      }, 500);
    };
    window.addEventListener('schoolma:platform-billing-updated', refresh);
    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void loadData();
      void loadSummary();
    }, 30000);
    return () => {
      window.removeEventListener('schoolma:platform-billing-updated', refresh);
      if (timer) clearTimeout(timer);
      clearInterval(interval);
    };
  }, [loadData, loadSummary]);

  function exportCsv() {
    const rows =
      tab === 'invoices'
        ? [['Invoice', 'School', 'Issued', 'Due', 'Total GHS', 'Paid GHS', 'Status']].concat(
            data.items.map((item: any) => [
              item.invoiceNumber,
              item.school?.name || '',
              new Date(item.issueDate).toISOString().slice(0, 10),
              new Date(item.dueDate).toISOString().slice(0, 10),
              (Number(item.totalPesewas || 0) / 100).toFixed(2),
              (Number(item.amountPaidPesewas || 0) / 100).toFixed(2),
              item.status,
            ]),
          )
        : [
            [
              'Reference',
              'External reference',
              'School',
              'Provider',
              'MoMo provider',
              'Mode',
              'Invoice',
              'Amount GHS',
              'Status',
              'Date',
              'Failure reason',
            ],
          ].concat(
            data.items.map((item: any) => [
              item.paymentReference,
              item.externalReference || '',
              item.school?.name || '',
              item.provider,
              item.momoProvider || '',
              item.mode || '',
              item.invoice?.invoiceNumber || '',
              (Number(item.amountPesewas || 0) / 100).toFixed(2),
              item.status,
              item.paymentDate ? new Date(item.paymentDate).toISOString().slice(0, 10) : '',
              item.failureReason || '',
            ]),
          );

    const csv = rows
      .map((row: any[]) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `schoolma-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function voidInvoice(invoice: any) {
    if (
      !(await confirmAction({
        title: `Void invoice ${invoice.invoiceNumber}?`,
        description: `Void this invoice for ${invoice.school?.name || 'this school'}? This cannot be undone.`,
        confirmLabel: 'Void invoice',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setVoidingId(invoice.id);
    setError('');
    try {
      await apiFetch(`/super-admin/billing/invoices/${invoice.id}/void`, { method: 'POST' });
      showFeedback('SUCCESS', `Invoice ${invoice.invoiceNumber} voided.`, {
        title: 'Invoice voided',
      });
      await Promise.all([loadData(), loadSummary()]);
    } catch (err: any) {
      setError(err.message || 'Unable to void invoice');
    } finally {
      setVoidingId('');
    }
  }

  function switchTab(next: 'invoices' | 'payments') {
    setTab(next);
    setStatus('');
    setMomoProvider('');
    setMode('');
    setFrom('');
    setTo('');
    setSchoolId('');
    setPlanId('');
    setPage(1);
  }

  const revenue = summary?.revenue || {};
  const transactions = summary?.transactions || {};
  const subscriptionCounts = summary?.subscriptions || {};
  const schoolCounts = summary?.schools || {};
  const gateway = summary?.gateway || {};
  const revenueByMonth: any[] = useMemo(
    () => (Array.isArray(summary?.revenueByMonth) ? summary.revenueByMonth : []),
    [summary],
  );
  const maxRevenue = Math.max(1, ...revenueByMonth.map((item: any) => Number(item.amountPesewas || 0)));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <Receipt className="h-4 w-4 text-forest-700" />
            <span className="rounded-full border border-forest-200 bg-forest-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-forest-800">
              Commercial governance
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Finance &amp; Mobile Money Transactions
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Verified GHS revenue, subscription status, Paystack transactions and renewal exposure.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => {
              loadSummary();
              loadData();
            }}
            className="gap-2 font-bold shadow-2xs"
          >
            <RefreshCw size={15} /> Refresh
          </Button>
          <Button
            variant="outline"
            onClick={exportCsv}
            disabled={!data.items.length}
            className="gap-2 font-bold shadow-2xs"
          >
            <Download size={16} /> Export CSV
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-[10px] font-black uppercase tracking-wide hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Verified revenue"
          value={summaryLoading ? '…' : money(revenue.totalPesewas)}
          detail={`${transactions.successful || 0} successful payments`}
          icon={<TrendingUp className="text-forest-700" />}
        />
        <StatCard
          title="This month"
          value={summaryLoading ? '…' : money(revenue.monthlyPesewas)}
          detail={`${money(revenue.annualPesewas)} this year`}
          icon={<Wallet className="text-emerald-600" />}
        />
        <StatCard
          title="Outstanding invoices"
          value={summaryLoading ? '…' : money(revenue.outstandingPesewas)}
          detail={`${summary?.invoiceCounts?.OVERDUE || 0} overdue`}
          icon={<CreditCard className="text-terracotta-600" />}
        />
        <StatCard
          title="MRR / ARR"
          value={summaryLoading ? '…' : money(revenue.mrrPesewas)}
          detail={`${money(revenue.arrPesewas)} annualised`}
          icon={<ArrowUpRight className="text-forest-700" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs lg:col-span-1">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Subscriptions
            </h2>
            <Smartphone size={15} className="text-forest-700" />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {[
              ['Active', subscriptionCounts.active, 'text-emerald-700'],
              ['Pending payment', subscriptionCounts.pending, 'text-amber-700'],
              ['Past due', subscriptionCounts.pastDue, 'text-amber-700'],
              ['Expired', subscriptionCounts.expired, 'text-danger-700'],
              ['Cancelled', subscriptionCounts.cancelled, 'text-muted-foreground'],
              ['Suspended', subscriptionCounts.suspended, 'text-danger-700'],
            ].map(([label, value, tone]: any) => (
              <div key={label} className="rounded-2xl border border-warm-200/70 bg-muted/20 px-3 py-2">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  {label}
                </p>
                <p className={`text-lg font-black ${tone}`}>{value ?? 0}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-warm-200/70 pt-3 text-xs font-bold">
            <span className="text-muted-foreground">Schools</span>
            <span className="text-foreground">
              {schoolCounts.total ?? 0} total · {schoolCounts.active ?? 0} active
            </span>
          </div>
        </section>

        <section className="rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Revenue - last 6 months (GHS)
            </h2>
            <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              Verified only
            </span>
          </div>
          {revenueByMonth.length === 0 ? (
            <p className="mt-6 text-xs font-medium text-muted-foreground">
              No verified revenue yet. Successful Paystack payments appear here.
            </p>
          ) : (
            <div className="mt-5 flex h-40 items-end gap-3">
              {revenueByMonth.map((item: any) => {
                const height = Math.max(
                  4,
                  Math.round((Number(item.amountPesewas || 0) / maxRevenue) * 100),
                );
                return (
                  <div key={item.month} className="flex flex-1 flex-col items-center gap-2">
                    <span className="text-[10px] font-bold text-foreground/70">
                      {Number(item.amountPesewas || 0) > 0 ? money(item.amountPesewas) : ''}
                    </span>
                    <div className="flex w-full flex-1 items-end">
                      <div
                        className="w-full rounded-t-lg bg-forest-600/80"
                        style={{ height: `${height}%` }}
                        title={`${item.month}: ${money(item.amountPesewas)}`}
                      />
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                      {item.month}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-warm-200/70 pt-3 text-xs sm:grid-cols-4">
            <MiniStat label="Successful" value={transactions.successful ?? 0} tone="good" />
            <MiniStat label="Failed" value={transactions.failed ?? 0} tone="bad" />
            <MiniStat
              label="Pending"
              value={(transactions.pending ?? 0) + (transactions.processing ?? 0)}
              tone="warn"
            />
            <MiniStat label="Refunded" value={transactions.refunded ?? 0} />
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              <CalendarClock size={15} className="text-forest-700" /> Upcoming renewals (14 days)
            </h2>
            <span className="text-[10px] font-bold text-muted-foreground">
              {summary?.upcomingRenewals?.length ?? 0} due
            </span>
          </div>
          {!summary?.upcomingRenewals?.length ? (
            <p className="mt-4 text-xs font-medium text-muted-foreground">
              No renewals due in the next two weeks.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-warm-200/60">
              {summary.upcomingRenewals.map((item: any) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-foreground">{item.school?.name}</p>
                    <p className="text-[10px] font-medium text-muted-foreground">
                      {item.plan?.name} · {item.daysRemaining}d left · {item.interval}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-black text-foreground">{money(item.amountPesewas)}</p>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700">
                      {item.status}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Paystack gateway
            </h2>
            <ShieldCheck size={15} className="text-forest-700" />
          </div>
          <div className="mt-4 space-y-2 text-xs font-semibold">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Mode</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-extrabold uppercase">
                {gateway.simulator ? 'Simulator' : gateway.mode || '-'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Configured</span>
              <span
                className={`font-extrabold ${
                  gateway.configured ? 'text-emerald-700' : 'text-danger-700'
                }`}
              >
                {gateway.configured ? 'Yes' : 'No'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Webhook secret</span>
              <span
                className={`font-extrabold ${
                  gateway.webhookConfigured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {gateway.webhookConfigured ? 'Configured' : 'Missing'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Currency</span>
              <span className="font-extrabold">GHS</span>
            </div>
          </div>
          <p className="mt-4 rounded-xl bg-muted/30 px-3 py-2 text-[10px] font-medium leading-relaxed text-muted-foreground">
            Credentials live only in the backend environment. There is no frontend test/live toggle.
            Simulated payments never activate production subscriptions.
          </p>
        </section>
      </div>

      <div className="overflow-hidden rounded-3xl border border-warm-200/80 bg-card shadow-xs">
        <div className="flex items-center gap-2 border-b border-warm-200/60 bg-muted/20 px-4 pt-4">
          <button
            onClick={() => switchTab('invoices')}
            className={`rounded-t-2xl px-5 py-3 text-xs font-extrabold uppercase tracking-wider transition-colors ${
              tab === 'invoices'
                ? 'border-x border-t border-warm-200/80 bg-card text-forest-800'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Invoices (
            {summary?.invoiceCounts
              ? Object.values(summary.invoiceCounts).reduce<number>(
                  (sum, value) => sum + Number(value),
                  0,
                )
              : 0}
            )
          </button>
          <button
            onClick={() => switchTab('payments')}
            className={`rounded-t-2xl px-5 py-3 text-xs font-extrabold uppercase tracking-wider transition-colors ${
              tab === 'payments'
                ? 'border-x border-t border-warm-200/80 bg-card text-forest-800'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Payments (
            {summary?.paymentCounts
              ? Object.values(summary.paymentCounts).reduce<number>(
                  (sum, value) => sum + Number(value),
                  0,
                )
              : 0}
            )
          </button>
        </div>

        <div className="flex flex-col gap-3 border-b border-warm-200/60 bg-muted/20 p-4 sm:p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="flex flex-1 items-center rounded-2xl border border-warm-200/80 bg-card px-4 py-2.5 shadow-2xs">
              <Search size={16} className="mr-2.5 shrink-0 text-muted-foreground" />
              <input
                type="text"
                placeholder={
                  tab === 'invoices'
                    ? 'Search invoice number or school name…'
                    : 'Search reference, MoMo provider, email, invoice or school…'
                }
                className="w-full border-none bg-transparent text-xs font-bold text-foreground outline-hidden focus:ring-0"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="w-full md:w-52">
              <select
                aria-label="Filter by school"
                value={schoolId}
                onChange={(event) => {
                  setSchoolId(event.target.value);
                  setPage(1);
                }}
                className="h-11 w-full rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground shadow-2xs outline-hidden focus:ring-2 focus:ring-forest-600"
              >
                <option value="">All schools</option>
                {schools.map((school: any) => (
                  <option key={school.id} value={school.id}>
                    {school.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-full md:w-44">
              <select
                aria-label="Filter by plan"
                value={planId}
                onChange={(event) => {
                  setPlanId(event.target.value);
                  setPage(1);
                }}
                className="h-11 w-full rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground shadow-2xs outline-hidden focus:ring-2 focus:ring-forest-600"
              >
                <option value="">All plans</option>
                {plans.map((plan: any) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-full md:w-44">
              <select
                aria-label="Filter by status"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
                className="h-11 w-full rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground shadow-2xs outline-hidden focus:ring-2 focus:ring-forest-600"
              >
                <option value="">All statuses</option>
                {(tab === 'invoices' ? invoiceStatuses : paymentStatuses).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tab === 'payments' && (
              <select
                aria-label="Filter by MoMo provider"
                value={momoProvider}
                onChange={(event) => {
                  setMomoProvider(event.target.value);
                  setPage(1);
                }}
                className="h-11 w-full rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground shadow-2xs outline-hidden focus:ring-2 focus:ring-forest-600"
              >
                {momoProviders.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Filter by mode"
              value={mode}
              onChange={(event) => {
                setMode(event.target.value);
                setPage(1);
              }}
              className="h-11 w-full rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground shadow-2xs outline-hidden focus:ring-2 focus:ring-forest-600"
            >
              {modes.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <Input
              type="date"
              aria-label="From date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                setPage(1);
              }}
            />
            <Input
              type="date"
              aria-label="To date"
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        <div className="relative overflow-x-auto">
          {loading && (
            <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
              <Loader2 className="animate-spin text-forest-700" size={24} /> Loading transaction data…
            </div>
          )}

          {!loading && tab === 'invoices' && (
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  {['Invoice', 'School', 'Plan', 'Due', 'Total', 'Paid', 'Status', ...(canOperate ? ['Actions'] : [])].map((label) => (
                    <th
                      key={label}
                      className={`px-5 py-4 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground ${
                        label === 'Total' || label === 'Paid' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {data.items.map((invoice: any) => (
                  <tr key={invoice.id} className="transition-colors hover:bg-muted/20">
                    <td className="px-5 py-4 font-mono text-xs font-bold text-foreground">
                      {invoice.invoiceNumber}
                    </td>
                    <td className="px-5 py-4 text-xs font-bold text-foreground">
                      {invoice.school?.name}
                    </td>
                    <td className="px-5 py-4 text-xs font-bold text-muted-foreground">
                      {invoice.subscription?.plan?.name || '-'}
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-muted-foreground">
                      {new Date(invoice.dueDate).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-4 text-right text-xs font-black text-foreground">
                      {money(invoice.totalPesewas)}
                    </td>
                    <td className="px-5 py-4 text-right text-xs font-black text-emerald-700">
                      {money(invoice.amountPaidPesewas)}
                    </td>
                    <td className="px-5 py-4">
                      <StatusBadge status={invoice.status} />
                    </td>
                    {canOperate && (
                      <td className="px-5 py-4 text-right">
                        {!['PAID', 'VOID', 'CANCELLED'].includes(invoice.status) ? (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => voidInvoice(invoice)}
                            isLoading={voidingId === invoice.id}
                          >
                            Void invoice
                          </Button>
                        ) : (
                          <span className="text-[10px] font-semibold uppercase text-muted-foreground">-</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {!loading && tab === 'payments' && (
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  {['Reference', 'School', 'MoMo', 'Mode', 'Invoice', 'Amount', 'Date', 'Status'].map(
                    (label) => (
                      <th
                        key={label}
                        className={`px-5 py-4 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground ${
                          label === 'Amount' ? 'text-right' : 'text-left'
                        }`}
                      >
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {data.items.map((payment: any) => (
                  <tr key={payment.id} className="transition-colors hover:bg-muted/20">
                    <td className="px-5 py-4 font-mono text-[11px] font-bold text-foreground">
                      {payment.paymentReference}
                      {payment.failureReason && (
                        <p
                          className="max-w-[200px] truncate text-[10px] font-medium text-danger-700"
                          title={payment.failureReason}
                        >
                          {payment.failureReason}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs font-bold text-foreground">
                      {payment.school?.name}
                    </td>
                    <td className="px-5 py-4 text-xs font-bold uppercase text-muted-foreground">
                      {payment.momoProvider || payment.channel || '-'}
                      {payment.momoNumber && (
                        <p className="text-[10px] font-medium normal-case text-muted-foreground">
                          {payment.momoNumber}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 text-[10px] font-extrabold uppercase text-muted-foreground">
                      {payment.mode || '-'}
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-muted-foreground">
                      {payment.invoice?.invoiceNumber || '-'}
                    </td>
                    <td className="px-5 py-4 text-right text-xs font-black text-foreground">
                      {money(payment.amountPesewas)}
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-muted-foreground">
                      {payment.paymentDate
                        ? new Date(payment.paymentDate).toLocaleDateString()
                        : '-'}
                    </td>
                    <td className="px-5 py-4">
                      <StatusBadge status={payment.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {data.items.length === 0 && !loading && (
            <div className="py-20 text-center">
              <CreditCard className="mx-auto mb-3 text-muted-foreground/40" size={48} />
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                No {tab} found
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-warm-200/80 bg-muted/20 p-4">
          <p className="text-xs font-bold text-muted-foreground">
            Showing {data.items.length} of {data.total}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page === 1}
              className="rounded-xl border border-warm-200/80 bg-card p-2 shadow-2xs transition-colors hover:bg-muted/40 disabled:opacity-30"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              onClick={() => setPage((value) => value + 1)}
              disabled={page * take >= data.total}
              className="rounded-xl border border-warm-200/80 bg-card p-2 shadow-2xs transition-colors hover:bg-muted/40 disabled:opacity-30"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ title, value, detail, icon }: any) {
  return (
    <div className="rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs sm:p-6">
      <div className="mb-3 flex items-center justify-between">
        <div className="rounded-2xl border border-forest-200/60 bg-forest-50 p-3 text-forest-800 shadow-2xs">
          {icon}
        </div>
      </div>
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
        {title}
      </p>
      <p className="mt-1 text-2xl font-black tracking-tight text-foreground">{value}</p>
      <p className="mt-1 text-[11px] font-bold text-muted-foreground">{detail}</p>
    </div>
  );
}

function MiniStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: 'good' | 'warn' | 'bad';
}) {
  const toneClass =
    tone === 'good'
      ? 'text-emerald-700'
      : tone === 'warn'
        ? 'text-amber-700'
        : tone === 'bad'
          ? 'text-danger-700'
          : 'text-foreground';
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`text-lg font-black ${toneClass}`}>{value}</p>
    </div>
  );
}

function StatusBadge({ status }: any) {
  const styles: any = {
    PAID: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    SUCCESS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    ISSUED: 'bg-amber-50 text-amber-800 border-amber-200',
    PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
    PROCESSING: 'bg-amber-50 text-amber-800 border-amber-200',
    OVERDUE: 'bg-danger-50 text-danger-800 border-danger-200',
    FAILED: 'bg-danger-50 text-danger-800 border-danger-200',
    VOID: 'bg-muted text-muted-foreground border-warm-200',
    CANCELLED: 'bg-muted text-muted-foreground border-warm-200',
    REFUNDED: 'bg-terracotta-50 text-terracotta-800 border-terracotta-200',
    DRAFT: 'bg-muted text-muted-foreground border-warm-200',
  };
  return (
    <span
      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
        styles[status] || 'bg-muted text-muted-foreground'
      }`}
    >
      {status}
    </span>
  );
}
