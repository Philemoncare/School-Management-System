'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { ArrowLeft, Box, Plus, RefreshCw, Trash2, Truck } from 'lucide-react';

interface PurchaseOrder {
  id: string;
  poNumber: string;
  status: string;
  supplier?: { name: string } | null;
}

interface CatalogueItem {
  id: string;
  name: string;
  code: string;
  status: string;
}

interface StockLocation {
  id: string;
  name: string;
  code: string;
}

interface ReceiptLine {
  itemId: string;
  locationId: string;
  quantityReceived: string;
  condition: string;
}

const CONDITION_OPTIONS = [
  { value: 'GOOD', label: 'Good' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'EXPIRED', label: 'Expired' },
];

const emptyLine = (): ReceiptLine => ({
  itemId: '',
  locationId: '',
  quantityReceived: '1',
  condition: 'GOOD',
});

export default function NewGoodsReceiptPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [items, setItems] = useState<CatalogueItem[]>([]);
  const [locations, setLocations] = useState<StockLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [poId, setPoId] = useState('');
  const [deliveryNoteNumber, setDeliveryNoteNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<ReceiptLine[]>([emptyLine()]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [ordersData, itemsData, locationsData] = await Promise.all([
        apiFetch('/procurement/orders'),
        apiFetch('/inventory/items'),
        apiFetch('/inventory/locations'),
      ]);
      setOrders(
        (Array.isArray(ordersData) ? (ordersData as PurchaseOrder[]) : []).filter(
          (order) => order.status === 'APPROVED' || order.status === 'SENT',
        ),
      );
      setItems(Array.isArray(itemsData) ? (itemsData as CatalogueItem[]) : []);
      setLocations(Array.isArray(locationsData) ? (locationsData as StockLocation[]) : []);
    } catch (err) {
      setOrders([]);
      setItems([]);
      setLocations([]);
      setLoadError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function updateLine(index: number, patch: Partial<ReceiptLine>) {
    setLines((current) =>
      current.map((line, position) => (position === index ? { ...line, ...patch } : line)),
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');

    const payloadItems = [];
    for (const [index, line] of lines.entries()) {
      if (!line.itemId) {
        setError(`Item ${index + 1}: choose the inventory item that was delivered.`);
        return;
      }
      if (!line.locationId) {
        setError(`Item ${index + 1}: choose the storage location.`);
        return;
      }
      const quantity = Number(line.quantityReceived);
      if (!Number.isInteger(quantity) || quantity <= 0) {
        setError(`Item ${index + 1} needs a whole received quantity greater than zero.`);
        return;
      }
      payloadItems.push({
        itemId: line.itemId,
        locationId: line.locationId,
        quantityReceived: quantity,
        condition: line.condition,
      });
    }

    setSaving(true);
    try {
      await apiFetch('/procurement/receive', {
        method: 'POST',
        body: JSON.stringify({
          // An empty string is not a valid purchase-order id.
          poId: poId || undefined,
          deliveryNoteNumber: deliveryNoteNumber.trim() || undefined,
          notes: notes.trim() || undefined,
          items: payloadItems,
        }),
      });
      showFeedback('SUCCESS', 'Goods received and stock updated.');
      router.push('/inventory/movements');
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        badge="Procurement"
        title="Goods receiving"
        description="Record delivered goods. Stock balances and the movement audit trail update immediately."
        actions={
          <Link href="/procurement">
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft size={14} />}>
              Back to procurement
            </Button>
          </Link>
        }
      />

      {loading ? (
        <LoadingSpinner label="Loading orders, items and locations…" />
      ) : loadError ? (
        <ErrorState
          title="Receiving form unavailable"
          description={loadError}
          action={
            <Button onClick={load} leftIcon={<RefreshCw size={14} />}>
              Retry
            </Button>
          }
        />
      ) : (
        <form onSubmit={submit} className="space-y-6">
          <Card variant="plain">
            <CardHeader>
              <CardTitle>Delivery</CardTitle>
              <CardDescription>
                Link the receipt to an approved purchase order when there is one.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {error && <Alert type="error">{error}</Alert>}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Select
                  label="Purchase order"
                  value={poId}
                  options={[
                    { value: '', label: 'No purchase order (ad-hoc receipt)' },
                    ...orders.map((order) => ({
                      value: order.id,
                      label: `${order.poNumber} - ${order.supplier?.name ?? 'Supplier'}`,
                    })),
                  ]}
                  onChange={(event) => setPoId(event.target.value)}
                  helperText={
                    orders.length === 0
                      ? 'No approved or sent purchase orders are open.'
                      : undefined
                  }
                />
                <Input
                  label="Delivery note number"
                  placeholder="e.g. DN-55210"
                  value={deliveryNoteNumber}
                  onChange={(event) => setDeliveryNoteNumber(event.target.value)}
                />
              </div>

              <Input
                as="textarea"
                rows={2}
                label="Notes"
                placeholder="Optional remarks about this delivery"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </CardContent>
          </Card>

          <Card variant="plain">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Box size={16} /> Received items
                  </CardTitle>
                  <CardDescription>
                    Each line adds stock to the selected location.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<Plus size={14} />}
                  onClick={() => setLines((current) => [...current, emptyLine()])}
                >
                  Add item
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {lines.map((line, index) => (
                <div
                  key={index}
                  className="grid grid-cols-1 gap-3 rounded-surface border border-border p-3 sm:grid-cols-12"
                >
                  <div className="sm:col-span-4">
                    <Select
                      label="Item *"
                      value={line.itemId}
                      options={[
                        { value: '', label: 'Select item' },
                        ...items
                          .filter((item) => item.status === 'ACTIVE')
                          .map((item) => ({ value: item.id, label: `${item.name} (${item.code})` })),
                      ]}
                      onChange={(event) => updateLine(index, { itemId: event.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <Select
                      label="Storage location *"
                      value={line.locationId}
                      options={[
                        { value: '', label: 'Select location' },
                        ...locations.map((location) => ({
                          value: location.id,
                          label: `${location.name} (${location.code})`,
                        })),
                      ]}
                      onChange={(event) => updateLine(index, { locationId: event.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Qty received *"
                      type="number"
                      min={1}
                      step={1}
                      value={line.quantityReceived}
                      onChange={(event) =>
                        updateLine(index, { quantityReceived: event.target.value })
                      }
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Select
                      label="Condition"
                      value={line.condition}
                      options={CONDITION_OPTIONS}
                      onChange={(event) => updateLine(index, { condition: event.target.value })}
                    />
                  </div>
                  {lines.length > 1 && (
                    <div className="sm:col-span-12 flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        leftIcon={<Trash2 size={12} />}
                        onClick={() =>
                          setLines((current) => current.filter((_, position) => position !== index))
                        }
                      >
                        Remove item {index + 1}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="flex justify-end gap-2">
            <Link href="/procurement">
              <Button variant="outline" disabled={saving}>
                Cancel
              </Button>
            </Link>
            <Button type="submit" isLoading={saving} leftIcon={<Truck size={16} />}>
              Record goods receipt
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
