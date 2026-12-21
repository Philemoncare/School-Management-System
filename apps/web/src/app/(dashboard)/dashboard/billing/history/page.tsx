'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Download,
  FileText,
  Loader2,
  Receipt,
  Search,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { formatGhsPesewas, toPesewas } from '@/lib/format/money';

const STATUS_STYLES: Record<string, string> = {
  DRAFT: 'bg-warm-100 text-warm-700',
  ISSUED: 'bg-warning-100 text-warning-800',
  OVERDUE: 'bg-danger-50 text-danger-700',
  PAID: 'bg-success-100 text-success-800',
  VOID: 'bg-warm-100 text-warm-600',
  CANCELLED: 'bg-warm-100 text-warm-600',
};

function formatDate(value: unknown) {
  if (!value) return '-';
  try {
    return new Date(String(value)).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '-';
  }
}

function pesewasOf(value: any): number {
  if (!value) return 0;
  if (value.totalPesewas !== undefined && value.totalPesewas !== null) {
    return Number(value.totalPesewas);
  }
  return toPesewas(value.total ?? 0);
}

export default function BillingHistoryPage() {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [invoiceData, paymentData] = await Promise.allSettled([
          apiFetch('/subscriptions/payments/invoices'),
          apiFetch('/subscriptions/payments'),
        ]);
        if (!active) return;
        if (invoiceData.status === 'fulfilled') {
          setInvoices(Array.isArray(invoiceData.value) ? invoiceData.value : []);
        } else {
          throw invoiceData.reason;
        }
        if (paymentData.status === 'fulfilled') {
          setPayments(Array.isArray(paymentData.value) ? paymentData.value : []);
        }
      } catch (err: any) {
        if (active) setError(err?.message || 'Unable to load invoices.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return invoices.filter((invoice) => {
      if (statusFilter && String(invoice.status) !== statusFilter) return false;
      if (!term) return true;
      return [
        invoice.invoiceNumber,
        invoice.description,
        invoice.planName,
        invoice.subscription?.plan?.name,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [invoices, search, statusFilter]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/billing"
          className="rounded-xl border border-warm-200 bg-card p-2.5 text-warm-600 transition-colors hover:text-charcoal-900"
        >
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-2.5">
            <Receipt className="text-forest-700" /> Subscription Invoices
          </h1>
          <p className="mt-0.5 text-xs font-medium text-warm-500 sm:text-sm">
            Every subscription invoice and receipt for your school. All amounts are in GHS.
          </p>
        </div>
      </div>

      {error && (
        <p className="flex items-center gap-2 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-xs font-semibold text-danger-700">
          <AlertCircle size={16} /> {error}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-center gap-2 rounded-2xl border border-warm-200 bg-card px-4 py-2.5">
          <Search size={16} className="shrink-0 text-warm-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search invoice number, plan or description…"
            className="w-full border-none bg-transparent text-xs font-medium text-charcoal-900 outline-hidden focus:ring-0"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="h-11 rounded-2xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-hidden focus:ring-2 focus:ring-forest-600"
        >
          <option value="">All statuses</option>
          {['DRAFT', 'ISSUED', 'OVERDUE', 'PAID', 'VOID', 'CANCELLED'].map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm font-medium text-warm-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading invoices…
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <FileText className="text-warm-300" size={32} />
            <p className="text-sm font-semibold text-charcoal-900">No invoices found</p>
            <p className="max-w-sm text-xs text-warm-500">
              Invoices appear here when you subscribe to a plan, upgrade, or when your plan renews.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto scrollbar-thin">
            <table className="min-w-full divide-y divide-warm-200">
              <thead className="bg-ivory-50">
                <tr>
                  {['Invoice', 'Issued', 'Due', 'Amount', 'Balance', 'Status', ''].map((label) => (
                    <th
                      key={label || 'actions'}
                      className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-400 sm:px-6"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-100 bg-card">
                {filtered.map((invoice) => {
                  const totalPesewas = pesewasOf(invoice);
                  const paidPesewas = Number(invoice.paidPesewas ?? 0);
                  return (
                    <tr key={invoice.id} className="transition-colors hover:bg-sage-50/30">
                      <td className="px-4 py-4 text-xs font-bold text-charcoal-900 sm:px-6 sm:text-sm">
                        {invoice.invoiceNumber}
                        {invoice.description && (
                          <p className="mt-0.5 max-w-[240px] truncate text-[10px] font-medium text-warm-500">
                            {invoice.description}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-4 text-xs font-semibold text-warm-500 sm:px-6">
                        {formatDate(invoice.issueDate)}
                      </td>
                      <td className="px-4 py-4 text-xs font-semibold text-warm-500 sm:px-6">
                        {formatDate(invoice.dueDate)}
                      </td>
                      <td className="px-4 py-4 text-xs font-bold text-charcoal-900 sm:px-6 sm:text-sm">
                        {formatGhsPesewas(totalPesewas)}
                      </td>
                      <td className="px-4 py-4 text-xs font-bold text-charcoal-900 sm:px-6 sm:text-sm">
                        {formatGhsPesewas(Math.max(0, totalPesewas - paidPesewas))}
                      </td>
                      <td className="px-4 py-4 sm:px-6">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            STATUS_STYLES[String(invoice.status)] || STATUS_STYLES.DRAFT
                          }`}
                        >
                          {String(invoice.status)}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-right sm:px-6">
                        <Link href={`/dashboard/billing/invoices/${invoice.id}`}>
                          <Button variant="outline" size="sm" leftIcon={<Download size={14} />}>
                            {String(invoice.status) === 'PAID' ? 'Receipt' : 'View'}
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
        <h2 className="text-sm font-bold text-charcoal-900">Payment history</h2>
        <p className="mt-0.5 text-xs text-warm-500">
          A transaction counts as revenue only after Paystack verification succeeds.
        </p>
        {payments.length === 0 ? (
          <p className="mt-4 rounded-xl border border-warm-100 bg-ivory-50 px-4 py-4 text-xs font-medium text-warm-500">
            No Mobile Money transactions yet.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-warm-100">
            {payments.map((payment) => (
              <div
                key={payment.id}
                className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-mono text-[11px] font-bold text-charcoal-900">
                    {payment.reference}
                  </p>
                  <p className="text-[10px] font-medium text-warm-500">
                    {payment.momoProvider || payment.channel || 'Mobile Money'} ·{' '}
                    {formatDate(payment.paymentDate || payment.createdAt)}
                    {payment.invoiceNumber ? ` · ${payment.invoiceNumber}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-charcoal-900">
                    {formatGhsPesewas(payment.amountPesewas ?? toPesewas(payment.amount))}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      payment.status === 'SUCCESS'
                        ? 'bg-success-100 text-success-800'
                        : payment.status === 'FAILED'
                          ? 'bg-danger-50 text-danger-700'
                          : 'bg-warning-100 text-warning-800'
                    }`}
                  >
                    {payment.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="text-xs leading-relaxed text-warm-500">
        Need help with a payment? Share the invoice number with SchooMA support from{' '}
        <Link href="/dashboard/messages" className="font-semibold text-forest-700 hover:underline">
          Direct Messages
        </Link>
        .
      </p>
    </div>
  );
}
