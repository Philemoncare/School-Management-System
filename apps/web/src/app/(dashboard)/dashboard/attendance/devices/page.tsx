'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { EmptyState } from '@/components/ui/empty-state';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  Fingerprint,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';

interface DeviceRow {
  id: string;
  name: string;
  serialNumber: string;
  model?: string | null;
  vendor?: string | null;
  location?: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  admsEnabled: boolean;
  lateAfterMinutes?: number | null;
  lastSeenAt?: string | null;
  lastPunchAt?: string | null;
  lastSyncAt?: string | null;
  lastSyncStatus?: string | null;
  lastError?: string | null;
  lastErrorAt?: string | null;
  connectivity?: 'ONLINE' | 'OFFLINE' | 'SYNCHRONIZING' | 'DISABLED';
  todayFailed?: number;
  todayUnmatched?: number;
  apiToken?: string;
  tokenHint?: string;
  enrollmentCount: number;
  todayPunches: number;
  online: boolean;
  notes?: string | null;
}

interface Overview {
  date: string;
  timezone: string;
  attendanceStartTime: string;
  lateGraceMinutes: number;
  devices: { total: number; active: number; online: number };
  enrollments: number;
  todayPunches: number;
  todayBiometricRecords: number;
  unmatchedPunches: number;
  failedPunches?: number;
  syncErrors?: number;
  lastPunchAt?: string | null;
}

interface EnrollmentRow {
  id: string;
  deviceUserId: string;
  fingerprintCount: number;
  status: string;
  consentConfirmedAt?: string | null;
  consentConfirmedBy?: string | null;
  consentReference?: string | null;
  retentionUntil?: string | null;
  student: {
    id: string;
    firstName: string;
    lastName: string;
    studentNumber: string;
    photoUrl?: string | null;
    status?: string;
  };
}

interface PunchRow {
  id: string;
  deviceUserId: string;
  punchedAt: string;
  status: string;
  message?: string | null;
  device?: { name: string; location?: string | null } | null;
  student?: {
    id: string;
    firstName: string;
    lastName: string;
    studentNumber: string;
    photoUrl?: string | null;
  } | null;
}

interface SyncLogRow {
  id: string;
  event: string;
  status: string;
  transport?: string | null;
  received: number;
  processed: number;
  unmatched: number;
  ignored: number;
  duplicates: number;
  failed: number;
  message?: string | null;
  ipAddress?: string | null;
  createdAt: string;
  device?: { name: string; serialNumber?: string } | null;
}

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  studentNumber: string;
  photoUrl?: string | null;
}

const EMPTY_FORM = {
  name: '',
  serialNumber: '',
  model: '',
  location: '',
  notes: '',
  lateAfterMinutes: '',
  admsEnabled: true,
  status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
};

const PUNCH_STYLES: Record<string, string> = {
  PROCESSED: 'bg-success-50 text-success-700 border-success-200',
  UNMATCHED: 'bg-warning-50 text-warning-700 border-warning-200',
  IGNORED: 'bg-warm-100 text-warm-600 border-warm-200',
  FAILED: 'bg-danger-50 text-danger-700 border-danger-200',
};

export default function FingerprintAttendancePage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'SUPER_ADMIN'].includes(role),
  );

  const [overview, setOverview] = useState<Overview | null>(null);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [punches, setPunches] = useState<PunchRow[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyDeviceId, setBusyDeviceId] = useState('');
  const [finalizing, setFinalizing] = useState(false);

  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<DeviceRow | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);

  const [tokenDevice, setTokenDevice] = useState<DeviceRow | null>(null);

  const [enrollDevice, setEnrollDevice] = useState<DeviceRow | null>(null);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [enrollLoading, setEnrollLoading] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentResults, setStudentResults] = useState<StudentOption[]>([]);
  const [studentSearching, setStudentSearching] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<StudentOption | null>(null);
  const [deviceUserId, setDeviceUserId] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [consentReference, setConsentReference] = useState('');
  const [consentConfirmedBy, setConsentConfirmedBy] = useState('');
  const [retryingPunchId, setRetryingPunchId] = useState('');
  const [retryingAll, setRetryingAll] = useState(false);
  const [purging, setPurging] = useState(false);

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    else setRefreshing(true);
    setError('');
    try {
      const [overviewData, deviceData, punchData, logData] = await Promise.all([
        apiFetch('/attendance/biometric/overview'),
        apiFetch('/attendance/biometric/devices'),
        apiFetch('/attendance/biometric/punches?take=25'),
        apiFetch('/attendance/biometric/sync-logs?take=20').catch(() => []),
      ]);
      setOverview(overviewData);
      setDevices(Array.isArray(deviceData) ? deviceData : []);
      setPunches(Array.isArray(punchData) ? punchData : []);
      setSyncLogs(Array.isArray(logData) ? logData : []);
    } catch (err: any) {
      setError(err?.message || 'Could not load fingerprint attendance data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (canManage) load();
  }, [canManage, load]);

  useEffect(() => {
    if (!enrollDevice) return;
    const timeout = setTimeout(async () => {
      const query = studentSearch.trim();
      if (query.length < 2) {
        setStudentResults([]);
        return;
      }
      setStudentSearching(true);
      try {
        const data = await apiFetch(`/students?search=${encodeURIComponent(query)}&limit=8`);
        setStudentResults(Array.isArray(data?.items) ? data.items : []);
      } catch {
        setStudentResults([]);
      } finally {
        setStudentSearching(false);
      }
    }, 300);
    return () => clearTimeout(timeout);
  }, [studentSearch, enrollDevice]);

  const loadEnrollments = useCallback(async (deviceId: string) => {
    setEnrollLoading(true);
    try {
      const data = await apiFetch(`/attendance/biometric/devices/${deviceId}/enrollments`);
      setEnrollments(Array.isArray(data) ? data : []);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not load enrolled students.');
    } finally {
      setEnrollLoading(false);
    }
  }, []);

  function openCreate() {
    setEditingDevice(null);
    setForm({ ...EMPTY_FORM });
    setDeviceModalOpen(true);
  }

  function openEdit(device: DeviceRow) {
    setEditingDevice(device);
    setForm({
      name: device.name,
      serialNumber: device.serialNumber,
      model: device.model || '',
      location: device.location || '',
      notes: device.notes || '',
      lateAfterMinutes:
        device.lateAfterMinutes === null || device.lateAfterMinutes === undefined
          ? ''
          : String(device.lateAfterMinutes),
      admsEnabled: device.admsEnabled,
      status: device.status,
    });
    setDeviceModalOpen(true);
  }

  async function saveDevice(event: FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) {
      showFeedback('ERROR', 'Give the device a name, e.g. “Main Gate”.');
      return;
    }
    if (!editingDevice && !form.serialNumber.trim()) {
      showFeedback('ERROR', 'Enter the serial number printed on the device.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        model: form.model.trim() || undefined,
        location: form.location.trim() || undefined,
        notes: form.notes.trim() || undefined,
        admsEnabled: form.admsEnabled,
        ...(form.lateAfterMinutes === ''
          ? editingDevice
            ? { lateAfterMinutes: null }
            : {}
          : { lateAfterMinutes: Number(form.lateAfterMinutes) }),
        ...(editingDevice ? { status: form.status } : { serialNumber: form.serialNumber.trim() }),
      };

      const saved = await apiFetch(
        editingDevice
          ? `/attendance/biometric/devices/${editingDevice.id}`
          : '/attendance/biometric/devices',
        {
          method: editingDevice ? 'PATCH' : 'POST',
          body: JSON.stringify(payload),
        },
      );

      setDeviceModalOpen(false);
      showFeedback(
        'SUCCESS',
        editingDevice ? 'Device updated.' : 'Device registered. Copy its token below.',
      );
      if (!editingDevice) setTokenDevice(saved);
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not save the device.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleDevice(device: DeviceRow) {
    setBusyDeviceId(device.id);
    try {
      await apiFetch(`/attendance/biometric/devices/${device.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: device.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
      });
      showFeedback('SUCCESS', `Device ${device.status === 'ACTIVE' ? 'paused' : 'enabled'}.`);
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not update the device.');
    } finally {
      setBusyDeviceId('');
    }
  }

  async function rotateToken(device: DeviceRow) {
    if (
      !(await confirmAction({
        title: 'Rotate device token?',
        description:
          'Any middleware using the old token will stop working until it is updated.',
        confirmLabel: 'Rotate token',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setBusyDeviceId(device.id);
    try {
      const updated = await apiFetch(`/attendance/biometric/devices/${device.id}/rotate-token`, {
        method: 'POST',
      });
      setTokenDevice(updated);
      showFeedback('SUCCESS', 'New device token generated.');
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not rotate the token.');
    } finally {
      setBusyDeviceId('');
    }
  }

  async function deleteDevice(device: DeviceRow) {
    if (
      !(await confirmAction({
        title: `Remove “${device.name}”?`,
        description:
          'Its fingerprint mappings and punch log will be deleted. Attendance records stay intact.',
        confirmLabel: 'Remove device',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setBusyDeviceId(device.id);
    try {
      await apiFetch(`/attendance/biometric/devices/${device.id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Device removed.');
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not remove the device.');
    } finally {
      setBusyDeviceId('');
    }
  }

  function openEnrollments(device: DeviceRow) {
    setEnrollDevice(device);
    setEnrollments([]);
    setStudentSearch('');
    setStudentResults([]);
    setSelectedStudent(null);
    setDeviceUserId('');
    setConsentConfirmed(false);
    setConsentReference('');
    setConsentConfirmedBy('');
    loadEnrollments(device.id);
  }

  async function addEnrollment() {
    if (!enrollDevice || !selectedStudent) {
      showFeedback('ERROR', 'Search for and select a student first.');
      return;
    }
    if (!consentConfirmed) {
      showFeedback('ERROR', 'Confirm guardian or student consent before enrolling.');
      return;
    }
    setEnrolling(true);
    try {
      await apiFetch(`/attendance/biometric/devices/${enrollDevice.id}/enrollments`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedStudent.id,
          deviceUserId: deviceUserId.trim() || undefined,
          consentConfirmed,
          consentReference: consentReference.trim() || undefined,
          consentConfirmedBy: consentConfirmedBy.trim() || undefined,
        }),
      });
      showFeedback(
        'SUCCESS',
        `${selectedStudent.firstName} ${selectedStudent.lastName} can now clock in on this device.`,
      );
      setSelectedStudent(null);
      setDeviceUserId('');
      setConsentConfirmed(false);
      setConsentReference('');
      setConsentConfirmedBy('');
      setStudentSearch('');
      setStudentResults([]);
      await loadEnrollments(enrollDevice.id);
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not enroll this student.');
    } finally {
      setEnrolling(false);
    }
  }

  async function removeEnrollment(enrollment: EnrollmentRow) {
    if (
      !(await confirmAction({
        title: `Remove ${enrollment.student.firstName} ${enrollment.student.lastName} from this device?`,
        description: 'The student will need to be enrolled again to use this device.',
        confirmLabel: 'Remove student',
        variant: 'danger',
      }))
    ) {
      return;
    }
    try {
      await apiFetch(`/attendance/biometric/enrollments/${enrollment.id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Student removed from the device.');
      if (enrollDevice) await loadEnrollments(enrollDevice.id);
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not remove the student.');
    }
  }

  async function finalizeDay() {
    if (
      !(await confirmAction({
        title: 'Finalize today’s attendance?',
        description:
          'Mark every enrolled student without a record today as absent? Manual and fingerprint records are left untouched.',
        confirmLabel: 'Mark absentees',
      }))
    ) {
      return;
    }
    setFinalizing(true);
    try {
      const result = await apiFetch('/attendance/biometric/finalize-day', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      showFeedback(
        'SUCCESS',
        `${result.absentCreated} absent record${result.absentCreated === 1 ? '' : 's'} created for ${result.date}. ${result.alreadyRecorded} students already had a record.`,
      );
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not finalize the day.');
    } finally {
      setFinalizing(false);
    }
  }

  async function retryPunch(punch: PunchRow) {
    setRetryingPunchId(punch.id);
    try {
      const result = await apiFetch(`/attendance/biometric/punches/${punch.id}/retry`, {
        method: 'POST',
      });
      showFeedback(
        result.status === 'PROCESSED' ? 'SUCCESS' : 'INFO',
        result.message || `Event re-processed: ${result.status}`,
      );
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not retry this event.');
    } finally {
      setRetryingPunchId('');
    }
  }

  async function retryAllFailed() {
    setRetryingAll(true);
    try {
      const result = await apiFetch('/attendance/biometric/punches/retry-failed', {
        method: 'POST',
      });
      showFeedback(
        'SUCCESS',
        `Retried ${result.attempted} event${result.attempted === 1 ? '' : 's'}: ${result.processed} processed, ${result.unmatched} unmatched, ${result.failed} failed.`,
      );
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not retry failed events.');
    } finally {
      setRetryingAll(false);
    }
  }

  async function purgeExpired() {
    if (
      !(await confirmAction({
        title: 'Purge expired biometric data?',
        description:
          'Delete fingerprint punches, sync logs and expired mappings older than the school retention window? Attendance register records are kept.',
        confirmLabel: 'Purge data',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setPurging(true);
    try {
      const result = await apiFetch('/attendance/biometric/retention/purge', { method: 'POST' });
      showFeedback(
        'SUCCESS',
        `Purged ${result.deletedPunches} punches, ${result.deletedSyncLogs} sync logs and ${result.deletedEnrollments} expired mappings older than ${result.retentionDays} days.`,
      );
      await load(false);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not purge expired biometric data.');
    } finally {
      setPurging(false);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      showFeedback('SUCCESS', `${label} copied.`);
    } catch {
      showFeedback('ERROR', 'Clipboard access was blocked. Select and copy the text manually.');
    }
  }

  if (!canManage) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<ShieldCheck size={28} />}
          title="Administrator access required"
          description="Only a school administrator or principal can register fingerprint devices and enroll students."
          actionButton={
            <Link href="/dashboard/attendance">
              <Button variant="outline">Back to attendance</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-school-domain';
  const punchUrl = `${origin}/api/v1/attendance/biometric/punch`;

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <Link
            href="/dashboard/attendance"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-warm-600 hover:text-charcoal-900"
          >
            <ArrowLeft size={14} /> Attendance
          </Link>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-3">
            <Fingerprint className="text-forest-700" size={30} /> Fingerprint Attendance
          </h1>
          <p className="mt-1 max-w-2xl text-sm font-medium text-warm-500">
            Manual roll call keeps working exactly as before. Register a ZKTeco-style terminal
            here when you want students to clock in automatically.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => load(false)}
            disabled={loading || refreshing}
            leftIcon={<RefreshCw size={14} className={refreshing ? 'animate-spin' : undefined} />}
          >
            Refresh
          </Button>
          <Button
            variant="outline"
            onClick={retryAllFailed}
            disabled={retryingAll}
            leftIcon={
              retryingAll ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <RefreshCw size={14} />
              )
            }
          >
            Retry Failed
          </Button>
          <Button
            variant="outline"
            onClick={purgeExpired}
            disabled={purging}
            leftIcon={
              purging ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />
            }
          >
            Purge Expired
          </Button>
          <Button
            variant="outline"
            onClick={finalizeDay}
            disabled={finalizing}
            leftIcon={
              finalizing ? <Loader2 size={14} className="animate-spin" /> : <Clock size={14} />
            }
          >
            Close Today
          </Button>
          <Button onClick={openCreate} leftIcon={<Plus size={16} />}>
            Add Device
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-danger-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <p className="text-sm font-semibold">{error}</p>
        </div>
      )}

      <div className="rounded-3xl border border-forest-200/70 bg-forest-50/60 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-700 text-white">
            <ScanLine size={22} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-black text-forest-900">
              Two methods, one attendance register
            </p>
            <p className="mt-1 text-xs font-medium leading-relaxed text-forest-800/80">
              When a student scans on a device, SchooMA updates the same daily record a teacher
              would mark manually — it never creates a second entry. A fingerprint scan also
              clears an automatic absence and records the clock-in time.
            </p>
            {overview && (
              <p className="mt-2 text-[11px] font-bold uppercase tracking-wider text-forest-700">
                School clock: {overview.attendanceStartTime} · late after{' '}
                {overview.lateGraceMinutes} min · {overview.timezone}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        <StatCard
          label="Devices online"
          value={overview ? `${overview.devices.online}/${overview.devices.total}` : '—'}
          hint="Seen in the last 15 min"
          icon={<Wifi size={18} />}
          tone="text-forest-700 bg-sage-100"
        />
        <StatCard
          label="Enrolled students"
          value={overview?.enrollments ?? '—'}
          hint="Fingerprint mapped"
          icon={<Users size={18} />}
          tone="text-forest-700 bg-sage-100"
        />
        <StatCard
          label="Punches today"
          value={overview?.todayPunches ?? '—'}
          hint="All devices"
          icon={<Fingerprint size={18} />}
          tone="text-charcoal-700 bg-warm-100"
        />
        <StatCard
          label="Biometric records"
          value={overview?.todayBiometricRecords ?? '—'}
          hint="Attendance rows"
          icon={<CheckCircle2 size={18} />}
          tone="text-success-700 bg-success-50"
        />
        <StatCard
          label="Unmatched"
          value={overview?.unmatchedPunches ?? '—'}
          hint="IDs not mapped"
          icon={<AlertCircle size={18} />}
          tone="text-warning-700 bg-warning-50"
        />
        <StatCard
          label="Sync errors"
          value={(overview?.failedPunches ?? 0) + (overview?.syncErrors ?? 0)}
          hint="Today"
          icon={<AlertCircle size={18} />}
          tone="text-danger-700 bg-danger-50"
        />
      </div>

      <div className="rounded-3xl border border-warm-200 bg-card shadow-sm">
        <div className="flex flex-col gap-2 border-b border-warm-100 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-black text-charcoal-900">Registered devices</h2>
            <p className="text-xs font-medium text-warm-500">
              Serial numbers authenticate ADMS pushes. Tokens authenticate JSON middleware.
            </p>
          </div>
          <span className="w-fit rounded-full border border-warm-200 bg-ivory-50 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-600">
            {devices.length} device{devices.length === 1 ? '' : 's'}
          </span>
        </div>

        {loading ? (
          <div className="flex h-48 items-center justify-center gap-2 text-sm font-semibold text-warm-500">
            <Loader2 className="animate-spin text-forest-700" size={22} /> Loading devices…
          </div>
        ) : devices.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Fingerprint size={28} />}
              title="No fingerprint device yet"
              description="Manual attendance is fully available without a device. Add a terminal when the school is ready to accept fingerprint clock-ins."
              actionButton={
                <Button onClick={openCreate} leftIcon={<Plus size={16} />}>
                  Register your first device
                </Button>
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-warm-100">
            {devices.map((device) => (
              <div
                key={device.id}
                className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                      device.online ? 'bg-success-50 text-success-700' : 'bg-warm-100 text-warm-500'
                    }`}
                  >
                    {device.online ? <Wifi size={20} /> : <WifiOff size={20} />}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-black text-charcoal-900">{device.name}</p>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          device.status === 'ACTIVE'
                            ? 'border-success-200 bg-success-50 text-success-700'
                            : 'border-warm-200 bg-warm-100 text-warm-600'
                        }`}
                      >
                        {device.status}
                      </span>
                      {device.admsEnabled && (
                        <span className="rounded-full border border-forest-200 bg-forest-50 px-2 py-0.5 text-[10px] font-extrabold uppercase text-forest-700">
                          ADMS
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs font-semibold text-warm-500">
                      {device.serialNumber}
                      {device.model ? ` · ${device.model}` : ''}
                      {device.location ? ` · ${device.location}` : ''}
                    </p>
                    <p className="mt-1 text-[11px] font-medium text-warm-500">
                      {device.enrollmentCount} student
                      {device.enrollmentCount === 1 ? '' : 's'} enrolled · {device.todayPunches}{' '}
                      punches today · last seen{' '}
                      {device.lastSeenAt
                        ? new Date(device.lastSeenAt).toLocaleString()
                        : 'never'}
                    </p>
                    <p className="mt-0.5 text-[11px] font-medium text-warm-400">
                      Token {device.tokenHint}
                      {typeof device.lateAfterMinutes === 'number'
                        ? ` · late after ${device.lateAfterMinutes} min`
                        : ''}
                      {device.lastSyncAt
                        ? ` · last sync ${new Date(device.lastSyncAt).toLocaleString()}`
                        : ''}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          device.connectivity === 'ONLINE'
                            ? 'border-success-200 bg-success-50 text-success-700'
                            : device.connectivity === 'SYNCHRONIZING'
                              ? 'border-forest-200 bg-forest-50 text-forest-700'
                              : device.connectivity === 'DISABLED'
                                ? 'border-warm-200 bg-warm-100 text-warm-600'
                                : 'border-warning-200 bg-warning-50 text-warning-700'
                        }`}
                      >
                        {device.connectivity || (device.online ? 'ONLINE' : 'OFFLINE')}
                      </span>
                      {(device.todayFailed || 0) > 0 && (
                        <span className="rounded-full border border-danger-200 bg-danger-50 px-2 py-0.5 text-[10px] font-extrabold uppercase text-danger-700">
                          {device.todayFailed} failed today
                        </span>
                      )}
                      {(device.todayUnmatched || 0) > 0 && (
                        <span className="rounded-full border border-warning-200 bg-warning-50 px-2 py-0.5 text-[10px] font-extrabold uppercase text-warning-700">
                          {device.todayUnmatched} unmatched
                        </span>
                      )}
                    </div>
                    {device.lastError && (
                      <p className="mt-1.5 max-w-xl text-[11px] font-semibold text-danger-700">
                        Sync error{device.lastErrorAt ? ` (${new Date(device.lastErrorAt).toLocaleString()})` : ''}: {device.lastError}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 lg:justify-end">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => openEnrollments(device)}
                    leftIcon={<UserPlus size={13} />}
                  >
                    Students
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => openEdit(device)}
                    leftIcon={<Pencil size={13} />}
                  >
                    Edit
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => setTokenDevice(device)}
                    leftIcon={<KeyRound size={13} />}
                  >
                    Token
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => rotateToken(device)}
                    disabled={busyDeviceId === device.id}
                  >
                    Rotate
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => toggleDevice(device)}
                    disabled={busyDeviceId === device.id}
                  >
                    {device.status === 'ACTIVE' ? 'Pause' : 'Enable'}
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => deleteDevice(device)}
                    disabled={busyDeviceId === device.id}
                    leftIcon={<Trash2 size={13} />}
                    className="text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-3xl border border-warm-200 bg-card shadow-sm">
        <div className="flex flex-col gap-2 border-b border-warm-100 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-black text-charcoal-900">Recent device punches</h2>
            <p className="text-xs font-medium text-warm-500">
              Unmatched punches usually mean the device user ID is not mapped to a student.
            </p>
          </div>
          <Button
            size="xs"
            variant="outline"
            onClick={() => load(false)}
            leftIcon={<RefreshCw size={13} className={refreshing ? 'animate-spin' : undefined} />}
          >
            Refresh log
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-warm-200">
            <thead className="bg-ivory-50/60">
              <tr>
                <th className="px-5 py-3 text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                  Student / Device ID
                </th>
                <th className="px-5 py-3 text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                  Device
                </th>
                <th className="px-5 py-3 text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                  Punched at
                </th>
                <th className="px-5 py-3 text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                  Result
                </th>
                <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-100">
              {punches.map((punch) => (
                <tr key={punch.id} className="hover:bg-ivory-50/60">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      {punch.student?.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={punch.student.photoUrl}
                          alt=""
                          className="h-8 w-8 rounded-full border border-warm-200 object-cover"
                        />
                      ) : (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-sage-100 text-forest-700">
                          <Users size={14} />
                        </span>
                      )}
                      <div>
                        <p className="text-xs font-bold text-charcoal-900">
                          {punch.student
                            ? `${punch.student.firstName} ${punch.student.lastName}`
                            : `Unmatched ID ${punch.deviceUserId}`}
                        </p>
                        <p className="text-[10px] font-medium text-warm-500">
                          {punch.student?.studentNumber || punch.deviceUserId}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-xs font-semibold text-warm-600">
                    {punch.device?.name || '—'}
                  </td>
                  <td className="px-5 py-3 text-xs font-semibold text-warm-600">
                    {new Date(punch.punchedAt).toLocaleString()}
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                        PUNCH_STYLES[punch.status] || 'border-warm-200 bg-warm-100 text-warm-600'
                      }`}
                    >
                      {punch.status}
                    </span>
                    {punch.message && (
                      <p className="mt-1 max-w-xs text-[10px] font-medium text-warm-500">
                        {punch.message}
                      </p>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {['UNMATCHED', 'FAILED', 'IGNORED'].includes(punch.status) && (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => retryPunch(punch)}
                        disabled={retryingPunchId === punch.id}
                        leftIcon={
                          retryingPunchId === punch.id ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <RefreshCw size={12} />
                          )
                        }
                      >
                        Retry
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {punches.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center">
                    <Fingerprint className="mx-auto mb-3 text-warm-300" size={36} />
                    <p className="text-sm font-semibold text-warm-500">
                      No punches have arrived yet.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-3xl border border-warm-200 bg-card shadow-sm">
        <div className="flex flex-col gap-2 border-b border-warm-100 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-black text-charcoal-900">Synchronisation & integration errors</h2>
            <p className="text-xs font-medium text-warm-500">
              Connectivity, offline sync batches and rejected device requests.
            </p>
          </div>
          <span className="w-fit rounded-full border border-warm-200 bg-ivory-50 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-warm-600">
            {syncLogs.length} recent log{syncLogs.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-warm-200">
            <thead className="bg-ivory-50/60">
              <tr>
                {['Time', 'Device', 'Event', 'Result', 'Counts', 'Message'].map((heading) => (
                  <th
                    key={heading}
                    className="px-5 py-3 text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-500"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-100">
              {syncLogs.map((log) => (
                <tr key={log.id} className="hover:bg-ivory-50/60">
                  <td className="px-5 py-3 text-xs font-semibold text-warm-600">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-5 py-3 text-xs font-semibold text-warm-600">
                    {log.device?.name || '—'}
                  </td>
                  <td className="px-5 py-3 text-xs font-bold text-charcoal-900">{log.event}</td>
                  <td className="px-5 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                        log.status === 'SUCCESS'
                          ? 'border-success-200 bg-success-50 text-success-700'
                          : log.status === 'PARTIAL'
                            ? 'border-warning-200 bg-warning-50 text-warning-700'
                            : 'border-danger-200 bg-danger-50 text-danger-700'
                      }`}
                    >
                      {log.status}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-[11px] font-semibold text-warm-600">
                    {log.received} received · {log.processed} processed · {log.unmatched} unmatched ·{' '}
                    {log.ignored} ignored · {log.failed} failed
                  </td>
                  <td className="max-w-xs px-5 py-3 text-[11px] font-medium text-warm-500">
                    {log.message || '—'}
                    {log.ipAddress ? ` (${log.ipAddress})` : ''}
                  </td>
                </tr>
              ))}
              {syncLogs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-xs font-semibold text-warm-500">
                    No device sync activity has been logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / edit device */}
      <Modal
        isOpen={deviceModalOpen}
        onClose={() => setDeviceModalOpen(false)}
        title={editingDevice ? 'Edit fingerprint device' : 'Register fingerprint device'}
        size="lg"
        footerActions={
          <>
            <Button variant="outline" onClick={() => setDeviceModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveDevice} disabled={saving} leftIcon={saving ? <Loader2 size={14} className="animate-spin" /> : <Fingerprint size={14} />}>
              {editingDevice ? 'Save changes' : 'Register device'}
            </Button>
          </>
        }
      >
        <form onSubmit={saveDevice} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Device name"
              value={form.name}
              onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              placeholder="Main Gate Terminal"
              required
            />
            <Input
              label="Serial number"
              value={form.serialNumber}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, serialNumber: event.target.value }))
              }
              placeholder="e.g. CKQ1234567890"
              disabled={Boolean(editingDevice)}
              helperText={
                editingDevice
                  ? 'The serial is the device identity and cannot be changed.'
                  : 'Printed on the device label; ADMS sends this as SN.'
              }
              required={!editingDevice}
            />
            <Input
              label="Model"
              value={form.model}
              onChange={(event) => setForm((prev) => ({ ...prev, model: event.target.value }))}
              placeholder="ZKTeco UA300 / K14 / WL30"
            />
            <Input
              label="Location"
              value={form.location}
              onChange={(event) => setForm((prev) => ({ ...prev, location: event.target.value }))}
              placeholder="Reception"
            />
            <Input
              label="Late after (minutes)"
              type="number"
              min={0}
              max={180}
              value={form.lateAfterMinutes}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, lateAfterMinutes: event.target.value }))
              }
              placeholder="Use school default"
              helperText="Overrides the school-wide grace window for this terminal."
            />
            {editingDevice && (
              <Select
                label="Status"
                value={form.status}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    status: event.target.value as 'ACTIVE' | 'INACTIVE',
                  }))
                }
              >
                <option value="ACTIVE">Active — accept punches</option>
                <option value="INACTIVE">Paused — reject punches</option>
              </Select>
            )}
          </div>
          <Input
            label="Notes"
            as="textarea"
            rows={3}
            value={form.notes}
            onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
            placeholder="Who manages this device, warranty, network details…"
          />
          <label className="flex items-start gap-3 rounded-2xl border border-warm-200 bg-ivory-50 p-4">
            <input
              type="checkbox"
              checked={form.admsEnabled}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, admsEnabled: event.target.checked }))
              }
              className="mt-0.5 h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600"
            />
            <span>
              <span className="block text-xs font-bold text-charcoal-900">
                Accept ZKTeco ADMS push
              </span>
              <span className="mt-0.5 block text-[11px] font-medium text-warm-500">
                Lets the device send attendance directly to <code>/iclock/cdata</code> using its
                registered serial number. Leave off for middleware-only JSON pushes.
              </span>
            </span>
          </label>
        </form>
      </Modal>

      {/* Token */}
      <Modal
        isOpen={Boolean(tokenDevice)}
        onClose={() => setTokenDevice(null)}
        title="Device connection details"
        size="lg"
        footerActions={
          <Button variant="outline" onClick={() => setTokenDevice(null)}>
            Done
          </Button>
        }
      >
        {tokenDevice && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-warning-200 bg-warning-50 p-4">
              <p className="text-xs font-bold text-warning-800">
                Treat this token like a password. It authorises attendance writes for{' '}
                {tokenDevice.name} only.
              </p>
            </div>

            <div>
              <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                Device token
              </p>
              <div className="flex items-stretch gap-2">
                <code className="min-w-0 flex-1 break-all rounded-xl border border-warm-200 bg-ivory-50 px-3 py-2.5 text-[11px] font-semibold text-charcoal-800">
                  {tokenDevice.apiToken || 'Token is only shown when created or rotated.'}
                </code>
                {tokenDevice.apiToken && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copyText(tokenDevice.apiToken as string, 'Device token')}
                    leftIcon={<Copy size={14} />}
                  >
                    Copy
                  </Button>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-warm-200 p-4">
              <div className="flex items-center gap-2">
                <ScanLine size={16} className="text-forest-700" />
                <p className="text-xs font-black text-charcoal-900">JSON push (recommended for gateways)</p>
              </div>
              <p className="mt-1 text-[11px] font-medium text-warm-500">
                POST one punch or a batch. Timestamps without an offset are read in the school
                timezone. Replaying the same punch is safe.
              </p>
              <div className="mt-3 rounded-xl bg-charcoal-950 p-3 text-[10px] leading-relaxed text-sage-100">
                <div className="break-all">POST {punchUrl}</div>
                <div>x-device-token: {tokenDevice.apiToken || '<token>'}</div>
                <div className="mt-2 text-sage-300">
                  {'{ "punches": [{ "userId": "1001", "punchedAt": "2026-12-15 07:42:10" }] }'}
                </div>
              </div>
              <Button
                variant="outline"
                size="xs"
                className="mt-3"
                onClick={() => copyText(punchUrl, 'Push URL')}
                leftIcon={<Copy size={12} />}
              >
                Copy push URL
              </Button>
            </div>

            <div className="rounded-2xl border border-warm-200 p-4">
              <div className="flex items-center gap-2">
                <Fingerprint size={16} className="text-forest-700" />
                <p className="text-xs font-black text-charcoal-900">ZKTeco ADMS</p>
              </div>
              <dl className="mt-2 grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-2">
                <div>
                  <dt className="font-bold text-warm-500">Server address</dt>
                  <dd className="break-all font-semibold text-charcoal-800">
                    {origin.replace(/^https?:\/\//, '').split('/')[0]}
                  </dd>
                </div>
                <div>
                  <dt className="font-bold text-warm-500">Serial number (SN)</dt>
                  <dd className="font-semibold text-charcoal-800">{tokenDevice.serialNumber}</dd>
                </div>
                <div>
                  <dt className="font-bold text-warm-500">Path</dt>
                  <dd className="font-semibold text-charcoal-800">/iclock/cdata</dd>
                </div>
                <div>
                  <dt className="font-bold text-warm-500">Realtime</dt>
                  <dd className="font-semibold text-charcoal-800">Enabled by SchooMA</dd>
                </div>
              </dl>
              <p className="mt-2 text-[10px] font-medium text-warm-500">
                ADMS authenticates the registered serial number. If the device supports a server
                URL with a query string, append <code>?token={tokenDevice.apiToken || '<token>'}</code>.
              </p>
            </div>
          </div>
        )}
      </Modal>

      {/* Enrolled students */}
      <Modal
        isOpen={Boolean(enrollDevice)}
        onClose={() => setEnrollDevice(null)}
        title={`Students on ${enrollDevice?.name || 'device'}`}
        size="xl"
        footerActions={
          <Button variant="outline" onClick={() => setEnrollDevice(null)}>
            Done
          </Button>
        }
      >
        {enrollDevice && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-warm-200 bg-ivory-50 p-4">
              <p className="text-xs font-black text-charcoal-900">Add a student</p>
              <p className="mt-0.5 text-[11px] font-medium text-warm-500">
                Search by name or student number, then confirm the PIN printed on the device for
                that student. The student number is used by default.
              </p>

              <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-[1.4fr_1fr_auto] lg:items-end">
                <Input
                  label="Find student"
                  value={studentSearch}
                  onChange={(event) => {
                    setStudentSearch(event.target.value);
                    setSelectedStudent(null);
                  }}
                  placeholder="Name or student number…"
                  leftIcon={<Search size={15} />}
                />
                <Input
                  label="Device user ID / PIN"
                  value={deviceUserId}
                  onChange={(event) => setDeviceUserId(event.target.value)}
                  placeholder={selectedStudent?.studentNumber || 'Defaults to student number'}
                />
                <Button
                  onClick={addEnrollment}
                  disabled={enrolling || !selectedStudent || !consentConfirmed}
                  leftIcon={
                    enrolling ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <UserPlus size={14} />
                    )
                  }
                >
                  Enroll
                </Button>
              </div>

              <div className="mt-3 rounded-xl border border-forest-200/70 bg-forest-50/50 p-3">
                <label className="flex items-start gap-2.5 text-[11px] font-semibold text-forest-900">
                  <input
                    type="checkbox"
                    checked={consentConfirmed}
                    onChange={(event) => setConsentConfirmed(event.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-forest-300 text-forest-700"
                  />
                  <span>
                    Guardian or student consent has been obtained for fingerprint attendance.
                    SchooMA stores only the device PIN mapping and attendance events — never raw
                    fingerprint images. Students may always use manual attendance instead.
                  </span>
                </label>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="Consent reference (optional)"
                    value={consentReference}
                    onChange={(event) => setConsentReference(event.target.value)}
                    placeholder="Signed form, guardian letter or register ref"
                  />
                  <Input
                    label="Consent confirmed by (optional)"
                    value={consentConfirmedBy}
                    onChange={(event) => setConsentConfirmedBy(event.target.value)}
                    placeholder="Guardian / student / staff name"
                  />
                </div>
              </div>

              {studentSearching && (
                <p className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-warm-500">
                  <Loader2 className="animate-spin" size={13} /> Searching students…
                </p>
              )}

              {!studentSearching && studentResults.length > 0 && (
                <div className="mt-3 max-h-52 overflow-y-auto rounded-xl border border-warm-200 bg-card">
                  {studentResults.map((student) => {
                    const selected = selectedStudent?.id === student.id;
                    return (
                      <button
                        key={student.id}
                        type="button"
                        onClick={() => {
                          setSelectedStudent(student);
                          setDeviceUserId('');
                        }}
                        className={`flex w-full items-center gap-3 border-b border-warm-100 px-3 py-2.5 text-left last:border-0 ${
                          selected ? 'bg-forest-50' : 'hover:bg-ivory-50'
                        }`}
                      >
                        {student.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={student.photoUrl}
                            alt=""
                            className="h-8 w-8 rounded-full border border-warm-200 object-cover"
                          />
                        ) : (
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-sage-100 text-forest-700">
                            <Users size={14} />
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-bold text-charcoal-900">
                            {student.firstName} {student.lastName}
                          </span>
                          <span className="block text-[10px] font-medium text-warm-500">
                            {student.studentNumber}
                          </span>
                        </span>
                        {selected && (
                          <CheckCircle2 size={16} className="ml-auto shrink-0 text-forest-700" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {!studentSearching && studentSearch.trim().length >= 2 && studentResults.length === 0 && (
                <p className="mt-3 text-[11px] font-medium text-warm-500">
                  No active student matched “{studentSearch.trim()}”.
                </p>
              )}
            </div>

            <div className="overflow-hidden rounded-2xl border border-warm-200">
              <div className="flex items-center justify-between border-b border-warm-100 bg-ivory-50 px-4 py-3">
                <p className="text-xs font-black text-charcoal-900">Enrolled students</p>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                  {enrollments.length}
                </span>
              </div>

              {enrollLoading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-xs font-semibold text-warm-500">
                  <Loader2 className="animate-spin text-forest-700" size={18} /> Loading…
                </div>
              ) : enrollments.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <Fingerprint className="mx-auto mb-2 text-warm-300" size={30} />
                  <p className="text-xs font-semibold text-warm-500">
                    No students are mapped to this device yet.
                  </p>
                </div>
              ) : (
                <div className="max-h-72 divide-y divide-warm-100 overflow-y-auto">
                  {enrollments.map((enrollment) => (
                    <div key={enrollment.id} className="flex items-center gap-3 px-4 py-3">
                      {enrollment.student.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={enrollment.student.photoUrl}
                          alt=""
                          className="h-9 w-9 rounded-full border border-warm-200 object-cover"
                        />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sage-100 text-forest-700">
                          <Users size={15} />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-charcoal-900">
                          {enrollment.student.firstName} {enrollment.student.lastName}
                        </p>
                        <p className="text-[10px] font-medium text-warm-500">
                          {enrollment.student.studentNumber} · PIN {enrollment.deviceUserId} ·{' '}
                          {enrollment.fingerprintCount} fingerprint
                          {enrollment.fingerprintCount === 1 ? '' : 's'}
                        </p>
                        <p className="text-[10px] font-medium text-warm-400">
                          Consent {enrollment.consentConfirmedAt ? new Date(enrollment.consentConfirmedAt).toLocaleDateString() : 'recorded'}
                          {enrollment.consentReference ? ` · Ref ${enrollment.consentReference}` : ''}
                          {enrollment.retentionUntil
                            ? ` · Retain until ${new Date(enrollment.retentionUntil).toLocaleDateString()}`
                            : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeEnrollment(enrollment)}
                        className="rounded-lg p-1.5 text-warm-400 transition hover:bg-danger-50 hover:text-danger-600"
                        aria-label={`Remove ${enrollment.student.firstName} from device`}
                      >
                        <XCircle size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: ReactNode;
  tone: string;
}) {
  return (
    <div className="rounded-2xl border border-warm-200 bg-card p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">{label}</p>
        <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${tone}`}>{icon}</span>
      </div>
      <p className="mt-2 text-2xl font-black tracking-tight text-charcoal-900">{value}</p>
      <p className="mt-0.5 text-[10px] font-semibold text-warm-400">{hint}</p>
    </div>
  );
}
