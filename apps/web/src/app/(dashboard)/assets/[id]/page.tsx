'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Select } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { Modal } from '@/components/ui/modal';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner, SkeletonTable } from '@/components/ui/loading-state';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  ArrowLeft,
  Calendar,
  Monitor,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Wrench,
} from 'lucide-react';

interface NamedRef {
  id: string;
  name: string;
  code?: string | null;
}

interface StaffRef {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  employeeId?: string | null;
  designation?: string | null;
}

interface AssetAssignment {
  id: string;
  assignmentDate: string;
  expectedReturnDate?: string | null;
  actualReturnDate?: string | null;
  conditionAtAssignment?: string | null;
  conditionAtReturn?: string | null;
  staff?: StaffRef | null;
  department?: NamedRef | null;
  location?: NamedRef | null;
  issuedBy?: { id: string; firstName?: string | null; lastName?: string | null } | null;
}

interface AssetMaintenance {
  id: string;
  title: string;
  description?: string | null;
  maintenanceType?: string | null;
  priority?: string | null;
  status?: string | null;
  vendorName?: string | null;
  startDate?: string | null;
  completionDate?: string | null;
  cost?: string | number | null;
  notes?: string | null;
  createdAt?: string | null;
}

interface AssetDetail {
  id: string;
  name: string;
  assetTag: string;
  serialNumber?: string | null;
  purchaseDate?: string | null;
  acquisitionCost?: string | number | null;
  residualValue?: string | number | null;
  usefulLife?: number | null;
  condition?: string | null;
  status?: string | null;
  currency?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  location?: NamedRef | null;
  department?: NamedRef | null;
  supplier?: NamedRef | null;
  item?: { id: string; name: string; code?: string | null } | null;
  staff?: StaffRef | null;
  warranty?: {
    provider?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    referenceNumber?: string | null;
    terms?: string | null;
    contactInfo?: string | null;
  } | null;
  disposal?: {
    disposalDate?: string | null;
    reason?: string | null;
    method?: string | null;
    disposalValue?: string | number | null;
  } | null;
  assignments?: AssetAssignment[];
  maintenance?: AssetMaintenance[];
}

const CONDITION_OPTIONS = [
  { value: 'NEW', label: 'New' },
  { value: 'GOOD', label: 'Good' },
  { value: 'FAIR', label: 'Fair' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'CRITICAL', label: 'Critical' },
  { value: 'UNUSABLE', label: 'Unusable' },
];

/** Statuses the API refuses to assign to (`assignAsset`). */
const NON_ASSIGNABLE_STATUSES = ['ASSIGNED', 'DISPOSED'];

/**
 * Money is rendered with the record's own currency when it carries one, and
 * otherwise with the school's configured currency. When neither is known the
 * amount is shown without a symbol rather than with a guessed one.
 */
function formatMoney(value: unknown, currency: string | null | undefined) {
  if (value === null || value === undefined || value === '') return '-';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '-';

  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (code) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(
        amount,
      );
    } catch {
      // Not a currency code Intl understands - fall through to a plain amount.
    }
  }

  return amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDate(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString();
}

function personName(person?: { firstName?: string | null; lastName?: string | null } | null) {
  if (!person) return '';
  return [person.firstName, person.lastName].filter(Boolean).join(' ').trim();
}

export default function AssetDetailPage() {
  const params = useParams();
  const id = params?.id as string;

  const [asset, setAsset] = useState<AssetDetail | null>(null);
  const [schoolCurrency, setSchoolCurrency] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!id) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const [assetData, school] = await Promise.all([
          apiFetch(`/inventory/assets/${id}`),
          apiFetch('/schools/me').catch(() => null),
        ]);
        setAsset(assetData as AssetDetail);
        const currency = (school as any)?.currency;
        setSchoolCurrency(typeof currency === 'string' && currency.trim() ? currency : null);
      } catch (err) {
        setAsset(null);
        setError(ApiError.getStandardErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const currency = asset?.currency ?? schoolCurrency;

  const currentAssignment = useMemo(
    () => (asset?.assignments ?? []).find((entry) => !entry.actualReturnDate) ?? null,
    [asset],
  );

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <SkeletonTable rows={6} />
      </div>
    );
  }

  if (error || !asset) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader badge="Inventory" title="Asset record" />
        <Card>
          <ErrorState
            title="This asset could not be loaded"
            description={
              error || 'The asset may have been removed, or it belongs to another school.'
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="outline" onClick={() => void load()} leftIcon={<RefreshCw className="h-4 w-4" />}>
                  Retry
                </Button>
                <Link href="/assets">
                  <Button>Back to asset register</Button>
                </Link>
              </div>
            }
          />
        </Card>
      </div>
    );
  }

  const custodian = asset.staff
    ? personName(asset.staff) || 'Unassigned'
    : asset.department?.name || 'Unassigned';

  const canAssign = !NON_ASSIGNABLE_STATUSES.includes(String(asset.status ?? '').toUpperCase());

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Inventory"
        title={asset.name}
        description={`Asset tag ${asset.assetTag}${asset.serialNumber ? ` · Serial ${asset.serialNumber}` : ''}`}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load(true)}
              isLoading={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canAssign ? (
              <Button size="sm" onClick={() => setAssignOpen(true)} leftIcon={<UserPlus className="h-4 w-4" />}>
                Assign asset
              </Button>
            ) : null}
          </>
        }
      >
        <Link
          href="/assets"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to asset register
        </Link>
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card variant="plain">
          <CardContent className="space-y-2 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Status
            </p>
            <StatusBadge status={asset.status} />
            <p className="text-xs text-muted-foreground">
              Condition: {humanizeStatus(asset.condition)}
            </p>
          </CardContent>
        </Card>
        <Card variant="plain">
          <CardContent className="space-y-2 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Location
            </p>
            <p className="text-sm font-medium text-foreground">
              {asset.location?.name || 'Not recorded'}
            </p>
            <p className="text-xs text-muted-foreground">
              {asset.department?.name ? `Department: ${asset.department.name}` : 'No department'}
            </p>
          </CardContent>
        </Card>
        <Card variant="plain">
          <CardContent className="space-y-2 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Acquisition cost
            </p>
            <p className="text-sm font-medium text-foreground">
              {formatMoney(asset.acquisitionCost, currency)}
            </p>
            <p className="text-xs text-muted-foreground">
              Residual value {formatMoney(asset.residualValue, currency)}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Specifications</CardTitle>
          <CardDescription>Purchase, custody and valuation details for this asset.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Custodian
              </dt>
              <dd className="mt-1 flex items-center gap-1.5 text-sm text-foreground">
                <UserCheck className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {custodian}
                {asset.staff?.employeeId ? (
                  <span className="text-xs text-muted-foreground">({asset.staff.employeeId})</span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Serial number
              </dt>
              <dd className="mt-1 font-mono text-sm text-foreground">
                {asset.serialNumber || '-'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Purchase date
              </dt>
              <dd className="mt-1 flex items-center gap-1.5 text-sm text-foreground">
                <Calendar className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {formatDate(asset.purchaseDate)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Supplier
              </dt>
              <dd className="mt-1 text-sm text-foreground">{asset.supplier?.name || '-'}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Linked inventory item
              </dt>
              <dd className="mt-1 text-sm text-foreground">
                {asset.item?.name || '-'}
                {asset.item?.code ? (
                  <span className="text-xs text-muted-foreground"> ({asset.item.code})</span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Useful life
              </dt>
              <dd className="mt-1 text-sm text-foreground">
                {asset.usefulLife ? `${asset.usefulLife} months` : '-'}
              </dd>
            </div>
          </dl>

          {asset.warranty ? (
            <Alert type="info" title="Warranty">
              <p>
                {asset.warranty.provider || 'Provider not recorded'} · {formatDate(asset.warranty.startDate)}{' '}
                to {formatDate(asset.warranty.endDate)}
                {asset.warranty.referenceNumber ? ` · Ref ${asset.warranty.referenceNumber}` : ''}
              </p>
              {asset.warranty.contactInfo ? (
                <p className="mt-1 text-xs">Contact: {asset.warranty.contactInfo}</p>
              ) : null}
              {asset.warranty.terms ? (
                <p className="mt-1 text-xs">Terms: {asset.warranty.terms}</p>
              ) : null}
            </Alert>
          ) : null}

          {asset.disposal ? (
            <Alert type="error" title="Disposed">
              <p>
                {formatDate(asset.disposal.disposalDate)} · {asset.disposal.reason || 'No reason recorded'}
                {asset.disposal.method ? ` · ${humanizeStatus(asset.disposal.method)}` : ''}
              </p>
              <p className="mt-1 text-xs">
                Disposal value {formatMoney(asset.disposal.disposalValue, currency)}
              </p>
            </Alert>
          ) : null}

          {!asset.warranty && !asset.disposal ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              No warranty or disposal record has been filed for this asset.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Assignment history</CardTitle>
          <CardDescription>Every custodian this asset has been issued to.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {currentAssignment ? (
            <Alert type="success" compact>
              Currently held by{' '}
              {currentAssignment.staff
                ? personName(currentAssignment.staff) || 'unknown custodian'
                : currentAssignment.department?.name || 'unknown custodian'}{' '}
              since {formatDate(currentAssignment.assignmentDate)}.
            </Alert>
          ) : null}

          {!asset.assignments?.length ? (
            <EmptyState
              icon={<Monitor className="h-6 w-6" />}
              title="Never assigned"
              description="This asset has not been issued to a staff member or department yet."
              actionButton={
                canAssign ? (
                  <Button onClick={() => setAssignOpen(true)} leftIcon={<UserPlus className="h-4 w-4" />}>
                    Assign asset
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Custodian</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Assigned</TableHead>
                    <TableHead>Expected return</TableHead>
                    <TableHead>Returned</TableHead>
                    <TableHead>Condition</TableHead>
                    <TableHead>Issued by</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {asset.assignments.map((assignment) => (
                    <TableRow key={assignment.id}>
                      <TableCell>
                        <p className="font-medium text-foreground">
                          {assignment.staff
                            ? personName(assignment.staff) || 'Staff member'
                            : assignment.department?.name || 'Department'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {assignment.staff?.employeeId
                            ? assignment.staff.employeeId
                            : assignment.staff
                              ? 'Staff'
                              : 'Department'}
                        </p>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {assignment.location?.name || '-'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDate(assignment.assignmentDate)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDate(assignment.expectedReturnDate)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {assignment.actualReturnDate ? (
                          formatDate(assignment.actualReturnDate)
                        ) : (
                          <StatusBadge status="ACTIVE" label="Still held" />
                        )}
                      </TableCell>
                      <TableCell>
                        <span className="text-sm text-muted-foreground">
                          {humanizeStatus(assignment.conditionAtAssignment)}
                          {assignment.conditionAtReturn
                            ? ` → ${humanizeStatus(assignment.conditionAtReturn)}`
                            : ''}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {personName(assignment.issuedBy) || '-'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Maintenance</CardTitle>
          <CardDescription>Repairs and servicing logged against this asset.</CardDescription>
        </CardHeader>
        <CardContent>
          {!asset.maintenance?.length ? (
            <EmptyState
              icon={<Wrench className="h-6 w-6" />}
              title="No maintenance logged"
              description="Nothing has been reported, scheduled or completed for this asset."
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Work item</TableHead>
                    <TableHead>Type / vendor</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Started</TableHead>
                    <TableHead>Completed</TableHead>
                    <TableHead align="right">Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {asset.maintenance.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell>
                        <p className="font-medium text-foreground">{entry.title}</p>
                        {entry.description ? (
                          <p className="text-xs text-muted-foreground">{entry.description}</p>
                        ) : null}
                        {entry.notes ? (
                          <p className="text-xs text-muted-foreground">Notes: {entry.notes}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {entry.maintenanceType || 'Maintenance'}
                        {entry.vendorName ? ` · ${entry.vendorName}` : ''}
                        {entry.priority ? ` · ${humanizeStatus(entry.priority)} priority` : ''}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={entry.status} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDate(entry.startDate || entry.createdAt)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDate(entry.completionDate)}
                      </TableCell>
                      <TableCell align="right">
                        {entry.cost === null || entry.cost === undefined
                          ? '-'
                          : formatMoney(entry.cost, currency)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {assignOpen ? (
        <AssignAssetModal
          asset={asset}
          onClose={() => setAssignOpen(false)}
          onAssigned={() => {
            setAssignOpen(false);
            void load(true);
          }}
        />
      ) : null}
    </div>
  );
}

function AssignAssetModal({
  asset,
  onClose,
  onAssigned,
}: {
  asset: AssetDetail;
  onClose: () => void;
  onAssigned: () => void;
}) {
  const [staff, setStaff] = useState<StaffRef[]>([]);
  const [departments, setDepartments] = useState<NamedRef[]>([]);
  const [locations, setLocations] = useState<(NamedRef & { status?: string })[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    assignedStaffId: '',
    assignedDeptId: '',
    locationId: asset.location?.id ?? '',
    expectedReturnDate: '',
    conditionAtAssignment: String(asset.condition ?? 'NEW'),
  });

  useEffect(() => {
    let cancelled = false;
    async function loadOptions() {
      setOptionsLoading(true);
      setOptionsError('');
      try {
        // Only real Staff records can be used as an assignee, so the directory is
        // narrowed to `type=STAFF` rather than the mixed staff/teacher list.
        const [staffData, departmentData, locationData] = await Promise.all([
          apiFetch('/hr/staff?type=STAFF'),
          apiFetch('/hr/departments?includeInactive=false'),
          apiFetch('/inventory/locations'),
        ]);
        if (cancelled) return;
        setStaff(Array.isArray(staffData) ? (staffData as StaffRef[]) : []);
        setDepartments(Array.isArray(departmentData) ? (departmentData as NamedRef[]) : []);
        setLocations(Array.isArray(locationData) ? (locationData as any[]) : []);
      } catch (err) {
        if (!cancelled) setOptionsError(ApiError.getStandardErrorMessage(err));
      } finally {
        if (!cancelled) setOptionsLoading(false);
      }
    }
    void loadOptions();
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.assignedStaffId && !form.assignedDeptId) {
      setError('Choose a staff member or a department to assign this asset to.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await apiFetch(`/inventory/assets/${asset.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          assignedStaffId: form.assignedStaffId || undefined,
          assignedDeptId: form.assignedDeptId || undefined,
          locationId: form.locationId || undefined,
          expectedReturnDate: form.expectedReturnDate || undefined,
          conditionAtAssignment: form.conditionAtAssignment || undefined,
        }),
      });
      showFeedback('SUCCESS', `${asset.name} assigned.`);
      onAssigned();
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
      title="Assign asset"
      description="Issuing an asset records a new custody entry and marks the asset as assigned."
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="assign-asset-form" isLoading={saving} disabled={optionsLoading}>
            Assign asset
          </Button>
        </>
      }
    >
      {optionsLoading ? (
        <LoadingSpinner label="Loading staff, departments and locations…" />
      ) : (
        <form id="assign-asset-form" onSubmit={submit} className="space-y-4">
          {error ? <Alert type="error">{error}</Alert> : null}
          {optionsError ? <Alert type="warning">{optionsError}</Alert> : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Staff member"
              value={form.assignedStaffId}
              placeholder="No staff member"
              searchable
              options={[
                { value: '', label: 'No staff member' },
                ...staff.map((member) => ({
                  value: member.id,
                  label: personName(member) || 'Unnamed staff',
                  description: member.employeeId ?? undefined,
                })),
              ]}
              onChange={(event) => setForm({ ...form, assignedStaffId: event.target.value })}
              helperText="Assign to a person, a department, or both."
            />
            <Select
              label="Department"
              value={form.assignedDeptId}
              placeholder="No department"
              searchable
              options={[
                { value: '', label: 'No department' },
                ...departments.map((department) => ({
                  value: department.id,
                  label: department.name,
                })),
              ]}
              onChange={(event) => setForm({ ...form, assignedDeptId: event.target.value })}
            />
            <Select
              label="Location"
              value={form.locationId}
              placeholder="Keep current location"
              options={[
                { value: '', label: 'Keep current location' },
                ...locations
                  .filter((location) => location.status !== 'INACTIVE')
                  .map((location) => ({
                    value: location.id,
                    label: location.name,
                    description: location.code ?? undefined,
                  })),
              ]}
              onChange={(event) => setForm({ ...form, locationId: event.target.value })}
            />
            <DateField
              label="Expected return date"
              value={form.expectedReturnDate}
              onChange={(value) => setForm({ ...form, expectedReturnDate: value })}
            />
            <Select
              label="Condition at assignment"
              value={form.conditionAtAssignment}
              options={CONDITION_OPTIONS}
              onChange={(event) =>
                setForm({ ...form, conditionAtAssignment: event.target.value })
              }
            />
          </div>

          <p className="text-xs text-muted-foreground">
            An asset that is already assigned or disposed cannot be assigned again.
          </p>
        </form>
      )}
    </Modal>
  );
}
