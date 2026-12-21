'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import {
  Users,
  UserPlus,
  FileCheck,
  Calendar,
  ChevronRight,
  Loader2,
  TrendingUp,
  Inbox,
  AlertCircle,
  CheckCircle2,
  Clock,
  CalendarClock,
  UserCheck,
  Megaphone,
  Sparkles,
  ArrowRight,
  RefreshCw,
  BarChart3,
  FileText,
  Filter,
  Plus,
} from 'lucide-react';

export default function AdmissionsDashboard() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiFetch('/admissions/dashboard');
      setData(response);
    } catch (err: any) {
      setData(null);
      setError(err?.message || 'Could not load the admissions dashboard.');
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

  const closingSoon = useMemo(() => {
    const campaigns = Array.isArray(data?.activeCampaigns) ? data.activeCampaigns : [];
    const threshold = Date.now() + 48 * 60 * 60 * 1000;
    return campaigns.filter((campaign: any) => {
      if (!campaign.applicationCloseDate) return false;
      const closes = new Date(campaign.applicationCloseDate).getTime();
      return closes >= Date.now() && closes <= threshold;
    });
  }, [data]);

  if (loading) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-forest-700" />
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Loading Admissions Command Center…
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
            <AlertCircle size={16} /> {error || 'Admissions data is unavailable.'}
          </span>
          <Button variant="outline" size="sm" onClick={loadDashboard}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const metrics = data.metrics ?? {};
  const activeCampaigns = Array.isArray(data.activeCampaigns) ? data.activeCampaigns : [];
  const totalApps = metrics.totalApplications ?? 0;
  const enrolledCount = metrics.enrolled ?? 0;
  const conversionRate = totalApps > 0 ? Math.round((enrolledCount / totalApps) * 100) : 0;

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Top Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              <UserCheck className="w-3.5 h-3.5 text-forest-700" /> Admissions & Intake
            </span>
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 px-2.5 py-0.5 rounded-full">
              <span className="w-2 h-2 rounded-full bg-success-500 animate-pulse" />
              Campaigns Active
            </span>
          </div>

          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Admissions Command Center
          </h1>
          <p className="mt-1 text-xs font-medium text-muted-foreground">
            Manage applicant registrations, campaign schedules, screening, and enrolment conversions.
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

          <Link href="/dashboard/admissions/campaigns/new">
            <Button variant="outline" className="gap-2 font-bold">
              <Megaphone className="w-4 h-4 text-forest-700" /> New Campaign
            </Button>
          </Link>

          <Link href="/dashboard/admissions/applications/new">
            <Button className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs">
              <UserPlus className="w-4 h-4" /> Register Applicant
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Total Applicants"
          value={totalApps}
          sub="Cumulative applications received"
          icon={<Users className="w-5 h-5 text-forest-700" />}
          color="bg-forest-50 text-forest-700"
          href="/dashboard/admissions/applications"
        />
        <KpiCard
          title="New & Unreviewed"
          value={metrics.newApplications ?? 0}
          sub={`${metrics.underReview ?? 0} under review`}
          icon={<Inbox className="w-5 h-5 text-amber-700" />}
          color="bg-amber-50 text-amber-700"
          href="/dashboard/admissions/applications?status=SUBMITTED"
        />
        <KpiCard
          title="Offers Accepted"
          value={metrics.offersAccepted ?? 0}
          sub={`${metrics.offersIssued ?? 0} offers issued`}
          icon={<CheckCircle2 className="w-5 h-5 text-success-700" />}
          color="bg-success-50 text-success-700"
          href="/dashboard/admissions/applications?status=ACCEPTED"
        />
        <KpiCard
          title="Enrolled Conversion"
          value={enrolledCount}
          sub={`Conversion rate: ${conversionRate}%`}
          icon={<FileCheck className="w-5 h-5 text-terracotta-700" />}
          color="bg-terracotta-50 text-terracotta-700"
          href="/dashboard/admissions/applications?status=ENROLLED"
        />
      </div>

      {/* Main Grid Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 Cols) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Active Campaigns */}
          <section className="rounded-2xl border border-border bg-card p-5 shadow-2xs sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-forest-700" /> Active Admission Campaigns
              </h2>
              <Link
                href="/dashboard/admissions/campaigns"
                className="text-xs font-bold text-forest-700 hover:underline flex items-center gap-1"
              >
                View All Campaigns <ChevronRight size={13} />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {activeCampaigns.map((campaign: any) => (
                <div
                  key={campaign.id}
                  className="group flex flex-col justify-between rounded-xl border border-border/80 bg-muted/20 p-5 transition-all hover:border-forest-500/30 hover:bg-forest-50/20"
                >
                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <div className="rounded-xl bg-forest-50 text-forest-700 p-2.5">
                        <Calendar size={20} />
                      </div>
                      <span className="rounded-full bg-success-50 border border-success-200 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-success-700">
                        Open Campaign
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-foreground leading-snug">
                      {campaign.name}
                    </h3>
                    <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
                      {campaign.applicationCloseDate
                        ? `Closes ${new Date(campaign.applicationCloseDate).toLocaleDateString()}`
                        : 'No closing date set'}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-border/60 pt-3">
                    <p className="text-xs font-bold text-foreground">
                      {campaign._count?.applications ?? 0}{' '}
                      <span className="text-[10px] font-extrabold uppercase text-muted-foreground">Applicants</span>
                    </p>
                    <Link
                      href={`/dashboard/admissions/applications?campaignId=${campaign.id}`}
                      className="flex items-center gap-1 text-xs font-bold text-forest-700 hover:underline"
                    >
                      View Queue <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              ))}

              {activeCampaigns.length === 0 && (
                <div className="col-span-full rounded-2xl border border-dashed border-border p-8 text-center">
                  <Megaphone className="mx-auto h-8 w-8 text-muted-foreground/50 mb-2" />
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    No active admission campaigns
                  </p>
                  <Link
                    href="/dashboard/admissions/campaigns/new"
                    className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-700 hover:underline"
                  >
                    <Plus size={14} /> Create New Campaign
                  </Link>
                </div>
              )}
            </div>
          </section>

          {/* Conversion Funnel */}
          <section className="rounded-2xl border border-border bg-card p-5 shadow-2xs sm:p-6 space-y-4">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-forest-700" /> Conversion Funnel & Pipeline
            </h2>

            <div className="flex h-52 items-end gap-3 sm:gap-6 pt-2">
              <FunnelBar
                label="Applications"
                value={totalApps}
                max={totalApps}
                color="bg-forest-600"
              />
              <FunnelBar
                label="Under Review"
                value={metrics.underReview ?? 0}
                max={totalApps}
                color="bg-amber-500"
              />
              <FunnelBar
                label="Offers Issued"
                value={metrics.offersIssued ?? 0}
                max={totalApps}
                color="bg-blue-600"
              />
              <FunnelBar
                label="Offers Accepted"
                value={metrics.offersAccepted ?? 0}
                max={totalApps}
                color="bg-emerald-600"
              />
              <FunnelBar
                label="Enrolled"
                value={enrolledCount}
                max={totalApps}
                color="bg-forest-800"
              />
            </div>

            {totalApps === 0 && (
              <p className="text-center text-xs font-semibold text-muted-foreground pt-2">
                Conversion funnel metrics will update automatically as application records arrive.
              </p>
            )}
          </section>
        </div>

        {/* Right Sidebar */}
        <div className="space-y-6">
          {/* Administrative Workflows */}
          <div className="rounded-2xl border border-charcoal-800 bg-charcoal-950 p-5 text-white shadow-xs sm:p-6 space-y-3">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-sage-200">
              Administrative Workflows
            </h2>
            <div className="space-y-2">
              <SidebarLink
                label="Application Queue"
                count={metrics.newApplications}
                href="/dashboard/admissions/applications"
              />
              <SidebarLink label="Interview Schedule" href="/dashboard/admissions/applications?status=INTERVIEW_SCHEDULED" />
              <SidebarLink label="Document Verification" href="/dashboard/admissions/applications?status=DOCUMENTS_REQUIRED" />
              <SidebarLink label="Offer Management" href="/dashboard/admissions/applications?status=OFFERED" />
              <SidebarLink label="Waitlist Registry" href="/dashboard/admissions/applications?status=WAITLISTED" />
            </div>
          </div>

          {/* Deadline Watch */}
          <div className="rounded-2xl bg-forest-700 p-5 text-white shadow-xs sm:p-6 space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <Clock size={18} /> Deadline Watch
            </h2>
            {closingSoon.length > 0 ? (
              <div className="space-y-2 text-xs text-sage-100">
                <p>
                  {closingSoon.length} campaign{closingSoon.length === 1 ? '' : 's'} closing within
                  the next 48 hours. Complete pending screening.
                </p>
                <ul className="space-y-1 font-semibold pt-1">
                  {closingSoon.slice(0, 3).map((campaign: any) => (
                    <li key={campaign.id} className="flex items-center gap-2">
                      <CalendarClock size={14} className="text-sage-300" />
                      <span className="truncate">{campaign.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs font-medium text-sage-100 leading-relaxed">
                No active campaigns are scheduled to close within the next 48 hours.
              </p>
            )}
            <Link
              href="/dashboard/admissions/applications"
              className="mt-3 block w-full rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-white transition-colors"
            >
              Review Applications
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

function SidebarLink({ label, count, href }: { label: string; count?: number; href: string }) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 p-3 text-xs font-bold text-white transition-all hover:bg-white/10 hover:border-white/20"
    >
      <span>{label}</span>
      <div className="flex items-center gap-2">
        {count && count > 0 ? (
          <span className="rounded-full bg-forest-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
            {count}
          </span>
        ) : null}
        <ChevronRight size={14} className="text-sage-300" />
      </div>
    </Link>
  );
}

function FunnelBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const height = max > 0 ? Math.min(100, Math.max(12, (value / max) * 100)) : 10;
  return (
    <div className="flex flex-1 flex-col items-center gap-2 h-full justify-end">
      <div className="flex w-full flex-1 flex-col justify-end overflow-hidden rounded-t-xl bg-muted/40 p-1">
        <div
          className={`${color} w-full rounded-t-lg transition-all duration-500`}
          style={{ height: `${height}%` }}
        />
      </div>
      <div className="text-center">
        <p className="text-xs font-extrabold text-foreground">{value}</p>
        <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}
