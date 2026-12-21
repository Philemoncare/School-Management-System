'use client';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  AlertCircle,
  BarChart4,
  Download,
  FileText,
  Loader2,
  TrendingUp,
  Wallet,
  Receipt,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

type Report = {
  metrics: {
    totalBilled: string | number;
    totalCollected: string | number;
    outstanding: string | number;
    overdueCount: number;
    collectionRate: string;
    unpaidInvoices: number;
    partiallyPaidInvoices: number;
    studentsWithBalance: number;
  };
  revenueByCategory: Array<{ category: { name: string; code: string } | null; amount: string | number }>;
  collectionsByMethod: Array<{ method: string; amount: string | number; count: number }>;
  recentPayments: Array<{
    id: string;
    amount: string | number;
    paymentDate: string;
    method?: string;
    paymentMethod?: string;
    student: { firstName: string; lastName: string; studentNumber: string } | null;
  }>;
};

const formatMoney = (value: string | number, currency = 'GHS') => {
  const val = Number(value || 0);
  return `${currency} ${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export default function AccountantReportsPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/finance/reports/summary')
      .then(setReport)
      .catch((err) => setError(err.message || 'Unable to load financial reports.'))
      .finally(() => setLoading(false));
  }, []);

  function exportCsv() {
    if (!report) return;
    const csvCell = (cell: unknown) => {
      let text = String(cell ?? '');
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows: unknown[][] = [
      ['Metric', 'Value'],
      ['Total Billed', formatMoney(report.metrics.totalBilled)],
      ['Total Collected', formatMoney(report.metrics.totalCollected)],
      ['Outstanding', formatMoney(report.metrics.outstanding)],
      ['Collection Rate (%)', `${report.metrics.collectionRate}%`],
      ['Overdue Invoices', String(report.metrics.overdueCount)],
      ['Unpaid Invoices', String(report.metrics.unpaidInvoices)],
      ['Partially Paid Invoices', String(report.metrics.partiallyPaidInvoices)],
      ['Students With Balance', String(report.metrics.studentsWithBalance)],
      [],
      ['Revenue Category', 'Amount'],
      ...report.revenueByCategory.map((item) => [item.category?.name || 'Uncategorized', formatMoney(item.amount)]),
      [],
      ['Collection Method', 'Payments', 'Amount'],
      ...report.collectionsByMethod.map((item) => [item.method, String(item.count), formatMoney(item.amount)]),
      [],
      ['Student', 'Student Number', 'Method', 'Payment Date', 'Amount Paid'],
      ...report.recentPayments.map((payment) => [
        payment.student ? `${payment.student.firstName} ${payment.student.lastName}` : 'Unknown Student',
        payment.student?.studentNumber || '',
        payment.paymentMethod || payment.method || 'N/A',
        new Date(payment.paymentDate).toISOString(),
        formatMoney(payment.amount),
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map((cell) => csvCell(cell)).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `financial-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
        <Loader2 className="animate-spin text-forest-700" size={24} /> Loading financial reports…
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs flex items-center gap-2">
        <AlertCircle size={16} className="shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  if (!report) return null;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <BarChart4 className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Revenue Analytics
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Financial Statements & Fee Analytics
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Real-time fee billing, collection rates, category breakdowns, and account exposure analysis.
          </p>
        </div>

        <Button onClick={exportCsv} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs shrink-0">
          <Download size={16} /> Export Summary CSV
        </Button>
      </div>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Total Billed" value={formatMoney(report.metrics.totalBilled)} icon={<FileText className="w-5 h-5 text-forest-700" />} colorClass="bg-forest-50 text-forest-700 border-forest-200" />
        <MetricCard label="Total Collected" value={formatMoney(report.metrics.totalCollected)} icon={<Wallet className="w-5 h-5 text-emerald-700" />} colorClass="bg-emerald-50 text-emerald-700 border-emerald-200" />
        <MetricCard label="Outstanding" value={formatMoney(report.metrics.outstanding)} icon={<AlertCircle className="w-5 h-5 text-terracotta-700" />} colorClass="bg-terracotta-50 text-terracotta-700 border-terracotta-200" />
        <MetricCard label="Collection Rate" value={`${report.metrics.collectionRate}%`} icon={<TrendingUp className="w-5 h-5 text-amber-700" />} colorClass="bg-amber-50 text-amber-700 border-amber-200" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <section className="rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground flex items-center gap-2">
              <Receipt className="w-4 h-4 text-forest-700" /> Revenue by Fee Category
            </h3>
            {report.revenueByCategory.length === 0 ? (
              <EmptyState text="No billed fee categories recorded yet." />
            ) : (
              <div className="space-y-3 pt-2">
                {report.revenueByCategory.map((item, index) => {
                  const total = report.revenueByCategory.reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
                  const percentage = total > 0 ? (Number(item.amount) / total) * 100 : 0;
                  return (
                    <div key={`${item.category?.code || 'uncategorized'}-${index}`} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-foreground">{item.category?.name || 'Uncategorized'}</span>
                        <span className="text-forest-700">{formatMoney(item.amount)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div className="h-full bg-forest-700 rounded-full transition-all duration-300" style={{ width: `${percentage}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-warm-200/80 bg-card shadow-xs overflow-hidden">
            <div className="p-5 border-b border-warm-200/60 bg-muted/20">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
                Recent Successful Payments
              </h3>
            </div>
            {report.recentPayments.length === 0 ? (
              <div className="p-12 text-center text-muted-foreground text-xs font-bold uppercase tracking-wider">
                No successful payments recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-warm-200/60">
                  <thead className="bg-muted/30">
                    <tr>
                      <th className="px-5 py-3 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Student Name</th>
                      <th className="px-5 py-3 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Method</th>
                      <th className="px-5 py-3 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Date</th>
                      <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Amount Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-warm-200/40">
                    {report.recentPayments.map((payment) => (
                      <tr key={payment.id} className="hover:bg-muted/20 transition-colors">
                        <td className="px-5 py-3.5">
                          <p className="text-xs font-bold text-foreground">
                            {payment.student ? `${payment.student.firstName} ${payment.student.lastName}` : 'Unknown Student'}
                          </p>
                          <p className="text-[10px] font-mono font-bold text-muted-foreground">{payment.student?.studentNumber}</p>
                        </td>
                        <td className="px-5 py-3.5 text-xs font-bold text-muted-foreground uppercase">{payment.paymentMethod || payment.method || 'N/A'}</td>
                        <td className="px-5 py-3.5 text-xs font-semibold text-muted-foreground">{new Date(payment.paymentDate).toLocaleDateString()}</td>
                        <td className="px-5 py-3.5 text-right text-xs font-black text-emerald-700">{formatMoney(payment.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">Collections by Method</h3>
            {report.collectionsByMethod.length === 0 ? (
              <EmptyState text="No payment methods recorded yet." />
            ) : (
              <div className="space-y-2.5">
                {report.collectionsByMethod.map((item) => (
                  <div key={item.method} className="flex items-center justify-between gap-4 p-3 rounded-2xl bg-muted/20 border border-warm-200/60">
                    <div>
                      <p className="text-xs font-bold text-foreground">{item.method}</p>
                      <p className="text-[10px] font-semibold text-muted-foreground">{item.count} payment(s)</p>
                    </div>
                    <p className="text-xs font-black text-forest-700">{formatMoney(item.amount)}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-charcoal-800 bg-charcoal-950 p-6 shadow-xs text-white space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-sage-200">Account Exposure & Risk</h3>
            <div className="space-y-3 pt-1">
              <SummaryRow label="Overdue Invoices" value={report.metrics.overdueCount} />
              <SummaryRow label="Unpaid Invoices" value={report.metrics.unpaidInvoices} />
              <SummaryRow label="Partially Paid Invoices" value={report.metrics.partiallyPaidInvoices} />
              <SummaryRow label="Students with Balance" value={report.metrics.studentsWithBalance} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function MetricCard({ label, value, icon, colorClass }: { label: string; value: string; icon: React.ReactNode; colorClass: string }) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs">
      <div className={`w-10 h-10 rounded-2xl p-2.5 border ${colorClass} shadow-2xs mb-3`}>{icon}</div>
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="text-2xl font-black text-foreground mt-1 tracking-tight">{value}</p>
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between border-b border-white/10 pb-2.5 last:border-0 last:pb-0">
      <span className="text-xs font-medium text-warm-300">{label}</span>
      <span className="text-xs font-black text-white">{value}</span>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <p className="rounded-2xl border border-dashed border-warm-200/80 bg-muted/20 p-6 text-center text-xs font-bold text-muted-foreground">{text}</p>;
}
