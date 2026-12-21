'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Select } from '@/components/ui/input';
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
  CalendarDays,
  Clock3,
  Coins,
  Globe2,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';

type Regional = {
  dateFormat: string;
  timeFormat: string;
  firstDayOfWeek: number;
  timezone: string;
  currency: string;
  locale: string;
  source?: string;
  overridden?: boolean;
  defaults?: Regional;
};

const DATE_FORMATS = [
  { value: 'DD/MM/YYYY', label: 'Day / Month / Year - 31/12/2026' },
  { value: 'MM/DD/YYYY', label: 'Month / Day / Year - 12/31/2026' },
  { value: 'YYYY-MM-DD', label: 'ISO - 2026-12-31' },
  { value: 'DD-MM-YYYY', label: 'Day-Month-Year - 31-12-2026' },
];

const TIME_FORMATS = [
  { value: '24h', label: '24-hour clock - 14:30' },
  { value: '12h', label: '12-hour clock - 2:30 PM' },
];

const TIMEZONES = [
  'Africa/Accra',
  'Africa/Lagos',
  'Africa/Nairobi',
  'Africa/Johannesburg',
  'Africa/Cairo',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'America/Toronto',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Australia/Sydney',
  'UTC',
];

const CURRENCIES = ['GHS', 'USD', 'GBP', 'EUR', 'NGN', 'KES', 'ZAR', 'CAD', 'AUD', 'AED', 'INR', 'SGD'];

function zoneParts(now: Date, timezone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') map[part.type] = part.value;
    }
    return map;
  } catch {
    return zoneParts(now, 'UTC');
  }
}

function previewDate(now: Date, settings: Regional) {
  const p = zoneParts(now, settings.timezone);
  switch (settings.dateFormat) {
    case 'MM/DD/YYYY':
      return `${p.month}/${p.day}/${p.year}`;
    case 'YYYY-MM-DD':
      return `${p.year}-${p.month}-${p.day}`;
    case 'DD-MM-YYYY':
      return `${p.day}-${p.month}-${p.year}`;
    default:
      return `${p.day}/${p.month}/${p.year}`;
  }
}

function previewTime(now: Date, settings: Regional) {
  const p = zoneParts(now, settings.timezone);
  const hour = Number(p.hour);
  if (settings.timeFormat === '12h') {
    return `${hour % 12 || 12}:${p.minute} ${hour >= 12 ? 'PM' : 'AM'}`;
  }
  return `${String(hour).padStart(2, '0')}:${p.minute}`;
}

export default function LocalizationSettings() {
  const { canManage } = useSettingsAccess(['SCHOOL_ADMIN', 'ADMIN']);
  const [settings, setSettings] = useState<Regional | null>(null);
  const [defaults, setDefaults] = useState<Regional | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [now, setNow] = useState(new Date());

  const load = useCallback(() => {
    setLoading(true);
    setLoadError('');
    apiFetch('/settings/localization')
      .then((data: Regional) => {
        setSettings(data);
        setDefaults(data.defaults || data);
      })
      .catch((err) => setLoadError(err.message || 'Unable to load localization settings'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const preview = useMemo(() => {
    if (!settings) return { date: '', time: '' };
    return {
      date: previewDate(now, settings),
      time: previewTime(now, settings),
    };
  }, [now, settings]);

  const handleSave = async () => {
    if (!settings) return;
    setError('');
    setMessage('');
    setSaving(true);
    try {
      const saved: Regional = await apiFetch('/settings/localization', {
        method: 'PATCH',
        body: JSON.stringify({
          dateFormat: settings.dateFormat,
          timeFormat: settings.timeFormat,
          firstDayOfWeek: Number(settings.firstDayOfWeek),
          timezone: settings.timezone,
          currency: settings.currency,
        }),
      });
      setSettings(saved);
      setDefaults(saved.defaults || defaults);
      setMessage('Regional settings saved. All messages will now use this timezone and format automatically.');
    } catch (err: any) {
      setError(err.message || 'Unable to save localization settings');
    } finally {
      setSaving(false);
    }
  };

  const handleAuto = () => {
    if (!defaults) return;
    setSettings({ ...defaults });
    setError('');
    setMessage('Automatic regional defaults restored in the form. Select Save to apply.');
  };

  if (loading) return <SettingsLoading label="Loading localization settings" />;
  if (loadError || !settings) {
    return (
      <SettingsError
        title="Unable to load settings"
        message={loadError || 'Localization settings unavailable'}
        onRetry={load}
      />
    );
  }

  const timezoneOptions = TIMEZONES.includes(settings.timezone)
    ? TIMEZONES
    : [settings.timezone, ...TIMEZONES];
  const currencyOptions = CURRENCIES.includes(settings.currency)
    ? CURRENCIES
    : [settings.currency, ...CURRENCIES];

  const update = (patch: Partial<Regional>) => {
    setSettings((current) => (current ? { ...current, ...patch } : current));
  };

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        title="Localization & Region"
        description="Time, date, timezone and currency are detected automatically from your school region. Override only when needed."
        actions={
          canManage && (
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={handleAuto} disabled={saving}>
                <RotateCcw className="h-4 w-4" />
                Auto-detect
              </Button>
              <Button onClick={handleSave} isLoading={saving} leftIcon={<Save className="w-4 h-4" />}>
                Save settings
              </Button>
            </div>
          )
        }
      />

      {error && <SettingsNotice kind="error" message={error} />}
      {message && <SettingsNotice kind="success" message={message} />}

      {!canManage && (
        <SettingsNotice
          kind="success"
          message="You have view-only access. A School Administrator can change these settings."
        />
      )}

      <div className="relative overflow-hidden rounded-2xl border border-forest-100 bg-gradient-to-br from-forest-800 via-forest-700 to-forest-900 p-6 text-ivory-50 shadow-lg">
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider">
              <Sparkles className="h-3 w-3" />
              {settings.overridden ? 'School override active' : 'Auto-detected'}
            </div>
            <p className="text-xs font-medium text-ivory-100/80">
              Current local time in {settings.timezone}
            </p>
            <p className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">{preview.time}</p>
            <p className="mt-1 text-sm font-semibold text-ivory-100/90">{preview.date}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl bg-white/10 p-3 backdrop-blur">
              <p className="text-[10px] uppercase tracking-wide text-ivory-100/70">Date format</p>
              <p className="mt-1 font-bold">{settings.dateFormat}</p>
            </div>
            <div className="rounded-xl bg-white/10 p-3 backdrop-blur">
              <p className="text-[10px] uppercase tracking-wide text-ivory-100/70">Time format</p>
              <p className="mt-1 font-bold">{settings.timeFormat === '12h' ? '12-hour' : '24-hour'}</p>
            </div>
            <div className="rounded-xl bg-white/10 p-3 backdrop-blur">
              <p className="text-[10px] uppercase tracking-wide text-ivory-100/70">Currency</p>
              <p className="mt-1 font-bold">{settings.currency}</p>
            </div>
            <div className="rounded-xl bg-white/10 p-3 backdrop-blur">
              <p className="text-[10px] uppercase tracking-wide text-ivory-100/70">Week starts</p>
              <p className="mt-1 font-bold">{settings.firstDayOfWeek === 0 ? 'Sunday' : 'Monday'}</p>
            </div>
          </div>
        </div>
        <p className="relative mt-4 text-[11px] text-ivory-100/70">
          Messages, attendance alerts, receipts and reports use the current time automatically in this timezone.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SettingsSection
          title="Region & Currency"
          description="Used across invoices, receipts, reports and messaging."
          icon={Globe2}
        >
          <Select
            label="Timezone"
            value={settings.timezone}
            disabled={!canManage}
            onChange={(e) => update({ timezone: e.target.value })}
            options={timezoneOptions.map((tz) => ({ value: tz, label: tz.replace(/_/g, ' ') }))}
          />
          <Select
            label="Currency"
            value={settings.currency}
            disabled={!canManage}
            onChange={(e) => update({ currency: e.target.value })}
            options={currencyOptions.map((code) => ({ value: code, label: code }))}
          />
          <div className="flex items-start gap-2 rounded-xl border border-warm-200 bg-ivory-50 p-3 text-[11px] text-warm-600">
            <Coins className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-700" />
            Changing the timezone updates the clock used for dates, timestamps and outbound messages immediately after saving.
          </div>
        </SettingsSection>

        <SettingsSection
          title="Date & Time Display"
          description="Choose how dates and times are written for staff, parents and students."
          icon={Clock3}
        >
          <Select
            label="Date format"
            value={settings.dateFormat}
            disabled={!canManage}
            onChange={(e) => update({ dateFormat: e.target.value })}
            options={DATE_FORMATS.map((item) => ({ value: item.value, label: item.label }))}
          />
          <Select
            label="Time format"
            value={settings.timeFormat}
            disabled={!canManage}
            onChange={(e) => update({ timeFormat: e.target.value })}
            options={TIME_FORMATS.map((item) => ({ value: item.value, label: item.label }))}
          />
          <Select
            label="First day of week"
            value={String(settings.firstDayOfWeek)}
            disabled={!canManage}
            onChange={(e) => update({ firstDayOfWeek: Number(e.target.value) })}
            options={[
              { value: '1', label: 'Monday' },
              { value: '0', label: 'Sunday' },
            ]}
          />
        </SettingsSection>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-sage-200 bg-sage-50 p-4">
        <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" />
        <div className="text-xs text-forest-900">
          <p className="font-bold">Automatic behavior</p>
          <p className="mt-0.5 text-forest-800/80">
            Regional defaults are detected from{' '}
            {defaults?.timezone ? defaults.timezone.replace(/_/g, ' ') : settings.timezone}. You only need to
            change a setting when your school uses a different format. Messages always use the live
            date and time when they are sent.
          </p>
        </div>
      </div>
    </div>
  );
}
