'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CreditCard, Eye, FileText, RefreshCw } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable, LoadingSpinner } from '@/components/ui/loading-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Select } from '@/components/ui/input';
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

interface InvoiceItem {
  id: string;
  description: string;
  unitAmount?: string | number;
  totalAmount: string | number;
  feeCategory?: { id: string; name: string; code: string } | null;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  currency: string;
  subtotal: string | number;
  discountTotal: string | number;
  totalAmount: string | number;
  amountPaid: string | number;
  balance: string | number;
  status: string;
  issueDate: string;
  dueDate: string;
  student?: { id: string; firstName?: string; lastName?: string; studentNumber?: string } | null;
  items?: InvoiceItem[];
}

interface InvoiceDetail extends InvoiceRow {
  academicYear?: { name?: string } | null;
  term?: { name?: string } | null;
  class?: { name?: string } | null;
  allocations?: Array<{
    id: string;
    amount: string | number;
    payment?: {
      id: string;
      paymentReference: string;
      paymentDate: string;
      status: string;
      paymentMethod: string;
    } | null;
  }>;
}

const INVOICE_STATUSES = [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'VOID',
  'CANCELLED',
];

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

function studentName(student?: { firstName?: string; lastName?: string } | null) {
  if (!student) return 'Unknown student';
  const name = `${student.firstName ?? ''} ${student.lastName ?? ''}`.trim();
  return name || 'Unknown student';
}

export default function FinanceInvoicesPage() {
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<InvoiceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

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
      const query = params.toString();
      const data = await apiFetch(`/finance/invoices${query ? `?${query}` : ''}`);
      setInvoices(Array.isArray(data) ? data : []);
    } catch (err) {
      setInvoices([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter]);

  const openDetail = useCallback(async (id: string) => {
    setDetailId(id);
    setDetail(null);
    setDetailError('');
    setDetailLoading(true);
    try {
      const data = await apiFetch(`/finance/invoices/${id}`);
      setDetail(data);
    } catch (err) {
      setDetailError(ApiError.getStandardErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  function closeDetail() {
    setDetailId(null);
    setDetail(null);
    setDetailError('');
  }

  const paged = useMemo(
    () => invoices.slice((page - 1) * pageSize, page * pageSize),
    [invoices, page, pageSize],
  );

  const activeFilters = (search.trim() ? 1 : 0) + (statusFilter ? 1 : 0);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Finance"
        title="Fee invoices"
        description="Every student fee invoice issued by your school, with its paid amount, balance and status."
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
            <Link href="/dashboard/finance/payments">
              <Button size="sm" leftIcon={<CreditCard className="h-4 w-4" />}>
                Record payment
              </Button>
            </Link>
          </>
        }
      />

      <Card className="overflow-hidden">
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
                placeholder="Search invoice number, student name or number…"
                aria-label="Search invoices"
              />
            </div>
            <div className="w-full sm:w-52">
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                options={[
                  { value: '', label: 'All statuses' },
                  ...INVOICE_STATUSES.map((status) => ({
                    value: status,
                    label: humanizeStatus(status),
                  })),
                ]}
              />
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
              title="Invoices could not be loaded"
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
                    <TableHead>Invoice</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Issued</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead align="right">Total</TableHead>
                    <TableHead align="right">Paid</TableHead>
                    <TableHead align="right">Balance</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Open</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={9}>
                      <EmptyState
                        icon={<FileText className="h-6 w-6" />}
                        title={invoices.length === 0 ? 'No invoices yet' : 'No invoices match these filters'}
                        description={
                          invoices.length === 0
                            ? 'Invoices appear here once students have been billed.'
                            : 'Adjust the search or status filter to see more invoices.'
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((invoice) => (
                      <TableRow key={invoice.id}>
                        <TableCell className="font-medium text-foreground">
                          {invoice.invoiceNumber}
                          {invoice.items?.length ? (
                            <p className="mt-0.5 line-clamp-1 text-xs font-normal text-muted-foreground">
                              {invoice.items.map((item) => item.description).join(', ')}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {studentName(invoice.student)}
                          {invoice.student?.studentNumber && (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {invoice.student.studentNumber}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>{formatDate(invoice.issueDate)}</TableCell>
                        <TableCell>{formatDate(invoice.dueDate)}</TableCell>
                        <TableCell align="right">
                          {money(invoice.totalAmount, invoice.currency)}
                        </TableCell>
                        <TableCell align="right">
                          {money(invoice.amountPaid, invoice.currency)}
                        </TableCell>
                        <TableCell align="right" className="font-medium text-foreground">
                          {money(invoice.balance, invoice.currency)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={invoice.status} />
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => openDetail(invoice.id)}
                            leftIcon={<Eye className="h-3.5 w-3.5" />}
                          >
                            View
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {invoices.length > 0 && (
              <div className="border-t border-border px-4 py-3 sm:px-5">
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={invoices.length}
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
        isOpen={Boolean(detailId)}
        onClose={closeDetail}
        title={detail ? `Invoice ${detail.invoiceNumber}` : 'Invoice'}
        size="xl"
        footerActions={
          <Button variant="outline" onClick={closeDetail}>
            Close
          </Button>
        }
      >
        {detailLoading ? (
          <LoadingSpinner label="Loading invoice…" />
        ) : detailError ? (
          <ErrorState
            title="This invoice could not be loaded"
            description={detailError}
            action={
              detailId ? (
                <Button variant="outline" size="sm" onClick={() => openDetail(detailId)}>
                  Try again
                </Button>
              ) : undefined
            }
          />
        ) : detail ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-overline">Student</p>
                <p className="text-sm font-medium text-foreground">{studentName(detail.student)}</p>
                {detail.student?.studentNumber && (
                  <p className="text-xs text-muted-foreground">{detail.student.studentNumber}</p>
                )}
              </div>
              <div>
                <p className="text-overline">Period</p>
                <p className="text-sm text-foreground">
                  {detail.academicYear?.name ?? '-'}
                  {detail.term?.name ? ` · ${detail.term.name}` : ''}
                  {detail.class?.name ? ` · ${detail.class.name}` : ''}
                </p>
                <p className="text-xs text-muted-foreground">
                  Issued {formatDate(detail.issueDate)} · Due {formatDate(detail.dueDate)}
                </p>
              </div>
            </div>

            <div>
              <p className="text-overline mb-2">Line items</p>
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Description</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead align="right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(detail.items ?? []).length === 0 ? (
                      <TableEmptyRow colSpan={3}>
                        <EmptyState
                          title="No line items"
                          description="This invoice was created without itemised fee lines."
                        />
                      </TableEmptyRow>
                    ) : (
                      detail.items!.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="font-medium text-foreground">
                            {item.description}
                          </TableCell>
                          <TableCell>{item.feeCategory?.name ?? '-'}</TableCell>
                          <TableCell align="right">
                            {money(item.totalAmount, detail.currency)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </div>

            <div className="ml-auto w-full max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span>{money(detail.subtotal, detail.currency)}</span>
              </div>
              {Number(detail.discountTotal ?? 0) > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Discount</span>
                  <span>-{money(detail.discountTotal, detail.currency)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-border pt-2 font-semibold text-foreground">
                <span>Total</span>
                <span>{money(detail.totalAmount, detail.currency)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Paid</span>
                <span>{money(detail.amountPaid, detail.currency)}</span>
              </div>
              <div className="flex justify-between font-semibold text-foreground">
                <span>Balance</span>
                <span>{money(detail.balance, detail.currency)}</span>
              </div>
            </div>

            <div>
              <p className="text-overline mb-2">Payments applied</p>
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Reference</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="right">Allocated</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(detail.allocations ?? []).length === 0 ? (
                      <TableEmptyRow colSpan={5}>
                        <EmptyState
                          title="No payments applied"
                          description="No payment has been allocated to this invoice yet."
                        />
                      </TableEmptyRow>
                    ) : (
                      detail.allocations!.map((allocation) => (
                        <TableRow key={allocation.id}>
                          <TableCell className="font-medium text-foreground">
                            {allocation.payment?.paymentReference ?? '-'}
                          </TableCell>
                          <TableCell>{formatDate(allocation.payment?.paymentDate)}</TableCell>
                          <TableCell>
                            {humanizeStatus(allocation.payment?.paymentMethod)}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={allocation.payment?.status} />
                          </TableCell>
                          <TableCell align="right">
                            {money(allocation.amount, detail.currency)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </div>

            <div className="flex items-center justify-between gap-3">
              <StatusBadge status={detail.status} />
              <Link href="/dashboard/finance/payments">
                <Button size="sm" leftIcon={<CreditCard className="h-4 w-4" />}>
                  Record a payment
                </Button>
              </Link>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
