'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DateField } from '@/components/ui/date-field';
import { Input, Select } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { ArrowLeft, Save } from 'lucide-react';

interface Option {
  id: string;
  name: string;
  code?: string;
  status?: string;
}

const CONDITION_OPTIONS = [
  { value: 'NEW', label: 'New' },
  { value: 'GOOD', label: 'Good' },
  { value: 'FAIR', label: 'Fair' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'CRITICAL', label: 'Critical' },
  { value: 'UNUSABLE', label: 'Unusable' },
];

export default function NewAssetPage() {
  const router = useRouter();
  const [locations, setLocations] = useState<Option[]>([]);
  const [suppliers, setSuppliers] = useState<Option[]>([]);
  const [items, setItems] = useState<Option[]>([]);
  const [currency, setCurrency] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    name: '',
    assetTag: '',
    serialNumber: '',
    locationId: '',
    supplierId: '',
    itemId: '',
    purchaseDate: '',
    acquisitionCost: '',
    residualValue: '',
    usefulLife: '',
    condition: 'NEW',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [locationsData, itemsData, school] = await Promise.all([
        apiFetch('/inventory/locations'),
        apiFetch('/inventory/items'),
        apiFetch('/schools/me').catch(() => null),
      ]);
      setLocations(Array.isArray(locationsData) ? (locationsData as Option[]) : []);
      setItems(
        (Array.isArray(itemsData) ? (itemsData as Option[]) : []).filter(
          (item) => item.status === 'ACTIVE',
        ),
      );
      setCurrency((school as any)?.currency ?? null);
      // Suppliers are optional; a role without procurement access simply cannot link one.
      const suppliersData = await apiFetch('/procurement/suppliers').catch(() => []);
      setSuppliers(Array.isArray(suppliersData) ? (suppliersData as Option[]) : []);
    } catch (err) {
      setLoadError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');

    if (!form.name.trim() || !form.assetTag.trim()) {
      setError('Asset name and asset tag are required.');
      return;
    }
    const cost = form.acquisitionCost.trim();
    if (cost !== '' && (!Number.isFinite(Number(cost)) || Number(cost) < 0)) {
      setError('Acquisition cost must be zero or more.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/inventory/assets', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          assetTag: form.assetTag.trim(),
          serialNumber: form.serialNumber.trim() || undefined,
          locationId: form.locationId || undefined,
          supplierId: form.supplierId || undefined,
          itemId: form.itemId || undefined,
          purchaseDate: form.purchaseDate || undefined,
          acquisitionCost: cost === '' ? undefined : Number(cost),
          residualValue:
            form.residualValue.trim() === '' ? undefined : Number(form.residualValue),
          usefulLife: form.usefulLife.trim() === '' ? undefined : Number(form.usefulLife),
          condition: form.condition,
        }),
      });
      showFeedback('SUCCESS', 'Asset registered.');
      router.push('/assets');
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        badge="Inventory"
        title="Register asset"
        description="Add a physical asset to the school register so custody and maintenance can be tracked."
        actions={
          <Link href="/assets">
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft size={14} />}>
              Back to assets
            </Button>
          </Link>
        }
      />

      {loading ? (
        <LoadingSpinner label="Loading locations and catalogue…" />
      ) : (
        <form onSubmit={submit}>
          <Card variant="plain">
            <CardHeader>
              <CardTitle>Asset details</CardTitle>
              <CardDescription>
                The asset tag must be unique. Link a location so the register shows where the asset
                is held.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {loadError && <Alert type="warning">{loadError}</Alert>}
              {error && <Alert type="error">{error}</Alert>}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Asset name *"
                  required
                  placeholder="e.g. Dell Latitude 5420 Laptop"
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
                <Input
                  label="Asset tag *"
                  required
                  placeholder="e.g. AST-LAB-042"
                  value={form.assetTag}
                  onChange={(event) => setForm({ ...form, assetTag: event.target.value })}
                />
                <Input
                  label="Serial number"
                  placeholder="e.g. SN-8923491283"
                  value={form.serialNumber}
                  onChange={(event) => setForm({ ...form, serialNumber: event.target.value })}
                />
                <Select
                  label="Condition"
                  value={form.condition}
                  options={CONDITION_OPTIONS}
                  onChange={(event) => setForm({ ...form, condition: event.target.value })}
                />
                <Select
                  label="Location"
                  value={form.locationId}
                  options={[
                    { value: '', label: 'Not recorded' },
                    ...locations.map((location) => ({
                      value: location.id,
                      label: location.code ? `${location.name} (${location.code})` : location.name,
                    })),
                  ]}
                  onChange={(event) => setForm({ ...form, locationId: event.target.value })}
                />
                <Select
                  label="Supplier"
                  value={form.supplierId}
                  options={[
                    { value: '', label: 'Not recorded' },
                    ...suppliers.map((supplier) => ({
                      value: supplier.id,
                      label: supplier.name,
                    })),
                  ]}
                  onChange={(event) => setForm({ ...form, supplierId: event.target.value })}
                  helperText={
                    suppliers.length === 0 ? 'No suppliers available to link.' : undefined
                  }
                />
                <Select
                  label="Linked inventory item"
                  value={form.itemId}
                  options={[
                    { value: '', label: 'Not linked' },
                    ...items.map((item) => ({
                      value: item.id,
                      label: item.code ? `${item.name} (${item.code})` : item.name,
                    })),
                  ]}
                  onChange={(event) => setForm({ ...form, itemId: event.target.value })}
                />
                <DateField
                  label="Purchase date"
                  value={form.purchaseDate}
                  onChange={(value) => setForm({ ...form, purchaseDate: value })}
                />
                <Input
                  label={`Acquisition cost${currency ? ` (${currency})` : ''}`}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={form.acquisitionCost}
                  onChange={(event) => setForm({ ...form, acquisitionCost: event.target.value })}
                />
                <Input
                  label={`Residual value${currency ? ` (${currency})` : ''}`}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Optional"
                  value={form.residualValue}
                  onChange={(event) => setForm({ ...form, residualValue: event.target.value })}
                />
                <Input
                  label="Useful life (months)"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="Optional"
                  value={form.usefulLife}
                  onChange={(event) => setForm({ ...form, usefulLife: event.target.value })}
                />
              </div>
            </CardContent>
          </Card>

          <div className="mt-6 flex justify-end gap-2">
            <Link href="/assets">
              <Button variant="outline" disabled={saving}>
                Cancel
              </Button>
            </Link>
            <Button type="submit" isLoading={saving} leftIcon={<Save size={16} />}>
              Save asset
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
