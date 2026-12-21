'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Plus,
  Receipt as ReceiptIcon,
  RefreshCw,
  Search,
  UserCheck,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable, LoadingSpinner } from '@/components/ui/loading-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Input, Select } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { Pagination } from '@/components/ui/pagination';
import { Modal } from '@/components/ui/modal';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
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

interface AllocationRecord {
  id: string;
  amount: string | number;
  invoice?: {
    id: string;
    invoiceNumber: string;
    status: string;
    balance: string | number;
    totalAmount: string | number;
  } | null;
}

interface ReceiptRecord {
  id: string;
  receiptNumber: string;
  amount: string | number;
  currency: string;
  paymentMethod: string;
  paymentDate: string;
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
  verifiedAt?: string | null;
  student?: { id: string; firstName?: string; lastName?: string; studentNumber?: string } | null;
  allocations?: AllocationRecord[];
  receipts?: ReceiptRecord[];
}

interface StudentOption {
  id: string;
  firstName?: string;
  lastName?: string;
  studentNumber?: string;
}

interface OpenInvoice {
  id: string;
  invoiceNumber: string;
  currency: string;
  balance: string | number;
  dueDate: string;
  status: string;
}

const PAYMENT_METHODS = [
  'CASH',
  'BANK_TRANSFER',
  'MOBILE_MONEY',
  'CARD',
  'CHEQUE',
  'ONLINE_PAYMENT',
  'OTHER',
];

const PAYMENT_STATUSES = [
  'PENDING',
  'PROCESSING',
  'SUCCESS',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
];

const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

function money(value: unknown, currency?: string | null) {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (/^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(safe);
    } catch {
      // Unknown ISO code - fall through to a plain amount.
    }
  }
  return safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTime(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function studentName(student?: { firstName?: string; lastName?: string } | null) {
  if (!student) return 'Unknown student';
  const name = `${student.firstName ?? ''} ${student.lastName ?? ''}`.trim();
  return name || 'Unknown student';
}

export default function FinancePaymentsPage() {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [receiptPayment, setReceiptPayment] = useState<PaymentRecord | null>(null);

  const [recordOpen, setRecordOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (statusFilter) params.set('status', statusFilter);
      if (methodFilter) params.set('paymentMethod', methodFilter);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const query = params.toString();
      const data = await apiFetch(`/finance/payments${query ? `?${query}` : ''}`);
      setPayments(Array.isArray(data) ? data : []);
    } catch (err) {
      setPayments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, methodFilter, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, methodFilter, from, to]);

  const paged = useMemo(
    () => payments.slice((page - 1) * pageSize, page * pageSize),
    [payments, page, pageSize],
  );

  const activeFilters =
    (search.trim() ? 1 : 0) +
    (statusFilter ? 1 : 0) +
    (methodFilter ? 1 : 0) +
    (from ? 1 : 0) +
    (to ? 1 : 0);

  function resetFilters() {
    setSearch('');
    setStatusFilter('');
    setMethodFilter('');
    setFrom('');
    setTo('');
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="print:hidden">
        <PageHeader
          badge="Finance"
          title="Payments"
          description="Every payment recorded against student fees, with its reference, allocations and receipt."
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={load}
                disabled={loading}
                leftIcon={<RefreshCw className="h-4 w-4" />}
              >
                Refresh
              </Button>
              <Button size="sm" onClick={() => setRecordOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                Record payment
              </Button>
            </>
          }
        />
      </div>

      <Card className="overflow-hidden print:hidden">
        <div className="p-4 sm:px-5">
          <FilterBar activeCount={activeFilters} onReset={resetFilters}>
            <div className="min-w-[220px] flex-1">
              <SearchField
                value={search}
                onValueChange={setSearch}
                placeholder="Search reference, student name or number…"
                aria-label="Search payments"
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                options={[
                  { value: '', label: 'All statuses' },
                  ...PAYMENT_STATUSES.map((status) => ({
                    value: status,
                    label: humanizeStatus(status),
                  })),
                ]}
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                aria-label="Filter by method"
                value={methodFilter}
                onChange={(event) => setMethodFilter(event.target.value)}
                options={[
                  { value: '', label: 'All methods' },
                  ...PAYMENT_METHODS.map((method) => ({
                    value: method,
                    label: humanizeStatus(method),
                  })),
                ]}
              />
            </div>
            <div className="w-full sm:w-44">
              <DateField label="From" value={from} onChange={setFrom} max={to || undefined} />
            </div>
            <div className="w-full sm:w-44">
              <DateField label="To" value={to} onChange={setTo} min={from || undefined} />
            </div>
          </FilterBar>
        </div>

        {loading ? (
          <div className="p-4 sm:p-6">
            <SkeletonTable rows={6} />
          </div>
        ) : error ? (
          <div className="p-4 sm:p-6">
            <ErrorState
              title="Payments could not be loaded"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={load}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reference</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead align="right">Amount</TableHead>
                    <TableHead>Allocations</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Receipt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={8}>
                      <EmptyState
                        icon={<CreditCard className="h-6 w-6" />}
                        title={payments.length === 0 ? 'No payments recorded' : 'No payments match these filters'}
                        description={
                          payments.length === 0
                            ? 'Record a payment to see it here with its receipt.'
                            : 'Adjust the search, status, method or date filters.'
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((payment) => (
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
                          {payment.allocations?.length ? (
                            <span className="text-sm">
                              {payment.allocations.length} invoice(s)
                            </span>
                          ) : (
                            <span className="text-sm text-muted-foreground">Unallocated</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={payment.status} />
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => setReceiptPayment(payment)}
                            leftIcon={<ReceiptIcon className="h-3.5 w-3.5" />}
                          >
                            {payment.receipts?.length ? 'Receipt' : 'Details'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {payments.length > 0 && (
              <div className="border-t border-border px-4 py-3 sm:px-5">
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={payments.length}
                  onPageChange={setPage}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
                />
              </div>
            )}
          </>
        )}
      </Card>

      <Modal
        isOpen={Boolean(receiptPayment)}
        onClose={() => setReceiptPayment(null)}
        title={receiptPayment ? `Payment ${receiptPayment.paymentReference}` : 'Payment'}
        size="lg"
        className="print:static print:max-h-none print:overflow-visible print:border-0 print:shadow-none"
        footerActions={
          <>
            <Button variant="outline" onClick={() => window.print()}>
              Print
            </Button>
            <Button onClick={() => setReceiptPayment(null)}>Close</Button>
          </>
        }
      >
        {receiptPayment && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-overline">Student</p>
                <p className="text-sm font-medium text-foreground">
                  {studentName(receiptPayment.student)}
                </p>
                {receiptPayment.student?.studentNumber && (
                  <p className="text-xs text-muted-foreground">
                    {receiptPayment.student.studentNumber}
                  </p>
                )}
              </div>
              <div>
                <p className="text-overline">Recorded</p>
                <p className="text-sm text-foreground">{formatDateTime(receiptPayment.paymentDate)}</p>
                <p className="text-xs text-muted-foreground">
                  {receiptPayment.verifiedAt
                    ? `Verified ${formatDateTime(receiptPayment.verifiedAt)}`
                    : 'Not verified'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <p className="text-overline">Amount</p>
                <p className="text-lg font-semibold text-foreground">
                  {money(receiptPayment.amount, receiptPayment.currency)}
                </p>
              </div>
              <div>
                <p className="text-overline">Method</p>
                <p className="text-sm text-foreground">
                  {humanizeStatus(receiptPayment.paymentMethod)}
                </p>
              </div>
              <div>
                <p className="text-overline">Status</p>
                <StatusBadge status={receiptPayment.status} />
              </div>
            </div>

            {receiptPayment.externalReference && (
              <div>
                <p className="text-overline">Transaction reference</p>
                <p className="text-sm text-foreground">{receiptPayment.externalReference}</p>
              </div>
            )}

            <div>
              <p className="text-overline mb-2">Receipts</p>
              {(receiptPayment.receipts ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No receipt has been issued for this payment.
                </p>
              ) : (
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Receipt</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead align="right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {receiptPayment.receipts!.map((receipt) => (
                        <TableRow key={receipt.id}>
                          <TableCell className="font-medium text-foreground">
                            {receipt.receiptNumber}
                          </TableCell>
                          <TableCell>{formatDate(receipt.paymentDate)}</TableCell>
                          <TableCell>{humanizeStatus(receipt.paymentMethod)}</TableCell>
                          <TableCell align="right">
                            {money(receipt.amount, receipt.currency)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </div>

            <div>
              <p className="text-overline mb-2">Invoice allocations</p>
              {(receiptPayment.allocations ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  This payment has not been allocated to an invoice.
                </p>
              ) : (
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice</TableHead>
                        <TableHead>Invoice status</TableHead>
                        <TableHead align="right">Allocated</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {receiptPayment.allocations!.map((allocation) => (
                        <TableRow key={allocation.id}>
                          <TableCell className="font-medium text-foreground">
                            {allocation.invoice?.invoiceNumber ?? '-'}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={allocation.invoice?.status} />
                          </TableCell>
                          <TableCell align="right">
                            {money(allocation.amount, receiptPayment.currency)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </div>
          </div>
        )}
      </Modal>

      {recordOpen && (
        <RecordPaymentModal
          onClose={() => setRecordOpen(false)}
          onRecorded={async () => {
            setRecordOpen(false);
            await load();
          }}
        />
      )}
    </div>
  );
}

function RecordPaymentModal({
  onClose,
  onRecorded,
}: {
  onClose: () => void;
  onRecorded: () => void | Promise<void>;
}) {
  const [studentQuery, setStudentQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<StudentOption | null>(null);

  const [openInvoices, setOpenInvoices] = useState<OpenInvoice[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [invoicesError, setInvoicesError] = useState('');

  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [externalReference, setExternalReference] = useState('');
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(studentQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [studentQuery]);

  useEffect(() => {
    let active = true;
    (async () => {
      setStudentsLoading(true);
      setStudentsError('');
      try {
        const params = new URLSearchParams({ limit: '20' });
        if (debouncedQuery) params.set('search', debouncedQuery);
        const data = await apiFetch(`/students?${params.toString()}`);
        if (!active) return;
        setStudents(Array.isArray(data?.items) ? data.items : []);
      } catch (err) {
        if (!active) return;
        setStudents([]);
        setStudentsError(ApiError.getStandardErrorMessage(err));
      } finally {
        if (active) setStudentsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [debouncedQuery]);

  useEffect(() => {
    if (!selectedStudent) return;
    let active = true;
    (async () => {
      setInvoicesLoading(true);
      setInvoicesError('');
      try {
        const data = await apiFetch(
          `/finance/outstanding?studentId=${encodeURIComponent(selectedStudent.id)}`,
        );
        if (!active) return;
        setOpenInvoices(Array.isArray(data) ? data : []);
      } catch (err) {
        if (!active) return;
        setOpenInvoices([]);
        setInvoicesError(ApiError.getStandardErrorMessage(err));
      } finally {
        if (active) setInvoicesLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedStudent]);

  const invoiceCurrencies = useMemo(
    () => Array.from(new Set(openInvoices.map((invoice) => invoice.currency?.toUpperCase()).filter(Boolean))),
    [openInvoices],
  );
  const currency = invoiceCurrencies.length === 1 ? invoiceCurrencies[0] : null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!selectedStudent) {
      setFormError('Select the student this payment belongs to.');
      return;
    }
    const trimmedAmount = amount.trim();
    if (!AMOUNT_PATTERN.test(trimmedAmount) || Number(trimmedAmount) <= 0) {
      setFormError('Enter an amount greater than zero, with at most two decimal places.');
      return;
    }

    const explicitAllocations: Array<{ invoiceId: string; amount: number }> = [];
    for (const [invoiceId, raw] of Object.entries(allocations)) {
      const value = raw.trim();
      if (!value) continue;
      if (!AMOUNT_PATTERN.test(value) || Number(value) <= 0) {
        setFormError('Every allocation must be an amount greater than zero with at most two decimals.');
        return;
      }
      explicitAllocations.push({ invoiceId, amount: Number(value) });
    }

    setSaving(true);
    setFormError('');
    try {
      await apiFetch('/finance/payments/record', {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedStudent.id,
          amount: Number(trimmedAmount),
          ...(currency ? { currency } : {}),
          paymentMethod,
          ...(externalReference.trim() ? { externalReference: externalReference.trim() } : {}),
          ...(explicitAllocations.length ? { allocations: explicitAllocations } : {}),
        }),
      });
      showFeedback('SUCCESS', 'Payment recorded and a receipt issued.');
      await onRecorded();
    } catch (err) {
      setFormError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Record a payment"
      description="Records a payment received by the school and issues a receipt. Nothing is marked paid until the server accepts it."
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="record-payment-form"
            isLoading={saving}
            disabled={!selectedStudent}
          >
            Record payment
          </Button>
        </>
      }
    >
      <form id="record-payment-form" onSubmit={submit} className="space-y-5">
        {formError && <Alert type="error">{formError}</Alert>}

        {!selectedStudent ? (
          <div className="space-y-3">
            <SearchField
              value={studentQuery}
              onValueChange={setStudentQuery}
              placeholder="Search student by name or number…"
              aria-label="Search students"
            />
            {studentsLoading ? (
              <LoadingSpinner label="Searching students…" />
            ) : studentsError ? (
              <ErrorState
                title="Students could not be loaded"
                description={studentsError}
                action={
                  <Button variant="outline" size="sm" onClick={() => setDebouncedQuery(studentQuery.trim())}>
                    Try again
                  </Button>
                }
              />
            ) : students.length === 0 ? (
              <EmptyState
                icon={<Search className="h-6 w-6" />}
                title="No students found"
                description="Try a different name or student number."
              />
            ) : (
              <div className="max-h-64 divide-y divide-border overflow-y-auto rounded-surface border border-border">
                {students.map((student) => (
                  <button
                    key={student.id}
                    type="button"
                    onClick={() => {
                      setSelectedStudent(student);
                      setAllocations({});
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40"
                  >
                    <span>
                      <span className="block text-sm font-medium text-foreground">
                        {studentName(student)}
                      </span>
                      {student.studentNumber && (
                        <span className="block text-xs text-muted-foreground">
                          {student.studentNumber}
                        </span>
                      )}
                    </span>
                    <UserCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3 rounded-surface border border-border bg-muted p-3">
              <div>
                <p className="text-sm font-medium text-foreground">{studentName(selectedStudent)}</p>
                {selectedStudent.studentNumber && (
                  <p className="text-xs text-muted-foreground">{selectedStudent.studentNumber}</p>
                )}
              </div>
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  setSelectedStudent(null);
                  setOpenInvoices([]);
                  setAllocations({});
                }}
              >
                Change student
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Amount received"
                required
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                helperText={
                  currency
                    ? `Amounts are recorded in ${currency}.`
                    : 'The amount is recorded in the school currency.'
                }
              />
              <Select
                label="Payment method"
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value)}
                options={PAYMENT_METHODS.map((method) => ({
                  value: method,
                  label: humanizeStatus(method),
                }))}
              />
            </div>

            <Input
              label="Transaction reference"
              placeholder="Bank slip, mobile money or cheque number"
              value={externalReference}
              onChange={(event) => setExternalReference(event.target.value)}
              helperText="Optional. Stored with the payment for reconciliation."
            />

            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">Apply to invoices</p>
              <p className="text-xs text-muted-foreground">
                Leave the amounts blank to let the system apply the payment to the oldest
                outstanding invoices automatically.
              </p>
              {invoicesLoading ? (
                <LoadingSpinner label="Loading outstanding invoices…" />
              ) : invoicesError ? (
                <ErrorState
                  title="Outstanding invoices could not be loaded"
                  description={invoicesError}
                />
              ) : openInvoices.length === 0 ? (
                <Alert type="info">
                  This student has no outstanding invoice. The payment will be recorded as
                  unallocated.
                </Alert>
              ) : (
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice</TableHead>
                        <TableHead>Due</TableHead>
                        <TableHead align="right">Balance</TableHead>
                        <TableHead align="right">Allocate</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {openInvoices.map((invoice) => (
                        <TableRow key={invoice.id}>
                          <TableCell className="font-medium text-foreground">
                            {invoice.invoiceNumber}
                          </TableCell>
                          <TableCell>{formatDate(invoice.dueDate)}</TableCell>
                          <TableCell align="right">
                            {money(invoice.balance, invoice.currency)}
                          </TableCell>
                          <TableCell align="right">
                            <Input
                              inputMode="decimal"
                              placeholder="0.00"
                              aria-label={`Amount to allocate to ${invoice.invoiceNumber}`}
                              className="ml-auto w-28 text-right"
                              value={allocations[invoice.id] ?? ''}
                              onChange={(event) =>
                                setAllocations((previous) => ({
                                  ...previous,
                                  [invoice.id]: event.target.value,
                                }))
                              }
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}
