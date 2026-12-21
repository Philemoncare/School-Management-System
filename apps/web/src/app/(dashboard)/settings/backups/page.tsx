'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, apiFetchBlob } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import {
  SettingsError,
  SettingsLoading,
  SettingsNotice,
  SettingsPageHeader,
  SettingsSection,
  useSettingsAccess,
} from '@/components/settings/settings-ui';
import {
  CheckCircle2,
  Clock3,
  DatabaseBackup,
  Download,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

type StageEntry = {
  stage: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  startedAt?: string;
  completedAt?: string;
  detail?: string;
};

type Backup = {
  id: string;
  schoolId: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  currentStage: string;
  filename?: string | null;
  stageLog: StageEntry[];
  counts?: Record<string, number>;
  sizeBytes?: number | null;
  checksumSha256?: string | null;
  errorMessage?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
};

function formatDate(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString();
}

function formatBytes(bytes?: number | null) {
  if (!bytes) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const STATUS_STYLES: Record<string, string> = {
  PENDING: 'border-amber-200 bg-amber-50 text-amber-700',
  RUNNING: 'border-sky-200 bg-sky-50 text-sky-700',
  COMPLETED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  FAILED: 'border-rose-200 bg-rose-50 text-rose-700',
};

const STAGE_LABELS: Record<string, string> = {
  QUEUED: 'Queued',
  COLLECTING: 'Collecting school records',
  SERIALIZING: 'Serialising dataset',
  COMPRESSING: 'Compressing archive',
  CHECKSUM: 'Computing checksum',
  STORING: 'Writing archive',
  VERIFYING: 'Verifying archive',
  COMPLETED: 'Completed',
};

export default function BackupsPage() {
  const { canManage } = useSettingsAccess(['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL']);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = (await apiFetch('/school-backups')) as Backup[] | null;
      setBackups(Array.isArray(data) ? data : []);
      setError('');
    } catch (err: any) {
      if (!silent) setError(err?.message || 'Unable to load school backups.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canManage) void load();
  }, [canManage, load]);

  const hasActive = useMemo(
    () => backups.some((backup) => backup.status === 'PENDING' || backup.status === 'RUNNING'),
    [backups],
  );

  useEffect(() => {
    if (!canManage || !hasActive) return;
    timerRef.current = setTimeout(() => {
      void load(true);
    }, 2500);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [backups, canManage, hasActive, load]);

  const startBackup = async () => {
    setStarting(true);
    setNotice(null);
    try {
      const created = (await apiFetch('/school-backups', { method: 'POST' })) as Backup;
      setBackups((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      setNotice({
        kind: 'success',
        message: 'Backup queued. The staged pipeline is running now - progress updates automatically.',
      });
    } catch (err: any) {
      setNotice({ kind: 'error', message: err?.message || 'Unable to start a backup.' });
    } finally {
      setStarting(false);
    }
  };

  const download = async (backup: Backup) => {
    setDownloading(backup.id);
    setNotice(null);
    try {
      const { blob, filename } = await apiFetchBlob(`/school-backups/${backup.id}/download`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename || backup.filename || 'school-backup.json.gz';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err: any) {
      setNotice({ kind: 'error', message: err?.message || 'Unable to download this backup.' });
    } finally {
      setDownloading(null);
    }
  };

  if (!canManage) {
    return (
      <div className="p-6">
        <SettingsError
          title="Backups are restricted"
          message="Only school administrators and principals can create or download full school backups."
        />
      </div>
    );
  }

  if (loading && backups.length === 0) {
    return <SettingsLoading label="Loading backups…" />;
  }

  if (error) {
    return <SettingsError message={error} onRetry={() => void load()} />;
  }

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        title="Data & Backups"
        description="Full, verified snapshots of every school-scoped operation - kept for audits, migrations and future requests."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={starting}>
              <RefreshCw className="w-4 h-4 mr-2" />
              Refresh
            </Button>
            <Button onClick={() => void startBackup()} disabled={starting || hasActive}>
              {starting ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Play className="w-4 h-4 mr-2" />
              )}
              {hasActive ? 'Backup in progress' : 'Create full backup'}
            </Button>
          </>
        }
      />

      {notice && <SettingsNotice kind={notice.kind} message={notice.message} />}

      <SettingsSection
        title="How backups are protected"
        description="Every backup runs the same eight-stage pipeline and is checked before it is offered for download."
        icon={ShieldCheck}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-warm-200 p-3">
            <p className="text-sm font-semibold text-charcoal-900">Complete school scope</p>
            <p className="text-xs text-warm-500 mt-1">
              All school-owned tables are discovered from the database schema, including users (without credentials),
              guardians, results, attendance, finance, settings history and audit records.
            </p>
          </div>
          <div className="rounded-lg border border-warm-200 p-3">
            <p className="text-sm font-semibold text-charcoal-900">Secrets redacted</p>
            <p className="text-xs text-warm-500 mt-1">
              Passwords, API keys, session tokens, OTPs and other sensitive fields are automatically replaced before
              the archive is written.
            </p>
          </div>
          <div className="rounded-lg border border-warm-200 p-3">
            <p className="text-sm font-semibold text-charcoal-900">Verified archive</p>
            <p className="text-xs text-warm-500 mt-1">
              The compressed archive is re-read, decompressed and checked against its SHA-256 checksum. A failed check
              marks the backup as failed - it is never reported as successful.
            </p>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Backup history"
        description={
          hasActive
            ? 'A backup is running. Stage progress refreshes automatically.'
            : 'Downloadable archives remain listed here for future audits and restores.'
        }
        icon={DatabaseBackup}
      >
        {backups.length === 0 ? (
          <div className="rounded-lg border border-dashed border-warm-300 p-8 text-center">
            <DatabaseBackup className="w-10 h-10 mx-auto text-warm-400" />
            <p className="mt-3 text-sm font-semibold text-charcoal-900">No backups yet</p>
            <p className="text-xs text-warm-500 mt-1">
              Create the first full school backup to preserve all records for future requests.
            </p>
            <Button className="mt-4" onClick={() => void startBackup()} disabled={starting}>
              <Play className="w-4 h-4 mr-2" />
              Create full backup
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {backups.map((backup) => {
              const stages: StageEntry[] = backup.stageLog?.length
                ? backup.stageLog
                : Object.keys(STAGE_LABELS).map((stage) => ({ stage, status: 'PENDING' as const }));
              const completedStages = stages.filter((stage) => stage.status === 'COMPLETED').length;
              const progress = Math.round((completedStages / Math.max(stages.length, 1)) * 100);
              const datasets = Object.values(backup.counts || {}).reduce((sum, value) => sum + Number(value || 0), 0);
              return (
                <div key={backup.id} className="rounded-xl border border-warm-200 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div>
                      <div className="flex items-center flex-wrap gap-2">
                        <span className="text-sm font-semibold text-charcoal-900">
                          Backup · {formatDate(backup.createdAt)}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            STATUS_STYLES[backup.status] || STATUS_STYLES.PENDING
                          }`}
                        >
                          {backup.status === 'RUNNING' && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
                          {backup.status}
                        </span>
                        {backup.status === 'RUNNING' && (
                          <span className="text-[10px] font-semibold text-warm-500">
                            {STAGE_LABELS[backup.currentStage] || backup.currentStage}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-warm-500 mt-1">
                        Started {formatDate(backup.startedAt || backup.createdAt)} · Completed{' '}
                        {formatDate(backup.completedAt)}
                        {backup.sizeBytes ? ` · ${formatBytes(backup.sizeBytes)}` : ''}
                        {datasets ? ` · ${datasets.toLocaleString()} records` : ''}
                      </p>
                      {backup.filename && (
                        <p className="text-[11px] text-warm-500 mt-0.5 font-mono break-all">{backup.filename}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {backup.status === 'COMPLETED' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void download(backup)}
                          disabled={downloading === backup.id}
                        >
                          {downloading === backup.id ? (
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          ) : (
                            <Download className="w-4 h-4 mr-2" />
                          )}
                          Download
                        </Button>
                      )}
                    </div>
                  </div>

                  {backup.status !== 'FAILED' && (
                    <div>
                      <div className="h-1.5 w-full rounded-full bg-warm-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            backup.status === 'COMPLETED' ? 'bg-emerald-500' : 'bg-forest-600'
                          }`}
                          style={{ width: `${backup.status === 'COMPLETED' ? 100 : progress}%` }}
                        />
                      </div>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        {stages.map((stage) => {
                          const Icon =
                            stage.status === 'COMPLETED'
                              ? CheckCircle2
                              : stage.status === 'FAILED'
                                ? XCircle
                                : stage.status === 'RUNNING'
                                  ? Loader2
                                  : Clock3;
                          const tone =
                            stage.status === 'COMPLETED'
                              ? 'text-emerald-600 border-emerald-200 bg-emerald-50'
                              : stage.status === 'FAILED'
                                ? 'text-rose-600 border-rose-200 bg-rose-50'
                                : stage.status === 'RUNNING'
                                  ? 'text-sky-600 border-sky-200 bg-sky-50'
                                  : 'text-warm-400 border-warm-200 bg-warm-50';
                          return (
                            <div
                              key={stage.stage}
                              className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 ${tone}`}
                              title={stage.detail || undefined}
                            >
                              <Icon
                                className={`w-4 h-4 mt-0.5 shrink-0 ${
                                  stage.status === 'RUNNING' ? 'animate-spin' : ''
                                }`}
                              />
                              <div className="min-w-0">
                                <p className="text-[11px] font-semibold text-charcoal-900">
                                  {STAGE_LABELS[stage.stage] || stage.stage}
                                </p>
                                <p className="text-[10px] text-warm-500 truncate">
                                  {stage.status}
                                  {stage.detail ? ` · ${stage.detail}` : ''}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {backup.errorMessage && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                      <span className="font-semibold">Backup failed:</span> {backup.errorMessage}
                    </div>
                  )}

                  {backup.checksumSha256 && (
                    <p className="text-[10px] text-warm-500 font-mono break-all">
                      SHA-256: {backup.checksumSha256}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SettingsSection>
    </div>
  );
}
