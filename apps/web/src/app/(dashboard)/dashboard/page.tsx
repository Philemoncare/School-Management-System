'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { useSchoolAppearance } from '@/hooks/use-school-appearance';
import { useRealtime, useRealtimeEvent } from '@/hooks/use-realtime';
import {
  Building2,
  CalendarCheck,
  ChevronRight,
  Clock,
  CreditCard,
  AlertCircle,
  GraduationCap,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
  BookOpen,
  Heart,
  Bus,
  Library,
  MessageSquare,
  Bell,
  ArrowUpRight,
  Activity,
  CheckCircle2,
  DollarSign,
  TrendingUp,
  Sparkles,
  Layers,
  FileText,
  UserPlus,
} from 'lucide-react';
import { Tooltip } from '@/components/ui/tooltip';

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  badge: string;
  icon: React.ReactNode;
  colorClass: string;
  href: string;
  description?: string;
}

function StatCard({ title, value, subtitle, badge, icon, colorClass, href, description }: StatCardProps) {
  return (
    <Tooltip content={title} description={description || `View details and telemetry for ${title.toLowerCase()}`} badge="ANALYTICS" position="top" className="w-full">
      <Link
        href={href}
        className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-forest-500/40 hover:shadow-md w-full"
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
          <p className="mt-1 text-2xl font-extrabold tracking-tight text-foreground">{value}</p>
          {subtitle && (
            <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              {subtitle}
            </p>
          )}
        </div>
      </Link>
    </Tooltip>
  );
}

function HubShortcut({ title, desc, icon, href, color, badge }: { title: string; desc: string; icon: React.ReactNode; href: string; color: string; badge?: string }) {
  return (
    <Tooltip content={title} description={desc} badge="MODULE" position="top" className="w-full">
      <Link
        href={href}
        className="group flex items-center gap-3.5 rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs transition-all hover:border-forest-500/30 hover:bg-forest-50/20 hover:shadow-sm w-full"
      >
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${color} text-white shadow-xs transition-transform group-hover:scale-105`}>
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h4 className="truncate text-xs font-bold text-foreground group-hover:text-forest-700">{title}</h4>
            {badge && (
              <span className="rounded-full bg-forest-100 text-forest-800 text-[9px] font-extrabold px-1.5 py-0.2 uppercase">
                {badge}
              </span>
            )}
          </div>
          <p className="truncate text-[11px] font-medium text-muted-foreground">{desc}</p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-forest-700" />
      </Link>
    </Tooltip>
  );
}

function QuickActionButton({ label, icon, href, colorClass, description }: { label: string; icon: React.ReactNode; href: string; colorClass: string; description?: string }) {
  return (
    <Tooltip content={label} description={description || `Launch workflow for ${label.toLowerCase()}`} badge="ACTION" position="top" className="w-full">
      <Link
        href={href}
        className={`flex items-center justify-center gap-2 rounded-xl p-3 text-xs font-bold transition-all shadow-2xs hover:shadow-xs w-full ${colorClass}`}
      >
        {icon}
        <span>{label}</span>
      </Link>
    </Tooltip>
  );
}

function AnnouncementsSection({ announcements }: { announcements: any[] }) {
  const current = announcements[0];
  return (
    <div className="relative overflow-hidden rounded-2xl border border-charcoal-800 bg-charcoal-950 p-5 text-white shadow-sm sm:p-6">
      <div className="relative z-10 space-y-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-forest-600 bg-forest-900/80 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sage-200">
            <Sparkles className="w-3 h-3 text-sage-300" />
            {announcements.length > 0 ? 'Official Noticeboard' : 'School Notices'}
          </span>
          <Link href="/dashboard/announcements" className="text-[11px] font-bold text-sage-300 hover:text-white hover:underline flex items-center gap-1">
            View All <ChevronRight size={13} />
          </Link>
        </div>

        {current ? (
          <div>
            <h3 className="text-base font-bold text-white leading-snug">{current.title}</h3>
            <p className="mt-1.5 line-clamp-2 text-xs font-medium text-warm-300 leading-relaxed">
              {current.content}
            </p>
            <div className="mt-3 flex items-center gap-3 text-[10px] text-warm-400 font-semibold">
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3" /> {new Date(current.createdAt).toLocaleDateString()}
              </span>
              <span>&bull;</span>
              <span>Target: {current.targetAudience?.replace(/_/g, ' ') || 'All School'}</span>
            </div>
          </div>
        ) : (
          <div className="py-2">
            <h3 className="text-sm font-semibold text-white">No active announcements</h3>
            <p className="text-xs text-warm-400 mt-1">Official circulars and notices will appear here once published.</p>
          </div>
        )}
      </div>
      <div className="absolute right-0 top-0 h-40 w-40 -translate-y-1/2 translate-x-1/2 rounded-full bg-forest-600/10 blur-2xl" />
    </div>
  );
}

function AuditActivitySection({ activities }: { activities: any[] }) {
  return (
    <div className="rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
      <div className="p-4 border-b border-border/60 flex items-center justify-between bg-muted/20">
        <h3 className="font-bold text-xs sm:text-sm text-foreground flex items-center gap-2">
          <Clock size={16} className="text-forest-600" />
          Real-time Audit Log
        </h3>
        <Link href="/dashboard/activity" className="text-[11px] font-bold text-forest-700 hover:underline flex items-center gap-1">
          Full Log <ChevronRight size={12} />
        </Link>
      </div>

      <div className="p-2 divide-y divide-border/40">
        {activities.map((item: any) => (
          <div key={item.id} className="flex gap-3 p-3 rounded-xl transition-colors hover:bg-muted/30">
            <div className="w-8 h-8 rounded-lg bg-forest-50 text-forest-700 flex items-center justify-center shrink-0 border border-forest-100 font-bold text-xs">
              <Activity size={14} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-foreground leading-snug truncate">
                {item.action?.replace(/_/g, ' ')}
              </p>
              <div className="mt-0.5 flex items-center gap-2 text-[10px] font-medium text-muted-foreground">
                <span className="font-semibold text-foreground/80">{item.user?.firstName ? `${item.user.firstName} ${item.user.lastName}` : 'System'}</span>
                <span>&bull;</span>
                <span className="uppercase text-[9px] font-bold bg-muted px-1.5 py-0.2 rounded text-muted-foreground">{item.module}</span>
              </div>
            </div>
            <span className="text-[10px] font-semibold text-muted-foreground shrink-0 self-center">
              {new Date(item.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        ))}
        {activities.length === 0 && (
          <div className="p-6 text-center text-muted-foreground text-xs font-semibold">
            No recent system activity recorded.
          </div>
        )}
      </div>
    </div>
  );
}

export default function SchoolDashboard() {
  const { user, activeSchoolId } = useAuth();
  const { socket, isConnected } = useRealtime();
  const { appearance } = useSchoolAppearance();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [alerts, setAlerts] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roles = collectUserRoles(user, activeSchoolId);
  const isSchoolAdmin =
    roles.includes('SCHOOL_ADMIN') &&
    !roles.some((role) => role.startsWith('PLATFORM_'));
  const background =
    isSchoolAdmin && appearance?.backgroundImage ? appearance : null;
  const overlay = Math.min(
    100,
    Math.max(0, Number(background?.backgroundOverlay ?? 78)),
  );

  const schoolName = user?.memberships?.[0]?.school?.name || 'School Workspace';

  const loadMetrics = async () => {
    try {
      const [metricsData, alertsData] = await Promise.all([
        apiFetch('/schools/dashboard/metrics'),
        apiFetch('/attendance/notifications/summary?days=30').catch(() => null),
      ]);
      setData(metricsData);
      setAlerts(alertsData);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadMetrics();
  }, []);

  useRealtimeEvent(socket, 'STUDENT_CREATED', () => loadMetrics());
  useRealtimeEvent(socket, 'PAYMENT_RECEIVED', () => loadMetrics());
  useRealtimeEvent(socket, 'ATTENDANCE_UPDATED', () => loadMetrics());

  const handleRefresh = () => {
    setRefreshing(true);
    loadMetrics();
  };

  if (loading) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-forest-700" />
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Loading command center...
        </p>
      </div>
    );
  }

  if (!data && error) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3 px-4 text-center">
        <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-danger-700">
          <AlertCircle className="h-7 w-7" />
        </div>
        <h2 className="text-base font-extrabold text-foreground">Dashboard metrics unavailable</h2>
        <p className="max-w-md text-xs font-medium text-muted-foreground">{error}</p>
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-forest-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Retrying…' : 'Try again'}
        </button>
      </div>
    );
  }

  const attendanceValue = data?.stats?.attendanceRate || '0%';
  const attendanceNum = parseFloat(attendanceValue) || 0;
  const outstandingFeesNum = parseFloat(data?.stats?.outstandingFees || 0);
  const totalInvoicedNum = parseFloat(data?.stats?.totalInvoiced || 0);
  const collectedFeesNum = Math.max(0, totalInvoicedNum - outstandingFeesNum);
  const feeCollectionRate = totalInvoicedNum > 0 ? Math.round((collectedFeesNum / totalInvoicedNum) * 100) : 0;

  return (
    <div className="relative -m-3 min-h-[calc(100vh-8rem)] overflow-hidden sm:-m-5 lg:-m-6">
      {background && (
        <div
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
          aria-hidden="true"
          data-dashboard-background={background.id}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={background.backgroundImage || ''}
            alt=""
            className="h-full w-full scale-[1.03] object-cover blur-[3px]"
            style={{ objectPosition: background.backgroundPosition || 'center' }}
          />
          <div
            className="absolute inset-0"
            style={{
              backgroundColor: `rgba(248, 246, 240, ${(overlay / 100).toFixed(2)})`,
            }}
          />
        </div>
      )}

      <div className="relative z-10 space-y-6 p-3 sm:p-5 lg:p-6">
      {/* Top Welcome Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-forest-700 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              <Building2 className="w-3.5 h-3.5" /> {schoolName}
            </span>
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 px-2.5 py-0.5 rounded-full">
              <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-success-500 animate-pulse' : 'bg-warning-500'}`} />
              {isConnected ? 'Real-time Live' : 'Connected'}
            </span>
          </div>

          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            {getGreeting()}, {user?.firstName || 'Administrator'}! 👋
          </h1>
          <p className="mt-1 text-xs font-medium text-muted-foreground">
            Academic Session: <strong className="text-foreground">{data?.academicContext?.year || 'Active'}</strong> &bull; Term: <strong className="text-foreground">{data?.academicContext?.term || 'Current'}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Tooltip content="Refresh metrics" description="Click to re-fetch live system metrics and attendance" position="bottom">
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              className="flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground transition-all hover:bg-muted/50 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </Tooltip>

          <Tooltip content="Register new student" description="Click to open the new student registration wizard" position="bottom">
            <Link
              href="/dashboard/students/new"
              className="flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-forest-800 hover:shadow"
            >
              <UserPlus size={15} />
              Register Student
            </Link>
          </Tooltip>
        </div>
      </div>

      {error && (
        <div className="flex flex-col gap-2 rounded-2xl border border-warning-200 bg-warning-50 px-4 py-3 text-warning-900 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="text-xs font-semibold">
              Showing the last loaded dashboard metrics. Refresh failed: {error}
            </p>
          </div>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="self-start rounded-lg border border-warning-300 bg-card px-3 py-1.5 text-[11px] font-bold text-warning-900 hover:bg-warning-100 disabled:opacity-50 sm:self-auto"
          >
            {refreshing ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {/* KPI Overview Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Students"
          value={data?.stats?.students || 0}
          subtitle="Enrolled active learners"
          description="View active student directory, enrollment profiles & class rosters"
          badge="Students"
          icon={<GraduationCap className="w-5 h-5 text-forest-700" />}
          colorClass="bg-forest-50 text-forest-700"
          href="/dashboard/students"
        />
        <StatCard
          title="Teachers & Staff"
          value={(data?.stats?.teachers || 0) + (data?.stats?.staff || 0)}
          subtitle={`${data?.stats?.teachers || 0} teachers • ${data?.stats?.staff || 0} staff`}
          description="Manage teaching directory, non-teaching personnel & staff roles"
          badge="Personnel"
          icon={<Users className="w-5 h-5 text-terracotta-700" />}
          colorClass="bg-terracotta-50 text-terracotta-700"
          href="/dashboard/hr/staff"
        />
        <StatCard
          title="Today's Attendance"
          value={attendanceValue}
          subtitle={`Roll call completion status`}
          description="Track today's student roll call completion, daily rates & class records"
          badge="Daily Rate"
          icon={<CalendarCheck className="w-5 h-5 text-success-700" />}
          colorClass="bg-success-50 text-success-700"
          href="/dashboard/attendance"
        />
        <StatCard
          title="Outstanding Fees"
          value={`GH₵ ${outstandingFeesNum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          subtitle={`Collection rate: ${feeCollectionRate}%`}
          description="Review unpaid tuition balances, fee collections & student payment ledgers"
          badge="Receivables"
          icon={<CreditCard className="w-5 h-5 text-warning-700" />}
          colorClass="bg-warning-50 text-warning-800"
          href="/dashboard/finance"
        />
      </div>

      {alerts && (
        <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                <Bell className="w-4 h-4 text-forest-600" /> Guardian attendance alerts · last 30 days
              </h3>
              <p className="mt-1 text-[11px] font-medium text-muted-foreground">
                SMS, email and in-app alerts sent to linked guardians for attendance events.
              </p>
            </div>
            <Link href="/dashboard/attendance/notifications" className="text-xs font-bold text-forest-700 hover:underline">
              View notification history
            </Link>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              { label: 'Today', value: alerts.todayCount ?? 0 },
              { label: 'Sent', value: alerts.byStatus?.SENT ?? 0 },
              { label: 'Delivered', value: alerts.byStatus?.DELIVERED ?? 0 },
              { label: 'Failed', value: alerts.byStatus?.FAILED ?? 0 },
              { label: 'Scheduled', value: alerts.pendingScheduled ?? 0 },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-border/70 bg-muted/30 p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.label}</p>
                <p className="mt-0.5 text-lg font-extrabold text-foreground">{item.value}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Content Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 Cols wide) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Quick Flow Actions Toolbar */}
          <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-forest-600" /> Quick Flow Actions
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <QuickActionButton
                label="Mark Attendance"
                icon={<CalendarCheck className="w-4 h-4" />}
                href="/dashboard/attendance"
                colorClass="bg-forest-50 text-forest-800 hover:bg-forest-100"
              />
              <QuickActionButton
                label="Issue Fee Invoice"
                icon={<FileText className="w-4 h-4" />}
                href="/accountant/billing/new"
                colorClass="bg-terracotta-50 text-terracotta-800 hover:bg-terracotta-100"
              />
              <QuickActionButton
                label="Log Clinic Visit"
                icon={<Heart className="w-4 h-4" />}
                href="/health/visits/new"
                colorClass="bg-danger-50 text-danger-800 hover:bg-danger-100"
              />
              <QuickActionButton
                label="Send SMS Broadcast"
                icon={<MessageSquare className="w-4 h-4" />}
                href="/communications/sms"
                colorClass="bg-warning-50 text-warning-900 hover:bg-warning-100"
              />
            </div>
          </div>

          {/* Core Modules Hub */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                School Operations Hub
              </h3>
              <span className="text-[11px] font-semibold text-muted-foreground">
                Quick Module Access
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <HubShortcut
                title="Academics & Timetable"
                desc="Classes, subjects & term schedules"
                icon={<BookOpen className="w-5 h-5" />}
                href="/dashboard/academics/classes"
                color="bg-forest-700"
                badge={`${data?.stats?.activeClasses || 0} Classes`}
              />
              <HubShortcut
                title="Finance & Fees"
                desc="Invoices, fee collection & receipts"
                icon={<DollarSign className="w-5 h-5" />}
                href="/dashboard/finance"
                color="bg-terracotta-600"
              />
              <HubShortcut
                title="Admissions & Prospects"
                desc="Enquiries & applicant registrations"
                icon={<UserPlus className="w-5 h-5" />}
                href="/dashboard/admissions"
                color="bg-forest-800"
              />
              <HubShortcut
                title="HR & Staff Management"
                desc="Staff directory, attendance & leave"
                icon={<Users className="w-5 h-5" />}
                href="/dashboard/hr/staff"
                color="bg-amber-600"
              />
              <HubShortcut
                title="Health & Clinic Queue"
                desc="Student triage, visits & medical logs"
                icon={<Heart className="w-5 h-5" />}
                href="/health"
                color="bg-rose-600"
              />
              <HubShortcut
                title="Transport & Bus Routes"
                desc="Routes, vehicles & assignments"
                icon={<Bus className="w-5 h-5" />}
                href="/dashboard/transport"
                color="bg-emerald-600"
              />
            </div>
          </div>

          {/* Announcements Card */}
          <AnnouncementsSection announcements={data?.announcements || []} />
        </div>

        {/* Right Column (Sidebar) */}
        <div className="space-y-6">
          {/* Institutional Health & Progress */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-forest-600" /> Operational Progress
            </h3>

            {/* Attendance Bar */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-bold">
                <span>Today's Attendance</span>
                <span className="text-forest-700">{attendanceValue}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-forest-600 transition-all duration-500 rounded-full"
                  style={{ width: `${Math.min(100, Math.max(0, attendanceNum))}%` }}
                />
              </div>
            </div>

            {/* Fee Collection Bar */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-bold">
                <span>Fee Collection Target</span>
                <span className="text-terracotta-700">{feeCollectionRate}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-terracotta-600 transition-all duration-500 rounded-full"
                  style={{ width: `${Math.min(100, Math.max(0, feeCollectionRate))}%` }}
                />
              </div>
            </div>

            <div className="pt-2 border-t border-border/50 grid grid-cols-2 gap-2 text-center">
              <div className="p-2 rounded-xl bg-muted/40">
                <span className="text-[10px] font-bold text-muted-foreground uppercase block">Classes</span>
                <span className="text-base font-extrabold text-foreground">{data?.stats?.activeClasses || 0}</span>
              </div>
              <div className="p-2 rounded-xl bg-muted/40">
                <span className="text-[10px] font-bold text-muted-foreground uppercase block">Term Status</span>
                <span className="text-xs font-bold text-forest-700 truncate block mt-0.5">{data?.academicContext?.term || 'Active'}</span>
              </div>
            </div>
          </div>

          {/* Audit Activity Feed */}
          <AuditActivitySection activities={data?.recentActivity || []} />
        </div>
      </div>
      </div>
    </div>
  );
}
