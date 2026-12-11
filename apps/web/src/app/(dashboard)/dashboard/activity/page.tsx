'use client';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  FileText,
  Loader2,
  Activity,
  User,
  Building2,
  RefreshCw,
  Search,
  ShieldCheck,
  Clock,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/auth-context';

export default function SchoolActivityPage() {
  const { user } = useAuth();
  const [activities, setActivities] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const activeSchool = user?.memberships?.[0]?.school;

  const loadData = () => {
    setError('');
    apiFetch('/audit/logs?take=50')
      .then((data) => setActivities(Array.isArray(data) ? data : data.items || []))
      .catch(() => {
        // Fallback: super-admin or fallback endpoint
        apiFetch('/super-admin/audit?take=50')
          .then((data) => setActivities(Array.isArray(data) ? data : data.items || []))
          .catch((err) => setError(err.message || 'Unable to load activity history'));
      })
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const filtered = activities.filter((a) => {
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return (
      (a.action || '').toLowerCase().includes(needle) ||
      (a.module || '').toLowerCase().includes(needle) ||
      (a.userId || a.actor?.email || '').toLowerCase().includes(needle)
    );
  });

  const todayCount = activities.filter((a) => {
    const d = new Date(a.createdAt || a.timestamp || Date.now());
    return d.toDateString() === new Date().toDateString();
  }).length;

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
        <Loader2 className="animate-spin text-forest-700" size={24} /> Loading workspace activity log…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <ShieldCheck className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Workspace Audit Trail
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            School Activity & Audit History
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Immutable log of administrative actions, user logins, and system events within your workspace.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={refreshing}
          className="gap-2 font-bold shadow-2xs shrink-0"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Total Logged Activities"
          value={activities.length.toString()}
          subtitle="Audit events recorded"
          badge="Audit Log"
          icon={<Activity className="w-5 h-5 text-forest-700" />}
          colorClass="bg-forest-50 text-forest-700 border-forest-200"
        />
        <StatCard
          label="Today's Actions"
          value={todayCount.toString()}
          subtitle="Events recorded today"
          badge="Today"
          icon={<Clock className="w-5 h-5 text-emerald-700" />}
          colorClass="bg-emerald-50 text-emerald-700 border-emerald-200"
        />
        <StatCard
          label="Active Workspace"
          value={activeSchool?.name || 'School Workspace'}
          subtitle={activeSchool?.code ? `Code: ${activeSchool.code}` : 'Tenant Isolation Enforced'}
          badge="School Tenant"
          icon={<Building2 className="w-5 h-5 text-terracotta-700" />}
          colorClass="bg-terracotta-50 text-terracotta-700 border-terracotta-200"
        />
      </div>

      {/* Activity Table */}
      <div className="rounded-3xl border border-warm-200/80 bg-card shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-warm-200/60 bg-muted/20 flex items-center justify-between gap-3">
          <div className="flex-1 bg-card border border-warm-200/80 px-4 py-2.5 rounded-2xl flex items-center shadow-2xs max-w-md">
            <Search size={16} className="text-muted-foreground mr-2.5 shrink-0" />
            <input
              type="text"
              placeholder="Search action, module, or user..."
              className="bg-transparent border-none w-full focus:ring-0 text-xs font-bold outline-none text-foreground"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
            {filtered.length} audit entries
          </span>
        </div>

        <div className="relative overflow-x-auto">
          {filtered.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground space-y-2">
              <FileText className="mx-auto text-muted-foreground/30" size={48} />
              <p className="text-xs font-bold uppercase tracking-wider">No workspace activity records found</p>
              <p className="text-xs text-muted-foreground">
                Actions performed by administrators, teachers, and staff are recorded automatically here.
              </p>
            </div>
          ) : (
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Action</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Module</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Actor</th>
                  <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {filtered.map((activity) => (
                  <tr key={activity.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4">
                      <p className="text-xs font-bold text-foreground">
                        {activity.action?.replace(/_/g, ' ') || 'SYSTEM_EVENT'}
                      </p>
                      {activity.metadata && (
                        <p className="text-[10px] font-mono text-muted-foreground truncate max-w-md mt-0.5">
                          {JSON.stringify(activity.metadata)}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-forest-50 text-forest-800 border border-forest-200">
                        {activity.module || 'SYSTEM'}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs font-bold text-foreground">
                      {activity.actor ? `${activity.actor.firstName} ${activity.actor.lastName}` : activity.userId || 'System'}
                    </td>
                    <td className="px-5 py-4 text-right text-xs font-semibold text-muted-foreground">
                      {activity.createdAt ? new Date(activity.createdAt).toLocaleString() : '—'}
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
        <p className="mt-1 text-2xl sm:text-3xl font-black tracking-tight text-foreground truncate">{value}</p>
        {subtitle && (
          <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
