'use client';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  AlertCircle,
  BadgeDollarSign,
  ChevronRight,
  CreditCard,
  FileText,
  Loader2,
  Settings,
  TrendingUp,
  Plus,
  ArrowUpRight,
  Wallet,
  Receipt,
} from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

type Metrics = {
  totalBilled: string | number;
  totalCollected: string | number;
  outstanding: string | number;
  collectionRate: string;
  overdueCount: number;
};

type Payment = {
  id: string;
  paymentReference: string;
  amount: string | number;
  currency: string;
  paymentMethod: string;
  status: string;
  paymentDate: string;
  student: { firstName: string; lastName: string; studentNumber: string };
};

function formatMoney(amount: string | number, currency = 'GHS') {
  const val = Number(amount || 0);
  return `${currency} ${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function FinanceDashboard() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      apiFetch('/finance/dashboard').catch(() => ({ metrics: { totalBilled: 0, totalCollected: 0, outstanding: 0, collectionRate: '0.0', overdueCount: 0 } })),
      apiFetch('/finance/payments').catch(() => []),
    ])
      .then(([dashboard, paymentData]) => {
        setMetrics(dashboard.metrics);
        setPayments(Array.isArray(paymentData) ? paymentData.slice(0, 6) : []);
      })
      .catch((err) => setError(err.message || 'Unable to load finance data.'))
      .finally(() => setLoading(false));
  }, []);

  const modules = [
    {
      name: 'Invoices & Billing',
      description: 'Generate, issue, and manage student term fee bills',
      href: '/accountant/invoices',
      icon: FileText,
      color: 'bg-forest-50 text-forest-800 border-forest-200',
    },
    {
      name: 'Record Payments',
      description: 'Collect fees, issue receipts, and manage payment entries',
      href: '/accountant/payments',
      icon: CreditCard,
      color: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    },
    {
      name: 'Fee Structures',
      description: 'Configure fee items, tuition categories, and schedules',
      href: '/accountant/fees',
      icon: Settings,
      color: 'bg-terracotta-50 text-terracotta-800 border-terracotta-200',
    },
    {
      name: 'Financial Statements',
      description: 'Revenue collection reports, balance breakdowns, and exports',
      href: '/accountant/reports',
      icon: TrendingUp,
      color: 'bg-amber-50 text-amber-800 border-amber-200',
    },
  ];

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
        <Loader2 className="animate-spin text-forest-700" size={24} /> Loading financial dashboard…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Receipt className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Financial Command Center
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            School Fee & Revenue Operations
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Student billing, fee structures, payment recording, and real-time revenue collection insights.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link href="/accountant/payments/record">
            <Button className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-sm">
              <Plus size={16} /> Record Payment
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Primary Financial Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Invoiced"
          value={formatMoney(metrics?.totalBilled || 0)}
          subtitle="All term fee bills issued"
          badge="Billed"
          icon={<FileText className="w-5 h-5 text-forest-700" />}
          colorClass="bg-forest-50 text-forest-700 border-forest-200"
        />
        <StatCard
          label="Total Collected"
          value={formatMoney(metrics?.totalCollected || 0)}
          subtitle="Realized payments received"
          badge="Collected"
          icon={<BadgeDollarSign className="w-5 h-5 text-emerald-700" />}
          colorClass="bg-emerald-50 text-emerald-700 border-emerald-200"
        />
        <StatCard
          label="Outstanding Balance"
          value={formatMoney(metrics?.outstanding || 0)}
          subtitle="Uncollected balance due"
          badge="Outstanding"
          icon={<AlertCircle className="w-5 h-5 text-terracotta-700" />}
          colorClass="bg-terracotta-50 text-terracotta-700 border-terracotta-200"
        />
        <StatCard
          label="Collection Rate"
          value={`${metrics?.collectionRate || '0.0'}%`}
          subtitle={`${metrics?.overdueCount || 0} overdue invoice(s)`}
          badge="Collection"
          icon={<TrendingUp className="w-5 h-5 text-amber-700" />}
          colorClass="bg-amber-50 text-amber-700 border-amber-200"
        />
      </div>

      {/* Module Links Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {modules.map((module) => (
          <Link
            key={module.name}
            href={module.href}
            className="group relative overflow-hidden rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-forest-500/40 hover:shadow-md flex items-center justify-between"
          >
            <div className="flex items-center gap-4">
              <div className={`rounded-2xl p-3.5 border ${module.color} shadow-2xs group-hover:scale-105 transition-transform`}>
                <module.icon size={22} />
              </div>
              <div>
                <h3 className="text-base font-black tracking-tight text-foreground group-hover:text-forest-800 transition-colors">
                  {module.name}
                </h3>
                <p className="text-xs font-medium text-muted-foreground leading-relaxed mt-0.5">
                  {module.description}
                </p>
              </div>
            </div>
            <div className="w-8 h-8 rounded-full bg-muted/60 border border-warm-200/60 flex items-center justify-center text-muted-foreground group-hover:bg-forest-700 group-hover:text-white transition-all shrink-0">
              <ChevronRight size={18} />
            </div>
          </Link>
        ))}
      </div>

      {/* Recent Transactions Table */}
      <div className="rounded-3xl border border-warm-200/80 bg-card shadow-xs overflow-hidden">
        <div className="p-5 border-b border-warm-200/60 bg-muted/20 flex items-center justify-between">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground flex items-center gap-2">
            <Wallet className="w-4 h-4 text-forest-700" /> Recent Fee Payment Transactions
          </h3>
          <Link href="/accountant/payments" className="text-xs font-extrabold uppercase tracking-wider text-forest-700 hover:underline flex items-center gap-1">
            View All Transactions <ArrowUpRight size={14} />
          </Link>
        </div>

        <div className="relative overflow-x-auto">
          {payments.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground space-y-3">
              <CreditCard className="mx-auto text-muted-foreground/30" size={48} />
              <p className="text-xs font-bold uppercase tracking-wider">No fee payment transactions recorded yet</p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Configure fee items and issue student bills to begin collecting and tracking tuition payments.
              </p>
              <div className="flex justify-center gap-2 pt-1">
                <Link href="/accountant/fees">
                  <Button size="sm" variant="outline" className="font-bold">
                    Configure Fee Items
                  </Button>
                </Link>
                <Link href="/accountant/payments/record">
                  <Button size="sm" className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-1.5">
                    <Plus size={14} /> Record First Payment
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Student Name</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Reference</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Payment Method</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Date</th>
                  <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Amount Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {payments.map((payment) => (
                  <tr key={payment.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4">
                      <p className="text-xs font-bold text-foreground">
                        {payment.student ? `${payment.student.firstName} ${payment.student.lastName}` : 'Unknown Student'}
                      </p>
                      <p className="text-[10px] font-semibold text-muted-foreground font-mono">
                        {payment.student?.studentNumber}
                      </p>
                    </td>
                    <td className="px-5 py-4 text-xs font-mono font-bold text-foreground">
                      {payment.paymentReference}
                    </td>
                    <td className="px-5 py-4 text-xs font-bold text-muted-foreground uppercase">
                      {payment.paymentMethod?.replace(/_/g, ' ')}
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-muted-foreground">
                      {new Date(payment.paymentDate).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-4 text-right text-xs font-black text-emerald-700">
                      {formatMoney(payment.amount, payment.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, subtitle, badge, icon, colorClass }: any) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs">
      <div className="flex items-start justify-between">
        <div className={`rounded-2xl p-3 border ${colorClass} shadow-2xs`}>
          {icon}
        </div>
        <span className="rounded-full border border-warm-200 bg-muted/60 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {badge}
        </span>
      </div>
      <div className="mt-4">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl sm:text-3xl font-black tracking-tight text-foreground">{value}</p>
        {subtitle && (
          <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
