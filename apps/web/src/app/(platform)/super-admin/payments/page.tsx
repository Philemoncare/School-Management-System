'use client';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  DollarSign,
  Download,
  Loader2,
  Search,
  TrendingUp,
  Receipt,
} from 'lucide-react';
import { Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export default function SuperAdminRevenue() {
  const [summary, setSummary] = useState<any>(null);
  const [tab, setTab] = useState<'invoices' | 'payments'>('invoices');
  const [data, setData] = useState<any>({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const take = 20;

  const invoiceStatuses = ['DRAFT', 'ISSUED', 'PAID', 'OVERDUE', 'VOID', 'CANCELLED'];
  const paymentStatuses = ['PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'REFUNDED', 'CANCELLED'];

  useEffect(() => {
    apiFetch('/super-admin/billing/summary')
      .then(setSummary)
      .catch((err) => setError(err.message || 'Unable to load billing summary'));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    loadData();
  }, [tab, debouncedSearch, status, page]);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({
        skip: String((page - 1) * take),
        take: String(take),
        ...(debouncedSearch && { search: debouncedSearch }),
        ...(status && { status }),
      });
      setData(await apiFetch(`/super-admin/billing/${tab}?${query}`));
    } catch (err: any) {
      setError(err.message || 'Unable to load billing records');
    } finally {
      setLoading(false);
    }
  }

  function exportCsv() {
    const rows = tab === 'invoices'
      ? [['Invoice', 'School', 'Issued', 'Due', 'Total', 'Paid', 'Currency', 'Status']].concat(
          data.items.map((item: any) => [
            item.invoiceNumber,
            item.school?.name || '',
            new Date(item.issueDate).toISOString().slice(0, 10),
            new Date(item.dueDate).toISOString().slice(0, 10),
            item.total,
            item.amountPaid,
            item.currency,
            item.status,
          ]),
        )
      : [['Reference', 'School', 'Provider', 'Invoice', 'Amount', 'Currency', 'Status', 'Date']].concat(
          data.items.map((item: any) => [
            item.paymentReference,
            item.school?.name || '',
            item.provider,
            item.invoice?.invoiceNumber || '',
            item.amount,
            item.currency,
            item.status,
            new Date(item.paymentDate).toISOString().slice(0, 10),
          ]),
        );

    const csv = rows.map((row: any[]) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `schoolma-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function switchTab(next: 'invoices' | 'payments') {
    setTab(next);
    setStatus('');
    setPage(1);
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Receipt className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Commercial Governance
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            Payment Transactions & Revenue
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Multi-tenant revenue summary, payment transaction logs, and billing invoices.
          </p>
        </div>
        <Button variant="outline" onClick={exportCsv} disabled={!data.items.length} className="gap-2 font-bold shadow-2xs">
          <Download size={16} /> Export CSV
        </Button>
      </div>

      {error && <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">{error}</div>}

      {/* Revenue Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard title="Total Collected" value={summary ? money(summary.totalPaid, summary.currency) : '...'} detail={`${summary?.paymentCounts?.SUCCESS || 0} successful payments`} icon={<TrendingUp className="text-forest-700" />} />
        <StatCard title="MRR" value={summary ? money(summary.mrr, summary.currency) : '...'} detail={`${money(summary?.arr, summary?.currency)} annualized`} icon={<DollarSign className="text-emerald-600" />} />
        <StatCard title="Outstanding" value={summary ? money(summary.outstanding, summary.currency) : '...'} detail={`${summary?.invoiceCounts?.OVERDUE || 0} overdue invoices`} icon={<CreditCard className="text-terracotta-600" />} />
        <StatCard title="Active Subscriptions" value={summary?.activeSubscriptions ?? '...'} detail={`${summary?.pastDueSubscriptions || 0} past due`} icon={<ArrowUpRight className="text-forest-700" />} />
      </div>

      {/* Main Billing Table Box */}
      <div className="bg-card border border-warm-200/80 rounded-3xl overflow-hidden shadow-xs">
        <div className="flex items-center gap-2 border-b border-warm-200/60 px-4 pt-4 bg-muted/20">
          <button onClick={() => switchTab('invoices')} className={`rounded-t-2xl px-5 py-3 text-xs font-extrabold uppercase tracking-wider transition-colors ${tab === 'invoices' ? 'bg-card text-forest-800 border-t border-x border-warm-200/80' : 'text-muted-foreground hover:text-foreground'}`}>
            Invoices ({summary?.invoiceCounts ? Object.values(summary.invoiceCounts).reduce<number>((sum, value) => sum + Number(value), 0) : 0})
          </button>
          <button onClick={() => switchTab('payments')} className={`rounded-t-2xl px-5 py-3 text-xs font-extrabold uppercase tracking-wider transition-colors ${tab === 'payments' ? 'bg-card text-forest-800 border-t border-x border-warm-200/80' : 'text-muted-foreground hover:text-foreground'}`}>
            Payments ({summary?.paymentCounts ? Object.values(summary.paymentCounts).reduce<number>((sum, value) => sum + Number(value), 0) : 0})
          </button>
        </div>

        <div className="p-4 sm:p-5 border-b border-warm-200/60 flex flex-col md:flex-row items-stretch md:items-center gap-3 bg-muted/20">
          <div className="flex-1 bg-card border border-warm-200/80 px-4 py-2.5 rounded-2xl flex items-center shadow-2xs">
            <Search size={16} className="text-muted-foreground mr-2.5 shrink-0" />
            <input
              type="text"
              placeholder={tab === 'invoices' ? 'Search invoice number or school name...' : 'Search payment reference, provider, invoice, or school...'}
              className="bg-transparent border-none w-full focus:ring-0 text-xs font-bold outline-none text-foreground"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <div className="w-full md:w-48">
            <select
              value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1); }}
              className="w-full h-11 rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground outline-none focus:ring-2 focus:ring-forest-600 shadow-2xs"
            >
              <option value="">All Statuses</option>
              {(tab === 'invoices' ? invoiceStatuses : paymentStatuses).map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </div>
          <Button variant="ghost" onClick={loadData} className="font-bold h-11">Refresh</Button>
        </div>

        <div className="relative overflow-x-auto">
          {loading && (
            <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
              <Loader2 className="animate-spin text-forest-700" size={24} /> Loading transaction data…
            </div>
          )}

          {!loading && tab === 'invoices' && (
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Invoice ID</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">School Institution</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Plan Tier</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Due Date</th>
                  <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Total Amount</th>
                  <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Amount Paid</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {data.items.map((invoice: any) => (
                  <tr key={invoice.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4 text-xs font-bold text-foreground font-mono">{invoice.invoiceNumber}</td>
                    <td className="px-5 py-4 text-xs font-bold text-foreground">{invoice.school?.name}</td>
                    <td className="px-5 py-4 text-xs font-bold text-muted-foreground">{invoice.subscription?.plan?.name || '-'}</td>
                    <td className="px-5 py-4 text-xs font-semibold text-muted-foreground">{new Date(invoice.dueDate).toLocaleDateString()}</td>
                    <td className="px-5 py-4 text-right text-xs font-black text-foreground">{money(invoice.total, invoice.currency)}</td>
                    <td className="px-5 py-4 text-right text-xs font-black text-emerald-700">{money(invoice.amountPaid, invoice.currency)}</td>
                    <td className="px-5 py-4"><StatusBadge status={invoice.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {!loading && tab === 'payments' && (
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Reference</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">School Institution</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Provider</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Invoice</th>
                  <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Amount</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Date</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {data.items.map((payment: any) => (
                  <tr key={payment.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4 text-xs font-bold text-foreground font-mono">{payment.paymentReference}</td>
                    <td className="px-5 py-4 text-xs font-bold text-foreground">{payment.school?.name}</td>
                    <td className="px-5 py-4 text-xs font-bold text-muted-foreground uppercase">{payment.provider}</td>
                    <td className="px-5 py-4 text-xs font-semibold text-muted-foreground">{payment.invoice?.invoiceNumber || '-'}</td>
                    <td className="px-5 py-4 text-right text-xs font-black text-foreground">{money(payment.amount, payment.currency)}</td>
                    <td className="px-5 py-4 text-xs font-semibold text-muted-foreground">{new Date(payment.paymentDate).toLocaleDateString()}</td>
                    <td className="px-5 py-4"><StatusBadge status={payment.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {data.items.length === 0 && !loading && (
            <div className="py-20 text-center">
              <CreditCard className="mx-auto text-muted-foreground/40 mb-3" size={48} />
              <p className="text-muted-foreground font-bold text-xs uppercase tracking-wider">No {tab} found</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-muted/20 border-t border-warm-200/80 flex items-center justify-between">
          <p className="text-xs font-bold text-muted-foreground">Showing {data.items.length} of {data.total}</p>
          <div className="flex gap-2">
            <button onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page === 1} className="p-2 bg-card border border-warm-200/80 rounded-xl disabled:opacity-30 shadow-2xs hover:bg-muted/40 transition-colors">
              <ChevronLeft size={16} />
            </button>
            <button onClick={() => setPage((value) => value + 1)} disabled={page * take >= data.total} className="p-2 bg-card border border-warm-200/80 rounded-xl disabled:opacity-30 shadow-2xs hover:bg-muted/40 transition-colors">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function money(value: any, currency = 'GHS') {
  return `${currency} ${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function StatCard({ title, value, detail, icon }: any) {
  return (
    <div className="bg-card border border-warm-200/80 rounded-3xl p-5 sm:p-6 shadow-xs">
      <div className="flex items-center justify-between mb-3">
        <div className="p-3 bg-forest-50 text-forest-800 rounded-2xl border border-forest-200/60 shadow-2xs">{icon}</div>
      </div>
      <p className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">{title}</p>
      <p className="text-2xl font-black text-foreground mt-1 tracking-tight">{value}</p>
      <p className="text-[11px] font-bold text-muted-foreground mt-1">{detail}</p>
    </div>
  );
}

function StatusBadge({ status }: any) {
  const styles: any = {
    PAID: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    SUCCESS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    ISSUED: 'bg-amber-50 text-amber-800 border-amber-200',
    PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
    PROCESSING: 'bg-amber-50 text-amber-800 border-amber-200',
    OVERDUE: 'bg-danger-50 text-danger-800 border-danger-200',
    FAILED: 'bg-danger-50 text-danger-800 border-danger-200',
    VOID: 'bg-muted text-muted-foreground border-warm-200',
    CANCELLED: 'bg-muted text-muted-foreground border-warm-200',
    REFUNDED: 'bg-terracotta-50 text-terracotta-800 border-terracotta-200',
    DRAFT: 'bg-muted text-muted-foreground border-warm-200',
  };
  return <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase border ${styles[status] || 'bg-muted text-muted-foreground'}`}>{status}</span>;
}
