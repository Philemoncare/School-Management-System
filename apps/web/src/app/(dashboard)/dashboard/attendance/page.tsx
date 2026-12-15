'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import {
  ClipboardCheck,
  History,
  CalendarCheck,
  FileSpreadsheet,
  BellRing,
  ChevronRight,
  Plus,
  RefreshCw,
  Loader2,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowUpRight,
  AlertCircle,
  Building2,
  Fingerprint,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function AttendanceDashboard() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManageDevices = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'].includes(role),
  );
  const [metrics, setMetrics] = useState<any>(null);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadData = () => {
    setError('');
    Promise.all([
      apiFetch('/schools/dashboard/metrics').catch(() => null),
      apiFetch('/attendance/sessions?take=10').catch(() => []),
    ])
      .then(([metricsData, sessionsData]) => {
        setMetrics(metricsData);
        setSessions(Array.isArray(sessionsData) ? sessionsData : []);
      })
      .catch((err) => setError(err.message || 'Unable to load attendance data'))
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

  const modules = [
    {
      name: 'Daily Roll Call',
      description: 'Mark student presence for active classes and sections',
      href: '/dashboard/attendance/sessions',
      icon: ClipboardCheck,
      badge: 'Active Roll Call',
      accent: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
    },
    {
      name: 'Audit & History',
      description: 'Comprehensive historical attendance logs and registers',
      href: '/dashboard/attendance/history',
      icon: History,
      badge: 'Logs & Audits',
      accent: 'bg-forest-50 text-forest-800 border-forest-200/80',
    },
    {
      name: 'Reports & Analytics',
      description: 'Absence trends, class breakdown, and summary exports',
      href: '/dashboard/attendance/reports',
      icon: FileSpreadsheet,
      badge: 'Data Insights',
      accent: 'bg-terracotta-50 text-terracotta-800 border-terracotta-200/80',
    },
    {
      name: 'Guardian Alerts',
      description: 'Automated SMS and email notifications for unexcused absences',
      href: '/dashboard/attendance/alerts',
      icon: BellRing,
      badge: 'Automated SMS',
      accent: 'bg-amber-50 text-amber-800 border-amber-200/80',
    },
    ...(canManageDevices
      ? [
          {
            name: 'Fingerprint Devices',
            description: 'Connect a ZKTeco terminal so students can clock in automatically',
            href: '/dashboard/attendance/devices',
            icon: Fingerprint,
            badge: 'Biometric',
            accent: 'bg-sky-50 text-sky-800 border-sky-200/80',
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      {/* Top Banner Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <ClipboardCheck className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Presence Governance
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            Attendance & Presence Center
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Real-time student presence tracking, class roll call management, and automated guardian safety alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="gap-2 font-bold shadow-2xs"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </Button>

          <Link href="/dashboard/attendance/sessions">
            <Button className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-sm">
              <Plus size={16} /> Take Roll Call
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs flex items-center justify-between">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={handleRefresh}>
            Retry
          </Button>
        </div>
      )}

      {/* Metric Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Today's Attendance Rate"
          value={metrics?.stats?.attendanceRate || '0.0%'}
          subtitle="Daily presence overall"
          badge="Live Today"
          icon={<CheckCircle2 className="w-5 h-5 text-emerald-700" />}
          colorClass="bg-emerald-50 text-emerald-700 border-emerald-200"
        />
        <StatCard
          label="Total Students"
          value={metrics?.stats?.totalStudents?.toLocaleString() || '0'}
          subtitle="Enrolled active students"
          badge="Enrolled"
          icon={<Users className="w-5 h-5 text-forest-700" />}
          colorClass="bg-forest-50 text-forest-700 border-forest-200"
        />
        <StatCard
          label="Absences Reported"
          value={metrics?.stats?.todayAbsences ?? '0'}
          subtitle="Unexcused & excused"
          badge="Safety Alert"
          icon={<AlertCircle className="w-5 h-5 text-terracotta-700" />}
          colorClass="bg-terracotta-50 text-terracotta-700 border-terracotta-200"
        />
        <StatCard
          label="Recent Sessions"
          value={sessions.length.toString()}
          subtitle="Classes & subjects marked"
          badge="Roll Calls"
          icon={<CalendarCheck className="w-5 h-5 text-amber-700" />}
          colorClass="bg-amber-50 text-amber-700 border-amber-200"
        />
      </div>

      {/* Navigation Modules Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {modules.map((module) => (
          <Link
            key={module.name}
            href={module.href}
            className="group relative overflow-hidden rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-forest-500/40 hover:shadow-md flex flex-col justify-between"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className={`rounded-2xl p-3.5 border ${module.accent} transition-transform duration-200 group-hover:scale-110 shadow-2xs`}>
                  <module.icon size={22} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black tracking-tight text-foreground group-hover:text-forest-800 transition-colors">
                      {module.name}
                    </h3>
                    <span className="rounded-full border border-warm-200/80 bg-muted/60 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                      {module.badge}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-muted-foreground leading-relaxed">
                    {module.description}
                  </p>
                </div>
              </div>
              <div className="w-8 h-8 rounded-full bg-muted/60 border border-warm-200/60 flex items-center justify-center text-muted-foreground group-hover:bg-forest-700 group-hover:text-white transition-all shrink-0">
                <ChevronRight size={18} />
              </div>
            </div>
          </Link>
        ))}
      </div>

      {/* Live Recent Attendance Sessions Table */}
      <div className="rounded-3xl border border-warm-200/80 bg-card shadow-xs overflow-hidden">
        <div className="p-5 border-b border-warm-200/60 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarCheck className="w-4 h-4 text-forest-700" />
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
              Recent Attendance Roll Call Sessions
            </h3>
          </div>
          <Link href="/dashboard/attendance/sessions" className="text-xs font-extrabold uppercase tracking-wider text-forest-700 hover:underline flex items-center gap-1">
            View All Sessions <ArrowUpRight size={14} />
          </Link>
        </div>

        <div className="relative overflow-x-auto">
          {loading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
              <Loader2 className="animate-spin text-forest-700" size={24} /> Loading attendance sessions…
            </div>
          ) : sessions.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground space-y-3">
              <ClipboardCheck className="mx-auto text-muted-foreground/30" size={48} />
              <p className="text-xs font-bold uppercase tracking-wider">No attendance sessions recorded yet today</p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Teachers and administrators can launch daily roll call for active classes and subjects.
              </p>
              <Link href="/dashboard/attendance/sessions" className="inline-block pt-1">
                <Button size="sm" className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2">
                  <Plus size={14} /> Start First Roll Call
                </Button>
              </Link>
            </div>
          ) : (
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Class & Section</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Subject & Session</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Date & Time</th>
                  <th className="px-5 py-4 text-center text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Records Marked</th>
                  <th className="px-5 py-4 text-center text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
                  <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {sessions.map((session) => (
                  <tr key={session.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4">
                      <p className="text-xs font-bold text-foreground">{session.class?.name || 'All Classes'}</p>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase">{session.section?.name || 'General'}</p>
                    </td>
                    <td className="px-5 py-4">
                      <p className="text-xs font-bold text-foreground">{session.subject?.name || 'General Presence'}</p>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase">{session.sessionType || 'DAILY'}</p>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                        <Clock size={13} className="text-muted-foreground shrink-0" />
                        <span>{new Date(session.date).toLocaleDateString()}</span>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-center">
                      <span className="bg-muted px-2.5 py-1 rounded-lg border border-warm-200/60 text-xs font-black text-foreground">
                        {session._count?.records ?? 0} students
                      </span>
                    </td>
                    <td className="px-5 py-4 text-center">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                        session.status === 'COMPLETED'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : session.status === 'LOCKED'
                            ? 'bg-muted text-muted-foreground border-warm-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}>
                        {session.status || 'OPEN'}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link href={`/dashboard/attendance/sessions/${session.id}`}>
                        <Button size="xs" variant="outline" className="font-bold rounded-xl">
                          Manage Roll Call
                        </Button>
                      </Link>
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
