'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Receipt, Loader2, AlertCircle, FileText } from 'lucide-react';
import { apiFetch } from '@/lib/api/client';

const STATUS_STYLES: Record<string, string> = {
  DRAFT: 'bg-warm-100 text-warm-700',
  ISSUED: 'bg-warning-100 text-warning-800',
  OVERDUE: 'bg-danger-50 text-danger-700',
  PAID: 'bg-success-100 text-success-800',
  VOID: 'bg-warm-100 text-warm-600',
  CANCELLED: 'bg-warm-100 text-warm-600',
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

export default function BillingHistoryPage() {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadInvoices() {
      try {
        const data = await apiFetch('/subscriptions/invoices');
        setInvoices(Array.isArray(data) ? data : []);
      } catch (err: any) {
        setError(err?.message || 'Unable to load invoices.');
      } finally {
        setLoading(false);
      }
    }
    loadInvoices();
  }, []);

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
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-charcoal-900 sm:text-3xl">
            <Receipt className="text-forest-700" /> Subscription Invoices
          </h1>
          <p className="mt-0.5 text-xs font-medium text-warm-500 sm:text-sm">
            Every platform invoice for this school, newest first.
          </p>
        </div>
      </div>

      {error && (
        <p className="flex items-center gap-2 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-xs font-semibold text-danger-700">
          <AlertCircle size={16} /> {error}
        </p>
      )}

      <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm font-medium text-warm-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading invoices…
          </div>
        ) : invoices.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <FileText className="text-warm-300" size={32} />
            <p className="text-sm font-semibold text-charcoal-900">No invoices yet</p>
            <p className="max-w-sm text-xs text-warm-500">
              Invoices appear here when you subscribe to a plan or when your plan renews.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto scrollbar-thin">
            <table className="min-w-full divide-y divide-warm-200">
              <thead className="bg-ivory-50">
                <tr>
                  <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-400 sm:px-6">
                    Invoice
                  </th>
                  <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-400 sm:px-6">
                    Issued
                  </th>
                  <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-400 sm:px-6">
                    Due
                  </th>
                  <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-400 sm:px-6">
                    Amount
                  </th>
                  <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-400 sm:px-6">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-100 bg-card">
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="transition-colors hover:bg-sage-50/30">
                    <td className="px-4 py-4 text-xs font-bold text-charcoal-900 sm:px-6 sm:text-sm">
                      {invoice.invoiceNumber}
                    </td>
                    <td className="px-4 py-4 text-xs font-semibold text-warm-500 sm:px-6">
                      {formatDate(invoice.issueDate)}
                    </td>
                    <td className="px-4 py-4 text-xs font-semibold text-warm-500 sm:px-6">
                      {formatDate(invoice.dueDate)}
                    </td>
                    <td className="px-4 py-4 text-xs font-bold text-charcoal-900 sm:px-6 sm:text-sm">
                      {formatAmount(invoice.total, invoice.currency)}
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-xs leading-relaxed text-warm-500">
        Need help with a payment? Share the invoice number with the platform team from{' '}
        <Link href="/dashboard/messages" className="font-semibold text-forest-700 hover:underline">
          Direct Messages
        </Link>
        .
      </p>
    </div>
  );
}
