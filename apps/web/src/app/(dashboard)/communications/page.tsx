'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '@/lib/api/client';
import {
  Send,
  MessageSquare,
  Mail,
  Smartphone,
  AlertCircle,
  TrendingUp,
  Plus,
  ArrowRight,
  XCircle,
  Clock,
  Settings,
  AlertTriangle,
  CheckCircle2,
  Users,
  Bell,
  Loader2,
  Megaphone,
} from 'lucide-react';
import { CommunicationComposer } from '@/components/communications/communication-composer';
import { useFeatureStatus } from '@/hooks/use-feature-status';
import { UnsupportedFeatureBanner } from '@/components/common/unsupported-feature-banner';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function CommunicationsDashboard() {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showComposer, setShowComposer] = useState(false);
  const [recentComms, setRecentComms] = useState<any[]>([]);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const { allStatuses, loading: checkingIntegrations, refresh: refreshIntegrations } = useFeatureStatus();

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const [statsData, commsData] = await Promise.all([
        apiFetch('/communications/dashboard').catch(() => ({
          sentToday: 0,
          failedToday: 0,
          scheduledCount: 0,
          activeAnnouncements: 0,
          usage: []
        })),
        apiFetch('/communications?limit=5').catch(() => ({ items: [] }))
      ]);
      setStats(statsData);
      setRecentComms(commsData.items || []);
    } catch (error) {
      console.error('Failed to fetch communication data', error);
    } finally {
      setLoading(false);
    }
  };

  const smsStatus = allStatuses?.SMS;
  const emailStatus = allStatuses?.EMAIL;

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
        <Loader2 className="animate-spin text-forest-700" size={24} /> Loading Communication Control Center…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Megaphone className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Communication Control Tower
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            Broadcast & Messaging Ops Center
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Control tower for school-wide SMS, email, and in-app guardian broadcasts and messaging logs.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            onClick={() => setShowComposer(true)}
            className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-sm"
          >
            <Plus size={16} /> New Broadcast
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={refreshIntegrations}
            className="font-bold gap-1.5 shadow-2xs"
            title="Refresh integration status"
          >
            <Settings size={15} />
          </Button>
        </div>
      </div>

      {/* Unconfigured warnings if SMS or Email is not configured */}
      {smsStatus && !smsStatus.configured && (
        <UnsupportedFeatureBanner
          reason="SERVICE_UNCONFIGURED"
          serviceName="SMS Gateway"
          message="SMS gateway is currently unconfigured. SMS broadcasts will fail until API keys are set up by the administrator."
          compact
        />
      )}

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Sent Today"
          value={stats?.sentToday ?? 0}
          subtitle="Delivered messages today"
          badge="Delivered"
          icon={<Send className="w-5 h-5 text-emerald-700" />}
          colorClass="bg-emerald-50 text-emerald-700 border-emerald-200"
        />
        <StatCard
          label="Failed Today"
          value={stats?.failedToday ?? 0}
          subtitle="Gateway & delivery errors"
          badge="Errors"
          icon={<XCircle className="w-5 h-5 text-terracotta-700" />}
          colorClass="bg-terracotta-50 text-terracotta-700 border-terracotta-200"
        />
        <StatCard
          label="Scheduled"
          value={stats?.scheduledCount ?? 0}
          subtitle="Queued upcoming dispatches"
          badge="Queued"
          icon={<Clock className="w-5 h-5 text-amber-700" />}
          colorClass="bg-amber-50 text-amber-700 border-amber-200"
        />
        <StatCard
          label="Active Notices"
          value={stats?.activeAnnouncements ?? 0}
          subtitle="Published noticeboard posts"
          badge="Notices"
          icon={<Bell className="w-5 h-5 text-forest-700" />}
          colorClass="bg-forest-50 text-forest-700 border-forest-200"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Feed: Recent Communications */}
        <div className="lg:col-span-2 space-y-6">
          <div className="rounded-3xl border border-warm-200/80 bg-card shadow-xs overflow-hidden">
            <div className="p-5 border-b border-warm-200/60 bg-muted/20 flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground flex items-center gap-2">
                <TrendingUp size={16} className="text-forest-700" /> Recent Message Activity
              </h3>
              <Link
                href="/communications/delivery"
                className="text-xs font-extrabold uppercase tracking-wider text-forest-700 hover:underline flex items-center gap-1"
              >
                View Full Logs <ArrowRight size={14} />
              </Link>
            </div>

            <div className="divide-y divide-warm-200/40">
              {recentComms.map((comm) => (
                <div key={comm.id} className="p-5 hover:bg-muted/20 transition-colors group">
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                        comm.status === 'SENT' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}>
                        {comm.status}
                      </span>
                      <div className="flex gap-1">
                        {comm.channels?.map((c: string) => (
                          <ChannelIcon key={c} channel={c} />
                        ))}
                      </div>
                    </div>
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">{new Date(comm.createdAt).toLocaleString()}</p>
                  </div>
                  <h4 className="text-sm font-bold text-foreground group-hover:text-forest-800 transition-colors">{comm.title}</h4>
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1 font-medium">{comm.content}</p>
                </div>
              ))}

              {recentComms.length === 0 && (
                <div className="p-12 text-center text-muted-foreground text-xs font-bold uppercase tracking-wider">
                  No recent broadcast messages recorded yet.
                </div>
              )}
            </div>
          </div>

          {/* Operational Destination Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <QuickActionCard
              href="/communications/guardians"
              title="Guardian Messages"
              description="Reach every student guardian by phone and email"
              icon={Users}
            />
            <QuickActionCard
              href="/communications/delivery"
              title="Delivery Logs"
              description="Trace message dispatches and retry failures"
              icon={Send}
            />
            <QuickActionCard
              href="/communications/failed"
              title="Failed Deliveries"
              description="Review provider rejections and re-queue"
              icon={XCircle}
            />
          </div>
        </div>

        {/* Sidebar: Real Provider Health & Channel Usage */}
        <div className="space-y-6">
          <section className="rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
              <Smartphone size={16} className="text-forest-700" /> Channel Credit & Usage
            </h3>
            <div className="space-y-4 pt-1">
              <UsageBar label="SMS Messages Sent" current={stats?.usage?.find((u: any) => u.channel === 'SMS')?.successfulCount || 0} limit={5000} />
              <UsageBar label="Email Dispatches" current={stats?.usage?.find((u: any) => u.channel === 'EMAIL')?.successfulCount || 0} limit={100000} />
            </div>
          </section>

          <section className="rounded-3xl border border-charcoal-800 bg-charcoal-950 p-6 shadow-sm text-white space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-sage-200">Delivery Gateway Health</h3>
            <div className="space-y-3 pt-1">
              <RealHealthStatus
                label="SMS Gateway"
                configured={smsStatus?.configured}
                provider={smsStatus?.provider || 'Arkesel SMS Gateway'}
                loading={checkingIntegrations}
              />
              <RealHealthStatus
                label="Email Relay"
                configured={emailStatus?.configured}
                provider={emailStatus?.provider || 'SMTP Relay Engine'}
                loading={checkingIntegrations}
              />
              <RealHealthStatus
                label="Realtime Socket"
                configured={true}
                provider="Socket.IO Gateway"
                loading={false}
              />
            </div>
          </section>
        </div>
      </div>

      {/* Composer Overlay Modal */}
      {showComposer && mounted && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-4 md:p-6 bg-charcoal-950/60 backdrop-blur-md animate-in fade-in duration-200">
          <div className="fixed inset-0" onClick={() => setShowComposer(false)} aria-hidden="true" />
          <div className="relative z-10 flex flex-col w-full max-w-3xl h-[88vh] max-h-[760px] min-h-[480px] overflow-hidden rounded-3xl border border-warm-200/80 bg-card text-card-foreground shadow-2xl animate-in zoom-in-95 duration-200">
            <CommunicationComposer onCancel={() => setShowComposer(false)} onSuccess={() => { setShowComposer(false); fetchData(); }} />
          </div>
        </div>,
        document.body
      )}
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

function ChannelIcon({ channel }: { channel: string }) {
  const icons: any = {
    IN_APP: MessageSquare,
    EMAIL: Mail,
    SMS: Smartphone,
    WEBSOCKET: Send,
  };
  const Icon = icons[channel] || AlertCircle;
  return <div className="p-1 bg-muted border border-warm-200/60 rounded-md text-muted-foreground" title={channel}><Icon size={11} /></div>;
}

function QuickActionCard({ title, description, icon: Icon, href }: any) {
  return (
    <Link
      href={href}
      className="group block rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs transition-all hover:border-forest-500/40 hover:shadow-md"
    >
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-forest-700 text-white shadow-2xs transition-transform group-hover:scale-105">
        <Icon size={18} />
      </div>
      <h4 className="text-xs font-bold text-foreground group-hover:text-forest-800 transition-colors">{title}</h4>
      <p className="text-[11px] font-medium leading-relaxed text-muted-foreground mt-0.5">{description}</p>
    </Link>
  );
}

function UsageBar({ label, current, limit }: any) {
  const percent = Math.min(100, (current / limit) * 100);
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between items-center text-xs font-bold">
        <span className="text-muted-foreground">{label}</span>
        <span className="text-foreground font-mono">{current.toLocaleString()} / {limit.toLocaleString()}</span>
      </div>
      <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
        <div className="h-full rounded-full bg-forest-700 transition-all duration-300" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function RealHealthStatus({ label, configured, provider, loading }: { label: string; configured?: boolean; provider?: string; loading?: boolean }) {
  if (loading) {
    return (
      <div className="flex justify-between items-center py-2 border-b border-white/10 last:border-0 text-xs">
        <span className="font-bold text-warm-300 uppercase">{label}</span>
        <span className="text-warm-400 animate-pulse">Checking...</span>
      </div>
    );
  }

  const isOperational = Boolean(configured);

  return (
    <div className="flex justify-between items-center py-2 border-b border-white/10 last:border-0 text-xs">
      <div>
        <span className="font-bold text-white uppercase block">{label}</span>
        {provider && <span className="text-[10px] text-warm-400 block font-mono">{provider}</span>}
      </div>
      <div className="flex items-center gap-1.5">
        {isOperational ? (
          <>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span className="font-extrabold text-emerald-300 text-[10px] uppercase">Active</span>
          </>
        ) : (
          <>
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-extrabold text-amber-300 text-[10px] uppercase">Unconfigured</span>
          </>
        )}
      </div>
    </div>
  );
}
