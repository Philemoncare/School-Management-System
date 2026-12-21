'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Textarea } from '@/components/ui/textarea';
import { EDUCATION_LEVEL_OPTIONS, type NamedRef } from './types';
import { Eye, PencilLine, Plus, RefreshCw, ShieldCheck } from 'lucide-react';

interface Policy {
  id: string;
  name: string;
  description?: string | null;
  framework?: string | null;
  presetCode?: string | null;
  educationLevel?: string | null;
  programme?: string | null;
  classId?: string | null;
  subjectId?: string | null;
  academicYearId?: string | null;
  isDefault?: boolean;
  status?: boolean;
  version?: number;
  calculationRules?: any;
  scales?: Array<{ id: string; name: string; code: string }>;
}

function levelLabel(value?: string | null) {
  if (!value) return 'Any level';
  const match = EDUCATION_LEVEL_OPTIONS.find((option) => option.value === value.toUpperCase());
  return match?.label || value;
}

function refName(refs: NamedRef[], id?: string | null) {
  if (!id) return null;
  return refs.find((item) => item.id === id)?.name || 'Scoped item';
}

export default function PoliciesPanel({
  canManage,
  classes,
  subjects,
  years,
  nonce,
}: {
  canManage: boolean;
  classes: NamedRef[];
  subjects: NamedRef[];
  years: NamedRef[];
  nonce: number;
}) {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [presets, setPresets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editPolicy, setEditPolicy] = useState<Policy | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingToggle, setPendingToggle] = useState<Policy | null>(null);
  const [preview, setPreview] = useState<{ policy: Policy; data: any } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [policyData, presetData] = await Promise.all([
        apiFetch('/grading/policies'),
        apiFetch('/grading/presets').catch(() => []),
      ]);
      setPolicies(Array.isArray(policyData) ? policyData : []);
      setPresets(Array.isArray(presetData) ? presetData : []);
    } catch (err) {
      setPolicies([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, nonce]);

  async function openPreview(policy: Policy) {
    setPreviewLoading(true);
    try {
      const data = await apiFetch(`/grading/policies/${policy.id}/preview`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setPreview({ policy, data });
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setPreviewLoading(false);
    }
  }

  async function toggleStatus(policy: Policy) {
    setBusyId(policy.id);
    try {
      await apiFetch(`/grading/policies/${policy.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: !policy.status }),
      });
      showFeedback(
        'SUCCESS',
        `"${policy.name}" is now ${policy.status ? 'inactive' : 'active'}. Existing result snapshots are unchanged.`,
      );
      setPendingToggle(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const activeCount = useMemo(() => policies.filter((policy) => policy.status).length, [policies]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">Grading policies</h2>
          <p className="text-xs text-muted-foreground">
            Policies define the calculation rules, education level and scope used by the backend engine.
            {` ${activeCount} of ${policies.length} active.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            leftIcon={<RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />}
          >
            Refresh
          </Button>
          {canManage && (
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              New policy
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={5} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Grading policies could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : policies.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<ShieldCheck className="h-6 w-6" />}
            title="No grading policies yet"
            description="Apply a Ghanaian preset from the Presets tab, or create a policy to control weighting, missing-mark rules, GPA and classification for a specific level or class."
            actionButton={
              canManage ? (
                <Button onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                  Create policy
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {policies.map((policy) => {
            const rules = policy.calculationRules || {};
            const categories: any[] = Array.isArray(rules.categories) ? rules.categories : [];
            const scopeParts = [
              refName(classes, policy.classId),
              refName(subjects, policy.subjectId),
              refName(years, policy.academicYearId),
              policy.programme ? `Programme: ${policy.programme}` : null,
            ].filter(Boolean);
            return (
              <Card key={policy.id}>
                <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-foreground">
                        {policy.name}
                      </h3>
                      <StatusBadge status={policy.status === false ? 'INACTIVE' : 'ACTIVE'} />
                      {policy.isDefault && <StatusBadge status="DEFAULT" />}
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {levelLabel(policy.educationLevel)}
                      </span>
                      {policy.framework && (
                        <span className="text-xs text-muted-foreground">{policy.framework}</span>
                      )}
                      {policy.presetCode && (
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {policy.presetCode}
                        </span>
                      )}
                      {policy.version != null && (
                        <span className="text-[11px] text-muted-foreground">v{policy.version}</span>
                      )}
                    </div>
                    {policy.description && (
                      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{policy.description}</p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      Scope: {scopeParts.length ? scopeParts.join(' · ') : 'Whole school'}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    <Button
                      variant="outline"
                      size="xs"
                      isLoading={previewLoading && preview?.policy?.id === policy.id}
                      leftIcon={<Eye className="h-3.5 w-3.5" />}
                      onClick={() => void openPreview(policy)}
                    >
                      Preview
                    </Button>
                    {canManage && (
                      <>
                        <Button
                          variant="outline"
                          size="xs"
                          leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                          onClick={() => setEditPolicy(policy)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          isLoading={busyId === policy.id}
                          onClick={() => setPendingToggle(policy)}
                        >
                          {policy.status === false ? 'Activate' : 'Deactivate'}
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 p-4 text-xs sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
                  <div>
                    <p className="text-overline">Assessment categories</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {categories.length ? (
                        categories.map((category: any) => (
                          <span
                            key={category.key}
                            className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground"
                          >
                            {category.label || category.key} · {Number(category.weight)}%
                            {category.required === false ? ' (optional)' : ''}
                          </span>
                        ))
                      ) : (
                        <span className="text-muted-foreground">Unweighted / legacy mode</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <p className="text-overline">Missing & absent marks</p>
                    <p className="mt-1.5 text-muted-foreground">
                      Missing: {rules.missingPolicy || 'INCOMPLETE'} · Absent:{' '}
                      {rules.absentPolicy || 'INCOMPLETE'} · Pass mark: {rules.passMark ?? 50}%
                    </p>
                  </div>
                  <div>
                    <p className="text-overline">GPA & classification</p>
                    <p className="mt-1.5 text-muted-foreground">
                      GPA {rules.gpa?.enabled ? `enabled (${rules.gpa?.useCredits === false ? 'simple' : 'credit-weighted'})` : 'disabled'} ·
                      Basis: {rules.classificationBasis || 'PERCENTAGE'}
                    </p>
                  </div>
                  <div>
                    <p className="text-overline">Grade scales</p>
                    <p className="mt-1.5 text-muted-foreground">
                      {policy.scales?.length
                        ? policy.scales.map((scale) => scale.name).join(', ')
                        : 'No linked scale yet'}
                    </p>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {createOpen && (
        <PolicyFormModal
          presets={presets}
          classes={classes}
          subjects={subjects}
          years={years}
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            showFeedback('SUCCESS', 'Grading policy created.');
            void load();
          }}
        />
      )}

      {editPolicy && (
        <PolicyFormModal
          policy={editPolicy}
          presets={presets}
          classes={classes}
          subjects={subjects}
          years={years}
          onClose={() => setEditPolicy(null)}
          onSaved={() => {
            setEditPolicy(null);
            showFeedback('SUCCESS', 'Grading policy updated. New calculations will use the new version.');
            void load();
          }}
        />
      )}

      {pendingToggle && (
        <ConfirmDialog
          isOpen
          onClose={() => setPendingToggle(null)}
          onConfirm={() => void toggleStatus(pendingToggle)}
          title={pendingToggle.status === false ? 'Activate this policy?' : 'Deactivate this policy?'}
          description={
            pendingToggle.status === false
              ? `"${pendingToggle.name}" will be available when results are calculated.`
              : `"${pendingToggle.name}" will stop being selected for new calculations. Already-published results keep their stored policy snapshots.`
          }
          confirmLabel={pendingToggle.status === false ? 'Activate' : 'Deactivate'}
          isLoading={busyId === pendingToggle.id}
        />
      )}

      {preview && (
        <Modal
          isOpen
          onClose={() => setPreview(null)}
          title={`Policy preview - ${preview.policy.name}`}
          description={`${preview.data?.scale?.name || 'Scale'} · ${levelLabel(preview.policy.educationLevel)}`}
          size="xl"
          footerActions={
            <Button variant="outline" onClick={() => setPreview(null)}>
              Close
            </Button>
          }
        >
          <div className="space-y-4">
            <Alert type="info" compact>
              Preview is calculated by the backend engine with sample percentages. No student records are changed.
            </Alert>
            {preview.data?.sample?.length ? (
              <div className="overflow-x-auto rounded-surface border border-border">
                <table className="min-w-full divide-y divide-border text-sm">
                  <thead className="bg-muted/40">
                    <tr>
                      {['Percentage', 'Grade', 'Grade point', 'Remark', 'Classification', 'Pass'].map((heading) => (
                        <th
                          key={heading}
                          className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
                        >
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(preview.data.sample as any[]).map((row) => (
                      <tr key={row.percentage}>
                        <td className="px-3 py-2 font-medium text-foreground">{Number(row.percentage).toFixed(1)}%</td>
                        <td className="px-3 py-2 font-semibold text-foreground">{row.grade}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.gradePoint ?? '-'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.remark || '-'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.classification || '-'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.isPass ? 'Yes' : 'No'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No sample rows were returned.</p>
            )}
            <div>
              <p className="mb-1 text-xs font-semibold text-foreground">Calculation rules (from server)</p>
              <pre className="max-h-56 overflow-auto rounded-surface bg-muted/40 p-3 text-[11px] text-muted-foreground">
                {JSON.stringify(preview.data?.calculationRules ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function PolicyFormModal({
  policy,
  presets,
  classes,
  subjects,
  years,
  onClose,
  onSaved,
}: {
  policy?: Policy;
  presets: any[];
  classes: NamedRef[];
  subjects: NamedRef[];
  years: NamedRef[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(() => ({
    name: policy?.name ?? '',
    description: policy?.description ?? '',
    educationLevel: policy?.educationLevel ?? '',
    framework: policy?.framework ?? '',
    presetCode: policy?.presetCode ?? '',
    programme: policy?.programme ?? '',
    classId: policy?.classId ?? '',
    subjectId: policy?.subjectId ?? '',
    academicYearId: policy?.academicYearId ?? '',
    isDefault: policy?.isDefault ? 'YES' : 'NO',
    status: policy?.status === false ? 'INACTIVE' : 'ACTIVE',
    rulesText: policy?.calculationRules
      ? JSON.stringify(policy.calculationRules, null, 2)
      : '',
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function pickPreset(code: string) {
    const preset = presets.find((item) => item.code === code);
    setForm((previous) => ({
      ...previous,
      presetCode: code,
      framework: preset?.framework || previous.framework,
      educationLevel: preset?.educationLevel || previous.educationLevel,
      rulesText: preset?.calculationRules
        ? JSON.stringify(preset.calculationRules, null, 2)
        : previous.rulesText,
      name: previous.name || (preset ? `${preset.name}` : ''),
    }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim()) {
      setError('A grading policy name is required.');
      return;
    }
    let calculationRules: any;
    if (form.rulesText.trim()) {
      try {
        calculationRules = JSON.parse(form.rulesText);
      } catch {
        setError('Calculation rules must be valid JSON.');
        return;
      }
    }
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, any> = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        educationLevel: form.educationLevel || null,
        framework: form.framework.trim() || null,
        programme: form.programme.trim() || null,
        classId: form.classId || null,
        subjectId: form.subjectId || null,
        academicYearId: form.academicYearId || null,
        isDefault: form.isDefault === 'YES',
        status: form.status === 'ACTIVE',
      };
      if (form.presetCode) payload.presetCode = form.presetCode;
      if (calculationRules !== undefined) payload.calculationRules = calculationRules;
      await apiFetch(policy ? `/grading/policies/${policy.id}` : '/grading/policies', {
        method: policy ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      onSaved();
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
      title={policy ? 'Edit grading policy' : 'New grading policy'}
      description="The backend validates weights, grade points, missing-mark policies and scope before saving."
      size="xl"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="grading-policy-form" isLoading={saving}>
            {policy ? 'Save changes' : 'Create policy'}
          </Button>
        </>
      }
    >
      <form id="grading-policy-form" onSubmit={submit} className="space-y-5">
        {error && (
          <Alert type="error" title="This policy could not be saved">
            {error}
          </Alert>
        )}
        {policy && (
          <Alert type="info" compact>
            Saving increments the policy version. Existing results keep the policy snapshot they were
            calculated with; recalculation uses the new version.
          </Alert>
        )}

        {!policy && presets.length > 0 && (
          <Select
            label="Start from a Ghanaian preset (optional)"
            value={form.presetCode}
            onChange={(event) => pickPreset(event.target.value)}
            options={[
              { value: '', label: 'Blank policy' },
              ...presets.map((preset) => ({
                value: preset.code,
                label: `${preset.name} (${preset.code})`,
              })),
            ]}
            helperText="Prefills the framework, education level and calculation rules. You can still customise everything below."
          />
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Policy name"
            required
            placeholder="JHS 2 Mathematics - Term policy"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Select
            label="Education level"
            value={form.educationLevel}
            onChange={(event) => setForm({ ...form, educationLevel: event.target.value })}
            options={[{ value: '', label: 'Any level' }, ...EDUCATION_LEVEL_OPTIONS]}
          />
          <Input
            label="Framework"
            placeholder="Ghana JHS Standards-Based Curriculum"
            value={form.framework}
            onChange={(event) => setForm({ ...form, framework: event.target.value })}
          />
          <Input
            label="Programme"
            placeholder="e.g. General Arts, Technical"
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
              { value: 'NO', label: 'No' },
              { value: 'YES', label: 'Yes - default when no scoped policy matches' },
            ]}
          />
          <Select
            label="Status"
            value={form.status}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
            options={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
          />
        </div>

        <Textarea
          label="Description"
          rows={2}
          placeholder="Optional notes for staff"
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />

        <div className="space-y-1.5">
          <Textarea
            label="Calculation rules (JSON)"
            rows={12}
            placeholder='Pick a preset above or paste rules such as {"passMark":50,"categories":[...],"absentPolicy":"INCOMPLETE","gpa":{"enabled":false}}'
            value={form.rulesText}
            onChange={(event) => setForm({ ...form, rulesText: event.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            Submitted to the backend for validation: category weights must total 100%, a category
            cannot be double weighted, grade points and rounding must be valid. Leave blank for
            legacy unweighted behaviour.
          </p>
        </div>
      </form>
    </Modal>
  );
}
