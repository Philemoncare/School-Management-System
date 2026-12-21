'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import {
  SettingRow,
  SettingsError,
  SettingsLoading,
  SettingsNotice,
  SettingsPageHeader,
  SettingsSection,
  useSettingsAccess,
} from '@/components/settings/settings-ui';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  Building2,
  CalendarClock,
  Globe,
  Mail,
  ShieldCheck,
  ImagePlus,
  Trash2,
  PenTool,
  Palette,
} from 'lucide-react';
import { initialsOf } from '@/lib/image';
import { uploadFileToStorage } from '@/lib/storage';
import { useAuth } from '@/context/auth-context';

/** Keys persisted in the SchoolSetting table (PATCH /schools/me stores extras as KV). */
const EXTRA_KEYS = ['schoolType', 'schoolCategory', 'headteacherName', 'website'] as const;

const SCHOOL_THEME_PRESETS = [
  { name: 'Forest Emerald', primary: '#174d3c', secondary: '#c66a4a' },
  { name: 'Deep Ocean Navy', primary: '#0f3854', secondary: '#38bdf8' },
  { name: 'Royal Indigo', primary: '#2e1065', secondary: '#a855f7' },
  { name: 'Crimson Burgundy', primary: '#65121b', secondary: '#f97316' },
  { name: 'Terracotta Amber', primary: '#7c2d12', secondary: '#f59e0b' },
  { name: 'Slate Teal', primary: '#0f766e', secondary: '#14b8a6' },
  { name: 'Midnight Dark', primary: '#18181b', secondary: '#10b981' },
  { name: 'Sapphire Blue', primary: '#1e40af', secondary: '#3b82f6' },
];

const TIMEZONES = [
  'UTC',
  'Africa/Abidjan',
  'Africa/Accra',
  'Africa/Cairo',
  'Africa/Casablanca',
  'Africa/Johannesburg',
  'Africa/Kampala',
  'Africa/Kigali',
  'Africa/Lagos',
  'Africa/Nairobi',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/New_York',
  'America/Toronto',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Shanghai',
  'Australia/Sydney',
  'Europe/Amsterdam',
  'Europe/Berlin',
  'Europe/London',
  'Europe/Paris',
];

const CURRENCIES = [
  'USD',
  'GHS',
  'NGN',
  'KES',
  'ZAR',
  'UGX',
  'RWF',
  'TZS',
  'XOF',
  'XAF',
  'EGP',
  'MAD',
  'AED',
  'INR',
  'CNY',
  'AUD',
  'CAD',
  'EUR',
  'GBP',
];

/**
 * Background positions accepted by `PATCH /schools/me`
 * (`UpdateSchoolDto.BACKGROUND_POSITIONS`). Anything outside this list is
 * rejected with a 400, so the options below must match it exactly.
 */
const BACKGROUND_POSITIONS = [
  { value: 'center', label: 'Center' },
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'top left', label: 'Top left' },
  { value: 'top right', label: 'Top right' },
  { value: 'bottom left', label: 'Bottom left' },
  { value: 'bottom right', label: 'Bottom right' },
];

/**
 * Keep a stored value selectable even when it is not in the curated list, so a
 * school never sees a blank control (and never silently saves a different
 * value than the one already on record).
 */
function withStoredValue(list: string[], stored: string, fallback: string) {
  const current = (stored || '').trim() || fallback;
  return list.includes(current) ? list : [current, ...list];
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Shape the form starts in, before the school has loaded.
 *
 * Every control below is rendered with `value={form.<key>}`, so a missing key
 * means React sees an undefined value and treats the field as uncontrolled. The
 * moment the school arrives the same field gets a string, and React rejects that
 * uncontrolled-to-controlled switch. Keeping the keys present with empty values
 * means the input is controlled for its whole life.
 */
const EMPTY_FORM: Record<string, any> = EXTRA_KEYS.reduce(
  (acc, key) => ({ ...acc, [key]: '' }),
  {
    name: '',
    email: '',
    phone: '',
    address: '',
    timezone: 'UTC',
    currency: 'USD',
    logo: '',
    logoAssetId: undefined,
    signatureUrl: '',
    signatureAssetId: undefined,
    principalName: '',
    motto: '',
    stampUrl: '',
    stampAssetId: undefined,
    backgroundImage: '',
    backgroundAssetId: undefined,
    backgroundPosition: 'center',
    backgroundOverlay: '78',
    primaryColor: '#174d3c',
    secondaryColor: '#c66a4a',
  },
);

export default function SchoolProfilePage() {
  const { canManage } = useSettingsAccess(['SCHOOL_ADMIN']);
  const { refreshUser } = useAuth();

  const [school, setSchool] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setLoadError('');
    apiFetch('/schools/me')
      .then(setSchool)
      .catch((err) =>
        setLoadError(ApiError.getStandardErrorMessage(err) || 'Unable to load school profile'),
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /** Flatten SchoolSetting KV rows into initial form values. */
  const initial = useMemo(() => {
    const extras: Record<string, string> = {};
    for (const key of EXTRA_KEYS) {
      const row = school?.schoolSettings?.find((s: any) => s.key === key);
      extras[key] = row?.value != null ? String(row.value) : '';
    }
    return extras;
  }, [school]);

  const [form, setForm] = useState<any>(EMPTY_FORM);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState('');
  const signatureInputRef = useRef<HTMLInputElement | null>(null);
  const [signatureBusy, setSignatureBusy] = useState(false);
  const [signatureError, setSignatureError] = useState('');
  const stampInputRef = useRef<HTMLInputElement | null>(null);
  const [stampBusy, setStampBusy] = useState(false);
  const [stampError, setStampError] = useState('');
  const backgroundInputRef = useRef<HTMLInputElement | null>(null);
  const [backgroundBusy, setBackgroundBusy] = useState(false);
  const [backgroundError, setBackgroundError] = useState('');

  async function handleBackgroundFile(file: File | undefined) {
    if (!file) return;
    setBackgroundError('');
    setBackgroundBusy(true);
    try {
      const uploaded = await uploadFileToStorage(file, { purpose: 'SCHOOL_BACKGROUND' });
      setForm((previous: any) => ({
        ...previous,
        backgroundImage: uploaded.url,
        backgroundAssetId: uploaded.assetId,
      }));
    } catch (err: any) {
      setBackgroundError(err?.message || 'Could not use that image.');
    } finally {
      setBackgroundBusy(false);
      if (backgroundInputRef.current) backgroundInputRef.current.value = '';
    }
  }

  async function handleLogoFile(file: File | undefined) {
    if (!file) return;
    setLogoError('');
    setLogoBusy(true);
    try {
      const uploaded = await uploadFileToStorage(file, { purpose: 'SCHOOL_LOGO' });
      setForm((previous: any) => ({
        ...previous,
        logo: uploaded.url,
        logoAssetId: uploaded.assetId,
      }));
    } catch (err: any) {
      setLogoError(err?.message || 'Could not use that image.');
    } finally {
      setLogoBusy(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  }

  async function handleSignatureFile(file: File | undefined) {
    if (!file) return;
    setSignatureError('');
    setSignatureBusy(true);
    try {
      const uploaded = await uploadFileToStorage(file, { purpose: 'SCHOOL_SIGNATURE' });
      setForm((previous: any) => ({
        ...previous,
        signatureUrl: uploaded.url,
        signatureAssetId: uploaded.assetId,
      }));
    } catch (err: any) {
      setSignatureError(err?.message || 'Could not use that image.');
    } finally {
      setSignatureBusy(false);
      if (signatureInputRef.current) signatureInputRef.current.value = '';
    }
  }

  async function handleStampFile(file: File | undefined) {
    if (!file) return;
    setStampError('');
    setStampBusy(true);
    try {
      const uploaded = await uploadFileToStorage(file, { purpose: 'SCHOOL_STAMP' });
      setForm((previous: any) => ({
        ...previous,
        stampUrl: uploaded.url,
        stampAssetId: uploaded.assetId,
      }));
    } catch (err: any) {
      setStampError(err?.message || 'Could not use that image.');
    } finally {
      setStampBusy(false);
      if (stampInputRef.current) stampInputRef.current.value = '';
    }
  }

  useEffect(() => {
    if (!school) return;
    setForm({
      name: school.name || '',
      email: school.email || '',
      phone: school.phone || '',
      address: school.address || '',
      timezone: school.timezone || 'UTC',
      currency: school.currency || 'USD',
      logo: school.logo || '',
      logoAssetId: undefined,
      signatureUrl: school.signatureUrl || '',
      signatureAssetId: undefined,
      principalName: school.principalName || '',
      motto: school.motto || '',
      stampUrl: school.stampUrl || '',
      stampAssetId: undefined,
      backgroundImage: school.backgroundImage || '',
      backgroundAssetId: undefined,
      backgroundPosition: school.backgroundPosition || 'center',
      backgroundOverlay: String(school.backgroundOverlay ?? 78),
      primaryColor: school.primaryColor || '#174d3c',
      secondaryColor: school.secondaryColor || '#c66a4a',
      ...initial,
    });
  }, [school, initial]);

  const setField = (key: string) => (e: any) =>
    setForm((prev: any) => ({ ...prev, [key]: e?.target ? e.target.value : e }));

  const timezoneOptions = useMemo(
    () => withStoredValue(TIMEZONES, form.timezone, 'UTC'),
    [form.timezone],
  );
  const currencyOptions = useMemo(
    () => withStoredValue(CURRENCIES, form.currency, 'USD'),
    [form.currency],
  );
  const backgroundPositionOptions = useMemo(() => {
    const current = (form.backgroundPosition || 'center').trim();
    return BACKGROUND_POSITIONS.some((option) => option.value === current)
      ? BACKGROUND_POSITIONS
      : [{ value: current, label: `${current} (current)` }, ...BACKGROUND_POSITIONS];
  }, [form.backgroundPosition]);

  /** Client-side mirror of the server DTO so a bad value fails fast and in place. */
  function validate(): string {
    if (!form.name?.trim()) return 'School name is required.';
    if (form.email && !EMAIL.test(form.email.trim())) {
      return 'Please enter a valid email address.';
    }
    if (form.website?.trim() && !/^https?:\/\/\S+$/i.test(form.website.trim())) {
      return 'Website must start with http:// or https://.';
    }
    if (form.primaryColor && !HEX_COLOR.test(form.primaryColor.trim())) {
      return 'Primary brand colour must be a six-digit hex value, e.g. #174d3c.';
    }
    if (form.secondaryColor && !HEX_COLOR.test(form.secondaryColor.trim())) {
      return 'Secondary brand colour must be a six-digit hex value, e.g. #c66a4a.';
    }
    if (form.timezone && form.timezone.length > 80) return 'Timezone value is too long.';
    if (form.currency && form.currency.length > 10) return 'Currency code is too long.';
    return '';
  }

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault?.();
    setError('');
    setMessage('');

    const validationError = validate();
    if (validationError) {
      setError(validationError);
      showFeedback('ERROR', validationError);
      return;
    }

    setSaving(true);
    try {
      // Core fields update the School record; the rest are upserted by the
      // API into SchoolSetting (key/value) rows for this school.
      const updated = await apiFetch('/schools/me', {
        method: 'PATCH',
        body: JSON.stringify({
          ...form,
          backgroundOverlay: Math.min(100, Math.max(0, Number(form.backgroundOverlay) || 0)),
        }),
      });
      setSchool((prev: any) => ({
        ...prev,
        ...updated,
        schoolSettings: EXTRA_KEYS.map((key) => ({
          key,
          value: form[key] ?? '',
        })),
      }));
      setMessage('School profile saved successfully.');
      showFeedback('SUCCESS', 'School profile saved.');
      window.dispatchEvent(
        new CustomEvent('schoolma:appearance-updated', {
          detail: { schoolId: school?.id },
        }),
      );
      // Refresh auth memberships so the sidebar shows the new name or logo
      // without a full reload.
      refreshUser().catch(() => undefined);
    } catch (err: any) {
      const text = ApiError.getStandardErrorMessage(err) || 'Unable to save school profile';
      setError(text);
      showFeedback('ERROR', text);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <SettingsLoading label="Loading school profile…" />;
  if (loadError)
    return <SettingsError title="Unable to load profile" message={loadError} onRetry={load} />;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <SettingsPageHeader
        title="School Profile"
        badge="Settings"
        description="Manage your school's identity, branding, contact details and regional settings."
        actions={
          canManage && (
            <Button
              onClick={() => handleSubmit()}
              isLoading={saving}
              leftIcon={<ShieldCheck className="h-4 w-4" />}
            >
              Save Changes
            </Button>
          )
        }
      />

      {!canManage && (
        <Alert type="info" title="View only">
          You have view-only access. Ask a School Administrator to change these details.
        </Alert>
      )}
      {error && <SettingsNotice kind="error" message={error} />}
      {message && <SettingsNotice kind="success" message={message} />}

      <form onSubmit={handleSubmit} className="space-y-6">
        <SettingsSection
          title="Core Identity"
          description="How your school is identified across your school workspace."
          icon={Building2}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="School Name *"
              required
              maxLength={160}
              value={form.name || ''}
              disabled={!canManage}
              onChange={setField('name')}
            />
            <Input label="Registration Code" value={school?.code || ''} disabled />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="School Type"
              maxLength={80}
              value={form.schoolType || ''}
              disabled={!canManage}
              onChange={setField('schoolType')}
              placeholder="e.g. Private Basic School"
            />
            <Input
              label="School Category"
              maxLength={80}
              value={form.schoolCategory || ''}
              disabled={!canManage}
              onChange={setField('schoolCategory')}
              placeholder="e.g. K-12"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="Headteacher / Principal"
              maxLength={120}
              value={form.headteacherName || ''}
              disabled={!canManage}
              onChange={setField('headteacherName')}
            />
            <Input
              label="School Website"
              type="url"
              maxLength={300}
              value={form.website || ''}
              disabled={!canManage}
              onChange={setField('website')}
              placeholder="https://www.example.edu"
              helperText="Must start with http:// or https://"
            />
          </div>
          <div className="flex flex-col gap-4 rounded-surface border border-border bg-muted/40 p-4 sm:flex-row sm:items-center">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-surface border border-border bg-card text-lg font-bold text-primary">
              {form.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={form.logo}
                  alt="School logo preview"
                  className="h-full w-full object-contain p-1"
                />
              ) : (
                <span>{initialsOf(form.name)}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">School logo</p>
              <p className="text-xs leading-snug text-muted-foreground">
                Shown beside your school name in the workspace. A square PNG or JPG works best.
              </p>
              {logoError && (
                <p className="mt-1 text-xs font-semibold text-destructive">{logoError}</p>
              )}
              {canManage && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => logoInputRef.current?.click()}
                    isLoading={logoBusy}
                    leftIcon={<ImagePlus className="h-3.5 w-3.5" />}
                  >
                    {form.logo ? 'Change logo' : 'Upload logo'}
                  </Button>
                  {form.logo && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setForm((previous: any) => ({ ...previous, logo: '', logoAssetId: '' }))
                      }
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              )}
            </div>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => handleLogoFile(event.target.files?.[0])}
            />
          </div>
        </SettingsSection>

        <div id="branding" />
        <SettingsSection
          title="School Appearance & Branding"
          description="Independent brand colours and a dashboard background photograph for this school only."
          icon={Palette}
        >
          <div className="rounded-surface border border-border bg-muted/40 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  School Admin dashboard photograph
                </p>
                <p className="text-xs leading-snug text-muted-foreground">
                  Upload a school building or campus photograph. It is downscaled, softly blurred and
                  covered by a readability overlay. It appears only on the School Admin main
                  dashboard - never on Students, Teachers, Guardians, Attendance, Reports, Settings
                  or other workspace pages.
                </p>
              </div>
              {canManage && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => backgroundInputRef.current?.click()}
                    isLoading={backgroundBusy}
                    leftIcon={<ImagePlus className="h-3.5 w-3.5" />}
                  >
                    {form.backgroundImage ? 'Replace photograph' : 'Upload photograph'}
                  </Button>
                  {form.backgroundImage && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setForm((previous: any) => ({
                          ...previous,
                          backgroundImage: '',
                          backgroundAssetId: '',
                        }))
                      }
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              )}
            </div>
            {backgroundError && (
              <p className="mb-2 text-xs font-semibold text-destructive">{backgroundError}</p>
            )}
            <div className="relative h-44 overflow-hidden rounded-surface border border-border bg-card">
              {form.backgroundImage ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={form.backgroundImage}
                    alt="School background preview"
                    className="h-full w-full scale-[1.02] object-cover blur-[2px]"
                    style={{ objectPosition: form.backgroundPosition || 'center' }}
                  />
                  <div
                    className="absolute inset-0"
                    style={{
                      backgroundColor: `rgba(248, 246, 240, ${(Math.min(100, Math.max(0, Number(form.backgroundOverlay) || 0)) / 100).toFixed(2)})`,
                    }}
                  />
                </>
              ) : (
                <div className="flex h-full items-center justify-center text-xs font-medium text-muted-foreground">
                  No background photograph uploaded for this school
                </div>
              )}
              <div className="absolute inset-0 flex items-center justify-center p-4">
                <div className="flex max-w-sm items-center gap-3 rounded-surface border border-white/60 bg-card/95 px-4 py-3 shadow-xs">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-control text-xs font-bold text-white"
                    style={{ backgroundColor: form.primaryColor || '#174d3c' }}
                  >
                    {form.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={form.logo} alt="" className="h-full w-full object-contain p-0.5" />
                    ) : (
                      initialsOf(form.name)
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-foreground">
                      {form.name || 'Your school'}
                    </span>
                    <span
                      className="block truncate text-overline"
                      style={{ color: form.secondaryColor || '#c66a4a' }}
                    >
                      Dashboard preview
                    </span>
                  </span>
                </div>
              </div>
            </div>
            <input
              ref={backgroundInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => handleBackgroundFile(event.target.files?.[0])}
            />
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Background position"
                value={form.backgroundPosition || 'center'}
                disabled={!canManage || !form.backgroundImage}
                onChange={setField('backgroundPosition')}
                options={backgroundPositionOptions}
                helperText="Choose where the photograph is anchored when it is cropped."
              />
              <div>
                <label
                  htmlFor="background-overlay"
                  className="mb-1 block text-xs font-semibold text-foreground"
                >
                  Overlay opacity:{' '}
                  {Math.min(100, Math.max(0, Number(form.backgroundOverlay) || 0))}%
                </label>
                <input
                  id="background-overlay"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  disabled={!canManage}
                  value={Number(form.backgroundOverlay) || 0}
                  onChange={(event) =>
                    setForm((previous: any) => ({
                      ...previous,
                      backgroundOverlay: event.target.value,
                    }))
                  }
                  className="h-2 w-full cursor-pointer accent-forest-700"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Higher values wash the photograph toward ivory for stronger text contrast.
                </p>
              </div>
            </div>
          </div>

          {/* Preset Theme Selection */}
          <div className="space-y-2">
            <p className="text-overline">Preset Brand Themes</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SCHOOL_THEME_PRESETS.map((preset) => {
                const isSelected =
                  (form.primaryColor || '#174d3c').toLowerCase() === preset.primary.toLowerCase() &&
                  (form.secondaryColor || '#c66a4a').toLowerCase() ===
                    preset.secondary.toLowerCase();
                return (
                  <button
                    key={preset.name}
                    type="button"
                    disabled={!canManage}
                    aria-pressed={isSelected}
                    onClick={() =>
                      setForm((previous: any) => ({
                        ...previous,
                        primaryColor: preset.primary,
                        secondaryColor: preset.secondary,
                      }))
                    }
                    className={`flex items-center gap-2 rounded-surface border p-2 text-left transition-colors ${
                      isSelected
                        ? 'border-primary bg-accent ring-2 ring-ring/30'
                        : 'border-border bg-card hover:bg-muted'
                    }`}
                  >
                    <span className="flex h-5 w-5 shrink-0 overflow-hidden rounded-full border border-border">
                      <span className="h-full w-1/2" style={{ backgroundColor: preset.primary }} />
                      <span className="h-full w-1/2" style={{ backgroundColor: preset.secondary }} />
                    </span>
                    <span className="truncate text-xs font-semibold text-foreground">
                      {preset.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-surface border border-border p-3">
              <p className="mb-2 text-xs font-semibold text-foreground">Primary brand colour</p>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Primary brand colour"
                  disabled={!canManage}
                  value={HEX_COLOR.test(form.primaryColor || '') ? form.primaryColor : '#174d3c'}
                  onChange={setField('primaryColor')}
                  className="h-9 w-12 cursor-pointer rounded-control border border-border bg-card p-1"
                />
                <Input
                  aria-label="Primary colour hex value"
                  disabled={!canManage}
                  value={form.primaryColor || ''}
                  onChange={setField('primaryColor')}
                  placeholder="#174d3c"
                  error={
                    form.primaryColor && !HEX_COLOR.test(form.primaryColor)
                      ? 'Use a six-digit hex value.'
                      : undefined
                  }
                />
              </div>
            </div>
            <div className="rounded-surface border border-border p-3">
              <p className="mb-2 text-xs font-semibold text-foreground">Secondary brand colour</p>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Secondary brand colour"
                  disabled={!canManage}
                  value={
                    HEX_COLOR.test(form.secondaryColor || '') ? form.secondaryColor : '#c66a4a'
                  }
                  onChange={setField('secondaryColor')}
                  className="h-9 w-12 cursor-pointer rounded-control border border-border bg-card p-1"
                />
                <Input
                  aria-label="Secondary colour hex value"
                  disabled={!canManage}
                  value={form.secondaryColor || ''}
                  onChange={setField('secondaryColor')}
                  placeholder="#c66a4a"
                  error={
                    form.secondaryColor && !HEX_COLOR.test(form.secondaryColor)
                      ? 'Use a six-digit hex value.'
                      : undefined
                  }
                />
              </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Branding is stored per school. Report cards and student ID cards keep using the profile,
            logo, signature and stamp configured below.
          </p>
        </SettingsSection>

        <SettingsSection
          title="Printing & Branding"
          description="Used on official report cards and student ID cards."
          icon={PenTool}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="Principal / Head of School"
              maxLength={120}
              value={form.principalName || ''}
              disabled={!canManage}
              onChange={setField('principalName')}
              placeholder="Name printed above the signature"
            />
            <Input
              label="School Motto"
              maxLength={200}
              value={form.motto || ''}
              disabled={!canManage}
              onChange={setField('motto')}
              placeholder="Printed on report cards and ID cards"
            />
          </div>
          <div className="flex flex-col gap-4 rounded-surface border border-border bg-muted/40 p-4 sm:flex-row sm:items-center">
            <div className="flex h-16 w-36 shrink-0 items-center justify-center overflow-hidden rounded-surface border border-border bg-card">
              {form.signatureUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={form.signatureUrl}
                  alt="Principal signature preview"
                  className="h-full w-full object-contain p-2"
                />
              ) : (
                <span className="text-xs font-semibold text-muted-foreground">No signature</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">Principal signature</p>
              <p className="text-xs leading-snug text-muted-foreground">
                A transparent PNG works best. It is printed above the principal&apos;s name on
                report cards.
              </p>
              {signatureError && (
                <p className="mt-1 text-xs font-semibold text-destructive">{signatureError}</p>
              )}
              {canManage && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => signatureInputRef.current?.click()}
                    isLoading={signatureBusy}
                    leftIcon={<ImagePlus className="h-3.5 w-3.5" />}
                  >
                    {form.signatureUrl ? 'Change signature' : 'Upload signature'}
                  </Button>
                  {form.signatureUrl && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setForm((previous: any) => ({ ...previous, signatureUrl: '', signatureAssetId: '' }))
                      }
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              )}
            </div>
            <input
              ref={signatureInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => handleSignatureFile(event.target.files?.[0])}
            />
          </div>
          <div className="flex flex-col gap-4 rounded-surface border border-border bg-muted/40 p-4 sm:flex-row sm:items-center">
            <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-surface border border-border bg-card">
              {form.stampUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={form.stampUrl}
                  alt="School stamp preview"
                  className="h-full w-full object-contain p-2"
                />
              ) : (
                <span className="text-xs font-semibold text-muted-foreground">No stamp</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">Official school stamp</p>
              <p className="text-xs leading-snug text-muted-foreground">
                Optional stamp image printed beside the signature on report cards and ID cards.
              </p>
              {stampError && (
                <p className="mt-1 text-xs font-semibold text-destructive">{stampError}</p>
              )}
              {canManage && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => stampInputRef.current?.click()}
                    isLoading={stampBusy}
                    leftIcon={<ImagePlus className="h-3.5 w-3.5" />}
                  >
                    {form.stampUrl ? 'Change stamp' : 'Upload stamp'}
                  </Button>
                  {form.stampUrl && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                  setForm((previous: any) => ({ ...previous, stampUrl: '', stampAssetId: '' }))
                }
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              )}
            </div>
            <input
              ref={stampInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => handleStampFile(event.target.files?.[0])}
            />
          </div>
        </SettingsSection>

        <SettingsSection
          title="Contact Information"
          description="The public contact details shown on receipts, invitations and reports."
          icon={Mail}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="Public Email"
              type="email"
              value={form.email || ''}
              disabled={!canManage}
              onChange={setField('email')}
            />
            <Input
              label="Primary Phone"
              maxLength={40}
              value={form.phone || ''}
              disabled={!canManage}
              onChange={setField('phone')}
              placeholder="+233 000 000 000"
            />
          </div>
          <Input
            label="Physical Address"
            as="textarea"
            rows={3}
            maxLength={300}
            value={form.address || ''}
            disabled={!canManage}
            onChange={setField('address')}
            placeholder="Full physical address of the campus"
          />
        </SettingsSection>

        <SettingsSection
          title="Regional Settings"
          description="Timezone and currency applied across the school workspace."
          icon={Globe}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Select
              label="Timezone"
              value={form.timezone || 'UTC'}
              disabled={!canManage}
              onChange={setField('timezone')}
              options={timezoneOptions.map((tz) => ({ value: tz, label: tz }))}
              searchable
              placeholder="Choose a timezone"
            />
            <Select
              label="Currency"
              value={form.currency || 'USD'}
              disabled={!canManage}
              onChange={setField('currency')}
              options={currencyOptions.map((code) => ({ value: code, label: code }))}
              searchable
              placeholder="Choose a currency"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Date and time formatting preferences are managed under Settings → Localization &amp;
            Region.
          </p>
        </SettingsSection>

        <SettingsSection
          title="Attendance Schedule"
          description="School start, late arrival and closing times are managed in Attendance Settings."
          icon={CalendarClock}
        >
          <SettingRow
            label="Attendance Settings"
            description="Opening, attendance start, late grace, deadline and closing times, plus guardian notification rules."
            icon={CalendarClock}
            href="/settings/attendance"
            canManage={canManage}
          />
        </SettingsSection>

        <SettingsSection
          title="School Record"
          description="Read-only facts about your school's workspace."
          icon={ShieldCheck}
        >
          <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
            <div className="rounded-surface border border-border p-3">
              <p className="text-overline text-muted-foreground">Status</p>
              <div className="mt-1">
                <StatusBadge status={school?.status} />
              </div>
            </div>
            <div className="rounded-surface border border-border p-3">
              <p className="text-overline text-muted-foreground">Workspace Slug</p>
              <p className="mt-1 break-all font-semibold text-foreground">{school?.slug || '-'}</p>
            </div>
            <div className="rounded-surface border border-border p-3">
              <p className="text-overline text-muted-foreground">Since</p>
              <p className="mt-1 font-semibold text-foreground">
                {school?.createdAt ? new Date(school.createdAt).toLocaleDateString() : '-'}
              </p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Need to review who can change these settings?{' '}
            <Link href="/dashboard/users" className="font-semibold text-primary hover:underline">
              Open Users &amp; Permissions
            </Link>
            .
          </p>
        </SettingsSection>
      </form>
    </div>
  );
}
