'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  HardDriveDownload,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles, isPlatformSuperAdmin } from '@/lib/auth/roles';

const STATUS_TONES: Record<string, string> = {
  PENDING: 'border-warning-200 bg-warning-50 text-warning-700',
  RUNNING: 'border-warning-200 bg-warning-50 text-warning-700',
  COMPLETED: 'border-success-200 bg-success-50 text-success-700',
  FAILED: 'border-danger-200 bg-danger-50 text-danger-700',
};

const VERIFY_TONES: Record<string, string> = {
  PENDING: 'border-warm-200 bg-warm-50 text-warm-600',
  VERIFIED: 'border-success-200 bg-success-50 text-success-700',
  FAILED: 'border-danger-200 bg-danger-50 text-danger-700',
};

function formatBytes(value: unknown): string {
  if (value === null || value === undefined) return '-';
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function SuperAdminBackupsPage() {
  const { user, activeSchoolId } = useAuth();
  const canManage = isPlatformSuperAdmin(collectUserRoles(user, activeSchoolId));
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const result = await apiFetch('/super-admin/backups');
      setItems(Array.isArray(result?.items) ? result.items : []);
    } catch (err: any) {
      setError(err.message || 'Unable to load platform backups');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function startBackup() {
    if (
      !(await confirmAction({
        title: 'Start a platform backup?',
        description:
          'This creates a full PostgreSQL database dump on the API server and may take time on large datasets.',
        confirmLabel: 'Start backup',
      }))
    ) {
      return;
    }
    setBusy('create');
    setError('');
    try {
      const created = await apiFetch('/super-admin/backups', { method: 'POST' });
      showFeedback(
        'SUCCESS',
        `Backup ${created.filename || ''} was queued. Completion is only reported after the database dump finishes.`,
        { title: 'Backup started' },
      );
      await load(true);
    } catch (err: any) {
      setError(err.message || 'Unable to start a backup');
    } finally {
      setBusy('');
    }
  }

  async function verifyBackup(backup: any) {
    if (
      !(await confirmAction({
        title: 'Verify backup archive?',
        description: `Verify the archive listing for backup ${backup.filename}? This checks readability only and does not restore data.`,
        confirmLabel: 'Verify backup',
      }))
    ) {
      return;
    }
    setBusy(`verify-${backup.id}`);
    setError('');
    try {
      const result = await apiFetch(`/super-admin/backups/${backup.id}/verify`, {
        method: 'POST',
      });
      showFeedback(
        result?.verificationStatus === 'VERIFIED' ? 'SUCCESS' : 'ERROR',
        result?.verificationMessage ||
          `Verification finished with status ${result?.verificationStatus || 'UNKNOWN'}.`,
        { title: 'Backup verification' },
      );
      await load(true);
    } catch (err: any) {
      setError(err.message || 'Unable to verify this backup');
      await load(true);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <DatabaseBackup className="h-4 w-4 text-forest-700" />
            <span className="rounded-full border border-forest-200 bg-forest-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-forest-800">
              Platform Data Protection
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Platform Backups
          </h1>
          <p className="mt-1 text-sm text-warm-500">
            Database dump history and archive verification for the platform. School-level
            backups are managed from each school&apos;s own backup page.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => load()}
            disabled={loading}
            className="gap-2"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} /> Refresh
          </Button>
          {canManage && (
            <Button size="sm" onClick={startBackup} isLoading={busy === 'create'} className="gap-2">
              <HardDriveDownload size={14} /> Start backup
            </Button>
          )}
        </div>
      </div>

      {!canManage && (
        <div className="rounded-xl border border-warm-200 bg-warm-50 p-3 text-xs font-semibold text-warm-700">
          Read-only view. Only Platform Super Admins can start or verify platform backups.
        </div>
      )}

      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-semibold text-amber-900">
        <div className="flex items-start gap-3">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <div className="space-y-1">
            <p>
              Platform backup archives are stored on the API server backup directory and are
              not encrypted by this module. Restrict server and directory access accordingly.
            </p>
            <p className="font-normal">
              Verification only checks that <code>pg_restore --list</code> can read the archive.
              It does not prove a restore will succeed. There is no restore or download control
              in this portal, and no backup is reported as successful unless the server records
              it as completed.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700">
          <XCircle size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <Button size="xs" variant="outline" onClick={() => load()}>
            Retry
          </Button>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-warm-200">
            <thead className="bg-ivory-50">
              <tr>
                {[
                  'Filename',
                  'Database',
                  'Status',
                  'Size',
                  'Started',
                  'Completed',
                  'Created by',
                  'Verification',
                  '',
                ].map((label) => (
                  <th
                    key={label || 'actions'}
                    className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-warm-500"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-100">
              {loading && (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-xs font-semibold text-warm-500">
                    <Loader2 className="mx-auto mb-2 animate-spin text-forest-700" size={20} />
                    Loading backup history...
                  </td>
                </tr>
              )}
              {!loading && items.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-xs font-semibold text-warm-500">
                    No platform backups recorded yet.
                  </td>
                </tr>
              )}
              {!loading &&
                items.map((backup: any) => {
                  const statusTone = STATUS_TONES[backup.status] || 'border-warm-200 bg-warm-50 text-warm-600';
                  const verifyTone =
                    VERIFY_TONES[backup.verificationStatus] || 'border-warm-200 bg-warm-50 text-warm-600';
                  const creator = backup.createdBy;
                  return (
                    <tr key={backup.id} className="hover:bg-ivory-50/60">
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] font-bold text-charcoal-900 break-all">
                          {backup.filename}
                        </p>
                        <p className="text-[10px] font-semibold uppercase text-warm-400">
                          {backup.format || 'custom'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-warm-600">
                        {backup.databaseName || '-'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusTone}`}
                        >
                          {backup.status}
                        </span>
                        {backup.errorMessage && (
                          <p className="mt-1 max-w-[240px] truncate text-[10px] font-semibold text-danger-700">
                            {backup.errorMessage}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-charcoal-900">
                        {formatBytes(backup.sizeBytes)}
                      </td>
                      <td className="px-4 py-3 text-[11px] font-semibold text-warm-600">
                        {backup.startedAt ? new Date(backup.startedAt).toLocaleString() : '-'}
                      </td>
                      <td className="px-4 py-3 text-[11px] font-semibold text-warm-600">
                        {backup.completedAt ? new Date(backup.completedAt).toLocaleString() : '-'}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-warm-600">
                        {creator
                          ? `${creator.firstName || ''} ${creator.lastName || ''}`.trim() ||
                            creator.email
                          : '-'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${verifyTone}`}
                        >
                          {backup.verificationStatus === 'VERIFIED' && <ShieldCheck size={11} />}
                          {backup.verificationStatus === 'FAILED' && <XCircle size={11} />}
                          {backup.verificationStatus === 'PENDING' && <AlertTriangle size={11} />}
                          {backup.verificationStatus || 'PENDING'}
                        </span>
                        {backup.verifiedAt && (
                          <p className="mt-1 text-[10px] text-warm-400">
                            {new Date(backup.verifiedAt).toLocaleString()}
                          </p>
                        )}
                        {backup.verificationMessage && (
                          <p className="mt-1 max-w-[220px] text-[10px] font-medium text-warm-500">
                            {backup.verificationMessage}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canManage && backup.status === 'COMPLETED' ? (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => verifyBackup(backup)}
                            isLoading={busy === `verify-${backup.id}`}
                            leftIcon={<CheckCircle2 size={12} />}
                          >
                            Verify
                          </Button>
                        ) : (
                          <span className="text-[10px] font-semibold uppercase text-warm-400">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-warm-200 px-4 py-3 text-xs font-semibold text-warm-500">
          Showing {items.length} backup{items.length === 1 ? '' : 's'} (most recent 100). Use{' '}
          <Link href="/super-admin/monitoring" className="font-bold text-forest-700 hover:underline">
            System Health
          </Link>{' '}
          to review API and database availability.
        </div>
      </div>
    </div>
  );
}
