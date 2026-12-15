'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpCircle,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  MessageSquare,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  INTERVAL_LABELS,
  formatGhsPesewas,
  toPesewas,
} from '@/lib/format/money';

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: 'bg-success-100 text-success-800',
  PENDING: 'bg-warning-100 text-warning-800',
  TRIALING: 'bg-forest-50 text-forest-800',
  PAST_DUE: 'bg-warning-100 text-warning-800',
  SUSPENDED: 'bg-danger-50 text-danger-700',
  CANCELLED: 'bg-danger-50 text-danger-700',
  EXPIRED: 'bg-warm-100 text-warm-700',
  ENDED: 'bg-warm-100 text-warm-700',
};

const INVOICE_STYLES: Record<string, string> = {
  DRAFT: 'bg-warm-100 text-warm-700',
  ISSUED: 'bg-warning-100 text-warning-800',
  OVERDUE: 'bg-danger-50 text-danger-700',
  PAID: 'bg-success-100 text-success-800',
  VOID: 'bg-warm-100 text-warm-600',
  CANCELLED: 'bg-warm-100 text-warm-600',
};

const PAYMENT_STYLES: Record<string, string> = {
  SUCCESS: 'bg-success-100 text-success-800',
  PENDING: 'bg-warning-100 text-warning-800',
  PROCESSING: 'bg-warning-100 text-warning-800',
  FAILED: 'bg-danger-50 text-danger-700',
  CANCELLED: 'bg-warm-100 text-warm-600',
  REFUNDED: 'bg-forest-50 text-forest-800',
};

const FEATURE_LABELS: Record<string, string> = {
  messaging: 'Guardian messaging',
  sms: 'SMS delivery',
  email: 'Email delivery',
  students: 'Student capacity',
  staff: 'Staff accounts',
  teachers: 'Teacher accounts',
  storage: 'Storage',
  reports: 'Advanced reports',
  finance: 'Finance tools',
  library: 'Library module',
  transport: 'Transport module',
  health: 'Health module',
};

function formatDate(value: unknown) {
  if (!value) return '—';
  try {
    return new Date(String(value)).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

function pesewasOf(value: any): number {
  if (!value) return 0;
  if (value.amountPesewas !== undefined && value.amountPesewas !== null) {
    return Number(value.amountPesewas);
  }
  if (value.totalPesewas !== undefined && value.totalPesewas !== null) {
    return Number(value.totalPesewas);
  }
  return toPesewas(value.amount ?? value.total ?? 0);
}

function featureValueLabel(key: string, value: unknown) {
  if (typeof value === 'boolean') return value ? 'Included' : 'Not included';
  if (typeof value === 'number') {
    return key === 'students' || key === 'staff' || key === 'teachers'
      ? `${value.toLocaleString()} ${FEATURE_LABELS[key]?.toLowerCase() || key}`
      : `${value}`;
  }
  return String(value);
}

function messagingEnabled(features: any) {
  if (!features || typeof features !== 'object') return true;
  if (features.messaging !== undefined) return Boolean(features.messaging);
  if (features.MESSAGING !== undefined) return Boolean(features.MESSAGING);
  return true;
}

export default function BillingPage() {
  const [subscription, setSubscription] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [usage, setUsage] = useState<any>(null);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [gateway, setGateway] = useState<any>(null);
  const [me, setMe] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [checkoutInvoice, setCheckoutInvoice] = useState<any>(null);

  const loadData = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    else setRefreshing(true);
    setError('');

    const [subResult, plansResult, usageResult, invoicesResult, paymentsResult, gatewayResult, meResult] =
      await Promise.allSettled([
        apiFetch('/subscriptions/my-subscription'),
        apiFetch('/subscriptions/plans'),
        apiFetch('/subscriptions/usage'),
        apiFetch('/subscriptions/payments/invoices'),
        apiFetch('/subscriptions/payments'),
        apiFetch('/subscriptions/payments/gateway'),
        apiFetch('/auth/me'),
      ]);

    if (subResult.status === 'fulfilled') {
      setSubscription(subResult.value);
    } else {
      const message = String((subResult.reason as any)?.message ?? '');
      if (!/not found/i.test(message)) {
        setError(message || 'Could not load your subscription.');
      }
      setSubscription(null);
    }

    if (plansResult.status === 'fulfilled') {
      setPlans(Array.isArray(plansResult.value) ? plansResult.value : []);
    } else {
      setPlans([]);
    }

    if (usageResult.status === 'fulfilled') setUsage(usageResult.value);
    else setUsage(null);

    if (invoicesResult.status === 'fulfilled') {
      setInvoices(Array.isArray(invoicesResult.value) ? invoicesResult.value : []);
    } else {
      setInvoices([]);
    }

    if (paymentsResult.status === 'fulfilled') {
      setPayments(Array.isArray(paymentsResult.value) ? paymentsResult.value : []);
    } else {
      setPayments([]);
    }

    if (gatewayResult.status === 'fulfilled') setGateway(gatewayResult.value);
    else setGateway(null);

    if (meResult.status === 'fulfilled') setMe(meResult.value);
    else setMe(null);

    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadData(), 500);
    };
    window.addEventListener('schoolma:billing-updated', refresh);
    const interval = setInterval(refresh, 30000);
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener('schoolma:billing-updated', refresh);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadData]);

  const currentPlanId = subscription?.planId ?? subscription?.plan?.id;
  const currentPricing = subscription?.pricing;
  const currentPesewas = pesewasOf(currentPricing);
  const messagingOn = messagingEnabled(subscription?.plan?.features);

  const openInvoice = useMemo(() => {
    if (subscription?.openInvoice) return subscription.openInvoice;
    return invoices.find((invoice) =>
      ['ISSUED', 'OVERDUE', 'DRAFT'].includes(String(invoice.status)),
    );
  }, [subscription, invoices]);

  const daysRemaining =
    typeof subscription?.daysRemaining === 'number'
      ? subscription.daysRemaining
      : subscription?.currentPeriodEnd
        ? Math.max(
            0,
            Math.ceil(
              (new Date(subscription.currentPeriodEnd).getTime() - Date.now()) /
                (24 * 60 * 60 * 1000),
            ),
          )
        : 0;

  const planCards = useMemo(
    () =>
      plans.map((plan) => {
        const pricing = Array.isArray(plan.pricing) ? plan.pricing[0] : null;
        return { ...plan, pricing };
      }),
    [plans],
  );

  async function switchPlan(plan: any) {
    if (busyId) return;
    const pricing = plan.pricing;
    if (!pricing) {
      showFeedback('ERROR', 'This plan has no active pricing yet.');
      return;
    }
    if (plan.id === currentPlanId) return;

    if (!subscription) {
      if (!window.confirm(`Subscribe this school to the ${plan.name} plan?`)) return;
      setBusyId(plan.id);
      try {
        await apiFetch(`/subscriptions/subscribe/${plan.id}`, { method: 'POST' });
        await loadData();
        const fresh = await apiFetch('/subscriptions/payments/invoices');
        const nextInvoice = (Array.isArray(fresh) ? fresh : []).find((invoice: any) =>
          ['ISSUED', 'OVERDUE', 'DRAFT'].includes(String(invoice.status)),
        );
        if (nextInvoice) {
          setCheckoutInvoice(nextInvoice);
          showFeedback(
            'SUCCESS',
            `Invoice ${nextInvoice.invoiceNumber} is ready. Pay with Mobile Money to activate ${plan.name}.`,
          );
        } else {
          showFeedback('SUCCESS', `Subscribed to ${plan.name}.`);
        }
      } catch (err: any) {
        showFeedback('ERROR', err?.message || 'Could not subscribe to this plan.');
      } finally {
        setBusyId(null);
      }
      return;
    }

    const isUpgrade = pesewasOf(pricing) >= currentPesewas;
    if (
      !window.confirm(
        `${isUpgrade ? 'Upgrade' : 'Downgrade'} from ${subscription.plan?.name ?? 'your current plan'} to ${plan.name}?`,
      )
    ) {
      return;
    }
    setBusyId(plan.id);
    try {
      const result: any = await apiFetch(
        `/subscriptions/${isUpgrade ? 'upgrade' : 'downgrade'}/${pricing.id}`,
        { method: 'POST' },
      );
      await loadData();
      if (result?.requiresPayment && result?.invoice) {
        setCheckoutInvoice(result.invoice);
        showFeedback(
          'SUCCESS',
          `A prorated invoice for ${plan.name} is ready. Pay it with Mobile Money to complete the upgrade.`,
        );
      } else {
        showFeedback(
          'SUCCESS',
          isUpgrade
            ? `Upgraded to ${plan.name}.`
            : `Downgrade to ${plan.name} scheduled for the next billing period.`,
        );
      }
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not change the plan.');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 p-16 text-sm font-medium text-warm-500">
        <Loader2 className="h-5 w-5 animate-spin text-forest-700" /> Loading billing information…
      </div>
    );
  }

  const gatewayMode = gateway?.simulator
    ? 'Developer simulator'
    : gateway?.mode === 'live'
      ? 'Live Paystack'
      : 'Paystack test mode';

  const subscriptionStatus = String(subscription?.status ?? '').toUpperCase();
  const periodEnded = subscription?.currentPeriodEnd
    ? new Date(subscription.currentPeriodEnd).getTime() < Date.now()
    : false;
  const trialEnded = subscription?.trialEnd
    ? new Date(subscription.trialEnd).getTime() < Date.now()
    : false;
  const accessRestricted =
    Boolean(subscription) &&
    (['EXPIRED', 'SUSPENDED'].includes(subscriptionStatus) ||
      (subscriptionStatus === 'CANCELLED' &&
        (periodEnded || Boolean(subscription?.endedAt && new Date(subscription.endedAt).getTime() <= Date.now()))) ||
      (['ACTIVE', 'PAST_DUE'].includes(subscriptionStatus) && periodEnded) ||
      (subscriptionStatus === 'TRIALING' && trialEnded));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-forest-700">
            School plan
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-charcoal-900 sm:text-3xl">
            Subscription &amp; Billing
          </h1>
          <p className="mt-1 text-sm font-medium text-warm-500">
            Pay in Ghana Cedis with MTN Mobile Money, Telecel Cash or AT Money.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadData()}
            disabled={refreshing}
            leftIcon={
              refreshing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />
            }
          >
            Refresh
          </Button>
          <Link
            href="/dashboard/billing/history"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-700 hover:underline"
          >
            <Receipt size={15} /> Invoice history
          </Link>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} /> {error}
          </span>
          <Button variant="outline" size="sm" onClick={() => loadData()}>
            Try again
          </Button>
        </div>
      )}

      {accessRestricted && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border border-warning-300 bg-warning-50 p-4 text-xs font-semibold text-warning-900 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-start gap-2">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>
              Your school subscription has expired or is restricted. Your records are safe and
              access resumes immediately once a verified payment is completed.
            </span>
          </span>
          <Button
            size="sm"
            onClick={() => {
              if (openInvoice) setCheckoutInvoice(openInvoice);
              else
                document
                  .getElementById('available-plans')
                  ?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            {openInvoice ? 'Pay renewal invoice' : 'Renew subscription'}
          </Button>
        </div>
      )}

      {gateway && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-warm-200 bg-card px-4 py-2.5 text-[11px] font-semibold text-warm-600">
          <ShieldCheck size={14} className="text-forest-700" />
          <span>Gateway: {gatewayMode}</span>
          <span className="text-warm-300">•</span>
          <span>Currency: GHS</span>
          {gateway.simulator && (
            <span className="rounded-full bg-warning-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warning-800">
              No real money moves
            </span>
          )}
        </div>
      )}

      {!subscription ? (
        <NoPlanHero
          planCount={planCards.length}
          onChoose={() =>
            document.getElementById('available-plans')?.scrollIntoView({ behavior: 'smooth' })
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <section className="relative overflow-hidden rounded-3xl border border-warm-200 bg-card p-6 shadow-xs sm:p-7 lg:col-span-2">
            <div className="relative z-10">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${
                    STATUS_STYLES[String(subscription.status)] || STATUS_STYLES.EXPIRED
                  }`}
                >
                  {String(subscription.status).replace(/_/g, ' ')}
                </span>
                {subscription.cancelledAt && (
                  <span className="rounded-full bg-warning-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-warning-800">
                    Ending this period
                  </span>
                )}
                {subscription.status === 'PENDING' && (
                  <span className="rounded-full bg-warning-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-warning-800">
                    Awaiting first payment
                  </span>
                )}
              </div>

              <h2 className="mt-4 text-2xl font-bold text-charcoal-900 sm:text-3xl">
                {subscription.plan?.name ?? 'Your plan'}
              </h2>
              <p className="mt-1 max-w-xl text-sm text-warm-500">
                {subscription.plan?.description ||
                  'Your workspace plan covers the core school modules and delivery channels.'}
              </p>

              <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <PlanStat
                  label="Price"
                  value={formatGhsPesewas(currentPesewas)}
                  hint={INTERVAL_LABELS[String(currentPricing?.interval)] ?? ''}
                />
                <PlanStat
                  label="Started"
                  value={formatDate(subscription.startDate)}
                  hint={subscription.autoRenew === false ? 'Auto-renew off' : 'Auto-renew on'}
                />
                <PlanStat
                  label={subscription.cancelledAt ? 'Access ends' : 'Period ends'}
                  value={formatDate(subscription.currentPeriodEnd)}
                  hint={
                    subscription.currentPeriodEnd
                      ? `${daysRemaining} day${daysRemaining === 1 ? '' : 's'} left`
                      : ''
                  }
                  tone={daysRemaining <= 7 ? 'warn' : undefined}
                />
                <PlanStat
                  label="Payment status"
                  value={
                    openInvoice
                      ? 'Payment due'
                      : subscription.status === 'PENDING'
                        ? 'Awaiting payment'
                        : 'Up to date'
                  }
                  hint={openInvoice ? formatGhsPesewas(pesewasOf(openInvoice)) : 'No open invoice'}
                  tone={openInvoice ? 'warn' : 'good'}
                />
              </div>

              {openInvoice && (
                <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-warning-200 bg-warning-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wide text-warning-800">
                      Invoice {openInvoice.invoiceNumber} is unpaid
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-charcoal-900">
                      {formatGhsPesewas(pesewasOf(openInvoice))} due {formatDate(openInvoice.dueDate)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-warning-800/80">
                      Access continues during the grace period. Pay to renew without interruption.
                    </p>
                  </div>
                  <Button
                    onClick={() => setCheckoutInvoice(openInvoice)}
                    leftIcon={<Smartphone size={16} />}
                    className="shrink-0"
                  >
                    Pay with Mobile Money
                  </Button>
                </div>
              )}

              <div className="mt-6 flex flex-wrap gap-2.5">
                <Button
                  onClick={() =>
                    document.getElementById('available-plans')?.scrollIntoView({ behavior: 'smooth' })
                  }
                  leftIcon={<ArrowUpCircle size={17} />}
                >
                  Change plan
                </Button>
                <Link href="/dashboard/billing/history">
                  <Button variant="outline" leftIcon={<FileText size={16} />}>
                    View invoices
                  </Button>
                </Link>
                <Button
                  variant="ghost"
                  onClick={() => setCancelOpen(true)}
                  disabled={Boolean(subscription.cancelledAt)}
                >
                  Cancel subscription
                </Button>
              </div>

              {!messagingOn && (
                <p className="mt-5 flex items-start gap-2 rounded-xl border border-warning-200 bg-warning-50 px-3.5 py-3 text-xs font-semibold text-warning-800">
                  <MessageSquare size={16} className="mt-0.5 shrink-0" />
                  Guardian messaging is paused because your current plan does not include it.
                  Choose a plan with messaging to send SMS, email and in-app updates again.
                </p>
              )}
            </div>
            <ShieldCheck
              size={190}
              className="pointer-events-none absolute -bottom-12 -right-10 -rotate-12 text-ivory-50"
            />
          </section>

          <section className="rounded-3xl bg-charcoal-900 p-6 text-white shadow-xs sm:p-7">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-white/70">
                Workspace usage
              </h3>
              <Sparkles size={16} className="text-sage-300" />
            </div>
            <div className="mt-5 space-y-5">
              <UsageItem
                label="Students"
                current={usage?.students ?? 0}
                limit={
                  subscription.plan?.studentCapacity ??
                  usage?.limits?.students ??
                  subscription.plan?.features?.students
                }
              />
              <UsageItem
                label="Staff accounts"
                current={usage?.staff ?? 0}
                limit={
                  subscription.plan?.staffCapacity ??
                  usage?.limits?.staff ??
                  subscription.plan?.features?.staff
                }
              />
            </div>
            <div className="mt-6 rounded-xl bg-white/5 px-3 py-2.5 text-[11px] leading-relaxed text-white/60">
              Plan limits are enforced for new records. Archive leavers to free seats for next term.
            </div>
          </section>
        </div>
      )}

      {subscription && <PlanFeatures plan={subscription.plan} />}

      <section className="rounded-3xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
              <Receipt size={16} className="text-forest-700" /> Invoices
            </h2>
            <p className="mt-0.5 text-xs text-warm-500">
              Every invoice and receipt is available to download as a PDF-ready document.
            </p>
          </div>
          <Link
            href="/dashboard/billing/history"
            className="text-xs font-semibold text-forest-700 hover:underline"
          >
            See all
          </Link>
        </div>

        {invoices.length === 0 ? (
          <p className="rounded-xl border border-warm-100 bg-ivory-50 px-4 py-5 text-sm font-medium text-warm-500">
            No invoices yet. Your first invoice appears when you subscribe to a plan.
          </p>
        ) : (
          <div className="divide-y divide-warm-100">
            {invoices.slice(0, 5).map((invoice) => (
              <div
                key={invoice.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-semibold text-charcoal-900">
                    {invoice.invoiceNumber}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        INVOICE_STYLES[String(invoice.status)] || INVOICE_STYLES.DRAFT
                      }`}
                    >
                      {String(invoice.status)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-warm-500">
                    Issued {formatDate(invoice.issueDate)} · Due {formatDate(invoice.dueDate)}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span className="text-sm font-bold text-charcoal-900">
                    {formatGhsPesewas(pesewasOf(invoice))}
                  </span>
                  {['ISSUED', 'OVERDUE', 'DRAFT'].includes(String(invoice.status)) ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCheckoutInvoice(invoice)}
                      leftIcon={<Smartphone size={14} />}
                    >
                      Pay
                    </Button>
                  ) : (
                    <Link href={`/dashboard/billing/invoices/${invoice.id}`}>
                      <Button variant="outline" size="sm" leftIcon={<FileText size={14} />}>
                        Receipt
                      </Button>
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-3xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
              <Smartphone size={16} className="text-forest-700" /> Payment transactions
            </h2>
            <p className="mt-0.5 text-xs text-warm-500">
              Only verified successful Mobile Money payments are marked as paid.
            </p>
          </div>
        </div>

        {payments.length === 0 ? (
          <p className="rounded-xl border border-warm-100 bg-ivory-50 px-4 py-5 text-sm font-medium text-warm-500">
            No payment attempts yet. Pay an invoice with Mobile Money to see it here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-warm-100">
              <thead>
                <tr>
                  {['Reference', 'Provider', 'Amount', 'Invoice', 'Date', 'Status'].map((label) => (
                    <th
                      key={label}
                      className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-warm-400"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-50">
                {payments.slice(0, 8).map((payment) => (
                  <tr key={payment.id}>
                    <td className="px-3 py-3 font-mono text-[11px] font-semibold text-charcoal-900">
                      {payment.reference}
                    </td>
                    <td className="px-3 py-3 text-[11px] font-semibold text-warm-600">
                      {payment.momoProvider || payment.channel || payment.provider}
                      {payment.mode === 'SIMULATED' && (
                        <span className="ml-1 rounded bg-warning-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-warning-800">
                          sim
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs font-bold text-charcoal-900">
                      {formatGhsPesewas(
                        payment.amountPesewas ?? toPesewas(payment.amount),
                      )}
                    </td>
                    <td className="px-3 py-3 text-[11px] font-semibold text-warm-500">
                      {payment.invoiceNumber || '—'}
                    </td>
                    <td className="px-3 py-3 text-[11px] font-semibold text-warm-500">
                      {formatDate(payment.paymentDate || payment.createdAt)}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                          PAYMENT_STYLES[String(payment.status)] || PAYMENT_STYLES.PENDING
                        }`}
                        title={payment.failureReason || undefined}
                      >
                        {String(payment.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="mt-4 flex items-start gap-2 rounded-xl bg-forest-50 px-3.5 py-3 text-[11px] font-medium leading-relaxed text-forest-800">
          <ShieldCheck size={15} className="mt-0.5 shrink-0" />
          Mobile Money is authorised per transaction. Paystack references are verified for amount,
          currency (GHS), invoice and school before a plan is activated.
        </p>
      </section>

      <div id="available-plans">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-charcoal-900">Available plans</h2>
            <p className="mt-0.5 text-xs text-warm-500">
              All prices are in Ghana Cedis. Upgrades are prorated; downgrades start next period.
            </p>
          </div>
        </div>
        {planCards.length === 0 ? (
          <div className="rounded-2xl border border-warm-200 bg-card p-6 text-sm font-medium text-warm-500">
            A platform administrator needs to publish subscription plans before a school can
            subscribe.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {planCards.map((plan) => {
              const isCurrent = plan.id === currentPlanId;
              const isScheduled = subscription?.scheduledPlanId === plan.id;
              const planMessaging = messagingEnabled(plan.features);
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-3xl border-2 p-5 transition-all sm:p-6 ${
                    isCurrent
                      ? 'border-forest-700 bg-forest-50/30 shadow-xs'
                      : 'border-warm-100 bg-card hover:border-warm-200'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-warm-400">
                      {plan.code}
                    </span>
                    {isCurrent ? (
                      <span className="rounded-full bg-forest-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                        Current plan
                      </span>
                    ) : isScheduled ? (
                      <span className="rounded-full bg-warning-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warning-800">
                        Next period
                      </span>
                    ) : planMessaging ? (
                      <span className="rounded-full bg-success-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-success-800">
                        Messaging
                      </span>
                    ) : null}
                  </div>
                  <h3 className="text-lg font-bold text-charcoal-900">{plan.name}</h3>
                  <p className="mt-3 text-2xl font-bold text-charcoal-900">
                    {plan.pricing ? formatGhsPesewas(pesewasOf(plan.pricing)) : 'Contact us'}
                    {plan.pricing && (
                      <span className="ml-1 text-xs font-semibold uppercase tracking-wide text-warm-400">
                        {INTERVAL_LABELS[String(plan.pricing.interval)] ?? ''}
                      </span>
                    )}
                  </p>
                  {plan.description && (
                    <p className="mt-2 text-xs leading-relaxed text-warm-500">{plan.description}</p>
                  )}

                  <ul className="mt-4 flex-grow space-y-2">
                    {Object.entries(plan.features ?? {})
                      .filter(([, value]) => value !== false)
                      .slice(0, 6)
                      .map(([key, value]) => (
                        <li
                          key={key}
                          className="flex items-start gap-2 text-xs font-medium text-warm-600"
                        >
                          <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-forest-600" />
                          <span className="capitalize">
                            {FEATURE_LABELS[key] || key.replace(/_/g, ' ')}
                            {typeof value === 'number' && key !== 'students' && key !== 'staff'
                              ? `: ${value}`
                              : typeof value === 'number'
                                ? `: ${value.toLocaleString()}`
                                : ''}
                          </span>
                        </li>
                      ))}
                  </ul>

                  <Button
                    className="mt-5 w-full"
                    variant={isCurrent ? 'outline' : 'primary'}
                    disabled={isCurrent || !plan.pricing || busyId === plan.id}
                    isLoading={busyId === plan.id}
                    onClick={() => switchPlan(plan)}
                  >
                    {isCurrent
                      ? 'Currently active'
                      : subscription
                        ? `Switch to ${plan.name}`
                        : `Choose ${plan.name}`}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {cancelOpen && (
        <CancelSubscriptionModal
          onClose={() => setCancelOpen(false)}
          onCancelled={() => {
            setCancelOpen(false);
            showFeedback(
              'SUCCESS',
              'Subscription cancellation scheduled for the end of the billing period.',
            );
            loadData();
          }}
        />
      )}

      {checkoutInvoice && (
        <MobileMoneyCheckoutModal
          invoice={checkoutInvoice}
          gateway={gateway}
          defaultEmail={me?.email || ''}
          onClose={() => setCheckoutInvoice(null)}
          onSettled={async () => {
            setCheckoutInvoice(null);
            await loadData();
          }}
        />
      )}
    </div>
  );
}

function MobileMoneyCheckoutModal({
  invoice,
  gateway,
  defaultEmail,
  onClose,
  onSettled,
}: {
  invoice: any;
  gateway: any;
  defaultEmail: string;
  onClose: () => void;
  onSettled: () => void;
}) {
  const amountPesewas = pesewasOf(invoice);
  const outstandingPesewas =
    invoice.outstandingPesewas !== undefined && invoice.outstandingPesewas !== null
      ? Number(invoice.outstandingPesewas)
      : amountPesewas - toPesewas(invoice.paidPesewas ?? 0);

  const [email, setEmail] = useState(defaultEmail || '');
  const [momoNumber, setMomoNumber] = useState('');
  const [provider, setProvider] = useState('MTN');
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState<any>(null);
  const [outcome, setOutcome] = useState<'idle' | 'success' | 'failed' | 'waiting'>('idle');

  useEffect(() => {
    if (!email && defaultEmail) setEmail(defaultEmail);
  }, [defaultEmail, email]);

  async function startPayment(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const result: any = await apiFetch('/subscriptions/payments/initiate', {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: invoice.id,
          email: email.trim(),
          momoNumber: momoNumber.trim(),
          momoProvider: provider,
        }),
      });
      setAttempt(result);
      setOutcome('waiting');
    } catch (err: any) {
      setError(err?.message || 'Could not start the Mobile Money payment.');
    } finally {
      setSubmitting(false);
    }
  }

  async function verifyPayment() {
    if (!attempt?.reference || verifying) return;
    setVerifying(true);
    setError('');
    try {
      const result: any = await apiFetch(
        `/subscriptions/payments/${encodeURIComponent(attempt.reference)}/verify`,
        { method: 'POST' },
      );
      if (result?.status === 'success') {
        setOutcome('success');
        showFeedback('SUCCESS', `Payment verified. Invoice ${invoice.invoiceNumber} is settled.`);
      } else {
        setOutcome('failed');
        setError(
          result?.payment?.failureReason ||
            `Paystack reported "${result?.status}". Approve the prompt on your phone and try again.`,
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Could not verify the payment yet.');
    } finally {
      setVerifying(false);
    }
  }

  const simulated = Boolean(attempt?.simulated || gateway?.simulator);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Pay subscription with Mobile Money"
      size="md"
      footerActions={
        outcome === 'success' ? (
          <Button onClick={onSettled}>Done</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={submitting || verifying}>
              Close
            </Button>
            {attempt ? (
              <Button onClick={verifyPayment} isLoading={verifying} leftIcon={<RefreshCw size={15} />}>
                Verify payment
              </Button>
            ) : (
              <Button
                type="submit"
                form="momo-checkout-form"
                isLoading={submitting}
                leftIcon={<Smartphone size={15} />}
              >
                Send Mobile Money request
              </Button>
            )}
          </>
        )
      }
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-warm-200 bg-ivory-50 p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-warm-400">Invoice</p>
          <p className="mt-0.5 text-sm font-bold text-charcoal-900">{invoice.invoiceNumber}</p>
          <p className="mt-1 text-2xl font-bold text-charcoal-900">
            {formatGhsPesewas(Math.max(0, outstandingPesewas))}
          </p>
          <p className="mt-0.5 text-[11px] font-medium text-warm-500">
            Ghana Cedis (GHS) · Due {formatDate(invoice.dueDate)}
          </p>
        </div>

        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 p-3 text-xs font-semibold text-danger-700"
          >
            <AlertCircle size={15} className="mt-0.5 shrink-0" /> {error}
          </p>
        )}

        {outcome === 'success' ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-success-200 bg-success-50 p-6 text-center">
            <CheckCircle2 size={32} className="text-success-700" />
            <p className="text-sm font-bold text-success-900">Payment verified</p>
            <p className="text-xs font-medium text-success-800">
              {formatGhsPesewas(Math.max(0, outstandingPesewas))} received for invoice{' '}
              {invoice.invoiceNumber}. Your subscription has been updated.
            </p>
          </div>
        ) : attempt ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-warning-200 bg-warning-50 p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-warning-800">
                Reference
              </p>
              <p className="mt-0.5 break-all font-mono text-xs font-bold text-charcoal-900">
                {attempt.reference}
              </p>
              <p className="mt-2 text-xs font-medium leading-relaxed text-warning-900/80">
                {attempt.displayText ||
                  'Approve the Mobile Money request on your phone, then verify the payment.'}
              </p>
            </div>
            {simulated && (
              <p className="flex items-start gap-2 rounded-xl border border-warm-200 bg-card p-3 text-[11px] font-medium leading-relaxed text-warm-600">
                <ShieldCheck size={15} className="mt-0.5 shrink-0 text-forest-700" />
                This deployment has no Paystack key, so the backend simulator created this request.
                A Super Admin can complete it from Developer Mode → Payment simulator, then you can
                verify it here. Simulated payments never activate production subscriptions.
              </p>
            )}
            {outcome === 'failed' && (
              <p className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 p-3 text-[11px] font-semibold text-danger-700">
                <XCircle size={15} className="mt-0.5 shrink-0" />
                Not verified yet. Approve the request on your phone and verify again, or start a new
                request.
              </p>
            )}
            {!simulated && (
              <Button
                variant="ghost"
                onClick={() => {
                  setAttempt(null);
                  setOutcome('idle');
                  setError('');
                }}
              >
                Start a new request
              </Button>
            )}
          </div>
        ) : (
          <form id="momo-checkout-form" onSubmit={startPayment} className="space-y-3">
            <Input
              label="Email registered with the school *"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="bursar@school.edu.gh"
            />
            <Input
              label="Mobile Money number *"
              required
              value={momoNumber}
              onChange={(event) => setMomoNumber(event.target.value)}
              placeholder="0241234567"
              inputMode="tel"
            />
            <Select
              label="Mobile Money provider *"
              value={provider}
              onChange={(event) => setProvider(event.target.value)}
              options={[
                { value: 'MTN', label: 'MTN Mobile Money' },
                { value: 'TELECEL', label: 'Telecel Cash' },
                { value: 'AT', label: 'AT Money (AirtelTigo)' },
              ]}
            />
            <p className="flex items-start gap-2 rounded-xl bg-forest-50 px-3 py-2.5 text-[11px] font-medium leading-relaxed text-forest-800">
              <ShieldCheck size={14} className="mt-0.5 shrink-0" />
              You will receive an authorisation prompt on your phone. Enter your Mobile Money PIN to
              approve. SchoolMA never sees your PIN and never stores card details.
            </p>
          </form>
        )}
      </div>
    </Modal>
  );
}

function NoPlanHero({ planCount, onChoose }: { planCount: number; onChoose: () => void }) {
  return (
    <section className="overflow-hidden rounded-3xl border border-warm-200 bg-card shadow-xs">
      <div className="grid grid-cols-1 lg:grid-cols-5">
        <div className="p-6 sm:p-8 lg:col-span-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-warning-800">
            <Clock size={12} /> No active plan
          </span>
          <h2 className="mt-4 text-2xl font-bold text-charcoal-900">
            Activate your school workspace
          </h2>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-warm-500">
            A plan unlocks guardian messaging, staff tools and the full school workspace. Choose a
            plan below, then pay its GHS invoice with Mobile Money. Activation happens only after
            Paystack confirms the payment.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={onChoose} disabled={planCount === 0} leftIcon={<ArrowRight size={16} />}>
              {planCount === 0 ? 'No plans yet' : 'Choose a plan'}
            </Button>
            <Link
              href="/dashboard/messages"
              className="text-xs font-semibold text-warm-500 hover:text-forest-700"
            >
              What happens to messaging?
            </Link>
          </div>
        </div>
        <div className="bg-charcoal-900 p-6 text-white sm:p-8 lg:col-span-2">
          <h3 className="text-sm font-bold uppercase tracking-wider text-white/70">
            Every plan includes
          </h3>
          <ul className="mt-4 space-y-3 text-sm">
            {[
              'Student and staff records',
              'Classes, attendance and results',
              'Guardian messaging when enabled',
              'Secure school workspace',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-sage-300" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function PlanFeatures({ plan }: { plan: any }) {
  const entries = Object.entries(plan?.features ?? {});
  if (entries.length === 0) return null;
  return (
    <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
      <h2 className="text-sm font-bold text-charcoal-900">What your plan includes</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {entries.map(([key, value]) => {
          const included = value !== false;
          return (
            <span
              key={key}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${
                included
                  ? 'border-forest-200 bg-forest-50 text-forest-800'
                  : 'border-warm-200 bg-ivory-50 text-warm-500'
              }`}
            >
              {included ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
              {FEATURE_LABELS[key] || key.replace(/_/g, ' ')}
              <span className="font-medium text-warm-500">{featureValueLabel(key, value)}</span>
            </span>
          );
        })}
      </div>
    </section>
  );
}

function PlanStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'good' | 'warn';
}) {
  return (
    <div className="rounded-2xl border border-warm-100 bg-ivory-50 px-3 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wider text-warm-400">{label}</p>
      <p
        className={`mt-0.5 text-sm font-bold ${
          tone === 'warn'
            ? 'text-warning-700'
            : tone === 'good'
              ? 'text-forest-800'
              : 'text-charcoal-900'
        }`}
      >
        {value}
        {hint && <span className="ml-1 text-[10px] font-medium text-warm-400">{hint}</span>}
      </p>
    </div>
  );
}

function UsageItem({ label, current, limit }: { label: string; current: number; limit?: unknown }) {
  const numericLimit = typeof limit === 'number' ? limit : Number(limit);
  const hasLimit = Number.isFinite(numericLimit) && numericLimit > 0;
  const percentage = hasLimit ? (current / numericLimit) * 100 : 0;

  return (
    <div>
      <div className="mb-2 flex items-end justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-white/50">
          {label}
        </span>
        <span className="text-sm font-semibold">
          {current} {hasLimit ? `/ ${numericLimit}` : '/ Unlimited'}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full transition-all duration-700 ${
            percentage > 90 ? 'bg-danger-500' : 'bg-sage-300'
          }`}
          style={{ width: `${hasLimit ? Math.min(percentage, 100) : 5}%` }}
        />
      </div>
    </div>
  );
}

function CancelSubscriptionModal({
  onClose,
  onCancelled,
}: {
  onClose: () => void;
  onCancelled: () => void;
}) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (reason.trim().length < 3) {
      setError('Tell us why you are cancelling (at least 3 characters).');
      return;
    }
    if (
      !window.confirm(
        'Cancel this subscription at the end of the current billing period? Access continues until then.',
      )
    ) {
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch('/subscriptions/cancel?mode=PERIOD_END', {
        method: 'DELETE',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      onCancelled();
    } catch (err: any) {
      setError(err?.message || 'Could not cancel the subscription.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Cancel subscription"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Keep subscription
          </Button>
          <Button type="submit" form="cancel-subscription-form" variant="danger" isLoading={saving}>
            Cancel at period end
          </Button>
        </>
      }
    >
      <form id="cancel-subscription-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-lg bg-danger-50 p-3 text-xs font-semibold text-danger-700">
            {error}
          </p>
        )}
        <p className="text-sm text-warm-600">
          The school keeps access until the end of the current billing period. You can resubscribe
          at any time, and every renewal requires a fresh Mobile Money authorisation.
        </p>
        <div className="space-y-1.5">
          <label htmlFor="cancel-reason" className="block text-xs font-semibold text-charcoal-800">
            Reason *
          </label>
          <textarea
            id="cancel-reason"
            rows={3}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className="w-full resize-none rounded-lg border border-warm-300 bg-card p-3 text-sm text-charcoal-900 focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-600/20"
          />
        </div>
      </form>
    </Modal>
  );
}
