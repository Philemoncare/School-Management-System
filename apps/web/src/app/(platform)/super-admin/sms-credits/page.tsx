'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  Building2,
  Search,
  Plus,
  Loader2,
  ChevronRight,
  AlertTriangle,
  Phone,
  CreditCard,
  Clock,
  RefreshCw,
  Wallet,
  Smartphone,
  CheckCircle2,
  Send,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles, isPlatformSuperAdmin } from '@/lib/auth/roles';
import { showFeedback } from '@/components/layout/global-feedback';

interface SchoolSmsCredit {
  schoolId: string;
  schoolName: string;
  schoolCode: string;
  status: string;
  currency: string;
  smsCreditBalance: number;
}

interface SmsPackageOption {
  id: string;
  name: string;
  code: string;
  credits: number;
  price: string | number;
  currency: string;
  status: string;
}

interface CreditTransaction {
  id: string;
  schoolName: string;
  schoolCode: string;
  packageCode: string;
  packageName: string;
  credits: number;
  amount: number;
  currency: string;
  status: string;
  provider: string | null;
  externalReference: string | null;
  purchasedAt: string;
  completedAt: string | null;
}

export default function SuperAdminSmsCredits() {
  const { user, activeSchoolId } = useAuth();
  const canManage = isPlatformSuperAdmin(collectUserRoles(user, activeSchoolId));
  const [credits, setCredits] = useState<SchoolSmsCredit[]>([]);
  const [packages, setPackages] = useState<SmsPackageOption[]>([]);
  const [ledger, setLedger] = useState<CreditTransaction[]>([]);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUp, setTopUp] = useState({ schoolId: '', packageId: '', reason: '' });
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState('');
  const [confirmTarget, setConfirmTarget] = useState<CreditTransaction | null>(null);
  const [confirmReference, setConfirmReference] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    loadCredits();
  }, []);

  async function loadCredits() {
    setLoading(true);
    setError('');
    try {
      const [data, pkgs, log] = await Promise.all([
        apiFetch('/super-admin/sms-credits'),
        apiFetch('/super-admin/sms-packages').catch(() => []),
        apiFetch('/super-admin/sms-credits/transactions?take=50').catch(() => ({ items: [] })),
      ]);
      setCredits(Array.isArray(data) ? data : []);
      setPackages(Array.isArray(pkgs) ? pkgs.filter((p: SmsPackageOption) => p.status === 'ACTIVE') : []);
      setLedger(Array.isArray(log?.items) ? log.items : []);
      setAwaitingConfirmation(Number(log?.awaitingConfirmation) || 0);
    } catch (err: any) {
      setError(err.message || 'Unable to load SMS credits');
    } finally {
      setLoading(false);
    }
  }

  async function handleTopUp(e: React.FormEvent) {
    e.preventDefault();
    if (!topUp.schoolId) {
      setError('Choose the school that should receive the credits.');
      return;
    }
    if (!topUp.packageId) {
      setError('Choose an SMS package. Credits are defined by the package, not typed in.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const result = await apiFetch('/super-admin/sms-credits/topup', {
        method: 'POST',
        body: JSON.stringify({
          schoolId: topUp.schoolId,
          packageId: topUp.packageId,
          reason: topUp.reason,
        }),
      });
      setTopUpOpen(false);
      setTopUp({ schoolId: '', packageId: '', reason: '' });
      showFeedback(
        'SUCCESS',
        `Granted ${result?.creditsAdded ?? 0} credits to ${result?.schoolName || 'the school'}. New balance: ${result?.newBalance ?? 0}.`,
        { title: 'SMS credits granted' },
      );
      await loadCredits();
    } catch (err: any) {
      setError(err.message || 'Failed to top up SMS credits');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmTarget) return;
    const reference = confirmReference.trim();
    if (reference.length < 3) {
      setError('A payment reference is required before credits can be delivered.');
      return;
    }
    const transaction = confirmTarget;
    setConfirming(transaction.id);
    setError('');
    try {
      await apiFetch(`/super-admin/sms-packages/purchases/${transaction.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ reference }),
      });
      showFeedback(
        'SUCCESS',
        `Confirmed payment for ${transaction.schoolName}; ${transaction.credits.toLocaleString()} credits delivered.`,
        { title: 'Payment confirmed' },
      );
      setConfirmTarget(null);
      setConfirmReference('');
      await loadCredits();
    } catch (err: any) {
      setError(err.message || 'Unable to confirm this purchase');
    } finally {
      setConfirming('');
    }
  }

  const filtered = credits.filter(
    (c) =>
      c.schoolName.toLowerCase().includes(search.toLowerCase()) ||
      c.schoolCode.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Wallet className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              SMS Token Ledger
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            SMS Credit Balances & Top-Ups
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Manage school broadcast token balances, manual credit grants, and purchase transaction history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/super-admin/sms">
            <Button variant="outline" size="sm" className="gap-2 font-bold shadow-2xs">
              <Send size={16} /> Sender Identities
            </Button>
          </Link>
          <Link href="/super-admin/sms-packages">
            <Button variant="outline" size="sm" className="gap-2 font-bold shadow-2xs">
              <Smartphone size={16} /> SMS Packages
            </Button>
          </Link>
          {canManage && (
            <Button
              onClick={() => {
                setTopUp({ schoolId: '', packageId: '', reason: '' });
                setTopUpOpen(true);
              }}
              className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs"
            >
              <Plus size={16} /> Grant SMS Credits
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="shrink-0 text-[10px] font-black uppercase tracking-wide text-danger-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {packages.length === 0 && !loading && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-bold text-amber-900 shadow-2xs">
          No active SMS packages exist. <Link href="/super-admin/sms-packages" className="underline font-black">Create an SMS package</Link> first to enable credit grants.
        </div>
      )}

      {/* Directory Table Box */}
      <div className="bg-card border border-warm-200/80 rounded-3xl overflow-hidden shadow-xs">
        <div className="p-4 sm:p-5 border-b border-warm-200/60 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex-1 bg-card border border-warm-200/80 px-4 py-2.5 rounded-2xl flex items-center shadow-2xs max-w-md">
            <Search size={16} className="text-muted-foreground mr-2.5 shrink-0" />
            <input
              type="text"
              placeholder="Search schools by name or code..."
              className="bg-transparent border-none w-full focus:ring-0 text-xs font-bold outline-hidden text-foreground"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
            {credits.length} registered school balances
          </span>
        </div>

        <div className="relative overflow-x-auto">
          <table className="min-w-full divide-y divide-warm-200/60">
            <thead className="bg-muted/30">
              <tr>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">School Institution</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Code</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Credit Balance</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Currency</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-200/40">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-xs font-bold text-muted-foreground">
                    <Loader2 className="animate-spin text-forest-700 mx-auto" size={24} /> Loading balances…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-xs font-bold text-muted-foreground">
                    No matching school balances found
                  </td>
                </tr>
              ) : (
                filtered.map((credit) => (
                  <tr key={credit.schoolId} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4 text-xs font-bold text-foreground">{credit.schoolName}</td>
                    <td className="px-5 py-4 text-xs font-mono font-bold text-muted-foreground">{credit.schoolCode}</td>
                    <td className="px-5 py-4">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                        credit.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-terracotta-50 text-terracotta-800 border-terracotta-200'
                      }`}>
                        {credit.status}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right text-xs font-black text-foreground">
                      {credit.smsCreditBalance === 0 && (
                        <span className="text-terracotta-600 font-extrabold text-[10px] mr-2">LOW</span>
                      )}
                      {credit.smsCreditBalance.toLocaleString()}
                    </td>
                    <td className="px-5 py-4 text-right text-xs font-bold text-muted-foreground">{credit.currency}</td>
                    <td className="px-5 py-4 text-right">
                      {canManage ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setTopUp({ schoolId: credit.schoolId, packageId: '', reason: '' });
                            setTopUpOpen(true);
                          }}
                          className={`text-xs font-bold rounded-xl ${
                            credit.smsCreditBalance === 0 ? 'bg-terracotta-600 hover:bg-terracotta-700 text-white' : 'bg-forest-700 hover:bg-forest-800 text-white'
                          }`}
                        >
                          {credit.smsCreditBalance === 0 ? 'Grant Credits' : 'Top Up'}
                        </Button>
                      ) : (
                        <span className="text-[10px] font-semibold uppercase text-muted-foreground">Read only</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Credit transaction history */}
      <div className="bg-card border border-warm-200/80 rounded-3xl overflow-hidden shadow-xs">
        <div className="p-4 sm:p-5 border-b border-warm-200/60 bg-muted/20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">Credit Transaction History</h3>
            {awaitingConfirmation > 0 && (
              <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-800">
                {awaitingConfirmation} pending
              </span>
            )}
          </div>
          <Button variant="outline" size="sm" onClick={loadCredits} className="font-bold gap-1.5">
            <RefreshCw size={14} /> Refresh
          </Button>
        </div>

        <div className="relative overflow-x-auto">
          <table className="min-w-full divide-y divide-warm-200/60">
            <thead className="bg-muted/30">
              <tr>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">School</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Package</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Credits</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Value</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Date</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-200/40">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-xs font-bold text-muted-foreground">
                    <Loader2 className="animate-spin text-forest-700 mx-auto" size={24} /> Loading ledger…
                  </td>
                </tr>
              ) : ledger.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-xs font-bold text-muted-foreground">
                    No transactions recorded yet.
                  </td>
                </tr>
              ) : (
                ledger.map((txn) => (
                  <tr key={txn.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4">
                      <div className="font-bold text-xs text-foreground">{txn.schoolName}</div>
                      <div className="text-[10px] font-mono font-bold text-muted-foreground mt-0.5">{txn.schoolCode}</div>
                    </td>
                    <td className="px-5 py-4 text-xs font-bold text-foreground">
                      {txn.packageName}
                      <div className="text-[10px] text-muted-foreground font-semibold">
                        {txn.provider === 'platform' ? 'Platform Allocation' : `Provider: ${txn.provider}`}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-right text-xs font-black text-foreground">{txn.credits.toLocaleString()}</td>
                    <td className="px-5 py-4 text-right text-xs font-black text-foreground">
                      {txn.currency} {txn.amount.toFixed(2)}
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-muted-foreground">
                      {new Date(txn.purchasedAt).toLocaleString()}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                          txn.status === 'COMPLETED' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                          {txn.status}
                        </span>
                        {txn.status === 'PENDING' && canManage && (
                          <Button
                            size="xs"
                            className="bg-forest-700 hover:bg-forest-800 text-white font-bold"
                            disabled={confirming === txn.id}
                            onClick={() => setConfirmTarget(txn)}
                          >
                            {confirming === txn.id ? 'Confirming...' : 'Confirm Payment'}
                          </Button>
                        )}
                      </div>
                      {txn.externalReference && (
                        <div className="mt-1 text-[10px] font-mono text-muted-foreground">
                          Ref: {txn.externalReference}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Grant */}
      <Modal
        isOpen={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        title="Grant SMS Credits to School"
        footerActions={
          <>
            <Button type="button" variant="outline" onClick={() => setTopUpOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="sms-grant-form"
              disabled={saving || packages.length === 0}
              className="bg-forest-700 text-white font-bold"
            >
              {saving ? 'Processing...' : 'Confirm Grant'}
            </Button>
          </>
        }
      >
        <form id="sms-grant-form" onSubmit={handleTopUp} className="space-y-4">
          <div className="space-y-2">
            <label className="text-xs font-bold text-foreground">Target School Institution *</label>
            <select
              value={topUp.schoolId}
              onChange={(e) => setTopUp({ ...topUp, schoolId: e.target.value })}
              className="w-full h-11 rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground outline-hidden focus:ring-2 focus:ring-forest-600"
            >
              <option value="" disabled>
                Select a school
              </option>
              {credits.map((c) => (
                <option key={c.schoolId} value={c.schoolId}>
                  {c.schoolName} ({c.schoolCode}) - {c.smsCreditBalance.toLocaleString()} credits
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-bold text-foreground">Select SMS Package Tier *</label>
            <select
              value={topUp.packageId}
              onChange={(e) => setTopUp({ ...topUp, packageId: e.target.value })}
              className="w-full h-11 rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground outline-hidden focus:ring-2 focus:ring-forest-600"
            >
              <option value="" disabled>
                Select an SMS package tier
              </option>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code}) - {Number(p.credits).toLocaleString()} credits @ {p.currency} {Number(p.price).toFixed(2)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-bold text-foreground">Grant Reason (Required for audit) *</label>
            <Input
              value={topUp.reason}
              onChange={(e) => setTopUp({ ...topUp, reason: e.target.value })}
              placeholder="e.g. Q1 promotional allocation"
              required
              minLength={3}
            />
          </div>
        </form>
      </Modal>

      {/* Confirm Payment Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title="Confirm Payment & Deliver Credits"
        size="sm"
        footerActions={
          <>
            <Button type="button" variant="outline" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="sms-confirm-form"
              disabled={Boolean(confirming)}
              className="bg-forest-700 text-white font-bold"
            >
              {confirming ? 'Confirming...' : 'Deliver Credits'}
            </Button>
          </>
        }
      >
        {confirmTarget && (
          <form id="sms-confirm-form" onSubmit={handleConfirm} className="space-y-4">
            <p className="text-xs font-medium text-muted-foreground">
              {confirmTarget.schoolName} requested <strong>{confirmTarget.packageName}</strong> ({confirmTarget.credits.toLocaleString()} credits) for <strong>{confirmTarget.currency} {confirmTarget.amount.toFixed(2)}</strong>.
            </p>
            <div className="space-y-2">
              <label className="text-xs font-bold text-foreground">External Payment Reference *</label>
              <Input
                value={confirmReference}
                onChange={(e) => setConfirmReference(e.target.value)}
                placeholder="e.g. MoMo Ref ID or Bank Transaction Code"
                required
                minLength={3}
              />
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
