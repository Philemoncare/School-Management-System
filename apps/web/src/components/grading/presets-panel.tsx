'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { EDUCATION_LEVEL_OPTIONS, type NamedRef } from './types';
import { CheckCircle2, RefreshCw, Sparkles } from 'lucide-react';

interface Preset {
  code: string;
  name: string;
  educationLevel?: string | null;
  framework?: string | null;
  country?: string | null;
  description?: string | null;
  gradeBands: any[];
  calculationRules?: any;
  isActive?: boolean;
}

function levelLabel(value?: string | null) {
  if (!value) return 'Any level';
  return EDUCATION_LEVEL_OPTIONS.find((option) => option.value === value.toUpperCase())?.label || value;
}

export default function PresetsPanel({
  canManage,
  classes,
  subjects,
  years,
  nonce,
  onApplied,
}: {
  canManage: boolean;
  classes: NamedRef[];
  subjects: NamedRef[];
  years: NamedRef[];
  nonce: number;
  onApplied?: () => void;
}) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [applyPreset, setApplyPreset] = useState<Preset | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/grading/presets');
      setPresets(Array.isArray(data) ? data : []);
    } catch (err) {
      setPresets([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, nonce]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">Ghanaian grading presets</h2>
          <p className="text-xs text-muted-foreground">
            Platform-managed profiles. Applying a preset copies it into a policy, scale and
            assessment structure owned by this school; it never changes platform presets or
            historical results.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void load()}
          disabled={loading}
          leftIcon={<RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />}
        >
          Refresh
        </Button>
      </div>

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={5} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Ghanaian presets could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : presets.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<Sparkles className="h-6 w-6" />}
            title="No presets available"
            description="Ask the platform administrator to seed the Ghanaian grading presets."
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {presets.map((preset) => {
            const rules = preset.calculationRules || {};
            const categories: any[] = Array.isArray(rules.categories) ? rules.categories : [];
            return (
              <Card key={preset.code} className="flex flex-col">
                <div className="flex flex-col gap-2 border-b border-border p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-foreground">{preset.name}</h3>
                      <StatusBadge status={preset.isActive === false ? 'INACTIVE' : 'ACTIVE'} />
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{preset.code}</p>
                    {preset.description && (
                      <p className="mt-1.5 text-sm text-muted-foreground">{preset.description}</p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                      <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                        {levelLabel(preset.educationLevel)}
                      </span>
                      {preset.framework && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                          {preset.framework}
                        </span>
                      )}
                      <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                        {preset.country || 'GH'}
                      </span>
                    </div>
                  </div>
                  {canManage && (
                    <Button
                      size="sm"
                      disabled={preset.isActive === false}
                      onClick={() => setApplyPreset(preset)}
                      leftIcon={<CheckCircle2 className="h-4 w-4" />}
                    >
                      Apply
                    </Button>
                  )}
                </div>

                <div className="grid gap-3 border-b border-border p-4 text-xs sm:grid-cols-2 sm:p-5">
                  <div>
                    <p className="text-overline">Categories & weights</p>
                    <p className="mt-1 text-muted-foreground">
                      {categories.length
                        ? categories
                            .map((category: any) => `${category.label || category.key} ${Number(category.weight)}%`)
                            .join(' · ')
                        : 'Single overall percentage'}
                    </p>
                  </div>
                  <div>
                    <p className="text-overline">Rules</p>
                    <p className="mt-1 text-muted-foreground">
                      Pass mark {rules.passMark ?? 50}% · Missing {rules.missingPolicy || 'INCOMPLETE'} · Absent{' '}
                      {rules.absentPolicy || 'INCOMPLETE'} · GPA {rules.gpa?.enabled ? 'enabled' : 'disabled'}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto p-4 sm:p-5">
                  <table className="min-w-full text-left text-xs">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        <th className="py-1 pr-3 font-semibold">Grade</th>
                        <th className="py-1 pr-3 font-semibold">Range</th>
                        <th className="py-1 pr-3 font-semibold">Points</th>
                        <th className="py-1 pr-3 font-semibold">Classification</th>
                        <th className="py-1 font-semibold">Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {[...(preset.gradeBands || [])]
                        .sort((a, b) => Number(b.minimumPercentage) - Number(a.minimumPercentage))
                        .map((band) => (
                          <tr key={band.grade}>
                            <td className="py-1.5 pr-3 font-semibold text-foreground">{band.grade}</td>
                            <td className="py-1.5 pr-3 text-muted-foreground">
                              {Number(band.minimumPercentage)}-{Number(band.maximumPercentage)}%
                            </td>
                            <td className="py-1.5 pr-3 text-muted-foreground">{band.gradePoint ?? '-'}</td>
                            <td className="py-1.5 pr-3 text-muted-foreground">{band.classification || '-'}</td>
                            <td className="py-1.5 text-muted-foreground">{band.remark || '-'}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {applyPreset && (
        <ApplyPresetModal
          preset={applyPreset}
          classes={classes}
          subjects={subjects}
          years={years}
          onClose={() => setApplyPreset(null)}
          onApplied={() => {
            setApplyPreset(null);
            onApplied?.();
          }}
        />
      )}
    </div>
  );
}

function ApplyPresetModal({
  preset,
  classes,
  subjects,
  years,
  onClose,
  onApplied,
}: {
  preset: Preset;
  classes: NamedRef[];
  subjects: NamedRef[];
  years: NamedRef[];
  onClose: () => void;
  onApplied: () => void;
}) {
  const [form, setForm] = useState({
    name: preset.name,
    educationLevel: preset.educationLevel || '',
    programme: '',
    classId: '',
    subjectId: '',
    academicYearId: '',
    isDefault: 'YES',
    makeDefaultScale: 'YES',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, any> = {
        name: form.name.trim() || undefined,
        educationLevel: form.educationLevel || undefined,
        programme: form.programme.trim() || undefined,
        isDefault: form.isDefault === 'YES',
        makeDefaultScale: form.makeDefaultScale === 'YES',
      };
      if (form.classId) payload.classId = form.classId;
      if (form.subjectId) payload.subjectId = form.subjectId;
      if (form.academicYearId) payload.academicYearId = form.academicYearId;
      await apiFetch(`/grading/presets/${encodeURIComponent(preset.code)}/apply`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showFeedback(
        'SUCCESS',
        `"${preset.name}" applied to this school as a policy, grade scale and assessment structure.`,
      );
      onApplied();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Apply ${preset.name}`}
      description="Creates a school-owned copy. You can customise the copy afterwards without affecting other schools."
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="apply-preset-form" isLoading={saving}>
            Apply preset
          </Button>
        </>
      }
    >
      <form id="apply-preset-form" onSubmit={submit} className="space-y-4">
        {error && (
          <Alert type="error" title="This preset could not be applied">
            {error}
          </Alert>
        )}
        <Alert type="info" compact>
          Applying <strong>{preset.code}</strong> creates a new policy and scale for this school only.
          Existing school policies and historical result snapshots are not overwritten.
        </Alert>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="School policy name"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Select
            label="Education level"
            value={form.educationLevel}
            onChange={(event) => setForm({ ...form, educationLevel: event.target.value })}
            options={[{ value: '', label: 'Use preset default' }, ...EDUCATION_LEVEL_OPTIONS]}
          />
          <Input
            label="Programme"
            placeholder="Optional e.g. General Science"
            value={form.programme}
            onChange={(event) => setForm({ ...form, programme: event.target.value })}
          />
          <Select
            label="Class scope"
            value={form.classId}
            onChange={(event) => setForm({ ...form, classId: event.target.value })}
            options={[
              { value: '', label: 'Whole school' },
              ...classes.map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
          <Select
            label="Subject scope"
            value={form.subjectId}
            onChange={(event) => setForm({ ...form, subjectId: event.target.value })}
            options={[
              { value: '', label: 'All subjects' },
              ...subjects.map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
          <Select
            label="Academic year scope"
            value={form.academicYearId}
            onChange={(event) => setForm({ ...form, academicYearId: event.target.value })}
            options={[
              { value: '', label: 'All academic years' },
              ...years.map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
          <Select
            label="Default policy"
            value={form.isDefault}
            onChange={(event) => setForm({ ...form, isDefault: event.target.value })}
            options={[
              { value: 'YES', label: 'Yes - default for this school' },
              { value: 'NO', label: 'No - scoped alternative' },
            ]}
          />
          <Select
            label="Make scale default"
            value={form.makeDefaultScale}
            onChange={(event) => setForm({ ...form, makeDefaultScale: event.target.value })}
            options={[
              { value: 'YES', label: 'Yes' },
              { value: 'NO', label: 'No' },
            ]}
          />
        </div>
      </form>
    </Modal>
  );
}
