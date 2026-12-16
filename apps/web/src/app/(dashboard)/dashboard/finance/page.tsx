'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CreditCard,
  Download,
  FileText,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable } from '@/components/ui/loading-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Select } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Tabs, TabsContent } from '@/components/ui/tabs';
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

interface DashboardMetrics {
  totalBilled: string | number;
  totalCollected: string | number;
  outstanding: string | number;
  collectionRate: string | number;
  overdueCount: number;
  paymentsToday: string | number;
  paymentsWeek: string | number;
  paymentsMonth: string | number;
  unpaidInvoices: number;
  partiallyPaidInvoices: number;
  studentsWithBalance: number;
}

interface OutstandingInvoice {
  id: string;
  invoiceNumber: string;
  currency: string;
  totalAmount: string | number;
  amountPaid: string | number;
  balance: string | number;
  status: string;
  issueDate: string;
  dueDate: string;
  student?: { firstName?: string; lastName?: string; studentNumber?: string } | null;
  academicYear?: { name?: string } | null;
  term?: { name?: string } | null;
}

interface PaymentRecord {
  id: string;
  paymentReference: string;
  externalReference?: string | null;
  amount: string | number;
  currency: string;
  paymentMethod: string;
  status: string;
  paymentDate: string;
  student?: { firstName?: string; lastName?: string; studentNumber?: string } | null;
}

interface FinancialReport {
  revenueByCategory: Array<{
    category: { id: string; name: string; code: string } | null;
    amount: string | number;
  }>;
  collectionsByMethod: Array<{ method: string; amount: string | number; count: number }>;
  recentPayments: PaymentRecord[];
}

const OUTSTANDING_STATUSES = ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'];

/** Format a record's own amount in that record's own currency. */
function money(value: unknown, currency?: string | null) {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (/^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(safe);
    } catch {
      // Unknown ISO code — fall through to a plain amount.
    }
  }
  return safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function studentName(student?: { firstName?: string; lastName?: string } | null) {
  if (!student) return 'Unknown student';
  const name = `${student.firstName ?? ''} ${student.lastName ?? ''}`.trim();
  return name || 'Unknown student';
}

function toCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const escape = (value: string | number | null | undefined) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [headers.map(escape).join(','), ...rows.map((row) => row.map(escape).join(','))].join(
    '\r\n',
  );
}

function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function FinanceDashboardPage() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [outstanding, setOutstanding] = useState<OutstandingInvoice[]>([]);
  const [report, setReport] = useState<FinancialReport | null>(null);
  const [schoolCurrency, setSchoolCurrency] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [tab, setTab] = useState('outstanding');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const load = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    else setRefreshing(true);
    setError('');

    try {
      const [dashboard, outstandingResult, reportResult, school] = await Promise.all([
        apiFetch('/finance/dashboard'),
        apiFetch('/finance/outstanding'),
        apiFetch('/finance/reports/summary'),
        apiFetch('/schools/me').catch(() => null),
      ]);
      setMetrics(dashboard?.metrics ?? null);
      setOutstanding(Array.isArray(outstandingResult) ? outstandingResult : []);
      setReport(reportResult ?? null);
      setSchoolCurrency(typeof school?.currency === 'string' ? school.currency : null);
    } catch (err) {
      setMetrics(null);
      setOutstanding([]);
      setReport(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(true);
  }, [load]);

  const recentPayments = useMemo(
    () => (Array.isArray(report?.recentPayments) ? report!.recentPayments : []),
    [report],
  );

  const currencies = useMemo(() => {
    const found = new Set<string>();
    outstanding.forEach((invoice) => invoice.currency && found.add(invoice.currency.toUpperCase()));
    recentPayments.forEach((payment) => payment.currency && found.add(payment.currency.toUpperCase()));
    return Array.from(found);
  }, [outstanding, recentPayments]);

  const displayCurrency = schoolCurrency ?? currencies[0] ?? null;

  const filteredOutstanding = useMemo(() => {
    const term = search.trim().toLowerCase();
    return outstanding.filter((invoice) => {
      if (statusFilter && invoice.status !== statusFilter) return false;
      if (!term) return true;
      return [
        invoice.invoiceNumber,
        invoice.student?.firstName,
        invoice.student?.lastName,
        invoice.student?.studentNumber,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [outstanding, search, statusFilter]);

  const pagedOutstanding = useMemo(
    () => filteredOutstanding.slice((page - 1) * pageSize, page * pageSize),
    [filteredOutstanding, page, pageSize],
  );

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const activeFilters = (search.trim() ? 1 : 0) + (statusFilter ? 1 : 0);

  function exportOutstanding() {
    if (filteredOutstanding.length === 0) {
      showFeedback('ERROR', 'There is nothing to export yet.');
      return;
    }
    const csv = toCsv(
      [
        'Invoice number',
        'Student',
        'Student number',
        'Academic year',
        'Term',
        'Issue date',
        'Due date',
        'Currency',
        'Total',
        'Paid',
        'Balance',
        'Status',
      ],
      filteredOutstanding.map((invoice) => [
        invoice.invoiceNumber,
        studentName(invoice.student),
        invoice.student?.studentNumber ?? '',
        invoice.academicYear?.name ?? '',
        invoice.term?.name ?? '',
        invoice.issueDate ? new Date(invoice.issueDate).toISOString().slice(0, 10) : '',
        invoice.dueDate ? new Date(invoice.dueDate).toISOString().slice(0, 10) : '',
        invoice.currency,
        invoice.totalAmount,
        invoice.amountPaid,
        invoice.balance,
        invoice.status,
      ]),
    );
    downloadCsv('outstanding-balances.csv', csv);
    showFeedback('SUCCESS', `Exported ${filteredOutstanding.length} outstanding invoice(s).`);
  }

  function exportRecentPayments() {
    if (recentPayments.length === 0) {
      showFeedback('ERROR', 'There is nothing to export yet.');
      return;
    }
    const csv = toCsv(
      ['Reference', 'External reference', 'Student', 'Date', 'Method', 'Currency', 'Amount', 'Status'],
      recentPayments.map((payment) => [
        payment.paymentReference,
        payment.externalReference ?? '',
        studentName(payment.student),
        payment.paymentDate ? new Date(payment.paymentDate).toISOString().slice(0, 10) : '',
        payment.paymentMethod,
        payment.currency,
        payment.amount,
        payment.status,
      ]),
    );
    downloadCsv('recent-payments.csv', csv);
    showFeedback('SUCCESS', `Exported ${recentPayments.length} payment(s).`);
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Finance"
        title="Fees & finance"
        description="Fee billing, recorded collections, outstanding balances and revenue reporting for your school."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => load()}
              disabled={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Link href="/dashboard/finance/invoices">
              <Button variant="outline" size="sm" leftIcon={<FileText className="h-4 w-4" />}>
                Invoices
              </Button>
            </Link>
            <Link href="/dashboard/finance/payments">
              <Button size="sm" leftIcon={<CreditCard className="h-4 w-4" />}>
                Payments
              </Button>
            </Link>
          </>
        }
      />

      {loading ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <Card key={index} className="p-4">
                <div className="h-3 w-24 animate-pulse rounded-control bg-muted" />
                <div className="mt-3 h-7 w-32 animate-pulse rounded-control bg-muted" />
                <div className="mt-3 h-3 w-28 animate-pulse rounded-control bg-muted" />
              </Card>
            ))}
          </div>
          <Card className="p-4 sm:p-6">
            <SkeletonTable rows={6} />
          </Card>
        </>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="The finance overview could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          {currencies.length > 1 && (
            <Alert type="warning" title="More than one currency is in use">
              Records in this school span {currencies.join(', ')}. School-wide totals combine every
              currency, so read the invoice and payment lists for the exact amount on each record.
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Total billed"
              value={money(metrics?.totalBilled, displayCurrency)}
              hint={`${metrics?.unpaidInvoices ?? 0} unpaid · ${metrics?.partiallyPaidInvoices ?? 0} part-paid`}
            />
            <MetricCard
              label="Total collected"
              value={money(metrics?.totalCollected, displayCurrency)}
              hint="Payments applied to invoices"
            />
            <MetricCard
              label="Outstanding"
              value={money(metrics?.outstanding, displayCurrency)}
              hint={`${metrics?.studentsWithBalance ?? 0} student(s) with a balance`}
            />
            <MetricCard
              label="Collection rate"
              value={`${metrics?.collectionRate ?? '0.00'}%`}
              hint={`${metrics?.overdueCount ?? 0} overdue invoice(s)`}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricCard
              label="Collected today"
              value={money(metrics?.paymentsToday, displayCurrency)}
              hint="Verified payments recorded today"
            />
            <MetricCard
              label="Collected this week"
              value={money(metrics?.paymentsWeek, displayCurrency)}
              hint="Last 7 days"
            />
            <MetricCard
              label="Collected this month"
              value={money(metrics?.paymentsMonth, displayCurrency)}
              hint="Current calendar month"
            />
          </div>

          <Tabs
            tabs={[
              { id: 'outstanding', label: 'Outstanding balances', icon: <Wallet className="h-4 w-4" /> },
              { id: 'revenue', label: 'Revenue & collections', icon: <TrendingUp className="h-4 w-4" /> },
              { id: 'payments', label: 'Recent payments', icon: <CreditCard className="h-4 w-4" /> },
            ]}
            activeTab={tab}
            onChange={setTab}
          >
            <TabsContent value="outstanding">
              <Card className="overflow-hidden">
                <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Outstanding balances</h2>
                    <p className="text-sm text-muted-foreground">
                      Every invoice that still carries a balance, oldest due date first.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={exportOutstanding}
                    leftIcon={<Download className="h-4 w-4" />}
                  >
                    Export CSV
                  </Button>
                </div>

                <div className="p-4 sm:px-5">
                  <FilterBar
                    activeCount={activeFilters}
                    onReset={() => {
                      setSearch('');
                      setStatusFilter('');
                    }}
                  >
                    <div className="min-w-[220px] flex-1">
                      <SearchField
                        value={search}
                        onValueChange={setSearch}
                        placeholder="Search invoice, student name or number…"
                        aria-label="Search outstanding invoices"
                      />
                    </div>
                    <div className="w-full sm:w-52">
                      <Select
                        aria-label="Filter by status"
                        value={statusFilter}
                        onChange={(event) => setStatusFilter(event.target.value)}
                        options={[
                          { value: '', label: 'All statuses' },
                          ...OUTSTANDING_STATUSES.map((status) => ({
                            value: status,
                            label: humanizeStatus(status),
                          })),
                        ]}
                      />
                    </div>
                  </FilterBar>
                </div>

                <TableContainer className="rounded-none border-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice</TableHead>
                        <TableHead>Student</TableHead>
                        <TableHead>Period</TableHead>
                        <TableHead>Due date</TableHead>
                        <TableHead align="right">Total</TableHead>
                        <TableHead align="right">Balance</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pagedOutstanding.length === 0 ? (
                        <TableEmptyRow colSpan={7}>
                          <EmptyState
                            icon={<Wallet className="h-6 w-6" />}
                            title={
                              outstanding.length === 0
                                ? 'Nothing is outstanding'
                                : 'No invoices match these filters'
                            }
                            description={
                              outstanding.length === 0
                                ? 'Every issued invoice has been settled.'
                                : 'Adjust the search or status filter to see more invoices.'
                            }
                          />
                        </TableEmptyRow>
                      ) : (
                        pagedOutstanding.map((invoice) => (
                          <TableRow key={invoice.id}>
                            <TableCell className="font-medium text-foreground">
                              {invoice.invoiceNumber}
                              <p className="mt-0.5 text-xs font-normal text-muted-foreground">
                                Issued {formatDate(invoice.issueDate)}
                              </p>
                            </TableCell>
                            <TableCell>
                              {studentName(invoice.student)}
                              {invoice.student?.studentNumber && (
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  {invoice.student.studentNumber}
                                </p>
                              )}
                            </TableCell>
                            <TableCell>
                              {invoice.academicYear?.name ?? '—'}
                              {invoice.term?.name ? ` · ${invoice.term.name}` : ''}
                            </TableCell>
                            <TableCell>{formatDate(invoice.dueDate)}</TableCell>
                            <TableCell align="right">
                              {money(invoice.totalAmount, invoice.currency)}
                            </TableCell>
                            <TableCell align="right" className="font-medium text-foreground">
                              {money(invoice.balance, invoice.currency)}
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={invoice.status} />
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>

                {filteredOutstanding.length > 0 && (
                  <div className="border-t border-border px-4 py-3 sm:px-5">
                    <Pagination
                      page={page}
                      pageSize={pageSize}
                      total={filteredOutstanding.length}
                      onPageChange={setPage}
                      onPageSizeChange={(size) => {
                        setPageSize(size);
                        setPage(1);
                      }}
                    />
                  </div>
                )}
              </Card>
            </TabsContent>

            <TabsContent value="revenue">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card className="overflow-hidden">
                  <div className="border-b border-border px-4 py-3 sm:px-5">
                    <h2 className="text-base font-semibold text-foreground">Billed by fee category</h2>
                    <p className="text-sm text-muted-foreground">
                      Invoice line items, excluding void and cancelled invoices.
                    </p>
                  </div>
                  <TableContainer className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Category</TableHead>
                          <TableHead align="right">Amount</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(report?.revenueByCategory ?? []).length === 0 ? (
                          <TableEmptyRow colSpan={2}>
                            <EmptyState
                              title="No billed items yet"
                              description="Issue fee invoices to see revenue by category."
                            />
                          </TableEmptyRow>
                        ) : (
                          report!.revenueByCategory.map((entry, index) => (
                            <TableRow key={entry.category?.id ?? `category-${index}`}>
                              <TableCell className="font-medium text-foreground">
                                {entry.category?.name ?? 'Uncategorised'}
                                {entry.category?.code && (
                                  <p className="mt-0.5 text-xs font-normal text-muted-foreground">
                                    {entry.category.code}
                                  </p>
                                )}
                              </TableCell>
                              <TableCell align="right">
                                {money(entry.amount, displayCurrency)}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Card>

                <Card className="overflow-hidden">
                  <div className="border-b border-border px-4 py-3 sm:px-5">
                    <h2 className="text-base font-semibold text-foreground">Collections by method</h2>
                    <p className="text-sm text-muted-foreground">
                      Successful payments only, grouped by how they were collected.
                    </p>
                  </div>
                  <TableContainer className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Method</TableHead>
                          <TableHead align="right">Payments</TableHead>
                          <TableHead align="right">Amount</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(report?.collectionsByMethod ?? []).length === 0 ? (
                          <TableEmptyRow colSpan={3}>
                            <EmptyState
                              title="No collections yet"
                              description="Recorded payments appear here grouped by method."
                            />
                          </TableEmptyRow>
                        ) : (
                          report!.collectionsByMethod.map((entry) => (
                            <TableRow key={entry.method}>
                              <TableCell className="font-medium text-foreground">
                                {humanizeStatus(entry.method)}
                              </TableCell>
                              <TableCell align="right">{entry.count}</TableCell>
                              <TableCell align="right">
                                {money(entry.amount, displayCurrency)}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Card>
              </div>
            </TabsContent>

            <TabsContent value="payments">
              <Card className="overflow-hidden">
                <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Recent payments</h2>
                    <p className="text-sm text-muted-foreground">
                      The most recent successful collections recorded for this school.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={exportRecentPayments}
                      leftIcon={<Download className="h-4 w-4" />}
                    >
                      Export CSV
                    </Button>
                    <Link href="/dashboard/finance/payments">
                      <Button variant="ghost" size="sm">
                        See all payments
                      </Button>
                    </Link>
                  </div>
                </div>

                <TableContainer className="rounded-none border-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Reference</TableHead>
                        <TableHead>Student</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead align="right">Amount</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {recentPayments.length === 0 ? (
                        <TableEmptyRow colSpan={6}>
                          <EmptyState
                            icon={<CreditCard className="h-6 w-6" />}
                            title="No payments recorded yet"
                            description="Collections appear here as soon as the finance office records them."
                          />
                        </TableEmptyRow>
                      ) : (
                        recentPayments.map((payment) => (
                          <TableRow key={payment.id}>
                            <TableCell className="font-medium text-foreground">
                              {payment.paymentReference}
                              {payment.externalReference && (
                                <p className="mt-0.5 text-xs font-normal text-muted-foreground">
                                  {payment.externalReference}
                                </p>
                              )}
                            </TableCell>
                            <TableCell>
                              {studentName(payment.student)}
                              {payment.student?.studentNumber && (
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  {payment.student.studentNumber}
                                </p>
                              )}
                            </TableCell>
                            <TableCell>{formatDate(payment.paymentDate)}</TableCell>
                            <TableCell>{humanizeStatus(payment.paymentMethod)}</TableCell>
                            <TableCell align="right" className="font-medium text-foreground">
                              {money(payment.amount, payment.currency)}
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={payment.status} />
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Card>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

function MetricCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-overline">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-foreground">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}
