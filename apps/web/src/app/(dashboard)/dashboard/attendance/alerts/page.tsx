'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  Clock,
  Loader2,
  RefreshCw,
  UserX,
} from 'lucide-react';

export default function AttendanceAlertsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManageDevices = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'].includes(role),
  );

  const [report, setReport] = useState<any>(null);
  const [unmatched, setUnmatched] = useState<any[]>([]);
  const [syncErrors, setSyncErrors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  async function load(showSpinner = true) {
    if (showSpinner) setLoading(true);
    else setRefreshing(true);
    setError('');
    try {
      const [reportData, punchData, logData] = await Promise.all([
        apiFetch('/attendance/reports/summary?period=daily'),
        canManageDevices
          ? apiFetch('/attendance/biometric/punches?status=UNMATCHED&take=50').catch(() => [])
          : Promise.resolve([]),
        canManageDevices
          ? apiFetch('/attendance/biometric/sync-logs?status=FAILED&take=20').catch(() => [])
          : Promise.resolve([]),
      ]);
      setReport(reportData);
      setUnmatched(Array.isArray(punchData) ? punchData : []);
      setSyncErrors(Array.isArray(logData) ? logData : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load attendance alerts.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notClockedIn = report?.notClockedIn?.items || [];

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            href="/dashboard/attendance"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-warm-600 hover:text-charcoal-900"
          >
            <ArrowLeft size={14} /> Attendance
          </Link>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-3">
            <BellRing className="text-forest-700" size={26} /> Attendance Alerts
          </h1>
          <p className="mt-1 text-sm font-medium text-warm-500">
            Students not clocked in, unmatched fingerprint events and device sync failures.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => load(false)}
          disabled={loading || refreshing}
          leftIcon={<RefreshCw size={14} className={refreshing ? 'animate-spin' : undefined} />}
        >
          Refresh
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-danger-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <p className="text-sm font-semibold">{error}</p>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm font-semibold text-warm-500">
          <Loader2 className="animate-spin text-forest-700" size={20} /> Loading alerts…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <div className="rounded-2xl border border-warning-200/70 bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-black text-charcoal-900">
                <UserX size={16} className="text-warning-700" /> Not clocked in / present
              </h2>
              <span className="rounded-full bg-warning-50 px-2.5 py-0.5 text-[10px] font-extrabold text-warning-700">
                {report?.notClockedIn?.count ?? 0}
              </span>
            </div>
            <p className="mt-1 text-[11px] font-medium text-warm-500">
              Target date {report?.notClockedIn?.date}
            </p>
            <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
              {notClockedIn.map((item: any) => (
                <div
                  key={item.studentId}
                  className="rounded-xl border border-warm-200 bg-ivory-50/60 px-3 py-2 text-xs"
                >
                  <p className="font-bold text-charcoal-900">
                    {item.student.firstName} {item.student.lastName}
                  </p>
                  <p className="text-[10px] font-medium text-warm-500">
                    {item.student.studentNumber} · {item.className}
                    {item.sectionName ? ` / ${item.sectionName}` : ''}
                  </p>
                </div>
              ))}
              {notClockedIn.length === 0 && (
                <p className="py-6 text-center text-xs font-semibold text-warm-500">
                  No outstanding students for this day.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-black text-charcoal-900">
                <Clock size={16} className="text-terracotta-700" /> Unmatched device events
              </h2>
              <span className="rounded-full bg-terracotta-50 px-2.5 py-0.5 text-[10px] font-extrabold text-terracotta-700">
                {unmatched.length}
              </span>
            </div>
            <p className="mt-1 text-[11px] font-medium text-warm-500">
              Map the device PIN to a student, then retry from Fingerprint Devices.
            </p>
            <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
              {unmatched.map((punch) => (
                <div key={punch.id} className="rounded-xl border border-warm-200 px-3 py-2 text-xs">
                  <p className="font-bold text-charcoal-900">
                    Device ID {punch.deviceUserId} · {punch.device?.name || 'Unknown device'}
                  </p>
                  <p className="text-[10px] font-medium text-warm-500">
                    {new Date(punch.punchedAt).toLocaleString()} · {punch.message || punch.status}
                  </p>
                </div>
              ))}
              {unmatched.length === 0 && (
                <p className="py-6 text-center text-xs font-semibold text-warm-500">
                  {canManageDevices
                    ? 'No unmatched fingerprint events.'
                    : 'Only administrators can view fingerprint alerts.'}
                </p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-danger-200/70 bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-black text-charcoal-900">
                <AlertCircle size={16} className="text-danger-600" /> Device sync failures
              </h2>
              <span className="rounded-full bg-danger-50 px-2.5 py-0.5 text-[10px] font-extrabold text-danger-700">
                {syncErrors.length}
              </span>
            </div>
            <p className="mt-1 text-[11px] font-medium text-warm-500">
              Failed batches, rejected device requests and partial syncs.
            </p>
            <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
              {syncErrors.map((log) => (
                <div key={log.id} className="rounded-xl border border-warm-200 px-3 py-2 text-xs">
                  <p className="font-bold text-charcoal-900">
                    {log.event} · {log.device?.name || 'Unknown device'}
                  </p>
                  <p className="text-[10px] font-medium text-warm-500">
                    {new Date(log.createdAt).toLocaleString()} · {log.message || log.status}
                  </p>
                </div>
              ))}
              {syncErrors.length === 0 && (
                <p className="py-6 text-center text-xs font-semibold text-warm-500">
                  {canManageDevices
                    ? 'No failed device sync batches.'
                    : 'Only administrators can view device sync logs.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
