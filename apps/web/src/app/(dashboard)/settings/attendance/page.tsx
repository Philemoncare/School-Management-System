'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  SettingsError,
  SettingsLoading,
  SettingsPageHeader,
  SettingsSection,
  useSettingsAccess,
} from '@/components/settings/settings-ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { showFeedback } from '@/components/layout/global-feedback';
import { CalendarCheck, Clock, Fingerprint, ShieldCheck, Save, Loader2 } from 'lucide-react';
import AttendanceTemplatesPanel from '@/components/attendance/attendance-templates-panel';

type PolicyForm = {
  openingTime: string;
  startTime: string;
  closingTime: string;
  deadlineTime: string;
  lateGraceMinutes: number;
  requireClockIn: boolean;
  requireClockOut: boolean;
  requireBiometricClockOut: boolean;
  autoAbsentEnabled: boolean;
  teacherCanCorrectBiometric: boolean;
  notifyGuardians: boolean;
  notifyOnAbsent: boolean;
  notifyOnLate: boolean;
  notifyOnExcused: boolean;
  notifyOnClockIn: boolean;
  notifyOnClockOut: boolean;
  notifyOnCorrection: boolean;
  requireReason: boolean;
  notifyInApp: boolean;
  notifySms: boolean;
  notifyEmail: boolean;
  notifyMode: 'IMMEDIATE' | 'BATCHED';
  notifyBatchTime: string;
  notifyLanguage: string;
  notifyMultipleGuardians: boolean;
  biometricDataRetentionDays: number;
};

const DEFAULTS: PolicyForm = {
  openingTime: '07:00',
  startTime: '07:30',
  closingTime: '15:00',
  deadlineTime: '10:00',
  lateGraceMinutes: 15,
  requireClockIn: true,
  requireClockOut: false,
  requireBiometricClockOut: false,
  autoAbsentEnabled: false,
  teacherCanCorrectBiometric: false,
  notifyGuardians: true,
  notifyOnAbsent: true,
  notifyOnLate: false,
  notifyOnExcused: false,
  notifyOnClockIn: true,
  notifyOnClockOut: false,
  notifyOnCorrection: true,
  requireReason: false,
  notifyInApp: true,
  notifySms: true,
  notifyEmail: false,
  notifyMode: 'IMMEDIATE',
  notifyBatchTime: '16:00',
  notifyLanguage: 'en',
  notifyMultipleGuardians: true,
  biometricDataRetentionDays: 365,
};

export default function AttendanceSettingsPage() {
  const { canManage } = useSettingsAccess(['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL']);
  const [form, setForm] = useState<PolicyForm>(DEFAULTS);
  const [timezone, setTimezone] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    apiFetch('/attendance/settings')
      .then((data) => {
        setForm({
          openingTime: data.openingTime ?? DEFAULTS.openingTime,
          startTime: data.startTime ?? DEFAULTS.startTime,
          closingTime: data.closingTime ?? DEFAULTS.closingTime,
          deadlineTime: data.deadlineTime ?? DEFAULTS.deadlineTime,
          lateGraceMinutes: data.lateGraceMinutes ?? DEFAULTS.lateGraceMinutes,
          requireClockIn: data.requireClockIn ?? DEFAULTS.requireClockIn,
          requireClockOut: data.requireClockOut ?? DEFAULTS.requireClockOut,
          requireBiometricClockOut:
            data.requireBiometricClockOut ?? DEFAULTS.requireBiometricClockOut,
          autoAbsentEnabled: data.autoAbsentEnabled ?? DEFAULTS.autoAbsentEnabled,
          teacherCanCorrectBiometric:
            data.teacherCanCorrectBiometric ?? DEFAULTS.teacherCanCorrectBiometric,
          notifyGuardians: data.notifyGuardians ?? DEFAULTS.notifyGuardians,
          notifyOnAbsent: data.notifyOnAbsent ?? DEFAULTS.notifyOnAbsent,
          notifyOnLate: data.notifyOnLate ?? DEFAULTS.notifyOnLate,
          notifyOnExcused: data.notifyOnExcused ?? DEFAULTS.notifyOnExcused,
          notifyOnClockIn: data.notifyOnClockIn ?? DEFAULTS.notifyOnClockIn,
          notifyOnClockOut: data.notifyOnClockOut ?? DEFAULTS.notifyOnClockOut,
          notifyOnCorrection: data.notifyOnCorrection ?? DEFAULTS.notifyOnCorrection,
          requireReason: data.requireReason ?? DEFAULTS.requireReason,
          notifyInApp: data.notifyInApp ?? DEFAULTS.notifyInApp,
          notifySms: data.notifySms ?? DEFAULTS.notifySms,
          notifyEmail: data.notifyEmail ?? DEFAULTS.notifyEmail,
          notifyMode: data.notifyMode === 'BATCHED' ? 'BATCHED' : 'IMMEDIATE',
          notifyBatchTime: data.notifyBatchTime ?? DEFAULTS.notifyBatchTime,
          notifyLanguage: data.notifyLanguage ?? DEFAULTS.notifyLanguage,
          notifyMultipleGuardians:
            data.notifyMultipleGuardians ?? DEFAULTS.notifyMultipleGuardians,
          biometricDataRetentionDays:
            data.biometricDataRetentionDays ?? DEFAULTS.biometricDataRetentionDays,
        });
        setTimezone(data.timezone || '');
      })
      .catch((err) => setError(err?.message || 'Unable to load attendance settings.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  async function save() {
    if (!canManage) return;
    if (
      form.autoAbsentEnabled &&
      !(await confirmAction({
        title: 'Enable automatic absence?',
        description:
          'Every enrolled student without a record will be marked absent after the attendance deadline.',
        confirmLabel: 'Save policy',
      }))
    ) {
      return;
    }
    setSaving(true);
    try {
      const saved = await apiFetch('/attendance/settings', {
        method: 'PATCH',
        body: JSON.stringify(form),
      });
      setForm((prev) => ({ ...prev, ...saved }));
      showFeedback('SUCCESS', 'Attendance settings saved.');
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not save attendance settings.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <SettingsLoading label="Loading attendance settings" />;
  if (error) return <SettingsError message={error} onRetry={load} />;

  const toggles: Array<{ key: keyof PolicyForm; label: string; description: string }> = [
    {
      key: 'requireClockIn',
      label: 'Require clock-in time',
      description: 'Manual records may still be saved without a clock-in time where not applicable.',
    },
    {
      key: 'requireClockOut',
      label: 'Require clock-out',
      description: 'Track clock-out times for the school day.',
    },
    {
      key: 'requireBiometricClockOut',
      label: 'Fingerprint clock-out required',
      description: 'Students who clock in by fingerprint must also scan out.',
    },
    {
      key: 'autoAbsentEnabled',
      label: 'Automatic absence after deadline',
      description: 'After the attendance deadline, students without a manual or fingerprint record are marked absent by the system.',
    },
    {
      key: 'teacherCanCorrectBiometric',
      label: 'Teachers can correct fingerprint attendance',
      description: 'Off by default. Correcting requires a reason and is recorded in the audit history.',
    },
    {
      key: 'notifyGuardians',
      label: 'Notify guardians about attendance',
      description: 'Send notifications to linked guardians when attendance changes.',
    },
    {
      key: 'notifyOnAbsent',
      label: 'Notify on absence',
      description: 'Alert guardians when a student is marked absent.',
    },
    {
      key: 'notifyOnLate',
      label: 'Notify on lateness',
      description: 'Alert guardians when a student arrives late.',
    },
    {
      key: 'notifyOnExcused',
      label: 'Notify on excused absence',
      description: 'Alert guardians when a student is marked excused from class.',
    },
    {
      key: 'requireReason',
      label: 'Require a reason for manual attendance changes',
      description: 'Present records use “Regular attendance” by default. Absent, late, excused and corrected records require a reason option; excused records always require one.',
    },
    {
      key: 'notifyOnClockIn',
      label: 'Notify on clock-in',
      description: 'Send a confirmation when a student clocks in.',
    },
    {
      key: 'notifyOnClockOut',
      label: 'Notify on clock-out',
      description: 'Alert guardians when a student clocks out, where clock-out is tracked.',
    },
    {
      key: 'notifyOnCorrection',
      label: 'Notify on corrected records',
      description: 'Alert guardians when a teacher or administrator corrects attendance.',
    },
    {
      key: 'notifyInApp',
      label: 'Allow in-app notifications',
      description: 'Deliver alerts to the guardian portal inbox.',
    },
    {
      key: 'notifySms',
      label: 'Allow SMS notifications',
      description: 'Send through SchooMA’s central SMS account using the school SMS balance.',
    },
    {
      key: 'notifyEmail',
      label: 'Allow email notifications',
      description: 'Use guardian email addresses for attendance notices.',
    },
    {
      key: 'notifyMultipleGuardians',
      label: 'Notify multiple guardians per student',
      description: 'When disabled, only the primary linked guardian receives attendance alerts.',
    },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <SettingsPageHeader
        title="Attendance Settings"
        description={`Times, lateness, fingerprint rules and retention apply only to this school${timezone ? ` (${timezone})` : ''}.`}
        actions={
          canManage && (
            <Button
              onClick={save}
              disabled={saving}
              leftIcon={
                saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />
              }
            >
              {saving ? 'Saving…' : 'Save Settings'}
            </Button>
          )
        }
      />

      {!canManage && (
        <div className="rounded-xl border border-warm-200 bg-ivory-50 p-3 text-xs font-semibold text-warm-600">
          Only a school administrator or principal can change these settings.
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SettingsSection title="School day timing" icon={CalendarCheck}>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="School opening time"
              type="time"
              value={form.openingTime}
              onChange={(event) => setForm({ ...form, openingTime: event.target.value })}
              disabled={!canManage}
            />
            <Input
              label="Attendance start time"
              type="time"
              value={form.startTime}
              onChange={(event) => setForm({ ...form, startTime: event.target.value })}
              disabled={!canManage}
            />
            <Input
              label="Late arrival threshold (minutes)"
              type="number"
              min={0}
              max={180}
              value={form.lateGraceMinutes}
              onChange={(event) =>
                setForm({ ...form, lateGraceMinutes: Number(event.target.value) || 0 })
              }
              disabled={!canManage}
            />
            <Input
              label="Attendance deadline"
              type="time"
              value={form.deadlineTime}
              onChange={(event) => setForm({ ...form, deadlineTime: event.target.value })}
              disabled={!canManage}
            />
            <Input
              label="School closing time"
              type="time"
              value={form.closingTime}
              onChange={(event) => setForm({ ...form, closingTime: event.target.value })}
              disabled={!canManage}
            />
          </div>
          <p className="text-[11px] font-medium text-warm-500">
            A fingerprint scan after the start time plus grace window is recorded late. Automatic
            absence, when enabled, runs after the deadline in the school timezone.
          </p>
        </SettingsSection>

        <SettingsSection title="Fingerprint & privacy" icon={Fingerprint}>
          <div className="space-y-3">
            <Input
              label="Biometric data retention (days)"
              type="number"
              min={30}
              max={3650}
              value={form.biometricDataRetentionDays}
              onChange={(event) =>
                setForm({
                  ...form,
                  biometricDataRetentionDays: Number(event.target.value) || 365,
                })
              }
              disabled={!canManage}
            />
            <div className="flex items-start gap-2 rounded-xl border border-forest-200/70 bg-forest-50/50 p-3 text-[11px] font-medium text-forest-800">
              <ShieldCheck size={15} className="mt-0.5 shrink-0" />
              <span>
                Fingerprint matching and templates stay on the device. SchooMA stores only device
                PIN mappings and punch events, requires recorded guardian/student consent, and
                provides manual attendance as an alternative for every student.
              </span>
            </div>
            <div className="flex items-start gap-2 rounded-xl border border-warm-200 bg-ivory-50 p-3 text-[11px] font-medium text-warm-600">
              <Clock size={15} className="mt-0.5 shrink-0" />
              <span>
                Expired punches, sync logs and mappings can be purged from Fingerprint Attendance →
                Purge Expired. The daily attendance register remains available for school records.
              </span>
            </div>
          </div>
        </SettingsSection>
      </div>

      <SettingsSection title="Rules & notifications" icon={CalendarCheck}>
        <div className="mb-4 grid grid-cols-1 gap-3 rounded-xl border border-warm-200 bg-ivory-50/60 p-3 md:grid-cols-3">
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
              Delivery timing
            </span>
            <select
              value={form.notifyMode}
              onChange={(event) =>
                setForm({ ...form, notifyMode: event.target.value as PolicyForm['notifyMode'] })
              }
              disabled={!canManage}
              className="mt-1.5 w-full rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold text-charcoal-900"
            >
              <option value="IMMEDIATE">Send immediately</option>
              <option value="BATCHED">Scheduled daily batch</option>
            </select>
          </label>
          <Input
            label="Daily batch time"
            type="time"
            value={form.notifyBatchTime}
            onChange={(event) => setForm({ ...form, notifyBatchTime: event.target.value })}
            disabled={!canManage || form.notifyMode !== 'BATCHED'}
          />
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
              Notification language
            </span>
            <select
              value={form.notifyLanguage}
              onChange={(event) => setForm({ ...form, notifyLanguage: event.target.value })}
              disabled={!canManage}
              className="mt-1.5 w-full rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold text-charcoal-900"
            >
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="es">Español</option>
            </select>
          </label>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {toggles.map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-start gap-3 rounded-xl border border-warm-200 bg-card p-3"
            >
              <input
                type="checkbox"
                checked={Boolean(form[item.key])}
                onChange={(event) =>
                  setForm({ ...form, [item.key]: event.target.checked } as PolicyForm)
                }
                disabled={!canManage}
                className="mt-0.5 h-4 w-4 rounded border-warm-300"
              />
              <span>
                <span className="block text-xs font-bold text-charcoal-900">{item.label}</span>
                <span className="mt-0.5 block text-[11px] font-medium text-warm-500">
                  {item.description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </SettingsSection>

      <SettingsSection title="Notification templates" icon={CalendarCheck}>
        <p className="mb-3 text-[11px] font-medium text-warm-500">
          Customize the message sent to guardians for each event and channel. Custom templates apply to new alerts; reset to return to the built-in copy.
        </p>
        <AttendanceTemplatesPanel canManage={canManage} />
      </SettingsSection>
    </div>
  );
}
