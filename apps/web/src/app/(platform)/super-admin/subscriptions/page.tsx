'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  AlertCircle,
  Calendar,
  CheckCircle,
  Clock,
  CreditCard,
  ExternalLink,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Users,
  XCircle,
  CheckCircle2,
  Building2,
  TrendingUp,
  Wallet,
  CalendarClock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { showFeedback } from '@/components/layout/global-feedback';
import { formatGhsPesewas, toPesewas } from '@/lib/format/money';

const SUBSCRIPTION_STATUSES = [
  'ACTIVE',
  'PENDING',
  'TRIALING',
  'PAST_DUE',
  'SUSPENDED',
  'CANCELLED',
  'EXPIRED',
];

const INTERVAL_LABELS: Record<string, string> = {
  MONTHLY: '/mo',
  QUARTERLY: '/quarter',
  SEMI_ANNUAL: '/6mo',
  ANNUAL: '/yr',
};

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  TRIALING: 'bg-forest-50 text-forest-800 border-forest-200',
  PAST_DUE: 'bg-amber-50 text-amber-800 border-amber-200',
  SUSPENDED: 'bg-terracotta-50 text-terracotta-800 border-terracotta-200',
  CANCELLED: 'bg-muted text-muted-foreground border-warm-200',
  EXPIRED: 'bg-danger-50 text-danger-800 border-danger-200',
};

function formatAmount(amountPesewas: unknown, fallbackAmount?: unknown) {
  const pesewas =
    amountPesewas === undefined || amountPesewas === null
      ? toPesewas(fallbackAmount as number | string | null | undefined)
      : Number(amountPesewas);
  return formatGhsPesewas(pesewas);
}

function daysUntil(value?: string | null) {
  if (!value) return null;
  const diff = new Date(value).getTime() - Date.now();
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

function renewalLabel(subscription: any) {
  if (subscription.status === 'TRIALING' && subscription.trialEnd) {
    return { label: 'Trial ends', value: subscription.trialEnd };
  }
  if (subscription.status === 'CANCELLED' || subscription.cancelledAt) {
    return { label: 'Access ends', value: subscription.currentPeriodEnd };
  }
  return { label: 'Renews', value: subscription.currentPeriodEnd };
}

export default function SuperAdminSubscriptionsPage() {
  const [data, setData] = useState<any>({ items: [], total: 0, summary: null });
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [schoolFilter, setSchoolFilter] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [schools, setSchools] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');

  const [planOpen, setPlanOpen] = useState(false);
  const [planTarget, setPlanTarget] = useState<any>(null);
  const [planForm, setPlanForm] = useState({ planId: '', pricingId: '', status: 'ACTIVE' });

  const [statusOpen, setStatusOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<any>(null);
  const [statusForm, setStatusForm] = useState({ status: 'ACTIVE', reason: '' });

  const take = 20;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, schoolFilter, planFilter, fromFilter, toFilter]);

  const loadSubscriptions = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({
        skip: String((page - 1) * take),
        take: String(take),
        ...(debouncedSearch && { search: debouncedSearch }),
        ...(statusFilter && { status: statusFilter }),
        ...(schoolFilter && { schoolId: schoolFilter }),
        ...(planFilter && { planId: planFilter }),
        ...(fromFilter && { from: fromFilter }),
        ...(toFilter && { to: toFilter }),
      });
      setData(await apiFetch(`/super-admin/subscriptions?${query}`));
    } catch (err: any) {
      if (!silent) setError(err.message || 'Unable to load subscriptions');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [page, debouncedSearch, statusFilter, schoolFilter, planFilter, fromFilter, toFilter]);

  useEffect(() => {
    loadSubscriptions();
  }, [loadSubscriptions]);

  useEffect(() => {
    apiFetch('/super-admin/plans')
      .then((items) => setPlans(Array.isArray(items) ? items.filter((plan: any) => plan.status !== 'ARCHIVED') : []))
      .catch(() => setPlans([]));
    apiFetch('/super-admin/schools?take=200')
      .then((result) => {
        const items = Array.isArray(result) ? result : result?.items || [];
        setSchools(items);
      })
      .catch(() => setSchools([]));
  }, []);

  // Realtime updates from verified payments/lifecycle events, with a polling
  // fallback if the persistent socket connection is unavailable.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onUpdate = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void loadSubscriptions(true), 400);
    };
    window.addEventListener('schoolma:platform-billing-updated', onUpdate);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void loadSubscriptions(true);
    }, 30000);
    return () => {
      window.removeEventListener('schoolma:platform-billing-updated', onUpdate);
      if (timer) clearTimeout(timer);
      clearInterval(interval);
    };
  }, [loadSubscriptions]);

  function openPlanModal(subscription: any) {
    setPlanTarget(subscription);
    const planId = subscription.planId ?? subscription.plan?.id ?? '';
    const plan = plans.find((item: any) => item.id === planId);
    setPlanForm({
      planId,
      pricingId: subscription.pricingId ?? subscription.pricing?.id ?? plan?.pricing?.find((item: any) => item.isActive)?.id ?? '',
      status: subscription.status || 'ACTIVE',
    });
    setPlanOpen(true);
  }

  function selectPlan(planId: string) {
    const plan = plans.find((item: any) => item.id === planId);
    const pricing =
      plan?.pricing?.find((item: any) => item.isActive) ?? plan?.pricing?.[0];
    setPlanForm((current) => ({ ...current, planId, pricingId: pricing?.id ?? '' }));
  }

  async function savePlan() {
    if (!planTarget || !planForm.planId) return;
    setBusy(`plan-${planTarget.id}`);
    setError('');
    try {
      await apiFetch(`/super-admin/schools/${planTarget.school.id}/subscription`, {
        method: 'POST',
        body: JSON.stringify(planForm),
      });
      setPlanOpen(false);
      showFeedback('SUCCESS', `Plan updated for ${planTarget.school.name}.`, {
        title: 'Subscription plan updated',
      });
      await loadSubscriptions();
    } catch (err: any) {
      setError(err.message || 'Unable to update the plan');
    } finally {
      setBusy('');
    }
  }

  function openStatusModal(subscription: any) {
    setStatusTarget(subscription);
    setStatusForm({ status: subscription.status || 'ACTIVE', reason: '' });
    setStatusOpen(true);
  }

  async function saveStatus() {
    if (!statusTarget) return;
    setBusy(`status-${statusTarget.id}`);
    setError('');
    try {
      await apiFetch(`/super-admin/subscriptions/${statusTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify(statusForm),
      });
      setStatusOpen(false);
      showFeedback(
        'SUCCESS',
        `Subscription for ${statusTarget.school.name} set to ${statusForm.status}.`,
        { title: 'Subscription status updated' },
      );
      await loadSubscriptions();
    } catch (err: any) {
      setError(err.message || 'Unable to update the subscription status');
    } finally {
      setBusy('');
    }
  }

  const summary = data.summary || {};
  const totalPages = Math.max(1, Math.ceil((data.total || 0) / take));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <CreditCard className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              School Subscription Ledger
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Multi-Tenant School Subscriptions
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Centralized register of every school institution&apos;s plan tier, renewal schedule, and access state.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/super-admin/plans">
            <Button variant="outline" size="sm" className="gap-2 font-bold shadow-2xs">
              <Layers size={16} /> Subscription Plans
            </Button>
          </Link>
          <Button variant="outline" size="sm" onClick={() => loadSubscriptions()} className="gap-2 font-bold shadow-2xs">
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} /> Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="shrink-0 text-[10px] font-black uppercase tracking-wide text-danger-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary Stat Pill Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <SummaryCard label="Subscribed Schools" value={summary.totalSubscribedSchools ?? summary.totalSubscriptions} tone="neutral" icon={<Building2 size={16} />} />
        <SummaryCard label="Active" value={summary.active} tone="success" icon={<CheckCircle2 size={16} />} />
        <SummaryCard label="Expired" value={summary.expired} tone="danger" icon={<XCircle size={16} />} />
        <SummaryCard label="Pending Payments" value={summary.pendingPayments} tone="warning" icon={<CreditCard size={16} />} />
        <SummaryCard label="Cancelled" value={summary.cancelled} tone="neutral" icon={<XCircle size={16} />} />
        <SummaryCard label="Upcoming Renewals" value={summary.upcomingRenewals} tone="warning" icon={<CalendarClock size={16} />} />
        <SummaryCard label="Payments Received" value={formatAmount(summary.paymentsReceivedPesewas ?? summary.revenuePesewas)} tone="success" icon={<TrendingUp size={16} />} />
        <SummaryCard label="Past Due / Trialing" value={`${summary.pastDue ?? 0} / ${summary.trialing ?? 0}`} tone="sage" icon={<Clock size={16} />} />
      </div>

      {/* Directory Box */}
      <div className="bg-card border border-warm-200/80 rounded-3xl overflow-hidden shadow-xs">
        <div className="p-4 sm:p-5 border-b border-warm-200/60 flex flex-col md:flex-row items-stretch md:items-center gap-3 bg-muted/20">
          <div className="flex-1 bg-card border border-warm-200/80 px-4 py-2.5 rounded-2xl flex items-center shadow-2xs">
            <Search size={16} className="text-muted-foreground mr-2.5 shrink-0" />
            <input
              type="text"
              placeholder="Search by school name, code, or email..."
              className="bg-transparent border-none w-full focus:ring-0 text-xs font-bold outline-hidden text-foreground"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="grid w-full grid-cols-2 gap-2 md:w-auto md:grid-cols-5">
            <select
              aria-label="Filter by school"
              value={schoolFilter}
              onChange={(e) => setSchoolFilter(e.target.value)}
              className="h-10 rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-hidden focus:ring-2 focus:ring-forest-600"
            >
              <option value="">All schools</option>
              {schools.map((school: any) => (
                <option key={school.id} value={school.id}>
                  {school.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by plan"
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="h-10 rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-hidden focus:ring-2 focus:ring-forest-600"
            >
              <option value="">All plans</option>
              {plans.map((plan: any) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by subscription status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-hidden focus:ring-2 focus:ring-forest-600"
            >
              <option value="">All statuses</option>
              {SUBSCRIPTION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <input
              type="date"
              aria-label="Renewal date from"
              value={fromFilter}
              onChange={(e) => setFromFilter(e.target.value)}
              className="h-10 rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-hidden focus:ring-2 focus:ring-forest-600"
            />
            <input
              type="date"
              aria-label="Renewal date to"
              value={toFilter}
              onChange={(e) => setToFilter(e.target.value)}
              className="h-10 rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-hidden focus:ring-2 focus:ring-forest-600"
            />
          </div>
        </div>

        <div className="relative overflow-x-auto">
          <table className="min-w-full divide-y divide-warm-200/60">
            <thead className="bg-muted/30">
              <tr>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">School Institution</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Subscription Plan</th>
                <th className="px-5 py-4 text-center text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Billing Schedule</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-200/40">
              {loading && (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-xs font-bold text-muted-foreground">
                    <Loader2 className="animate-spin text-forest-700 mx-auto" size={24} /> Loading subscriptions…
                  </td>
                </tr>
              )}

              {!loading && data.items.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-xs font-bold text-muted-foreground uppercase tracking-wider">
                    No subscriptions match this view.
                  </td>
                </tr>
              )}

              {!loading &&
                data.items.map((subscription: any) => {
                  const renewal = renewalLabel(subscription);
                  const remaining = daysUntil(renewal.value);
                  return (
                    <tr key={subscription.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-5 py-4">
                        <Link
                          href={`/super-admin/schools/${subscription.school.id}`}
                          className="text-xs font-bold text-foreground hover:text-forest-700"
                        >
                          {subscription.school.name}
                        </Link>
                        <div className="mt-0.5 text-[10px] font-mono font-bold uppercase text-muted-foreground">
                          {subscription.school.code} &bull; {String(subscription.school.status).toLowerCase()}
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <p className="text-xs font-bold text-foreground">{subscription.plan?.name}</p>
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-forest-700">
                          {subscription.plan?.code}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase border ${
                            STATUS_STYLES[subscription.status] || 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {String(subscription.status).replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <Calendar size={14} className="text-muted-foreground" />
                          <div>
                            <p className="text-xs font-bold text-foreground">
                              {renewal.value ? new Date(renewal.value).toLocaleDateString() : '-'}
                            </p>
                            <p className="text-[10px] font-medium text-muted-foreground">
                              {renewal.label}
                              {typeof remaining === 'number' && (
                                <span className={remaining <= 7 ? ' text-amber-700 font-bold' : ''}>
                                  {' '}
                                  &bull; {remaining < 0 ? `${Math.abs(remaining)}d overdue` : `${remaining}d left`}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        <p className="mt-1 text-[11px] font-extrabold text-foreground">
                          {formatAmount(subscription.pricing?.amountPesewas, subscription.pricing?.amount)}
                          <span className="ml-1 text-[10px] uppercase text-muted-foreground font-semibold">
                            {INTERVAL_LABELS[subscription.pricing?.interval] ?? ''}
                          </span>
                        </p>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => openPlanModal(subscription)}
                            isLoading={busy === `plan-${subscription.id}`}
                            className="font-bold rounded-xl"
                          >
                            Change Plan
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => openStatusModal(subscription)}
                            isLoading={busy === `status-${subscription.id}`}
                            className="font-bold rounded-xl"
                          >
                            Status
                          </Button>
                          <Link
                            href={`/super-admin/schools/${subscription.school.id}`}
                            className="p-2 text-muted-foreground hover:text-forest-700 hover:bg-muted/60 rounded-xl transition-colors"
                            title="Open school details"
                          >
                            <ExternalLink size={15} />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="p-4 bg-muted/20 border-t border-warm-200/80 flex items-center justify-between">
          <p className="text-xs font-bold text-muted-foreground">
            {data.total ?? 0} subscription{(data.total ?? 0) === 1 ? '' : 's'} total
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="xs" disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>
              Prev
            </Button>
            <span className="text-xs font-bold text-muted-foreground">
              {page} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="xs"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </div>

      {/* Plan Modal */}
      <Modal
        isOpen={planOpen}
        onClose={() => setPlanOpen(false)}
        title={planTarget ? `Change Plan - ${planTarget.school.name}` : 'Change Plan'}
        footerActions={
          <>
            <Button variant="outline" onClick={() => setPlanOpen(false)}>
              Cancel
            </Button>
            <Button onClick={savePlan} isLoading={busy === `plan-${planTarget?.id}`} disabled={!planForm.planId} className="bg-forest-700 text-white font-bold">
              Save Plan
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select
            label="Select Subscription Plan"
            value={planForm.planId}
            onChange={(event) => selectPlan(event.target.value)}
            options={[{ value: '', label: 'Select a plan' }].concat(
              plans.map((plan) => {
                const pricing = plan.pricing?.find((item: any) => item.isActive) || plan.pricing?.[0];
                return {
                  value: plan.id,
                  label: `${plan.name}${pricing ? ` - ${formatAmount(pricing.amountPesewas, pricing.amount)}${INTERVAL_LABELS[pricing.interval] ?? ''}` : ''}`,
                };
              })
            )}
          />
          {(() => {
            const selected = plans.find((plan: any) => plan.id === planForm.planId);
            const tiers = (selected?.pricing || []).filter((pricing: any) => pricing.isActive);
            if (tiers.length <= 1) return null;
            return (
              <Select
                label="Billing Interval Tier"
                value={planForm.pricingId}
                onChange={(event) => setPlanForm({ ...planForm, pricingId: event.target.value })}
                options={tiers.map((pricing: any) => ({
                  value: pricing.id,
                  label: `${pricing.interval.replace(/_/g, ' ')} - ${formatAmount(pricing.amountPesewas, pricing.amount)}`,
                }))}
              />
            );
          })()}
          <Select
            label="Access Status"
            value={planForm.status}
            onChange={(event) => setPlanForm({ ...planForm, status: event.target.value })}
            options={SUBSCRIPTION_STATUSES.map((status) => ({
              value: status,
              label: status.replace(/_/g, ' '),
            }))}
          />
        </div>
      </Modal>

      {/* Status Modal */}
      <Modal
        isOpen={statusOpen}
        onClose={() => setStatusOpen(false)}
        title={statusTarget ? `Subscription Status - ${statusTarget.school.name}` : 'Subscription Status'}
        footerActions={
          <>
            <Button variant="outline" onClick={() => setStatusOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveStatus} isLoading={busy === `status-${statusTarget?.id}`} className="bg-forest-700 text-white font-bold">
              Update Status
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select
            label="Status"
            value={statusForm.status}
            onChange={(event) => setStatusForm({ ...statusForm, status: event.target.value })}
            options={SUBSCRIPTION_STATUSES.map((status) => ({
              value: status,
              label: status.replace(/_/g, ' '),
            }))}
          />
          <Input
            label="Reason (optional)"
            value={statusForm.reason}
            onChange={(event) => setStatusForm({ ...statusForm, reason: event.target.value })}
            placeholder="e.g. Payment overdue, parent notice pending"
          />
        </div>
      </Modal>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  tone,
  icon,
}: {
  label: string;
  value?: number | string;
  tone: 'success' | 'sage' | 'warning' | 'neutral' | 'danger';
  icon: React.ReactNode;
}) {
  const tones: Record<string, string> = {
    success: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    sage: 'text-forest-700 bg-forest-50 border-forest-200',
    warning: 'text-amber-700 bg-amber-50 border-amber-200',
    neutral: 'text-foreground bg-muted border-warm-200',
    danger: 'text-danger-700 bg-danger-50 border-danger-200',
  };
  return (
    <div className="rounded-3xl border border-warm-200/80 bg-card p-4 shadow-xs">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">{label}</p>
        <span className={`rounded-xl p-1.5 border ${tones[tone]}`}>{icon}</span>
      </div>
      <p className="mt-2 text-2xl font-black text-foreground">{value ?? 0}</p>
    </div>
  );
}
