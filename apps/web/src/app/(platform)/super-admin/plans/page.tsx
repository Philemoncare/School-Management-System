'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  Archive,
  CheckCircle,
  Edit3,
  Layers,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  PiggyBank,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { formatGhsPesewas } from '@/lib/format/money';

const emptyPlan = {
  name: '',
  code: '',
  description: '',
  status: 'ACTIVE',
  trialDays: 14,
  displayOrder: 0,
  durationDays: '',
  studentCapacity: '',
  staffCapacity: '',
  gracePeriodDays: 7,
  features: '{\n  "students": "unlimited",\n  "staff": "unlimited"\n}',
  pricing: [{ amount: 0, interval: 'MONTHLY', isActive: true }],
};

export default function SuperAdminPlans() {
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<any>(emptyPlan);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    loadPlans();
  }, []);

  async function loadPlans() {
    setLoading(true);
    setError('');
    try {
      setPlans(await apiFetch('/super-admin/plans'));
    } catch (err: any) {
      setError(err.message || 'Unable to load plans');
    } finally {
      setLoading(false);
    }
  }

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyPlan, pricing: [{ ...emptyPlan.pricing[0] }] });
    setError('');
    setModalOpen(true);
  }

  function openEdit(plan: any) {
    setEditing(plan);
    setForm({
      name: plan.name,
      code: plan.code,
      description: plan.description || '',
      status: plan.status,
      trialDays: plan.trialDays,
      displayOrder: plan.displayOrder,
      durationDays: plan.durationDays ?? '',
      studentCapacity: plan.studentCapacity ?? '',
      staffCapacity: plan.staffCapacity ?? '',
      gracePeriodDays: plan.gracePeriodDays ?? 7,
      features: JSON.stringify(plan.features || {}, null, 2),
      pricing: plan.pricing?.length
        ? plan.pricing
            .filter((pricing: any) => pricing.isActive)
            .map((pricing: any) => ({
              amount: Number(pricing.amount),
              interval: pricing.interval,
              isActive: true,
            }))
        : [{ amount: 0, interval: 'MONTHLY', isActive: true }],
    });
    setError('');
    setModalOpen(true);
  }

  function updatePricing(index: number, patch: any) {
    setForm((current: any) => ({
      ...current,
      pricing: current.pricing.map((pricing: any, itemIndex: number) => itemIndex === index ? { ...pricing, ...patch } : pricing),
    }));
  }

  async function savePlan() {
    setSaving(true);
    setError('');
    let features: any;
    try {
      features = form.features ? JSON.parse(form.features) : {};
    } catch {
      setError('Features must be valid JSON.');
      setSaving(false);
      return;
    }
    try {
      const toNumberOrNull = (value: any) =>
        value === '' || value === null || value === undefined ? null : Number(value);
      const payload = {
        ...form,
        features,
        trialDays: Number(form.trialDays),
        displayOrder: Number(form.displayOrder),
        durationDays: toNumberOrNull(form.durationDays),
        studentCapacity: toNumberOrNull(form.studentCapacity),
        staffCapacity: toNumberOrNull(form.staffCapacity),
        gracePeriodDays: toNumberOrNull(form.gracePeriodDays),
        pricing: form.pricing.map((pricing: any) => ({
          amount: Number(pricing.amount),
          currency: 'GHS',
          interval: pricing.interval,
          isActive: pricing.isActive ?? true,
        })),
      };
      if (editing) {
        await apiFetch(`/super-admin/plans/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/super-admin/plans', { method: 'POST', body: JSON.stringify(payload) });
      }
      setModalOpen(false);
      await loadPlans();
    } catch (err: any) {
      setError(err.message || 'Unable to save plan');
    } finally {
      setSaving(false);
    }
  }

  async function archivePlan(plan: any) {
    if (
      !(await confirmAction({
        title: `Archive the ${plan.name} plan?`,
        description: 'It will no longer be assignable to schools.',
        confirmLabel: 'Archive plan',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setBusy(plan.id);
    setError('');
    try {
      await apiFetch(`/super-admin/plans/${plan.id}/archive`, { method: 'POST' });
      await loadPlans();
    } catch (err: any) {
      setError(err.message || 'Unable to archive plan');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <PiggyBank className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Commercial Tier Catalogue
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Subscription Plans & Pricing Tiers
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Configure multi-tenant SaaS tiers, feature access matrix, trial windows, and billing intervals.
          </p>
        </div>
        <Button onClick={openCreate} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs shrink-0">
          <Plus size={16} /> Create Plan
        </Button>
      </div>

      {error && <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">{error}</div>}

      {loading ? (
        <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
          <Loader2 size={24} className="animate-spin text-forest-700" /> Loading subscription plans…
        </div>
      ) : plans.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-warm-200/80 bg-card p-16 text-center shadow-xs">
          <Layers className="mx-auto text-muted-foreground/40 mb-3" size={48} />
          <p className="font-bold text-foreground text-sm uppercase tracking-wider">No subscription plans configured</p>
          <p className="mt-1 text-xs text-muted-foreground font-medium">Create your first subscription plan to allow school onboarding.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {plans.map((plan) => (
            <div key={plan.id} className={`bg-card border rounded-3xl overflow-hidden shadow-xs hover:shadow-md transition-all relative flex flex-col ${plan.status === 'ARCHIVED' ? 'border-warm-200 opacity-75' : 'border-warm-200/80'}`}>
              <div className="p-6 border-b border-warm-200/60 bg-muted/10 space-y-3">
                <div className="flex justify-between items-start">
                  <div className="p-3 bg-forest-50 text-forest-800 rounded-2xl border border-forest-200/60 shadow-2xs">
                    <ShieldCheck size={20} />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase border ${
                      plan.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : plan.status === 'DRAFT' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-muted text-muted-foreground border-warm-200'
                    }`}>{plan.status}</span>
                    <span className="text-[10px] font-bold uppercase text-muted-foreground bg-muted px-2 py-0.5 rounded-full border border-warm-200/60">{plan._count?.subscriptions || 0} schools</span>
                  </div>
                </div>

                <div>
                  <h3 className="text-xl font-black tracking-tight text-foreground">{plan.name}</h3>
                  <p className="text-[11px] font-extrabold text-forest-700 uppercase tracking-wider mt-0.5">{plan.code}</p>
                </div>
                <p className="text-muted-foreground text-xs font-medium leading-relaxed line-clamp-3">{plan.description || 'No description provided.'}</p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    plan.durationDays ? `${plan.durationDays}-day term` : null,
                    plan.studentCapacity != null ? `${plan.studentCapacity} students` : 'Unlimited students',
                    plan.staffCapacity != null ? `${plan.staffCapacity} staff` : 'Unlimited staff',
                    plan.gracePeriodDays != null ? `${plan.gracePeriodDays}d grace` : null,
                  ]
                    .filter(Boolean)
                    .map((label: any) => (
                      <span key={label} className="rounded-full border border-warm-200/70 bg-muted/30 px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                        {label}
                      </span>
                    ))}
                </div>
              </div>

              <div className="p-6 space-y-4 flex-1 bg-card">
                <div>
                  <p className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider mb-2.5">Feature Matrix</p>
                  <ul className="space-y-2 min-h-[70px]">
                    {Object.entries(plan.features || {}).slice(0, 5).map(([key, value]: any) => (
                      <li key={key} className="flex items-center gap-2 text-xs font-bold text-foreground">
                        <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                        <span className="capitalize">{key.replace(/_/g, ' ')}: <span className="text-muted-foreground">{String(value)}</span></span>
                      </li>
                    ))}
                    {Object.keys(plan.features || {}).length === 0 && <li className="text-xs text-muted-foreground italic font-medium">No features defined</li>}
                  </ul>
                </div>

                <div className="pt-3 border-t border-warm-200/60">
                  <p className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider mb-2.5">Pricing Tiers</p>
                  <div className="space-y-1.5">
                    {plan.pricing.filter((pricing: any) => pricing.isActive).map((pricing: any) => (
                      <div key={pricing.id} className="flex justify-between items-center p-2 rounded-xl bg-muted/30 border border-warm-200/40 text-xs font-bold">
                        <span className="text-muted-foreground uppercase text-[10px]">{pricing.interval.replace(/_/g, ' ')}</span>
                        <span className="text-foreground font-black">{formatGhsPesewas(pricing.amountPesewas ?? Math.round(Number(pricing.amount || 0) * 100))}</span>
                      </div>
                    ))}
                    {plan.pricing.filter((pricing: any) => pricing.isActive).length === 0 && <p className="text-xs text-amber-700 font-bold">No active pricing tier</p>}
                  </div>
                </div>
              </div>

              <div className="p-3 bg-muted/20 border-t border-warm-200/60 flex gap-2">
                <Button variant="outline" size="sm" className="flex-1 font-bold rounded-xl" onClick={() => openEdit(plan)} leftIcon={<Edit3 size={14} />}>Edit Plan</Button>
                {plan.status !== 'ARCHIVED' && (
                  <Button variant="ghost" size="sm" className="rounded-xl" onClick={() => archivePlan(plan)} isLoading={busy === plan.id} title="Archive plan">
                    <Archive size={16} />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Plan Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Create Subscription Plan'}
        size="lg"
        footerActions={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button onClick={savePlan} isLoading={saving} disabled={!form.name || !form.code} className="bg-forest-700 text-white font-bold">Save plan</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Plan name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Input label="Plan code *" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
            <Input label="Trial days" type="number" min={0} value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} />
            <Input label="Display Order" type="number" value={form.displayOrder} onChange={(e) => setForm({ ...form, displayOrder: e.target.value })} />
            <Input label="Duration (days, blank = interval)" type="number" min={0} value={form.durationDays} onChange={(e) => setForm({ ...form, durationDays: e.target.value })} placeholder="e.g. 365" />
            <Input label="Grace period (days)" type="number" min={0} value={form.gracePeriodDays} onChange={(e) => setForm({ ...form, gracePeriodDays: e.target.value })} />
            <Input label="Student capacity (blank = unlimited)" type="number" min={0} value={form.studentCapacity} onChange={(e) => setForm({ ...form, studentCapacity: e.target.value })} />
            <Input label="Staff capacity (blank = unlimited)" type="number" min={0} value={form.staffCapacity} onChange={(e) => setForm({ ...form, staffCapacity: e.target.value })} />
            <Select
              label="Status"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'DRAFT', label: 'Draft' },
                { value: 'ARCHIVED', label: 'Archived' },
              ]}
            />
            <Input label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>

          <div>
            <label className="ml-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Features (JSON Matrix)</label>
            <textarea
              value={form.features}
              onChange={(e) => setForm({ ...form, features: e.target.value })}
              rows={4}
              className="mt-1.5 w-full rounded-2xl border border-warm-200/80 bg-card p-3 font-mono text-xs text-foreground outline-hidden focus:border-forest-600 focus:ring-2 focus:ring-forest-600/15 shadow-2xs"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Pricing Tiers (GHS)</label>
              <Button size="xs" variant="outline" onClick={() => setForm({ ...form, pricing: [...form.pricing, { amount: 0, interval: 'MONTHLY', isActive: true }] })} leftIcon={<Plus size={13} />}>Add tier</Button>
            </div>
            <p className="mb-2 rounded-xl border border-warm-200/70 bg-muted/20 px-3 py-2 text-[10px] font-medium leading-relaxed text-muted-foreground">
              SchoolMA subscription prices are always in Ghana Cedis. Saving a new price retires the
              old tier and creates a new one, so historical invoices and payments keep the amount
              they were issued with.
            </p>
            <div className="space-y-2.5">
              {form.pricing.map((pricing: any, index: number) => (
                <div key={index} className="flex items-end gap-3 rounded-2xl border border-warm-200/80 p-3.5 bg-muted/20">
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="Price (GHS) *"
                      type="number"
                      min={0}
                      step="0.01"
                      value={pricing.amount}
                      onChange={(e) => updatePricing(index, { amount: e.target.value })}
                      helperText={formatGhsPesewas(Math.round(Number(pricing.amount || 0) * 100))}
                    />
                    <Select
                      label="Interval *"
                      value={pricing.interval}
                      onChange={(e) => updatePricing(index, { interval: e.target.value })}
                      options={[
                        { value: 'MONTHLY', label: 'Monthly' },
                        { value: 'QUARTERLY', label: 'Quarterly' },
                        { value: 'SEMI_ANNUAL', label: 'Semi-Annual' },
                        { value: 'ANNUAL', label: 'Annual' },
                      ]}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, pricing: form.pricing.filter((_: any, itemIndex: number) => itemIndex !== index) })}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-danger-200 bg-danger-50 text-danger-600 hover:bg-danger-100 disabled:opacity-30 transition-colors shadow-2xs"
                    disabled={form.pricing.length === 1}
                    title="Remove tier"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
