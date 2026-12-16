'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, apiFetchBlob, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable } from '@/components/ui/loading-state';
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
import { CreditCard, Download, FileText, Info, Receipt } from 'lucide-react';

interface InvoiceItem {
  id: string;
  description: string;
  totalAmount: string | number;
}

interface Invoice {
  id: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  totalAmount: string | number;
  amountPaid: string | number;
  balance: string | number;
  status: string;
  items?: InvoiceItem[];
  academicYear?: { name?: string } | null;
  term?: { name?: string } | null;
}

interface Payment {
  id: string;
  paymentReference: string;
  externalReference?: string | null;
  amount: string | number;
  currency: string;
  paymentMethod: string;
  status: string;
  paymentDate: string;
}

interface ReceiptRecord {
  id: string;
  receiptNumber: string;
  amount: string | number;
  currency: string;
  paymentMethod: string;
  paymentDate: string;
}

interface FinanceSummary {
  billed: number;
  paid: number;
  outstanding: number;
  overdueCount: number;
  invoiceCount: number;
  currency: string | null;
  nextDueDate: string | null;
}

interface SchoolInfo {
  name?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
}

function money(value: string | number | null | undefined, currency?: string | null) {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = currency?.trim().toUpperCase();
  if (code && /^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(safe);
    } catch {
      // Unknown currency code: fall back to a plain amount.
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

function humanize(value?: string | null) {
  if (!value) return '—';
  return value
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/^\w/, (char) => char.toUpperCase());
}

export default function StudentFeesPage() {
  const { activeSchoolId } = useAuth();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [school, setSchool] = useState<SchoolInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [finance, schoolInfo] = await Promise.all([
        apiFetch('/student/finance'),
        apiFetch('/student/school').catch(() => null),
      ]);
      setInvoices(Array.isArray(finance?.invoices) ? finance.invoices : []);
      setPayments(Array.isArray(finance?.payments) ? finance.payments : []);
      setReceipts(Array.isArray(finance?.receipts) ? finance.receipts : []);
      setSummary(finance?.summary ?? null);
      setSchool(schoolInfo ?? null);
    } catch (err) {
      setInvoices([]);
      setPayments([]);
      setReceipts([]);
      setSummary(null);
      setSchool(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    load();
  }, [activeSchoolId, load]);

  async function downloadReceipt(receipt: ReceiptRecord) {
    setDownloadingId(receipt.id);
    try {
      const { blob, filename } = await apiFetchBlob(`/student/receipts/${receipt.id}/pdf`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || `receipt-${receipt.receiptNumber}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  }

  const summaryCurrency = summary?.currency ?? invoices[0]?.currency ?? null;
  const schoolContacts = [
    { label: 'School', value: school?.name },
    { label: 'Address', value: school?.address },
    { label: 'Phone', value: school?.phone },
    { label: 'Email', value: school?.email },
  ].filter((entry) => Boolean(entry.value));

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Finance"
        title="Fees & payments"
        description="Your fee statement, recorded payments, outstanding balance and official receipts."
      />

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={6} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Your fee statement could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={load}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-4">
              <p className="text-overline">Total billed</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {money(summary?.billed, summaryCurrency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {summary?.invoiceCount ?? invoices.length} invoice(s)
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Total paid</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {money(summary?.paid, summaryCurrency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Recorded against your invoices</p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Outstanding</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {money(summary?.outstanding, summaryCurrency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {summary?.nextDueDate ? `Next due ${formatDate(summary.nextDueDate)}` : 'Nothing outstanding'}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Overdue</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {summary?.overdueCount ?? 0}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Invoice(s) past their due date</p>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 py-3 sm:px-5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <FileText className="h-4 w-4" aria-hidden="true" />
                Fee statement
              </h2>
            </div>
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Due date</TableHead>
                    <TableHead align="right">Total</TableHead>
                    <TableHead align="right">Paid</TableHead>
                    <TableHead align="right">Balance</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.length === 0 ? (
                    <TableEmptyRow colSpan={7}>
                      <EmptyState
                        icon={<FileText className="h-6 w-6" />}
                        title="No fee invoices"
                        description="Your school has not issued any fee invoices to your account yet."
                      />
                    </TableEmptyRow>
                  ) : (
                    invoices.map((invoice) => (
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
                          {invoice.academicYear?.name ?? '—'}
                          {invoice.term?.name ? ` · ${invoice.term.name}` : ''}
                        </TableCell>
                        <TableCell>{formatDate(invoice.dueDate)}</TableCell>
                        <TableCell align="right">{money(invoice.totalAmount, invoice.currency)}</TableCell>
                        <TableCell align="right">{money(invoice.amountPaid, invoice.currency)}</TableCell>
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
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 py-3 sm:px-5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <CreditCard className="h-4 w-4" aria-hidden="true" />
                Payment history
              </h2>
            </div>
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reference</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead align="right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      <EmptyState
                        icon={<CreditCard className="h-6 w-6" />}
                        title="No payments recorded"
                        description="Payments appear here once the school finance office records them."
                      />
                    </TableEmptyRow>
                  ) : (
                    payments.map((payment) => (
                      <TableRow key={payment.id}>
                        <TableCell className="font-medium text-foreground">
                          {payment.paymentReference}
                          {payment.externalReference ? (
                            <p className="mt-0.5 text-xs font-normal text-muted-foreground">
                              {payment.externalReference}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>{formatDate(payment.paymentDate)}</TableCell>
                        <TableCell>{humanize(payment.paymentMethod)}</TableCell>
                        <TableCell align="right">{money(payment.amount, payment.currency)}</TableCell>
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

          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 py-3 sm:px-5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <Receipt className="h-4 w-4" aria-hidden="true" />
                Receipts
              </h2>
            </div>
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Receipt</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead align="right">Amount</TableHead>
                    <TableHead align="right">Download</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {receipts.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      <EmptyState
                        icon={<Receipt className="h-6 w-6" />}
                        title="No receipts issued"
                        description="A receipt is issued for every payment the school records."
                      />
                    </TableEmptyRow>
                  ) : (
                    receipts.map((receipt) => (
                      <TableRow key={receipt.id}>
                        <TableCell className="font-medium text-foreground">
                          {receipt.receiptNumber}
                        </TableCell>
                        <TableCell>{formatDate(receipt.paymentDate)}</TableCell>
                        <TableCell>{humanize(receipt.paymentMethod)}</TableCell>
                        <TableCell align="right">{money(receipt.amount, receipt.currency)}</TableCell>
                        <TableCell align="right">
                          <Button
                            variant="outline"
                            size="xs"
                            isLoading={downloadingId === receipt.id}
                            onClick={() => downloadReceipt(receipt)}
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            PDF
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>

          <Card className="p-4 sm:p-6">
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Info className="h-4 w-4" aria-hidden="true" />
              How to pay
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Payments are recorded by your school&apos;s finance office. Quote the invoice number from your
              fee statement when you pay; the payment and its receipt appear here once it has been
              recorded.
            </p>
            {schoolContacts.length > 0 && (
              <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {schoolContacts.map((entry) => (
                  <div key={entry.label}>
                    <dt className="text-overline">{entry.label}</dt>
                    <dd className="mt-0.5 text-sm text-foreground">{entry.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
