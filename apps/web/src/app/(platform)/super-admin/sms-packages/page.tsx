'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  Smartphone,
  Plus,
  Edit,
  Trash2,
  Save,
  Loader2,
  Package,
  CheckCircle2,
  AlertCircle,
  Wallet,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles, isPlatformSuperAdmin } from '@/lib/auth/roles';

interface SmsPackage {
  id: string;
  name: string;
  code: string;
  description?: string;
  credits: number;
  price: number;
  currency: string;
  status: string;
  isFeatured: boolean;
  displayOrder: number;
  createdAt: Date;
  updatedAt: Date;
  _count?: { purchases: number };
}

interface GatewayBalance {
  configured: boolean;
  balance?: number;
  accountName?: string;
  country?: string;
  keySource?: string;
  error?: string;
}

const LOW_GATEWAY_CREDITS = 100;

export default function SmsPackagesPage() {
  const { user, activeSchoolId } = useAuth();
  const canManage = isPlatformSuperAdmin(collectUserRoles(user, activeSchoolId));
  const [packages, setPackages] = useState<SmsPackage[]>([]);
  const [gateway, setGateway] = useState<GatewayBalance | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SmsPackage | null>(null);
  const [form, setForm] = useState({
    name: '',
    code: '',
    description: '',
    credits: 0,
    price: 0,
    currency: 'GHS',
    status: 'ACTIVE' as const,
    isFeatured: false,
    displayOrder: 0,
  });

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [pkgs, gw] = await Promise.all([
        apiFetch('/super-admin/sms-packages'),
        apiFetch('/super-admin/sms-packages/provider-balance').catch(() => null),
      ]);
      setPackages(pkgs || []);
      setGateway(gw || null);
    } catch (err: any) {
      setError(err.message || 'Unable to load SMS data');
    } finally {
      setLoading(false);
    }
  }

  function openModal(pkg?: SmsPackage) {
    setEditing(pkg || null);
    setForm({
      name: pkg?.name || '',
      code: pkg?.code || '',
      description: pkg?.description || '',
      credits: pkg?.credits ?? 0,
      price: pkg ? Number(pkg.price) : 0,
      currency: pkg?.currency || 'GHS',
      status: (pkg?.status as any) || 'ACTIVE',
      isFeatured: pkg?.isFeatured || false,
      displayOrder: pkg?.displayOrder ?? 0,
    });
    setError('');
    setModalOpen(true);
  }

  async function savePackage() {
    if (!form.name.trim() || !form.code.trim()) return setError('Name and code are required.');
    if (!form.credits || form.credits < 1) return setError('Credits must be at least 1.');
    if (!form.price || form.price < 0) return setError('Price must be valid.');
    setBusy('save');
    setError('');
    try {
      if (editing) {
        await apiFetch(`/super-admin/sms-packages/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name.trim(),
            code: form.code.trim().toUpperCase(),
            description: form.description.trim() || undefined,
            credits: form.credits,
            price: form.price,
            currency: form.currency,
            status: form.status,
            isFeatured: form.isFeatured,
            displayOrder: form.displayOrder,
          }),
        });
      } else {
        await apiFetch('/super-admin/sms-packages', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name.trim(),
            code: form.code.trim().toUpperCase(),
            description: form.description.trim() || undefined,
            credits: form.credits,
            price: form.price,
            currency: form.currency,
            status: form.status,
            isFeatured: form.isFeatured,
            displayOrder: form.displayOrder,
          }),
        });
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Unable to save SMS package');
    } finally {
      setBusy('');
    }
  }

  async function toggleStatus(pkg: SmsPackage) {
    const nextStatus = pkg.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setBusy(pkg.id);
    setError('');
    try {
      await apiFetch(`/super-admin/sms-packages/${pkg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Unable to update package status');
    } finally {
      setBusy('');
    }
  }

  async function archivePackage(pkg: SmsPackage) {
    if (
      !(await confirmAction({
        title: `Archive SMS package "${pkg.name}"?`,
        description: 'This cannot be undone if there are active purchases.',
        confirmLabel: 'Archive package',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setBusy(pkg.id);
    setError('');
    try {
      await apiFetch(`/super-admin/sms-packages/${pkg.id}/archive`, {
        method: 'POST',
      });
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Unable to archive package');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Smartphone className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Commercial SMS Catalogue
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            SMS Packages & Credit Bundles
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Configure broadcast SMS package bundles, pricing per credit, and active catalogue status.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/super-admin/sms-credits">
            <Button variant="outline" size="sm" className="gap-2 font-bold shadow-2xs">
              <Wallet size={16} /> Credit Ledger
            </Button>
          </Link>
          {canManage && (
            <Button onClick={() => openModal()} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs">
              <Plus size={16} /> Add Package
            </Button>
          )}
        </div>
      </div>

      {error && <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">{error}</div>}

      {/* Gateway Balance Banner */}
      {gateway && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-3xl border p-5 shadow-xs ${
            !gateway.configured || gateway.error
              ? 'border-danger-200 bg-danger-50/80 text-danger-900'
              : (gateway.balance ?? 0) <= LOW_GATEWAY_CREDITS
                ? 'border-amber-200 bg-amber-50/80 text-amber-900'
                : 'border-emerald-200 bg-emerald-50/80 text-emerald-900'
          }`}
        >
          <div>
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider">
              <Smartphone size={16} /> Provider SMS Gateway Wallet
            </div>
            {!gateway.configured ? (
              <p className="mt-1 text-xs font-bold text-danger-800">
                No SMS gateway provider is configured. Messages cannot be dispatched to school recipients.
              </p>
            ) : gateway.error ? (
              <p className="mt-1 text-xs font-bold text-danger-800">{gateway.error}</p>
            ) : (
              <p className="mt-1 text-xs font-semibold text-emerald-800">
                {(gateway.balance ?? 0).toLocaleString()} credits available at gateway hub
                {gateway.accountName ? ` (${gateway.accountName}${gateway.country ? `, ${gateway.country}` : ''})` : ''}.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={loadData} disabled={loading} className="bg-white/80 font-bold">
              Refresh Balance
            </Button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto rounded-3xl border border-warm-200/80 bg-card shadow-xs">
        {loading ? (
          <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
            <Loader2 size={24} className="animate-spin text-forest-700" /> Loading SMS package catalogue…
          </div>
        ) : (
          <table className="min-w-full divide-y divide-warm-200/60">
            <thead className="bg-muted/30">
              <tr>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Package</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Credits</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Price</th>
                <th className="px-5 py-4 text-center text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="px-5 py-4 text-center text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Featured</th>
                <th className="px-5 py-4 text-center text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Purchases</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-200/40">
              {packages.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-16 text-center text-xs font-bold text-muted-foreground uppercase tracking-wider">
                    No SMS packages configured. Add one to make it available for purchase.
                  </td>
                </tr>
              )}
              {packages.map((pkg) => (
                <tr key={pkg.id} className="hover:bg-muted/20 transition-colors">
                  <td className="px-5 py-4">
                    <div className="text-xs font-bold text-foreground">{pkg.name}</div>
                    <div className="text-[10px] text-muted-foreground font-mono font-bold mt-0.5">{pkg.code}</div>
                    {pkg.description && (
                      <div className="text-[10px] text-muted-foreground truncate max-w-xs mt-0.5">{pkg.description}</div>
                    )}
                  </td>
                  <td className="px-5 py-4 text-xs font-black text-foreground">{pkg.credits.toLocaleString()}</td>
                  <td className="px-5 py-4 text-xs font-black text-foreground text-right">
                    {pkg.currency} {Number(pkg.price).toLocaleString()}
                  </td>
                  <td className="px-5 py-4 text-center">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                      pkg.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-muted text-muted-foreground border-warm-200'
                    }`}>
                      {pkg.status}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-center">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                      pkg.isFeatured ? 'bg-forest-50 text-forest-800 border-forest-200' : 'bg-muted text-muted-foreground border-warm-200'
                    }`}>
                      {pkg.isFeatured ? 'Yes' : 'No'}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-xs font-bold text-foreground text-center">
                    {pkg._count?.purchases || 0}
                  </td>
                  <td className="px-5 py-4 text-right">
                    {canManage ? (
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openModal(pkg)} disabled={busy === pkg.id} className="p-2 rounded-xl text-muted-foreground hover:text-forest-700">
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => toggleStatus(pkg)} disabled={busy === pkg.id} className="text-xs font-bold">
                          {pkg.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => archivePackage(pkg)} disabled={busy === pkg.id} className="p-2 rounded-xl text-danger-600 hover:bg-danger-50">
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[10px] font-semibold uppercase text-muted-foreground">Read only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Create SMS Package'}
        footerActions={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={savePackage} isLoading={busy === 'save'} className="bg-forest-700 text-white font-bold" leftIcon={<Save size={15} />}>
              Save Package
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Package name *"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Starter Pack"
            />
            <Input
              label="Package code *"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              placeholder="e.g. STARTER"
            />
          </div>
          <Input
            label="Description"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Optional description"
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              type="number"
              label="Credits *"
              value={form.credits}
              onChange={(e) => setForm({ ...form, credits: Number(e.target.value) || 0 })}
            />
            <Input
              type="number"
              label="Price *"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: Number(e.target.value) || 0 })}
            />
            <Input
              label="Currency"
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value || 'GHS' })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
              <input
                type="checkbox"
                checked={form.status === 'ACTIVE'}
                onChange={(e) =>
                  setForm({ ...form, status: (e.target.checked ? 'ACTIVE' : 'INACTIVE') as any })
                }
                className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600"
              />
              <span className="text-xs font-bold text-foreground">Active</span>
            </label>
            <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
              <input
                type="checkbox"
                checked={form.isFeatured}
                onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })}
                className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600"
              />
              <span className="text-xs font-bold text-foreground">Featured</span>
            </label>
            <Input
              type="number"
              label="Display order"
              value={form.displayOrder}
              onChange={(e) => setForm({ ...form, displayOrder: Number(e.target.value) || 0 })}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
