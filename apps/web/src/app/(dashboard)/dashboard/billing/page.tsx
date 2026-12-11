'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { showFeedback } from '@/components/layout/global-feedback';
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
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';

const INTERVAL_LABELS: Record<string, string> = {
  MONTHLY: '/mo',
  QUARTERLY: '/quarter',
  ANNUALLY: '/year',
  YEARLY: '/year',
};

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: 'bg-success-100 text-success-800',
  TRIALING: 'bg-forest-50 text-forest-800',
  PAST_DUE: 'bg-warning-100 text-warning-800',
  SUSPENDED: 'bg-danger-50 text-danger-700',
  CANCELLED: 'bg-danger-50 text-danger-700',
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

function formatAmount(amount: unknown, currency: unknown) {
  const value = Number(amount ?? 0);
  const code = String(currency ?? 'GHS').toUpperCase();
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${code} ${value.toFixed(2)}`;
  }
}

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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    const [subResult, plansResult, usageResult, invoicesResult] = await Promise.allSettled([
      apiFetch('/subscriptions/my-subscription'),
      apiFetch('/subscriptions/plans'),
      apiFetch('/subscriptions/usage'),
      apiFetch('/subscriptions/invoices'),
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
      setError((current) => current || 'Could not load available plans.');
    }

    if (usageResult.status === 'fulfilled') setUsage(usageResult.value);
    else setUsage(null);

    if (invoicesResult.status === 'fulfilled') {
      setInvoices(Array.isArray(invoicesResult.value) ? invoicesResult.value : []);
    } else {
      setInvoices([]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const currentPlanId = subscription?.planId ?? subscription?.plan?.id;
  const currentPricingId = subscription?.pricingId ?? subscription?.pricing?.id;
  const currentAmount = Number(subscription?.pricing?.amount ?? 0);
  const messagingOn = messagingEnabled(subscription?.plan?.features);
  const openInvoice = invoices.find((invoice) =>
    ['ISSUED', 'OVERDUE', 'DRAFT'].includes(String(invoice.status)),
  );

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
        showFeedback('SUCCESS', `Subscribed to ${plan.name}. Your first invoice is ready.`);
        await loadData();
      } catch (err: any) {
        showFeedback('ERROR', err?.message || 'Could not subscribe to this plan.');
      } finally {
        setBusyId(null);
      }
      return;
    }

    const isUpgrade = Number(pricing.amount) >= currentAmount;
    if (
      !window.confirm(
        `${isUpgrade ? 'Upgrade' : 'Downgrade'} from ${subscription.plan?.name ?? 'your current plan'} to ${plan.name}?`,
      )
    ) {
      return;
    }
    setBusyId(plan.id);
    try {
      await apiFetch(
        `/subscriptions/${isUpgrade ? 'upgrade' : 'downgrade'}/${pricing.id}`,
        { method: 'POST' },
      );
      showFeedback(
        'SUCCESS',
        isUpgrade
          ? `Upgraded to ${plan.name}.`
          : `Downgrade to ${plan.name} scheduled for the next billing period.`,
      );
      await loadData();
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
            One plan keeps your staff, students and guardian messaging running.
          </p>
        </div>
        <Link
          href="/dashboard/billing/history"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-700 hover:underline"
        >
          <Receipt size={15} /> Invoice history
        </Link>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} /> {error}
          </span>
          <Button variant="outline" size="sm" onClick={loadData}>
            Try again
          </Button>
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
                    STATUS_STYLES[String(subscription.status)] || STATUS_STYLES.ENDED
                  }`}
                >
                  {String(subscription.status).replace(/_/g, ' ')}
                </span>
                {subscription.cancelledAt && (
                  <span className="rounded-full bg-warning-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-warning-800">
                    Ending this period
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
                  value={formatAmount(subscription.pricing?.amount, subscription.pricing?.currency)}
                  hint={INTERVAL_LABELS[String(subscription.pricing?.interval)] ?? ''}
                />
                <PlanStat
                  label={subscription.cancelledAt ? 'Access ends' : 'Renews'}
                  value={formatDate(subscription.currentPeriodEnd)}
                  hint={
                    subscription.autoRenew === false
                      ? 'Auto-renew off'
                      : 'Automatic renewal on'
                  }
                />
                <PlanStat
                  label="Messaging"
                  value={messagingOn ? 'Enabled' : 'Locked'}
                  hint={messagingOn ? 'SMS, email and in-app' : 'Upgrade to unlock'}
                  tone={messagingOn ? 'good' : 'warn'}
                />
                <PlanStat
                  label="Open invoice"
                  value={openInvoice ? formatAmount(openInvoice.total, openInvoice.currency) : 'None'}
                  hint={openInvoice ? `Due ${formatDate(openInvoice.dueDate)}` : 'All settled'}
                  tone={openInvoice ? 'warn' : 'good'}
                />
              </div>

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
                limit={subscription.plan?.features?.students}
              />
              <UsageItem
                label="Teachers"
                current={usage?.teachers ?? 0}
                limit={subscription.plan?.features?.teachers ?? subscription.plan?.features?.staff}
              />
              <UsageItem
                label="Staff accounts"
                current={usage?.staff ?? 0}
                limit={subscription.plan?.features?.staff}
              />
            </div>
            <p className="mt-6 rounded-xl bg-white/5 px-3 py-2.5 text-[11px] leading-relaxed text-white/60">
              Usage follows active records only. Archive leavers to free up seats for next term.
            </p>
          </section>
        </div>
      )}

      {subscription && <PlanFeatures plan={subscription.plan} />}

      <section className="rounded-3xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
              <Receipt size={16} className="text-forest-700" /> Invoices &amp; payments
            </h2>
            <p className="mt-0.5 text-xs text-warm-500">
              Pay an open invoice, then share the reference with the platform team.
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
                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <span className="text-sm font-bold text-charcoal-900">
                    {formatAmount(invoice.total, invoice.currency)}
                  </span>
                  {['ISSUED', 'OVERDUE'].includes(String(invoice.status)) && (
                    <Link href="/dashboard/messages">
                      <Button variant="outline" size="sm" leftIcon={<MessageSquare size={14} />}>
                        Send proof
                      </Button>
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="mt-4 flex items-start gap-2 rounded-xl bg-forest-50 px-3.5 py-3 text-[11px] font-medium leading-relaxed text-forest-800">
          <ShieldCheck size={15} className="mt-0.5 shrink-0" />
          Your plan stays active while payment is being confirmed. Messaging continues during the
          grace period, then pauses until the invoice is settled.
        </p>
      </section>

      <div id="available-plans">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-charcoal-900">Available plans</h2>
            <p className="mt-0.5 text-xs text-warm-500">
              Upgrade any time. Downgrades take effect at the next renewal.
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
                    {plan.pricing
                      ? formatAmount(plan.pricing.amount, plan.pricing.currency)
                      : 'Contact us'}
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
            showFeedback('SUCCESS', 'Subscription cancellation scheduled for the end of the billing period.');
            loadData();
          }}
        />
      )}
    </div>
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
            plan below and your first invoice is generated immediately.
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
          at any time.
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
