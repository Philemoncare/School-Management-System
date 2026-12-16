'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpCircle,
  CheckCircle2,
  FileText,
  MessageSquare,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableEmptyRow,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { INTERVAL_LABELS } from '@/lib/format/money';

/** Invoice statuses that can still be paid. */
const OPEN_INVOICE_STATUSES = ['DRAFT', 'ISSUED', 'OVERDUE'];

const INVOICE_STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...['DRAFT', 'ISSUED', 'OVERDUE', 'PAID', 'VOID', 'CANCELLED'].map((status) => ({
    value: status,
    label: humanizeStatus(status),
  })),
];

const PAYMENT_STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...['PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'CANCELLED', 'REFUNDED'].map((status) => ({
    value: status,
    label: humanizeStatus(status),
  })),
];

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

/** Mirrors the API's Mobile Money number rule so a doomed request is never sent. */
const MOMO_NUMBER_PATTERN = /^(\+?233|0)\d{9}$/;

function formatDate(value: unknown, withTime = false) {
  if (!value) return '—';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

/** Format a major-unit amount using the currency the record itself carries. */
function money(amount: unknown, currency: unknown) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return '—';
  const code = typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : '';
  if (!code) return value.toFixed(2);
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${code} ${value.toFixed(2)}`;
  }
}

/**
 * Display-only conversion: the API sends platform amounts as integer pesewas.
 * No fee arithmetic happens on the client — every total, balance and paid
 * figure shown here comes from the server.
 */
function moneyFromPesewas(pesewas: unknown, currency: unknown) {
  const value = Number(pesewas ?? 0);
  if (!Number.isFinite(value)) return '—';
  return money(value / 100, currency);
}

function featureValueLabel(key: string, value: unknown) {
  if (typeof value === 'boolean') return value ? 'Included' : 'Not included';
  if (typeof value === 'number') {
    return key === 'students' || key === 'staff' || key === 'teachers'
      ? `${value.toLocaleString()} seats`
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

function isOpenInvoice(invoice: any) {
  return OPEN_INVOICE_STATUSES.includes(String(invoice?.status));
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

  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [pendingPlan, setPendingPlan] = useState<any>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [checkoutInvoice, setCheckoutInvoice] = useState<any>(null);

  const [activeTab, setActiveTab] = useState<'invoices' | 'payments'>('invoices');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceStatus, setInvoiceStatus] = useState('');
  const [invoicePage, setInvoicePage] = useState(1);
  const [invoicePageSize, setInvoicePageSize] = useState(10);
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [paymentPage, setPaymentPage] = useState(1);
  const [paymentPageSize, setPaymentPageSize] = useState(10);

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
      setSubscription(subResult.value ?? null);
    } else {
      setSubscription(null);
      // A school that has never subscribed answers 404; anything else is a real
      // failure and must not be presented as "no plan".
      const notFound = subResult.reason instanceof ApiError && subResult.reason.status === 404;
      if (!notFound) setError(ApiError.getStandardErrorMessage(subResult.reason));
    }

    setPlans(plansResult.status === 'fulfilled' && Array.isArray(plansResult.value) ? plansResult.value : []);
    setUsage(usageResult.status === 'fulfilled' ? usageResult.value : null);
    setInvoices(
      invoicesResult.status === 'fulfilled' && Array.isArray(invoicesResult.value)
        ? invoicesResult.value
        : [],
    );
    setPayments(
      paymentsResult.status === 'fulfilled' && Array.isArray(paymentsResult.value)
        ? paymentsResult.value
        : [],
    );
    setGateway(gatewayResult.status === 'fulfilled' ? gatewayResult.value : null);
    setMe(meResult.status === 'fulfilled' ? meResult.value : null);

    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  // Paystack webhooks and the Developer Mode simulator push billing updates over
  // the socket; the layout turns those into this window event.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadData(), 500);
    };
    window.addEventListener('schoolma:billing-updated', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('schoolma:billing-updated', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [loadData]);

  const currentPlanId = subscription?.planId ?? subscription?.plan?.id ?? null;
  const currentPricing = subscription?.pricing ?? null;
  const currentAmountPesewas = Number(currentPricing?.amountPesewas ?? 0);
  const messagingOn = messagingEnabled(subscription?.plan?.features);

  const openInvoice = useMemo(() => {
    if (subscription?.openInvoice) return subscription.openInvoice;
    return invoices.find((invoice) => isOpenInvoice(invoice)) ?? null;
  }, [subscription, invoices]);

  const daysRemaining =
    typeof subscription?.daysRemaining === 'number'
      ? subscription.daysRemaining
      : subscription?.currentPeriodEnd
        ? Math.max(
            0,
            Math.ceil(
              (new Date(subscription.currentPeriodEnd).getTime() - Date.now()) / (24 * 60 * 60 * 1000),
            ),
          )
        : 0;

  const planCards = useMemo(
    () =>
      plans.map((plan) => ({
        ...plan,
        pricing: Array.isArray(plan.pricing) ? (plan.pricing[0] ?? null) : (plan.pricing ?? null),
      })),
    [plans],
  );

  const filteredInvoices = useMemo(() => {
    const term = invoiceSearch.trim().toLowerCase();
    return invoices.filter((invoice) => {
      if (invoiceStatus && String(invoice.status) !== invoiceStatus) return false;
      if (!term) return true;
      return [invoice.invoiceNumber, invoice.description, invoice.planName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [invoices, invoiceSearch, invoiceStatus]);

  const pagedInvoices = useMemo(
    () =>
      filteredInvoices.slice(
        (invoicePage - 1) * invoicePageSize,
        invoicePage * invoicePageSize,
      ),
    [filteredInvoices, invoicePage, invoicePageSize],
  );

  const filteredPayments = useMemo(() => {
    const term = paymentSearch.trim().toLowerCase();
    return payments.filter((payment) => {
      if (paymentStatus && String(payment.status) !== paymentStatus) return false;
      if (!term) return true;
      return [payment.reference, payment.invoiceNumber, payment.momoProvider, payment.channel]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [payments, paymentSearch, paymentStatus]);

  const pagedPayments = useMemo(
    () =>
      filteredPayments.slice(
        (paymentPage - 1) * paymentPageSize,
        paymentPage * paymentPageSize,
      ),
    [filteredPayments, paymentPage, paymentPageSize],
  );

  function requestPlanChange(plan: any) {
    if (busyPlanId) return;
    if (!plan.pricing) {
      showFeedback('ERROR', 'This plan has no active pricing yet.');
      return;
    }
    if (plan.id === currentPlanId) return;
    setPendingPlan(plan);
  }

  async function confirmPlanChange() {
    const plan = pendingPlan;
    if (!plan || busyPlanId) return;

    const kind: 'subscribe' | 'upgrade' | 'downgrade' = !subscription
      ? 'subscribe'
      : Number(plan.pricing?.amountPesewas ?? 0) >= currentAmountPesewas
        ? 'upgrade'
        : 'downgrade';

    setBusyPlanId(plan.id);
    try {
      if (kind === 'subscribe') {
        const result: any = await apiFetch(`/subscriptions/subscribe/${plan.id}`, {
          method: 'POST',
        });
        await loadData();
        const invoice = result?.openInvoice ?? null;
        if (invoice) {
          setCheckoutInvoice(invoice);
          showFeedback(
            'SUCCESS',
            `Invoice ${invoice.invoiceNumber} is ready. Pay it with Mobile Money to activate ${plan.name}.`,
          );
        } else {
          showFeedback('SUCCESS', `Subscribed to ${plan.name}.`);
        }
      } else {
        const result: any = await apiFetch(`/subscriptions/${kind}/${plan.pricing.id}`, {
          method: 'POST',
        });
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
            kind === 'upgrade'
              ? `Upgraded to ${plan.name}.`
              : `Downgrade to ${plan.name} scheduled for the next billing period.`,
          );
        }
      }
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyPlanId(null);
      setPendingPlan(null);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          badge="Billing"
          title="Subscription & billing"
          description="Your school plan, invoices and Mobile Money payments."
        />
        <SkeletonTable rows={6} />
        <SkeletonTable rows={4} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <PageHeader
          badge="Billing"
          title="Subscription & billing"
          description="Your school plan, invoices and Mobile Money payments."
        />
        <ErrorState
          title="Could not load billing information"
          description={error}
          action={
            <Button onClick={() => loadData(true)} leftIcon={<RefreshCw className="h-4 w-4" />}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }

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
        (periodEnded ||
          Boolean(subscription?.endedAt && new Date(subscription.endedAt).getTime() <= Date.now()))) ||
      (['ACTIVE', 'PAST_DUE'].includes(subscriptionStatus) && periodEnded) ||
      (subscriptionStatus === 'TRIALING' && trialEnded));

  const pendingPlanKind: 'subscribe' | 'upgrade' | 'downgrade' = !subscription
    ? 'subscribe'
    : Number(pendingPlan?.pricing?.amountPesewas ?? 0) >= currentAmountPesewas
      ? 'upgrade'
      : 'downgrade';

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Billing"
        title="Subscription & billing"
        description="Your school plan, invoices and Mobile Money payments. A plan is only activated after the payment is verified."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadData()}
              disabled={refreshing}
              isLoading={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Link href="/dashboard/billing/history">
              <Button variant="outline" size="sm" leftIcon={<Receipt className="h-4 w-4" />}>
                Invoice history
              </Button>
            </Link>
          </>
        }
      />

      {accessRestricted && (
        <Alert type="warning" title="Subscription access is restricted">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Your school subscription has expired or is restricted. Your records are safe and
              access resumes as soon as a verified payment is completed.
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
        </Alert>
      )}

      {gateway && (
        <Alert type="info" title="Payment gateway">
          {gateway.provider} · {gateway.currency} · mode {String(gateway.mode ?? '').toLowerCase()}
          {gateway.simulator ? ' · simulator' : ''}
          {gateway.configured === false ? ' · not configured' : ''}
        </Alert>
      )}

      {!subscription ? (
        <Card>
          <CardHeader>
            <CardTitle>Activate your school workspace</CardTitle>
            <CardDescription>
              A plan unlocks guardian messaging, staff tools and the full school workspace. Choose
              a plan below, then pay its invoice with Mobile Money. Activation happens only after
              the payment is verified.
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <Button
              onClick={() =>
                document.getElementById('available-plans')?.scrollIntoView({ behavior: 'smooth' })
              }
              disabled={planCards.length === 0}
            >
              {planCards.length === 0 ? 'No plans published yet' : 'Choose a plan'}
            </Button>
          </CardFooter>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={subscription.status} />
                {subscription.cancelledAt && <Badge variant="warning">Ending this period</Badge>}
                {subscriptionStatus === 'PENDING' && (
                  <Badge variant="warning">Awaiting first payment</Badge>
                )}
              </div>
              <CardTitle className="mt-2 text-xl">
                {subscription.plan?.name ?? 'Your plan'}
              </CardTitle>
              <CardDescription>
                {subscription.plan?.description ||
                  'Your workspace plan covers the core school modules and delivery channels.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <PlanStat
                  label="Price"
                  value={money(currentPricing?.amount, currentPricing?.currency)}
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
                      : subscriptionStatus === 'PENDING'
                        ? 'Awaiting payment'
                        : 'Up to date'
                  }
                  hint={openInvoice ? money(openInvoice.total, openInvoice.currency) : 'No open invoice'}
                  tone={openInvoice ? 'warn' : 'good'}
                />
              </div>

              {openInvoice && (
                <Alert type="warning" title={`Invoice ${openInvoice.invoiceNumber} is unpaid`}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <span>
                      {money(openInvoice.total, openInvoice.currency)} due{' '}
                      {formatDate(openInvoice.dueDate)}. Access continues during the grace period.
                    </span>
                    <Button
                      size="sm"
                      onClick={() => setCheckoutInvoice(openInvoice)}
                      leftIcon={<Smartphone className="h-4 w-4" />}
                    >
                      Pay with Mobile Money
                    </Button>
                  </div>
                </Alert>
              )}

              {!messagingOn && (
                <Alert type="warning" title="Guardian messaging is paused">
                  <span className="flex items-start gap-2">
                    <MessageSquare className="mt-0.5 h-4 w-4 shrink-0" />
                    Your current plan does not include messaging. Choose a plan with messaging to
                    send SMS, email and in-app updates again.
                  </span>
                </Alert>
              )}
            </CardContent>
            <CardFooter className="flex-wrap">
              <Button
                onClick={() =>
                  document.getElementById('available-plans')?.scrollIntoView({ behavior: 'smooth' })
                }
                leftIcon={<ArrowUpCircle className="h-4 w-4" />}
              >
                Change plan
              </Button>
              <Link href="/dashboard/billing/history">
                <Button variant="outline" leftIcon={<FileText className="h-4 w-4" />}>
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
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Workspace usage</CardTitle>
              <CardDescription>
                Plan limits are enforced for new records. Archive leavers to free seats.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <UsageItem
                label="Students"
                current={Number(usage?.students ?? 0)}
                limit={
                  subscription.plan?.studentCapacity ??
                  usage?.limits?.students ??
                  subscription.plan?.features?.students
                }
              />
              <UsageItem
                label="Staff accounts"
                current={Number(usage?.staff ?? 0)}
                limit={
                  subscription.plan?.staffCapacity ??
                  usage?.limits?.staff ??
                  subscription.plan?.features?.staff
                }
              />
              <UsageItem
                label="Teachers"
                current={Number(usage?.teachers ?? 0)}
                limit={subscription.plan?.features?.teachers}
              />
            </CardContent>
          </Card>
        </div>
      )}

      {subscription && <PlanFeatures plan={subscription.plan} />}

      <Card variant="plain">
        <CardContent className="p-0 sm:p-0">
          <Tabs
            tabs={[
              { id: 'invoices', label: `Invoices (${invoices.length})` },
              { id: 'payments', label: `Payments (${payments.length})` },
            ]}
            activeTab={activeTab}
            onChange={(id) => setActiveTab(id as 'invoices' | 'payments')}
          >
            <TabsContent value="invoices" className="space-y-4">
              <FilterBar
                activeCount={(invoiceSearch ? 1 : 0) + (invoiceStatus ? 1 : 0)}
                onReset={() => {
                  setInvoiceSearch('');
                  setInvoiceStatus('');
                  setInvoicePage(1);
                }}
              >
                <div className="min-w-[220px] flex-1">
                  <SearchField
                    value={invoiceSearch}
                    onValueChange={(value) => {
                      setInvoiceSearch(value);
                      setInvoicePage(1);
                    }}
                    placeholder="Search invoice number, plan or description…"
                  />
                </div>
                <div className="w-full sm:w-48">
                  <Select
                    aria-label="Invoice status"
                    value={invoiceStatus}
                    onChange={(event) => {
                      setInvoiceStatus(event.target.value);
                      setInvoicePage(1);
                    }}
                    options={INVOICE_STATUS_OPTIONS}
                  />
                </div>
              </FilterBar>

              {invoices.length === 0 ? (
                <EmptyState
                  title="No invoices yet"
                  description="Your first invoice appears when you subscribe to a plan."
                  icon={<Receipt className="h-6 w-6" />}
                />
              ) : (
                <>
                  <TableContainer>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Invoice</TableHead>
                          <TableHead>Plan</TableHead>
                          <TableHead>Issued</TableHead>
                          <TableHead>Due</TableHead>
                          <TableHead align="right">Total</TableHead>
                          <TableHead align="right">Balance</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead align="right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedInvoices.length === 0 ? (
                          <TableEmptyRow colSpan={8}>
                            <p className="text-sm text-muted-foreground">
                              No invoices match these filters.
                            </p>
                          </TableEmptyRow>
                        ) : (
                          pagedInvoices.map((invoice) => (
                            <TableRow key={invoice.id}>
                              <TableCell className="font-medium">
                                {invoice.invoiceNumber}
                              </TableCell>
                              <TableCell className="max-w-[220px] truncate text-muted-foreground">
                                {invoice.planName || invoice.description || '—'}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {formatDate(invoice.issueDate)}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {formatDate(invoice.dueDate)}
                              </TableCell>
                              <TableCell align="right">
                                {money(invoice.total, invoice.currency)}
                              </TableCell>
                              <TableCell align="right">
                                {moneyFromPesewas(invoice.outstandingPesewas, invoice.currency)}
                              </TableCell>
                              <TableCell>
                                <StatusBadge status={invoice.status} />
                              </TableCell>
                              <TableCell align="right">
                                {isOpenInvoice(invoice) &&
                                Number(invoice.outstandingPesewas ?? 0) > 0 ? (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setCheckoutInvoice(invoice)}
                                    leftIcon={<Smartphone className="h-4 w-4" />}
                                  >
                                    Pay
                                  </Button>
                                ) : (
                                  <Link href={`/dashboard/billing/invoices/${invoice.id}`}>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      leftIcon={<FileText className="h-4 w-4" />}
                                    >
                                      {String(invoice.status) === 'PAID' ? 'Receipt' : 'View'}
                                    </Button>
                                  </Link>
                                )}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>

                  <Pagination
                    page={invoicePage}
                    pageSize={invoicePageSize}
                    total={filteredInvoices.length}
                    onPageChange={setInvoicePage}
                    onPageSizeChange={(size) => {
                      setInvoicePageSize(size);
                      setInvoicePage(1);
                    }}
                  />
                </>
              )}
            </TabsContent>

            <TabsContent value="payments" className="space-y-4">
              <FilterBar
                activeCount={(paymentSearch ? 1 : 0) + (paymentStatus ? 1 : 0)}
                onReset={() => {
                  setPaymentSearch('');
                  setPaymentStatus('');
                  setPaymentPage(1);
                }}
              >
                <div className="min-w-[220px] flex-1">
                  <SearchField
                    value={paymentSearch}
                    onValueChange={(value) => {
                      setPaymentSearch(value);
                      setPaymentPage(1);
                    }}
                    placeholder="Search reference, invoice or provider…"
                  />
                </div>
                <div className="w-full sm:w-48">
                  <Select
                    aria-label="Payment status"
                    value={paymentStatus}
                    onChange={(event) => {
                      setPaymentStatus(event.target.value);
                      setPaymentPage(1);
                    }}
                    options={PAYMENT_STATUS_OPTIONS}
                  />
                </div>
              </FilterBar>

              {payments.length === 0 ? (
                <EmptyState
                  title="No payment attempts yet"
                  description="Pay an invoice with Mobile Money to see the transaction here."
                  icon={<Smartphone className="h-6 w-6" />}
                />
              ) : (
                <>
                  <TableContainer>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Reference</TableHead>
                          <TableHead>Provider</TableHead>
                          <TableHead align="right">Amount</TableHead>
                          <TableHead>Invoice</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedPayments.length === 0 ? (
                          <TableEmptyRow colSpan={6}>
                            <p className="text-sm text-muted-foreground">
                              No payments match these filters.
                            </p>
                          </TableEmptyRow>
                        ) : (
                          pagedPayments.map((payment) => (
                            <TableRow key={payment.id}>
                              <TableCell className="font-mono text-xs">
                                {payment.reference}
                              </TableCell>
                              <TableCell>
                                <span className="flex items-center gap-1.5">
                                  {payment.momoProvider || payment.channel || payment.provider || '—'}
                                  {payment.mode === 'SIMULATED' && (
                                    <Badge variant="warning">Simulated</Badge>
                                  )}
                                </span>
                              </TableCell>
                              <TableCell align="right">
                                {money(payment.amount, payment.currency)}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {payment.invoiceNumber || '—'}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {formatDate(payment.paymentDate || payment.createdAt)}
                              </TableCell>
                              <TableCell>
                                <StatusBadge status={payment.status} />
                                {payment.failureReason && (
                                  <p className="mt-1 max-w-[220px] truncate text-xs text-muted-foreground">
                                    {payment.failureReason}
                                  </p>
                                )}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>

                  <Pagination
                    page={paymentPage}
                    pageSize={paymentPageSize}
                    total={filteredPayments.length}
                    onPageChange={setPaymentPage}
                    onPageSizeChange={(size) => {
                      setPaymentPageSize(size);
                      setPaymentPage(1);
                    }}
                  />
                </>
              )}

              <Alert type="info" title="How a payment becomes paid">
                <span className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  Every reference is verified for amount, currency, invoice and school before the
                  plan is activated. A pending or processing transaction is never shown as paid.
                </span>
              </Alert>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <section id="available-plans" className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Available plans</h2>
          <p className="text-sm text-muted-foreground">
            Upgrades are prorated for the current period; downgrades start at the next renewal.
          </p>
        </div>

        {planCards.length === 0 ? (
          <EmptyState
            title="No plans published yet"
            description="Subscription plans are not available right now. Please contact SchooMA support."
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {planCards.map((plan) => {
              const isCurrent = plan.id === currentPlanId;
              const isScheduled = subscription?.scheduledPlanId === plan.id;
              return (
                <Card key={plan.id} className={isCurrent ? 'border-primary' : undefined}>
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-overline">{plan.code}</span>
                      {isCurrent ? (
                        <Badge variant="brand">Current plan</Badge>
                      ) : isScheduled ? (
                        <Badge variant="warning">Next period</Badge>
                      ) : messagingEnabled(plan.features) ? (
                        <Badge variant="success">Messaging</Badge>
                      ) : null}
                    </div>
                    <CardTitle>{plan.name}</CardTitle>
                    <CardDescription>
                      {plan.pricing
                        ? `${money(plan.pricing.amount, plan.pricing.currency)} ${
                            INTERVAL_LABELS[String(plan.pricing.interval)] ?? ''
                          }`.trim()
                        : 'No active pricing'}
                    </CardDescription>
                    {plan.description && (
                      <p className="text-sm text-muted-foreground">{plan.description}</p>
                    )}
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-2">
                      {Object.entries(plan.features ?? {})
                        .filter(([, value]) => value !== false)
                        .slice(0, 8)
                        .map(([key, value]) => (
                          <li key={key} className="flex items-start gap-2 text-sm">
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span>
                              {FEATURE_LABELS[key] || key.replace(/_/g, ' ')}
                              {typeof value === 'number' ? `: ${value.toLocaleString()}` : ''}
                            </span>
                          </li>
                        ))}
                    </ul>
                  </CardContent>
                  <CardFooter>
                    <Button
                      fullWidth
                      variant={isCurrent ? 'outline' : 'primary'}
                      disabled={isCurrent || !plan.pricing || busyPlanId === plan.id}
                      isLoading={busyPlanId === plan.id}
                      onClick={() => requestPlanChange(plan)}
                    >
                      {isCurrent
                        ? 'Currently active'
                        : subscription
                          ? `Switch to ${plan.name}`
                          : `Choose ${plan.name}`}
                    </Button>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        isOpen={Boolean(pendingPlan)}
        onClose={() => setPendingPlan(null)}
        onConfirm={confirmPlanChange}
        title={
          pendingPlanKind === 'subscribe'
            ? `Subscribe to ${pendingPlan?.name}?`
            : pendingPlanKind === 'upgrade'
              ? `Upgrade to ${pendingPlan?.name}?`
              : `Downgrade to ${pendingPlan?.name}?`
        }
        description={
          pendingPlanKind === 'subscribe'
            ? 'An invoice is created immediately. The plan is only activated once that invoice is paid and verified.'
            : pendingPlanKind === 'upgrade'
              ? 'A prorated invoice is created for the current period. The new plan applies once that invoice is paid and verified.'
              : 'The change is scheduled for the next renewal. Your current plan stays active until then.'
        }
        confirmLabel={
          pendingPlanKind === 'subscribe'
            ? 'Create invoice'
            : pendingPlanKind === 'upgrade'
              ? 'Upgrade'
              : 'Schedule downgrade'
        }
        isLoading={Boolean(busyPlanId)}
      />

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
  // Integer pesewas only: the server owns every total, and the outstanding
  // balance is taken from it whenever it is provided.
  const outstandingPesewas =
    invoice.outstandingPesewas !== undefined && invoice.outstandingPesewas !== null
      ? Number(invoice.outstandingPesewas)
      : Math.max(0, Number(invoice.totalPesewas ?? 0) - Number(invoice.paidPesewas ?? 0));

  const providers: Array<{ code: string; label: string }> = Array.isArray(gateway?.momoProviders)
    ? gateway.momoProviders
    : Array.isArray(gateway?.supportedMomoProviders)
      ? gateway.supportedMomoProviders
      : [];

  const [email, setEmail] = useState(defaultEmail || '');
  const [momoNumber, setMomoNumber] = useState('');
  const [provider, setProvider] = useState(providers[0]?.code ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState<'error' | 'info'>('error');
  const [attempt, setAttempt] = useState<any>(null);
  const [outcome, setOutcome] = useState<'idle' | 'success' | 'failed' | 'waiting'>('idle');

  useEffect(() => {
    if (!email && defaultEmail) setEmail(defaultEmail);
  }, [defaultEmail, email]);

  async function startPayment(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (!MOMO_NUMBER_PATTERN.test(momoNumber.trim())) {
      setMessageType('error');
      setMessage('Enter a valid Ghana Mobile Money number, for example 0241234567.');
      return;
    }
    if (!provider) {
      setMessageType('error');
      setMessage('No Mobile Money provider is available. Refresh the page and try again.');
      return;
    }

    setSubmitting(true);
    setMessage('');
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
      showFeedback('INFO', 'Mobile Money request sent. Approve the prompt on your phone.');
    } catch (err) {
      setMessageType('error');
      setMessage(ApiError.getStandardErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function verifyPayment() {
    if (!attempt?.reference || verifying) return;
    setVerifying(true);
    setMessage('');
    try {
      const result: any = await apiFetch(
        `/subscriptions/payments/${encodeURIComponent(attempt.reference)}/verify`,
        { method: 'POST' },
      );

      if (result?.status === 'success') {
        setOutcome('success');
        showFeedback('SUCCESS', `Payment verified. Invoice ${invoice.invoiceNumber} is settled.`);
        return;
      }

      const terminal = ['failed', 'abandoned', 'reversed'].includes(String(result?.status));
      setOutcome(terminal ? 'failed' : 'waiting');
      setMessageType(terminal ? 'error' : 'info');
      setMessage(
        result?.payment?.failureReason ||
          (terminal
            ? `The payment was not completed (${result?.status}). Start a new request to try again.`
            : `Still waiting for authorisation (${result?.status}). Approve the prompt on your phone, then verify again.`),
      );
    } catch (err) {
      setMessageType('error');
      setMessage(ApiError.getStandardErrorMessage(err));
    } finally {
      setVerifying(false);
    }
  }

  const simulated = Boolean(attempt?.simulated || gateway?.simulator);
  const canSubmit = providers.length > 0;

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
              // The API refuses to verify a simulated payment, so the control is
              // only offered for a real Mobile Money attempt.
              simulated ? null : (
                <Button
                  onClick={verifyPayment}
                  isLoading={verifying}
                  leftIcon={<RefreshCw className="h-4 w-4" />}
                >
                  Verify payment
                </Button>
              )
            ) : (
              <Button
                type="submit"
                form="momo-checkout-form"
                isLoading={submitting}
                disabled={!canSubmit}
                leftIcon={<Smartphone className="h-4 w-4" />}
              >
                Send Mobile Money request
              </Button>
            )}
          </>
        )
      }
    >
      <div className="space-y-4">
        <div className="rounded-surface border border-border bg-muted p-4">
          <p className="text-overline">Invoice</p>
          <p className="mt-0.5 text-sm font-semibold text-foreground">{invoice.invoiceNumber}</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">
            {moneyFromPesewas(outstandingPesewas, invoice.currency)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Due {formatDate(invoice.dueDate)}
          </p>
        </div>

        {message && (
          <Alert type={messageType === 'error' ? 'error' : 'info'}>{message}</Alert>
        )}

        {outcome === 'success' ? (
          <Alert type="success" title="Payment verified">
            {moneyFromPesewas(outstandingPesewas, invoice.currency)} received for invoice{' '}
            {invoice.invoiceNumber}. Your subscription has been updated.
          </Alert>
        ) : attempt ? (
          <div className="space-y-3">
            <div className="rounded-surface border border-border bg-muted p-4">
              <p className="text-overline">Reference</p>
              <p className="mt-0.5 break-all font-mono text-xs font-semibold text-foreground">
                {attempt.reference}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                {attempt.displayText ||
                  'Approve the Mobile Money request on your phone, then verify the payment.'}
              </p>
            </div>

            {simulated && (
              <Alert type="warning" title="Test mode">
                This payment is running in test mode. No real money is charged, it cannot be
                verified from this page, and it does not activate a live subscription.
              </Alert>
            )}

            {outcome === 'failed' && (
              <Alert type="error">
                <span className="flex items-start gap-2">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  Not verified. Start a new request to try again.
                </span>
              </Alert>
            )}

            {!simulated && (
              <Button
                variant="ghost"
                onClick={() => {
                  setAttempt(null);
                  setOutcome('idle');
                  setMessage('');
                }}
              >
                Start a new request
              </Button>
            )}
          </div>
        ) : (
          <form id="momo-checkout-form" onSubmit={startPayment} className="space-y-3">
            <Input
              label="Email registered with the school"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="bursar@school.edu.gh"
            />
            <Input
              label="Mobile Money number"
              required
              value={momoNumber}
              onChange={(event) => setMomoNumber(event.target.value)}
              placeholder="0241234567"
              inputMode="tel"
              error={
                momoNumber && !MOMO_NUMBER_PATTERN.test(momoNumber.trim())
                  ? 'Enter a valid Ghana Mobile Money number, for example 0241234567.'
                  : undefined
              }
            />
            <Select
              label="Mobile Money provider"
              required
              value={provider}
              onChange={(event) => setProvider(event.target.value)}
              options={providers.map((item) => ({ value: item.code, label: item.label }))}
              placeholder="Select a provider"
              disabled={!canSubmit}
            />
            {!canSubmit && (
              <Alert type="error">
                The list of Mobile Money providers could not be loaded. Refresh the page and try
                again.
              </Alert>
            )}
            <Alert type="info">
              <span className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                You will receive an authorisation prompt on your phone. SchooMA never sees your PIN
                and never stores card details.
              </span>
            </Alert>
          </form>
        )}
      </div>
    </Modal>
  );
}

function PlanFeatures({ plan }: { plan: any }) {
  const entries = Object.entries(plan?.features ?? {});
  if (entries.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>What your plan includes</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-2">
          {entries.map(([key, value]) => {
            const included = value !== false;
            return (
              <Badge key={key} variant={included ? 'success' : 'neutral'}>
                {included ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                {FEATURE_LABELS[key] || key.replace(/_/g, ' ')}
                <span className="font-normal opacity-80">{featureValueLabel(key, value)}</span>
              </Badge>
            );
          })}
        </div>
      </CardContent>
    </Card>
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
    <div className="rounded-surface border border-border bg-muted px-3 py-2.5">
      <p className="text-overline">{label}</p>
      <p
        className={`mt-0.5 text-sm font-semibold ${
          tone === 'warn'
            ? 'text-warning-700'
            : tone === 'good'
              ? 'text-success-700'
              : 'text-foreground'
        }`}
      >
        {value}
        {hint && <span className="ml-1 text-xs font-normal text-muted-foreground">{hint}</span>}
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
        <span className="text-overline">{label}</span>
        <span className="text-sm font-medium text-foreground">
          {current.toLocaleString()} {hasLimit ? `/ ${numericLimit.toLocaleString()}` : '/ Unlimited'}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full transition-all duration-700 ${
            percentage > 90 ? 'bg-destructive' : 'bg-primary'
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
    setSaving(true);
    setError('');
    try {
      await apiFetch('/subscriptions/cancel?mode=PERIOD_END', {
        method: 'DELETE',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      onCancelled();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Cancel subscription"
      description="The school keeps access until the end of the current billing period."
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
        {error && <Alert type="error">{error}</Alert>}
        <p className="text-sm text-muted-foreground">
          You can resubscribe at any time, and every renewal requires a fresh Mobile Money
          authorisation.
        </p>
        <Textarea
          label="Reason"
          required
          rows={3}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Tell us why you are cancelling"
        />
      </form>
    </Modal>
  );
}
