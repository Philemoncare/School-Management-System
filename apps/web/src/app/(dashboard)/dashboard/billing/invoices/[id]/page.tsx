'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, Download, Loader2, Printer, ShieldCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { formatGhsPesewas, toPesewas } from '@/lib/format/money';

function formatDate(value: unknown, withTime = false) {
  if (!value) return '—';
  try {
    return new Date(String(value)).toLocaleString(undefined, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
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
  return toPesewas(value.total ?? value.amount ?? 0);
}

export default function SubscriptionInvoicePage() {
  const params = useParams<{ id: string }>();
  const invoiceId = params?.id;
  const [invoice, setInvoice] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!invoiceId) return;
    let active = true;
    (async () => {
      try {
        const data = await apiFetch(`/subscriptions/payments/invoices/${invoiceId}`);
        if (active) setInvoice(data);
      } catch (err: any) {
        if (active) setError(err?.message || 'Unable to load this invoice.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [invoiceId]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 p-16 text-sm font-medium text-warm-500">
        <Loader2 size={18} className="animate-spin text-forest-700" /> Loading document…
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6">
        <p className="flex items-center gap-2 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700">
          <AlertCircle size={16} /> {error || 'Invoice not found.'}
        </p>
        <Link href="/dashboard/billing/history">
          <Button variant="outline" leftIcon={<ArrowLeft size={15} />}>
            Back to invoices
          </Button>
        </Link>
      </div>
    );
  }

  const isReceipt = String(invoice.status) === 'PAID';
  const totalPesewas = pesewasOf(invoice);
  const paidPesewas = Number(invoice.paidPesewas ?? 0);
  const outstandingPesewas = Math.max(
    0,
    invoice.outstandingPesewas !== undefined
      ? Number(invoice.outstandingPesewas)
      : totalPesewas - paidPesewas,
  );

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href="/dashboard/billing/history"
          className="inline-flex items-center gap-2 rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold text-warm-600 hover:text-charcoal-900"
        >
          <ArrowLeft size={15} /> Back to invoices
        </Link>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => window.print()}
            leftIcon={<Printer size={15} />}
          >
            Print
          </Button>
          <Button onClick={() => window.print()} leftIcon={<Download size={15} />}>
            Download PDF
          </Button>
        </div>
      </div>

      <article className="rounded-3xl border border-warm-200 bg-white p-6 text-charcoal-900 shadow-xs sm:p-10 print:rounded-none print:border-0 print:shadow-none">
        <header className="flex flex-col gap-4 border-b border-warm-200 pb-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-forest-700">
              SchooMA Billing
            </p>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl mt-1">
              {isReceipt ? 'Payment Receipt' : 'Subscription Invoice'}
            </h1>
            <p className="mt-1 text-sm font-semibold text-warm-500">{invoice.invoiceNumber}</p>
          </div>
          <div className="text-left sm:text-right">
            <span
              className={`inline-flex rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${
                isReceipt
                  ? 'bg-success-100 text-success-800'
                  : outstandingPesewas > 0
                    ? 'bg-warning-100 text-warning-800'
                    : 'bg-forest-50 text-forest-800'
              }`}
            >
              {isReceipt ? 'Paid' : invoice.status}
            </span>
            <p className="mt-2 text-[11px] font-medium text-warm-500">
              Issued {formatDate(invoice.issueDate)}
            </p>
            <p className="text-[11px] font-medium text-warm-500">
              Due {formatDate(invoice.dueDate)}
            </p>
          </div>
        </header>

        <section className="grid grid-cols-1 gap-6 border-b border-warm-200 py-6 sm:grid-cols-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-warm-400">Billed to</p>
            <p className="mt-1 text-sm font-bold">{invoice.school?.name || 'School'}</p>
            {invoice.school?.code && (
              <p className="text-xs font-medium text-warm-500">School code: {invoice.school.code}</p>
            )}
            {invoice.school?.address && (
              <p className="text-xs font-medium text-warm-500">{invoice.school.address}</p>
            )}
            {invoice.school?.email && (
              <p className="text-xs font-medium text-warm-500">{invoice.school.email}</p>
            )}
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-warm-400">Plan</p>
            <p className="mt-1 text-sm font-bold">{invoice.plan?.name || 'Subscription'}</p>
            {invoice.description && (
              <p className="text-xs font-medium text-warm-500">{invoice.description}</p>
            )}
            {invoice.billingPeriodStart && invoice.billingPeriodEnd && (
              <p className="mt-1 text-xs font-medium text-warm-500">
                Service period: {formatDate(invoice.billingPeriodStart)} –{' '}
                {formatDate(invoice.billingPeriodEnd)}
              </p>
            )}
          </div>
        </section>

        <section className="overflow-x-auto py-6">
          <table className="w-full">
            <thead>
              <tr className="border-b border-warm-200">
                <th className="py-2 text-left text-[10px] font-bold uppercase tracking-wider text-warm-400">
                  Description
                </th>
                <th className="py-2 text-right text-[10px] font-bold uppercase tracking-wider text-warm-400">
                  Amount (GHS)
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-warm-100">
                <td className="py-3 text-sm font-medium">
                  {invoice.description || `Subscription — ${invoice.plan?.name || 'SchoolMA plan'}`}
                </td>
                <td className="py-3 text-right text-sm font-bold">
                  {formatGhsPesewas(pesewasOf(invoice))}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="ml-auto mt-4 w-full max-w-xs space-y-1.5 text-sm">
            <div className="flex justify-between text-warm-600">
              <span>Subtotal</span>
              <span>{formatGhsPesewas(Number(invoice.subtotalPesewas ?? totalPesewas))}</span>
            </div>
            {Number(invoice.discountPesewas ?? 0) > 0 && (
              <div className="flex justify-between text-warm-600">
                <span>Discount</span>
                <span>-{formatGhsPesewas(Number(invoice.discountPesewas))}</span>
              </div>
            )}
            {Number(invoice.taxPesewas ?? 0) > 0 && (
              <div className="flex justify-between text-warm-600">
                <span>Tax</span>
                <span>{formatGhsPesewas(Number(invoice.taxPesewas))}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-warm-200 pt-2 text-base font-bold">
              <span>Total</span>
              <span>{formatGhsPesewas(totalPesewas)}</span>
            </div>
            <div className="flex justify-between text-warm-600">
              <span>Paid</span>
              <span>{formatGhsPesewas(paidPesewas)}</span>
            </div>
            <div className="flex justify-between text-base font-bold">
              <span>Balance</span>
              <span>{formatGhsPesewas(outstandingPesewas)}</span>
            </div>
          </div>
        </section>

        {Array.isArray(invoice.payments) && invoice.payments.length > 0 && (
          <section className="border-t border-warm-200 py-6">
            <p className="text-[10px] font-bold uppercase tracking-wider text-warm-400">
              Payment records
            </p>
            <div className="mt-2 space-y-2">
              {invoice.payments.map((payment: any) => (
                <div
                  key={payment.id}
                  className="flex flex-col gap-1 rounded-xl border border-warm-100 bg-ivory-50 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-mono font-bold text-charcoal-900">{payment.reference}</p>
                    <p className="text-[11px] font-medium text-warm-500">
                      {payment.momoProvider || payment.channel || 'Mobile Money'}
                      {payment.verifiedAt ? ` · verified ${formatDate(payment.verifiedAt, true)}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{formatGhsPesewas(Number(payment.amountPesewas ?? 0))}</p>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">
                      {payment.status}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <footer className="flex flex-col gap-2 border-t border-warm-200 pt-5 text-[11px] font-medium text-warm-500 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5">
            <ShieldCheck size={13} className="text-forest-700" />
            Paystack Ghana Mobile Money · amounts in Ghana Cedis (GHS)
          </p>
          <p>This document was generated by SchoolMA on {formatDate(new Date(), true)}.</p>
        </footer>
      </article>
    </div>
  );
}
