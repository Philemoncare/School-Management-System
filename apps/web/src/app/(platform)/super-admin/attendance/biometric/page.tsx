'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { showFeedback } from '@/components/layout/global-feedback';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles, isPlatformSuperAdmin } from '@/lib/auth/roles';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Fingerprint,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';

type DeviceRow = {
  id: string;
  name: string;
  model: string | null;
  serialNumber: string;
  location: string | null;
  status: string;
  protocol: string | null;
  connectivity: string;
  lastSeenAt: string | null;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  tokenHint?: string;
  school: { id: string; name: string; code?: string | null; status?: string };
  _count?: { enrollments: number; punches: number; syncLogs: number };
};

type LogRow = {
  id: string;
  createdAt: string;
  event: string;
  status: string;
  message: string | null;
  recordsReceived: number | null;
  recordsProcessed: number | null;
  recordsFailed: number | null;
  school?: { id: string; name: string; code?: string | null } | null;
  device?: { id: string; name: string; serialNumber: string; location?: string | null } | null;
};

type PunchRow = {
  id: string;
  deviceUserId: string;
  punchedAt: string;
  status: string;
  direction?: string | null;
  error?: string | null;
  lastError?: string | null;
  school?: { id: string; name: string; code?: string | null } | null;
  device?: { id: string; name: string; serialNumber: string } | null;
  student?: { id: string; firstName: string; lastName: string; studentNumber: string } | null;
};

type ModelConfig = {
  key: string;
  vendor: string;
  model: string;
  protocol: string;
  status: string;
  notes?: string;
};

type IntegrationConfig = {
  protocols: string[];
  admsPath: string;
  tokenRequired: boolean;
  allowSerialOnlyFallback: boolean;
  requireEnrollmentConsent: boolean;
  onlineWindowMinutes: number;
  defaultRetentionDays: number;
  realtimePush: boolean;
  offlineQueueSupported: boolean;
};

type SettingsView = {
  models: ModelConfig[];
  integration: IntegrationConfig;
  updatedAt: string | null;
  environment?: {
    admsSerialOnlyFallbackEnabled: boolean;
    admsPublicPath: string;
    jsonPushPath: string;
  };
  schools?: Array<{
    id: string;
    name: string;
    code?: string | null;
    timezone?: string;
    attendanceStartTime?: string | null;
    attendanceDeadlineTime?: string | null;
    attendanceAutoAbsentEnabled?: boolean;
    biometricDataRetentionDays?: number | null;
  }>;
};

const CONNECTIVITY_STYLES: Record<string, string> = {
  ONLINE: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  OFFLINE: 'border-warm-200 bg-warm-100 text-warm-600',
  SYNCHRONIZING: 'border-sky-200 bg-sky-50 text-sky-700',
  DISABLED: 'border-danger-200 bg-danger-50 text-danger-700',
};

const STATUS_STYLES: Record<string, string> = {
  PROCESSED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  SUCCESS: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  UNMATCHED: 'border-warning-200 bg-warning-50 text-warning-700',
  PARTIAL: 'border-warning-200 bg-warning-50 text-warning-700',
  IGNORED: 'border-warm-200 bg-warm-100 text-warm-600',
  DUPLICATE: 'border-warm-200 bg-warm-100 text-warm-600',
  FAILED: 'border-danger-200 bg-danger-50 text-danger-700',
  ERROR: 'border-danger-200 bg-danger-50 text-danger-700',
};

function fmt(value?: string | null) {
  return value ? new Date(value).toLocaleString() : '-';
}

export default function SuperAdminBiometricPage() {
  const { user } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, null), [user]);
  const canEdit = isPlatformSuperAdmin(roles);

  const [tab, setTab] = useState<'overview' | 'devices' | 'logs' | 'settings'>('overview');
  const [overview, setOverview] = useState<any>(null);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [punches, setPunches] = useState<PunchRow[]>([]);
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [schoolId, setSchoolId] = useState('');
  const [connectivity, setConnectivity] = useState('');
  const [search, setSearch] = useState('');
  const [logStatus, setLogStatus] = useState('');
  const [punchStatus, setPunchStatus] = useState('');

  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [models, setModels] = useState<ModelConfig[]>([]);
  const [integration, setIntegration] = useState<IntegrationConfig | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadCore = useCallback(async () => {
    try {
      const [overviewData, settingsData] = await Promise.all([
        apiFetch('/super-admin/attendance/biometric/overview'),
        apiFetch('/super-admin/attendance/biometric/settings'),
      ]);
      setOverview(overviewData);
      setSettings(settingsData);
      setModels(Array.isArray(settingsData?.models) ? settingsData.models : []);
      setIntegration(settingsData?.integration || null);
    } catch (err: any) {
      setError(err?.message || 'Unable to load biometric overview.');
    }
  }, []);

  const loadDevices = useCallback(async () => {
    try {
      const params = new URLSearchParams({ take: '150' });
      if (schoolId) params.set('schoolId', schoolId);
      if (connectivity) params.set('connectivity', connectivity);
      if (search.trim()) params.set('search', search.trim());
      const data = await apiFetch(`/super-admin/attendance/biometric/devices?${params.toString()}`);
      setDevices(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load devices.');
    }
  }, [schoolId, connectivity, search]);

  const loadLogs = useCallback(async () => {
    try {
      const params = new URLSearchParams({ take: '150' });
      if (schoolId) params.set('schoolId', schoolId);
      if (logStatus) params.set('status', logStatus);
      const [logData, punchData] = await Promise.all([
        apiFetch(`/super-admin/attendance/biometric/logs?${params.toString()}`),
        apiFetch(
          `/super-admin/attendance/biometric/punches?${new URLSearchParams({
            take: '150',
            ...(schoolId ? { schoolId } : {}),
            ...(punchStatus ? { status: punchStatus } : {}),
          }).toString()}`,
        ),
      ]);
      setLogs(Array.isArray(logData) ? logData : []);
      setPunches(Array.isArray(punchData) ? punchData : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load integration logs.');
    }
  }, [schoolId, logStatus, punchStatus]);

  const loadAll = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      setError('');
      await Promise.all([loadCore(), loadDevices(), loadLogs()]);
      if (manual) setRefreshing(false);
      setLoading(false);
    },
    [loadCore, loadDevices, loadLogs],
  );

  useEffect(() => {
    setLoading(true);
    void loadAll();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (loading) return;
    const timeout = setTimeout(() => void loadDevices(), 250);
    return () => clearTimeout(timeout);
  }, [loadDevices]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (loading) return;
    const timeout = setTimeout(() => void loadLogs(), 250);
    return () => clearTimeout(timeout);
  }, [loadLogs]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openDevice(deviceId: string) {
    setDetail({ id: deviceId });
    setDetailLoading(true);
    try {
      const data = await apiFetch(`/super-admin/attendance/biometric/devices/${deviceId}`);
      setDetail(data);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Unable to load device detail.');
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }

  async function saveSettings() {
    if (!integration) return;
    if (!canEdit) {
      showFeedback('ERROR', 'Only a platform super admin can change integration settings.');
      return;
    }
    if (
      !(await confirmAction({
        title: 'Save biometric settings?',
        description: 'Save biometric integration configuration for the platform?',
        confirmLabel: 'Save settings',
      }))
    ) {
      return;
    }
    setSavingSettings(true);
    try {
      const result = await apiFetch('/super-admin/attendance/biometric/settings', {
        method: 'PUT',
        body: JSON.stringify({ models, integration }),
      });
      setSettings((prev) => ({ ...(prev as any), ...result }));
      setModels(result.models || models);
      setIntegration(result.integration || integration);
      showFeedback('SUCCESS', 'Biometric integration settings updated.');
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Unable to save settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  function updateModel(index: number, patch: Partial<ModelConfig>) {
    setModels((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function updateIntegration(patch: Partial<IntegrationConfig>) {
    setIntegration((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  const deviceStats = overview?.devices;
  const recentErrors: LogRow[] = overview?.recentErrors || [];

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <span className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-forest-200 bg-forest-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-forest-800">
            <Fingerprint size={12} /> Platform Attendance
          </span>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Biometric Devices & Integrations
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Monitor fingerprint device connectivity, sync health and errors across every school without reading raw biometric data.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadAll(true)}
          disabled={refreshing}
          leftIcon={<RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />}
        >
          Refresh
        </Button>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700">
          <span className="flex items-center gap-2">
            <AlertTriangle size={16} /> {error}
          </span>
          <Button variant="outline" size="xs" onClick={() => void loadAll(true)}>
            Retry
          </Button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['overview', 'Overview', Activity],
            ['devices', 'Devices', Fingerprint],
            ['logs', 'Events & Errors', History],
            ['settings', 'Models & Settings', Settings],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
              tab === key
                ? 'border-forest-700 bg-forest-800 text-ivory-50 shadow-xs'
                : 'border-warm-200 bg-card text-warm-600 hover:bg-ivory-50'
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <StatTile label="Total devices" value={deviceStats?.total} />
            <StatTile label="Online" value={deviceStats?.online} tone="text-emerald-700" />
            <StatTile label="Offline" value={deviceStats?.offline} tone="text-warm-600" />
            <StatTile label="Syncing" value={deviceStats?.syncing} tone="text-sky-700" />
            <StatTile label="Devices with errors" value={deviceStats?.withErrors} tone="text-danger-700" />
            <StatTile label="Sync errors (24h)" value={overview?.syncErrorsLast24h} tone="text-danger-700" />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                Schools covered
              </p>
              <p className="mt-1 text-3xl font-black text-charcoal-900">
                {overview?.schools?.withDevices ?? '-'}
                <span className="ml-1 text-sm font-bold text-warm-400">
                  / {overview?.schools?.total ?? '-'}
                </span>
              </p>
              <p className="mt-2 text-[11px] font-medium text-warm-500">
                Each school's device records and student mappings stay isolated to that school.
              </p>
            </div>
            <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                Device events (24h)
              </p>
              <p className="mt-1 text-3xl font-black text-charcoal-900">
                {overview?.punchesLast24h ?? '-'}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Object.entries(overview?.punchStatusLast24h || {}).map(([status, count]) => (
                  <span
                    key={status}
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                      STATUS_STYLES[status] || 'border-warm-200 bg-warm-100 text-warm-600'
                    }`}
                  >
                    {status} {String(count)}
                  </span>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                Active devices
              </p>
              <p className="mt-1 text-3xl font-black text-charcoal-900">
                {deviceStats?.active ?? '-'}
              </p>
              <p className="mt-2 text-[11px] font-medium text-warm-500">
                Online when the device has synchronised within {integration?.onlineWindowMinutes ?? 15} minutes.
              </p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
              <div className="border-b border-warm-100 bg-ivory-50/50 px-5 py-3 text-xs font-extrabold uppercase tracking-wider text-warm-500">
                Devices by school
              </div>
              <div className="max-h-[360px] overflow-y-auto">
                <table className="min-w-full divide-y divide-warm-100 text-sm">
                  <thead>
                    <tr className="text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                      <th className="px-5 py-2">School</th>
                      <th className="px-3 py-2">Devices</th>
                      <th className="px-3 py-2">Online</th>
                      <th className="px-5 py-2">Errors</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-warm-100">
                    {(overview?.schoolBreakdown || []).map((row: any) => (
                      <tr key={row.schoolId}>
                        <td className="px-5 py-2.5 font-bold text-charcoal-900">{row.schoolName}</td>
                        <td className="px-3 py-2.5 font-semibold text-warm-600">{row.devices}</td>
                        <td className="px-3 py-2.5 font-semibold text-emerald-700">{row.online}</td>
                        <td className="px-5 py-2.5 font-semibold text-danger-700">{row.errors}</td>
                      </tr>
                    ))}
                    {(overview?.schoolBreakdown || []).length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-5 py-10 text-center text-xs font-semibold text-warm-400">
                          No schools have registered a biometric device yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
              <div className="border-b border-warm-100 bg-ivory-50/50 px-5 py-3 text-xs font-extrabold uppercase tracking-wider text-warm-500">
                Recent integration errors
              </div>
              <div className="max-h-[360px] divide-y divide-warm-100 overflow-y-auto">
                {recentErrors.map((log) => (
                  <button
                    key={log.id}
                    type="button"
                    onClick={() => setTab('logs')}
                    className="flex w-full items-start justify-between gap-3 px-5 py-3 text-left hover:bg-ivory-50"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-charcoal-900">
                        {log.school?.name || 'Unknown school'} · {log.device?.name || 'Device'}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] font-medium text-warm-500">
                        {log.message || log.event}
                      </p>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-warm-400">
                      {fmt(log.createdAt)}
                    </span>
                  </button>
                ))}
                {recentErrors.length === 0 && (
                  <p className="px-5 py-10 text-center text-xs font-semibold text-warm-400">
                    No recent integration errors.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'devices' && (
        <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
          <div className="flex flex-col gap-3 border-b border-warm-100 bg-ivory-50/50 p-4 lg:flex-row lg:items-center">
            <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-warm-200 bg-card px-3 py-2">
              <Search size={15} className="text-warm-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search device, serial, location or school…"
                className="w-full bg-transparent text-xs font-medium outline-hidden"
              />
            </div>
            <Select
              value={schoolId}
              onChange={(event) => setSchoolId(event.target.value)}
              className="rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold"
            >
              <option value="">All schools</option>
              {(settings?.schools || []).map((school) => (
                <option key={school.id} value={school.id}>
                  {school.name}
                </option>
              ))}
            </Select>
            <Select
              value={connectivity}
              onChange={(event) => setConnectivity(event.target.value)}
              className="rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold"
            >
              <option value="">All connectivity</option>
              <option value="ONLINE">Online</option>
              <option value="OFFLINE">Offline</option>
              <option value="SYNCHRONIZING">Synchronizing</option>
              <option value="DISABLED">Disabled</option>
            </Select>
          </div>

          <div className="relative overflow-x-auto">
            {loading && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-card/60">
                <Loader2 className="animate-spin text-forest-700" size={28} />
              </div>
            )}
            <table className="min-w-full divide-y divide-warm-200 text-sm">
              <thead>
                <tr className="text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                  <th className="px-4 py-3">Device / School</th>
                  <th className="px-4 py-3">Model / Protocol</th>
                  <th className="px-4 py-3">Connectivity</th>
                  <th className="px-4 py-3">Last sync</th>
                  <th className="px-4 py-3">Last error</th>
                  <th className="px-4 py-3">Records</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-100">
                {devices.map((device) => (
                  <tr key={device.id} className="hover:bg-ivory-50">
                    <td className="px-4 py-3">
                      <p className="font-bold text-charcoal-900">{device.name}</p>
                      <p className="text-[10px] font-semibold uppercase text-warm-400">
                        {device.serialNumber} · {device.school?.name}
                      </p>
                      {device.location && (
                        <p className="text-[10px] font-medium text-warm-400">{device.location}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs font-semibold text-warm-700">{device.model || '-'}</p>
                      <p className="text-[10px] font-medium text-warm-400">{device.protocol || '-'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          CONNECTIVITY_STYLES[device.connectivity] ||
                          'border-warm-200 bg-warm-100 text-warm-600'
                        }`}
                      >
                        {device.connectivity === 'ONLINE' ? (
                          <Wifi size={11} />
                        ) : (
                          <WifiOff size={11} />
                        )}
                        {device.connectivity}
                      </span>
                      <p className="mt-1 text-[10px] font-medium text-warm-400">
                        Seen {fmt(device.lastSeenAt)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs font-semibold text-warm-700">{fmt(device.lastSyncAt)}</p>
                      <p className="text-[10px] font-medium text-warm-400">
                        {device.lastSyncStatus || device.status}
                      </p>
                    </td>
                    <td className="max-w-[220px] px-4 py-3">
                      {device.lastError ? (
                        <>
                          <p className="line-clamp-2 text-[11px] font-semibold text-danger-700">
                            {device.lastError}
                          </p>
                          <p className="text-[10px] font-medium text-warm-400">
                            {fmt(device.lastErrorAt)}
                          </p>
                        </>
                      ) : (
                        <span className="text-warm-300">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[11px] font-semibold text-warm-600">
                      <p>Mapped {device._count?.enrollments ?? 0}</p>
                      <p>Events {device._count?.punches ?? 0}</p>
                      <p>Logs {device._count?.syncLogs ?? 0}</p>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => void openDevice(device.id)}
                        className="text-[11px] font-bold text-forest-700 hover:underline"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
                {devices.length === 0 && !loading && (
                  <tr>
                    <td colSpan={7} className="px-4 py-16 text-center">
                      <Fingerprint className="mx-auto mb-3 text-warm-300" size={38} />
                      <p className="text-xs font-semibold text-warm-500">
                        No biometric devices match these filters.
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-3">
            <Select
              value={schoolId}
              onChange={(event) => setSchoolId(event.target.value)}
              className="rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold"
            >
              <option value="">All schools</option>
              {(settings?.schools || []).map((school) => (
                <option key={school.id} value={school.id}>
                  {school.name}
                </option>
              ))}
            </Select>
            <Select
              value={logStatus}
              onChange={(event) => setLogStatus(event.target.value)}
              className="rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold"
            >
              <option value="">All sync results</option>
              <option value="SUCCESS">Success</option>
              <option value="PARTIAL">Partial</option>
              <option value="FAILED">Failed</option>
            </Select>
            <Select
              value={punchStatus}
              onChange={(event) => setPunchStatus(event.target.value)}
              className="rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold"
            >
              <option value="">All event statuses</option>
              <option value="PROCESSED">Processed</option>
              <option value="UNMATCHED">Unmatched</option>
              <option value="IGNORED">Ignored</option>
              <option value="DUPLICATE">Duplicate</option>
              <option value="FAILED">Failed</option>
            </Select>
          </div>

          <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
            <div className="border-b border-warm-100 bg-ivory-50/50 px-5 py-3 text-xs font-extrabold uppercase tracking-wider text-warm-500">
              Integration / sync logs
            </div>
            <div className="max-h-[360px] overflow-auto">
              <table className="min-w-full divide-y divide-warm-100 text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                    <th className="px-4 py-2.5">Time</th>
                    <th className="px-4 py-2.5">School / Device</th>
                    <th className="px-4 py-2.5">Event</th>
                    <th className="px-4 py-2.5">Result</th>
                    <th className="px-4 py-2.5">Counts</th>
                    <th className="px-4 py-2.5">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm-100">
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold text-warm-600">
                        {fmt(log.createdAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-xs font-bold text-charcoal-900">{log.school?.name || '-'}</p>
                        <p className="text-[10px] font-medium text-warm-400">
                          {log.device?.name || '-'} {log.device?.serialNumber ? `· ${log.device.serialNumber}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] font-semibold text-warm-700">
                        {log.event}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            STATUS_STYLES[log.status] || 'border-warm-200 bg-warm-100 text-warm-600'
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-[10px] font-semibold text-warm-500">
                        {log.recordsReceived ?? 0} received · {log.recordsProcessed ?? 0} processed ·{' '}
                        {log.recordsFailed ?? 0} failed
                      </td>
                      <td className="max-w-[280px] px-4 py-2.5 text-[11px] font-medium text-warm-600">
                        {log.message || '-'}
                      </td>
                    </tr>
                  ))}
                  {logs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-xs font-semibold text-warm-400">
                        No sync logs match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
            <div className="border-b border-warm-100 bg-ivory-50/50 px-5 py-3 text-xs font-extrabold uppercase tracking-wider text-warm-500">
              Device events (mapping ID and timestamp only - no fingerprint images)
            </div>
            <div className="max-h-[360px] overflow-auto">
              <table className="min-w-full divide-y divide-warm-100 text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                    <th className="px-4 py-2.5">Punched at</th>
                    <th className="px-4 py-2.5">School / Device</th>
                    <th className="px-4 py-2.5">Device user</th>
                    <th className="px-4 py-2.5">Mapped student</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm-100">
                  {punches.map((punch) => (
                    <tr key={punch.id}>
                      <td className="whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold text-warm-600">
                        {fmt(punch.punchedAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-xs font-bold text-charcoal-900">{punch.school?.name || '-'}</p>
                        <p className="text-[10px] font-medium text-warm-400">
                          {punch.device?.name || '-'}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-warm-700">
                        {punch.deviceUserId}
                      </td>
                      <td className="px-4 py-2.5 text-[11px] font-semibold text-warm-700">
                        {punch.student
                          ? `${punch.student.firstName} ${punch.student.lastName} (${punch.student.studentNumber})`
                          : '-'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            STATUS_STYLES[punch.status] || 'border-warm-200 bg-warm-100 text-warm-600'
                          }`}
                        >
                          {punch.status}
                        </span>
                      </td>
                      <td className="max-w-[260px] px-4 py-2.5 text-[11px] font-medium text-warm-600">
                        {punch.lastError || punch.error || '-'}
                      </td>
                    </tr>
                  ))}
                  {punches.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-xs font-semibold text-warm-400">
                        No device events match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && integration && (
        <div className="space-y-5">
          {!canEdit && (
            <div className="rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs font-semibold text-warning-800">
              You have read-only access. Only a Platform Super Admin can change device models or integration settings.
            </div>
          )}

          <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-charcoal-900">
                  Integration settings
                </h2>
                <p className="mt-0.5 text-[11px] font-medium text-warm-500">
                  Last updated {fmt(settings?.updatedAt)}
                </p>
              </div>
              {canEdit && (
                <Button
                  onClick={() => void saveSettings()}
                  isLoading={savingSettings}
                  leftIcon={<Save size={14} />}
                  size="sm"
                >
                  Save changes
                </Button>
              )}
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                ADMS public path
                <Input
                  value={integration.admsPath}
                  disabled={!canEdit}
                  onChange={(event) => updateIntegration({ admsPath: event.target.value })}
                />
              </label>
              <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                Online window (minutes)
                <Input
                  type="number"
                  min={1}
                  max={240}
                  value={integration.onlineWindowMinutes}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateIntegration({ onlineWindowMinutes: Number(event.target.value) || 15 })
                  }
                />
              </label>
              <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                Default retention (days)
                <Input
                  type="number"
                  min={30}
                  max={3650}
                  value={integration.defaultRetentionDays}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateIntegration({ defaultRetentionDays: Number(event.target.value) || 365 })
                  }
                />
              </label>
              <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                Protocols (comma separated)
                <Input
                  value={integration.protocols.join(', ')}
                  disabled={!canEdit}
                  onChange={(event) =>
                    updateIntegration({
                      protocols: event.target.value
                        .split(',')
                        .map((value) => value.trim().toUpperCase())
                        .filter(Boolean),
                    })
                  }
                />
              </label>
            </div>

            <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {(
                [
                  ['tokenRequired', 'Require per-device token on push endpoints'],
                  ['real-time', 'Real-time push supported'],
                  ['requireEnrollmentConsent', 'Require guardian consent before student mapping'],
                  ['offlineQueueSupported', 'Offline device storage / later sync supported'],
                  ['allowSerialOnlyFallback', 'Record serial-only fallback preference (runtime still requires BIOMETRIC_ADMS_ALLOW_SERIAL_ONLY)'],
                ] as const
              ).map(([key, label]) => {
                const value =
                  key === 'real-time'
                    ? integration.realtimePush
                    : (integration as any)[key];
                return (
                  <label
                    key={key}
                    className="flex items-center gap-2 rounded-xl border border-warm-200 bg-ivory-50/50 px-3 py-2.5 text-[11px] font-semibold text-warm-700"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(value)}
                      disabled={!canEdit}
                      onChange={(event) =>
                        key === 'real-time'
                          ? updateIntegration({ realtimePush: event.target.checked })
                          : updateIntegration({ [key]: event.target.checked } as any)
                      }
                    />
                    {label}
                  </label>
                );
              })}
            </div>

            {settings?.environment && (
              <div className="mt-4 rounded-xl border border-warm-200 bg-ivory-50 p-3 text-[11px] font-medium text-warm-600">
                <p>
                  ADMS device base URL path: <code className="font-bold">{settings.environment.admsPublicPath}</code>{' '}
                  (implemented under <code className="font-bold">{integration.admsPath}</code>)
                </p>
                <p className="mt-1">
                  JSON gateway endpoint: <code className="font-bold">{settings.environment.jsonPushPath}</code>
                </p>
                <p className="mt-1">
                  Environment serial-only fallback:{' '}
                  <span className="font-bold">
                    {settings.environment.admsSerialOnlyFallbackEnabled ? 'ENABLED' : 'DISABLED'}
                  </span>
                </p>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-charcoal-900">
                  Supported device models
                </h2>
                <p className="mt-0.5 text-[11px] font-medium text-warm-500">
                  Confirm the exact model, firmware build and Cloud Server/ADMS capability with the vendor before purchase.
                </p>
              </div>
              {canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Plus size={14} />}
                  onClick={() =>
                    setModels((prev) => [
                      ...prev,
                      {
                        key: `model-${Date.now()}`,
                        vendor: '',
                        model: '',
                        protocol: 'JSON push',
                        status: 'NEEDS_FIRMWARE',
                        notes: '',
                      },
                    ])
                  }
                >
                  Add model
                </Button>
              )}
            </div>

            <div className="mt-4 space-y-3">
              {models.map((item, index) => (
                <div
                  key={`${item.key}-${index}`}
                  className="rounded-xl border border-warm-200 bg-ivory-50/40 p-4"
                >
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                    <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                      Key
                      <Input
                        value={item.key}
                        disabled={!canEdit}
                        onChange={(event) => updateModel(index, { key: event.target.value })}
                      />
                    </label>
                    <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                      Vendor
                      <Input
                        value={item.vendor}
                        disabled={!canEdit}
                        onChange={(event) => updateModel(index, { vendor: event.target.value })}
                      />
                    </label>
                    <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                      Model(s)
                      <Input
                        value={item.model}
                        disabled={!canEdit}
                        onChange={(event) => updateModel(index, { model: event.target.value })}
                      />
                    </label>
                    <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                      Status
                      <Select
                        value={item.status}
                        disabled={!canEdit}
                        onChange={(event) => updateModel(index, { status: event.target.value })}
                        className="w-full rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold"
                      >
                        <option value="SUPPORTED">Supported</option>
                        <option value="BETA">Beta</option>
                        <option value="NEEDS_FIRMWARE">Needs firmware</option>
                        <option value="UNSUPPORTED">Unsupported</option>
                      </Select>
                    </label>
                  </div>
                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                      Protocol
                      <Input
                        value={item.protocol}
                        disabled={!canEdit}
                        onChange={(event) => updateModel(index, { protocol: event.target.value })}
                      />
                    </label>
                    <label className="space-y-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                      Notes
                      <Input
                        value={item.notes || ''}
                        disabled={!canEdit}
                        onChange={(event) => updateModel(index, { notes: event.target.value })}
                      />
                    </label>
                  </div>
                  {canEdit && (
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setModels((prev) => prev.filter((_, i) => i !== index))}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-danger-700 hover:underline"
                      >
                        <Trash2 size={13} /> Remove model
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-charcoal-900">
              Per-school attendance scheduling
            </h2>
            <p className="mt-0.5 text-[11px] font-medium text-warm-500">
              Opening, start, closing, deadline and late rules are set independently by each school.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full divide-y divide-warm-100 text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
                    <th className="px-2 py-2">School</th>
                    <th className="px-2 py-2">Timezone</th>
                    <th className="px-2 py-2">Start</th>
                    <th className="px-2 py-2">Deadline</th>
                    <th className="px-2 py-2">Auto absence</th>
                    <th className="px-2 py-2">Retention</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm-100">
                  {(settings?.schools || []).map((school) => (
                    <tr key={school.id}>
                      <td className="px-2 py-2 text-xs font-bold text-charcoal-900">
                        {school.name}
                      </td>
                      <td className="px-2 py-2 text-xs font-medium text-warm-600">
                        {school.timezone || '-'}
                      </td>
                      <td className="px-2 py-2 text-xs font-medium text-warm-600">
                        {school.attendanceStartTime || '-'}
                      </td>
                      <td className="px-2 py-2 text-xs font-medium text-warm-600">
                        {school.attendanceDeadlineTime || '-'}
                      </td>
                      <td className="px-2 py-2 text-xs font-medium text-warm-600">
                        {school.attendanceAutoAbsentEnabled ? 'Enabled' : 'Off'}
                      </td>
                      <td className="px-2 py-2 text-xs font-medium text-warm-600">
                        {school.biometricDataRetentionDays ?? 365} days
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <Modal
        isOpen={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.name ? `Device · ${detail.name}` : 'Device detail'}
        size="lg"
      >
        {detailLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm font-semibold text-warm-500">
            <Loader2 className="animate-spin" size={18} /> Loading device…
          </div>
        ) : detail?.id ? (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-xl border border-warm-200 bg-ivory-50 p-4 text-xs sm:grid-cols-2">
              <p>
                <span className="font-extrabold uppercase text-warm-400">School:</span>{' '}
                <span className="font-semibold text-charcoal-900">{detail.school?.name}</span>
              </p>
              <p>
                <span className="font-extrabold uppercase text-warm-400">Connectivity:</span>{' '}
                <span className="font-semibold text-charcoal-900">{detail.connectivity}</span>
              </p>
              <p>
                <span className="font-extrabold uppercase text-warm-400">Serial:</span>{' '}
                <span className="font-mono font-semibold text-charcoal-900">{detail.serialNumber}</span>
              </p>
              <p>
                <span className="font-extrabold uppercase text-warm-400">Model:</span>{' '}
                <span className="font-semibold text-charcoal-900">{detail.model || '-'}</span>
              </p>
              <p>
                <span className="font-extrabold uppercase text-warm-400">Token hint:</span>{' '}
                <span className="font-mono font-semibold text-charcoal-900">{detail.tokenHint}</span>
              </p>
              <p>
                <span className="font-extrabold uppercase text-warm-400">Last seen:</span>{' '}
                <span className="font-semibold text-charcoal-900">{fmt(detail.lastSeenAt)}</span>
              </p>
              {detail.lastError && (
                <p className="sm:col-span-2 text-danger-700">
                  <span className="font-extrabold uppercase">Last error:</span> {detail.lastError}
                </p>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-warm-500">
                Recent sync logs
              </h3>
              <div className="max-h-[220px] divide-y divide-warm-100 overflow-y-auto rounded-xl border border-warm-200">
                {(detail.syncLogs || []).map((log: any) => (
                  <div key={log.id} className="flex items-start justify-between gap-3 p-3 text-[11px]">
                    <div>
                      <p className="font-bold text-charcoal-900">
                        {log.event}{' '}
                        <span className="font-semibold text-warm-500">· {log.status}</span>
                      </p>
                      <p className="font-medium text-warm-500">{log.message || '-'}</p>
                    </div>
                    <span className="shrink-0 font-semibold text-warm-400">{fmt(log.createdAt)}</span>
                  </div>
                ))}
                {(detail.syncLogs || []).length === 0 && (
                  <p className="p-4 text-center text-xs font-semibold text-warm-400">
                    No sync logs yet.
                  </p>
                )}
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-warm-500">
                Recent device events
              </h3>
              <div className="max-h-[220px] divide-y divide-warm-100 overflow-y-auto rounded-xl border border-warm-200">
                {(detail.recentPunches || []).map((punch: any) => (
                  <div key={punch.id} className="flex items-start justify-between gap-3 p-3 text-[11px]">
                    <div>
                      <p className="font-bold text-charcoal-900">
                        Device user {punch.deviceUserId} · {punch.status}
                      </p>
                      <p className="font-medium text-warm-500">
                        {punch.student
                          ? `${punch.student.firstName} ${punch.student.lastName} (${punch.student.studentNumber})`
                          : punch.lastError || punch.error || 'Not mapped'}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold text-warm-400">{fmt(punch.punchedAt)}</span>
                  </div>
                ))}
                {(detail.recentPunches || []).length === 0 && (
                  <p className="p-4 text-center text-xs font-semibold text-warm-400">
                    No device events yet.
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function StatTile({
  label,
  value,
  tone = 'text-charcoal-900',
}: {
  label: string;
  value?: number;
  tone?: string;
}) {
  return (
    <div className="rounded-2xl border border-warm-200 bg-card p-4 shadow-xs">
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-400">{label}</p>
      <p className={`mt-1 text-2xl font-black ${tone}`}>{value ?? '-'}</p>
    </div>
  );
}
