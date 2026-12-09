'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  Activity,
  Building2,
  ClipboardList,
  CreditCard,
  Server,
  ShieldCheck,
  Users,
  Zap,
  Loader2,
  RefreshCw,
  Plus,
  ArrowUpRight,
  TrendingUp,
  Sparkles,
  AlertTriangle,
  Globe,
  Database,
  Cpu,
  Layers,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

function relativeTime(value: string) {
  if (!value) return '—';
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.max(1, Math.floor(diff / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function SuperAdminDashboard() {
  const [metrics, setMetrics] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [queues, setQueues] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadAll = () => {
    Promise.all([
      apiFetch('/super-admin/dashboard/metrics'),
      apiFetch('/super-admin/monitoring/health'),
      apiFetch('/super-admin/monitoring/queues'),
    ])
      .then(([metricsData, healthData, queueData]) => {
        setMetrics(metricsData);
        setHealth(healthData);
        setQueues(queueData);
      })
      .catch((err) => setError(err.message || 'Unable to load platform metrics'))
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleRefresh = () => {
    setRefreshing(true);
    loadAll();
  };

  const maxGrowth = Math.max(1, ...(metrics?.monthlyGrowth || []).map((item: any) => item.count));

  if (loading) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-forest-700" />
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Loading Platform Control Plane…
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Top Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              <Globe className="w-3.5 h-3.5 text-forest-700" /> Platform Control Plane
            </span>
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 px-2.5 py-0.5 rounded-full">
              <span className="w-2 h-2 rounded-full bg-success-500 animate-pulse" />
              Global Mesh Active
            </span>
          </div>

          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            Super Admin Command Center
          </h1>
          <p className="mt-1 text-xs font-medium text-muted-foreground">
            Global multi-tenant governance, system health monitoring, commercial revenue, and tenant provisioning.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="gap-2 font-bold"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </Button>

          <Link href="/super-admin/schools?action=provision">
            <Button className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-sm">
              <Plus size={16} /> Provision School
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <AlertTriangle size={16} /> {error}
          </span>
          <Button variant="outline" size="sm" onClick={handleRefresh}>
            Retry
          </Button>
        </div>
      )}

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Active Schools"
          value={metrics?.schools?.active ?? 0}
          subtitle={`${metrics?.schools?.total ?? 0} total registered`}
          badge="Tenants"
          icon={<Building2 className="w-5 h-5 text-forest-700" />}
          colorClass="bg-forest-50 text-forest-700"
          href="/super-admin/schools"
        />
        <StatCard
          title="Platform Users"
          value={metrics?.users?.total ?? 0}
          subtitle={`${metrics?.users?.active ?? 0} active accounts`}
          badge="Global Users"
          icon={<Users className="w-5 h-5 text-terracotta-700" />}
          colorClass="bg-terracotta-50 text-terracotta-700"
          href="/super-admin/users"
        />
        <StatCard
          title="Pending Approvals"
          value={metrics?.schools?.pending ?? 0}
          subtitle="Schools awaiting review"
          badge="Approvals"
          icon={<ClipboardList className="w-5 h-5 text-amber-700" />}
          colorClass="bg-amber-50 text-amber-700"
          href="/super-admin/schools?status=PENDING"
        />
        <StatCard
          title="System Health"
          value={health?.status === 'ok' ? 'Healthy' : health?.status === 'degraded' ? 'Degraded' : 'Offline'}
          subtitle={`Latency: ${health?.databaseLatencyMs ?? '0'}ms`}
          badge="Infrastructure"
          icon={<Zap className="w-5 h-5 text-emerald-700" />}
          colorClass="bg-emerald-50 text-emerald-700"
          href="/super-admin/monitoring"
        />
      </div>

      {/* Main Grid Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 Cols) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Monthly Onboarding Growth Chart */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-forest-700" /> Multi-Tenant School Onboarding Growth
                </h3>
                <p className="text-xs text-muted-foreground font-medium mt-0.5">
                  Monthly registration trends across the platform
                </p>
              </div>
              <span className="rounded-full bg-forest-50 text-forest-800 text-[10px] font-extrabold px-3 py-1 border border-forest-200 uppercase">
                Last 6 Months
              </span>
            </div>

            <div className="h-[240px] bg-muted/20 rounded-2xl border border-border/60 relative overflow-hidden flex items-end justify-around px-4 sm:px-8 pb-8 pt-6">
              {(metrics?.monthlyGrowth || []).map((item: any) => (
                <div key={item.month} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                  <span className="text-[10px] font-extrabold text-foreground">{item.count}</span>
                  <div
                    className="w-8 sm:w-12 bg-forest-700/80 rounded-t-xl transition-all duration-300 hover:bg-forest-800 shadow-2xs"
                    style={{ height: `${Math.max(12, (item.count / maxGrowth) * 100)}%` }}
                  />
                  <span className="text-[10px] font-bold text-muted-foreground uppercase">{item.month}</span>
                </div>
              ))}
              {(!metrics?.monthlyGrowth || metrics.monthlyGrowth.length === 0) && (
                <div className="flex flex-col items-center justify-center my-auto text-muted-foreground">
                  <p className="text-xs font-bold uppercase tracking-wider">No registration history recorded</p>
                </div>
              )}
            </div>
          </div>

          {/* Recent Onboardings & Security Events Split */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <RecentSchoolsCard schools={metrics?.recentSchools || []} />
            <SecurityAlertsCard events={metrics?.recentSecurityEvents || []} />
          </div>
        </div>

        {/* Right Sidebar */}
        <div className="space-y-6">
          <SystemHealthCard health={health} />
          <QueueStatusCard queues={queues} />

          {/* Quick Actions Card */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Commercial & Billing Quick Links
            </h3>
            <div className="space-y-2">
              <QuickLink
                href="/super-admin/payments"
                icon={<CreditCard size={18} />}
                label="Revenue & Billing"
                detail={`${metrics?.revenue?.currency || 'GHS'} ${Number(metrics?.revenue?.mrr || 0).toLocaleString()} MRR`}
              />
              <QuickLink
                href="/super-admin/subscriptions"
                icon={<Zap size={18} />}
                label="School Subscriptions"
                detail={`${metrics?.subscriptions?.active ?? 0} active subscriptions`}
              />
              <QuickLink
                href="/super-admin/audit"
                icon={<ShieldCheck size={18} />}
                label="Audit Trail Logs"
                detail={`${metrics?.recentAuditLogs?.length ?? 0} recent audit actions`}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ title, value, subtitle, badge, icon, colorClass, href }: any) {
  return (
    <Link
      href={href}
      className="group relative overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-forest-500/40 hover:shadow-md"
    >
      <div className="flex items-start justify-between">
        <div className={`rounded-xl p-3 ${colorClass} transition-transform duration-200 group-hover:scale-110`}>
          {icon}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {badge}
          </span>
          <ArrowUpRight className="w-4 h-4 text-muted-foreground opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
        </div>
      </div>
      <div className="mt-4">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{title}</p>
        <p className="mt-1 text-2xl font-black tracking-tight text-foreground">{value}</p>
        {subtitle && (
          <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            {subtitle}
          </p>
        )}
      </div>
    </Link>
  );
}

function QuickLink({ href, icon, label, detail }: any) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3.5 rounded-xl border border-border/80 bg-muted/20 p-3.5 transition-all hover:bg-forest-50/20 hover:border-forest-500/30"
    >
      <div className="rounded-xl bg-forest-50 text-forest-700 p-2.5 shrink-0">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-foreground">{label}</p>
        <p className="text-[11px] text-muted-foreground font-medium truncate mt-0.5">{detail}</p>
      </div>
    </Link>
  );
}

function SystemHealthCard({ health }: any) {
  const services = health?.services || {};
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-3">
      <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
        <Server size={16} className="text-forest-700" /> Infrastructure Component Health
      </h3>
      <div className="space-y-2">
        <HealthItem label="API Services Cluster" status={services.api || 'ok'} />
        <HealthItem label="PostgreSQL Database" status={services.database || 'ok'} />
        <HealthItem label="Redis Cache Layer" status={services.redis || 'ok'} />
        <HealthItem label="Email Delivery Engine" status={services.email || 'ok'} />
      </div>
    </div>
  );
}

function HealthItem({ label, status }: any) {
  const healthy = ['up', 'ok', 'operational'].includes(String(status).toLowerCase());
  return (
    <div className="flex items-center justify-between p-3 rounded-xl border border-border/60 bg-muted/30">
      <span className="text-xs font-bold text-foreground">{label}</span>
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-extrabold uppercase text-muted-foreground">{status || 'OK'}</span>
        <div className={`w-2.5 h-2.5 rounded-full ${healthy ? 'bg-success-500 animate-pulse' : 'bg-warning-500'}`} />
      </div>
    </div>
  );
}

function QueueStatusCard({ queues }: any) {
  const notifications = queues?.notifications || {};
  const total = (notifications.waiting || 0) + (notifications.active || 0) + (notifications.completed || 0) + (notifications.failed || 0);
  return (
    <div className="rounded-2xl border border-charcoal-800 bg-charcoal-950 p-5 shadow-sm text-white space-y-3">
      <h3 className="font-bold text-xs uppercase tracking-wider text-sage-200 flex items-center gap-2">
        <Activity size={16} className="text-sage-300" /> Notification Queue Engine
      </h3>
      {queues?.available === false && (
        <p className="rounded-lg bg-white/10 p-2 text-[11px] text-warm-300">{queues.reason}</p>
      )}
      <div className="space-y-3 pt-1">
        <QueueRow label="Waiting Jobs" value={notifications.waiting} total={total} color="bg-forest-500" />
        <QueueRow label="Active Jobs" value={notifications.active} total={total} color="bg-amber-500" />
        <QueueRow label="Failed Jobs" value={notifications.failed} total={total} color="bg-danger-500" />
      </div>
      <Link href="/super-admin/monitoring" className="mt-3 block text-center text-xs font-bold uppercase tracking-wider text-sage-300 hover:underline">
        Open Full Monitoring &rarr;
      </Link>
    </div>
  );
}

function QueueRow({ label, value, total, color }: any) {
  return (
    <div>
      <div className="flex justify-between items-center text-xs">
        <span className="font-medium text-warm-300">{label}</span>
        <span className="font-bold text-white">{value ?? 0}</span>
      </div>
      <div className="w-full bg-white/10 rounded-full h-1.5 mt-1 overflow-hidden">
        <div className={`${color} h-1.5 rounded-full transition-all duration-300`} style={{ width: `${total ? Math.min(100, ((value || 0) / total) * 100) : 0}%` }} />
      </div>
    </div>
  );
}

function RecentSchoolsCard({ schools }: any) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-3">
      <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
        <Building2 className="w-4 h-4 text-forest-700" /> Recently Provisioned
      </h3>
      <div className="space-y-2">
        {schools.length === 0 && <p className="text-xs text-muted-foreground py-4 text-center font-bold">No schools registered yet.</p>}
        {schools.map((school: any) => (
          <Link key={school.id} href={`/super-admin/schools/${school.id}`} className="flex items-center gap-3 p-3 rounded-xl border border-border/60 bg-muted/20 hover:bg-muted/50 transition-colors">
            <div className="w-8 h-8 bg-forest-700 rounded-xl flex items-center justify-center font-extrabold text-xs text-white shrink-0">
              {school.name[0]}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-foreground truncate">{school.name}</p>
              <p className="text-[10px] text-muted-foreground font-medium truncate mt-0.5">Provisioned {relativeTime(school.createdAt)}</p>
            </div>
            <span className="px-2.5 py-0.5 bg-forest-50 text-forest-800 border border-forest-200 text-[10px] font-extrabold rounded-full uppercase shrink-0">
              {school.status}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function SecurityAlertsCard({ events }: any) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-3">
      <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-700 flex items-center gap-2">
        <ShieldCheck size={16} className="text-amber-600" /> Recent Security Events
      </h3>
      <div className="space-y-2">
        {events.length === 0 && <p className="text-xs text-muted-foreground py-4 text-center font-bold">No security events recorded.</p>}
        {events.slice(0, 3).map((event: any) => (
          <div key={event.id} className="p-3 bg-amber-50/60 border border-amber-200/60 rounded-xl space-y-1">
            <p className="text-xs font-bold text-amber-900">{event.eventType?.replace(/_/g, ' ')}</p>
            <p className="text-[10px] text-amber-800 font-semibold">
              {event.user?.email || 'System User'} &bull; {relativeTime(event.createdAt)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
