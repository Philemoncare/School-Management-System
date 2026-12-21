'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api/client';
import {
  Flag,
  Loader2,
  Pencil,
  Plus,
  Save,
  Settings,
  ToggleLeft,
  ToggleRight,
  Sliders,
  Sparkles,
  CheckCircle2,
  Code2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';

type Tab = 'settings' | 'features';

const SETTING_TEMPLATES = [
  {
    key: 'platform.branding',
    label: 'Branding & Identity',
    value: {
      appName: 'SchooMA Workspace',
      supportEmail: 'support@schooma.com',
      portalUrl: 'https://app.schooma.com',
      logoUrl: '',
    },
  },
  {
    key: 'platform.security',
    label: 'Security Policies',
    value: {
      sessionTimeoutMinutes: 60,
      maxFailedLogins: 5,
      requireMfaForAdmins: false,
    },
  },
  {
    key: 'platform.limits',
    label: 'Tenant Quotas & Limits',
    value: {
      defaultTrialDays: 14,
      defaultSmsCredits: 100,
      maxStudentsPerSchool: 5000,
      maxStorageGb: 50,
    },
  },
  {
    key: 'platform.email',
    label: 'SMTP / Email Defaults',
    value: {
      senderName: 'SchooMA Platform',
      senderEmail: 'notifications@schooma.com',
    },
  },
];

const FEATURE_TEMPLATES = [
  {
    name: 'FEATURE_GUARDIAN_MESSAGING',
    description: 'Parent and guardian SMS broadcast and direct messaging hub.',
    isEnabled: true,
    allSchools: true,
  },
  {
    name: 'FEATURE_ONLINE_PAYMENTS',
    description: 'Integrated Mobile Money and Card fee collection checkout.',
    isEnabled: true,
    allSchools: true,
  },
  {
    name: 'FEATURE_STUDENT_PORTAL',
    description: 'Student terminal report checking and academic result portal.',
    isEnabled: false,
    allSchools: false,
  },
  {
    name: 'FEATURE_AI_ASSESSMENTS',
    description: 'Automated report card comments and academic analytics.',
    isEnabled: false,
    allSchools: false,
  },
];

export default function PlatformSettingsPage() {
  const pathname = usePathname();
  const router = useRouter();
  const [tab, setTabState] = useState<Tab>(() =>
    pathname?.endsWith('/features') ? 'features' : 'settings',
  );
  const [settings, setSettings] = useState<any[]>([]);
  const [features, setFeatures] = useState<any[]>([]);
  const [schools, setSchools] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const [settingModal, setSettingModal] = useState(false);
  const [settingForm, setSettingForm] = useState({ key: '', value: '{\n  \n}', reason: '' });
  const [editingSetting, setEditingSetting] = useState<any>(null);

  const [featureModal, setFeatureModal] = useState(false);
  const [editingFeature, setEditingFeature] = useState<any>(null);
  const [featureForm, setFeatureForm] = useState<any>({ name: '', description: '', isEnabled: false, allSchools: false, schoolIds: [] });

  useEffect(() => {
    setTabState(pathname?.endsWith('/features') ? 'features' : 'settings');
  }, [pathname]);

  useEffect(() => {
    loadAll();
  }, []);

  const setTab = (next: Tab) => {
    setTabState(next);
    router.replace(
      next === 'features' ? '/super-admin/settings/features' : '/super-admin/settings',
    );
  };

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [settingsData, featuresData, schoolsData] = await Promise.all([
        apiFetch('/super-admin/settings/platform'),
        apiFetch('/super-admin/settings/features'),
        apiFetch('/super-admin/schools?take=100'),
      ]);
      setSettings(settingsData);
      setFeatures(featuresData);
      setSchools(schoolsData.items || []);
    } catch (err: any) {
      setError(err.message || 'Unable to load platform settings');
    } finally {
      setLoading(false);
    }
  }

  function openSetting(setting?: any) {
    setEditingSetting(setting || null);
    setSettingForm({
      key: setting?.key || '',
      value: JSON.stringify(setting?.value ?? {}, null, 2),
      reason: '',
    });
    setError('');
    setSettingModal(true);
  }

  function applySettingTemplate(template: typeof SETTING_TEMPLATES[0]) {
    setSettingForm({
      key: template.key,
      value: JSON.stringify(template.value, null, 2),
      reason: `Initial configuration derived from ${template.label} template`,
    });
  }

  async function saveSetting() {
    if (!settingForm.key.trim()) return setError('A setting key is required.');
    let parsed: any;
    try {
      parsed = JSON.parse(settingForm.value);
    } catch {
      return setError('Setting value must be valid JSON.');
    }
    setBusy('setting');
    setError('');
    try {
      await apiFetch(`/super-admin/settings/platform/${encodeURIComponent(settingForm.key.trim())}`, {
        method: 'PUT',
        body: JSON.stringify({ value: parsed, changeReason: settingForm.reason || undefined }),
      });
      setSettingModal(false);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Unable to save setting');
    } finally {
      setBusy('');
    }
  }

  function openFeature(feature?: any) {
    setEditingFeature(feature || null);
    setFeatureForm(feature
      ? {
          name: feature.name,
          description: feature.description || '',
          isEnabled: feature.isEnabled,
          allSchools: feature.allSchools,
          schoolIds: feature.schoolIds || [],
        }
      : { name: '', description: '', isEnabled: false, allSchools: false, schoolIds: [] });
    setError('');
    setFeatureModal(true);
  }

  function applyFeatureTemplate(template: typeof FEATURE_TEMPLATES[0]) {
    setFeatureForm({
      name: template.name,
      description: template.description,
      isEnabled: template.isEnabled,
      allSchools: template.allSchools,
      schoolIds: [],
    });
  }

  async function saveFeature() {
    if (!featureForm.name.trim()) return setError('A feature name is required.');
    setBusy('feature');
    setError('');
    try {
      if (editingFeature) {
        await apiFetch(`/super-admin/settings/features/${editingFeature.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            description: featureForm.description,
            isEnabled: featureForm.isEnabled,
            allSchools: featureForm.allSchools,
            schoolIds: featureForm.allSchools ? [] : featureForm.schoolIds,
          }),
        });
      } else {
        await apiFetch('/super-admin/settings/features', {
          method: 'POST',
          body: JSON.stringify({
            ...featureForm,
            schoolIds: featureForm.allSchools ? [] : featureForm.schoolIds,
          }),
        });
      }
      setFeatureModal(false);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Unable to save feature flag');
    } finally {
      setBusy('');
    }
  }

  async function toggleFeature(feature: any) {
    setBusy(feature.id);
    setError('');
    try {
      await apiFetch(`/super-admin/settings/features/${feature.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isEnabled: !feature.isEnabled }),
      });
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Unable to toggle feature flag');
    } finally {
      setBusy('');
    }
  }

  function toggleSchool(id: string) {
    setFeatureForm((current: any) => ({
      ...current,
      schoolIds: current.schoolIds.includes(id)
        ? current.schoolIds.filter((schoolId: string) => schoolId !== id)
        : [...current.schoolIds, id],
    }));
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Sliders className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Platform Configuration Engine
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Platform Settings & Feature Flags
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Versioned system parameters, tenant feature flags, and global platform toggles.
          </p>
        </div>
        <Button onClick={() => tab === 'settings' ? openSetting() : openFeature()} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs shrink-0">
          <Plus size={16} /> {tab === 'settings' ? 'Add Setting' : 'Create Feature Flag'}
        </Button>
      </div>

      {error && !settingModal && !featureModal && <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">{error}</div>}

      {/* Tabs */}
      <div className="flex w-fit gap-1 rounded-2xl border border-warm-200/80 bg-card p-1.5 shadow-2xs">
        <button onClick={() => setTab('settings')} className={`rounded-xl px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition-colors ${tab === 'settings' ? 'bg-forest-700 text-white shadow-2xs' : 'text-muted-foreground hover:text-foreground'}`}>
          Platform Settings ({settings.length})
        </button>
        <button onClick={() => setTab('features')} className={`rounded-xl px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition-colors ${tab === 'features' ? 'bg-forest-700 text-white shadow-2xs' : 'text-muted-foreground hover:text-foreground'}`}>
          Feature Flags ({features.length})
        </button>
      </div>

      {loading ? (
        <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
          <Loader2 className="animate-spin text-forest-700" size={24} /> Loading configuration…
        </div>
      ) : tab === 'settings' ? (
        settings.length > 0 ? (
          <div className="overflow-x-auto rounded-3xl border border-warm-200/80 bg-card shadow-xs">
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Setting Key</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">JSON Parameter Value</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Last Updated</th>
                  <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {settings.map((setting) => (
                  <tr key={setting.key} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4 font-mono text-xs font-black text-foreground">{setting.key}</td>
                    <td className="px-5 py-4">
                      <pre className="max-w-md overflow-x-auto rounded-2xl bg-muted/40 p-3 font-mono text-[11px] font-bold text-foreground border border-warm-200/40">
                        {JSON.stringify(setting.value, null, 2)}
                      </pre>
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-muted-foreground">{new Date(setting.updatedAt).toLocaleString()}</td>
                    <td className="px-5 py-4 text-right">
                      <Button variant="ghost" size="sm" onClick={() => openSetting(setting)} className="p-2 rounded-xl text-muted-foreground hover:text-forest-700">
                        <Pencil size={15} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-3xl border border-warm-200/80 bg-card p-8 sm:p-12 text-center space-y-5 shadow-xs">
            <div className="w-14 h-14 rounded-2xl bg-forest-50 border border-forest-200 text-forest-700 flex items-center justify-center mx-auto shadow-2xs">
              <Sliders size={28} />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h3 className="text-lg font-black tracking-tight text-foreground">No Platform Settings Stored Yet</h3>
              <p className="text-xs text-muted-foreground font-medium leading-relaxed">
                Establish global system parameters like branding defaults, security timeout rules, tenant quotas, or notification defaults.
              </p>
            </div>

            <div className="pt-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground mb-3">Quick Template Presets</p>
              <div className="flex flex-wrap justify-center gap-2 max-w-2xl mx-auto">
                {SETTING_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.key}
                    type="button"
                    onClick={() => {
                      applySettingTemplate(tmpl);
                      setSettingModal(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-2xl border border-warm-200/80 bg-muted/30 hover:bg-forest-50 hover:border-forest-200 hover:text-forest-900 transition-colors text-xs font-bold text-foreground shadow-2xs"
                  >
                    <Sparkles size={13} className="text-forest-700 shrink-0" />
                    <span>{tmpl.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3">
              <Button onClick={() => openSetting()} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs">
                <Plus size={16} /> Create Custom Setting
              </Button>
            </div>
          </div>
        )
      ) : features.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {features.map((feature) => (
            <div key={feature.id} className="rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="rounded-2xl bg-forest-50 p-3 text-forest-800 border border-forest-200/60 shadow-2xs">
                  <Flag size={20} />
                </div>
                <button onClick={() => toggleFeature(feature)} disabled={busy === feature.id} className={`transition disabled:opacity-40 ${feature.isEnabled ? 'text-emerald-600' : 'text-muted-foreground/40'}`} title="Toggle feature">
                  {busy === feature.id ? <Loader2 size={24} className="animate-spin text-forest-700" /> : feature.isEnabled ? <ToggleRight size={32} /> : <ToggleLeft size={32} />}
                </button>
              </div>

              <div>
                <p className="font-mono text-xs font-black text-foreground">{feature.name}</p>
                <p className="mt-1 text-xs font-medium text-muted-foreground min-h-[32px] leading-relaxed">{feature.description || 'No description provided.'}</p>
              </div>

              <div className="pt-3 border-t border-warm-200/60 flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                  {feature.allSchools ? 'All schools' : feature.schoolIds?.length ? `${feature.schoolIds.length} schools targeted` : 'No schools'}
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                  feature.isEnabled ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-muted text-muted-foreground border-warm-200'
                }`}>
                  {feature.isEnabled ? 'Active' : 'Disabled'}
                </span>
              </div>

              <Button variant="outline" size="sm" className="w-full font-bold rounded-xl" onClick={() => openFeature(feature)} leftIcon={<Pencil size={13} />}>
                Edit Rollout Target
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-3xl border border-warm-200/80 bg-card p-8 sm:p-12 text-center space-y-5 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-forest-50 border border-forest-200 text-forest-700 flex items-center justify-center mx-auto shadow-2xs">
            <Flag size={28} />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-lg font-black tracking-tight text-foreground">No Feature Flags Configured</h3>
            <p className="text-xs text-muted-foreground font-medium leading-relaxed">
              Create feature flags to control module availability globally across all schools or target specific school IDs.
            </p>
          </div>

          <div className="pt-2">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground mb-3">Feature Flag Templates</p>
            <div className="flex flex-wrap justify-center gap-2 max-w-2xl mx-auto">
              {FEATURE_TEMPLATES.map((tmpl) => (
                <button
                  key={tmpl.name}
                  type="button"
                  onClick={() => {
                    applyFeatureTemplate(tmpl);
                    setFeatureModal(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-2xl border border-warm-200/80 bg-muted/30 hover:bg-forest-50 hover:border-forest-200 hover:text-forest-900 transition-colors text-xs font-bold text-foreground shadow-2xs"
                >
                  <Sparkles size={13} className="text-forest-700 shrink-0" />
                  <span>{tmpl.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3">
            <Button onClick={() => openFeature()} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs">
              <Plus size={16} /> Create Feature Flag
            </Button>
          </div>
        </div>
      )}

      {/* Setting Modal */}
      <Modal
        isOpen={settingModal}
        onClose={() => setSettingModal(false)}
        title={editingSetting ? `Edit ${editingSetting.key}` : 'Add Platform Setting'}
        footerActions={
          <>
            <Button variant="outline" onClick={() => setSettingModal(false)}>Cancel</Button>
            <Button onClick={saveSetting} isLoading={busy === 'setting'} className="bg-forest-700 text-white font-bold" leftIcon={<Save size={15} />}>
              Save Setting
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {!editingSetting && (
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground mb-2">Preset Templates</p>
              <div className="flex flex-wrap gap-2">
                {SETTING_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.key}
                    type="button"
                    onClick={() => applySettingTemplate(tmpl)}
                    className="px-2.5 py-1 rounded-xl border border-warm-200/80 bg-muted/30 hover:bg-forest-50 hover:border-forest-200 text-[11px] font-bold text-foreground transition-colors"
                  >
                    {tmpl.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Input label="Setting Key *" value={settingForm.key} disabled={!!editingSetting} onChange={(e) => setSettingForm({ ...settingForm, key: e.target.value })} placeholder="e.g. platform.branding" />
          <div>
            <label className="ml-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Value (JSON) *</label>
            <textarea value={settingForm.value} onChange={(e) => setSettingForm({ ...settingForm, value: e.target.value })} rows={8} className="mt-1.5 w-full rounded-2xl border border-warm-200/80 bg-card p-3 font-mono text-xs text-foreground outline-hidden focus:border-forest-600 focus:ring-2 focus:ring-forest-600/15 shadow-2xs" />
          </div>
          <Input label="Change reason (audited)" value={settingForm.reason} onChange={(e) => setSettingForm({ ...settingForm, reason: e.target.value })} placeholder="Why is this setting changing?" />
        </div>
      </Modal>

      {/* Feature Modal */}
      <Modal
        isOpen={featureModal}
        onClose={() => setFeatureModal(false)}
        title={editingFeature ? `Edit ${editingFeature.name}` : 'Create Feature Flag'}
        size="lg"
        footerActions={
          <>
            <Button variant="outline" onClick={() => setFeatureModal(false)}>Cancel</Button>
            <Button onClick={saveFeature} isLoading={busy === 'feature'} className="bg-forest-700 text-white font-bold">
              {editingFeature ? 'Save Rollout' : 'Create Flag'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {!editingFeature && (
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground mb-2">Preset Templates</p>
              <div className="flex flex-wrap gap-2">
                {FEATURE_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.name}
                    type="button"
                    onClick={() => applyFeatureTemplate(tmpl)}
                    className="px-2.5 py-1 rounded-xl border border-warm-200/80 bg-muted/30 hover:bg-forest-50 hover:border-forest-200 text-[11px] font-bold text-foreground transition-colors"
                  >
                    {tmpl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Feature Name *" value={featureForm.name} disabled={!!editingFeature} onChange={(e) => setFeatureForm({ ...featureForm, name: e.target.value.toUpperCase() })} placeholder="NEW_FEATURE" />
            <Input label="Description" value={featureForm.description} onChange={(e) => setFeatureForm({ ...featureForm, description: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
              <input type="checkbox" checked={featureForm.isEnabled} onChange={(e) => setFeatureForm({ ...featureForm, isEnabled: e.target.checked })} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
              <span className="text-xs font-bold text-foreground">Feature Enabled</span>
            </label>
            <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
              <input type="checkbox" checked={featureForm.allSchools} onChange={(e) => setFeatureForm({ ...featureForm, allSchools: e.target.checked })} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
              <span className="text-xs font-bold text-foreground">Roll out to All Schools</span>
            </label>
          </div>
          {!featureForm.allSchools && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Targeted Schools ({featureForm.schoolIds.length})</p>
              <div className="grid max-h-52 grid-cols-1 sm:grid-cols-2 gap-1.5 overflow-y-auto rounded-2xl border border-warm-200/80 p-2.5 bg-muted/20">
                {schools.map((school) => (
                  <label key={school.id} className="flex cursor-pointer items-center gap-2 rounded-xl p-2 bg-card hover:bg-muted/60 transition-colors">
                    <input type="checkbox" checked={featureForm.schoolIds.includes(school.id)} onChange={() => toggleSchool(school.id)} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
                    <span className="truncate text-xs font-bold text-foreground">{school.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
