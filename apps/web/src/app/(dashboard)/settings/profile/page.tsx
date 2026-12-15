'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  SettingsError,
  SettingsLoading,
  SettingsNotice,
  SettingsPageHeader,
  SettingsSection,
  useSettingsAccess,
} from '@/components/settings/settings-ui';
import { Building2, Mail, Globe, ShieldCheck, ImagePlus, Loader2, Trash2, PenTool, Palette } from 'lucide-react';
import { backgroundToDataUrl, fileToDataUrl, initialsOf } from '@/lib/image';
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
  'Africa/Accra',
  'Africa/Lagos',
  'Africa/Nairobi',
  'America/New_York',
];

const CURRENCIES = ['USD', 'GHS', 'NGN', 'KES', 'EUR', 'GBP'];

/**
 * Shape the form starts in, before the school has loaded.
 *
 * Every control below is rendered with `value={form.<key>}`, so a missing key
 * means React sees an undefined value and treats the field as uncontrolled. The
 * moment the school arrives the same field gets a string, and React rejects that
 * uncontrolled-to-controlled switch. Keeping the keys present with empty values
 * means the input is controlled for its whole life.
 */
const EMPTY_FORM: Record<string, string> = EXTRA_KEYS.reduce(
  (acc, key) => ({ ...acc, [key]: '' }),
  {
    name: '',
    email: '',
    phone: '',
    address: '',
    timezone: 'UTC',
    currency: 'USD',
    logo: '',
    signatureUrl: '',
    principalName: '',
    motto: '',
    stampUrl: '',
    backgroundImage: '',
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
      .catch((err) => setLoadError(err.message || 'Unable to load school profile'))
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
      const dataUrl = await backgroundToDataUrl(file);
      setForm((previous: any) => ({ ...previous, backgroundImage: dataUrl }));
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
      const dataUrl = await fileToDataUrl(file, { maxSize: 256, quality: 0.9 });
      setForm((previous: any) => ({ ...previous, logo: dataUrl }));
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
      // Signatures are wide, so keep more width than the square logo.
      const dataUrl = await fileToDataUrl(file, { maxSize: 480, quality: 0.9 });
      setForm((previous: any) => ({ ...previous, signatureUrl: dataUrl }));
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
      const dataUrl = await fileToDataUrl(file, { maxSize: 320, quality: 0.9 });
      setForm((previous: any) => ({ ...previous, stampUrl: dataUrl }));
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
      signatureUrl: school.signatureUrl || '',
      principalName: school.principalName || '',
      motto: school.motto || '',
      stampUrl: school.stampUrl || '',
      backgroundImage: school.backgroundImage || '',
      backgroundPosition: school.backgroundPosition || 'center',
      backgroundOverlay: String(school.backgroundOverlay ?? 78),
      primaryColor: school.primaryColor || '#174d3c',
      secondaryColor: school.secondaryColor || '#c66a4a',
      ...initial,
    });
  }, [school, initial]);

  const setField = (key: string) => (e: any) =>
    setForm((prev: any) => ({ ...prev, [key]: e?.target ? e.target.value : e }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!form.name?.trim()) {
      setError('School name is required.');
      return;
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      setError('Please enter a valid email address.');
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
      window.dispatchEvent(
        new CustomEvent('schoolma:appearance-updated', {
          detail: { schoolId: school?.id },
        }),
      );
      // Refresh auth memberships so the sidebar shows the new name or logo
      // without a full reload.
      refreshUser().catch(() => undefined);
    } catch (err: any) {
      setError(err.message || 'Unable to save school profile');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <SettingsLoading label="Loading school profile…" />;
  if (loadError)
    return <SettingsError title="Unable to load profile" message={loadError} onRetry={load} />;

  const statusVariant =
    school?.status === 'ACTIVE'
      ? 'success'
      : school?.status === 'SUSPENDED'
        ? 'error'
        : 'warning';

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <SettingsPageHeader
        title="School Profile"
        description="Manage your school's identity, contact details and regional settings."
        actions={
          canManage && (
            <Button
              onClick={handleSubmit}
              isLoading={saving}
              leftIcon={<ShieldCheck className="w-4 h-4" />}
            >
              Save Changes
            </Button>
          )
        }
      />

      {!canManage && (
        <div className="rounded-xl border border-warm-200 bg-ivory-50 p-4 text-sm font-medium text-warm-600">
          You have view-only access. Ask a School Administrator to change these details.
        </div>
      )}
      {error && <SettingsNotice kind="error" message={error} />}
      {message && <SettingsNotice kind="success" message={message} />}

      <form onSubmit={handleSubmit} className="space-y-6">
        <SettingsSection
          title="Core Identity"
          description="How your school is identified across your school workspace."
          icon={Building2}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="School Name *"
              value={form.name || ''}
              disabled={!canManage}
              onChange={setField('name')}
            />
            <Input label="Registration Code" value={school?.code || ''} disabled />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="School Type"
              value={form.schoolType || ''}
              disabled={!canManage}
              onChange={setField('schoolType')}
              placeholder="e.g. Private Basic School"
            />
            <Input
              label="School Category"
              value={form.schoolCategory || ''}
              disabled={!canManage}
              onChange={setField('schoolCategory')}
              placeholder="e.g. K-12"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Headteacher / Principal"
              value={form.headteacherName || ''}
              disabled={!canManage}
              onChange={setField('headteacherName')}
            />
            <Input
              label="School Website"
              type="url"
              value={form.website || ''}
              disabled={!canManage}
              onChange={setField('website')}
              placeholder="https://www.example.edu"
            />
          </div>
          <div className="flex flex-col gap-4 rounded-2xl border border-warm-200 bg-ivory-50 p-4 sm:flex-row sm:items-center">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-warm-200 bg-card text-lg font-bold text-forest-800">
              {form.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={form.logo} alt="School logo preview" className="h-full w-full object-contain p-1" />
              ) : (
                <span>{initialsOf(form.name)}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-charcoal-900">School logo</p>
              <p className="text-[11px] leading-snug text-warm-500">
                Shown beside your school name in the workspace. A square PNG or JPG works best.
              </p>
              {logoError && <p className="mt-1 text-[11px] font-semibold text-danger-600">{logoError}</p>}
              {canManage && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    disabled={logoBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 bg-card px-3 py-1.5 text-xs font-semibold text-charcoal-900 transition hover:bg-warm-50 disabled:opacity-60"
                  >
                    {logoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                    {form.logo ? 'Change logo' : 'Upload logo'}
                  </button>
                  {form.logo && (
                    <button
                      type="button"
                      onClick={() => setForm((previous: any) => ({ ...previous, logo: '' }))}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-warm-500 transition hover:text-danger-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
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
          <div className="rounded-2xl border border-warm-200 bg-ivory-50 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-charcoal-900">School Admin dashboard photograph</p>
                <p className="text-[11px] leading-snug text-warm-500">
                  Upload a school building or campus photograph. It is downscaled, softly blurred and
                  covered by a readability overlay. It appears only on the School Admin main
                  dashboard — never on Students, Teachers, Guardians, Attendance, Reports, Settings
                  or other workspace pages.
                </p>
              </div>
              {canManage && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => backgroundInputRef.current?.click()}
                    disabled={backgroundBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 bg-card px-3 py-1.5 text-xs font-semibold text-charcoal-900 transition hover:bg-warm-50 disabled:opacity-60"
                  >
                    {backgroundBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" />
                    )}
                    {form.backgroundImage ? 'Replace photograph' : 'Upload photograph'}
                  </button>
                  {form.backgroundImage && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((previous: any) => ({ ...previous, backgroundImage: '' }))
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-warm-500 transition hover:text-danger-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  )}
                </div>
              )}
            </div>
            {backgroundError && (
              <p className="mb-2 text-[11px] font-semibold text-danger-600">{backgroundError}</p>
            )}
            <div className="relative h-44 overflow-hidden rounded-2xl border border-warm-200 bg-card">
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
                <div className="flex h-full items-center justify-center text-xs font-medium text-warm-400">
                  No background photograph uploaded for this school
                </div>
              )}
              <div className="absolute inset-0 flex items-center justify-center p-4">
                <div className="flex max-w-sm items-center gap-3 rounded-2xl border border-white/60 bg-card/95 px-4 py-3 shadow-sm">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl text-xs font-bold text-white"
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
                    <span className="block truncate text-sm font-bold text-charcoal-900">
                      {form.name || 'Your school'}
                    </span>
                    <span
                      className="block truncate text-[10px] font-semibold uppercase tracking-wider"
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
              >
                <option value="center">Center</option>
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="left">Left</option>
                <option value="right">Right</option>
                <option value="left top">Top left</option>
                <option value="right top">Top right</option>
                <option value="left bottom">Bottom left</option>
                <option value="right bottom">Bottom right</option>
              </Select>
              <div>
                <label className="mb-1 block text-xs font-semibold text-charcoal-800">
                  Overlay opacity: {Math.min(100, Math.max(0, Number(form.backgroundOverlay) || 0))}%
                </label>
                <input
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
                <p className="mt-1 text-[11px] text-warm-500">
                  Higher values wash the photograph toward ivory for stronger text contrast.
                </p>
              </div>
            </div>
          </div>

          {/* Preset Theme Selection */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-charcoal-800">
              Preset Brand Themes
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SCHOOL_THEME_PRESETS.map((preset) => {
                const isSelected =
                  (form.primaryColor || '#174d3c').toLowerCase() === preset.primary.toLowerCase() &&
                  (form.secondaryColor || '#c66a4a').toLowerCase() === preset.secondary.toLowerCase();
                return (
                  <button
                    key={preset.name}
                    type="button"
                    disabled={!canManage}
                    onClick={() =>
                      setForm((previous: any) => ({
                        ...previous,
                        primaryColor: preset.primary,
                        secondaryColor: preset.secondary,
                      }))
                    }
                    className={`flex items-center gap-2 rounded-xl border p-2 text-left transition-all ${
                      isSelected
                        ? 'border-forest-700 bg-forest-50/60 ring-2 ring-forest-600/30'
                        : 'border-warm-200 bg-card hover:border-warm-300'
                    }`}
                  >
                    <div className="flex h-5 w-5 shrink-0 overflow-hidden rounded-full border border-warm-200">
                      <span className="h-full w-1/2" style={{ backgroundColor: preset.primary }} />
                      <span className="h-full w-1/2" style={{ backgroundColor: preset.secondary }} />
                    </div>
                    <span className="truncate text-[11px] font-bold text-charcoal-800">{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-warm-200 p-3">
              <label className="mb-2 block text-xs font-semibold text-charcoal-800">
                Primary brand colour
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Primary brand colour"
                  disabled={!canManage}
                  value={form.primaryColor || '#174d3c'}
                  onChange={setField('primaryColor')}
                  className="h-9 w-12 cursor-pointer rounded-lg border border-warm-200 bg-card p-1"
                />
                <Input
                  aria-label="Primary colour hex value"
                  disabled={!canManage}
                  value={form.primaryColor || ''}
                  onChange={setField('primaryColor')}
                  placeholder="#174d3c"
                />
              </div>
            </div>
            <div className="rounded-xl border border-warm-200 p-3">
              <label className="mb-2 block text-xs font-semibold text-charcoal-800">
                Secondary brand colour
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Secondary brand colour"
                  disabled={!canManage}
                  value={form.secondaryColor || '#c66a4a'}
                  onChange={setField('secondaryColor')}
                  className="h-9 w-12 cursor-pointer rounded-lg border border-warm-200 bg-card p-1"
                />
                <Input
                  aria-label="Secondary colour hex value"
                  disabled={!canManage}
                  value={form.secondaryColor || ''}
                  onChange={setField('secondaryColor')}
                  placeholder="#c66a4a"
                />
              </div>
            </div>
          </div>
          <p className="text-[11px] text-warm-500">
            Branding is stored per school. Report cards and student ID cards keep using the profile,
            logo, signature and stamp configured below.
          </p>
        </SettingsSection>

        <SettingsSection
          title="Printing & Branding"
          description="Used on official report cards and student ID cards."
          icon={PenTool}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Principal / Head of School"
              value={form.principalName || ''}
              disabled={!canManage}
              onChange={setField('principalName')}
              placeholder="Name printed above the signature"
            />
            <Input
              label="School Motto"
              value={form.motto || ''}
              disabled={!canManage}
              onChange={setField('motto')}
              placeholder="Printed on report cards and ID cards"
            />
          </div>
          <div className="flex flex-col gap-4 rounded-2xl border border-warm-200 bg-ivory-50 p-4 sm:flex-row sm:items-center">
            <div className="flex h-16 w-36 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-warm-200 bg-card">
              {form.signatureUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={form.signatureUrl}
                  alt="Principal signature preview"
                  className="h-full w-full object-contain p-2"
                />
              ) : (
                <span className="text-[11px] font-semibold text-warm-400">No signature</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-charcoal-900">Principal signature</p>
              <p className="text-[11px] leading-snug text-warm-500">
                A transparent PNG works best. It is printed above the principal&apos;s name on
                report cards.
              </p>
              {signatureError && (
                <p className="mt-1 text-[11px] font-semibold text-danger-600">{signatureError}</p>
              )}
              {canManage && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => signatureInputRef.current?.click()}
                    disabled={signatureBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 bg-card px-3 py-1.5 text-xs font-semibold text-charcoal-900 transition hover:bg-warm-50 disabled:opacity-60"
                  >
                    {signatureBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" />
                    )}
                    {form.signatureUrl ? 'Change signature' : 'Upload signature'}
                  </button>
                  {form.signatureUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((previous: any) => ({ ...previous, signatureUrl: '' }))
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-warm-500 transition hover:text-danger-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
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
          <div className="flex flex-col gap-4 rounded-2xl border border-warm-200 bg-ivory-50 p-4 sm:flex-row sm:items-center">
            <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-warm-200 bg-card">
              {form.stampUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={form.stampUrl} alt="School stamp preview" className="h-full w-full object-contain p-2" />
              ) : (
                <span className="text-[11px] font-semibold text-warm-400">No stamp</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-charcoal-900">Official school stamp</p>
              <p className="text-[11px] leading-snug text-warm-500">
                Optional stamp image printed beside the signature on report cards and ID cards.
              </p>
              {stampError && <p className="mt-1 text-[11px] font-semibold text-danger-600">{stampError}</p>}
              {canManage && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => stampInputRef.current?.click()}
                    disabled={stampBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 bg-card px-3 py-1.5 text-xs font-semibold text-charcoal-900 transition hover:bg-warm-50 disabled:opacity-60"
                  >
                    {stampBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                    {form.stampUrl ? 'Change stamp' : 'Upload stamp'}
                  </button>
                  {form.stampUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((previous: any) => ({ ...previous, stampUrl: '' }))}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-warm-500 transition hover:text-danger-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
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
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Public Email"
              type="email"
              value={form.email || ''}
              disabled={!canManage}
              onChange={setField('email')}
            />
            <Input
              label="Primary Phone"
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
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Select
              label="Timezone"
              value={form.timezone || 'UTC'}
              disabled={!canManage}
              onChange={setField('timezone')}
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </Select>
            <Select
              label="Currency"
              value={form.currency || 'USD'}
              disabled={!canManage}
              onChange={setField('currency')}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
          <p className="text-[11px] text-warm-500">
            Date and time formatting preferences are managed under Settings → Localization &amp;
            Region.
          </p>
        </SettingsSection>

        <SettingsSection
          title="Attendance Schedule"
          description="School start, late arrival and closing times are managed in Attendance Settings."
          icon={Globe}
        >
          <p className="text-xs font-medium text-warm-600">
            Open{' '}
            <a
              href="/settings/attendance"
              className="font-bold text-forest-700 underline underline-offset-2 hover:text-forest-900"
            >
              Attendance Settings
            </a>{' '}
            to change opening, attendance start, late grace, deadline and closing times, or guardian
            notification rules.
          </p>
        </SettingsSection>

        <SettingsSection
          title="School Record"
          description="Read-only facts about your school's workspace."
          icon={ShieldCheck}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div className="p-3 rounded-lg border border-warm-200">
              <p className="text-[10px] uppercase font-bold text-warm-400">Status</p>
              <Badge variant={statusVariant} className="mt-1">
                {school?.status || 'UNKNOWN'}
              </Badge>
            </div>
            <div className="p-3 rounded-lg border border-warm-200">
              <p className="text-[10px] uppercase font-bold text-warm-400">Workspace Slug</p>
              <p className="mt-1 font-semibold text-charcoal-900 break-all">
                {school?.slug || '—'}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-warm-200">
              <p className="text-[10px] uppercase font-bold text-warm-400">Since</p>
              <p className="mt-1 font-semibold text-charcoal-900">
                {school?.createdAt ? new Date(school.createdAt).toLocaleDateString() : '—'}
              </p>
            </div>
          </div>
        </SettingsSection>
      </form>
    </div>
  );
}
