'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import {
  Users,
  UserPlus,
  Calendar,
  Clock,
  FileText,
  ChevronRight,
  Loader2,
  AlertCircle,
  ShieldAlert,
  ArrowUpRight,
  BadgeCheck,
  Briefcase,
  Building2,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  UserCheck,
} from 'lucide-react';

export default function HRDashboard() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiFetch('/hr/dashboard');
      setData(response);
    } catch (err: any) {
      setData(null);
      setError(err?.message || 'Could not load the HR dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleRefresh = () => {
    setRefreshing(true);
    loadDashboard();
  };

  if (loading) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-forest-700" />
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Loading Workforce Command Center…
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6 sm:p-10">
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} /> {error || 'Workforce data is unavailable.'}
          </span>
          <Button variant="outline" size="sm" onClick={loadDashboard}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const metrics = data.metrics ?? {};
  const departments = Array.isArray(data.departments) ? data.departments : [];
  const recentLeaveRequests = Array.isArray(data.recentLeaveRequests)
    ? data.recentLeaveRequests
    : [];
  const complianceIssues = (metrics.expiringCertifications ?? 0) + (metrics.pendingDocuments ?? 0);

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Page Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Briefcase className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Human Resources Command
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            Workforce Management
          </h1>
          <p className="mt-1 text-xs font-medium text-muted-foreground">
            HR operations, teaching and administrative staff directory, attendance, and leave auditing.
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

          <Link
            href="/dashboard/hr/staff/new"
            className="flex items-center gap-2 rounded-xl bg-forest-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-forest-800"
          >
            <UserPlus size={16} /> Register Employee
          </Link>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Total Headcount"
          value={metrics.totalEmployees ?? 0}
          sub={`${metrics.activeTeachers ?? 0} Teachers • ${metrics.activeStaff ?? 0} Staff`}
          icon={<Users className="w-5 h-5 text-forest-700" />}
          color="bg-forest-50 text-forest-700"
          href="/dashboard/hr/staff"
        />
        <KpiCard
          title="On Leave Today"
          value={metrics.employeesOnLeave ?? 0}
          sub="Approved leave schedules"
          icon={<Calendar className="w-5 h-5 text-success-700" />}
          color="bg-success-50 text-success-700"
          href="/dashboard/hr/leave"
        />
        <KpiCard
          title="Absent Today"
          value={metrics.absentToday ?? 0}
          sub="No attendance log recorded"
          icon={<Clock className="w-5 h-5 text-danger-700" />}
          color="bg-danger-50 text-danger-700"
          href="/dashboard/hr/attendance"
        />
        <KpiCard
          title="Pending Leave Requests"
          value={metrics.pendingLeaveRequests ?? 0}
          sub="Awaiting HR approval"
          icon={<FileText className="w-5 h-5 text-terracotta-700" />}
          color="bg-terracotta-50 text-terracotta-700"
          href="/dashboard/hr/leave"
        />
      </div>

      {/* Main Content Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column */}
        <div className="space-y-6 lg:col-span-2">
          {/* Department Distribution */}
          <section className="rounded-2xl border border-border bg-card p-5 shadow-2xs sm:p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                <Building2 className="w-4 h-4 text-forest-700" /> Departmental Distribution
              </h2>
              <Link href="/dashboard/hr/departments" className="text-xs font-bold text-forest-700 hover:underline flex items-center gap-1">
                Manage Departments <ChevronRight size={13} />
              </Link>
            </div>

            {departments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  No departments configured
                </p>
                <Link
                  href="/dashboard/hr/departments"
                  className="mt-2 inline-flex text-xs font-bold text-forest-700 hover:underline"
                >
                  Create a department &rarr;
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {departments.map((dept: any) => (
                  <div
                    key={dept.name}
                    className="rounded-xl border border-border/80 bg-muted/20 p-4 transition-all hover:border-forest-500/30 hover:bg-forest-50/20"
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground truncate">
                      {dept.name}
                    </p>
                    <p className="mt-1 text-2xl font-extrabold text-foreground">
                      {dept.count} <span className="text-xs font-medium text-muted-foreground">staff</span>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Leave Requests Awaiting Review */}
          <section className="rounded-2xl border border-border bg-card p-5 shadow-2xs sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600" /> Pending Leave Requests
              </h2>
              <Link
                href="/dashboard/hr/leave"
                className="flex items-center gap-1 text-xs font-bold text-forest-700 hover:underline"
              >
                Leave Management <ArrowUpRight size={14} />
              </Link>
            </div>

            {recentLeaveRequests.length === 0 ? (
              <div className="rounded-xl border border-border/60 p-6 text-center text-muted-foreground">
                <CheckCircle2 className="mx-auto h-7 w-7 text-success-600/60 mb-1" />
                <p className="text-xs font-bold uppercase tracking-wider">All leave requests clear</p>
                <p className="text-xs text-muted-foreground mt-0.5">No leave applications currently awaiting HR review.</p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {recentLeaveRequests.map((request: any) => (
                  <li
                    key={request.id}
                    className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-4 transition-all hover:bg-muted/20 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <div className="rounded-xl bg-terracotta-50 p-2.5 text-terracotta-700 shrink-0">
                        <Calendar size={18} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-foreground">
                          {request.employeeName} &bull; <span className="text-forest-700">{request.leaveType}</span>
                        </p>
                        <p className="text-[11px] font-medium text-muted-foreground mt-0.5">
                          {new Date(request.startDate).toLocaleDateString()} –{' '}
                          {new Date(request.endDate).toLocaleDateString()} &bull;{' '}
                          <strong>{request.totalDays} day{Number(request.totalDays) === 1 ? '' : 's'}</strong>
                        </p>
                      </div>
                    </div>
                    <Link
                      href="/dashboard/hr/leave"
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted"
                    >
                      Review &rarr;
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Right Sidebar */}
        <div className="space-y-6">
          {/* Quick Module Navigation */}
          <div className="rounded-2xl border border-charcoal-800 bg-charcoal-950 p-5 text-white shadow-sm sm:p-6 space-y-3">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-sage-200">
              Workforce Shortcuts
            </h2>
            <div className="space-y-2">
              <SidebarLink label="Staff Directory" href="/dashboard/hr/staff" />
              <SidebarLink label="Leave Management" href="/dashboard/hr/leave" />
              <SidebarLink label="Staff Attendance Audit" href="/dashboard/hr/attendance" />
              <SidebarLink label="Department Registry" href="/dashboard/hr/departments" />
              <SidebarLink label="Position Registry" href="/dashboard/hr/positions" />
            </div>
          </div>

          {/* Compliance Alerts */}
          <div className="rounded-2xl bg-forest-700 p-5 text-white shadow-sm sm:p-6 space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <ShieldAlert size={18} /> Compliance & Documentation
            </h2>
            {complianceIssues > 0 ? (
              <div className="space-y-2 text-xs text-sage-100">
                <p>
                  {metrics.expiringCertifications ?? 0} certification
                  {(metrics.expiringCertifications ?? 0) === 1 ? '' : 's'} expire within 30 days and{' '}
                  {metrics.pendingDocuments ?? 0} document
                  {(metrics.pendingDocuments ?? 0) === 1 ? '' : 's'} await verification.
                </p>
                <ul className="space-y-1 font-semibold pt-1">
                  <li className="flex items-center gap-2">
                    <BadgeCheck size={14} className="text-sage-300" /> {metrics.expiringCertifications ?? 0} expiring certifications
                  </li>
                  <li className="flex items-center gap-2">
                    <FileText size={14} className="text-sage-300" /> {metrics.pendingDocuments ?? 0} unverified documents
                  </li>
                </ul>
              </div>
            ) : (
              <p className="text-xs font-medium text-sage-100 leading-relaxed">
                All staff certifications and required employment documents are verified and compliant.
              </p>
            )}
            <Link
              href="/dashboard/hr/staff"
              className="mt-3 block w-full rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-white transition-colors"
            >
              Review Staff Records
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({ title, value, sub, icon, color, href }: { title: string; value: string | number; sub: string; icon: React.ReactNode; color: string; href: string }) {
  return (
    <Link
      href={href}
      className="group flex flex-col justify-between rounded-2xl border border-border/80 bg-card p-5 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-forest-500/40 hover:shadow-md"
    >
      <div className="flex items-start justify-between">
        <div className={`rounded-xl p-3 ${color} transition-transform duration-200 group-hover:scale-110`}>
          {icon}
        </div>
      </div>
      <div className="mt-4">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{title}</p>
        <p className="mt-1 text-3xl font-black tracking-tight text-foreground">{value}</p>
        <p className="mt-1 text-[11px] font-medium text-muted-foreground">{sub}</p>
      </div>
    </Link>
  );
}

function SidebarLink({ label, href }: { label: string; href: string }) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 p-3 text-xs font-bold text-white transition-all hover:bg-white/10 hover:border-white/20"
    >
      <span>{label}</span>
      <ChevronRight size={14} className="text-sage-300" />
    </Link>
  );
}
