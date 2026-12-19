'use client';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  Activity,
  AlertCircle,
  CheckCircle,
  Clock,
  Cpu,
  Database,
  Globe,
  Loader2,
  Mail,
  RefreshCw,
  Server,
  ShieldCheck,
  Zap,
  Radio,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function PlatformMonitoring() {
  const [health, setHealth] = useState<any>(null);
  const [queues, setQueues] = useState<any>(null);
  const [activity, setActivity] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    void loadAll();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void loadAll(true);
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  async function loadAll(silent = false) {
    if (!silent) setLoading(true);
    if (!silent) setError('');
    try {
      const [healthData, queueData, activityData] = await Promise.all([
        apiFetch('/super-admin/monitoring/health'),
        apiFetch('/super-admin/monitoring/queues'),
        apiFetch('/super-admin/monitoring/activity'),
      ]);
      setHealth(healthData);
      setQueues(queueData);
      setActivity(activityData);
    } catch (err: any) {
      setError(err.message || 'Unable to load monitoring data');
    } finally {
      setLoading(false);
    }
  }

  const serviceCards = [
    { key: 'api', label: 'API Gateway Cluster', icon: <Zap /> },
    { key: 'database', label: 'PostgreSQL Primary', icon: <Database /> },
    { key: 'redis', label: 'Redis Cache Layer', icon: <Activity /> },
    { key: 'storage', label: 'Object Storage S3', icon: <Globe /> },
    { key: 'email', label: 'Email SMTP Engine', icon: <Server /> },
    { key: 'sms', label: 'SMS Gateway Hubtel', icon: <Radio /> },
    { key: 'payments', label: 'Payment Merchant API', icon: <ShieldCheck /> },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Activity className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Platform Observability
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            System Observability & Monitoring
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Real-time infrastructure health, database latency, notification queues, and security events.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider bg-muted/60 px-3 py-1.5 rounded-full border border-warm-200/80">
            Checked: {health ? new Date(health.timestamp).toLocaleTimeString() : 'N/A'}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadAll()}
            disabled={loading}
            className="gap-2 font-bold shadow-2xs"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh Status
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 flex items-center justify-between shadow-2xs">
          <span className="flex items-center gap-2">
            <AlertTriangle size={16} /> {error}
          </span>
          <Button variant="outline" size="sm" onClick={() => void loadAll()}>Retry</Button>
        </div>
      )}

      {health && (
        <div className={`rounded-2xl border p-4 text-xs sm:text-sm font-bold flex items-center justify-between shadow-2xs ${
          health.status === 'ok'
            ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900'
            : health.status === 'degraded'
            ? 'border-amber-200 bg-amber-50/80 text-amber-900'
            : 'border-danger-200 bg-danger-50/80 text-danger-900'
        }`}>
          <div className="flex items-center gap-2.5">
            <div className={`w-3 h-3 rounded-full ${health.status === 'ok' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
            <span>Platform Status: <span className="uppercase font-black">{health.status}</span></span>
          </div>
          <span className="font-extrabold text-xs uppercase bg-white/60 px-3 py-1 rounded-full border border-black/5">
            Database Latency: {health.databaseLatencyMs}ms
          </span>
        </div>
      )}

      {/* Services Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {serviceCards.map((service) => (
          <HealthCard
            key={service.key}
            label={service.label}
            status={health?.services?.[service.key] || 'unknown'}
            icon={service.icon}
          />
        ))}
      </div>

      {/* Infrastructure & Queues Split */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-muted-foreground">
            <Cpu className="text-forest-700" size={18} /> Backend Compute & Memory
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
            <Metric label="Memory (RSS)" value={health ? `${Math.round(health.infrastructure.memory.rss / 1024 / 1024)} MB` : '...'} />
            <Metric label="Heap Used" value={health ? `${Math.round(health.infrastructure.memory.heapUsed / 1024 / 1024)} MB` : '...'} />
            <Metric label="Uptime" value={health ? `${Math.floor(health.infrastructure.uptime / 3600)}h ${Math.floor((health.infrastructure.uptime % 3600) / 60)}m` : '...'} />
            <Metric label="Node / Env" value={health ? `${health.infrastructure.nodeVersion} · ${health.infrastructure.environment}` : '...'} />
          </div>

          <div className="mt-4 rounded-2xl border border-warm-200/60 bg-muted/20 p-4">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground mb-3">
              Integration Gateway Status
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {health?.integrations && Object.entries(health.integrations).map(([key, value]: any) => (
                <div key={key} className="flex items-center justify-between p-2.5 rounded-xl border border-warm-200/40 bg-card text-xs font-bold">
                  <span className="text-foreground capitalize">{key}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${value.configured ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                    {value.configured ? 'Configured' : 'Not Set'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-muted-foreground">
              <Server className="text-forest-700" size={18} /> Notification Queue Engine
            </h3>
            <span className={`rounded-full px-3 py-1 text-[10px] font-extrabold uppercase border ${queues?.available ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
              {queues?.available ? 'Live Redis' : 'DB Fallback'}
            </span>
          </div>

          {queues?.reason && (
            <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs font-bold text-amber-800">
              {queues.reason}
            </p>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
            <QueueMetric label="Waiting" value={queues?.notifications?.waiting} />
            <QueueMetric label="Active" value={queues?.notifications?.active} />
            <QueueMetric label="Delayed" value={queues?.notifications?.delayed} />
            <QueueMetric label="Completed" value={queues?.notifications?.completed} />
            <QueueMetric label="Failed" value={queues?.notifications?.failed} danger />
            <QueueMetric label="Mode" value={queues?.available ? 'Redis' : 'DB fallback'} />
          </div>
        </div>
      </div>

      {/* Observability Logs Panels */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <ActivityPanel title="Failed Deliveries" icon={<AlertCircle size={18} className="text-danger-600" />} empty="No failed notification deliveries.">
          {activity?.failedDeliveries?.map((delivery: any) => (
            <div key={delivery.id} className="rounded-2xl border border-warm-200/60 bg-muted/20 p-3.5 space-y-1">
              <p className="text-xs font-bold text-foreground">{delivery.notification?.title || delivery.channel}</p>
              <p className="text-[11px] font-semibold text-muted-foreground">{delivery.notification?.school?.name || 'Platform'} &bull; {delivery.channel}</p>
              <p className="text-[10px] font-extrabold text-danger-600">{delivery.error || 'Delivery failed'}</p>
              <p className="text-[10px] font-medium text-muted-foreground">{delivery.lastAttemptAt ? new Date(delivery.lastAttemptAt).toLocaleString() : ''}</p>
            </div>
          ))}
        </ActivityPanel>

        <ActivityPanel title="Recent Security Events" icon={<ShieldCheck size={18} className="text-amber-600" />} empty="No recent security events.">
          {activity?.recentSecurity?.map((event: any) => (
            <div key={event.id} className="rounded-2xl border border-warm-200/60 bg-muted/20 p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-foreground">{event.eventType?.replace(/_/g, ' ')}</p>
                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">{event.severity}</span>
              </div>
              <p className="text-[11px] font-semibold text-muted-foreground">{event.user?.email || event.ipAddress || 'Unknown actor'}</p>
              <p className="text-[10px] font-medium text-muted-foreground">{new Date(event.createdAt).toLocaleString()}</p>
            </div>
          ))}
        </ActivityPanel>

        <ActivityPanel title="Recent Audit Log Entries" icon={<Clock size={18} className="text-forest-700" />} empty="No recent audit entries.">
          {activity?.recentAudit?.map((log: any) => (
            <div key={log.id} className="rounded-2xl border border-warm-200/60 bg-muted/20 p-3.5 space-y-1">
              <p className="text-xs font-bold text-foreground">{log.action}</p>
              <p className="text-[11px] font-semibold text-muted-foreground">{log.module} &bull; {log.userId || 'SYSTEM'}</p>
              <p className="text-[10px] font-medium text-muted-foreground">{new Date(log.createdAt).toLocaleString()}</p>
            </div>
          ))}
        </ActivityPanel>
      </div>
    </div>
  );
}

function HealthCard({ label, status, icon }: any) {
  const isUp = ['operational', 'ok', 'up'].includes(String(status).toLowerCase());
  const isUnconfigured = status === 'unconfigured';
  return (
    <div className="flex items-center justify-between rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs transition-all hover:border-forest-500/40 hover:shadow-md">
      <div className="flex items-center gap-3.5">
        <div className={`rounded-2xl p-3 border ${
          isUp ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : isUnconfigured ? 'bg-muted text-muted-foreground border-warm-200' : 'bg-danger-50 text-danger-700 border-danger-200'
        }`}>
          {React.cloneElement(icon, { size: 20 })}
        </div>
        <div>
          <p className="text-xs font-bold text-foreground">{label}</p>
          <p className="mt-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
            {isUp ? 'Operational' : isUnconfigured ? 'Optional Integration' : 'Unavailable'}
          </p>
        </div>
      </div>
      <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase border ${
        isUp ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : isUnconfigured ? 'bg-muted text-muted-foreground border-warm-200' : 'bg-danger-50 text-danger-800 border-danger-200'
      }`}>
        {status}
      </span>
    </div>
  );
}

function Metric({ label, value }: any) {
  return (
    <div className="p-3 rounded-2xl border border-warm-200/60 bg-muted/20">
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-black text-foreground">{value}</p>
    </div>
  );
}

function QueueMetric({ label, value, danger }: any) {
  return (
    <div className="rounded-2xl border border-warm-200/60 bg-muted/20 p-3.5">
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={`mt-1 text-lg font-black ${danger && Number(value) > 0 ? 'text-danger-600' : 'text-foreground'}`}>{value ?? '-'}</p>
    </div>
  );
}

function ActivityPanel({ title, icon, empty, children }: any) {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <div className="rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs space-y-4">
      <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-muted-foreground">{icon} {title}</h3>
      <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
        {items.length ? items : (
          <div className="py-12 text-center">
            <CheckCircle2 className="mx-auto mb-2 text-emerald-500" size={32} />
            <p className="text-xs font-bold text-muted-foreground">{empty}</p>
          </div>
        )}
      </div>
    </div>
  );
}
