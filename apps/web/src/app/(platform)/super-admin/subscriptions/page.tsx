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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';

const SUBSCRIPTION_STATUSES = [
  'ACTIVE',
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
  ACTIVE: 'bg-success-100 text-success-700',
  TRIALING: 'bg-sage-100 text-forest-800',
  PAST_DUE: 'bg-warning-100 text-warning-700',
  SUSPENDED: 'bg-terracotta-100 text-terracotta-700',
  CANCELLED: 'bg-warm-100 text-warm-700',
  EXPIRED: 'bg-danger-100 text-danger-700',
};

function formatAmount(amount: unknown, currency: unknown) {
  const value = Number(amount ?? 0);
  const code = String(currency || 'GHS').toUpperCase();
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${code} ${value.toFixed(2)}`;
  }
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
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');

  const [planOpen, setPlanOpen] = useState(false);
  const [planTarget, setPlanTarget] = useState<any>(null);
  const [planForm, setPlanForm] = useState({ planId: '', status: 'ACTIVE' });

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
  }, [debouncedSearch, statusFilter]);

  const loadSubscriptions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({
        skip: String((page - 1) * take),
        take: String(take),
        ...(debouncedSearch && { search: debouncedSearch }),
        ...(statusFilter && { status: statusFilter }),
      });
      setData(await apiFetch(`/super-admin/subscriptions?${query}`));
    } catch (err: any) {
      setError(err.message || 'Unable to load subscriptions');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, statusFilter]);

  useEffect(() => {
    loadSubscriptions();
  }, [loadSubscriptions]);

  useEffect(() => {
    apiFetch('/super-admin/plans')
      .then((items) => setPlans(Array.isArray(items) ? items.filter((plan: any) => plan.status !== 'ARCHIVED') : []))
      .catch(() => setPlans([]));
  }, []);

  function openPlanModal(subscription: any) {
    setPlanTarget(subscription);
    setPlanForm({
      planId: subscription.planId ?? subscription.plan?.id ?? '',
      status: subscription.status || 'ACTIVE',
    });
    setMessage('');
    setPlanOpen(true);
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
      setMessage(`Plan updated for ${planTarget.school.name}.`);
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
    setMessage('');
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
      setMessage(`Subscription for ${statusTarget.school.name} set to ${statusForm.status}.`);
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight text-charcoal-900 sm:text-3xl">
            <CreditCard className="text-forest-700" /> School Subscriptions
          </h1>
          <p className="mt-1 font-medium text-warm-500">
            One ledger for every school&apos;s plan, renewal date, and access state.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/super-admin/plans"
            className="inline-flex items-center gap-2 rounded-xl border border-warm-200 px-4 py-2 text-xs font-bold uppercase tracking-wide text-warm-500 transition-colors hover:bg-ivory-50"
          >
            <Layers size={16} /> Manage plans
          </Link>
          <Button variant="outline" onClick={loadSubscriptions} leftIcon={<RefreshCw size={16} />}>
            Refresh
          </Button>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm font-semibold text-success-700">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <SummaryCard label="Active" value={summary.active} tone="success" icon={<CheckCircle size={16} />} />
        <SummaryCard label="Trialing" value={summary.trialing} tone="sage" icon={<Clock size={16} />} />
        <SummaryCard label="Past due" value={summary.pastDue} tone="warning" icon={<AlertCircle size={16} />} />
        <SummaryCard label="Renewing ≤ 30 days" value={summary.expiringSoon} tone="neutral" icon={<Calendar size={16} />} />
        <SummaryCard label="No subscription" value={summary.withoutSubscription} tone="danger" icon={<XCircle size={16} />} />
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-warm-200 bg-card p-4 shadow-sm sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-warm-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search school name, code, or email"
            className="h-10 w-full rounded-lg border border-warm-300 bg-card pl-9 pr-3 text-sm font-medium text-charcoal-900 outline-none focus:border-forest-600 focus:ring-2 focus:ring-forest-600/15"
          />
        </div>
        <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="sm:w-52">
          <option value="">All statuses</option>
          {SUBSCRIPTION_STATUSES.map((status) => (
            <option key={status} value={status}>
              {status.replace(/_/g, ' ')}
            </option>
          ))}
        </Select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-warm-200">
            <thead className="bg-ivory-50">
              <tr>
                <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase text-warm-400">School</th>
                <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase text-warm-400">Plan</th>
                <th className="px-5 py-3 text-center text-[11px] font-semibold uppercase text-warm-400">Status</th>
                <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase text-warm-400">Billing cycle</th>
                <th className="px-5 py-3 text-right text-[11px] font-semibold uppercase text-warm-400">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-100">
              {loading && (
                <tr>
                  <td colSpan={5} className="px-5 py-16 text-center">
                    <Loader2 className="mx-auto animate-spin text-forest-700" size={28} />
                  </td>
                </tr>
              )}

              {!loading && data.items.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-16 text-center">
                    <CreditCard className="mx-auto mb-2 text-warm-200" size={36} />
                    <p className="text-sm font-semibold text-warm-500">No subscriptions match this view.</p>
                    <p className="mt-1 text-xs text-warm-400">
                      Assign a plan from a school&apos;s detail page to get started.
                    </p>
                  </td>
                </tr>
              )}

              {!loading &&
                data.items.map((subscription: any) => {
                  const renewal = renewalLabel(subscription);
                  const remaining = daysUntil(renewal.value);
                  return (
                    <tr key={subscription.id} className="hover:bg-ivory-50">
                      <td className="px-5 py-4">
                        <Link
                          href={`/super-admin/schools/${subscription.school.id}`}
                          className="text-sm font-semibold text-charcoal-900 hover:text-forest-700"
                        >
                          {subscription.school.name}
                        </Link>
                        <div className="mt-0.5 text-[10px] font-mono uppercase text-warm-500">
                          {subscription.school.code} · school {String(subscription.school.status).toLowerCase()}
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <p className="text-sm font-semibold text-charcoal-900">{subscription.plan?.name}</p>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-forest-500">
                          {subscription.plan?.code}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                            STATUS_STYLES[subscription.status] || 'bg-warm-100 text-warm-700'
                          }`}
                        >
                          {String(subscription.status).replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <Calendar size={14} className="text-warm-400" />
                          <div>
                            <p className="text-xs font-semibold text-charcoal-900">
                              {renewal.value ? new Date(renewal.value).toLocaleDateString() : '—'}
                            </p>
                            <p className="text-[10px] font-medium text-warm-500">
                              {renewal.label}
                              {typeof remaining === 'number' && (
                                <span className={remaining <= 7 ? ' text-warning-600' : ''}>
                                  {' '}
                                  · {remaining < 0 ? `${Math.abs(remaining)}d overdue` : `${remaining}d left`}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        <p className="mt-1.5 text-[11px] font-semibold text-warm-600">
                          {formatAmount(subscription.pricing?.amount, subscription.pricing?.currency)}
                          <span className="ml-1 text-[10px] uppercase text-warm-400">
                            {INTERVAL_LABELS[subscription.pricing?.interval] ?? ''}
                          </span>
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => openPlanModal(subscription)}
                            isLoading={busy === `plan-${subscription.id}`}
                          >
                            Change plan
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => openStatusModal(subscription)}
                            isLoading={busy === `status-${subscription.id}`}
                          >
                            Status
                          </Button>
                          <Link
                            href={`/super-admin/schools/${subscription.school.id}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-warm-500 hover:bg-ivory-100 hover:text-charcoal-900"
                            title="Open school"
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

        <div className="flex flex-col gap-3 border-t border-warm-200 bg-ivory-50 px-5 py-3 text-xs font-semibold text-warm-500 sm:flex-row sm:items-center sm:justify-between">
          <span>
            {data.total ?? 0} subscription{(data.total ?? 0) === 1 ? '' : 's'}
            {statusFilter ? ` · ${statusFilter.replace(/_/g, ' ').toLowerCase()}` : ''}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="xs" disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>
              Previous
            </Button>
            <span>
              Page {page} of {totalPages}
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

      {summary.withoutSubscription > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-warning-200 bg-warning-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Users className="mt-0.5 shrink-0 text-warning-700" size={18} />
            <div>
              <p className="text-sm font-semibold text-warning-800">
                {summary.withoutSubscription} school{summary.withoutSubscription === 1 ? '' : 's'} have no subscription
              </p>
              <p className="text-xs font-medium text-warning-700">
                They cannot use gated features such as guardian messaging until a plan is assigned.
              </p>
            </div>
          </div>
          <Link
            href="/super-admin/schools?status=ACTIVE"
            className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-warning-800 hover:underline"
          >
            Review schools <ExternalLink size={12} />
          </Link>
        </div>
      )}

      <Modal
        isOpen={planOpen}
        onClose={() => setPlanOpen(false)}
        title={planTarget ? `Change plan — ${planTarget.school.name}` : 'Change plan'}
        footerActions={
          <>
            <Button variant="outline" onClick={() => setPlanOpen(false)}>
              Cancel
            </Button>
            <Button onClick={savePlan} isLoading={busy === `plan-${planTarget?.id}`} disabled={!planForm.planId}>
              Save changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select label="Plan" value={planForm.planId} onChange={(event) => setPlanForm({ ...planForm, planId: event.target.value })}>
            <option value="">Select a plan</option>
            {plans.map((plan) => {
              const pricing = plan.pricing?.find((item: any) => item.isActive) || plan.pricing?.[0];
              return (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                  {pricing ? ` — ${formatAmount(pricing.amount, pricing.currency)}${INTERVAL_LABELS[pricing.interval] ?? ''}` : ''}
                </option>
              );
            })}
          </Select>
          <Select label="Status" value={planForm.status} onChange={(event) => setPlanForm({ ...planForm, status: event.target.value })}>
            {SUBSCRIPTION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status.replace(/_/g, ' ')}
              </option>
            ))}
          </Select>
          <p className="text-xs font-medium text-warm-500">
            Saving a plan starts a fresh billing period from today. Use <strong>Status</strong> instead when you only need
            to suspend, reactivate, or cancel access.
          </p>
        </div>
      </Modal>

      <Modal
        isOpen={statusOpen}
        onClose={() => setStatusOpen(false)}
        title={statusTarget ? `Subscription status — ${statusTarget.school.name}` : 'Subscription status'}
        footerActions={
          <>
            <Button variant="outline" onClick={() => setStatusOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveStatus} isLoading={busy === `status-${statusTarget?.id}`}>
              Update status
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select label="Status" value={statusForm.status} onChange={(event) => setStatusForm({ ...statusForm, status: event.target.value })}>
            {SUBSCRIPTION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status.replace(/_/g, ' ')}
              </option>
            ))}
          </Select>
          <Input
            label="Reason (optional)"
            value={statusForm.reason}
            onChange={(event) => setStatusForm({ ...statusForm, reason: event.target.value })}
            placeholder="e.g. Payment failed, parent notice pending"
          />
          <p className="text-xs font-medium text-warm-500">
            Suspended, cancelled, and expired states block gated features immediately. Trialing always receives a bounded
            end date.
          </p>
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
  value?: number;
  tone: 'success' | 'sage' | 'warning' | 'neutral' | 'danger';
  icon: React.ReactNode;
}) {
  const tones: Record<string, string> = {
    success: 'text-success-700 bg-success-50',
    sage: 'text-forest-700 bg-sage-50',
    warning: 'text-warning-700 bg-warning-50',
    neutral: 'text-charcoal-900 bg-ivory-50',
    danger: 'text-danger-700 bg-danger-50',
  };
  return (
    <div className="rounded-2xl border border-warm-200 bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">{label}</p>
        <span className={`rounded-lg p-1.5 ${tones[tone]}`}>{icon}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold text-charcoal-900">{value ?? 0}</p>
    </div>
  );
}
