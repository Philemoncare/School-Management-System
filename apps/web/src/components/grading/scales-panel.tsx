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
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { EDUCATION_LEVEL_OPTIONS } from './types';
import { PencilLine, Plus, RefreshCw, Trash2, Trophy } from 'lucide-react';

const PAGE_SIZE = 5;
const NOT_PROVIDED = '-';

interface GradeBand {
  id?: string;
  grade: string;
  minimumPercentage: number | string;
  maximumPercentage: number | string;
  gradePoint: number | string | null;
  remark?: string | null;
  description?: string | null;
  classification?: string | null;
  isPass?: boolean;
  sequence?: number;
}

interface GradingScale {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  status: boolean;
  isDefault?: boolean;
  educationLevel?: string | null;
  policyId?: string | null;
  policy?: { id: string; name: string; educationLevel?: string | null } | null;
  gradeBands: GradeBand[];
}

interface PolicyOption {
  id: string;
  name: string;
  educationLevel?: string | null;
}

const emptyBand = (sequence: number): GradeBand => ({
  grade: '',
  minimumPercentage: '',
  maximumPercentage: '',
  gradePoint: '',
  remark: '',
  sequence,
});

export default function ScalesPanel({
  canManage,
  nonce,
}: {
  canManage: boolean;
  nonce: number;
}) {
  const [scales, setScales] = useState<GradingScale[]>([]);
  const [policies, setPolicies] = useState<PolicyOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editScale, setEditScale] = useState<GradingScale | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingToggle, setPendingToggle] = useState<GradingScale | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [scaleData, policyData] = await Promise.all([
        apiFetch('/grading/scales'),
        apiFetch('/grading/policies').catch(() => []),
      ]);
      setScales(Array.isArray(scaleData) ? scaleData : []);
      setPolicies(Array.isArray(policyData) ? policyData : []);
    } catch (err) {
      setScales([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, nonce]);

  async function toggleStatus(scale: GradingScale) {
    if (!canManage) return;
    setBusyId(scale.id);
    try {
      await apiFetch(`/grading/scales/${scale.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: !scale.status }),
      });
      showFeedback(
        'SUCCESS',
        scale.status
          ? `"${scale.name}" is no longer used when results are calculated.`
          : `"${scale.name}" is now used when results are calculated.`,
      );
      setPendingToggle(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return scales.filter((scale) => {
      if (statusFilter === 'ACTIVE' && !scale.status) return false;
      if (statusFilter === 'INACTIVE' && scale.status) return false;
      if (!needle) return true;
      return (
        scale.name.toLowerCase().includes(needle) ||
        scale.code.toLowerCase().includes(needle) ||
        (scale.description ?? '').toLowerCase().includes(needle) ||
        scale.gradeBands.some((band) => band.grade.toLowerCase().includes(needle))
      );
    });
  }, [scales, search, statusFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visible, page],
  );

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const activeFilters = (search ? 1 : 0) + (statusFilter ? 1 : 0);
  const totalBands = scales.reduce((sum, scale) => sum + (scale.gradeBands?.length ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-overline">Scales</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{scales.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">Defined for this school</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Active</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">
            {scales.filter((scale) => scale.status).length}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Used when results are calculated</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Inactive</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">
            {scales.filter((scale) => !scale.status).length}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Kept for reference</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Grade bands</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{totalBands}</p>
          <p className="mt-1 text-xs text-muted-foreground">Across every scale</p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-foreground">Grade scales & bands</h2>
          <p className="text-xs text-muted-foreground">
            Bands are validated by the backend for gaps, overlaps, duplicates, coverage of 0-100 and
            valid grade points.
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
              Create scale
            </Button>
          )}
        </div>
      </div>

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setStatusFilter('');
        }}
      >
        <div className="w-full sm:w-72">
          <SearchField
            value={search}
            onValueChange={setSearch}
            placeholder="Search scale, code or grade…"
            aria-label="Search grading scales"
          />
        </div>
        <div className="w-full sm:w-40">
          <Select
            label="Status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            options={[
              { value: '', label: 'All statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
          />
        </div>
      </FilterBar>

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={6} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Grading scales could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : visible.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<Trophy className="h-6 w-6" />}
            title={activeFilters ? 'No matching grading scales' : 'No grading scales yet'}
            description={
              activeFilters
                ? 'Clear the filters or try a different search.'
                : 'Apply a Ghanaian preset or create grade bands that convert percentages into grades and grade points.'
            }
            actionButton={
              activeFilters ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('');
                  }}
                >
                  Clear filters
                </Button>
              ) : canManage ? (
                <Button onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                  Create scale
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <>
          <div className="space-y-4">
            {paged.map((scale) => (
              <Card key={scale.id}>
                <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-foreground">
                        {scale.name}
                      </h3>
                      <StatusBadge status={scale.status ? 'ACTIVE' : 'INACTIVE'} />
                      {scale.isDefault && <StatusBadge status="DEFAULT" />}
                      <span className="font-mono text-xs text-muted-foreground">{scale.code}</span>
                      {scale.educationLevel && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                          {scale.educationLevel}
                        </span>
                      )}
                      {scale.policy?.name && (
                        <span className="text-[11px] text-muted-foreground">
                          Policy: {scale.policy.name}
                        </span>
                      )}
                    </div>
                    {scale.description && (
                      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{scale.description}</p>
                    )}
                  </div>
                  {canManage && (
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <Button
                        variant="outline"
                        size="xs"
                        leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                        onClick={() => setEditScale(scale)}
                      >
                        Edit bands
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        isLoading={busyId === scale.id}
                        onClick={() => setPendingToggle(scale)}
                      >
                        {scale.status ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  )}
                </div>

                {scale.gradeBands.length === 0 ? (
                  <div className="p-4 sm:p-5">
                    <Alert type="warning" title="This scale has no grade bands">
                      Add bands so results can be graded with this scale.
                    </Alert>
                  </div>
                ) : (
                  <TableContainer className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Grade</TableHead>
                          <TableHead align="right">Minimum %</TableHead>
                          <TableHead align="right">Maximum %</TableHead>
                          <TableHead align="right">Points</TableHead>
                          <TableHead>Classification</TableHead>
                          <TableHead>Remark</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {scale.gradeBands.map((band, index) => (
                          <TableRow key={band.id ?? `${band.grade}-${index}`}>
                            <TableCell className="font-semibold text-foreground">{band.grade}</TableCell>
                            <TableCell align="right">{Number(band.minimumPercentage)}%</TableCell>
                            <TableCell align="right">{Number(band.maximumPercentage)}%</TableCell>
                            <TableCell align="right" className="text-muted-foreground">
                              {band.gradePoint == null || band.gradePoint === ''
                                ? NOT_PROVIDED
                                : Number(band.gradePoint).toFixed(2)}
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {band.classification || NOT_PROVIDED}
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {band.remark || NOT_PROVIDED}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </Card>
            ))}
          </div>

          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={visible.length}
            onPageChange={setPage}
          />
        </>
      )}

      {createOpen && (
        <ScaleFormModal
          policies={policies}
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            void load();
          }}
        />
      )}

      {editScale && (
        <ScaleFormModal
          scale={editScale}
          policies={policies}
          onClose={() => setEditScale(null)}
          onSaved={() => {
            setEditScale(null);
            void load();
          }}
        />
      )}

      {pendingToggle && (
        <ConfirmDialog
          isOpen
          onClose={() => setPendingToggle(null)}
          onConfirm={() => void toggleStatus(pendingToggle)}
          title={pendingToggle.status ? 'Deactivate this scale?' : 'Activate this scale?'}
          description={
            pendingToggle.status
              ? `"${pendingToggle.name}" will stop being used when results are calculated. Existing results keep the grades already recorded.`
              : `"${pendingToggle.name}" will be used when results are calculated.`
          }
          confirmLabel={pendingToggle.status ? 'Deactivate' : 'Activate'}
          isLoading={busyId === pendingToggle.id}
        />
      )}
    </div>
  );
}

function ScaleFormModal({
  scale,
  policies,
  onClose,
  onSaved,
}: {
  scale?: GradingScale;
  policies: PolicyOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    name: scale?.name ?? '',
    code: scale?.code ?? '',
    description: scale?.description ?? '',
    status: scale?.status ?? true,
    policyId: scale?.policyId ?? '',
    educationLevel: scale?.educationLevel ?? '',
    isDefault: scale?.isDefault ? 'YES' : 'NO',
  });
  const [bands, setBands] = useState<GradeBand[]>(
    scale?.gradeBands?.length
      ? scale.gradeBands.map((band, index) => ({
          grade: band.grade,
          minimumPercentage: Number(band.minimumPercentage),
          maximumPercentage: Number(band.maximumPercentage),
          gradePoint: band.gradePoint == null ? '' : Number(band.gradePoint),
          remark: band.remark ?? '',
          description: band.description ?? null,
          classification: band.classification ?? null,
          isPass: Boolean(band.isPass),
          sequence: band.sequence ?? index,
        }))
      : [emptyBand(0)],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function updateBand(index: number, patch: Partial<GradeBand>) {
    setBands((previous) =>
      previous.map((band, bandIndex) => (bandIndex === index ? { ...band, ...patch } : band)),
    );
  }

  function addBand() {
    setBands((previous) => [...previous, emptyBand(previous.length)]);
  }

  function removeBand(index: number) {
    setBands((previous) =>
      previous
        .filter((_, bandIndex) => bandIndex !== index)
        .map((band, bandIndex) => ({ ...band, sequence: bandIndex })),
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
        status: form.status,
        isDefault: form.isDefault === 'YES',
        gradeBands: bands.map((band, index) => ({
          grade: String(band.grade).trim().toUpperCase(),
          minimumPercentage: Number(band.minimumPercentage),
          maximumPercentage: Number(band.maximumPercentage),
          gradePoint:
            band.gradePoint === '' || band.gradePoint == null ? undefined : Number(band.gradePoint),
          remark: band.remark?.toString().trim() || undefined,
          description: band.description ?? undefined,
          classification: band.classification ?? undefined,
          isPass: band.isPass ?? undefined,
          sequence: index,
        })),
      };
      if (form.policyId) payload.policyId = form.policyId;
      else if (scale) payload.policyId = null;
      if (form.educationLevel) payload.educationLevel = form.educationLevel;
      else if (scale) payload.educationLevel = null;

      await apiFetch(scale ? `/grading/scales/${scale.id}` : '/grading/scales', {
        method: scale ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      showFeedback('SUCCESS', scale ? 'Grading scale updated.' : 'Grading scale created.');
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
      title={scale ? 'Edit grading scale' : 'Create grading scale'}
      description="Grade bands are validated by the backend engine: coverage 0-100, no gaps, no overlaps, unique grades and valid grade points."
      size="xl"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="grading-scale-form" isLoading={saving}>
            {scale ? 'Save changes' : 'Create scale'}
          </Button>
        </>
      }
    >
      <form id="grading-scale-form" onSubmit={submit} className="space-y-5">
        {error && (
          <Alert type="error" title="This scale could not be saved">
            {error}
          </Alert>
        )}

        {scale && (
          <Alert type="info" title="Saving replaces the grade bands">
            The bands below are rewritten when you save. Results already calculated keep the grade
            they were given at the time.
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Scale name"
            required
            placeholder="Senior secondary grading"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Code"
            required
            placeholder="SS-GRADE"
            helperText="Must be unique within the school."
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
          />
          <Select
            label="Status"
            value={form.status ? 'ACTIVE' : 'INACTIVE'}
            helperText="Only active scales are used when results are calculated."
            onChange={(event) => setForm({ ...form, status: event.target.value === 'ACTIVE' })}
            options={[
              { value: 'ACTIVE', label: 'Active (used for results)' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
          />
          <Select
            label="Grading policy"
            value={form.policyId}
            onChange={(event) => setForm({ ...form, policyId: event.target.value })}
            options={[
              { value: '', label: 'No policy (standalone scale)' },
              ...policies.map((policy) => ({ value: policy.id, label: policy.name })),
            ]}
          />
          <Select
            label="Education level"
            value={form.educationLevel}
            onChange={(event) => setForm({ ...form, educationLevel: event.target.value })}
            options={[{ value: '', label: 'Any level' }, ...EDUCATION_LEVEL_OPTIONS]}
          />
          <Select
            label="Default scale"
            value={form.isDefault}
            onChange={(event) => setForm({ ...form, isDefault: event.target.value })}
            options={[
              { value: 'NO', label: 'No' },
              { value: 'YES', label: 'Yes' },
            ]}
          />
        </div>

        <Textarea
          label="Description"
          rows={2}
          placeholder="Optional notes about this scale"
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />

        <Card variant="plain" className="bg-muted/40 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Grade bands</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Ranges use hundredths of a percent. Example: A 80-100, B 70-79.99, C 60-69.99 … F 0-39.99.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={addBand}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Add band
            </Button>
          </div>

          {bands.length === 0 ? (
            <p className="mt-3 rounded-surface border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
              No grade bands yet. Add at least one.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {bands.map((band, index) => (
                <div
                  key={index}
                  className="grid grid-cols-2 gap-3 rounded-surface border border-border bg-card p-3 sm:grid-cols-[84px_1fr_1fr_84px_1fr_auto] sm:items-end"
                >
                  <Input
                    label="Grade"
                    required
                    placeholder="A"
                    maxLength={8}
                    value={band.grade}
                    onChange={(event) => updateBand(index, { grade: event.target.value })}
                  />
                  <Input
                    label="Min %"
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    required
                    value={band.minimumPercentage}
                    onChange={(event) => updateBand(index, { minimumPercentage: event.target.value })}
                  />
                  <Input
                    label="Max %"
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    required
                    value={band.maximumPercentage}
                    onChange={(event) => updateBand(index, { maximumPercentage: event.target.value })}
                  />
                  <Input
                    label="Points"
                    type="number"
                    min={0}
                    max={10}
                    step="0.01"
                    value={band.gradePoint ?? ''}
                    onChange={(event) => updateBand(index, { gradePoint: event.target.value })}
                  />
                  <Input
                    label="Remark"
                    placeholder="Excellent"
                    value={band.remark ?? ''}
                    onChange={(event) => updateBand(index, { remark: event.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={`Remove grade ${band.grade || index + 1}`}
                    disabled={bands.length <= 1}
                    onClick={() => removeBand(index)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </form>
    </Modal>
  );
}
