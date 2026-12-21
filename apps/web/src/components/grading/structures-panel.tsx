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
import { Textarea } from '@/components/ui/textarea';
import { EDUCATION_LEVEL_OPTIONS, type NamedRef } from './types';
import { Layers, PencilLine, Plus, RefreshCw, Trash2 } from 'lucide-react';

interface StructureComponent {
  key: string;
  name?: string;
  label?: string;
  weight: number;
  categories: string[];
  compulsory?: boolean;
  required?: boolean;
  sequence?: number;
}

interface Structure {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  educationLevel?: string | null;
  classId?: string | null;
  subjectId?: string | null;
  academicYearId?: string | null;
  isDefault?: boolean;
  isActive?: boolean;
  components?: StructureComponent[];
}

interface ComponentFormRow {
  key: string;
  label: string;
  weight: string;
  categories: string;
  required: 'YES' | 'NO';
}

const emptyRow = (): ComponentFormRow => ({
  key: '',
  label: '',
  weight: '',
  categories: '',
  required: 'YES',
});

function levelLabel(value?: string | null) {
  if (!value) return 'Any level';
  return EDUCATION_LEVEL_OPTIONS.find((option) => option.value === value.toUpperCase())?.label || value;
}

export default function StructuresPanel({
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
  const [structures, setStructures] = useState<Structure[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editStructure, setEditStructure] = useState<Structure | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/grading/structures');
      setStructures(Array.isArray(data) ? data : []);
    } catch (err) {
      setStructures([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, nonce]);

  async function toggleActive(structure: Structure) {
    try {
      await apiFetch(`/grading/structures/${structure.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: structure.isActive === false }),
      });
      showFeedback(
        'SUCCESS',
        `"${structure.name}" is now ${structure.isActive === false ? 'active' : 'inactive'}.`,
      );
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    }
  }

  function scopeLabel(structure: Structure) {
    const parts = [
      structure.classId
        ? classes.find((item) => item.id === structure.classId)?.name || 'Class'
        : null,
      structure.subjectId
        ? subjects.find((item) => item.id === structure.subjectId)?.name || 'Subject'
        : null,
      structure.academicYearId
        ? years.find((item) => item.id === structure.academicYearId)?.name || 'Academic year'
        : null,
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Whole school';
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">Assessment structures</h2>
          <p className="text-xs text-muted-foreground">
            Reusable component frameworks (for example Continuous Assessment 40% + Examination 60%).
            Components and categories are validated so nothing is double weighted.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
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
            <Button size="sm" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
              New structure
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={4} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Assessment structures could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : structures.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<Layers className="h-6 w-6" />}
            title="No assessment structures yet"
            description="Apply a Ghanaian preset to create a default structure, or define your own component weights and mapped assessment categories."
            actionButton={
              canManage ? (
                <Button onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                  New structure
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {structures.map((structure) => (
            <Card key={structure.id}>
              <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold tracking-tight text-foreground">
                      {structure.name}
                    </h3>
                    <StatusBadge status={structure.isActive === false ? 'INACTIVE' : 'ACTIVE'} />
                    {structure.isDefault && <StatusBadge status="DEFAULT" />}
                    <span className="font-mono text-xs text-muted-foreground">{structure.code}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                      {levelLabel(structure.educationLevel)}
                    </span>
                  </div>
                  {structure.description && (
                    <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{structure.description}</p>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">Scope: {scopeLabel(structure)}</p>
                </div>
                {canManage && (
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    <Button
                      variant="outline"
                      size="xs"
                      leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                      onClick={() => setEditStructure(structure)}
                    >
                      Edit
                    </Button>
                    <Button variant="ghost" size="xs" onClick={() => void toggleActive(structure)}>
                      {structure.isActive === false ? 'Activate' : 'Deactivate'}
                    </Button>
                  </div>
                )}
              </div>

              {(structure.components || []).length === 0 ? (
                <div className="p-4 sm:p-5">
                  <Alert type="warning" compact title="This structure has no components">
                    Add at least one weighted component so the backend can calculate results.
                  </Alert>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2 font-semibold sm:px-5">Component</th>
                        <th className="px-4 py-2 font-semibold">Weight</th>
                        <th className="px-4 py-2 font-semibold">Mapped categories</th>
                        <th className="px-4 py-2 font-semibold">Required</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(structure.components || []).map((component) => (
                        <tr key={component.key}>
                          <td className="px-4 py-2.5 sm:px-5">
                            <span className="font-medium text-foreground">
                              {component.label || component.name || component.key}
                            </span>
                            <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
                              {component.key}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">{Number(component.weight)}%</td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {(component.categories || []).map((category) => (
                                <span
                                  key={category}
                                  className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
                                >
                                  {category}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">
                            {(component.required ?? component.compulsory ?? true) ? 'Yes' : 'No'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {createOpen && (
        <StructureFormModal
          classes={classes}
          subjects={subjects}
          years={years}
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            showFeedback('SUCCESS', 'Assessment structure created.');
            void load();
          }}
        />
      )}

      {editStructure && (
        <StructureFormModal
          structure={editStructure}
          classes={classes}
          subjects={subjects}
          years={years}
          onClose={() => setEditStructure(null)}
          onSaved={() => {
            setEditStructure(null);
            showFeedback('SUCCESS', 'Assessment structure updated.');
            void load();
          }}
        />
      )}
    </div>
  );
}

function StructureFormModal({
  structure,
  classes,
  subjects,
  years,
  onClose,
  onSaved,
}: {
  structure?: Structure;
  classes: NamedRef[];
  subjects: NamedRef[];
  years: NamedRef[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    name: structure?.name ?? '',
    code: structure?.code ?? '',
    description: structure?.description ?? '',
    educationLevel: structure?.educationLevel ?? '',
    classId: structure?.classId ?? '',
    subjectId: structure?.subjectId ?? '',
    academicYearId: structure?.academicYearId ?? '',
    isDefault: structure?.isDefault ? 'YES' : 'NO',
    isActive: structure?.isActive === false ? 'INACTIVE' : 'ACTIVE',
  });
  const [components, setComponents] = useState<ComponentFormRow[]>(() =>
    structure?.components?.length
      ? structure.components.map((component) => ({
          key: component.key,
          label: component.label || component.name || '',
          weight: String(component.weight ?? ''),
          categories: (component.categories || []).join(', '),
          required: (component.required ?? component.compulsory ?? true) ? 'YES' : 'NO',
        }))
      : [emptyRow()],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function updateRow(index: number, patch: Partial<ComponentFormRow>) {
    setComponents((previous) =>
      previous.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, any> = {
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        description: form.description.trim() || null,
        educationLevel: form.educationLevel || null,
        classId: form.classId || null,
        subjectId: form.subjectId || null,
        academicYearId: form.academicYearId || null,
        isDefault: form.isDefault === 'YES',
        isActive: form.isActive === 'ACTIVE',
        components: components.map((row) => ({
          key: row.key.trim().toLowerCase(),
          label: row.label.trim() || row.key.trim(),
          weight: Number(row.weight),
          categories: row.categories
            .split(',')
            .map((value) => value.trim().toUpperCase())
            .filter(Boolean),
          required: row.required === 'YES',
        })),
      };
      await apiFetch(
        structure ? `/grading/structures/${structure.id}` : '/grading/structures',
        {
          method: structure ? 'PATCH' : 'POST',
          body: JSON.stringify(payload),
        },
      );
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
      title={structure ? 'Edit assessment structure' : 'New assessment structure'}
      description="Component weights must total 100%. An assessment category can only belong to one component."
      size="xl"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="assessment-structure-form" isLoading={saving}>
            {structure ? 'Save changes' : 'Create structure'}
          </Button>
        </>
      }
    >
      <form id="assessment-structure-form" onSubmit={submit} className="space-y-5">
        {error && (
          <Alert type="error" title="This structure could not be saved">
            {error}
          </Alert>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Structure name"
            required
            placeholder="JHS Continuous Assessment + Examination"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Code"
            required
            placeholder="JHS-CA-EXAM"
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Select
            label="Education level"
            value={form.educationLevel}
            onChange={(event) => setForm({ ...form, educationLevel: event.target.value })}
            options={[{ value: '', label: 'Any level' }, ...EDUCATION_LEVEL_OPTIONS]}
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
            label="Default structure"
            value={form.isDefault}
            onChange={(event) => setForm({ ...form, isDefault: event.target.value })}
            options={[
              { value: 'NO', label: 'No' },
              { value: 'YES', label: 'Yes' },
            ]}
          />
          <Select
            label="Status"
            value={form.isActive}
            onChange={(event) => setForm({ ...form, isActive: event.target.value })}
            options={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
          />
        </div>

        <Textarea
          label="Description"
          rows={2}
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />

        <div className="rounded-surface border border-border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Components</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Example: continuous (40%) mapped to QUIZ, CLASS_TEST, ASSIGNMENT, PROJECT; exam (60%)
                mapped to FINAL_EXAM, MIDTERM.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setComponents((previous) => [...previous, emptyRow()])}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Add component
            </Button>
          </div>

          <div className="mt-3 space-y-3">
            {components.map((row, index) => (
              <div
                key={index}
                className="grid grid-cols-1 gap-3 rounded-surface border border-border bg-card p-3 sm:grid-cols-[1fr_1.2fr_90px_1.4fr_110px_auto] sm:items-end"
              >
                <Input
                  label="Key"
                  placeholder="continuous"
                  value={row.key}
                  onChange={(event) => updateRow(index, { key: event.target.value })}
                />
                <Input
                  label="Label"
                  placeholder="Continuous Assessment"
                  value={row.label}
                  onChange={(event) => updateRow(index, { label: event.target.value })}
                />
                <Input
                  label="Weight %"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={row.weight}
                  onChange={(event) => updateRow(index, { weight: event.target.value })}
                />
                <Input
                  label="Categories (comma separated)"
                  placeholder="QUIZ, ASSIGNMENT"
                  value={row.categories}
                  onChange={(event) => updateRow(index, { categories: event.target.value })}
                />
                <Select
                  label="Required"
                  value={row.required}
                  onChange={(event) =>
                    updateRow(index, { required: event.target.value as 'YES' | 'NO' })
                  }
                  options={[
                    { value: 'YES', label: 'Yes' },
                    { value: 'NO', label: 'No' },
                  ]}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label="Remove component"
                  disabled={components.length <= 1}
                  onClick={() =>
                    setComponents((previous) => previous.filter((_, rowIndex) => rowIndex !== index))
                  }
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
}
