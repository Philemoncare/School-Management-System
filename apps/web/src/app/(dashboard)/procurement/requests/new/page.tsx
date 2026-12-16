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
import { LoadingSpinner } from '@/components/ui/loading-state';
import { ArrowLeft, Package, Plus, Save, Trash2 } from 'lucide-react';

interface CatalogueItem {
  id: string;
  name: string;
  code: string;
  status: string;
}

interface RequestLine {
  itemId: string;
  description: string;
  quantity: string;
  estimatedUnitPrice: string;
}

const PRIORITY_OPTIONS = [
  { value: 'LOW', label: 'Low' },
  { value: 'NORMAL', label: 'Normal' },
  { value: 'HIGH', label: 'High' },
  { value: 'URGENT', label: 'Urgent' },
];

const emptyLine = (): RequestLine => ({
  itemId: '',
  description: '',
  quantity: '1',
  estimatedUnitPrice: '',
});

export default function NewPurchaseRequestPage() {
  const router = useRouter();
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([]);
  const [loadingCatalogue, setLoadingCatalogue] = useState(true);
  const [catalogueError, setCatalogueError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [priority, setPriority] = useState('NORMAL');
  const [lines, setLines] = useState<RequestLine[]>([emptyLine()]);

  const loadCatalogue = useCallback(async () => {
    setLoadingCatalogue(true);
    setCatalogueError('');
    try {
      const data = await apiFetch('/inventory/items');
      setCatalogue(Array.isArray(data) ? (data as CatalogueItem[]) : []);
    } catch (err) {
      setCatalogue([]);
      setCatalogueError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoadingCatalogue(false);
    }
  }, []);

  useEffect(() => {
    loadCatalogue();
  }, [loadCatalogue]);

  function updateLine(index: number, patch: Partial<RequestLine>) {
    setLines((current) =>
      current.map((line, position) => (position === index ? { ...line, ...patch } : line)),
    );
  }

  function selectCatalogueItem(index: number, itemId: string) {
    const item = catalogue.find((entry) => entry.id === itemId);
    updateLine(index, {
      itemId,
      description: item ? item.name : lines[index].description,
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');

    if (!reason.trim()) {
      setError('Give a reason for this request.');
      return;
    }

    const payloadItems = [];
    for (const [index, line] of lines.entries()) {
      if (!line.description.trim()) {
        setError(`Item ${index + 1} needs a description.`);
        return;
      }
      const quantity = Number(line.quantity);
      if (!Number.isInteger(quantity) || quantity <= 0) {
        setError(`Item ${index + 1} needs a whole quantity greater than zero.`);
        return;
      }
      const price = line.estimatedUnitPrice.trim();
      if (price !== '' && (!Number.isFinite(Number(price)) || Number(price) < 0)) {
        setError(`Item ${index + 1} has an invalid estimated unit price.`);
        return;
      }
      payloadItems.push({
        // An empty string would be sent as a foreign key and rejected by the API.
        itemId: line.itemId || undefined,
        description: line.description.trim(),
        quantity,
        estimatedUnitPrice: price === '' ? undefined : Number(price),
      });
    }

    setSaving(true);
    try {
      await apiFetch('/procurement/requests', {
        method: 'POST',
        body: JSON.stringify({
          reason: reason.trim(),
          priority,
          items: payloadItems,
        }),
      });
      showFeedback('SUCCESS', 'Purchase request submitted.');
      router.push('/procurement/requests');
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
        title="New purchase request"
        description="Request goods or services for your department."
        actions={
          <Link href="/procurement/requests">
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft size={14} />}>
              Back to requests
            </Button>
          </Link>
        }
      />

      {catalogueError && (
        <Alert type="warning" title="Catalogue unavailable">
          {catalogueError} You can still submit a request by typing a description for each item.
        </Alert>
      )}

      <form onSubmit={submit} className="space-y-6">
        <Card variant="plain">
          <CardHeader>
            <CardTitle>Request details</CardTitle>
            <CardDescription>Explain what is needed and how urgent it is.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert type="error">{error}</Alert>}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Priority"
                value={priority}
                options={PRIORITY_OPTIONS}
                onChange={(event) => setPriority(event.target.value)}
              />
              <Input
                label="Reason for request *"
                required
                placeholder="e.g. End of term exam papers"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        <Card variant="plain">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Package size={16} /> Requested items
                </CardTitle>
                <CardDescription>
                  Link a catalogue item when the goods are already tracked in inventory.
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
            {loadingCatalogue ? (
              <LoadingSpinner label="Loading catalogue…" />
            ) : (
              lines.map((line, index) => (
                <div
                  key={index}
                  className="grid grid-cols-1 gap-3 rounded-surface border border-border p-3 sm:grid-cols-12"
                >
                  <div className="sm:col-span-4">
                    <Select
                      label="Catalogue item"
                      value={line.itemId}
                      options={[
                        { value: '', label: 'Not linked' },
                        ...catalogue
                          .filter((item) => item.status === 'ACTIVE')
                          .map((item) => ({ value: item.id, label: `${item.name} (${item.code})` })),
                      ]}
                      onChange={(event) => selectCatalogueItem(index, event.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <Input
                      label="Description *"
                      required
                      placeholder="Detailed description"
                      value={line.description}
                      onChange={(event) => updateLine(index, { description: event.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Quantity *"
                      required
                      type="number"
                      min={1}
                      step={1}
                      value={line.quantity}
                      onChange={(event) => updateLine(index, { quantity: event.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Est. unit price"
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="Optional"
                      value={line.estimatedUnitPrice}
                      onChange={(event) =>
                        updateLine(index, { estimatedUnitPrice: event.target.value })
                      }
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
              ))
            )}
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2">
          <Link href="/procurement/requests">
            <Button variant="outline" disabled={saving}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" isLoading={saving} leftIcon={<Save size={16} />}>
            Submit request
          </Button>
        </div>
      </form>
    </div>
  );
}
