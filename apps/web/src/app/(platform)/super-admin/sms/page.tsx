'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { showFeedback } from '@/components/layout/global-feedback';
import { useAuth } from '@/context/auth-context';
import {
  collectUserRoles,
  isPlatformOperator,
  isPlatformSuperAdmin,
} from '@/lib/auth/roles';
import {
  Activity, AlertTriangle, ArrowLeft, CheckCircle2, Clock, KeyRound, Loader2, Mail,
  Phone, Power, RefreshCw, Search, Send, ShieldCheck, Smartphone, Wallet, XCircle,
} from 'lucide-react';

interface Overview {
  total: number;
  accepted: number;
  delivered: number;
  failed: number;
  pending: number;
  creditsUsed: number;
  totalSchools: number;
  approvedSchools: number;
  awaitingSenderApproval: number;
  statusCounts: Record<string, number>;
  schools: Array<{
    schoolId: string;
    schoolName: string;
    schoolCode: string | null;
    total: number;
    accepted: number;
    delivered: number;
    failed: number;
    pending: number;
    creditsUsed: number;
    senderIds: string[];
  }>;
}

interface SenderIdentity {
  schoolId: string;
  schoolName: string;
  schoolCode: string;
  schoolStatus: string;
  brandName: string | null;
  requestedSenderId: string | null;
  approvedSenderId: string | null;
  status: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  requestedAt: string | null;
  approvedAt: string | null;
  rejectedReason: string | null;
  emailFromName: string | null;
  emailFromAddress: string | null;
  canSendSms: boolean;
  hasPendingRequest: boolean;
  studentCount: number;
}

interface MessageRow {
  id: string;
  schoolId: string | null;
  schoolName: string | null;
  schoolCode: string | null;
  source: string;
  title: string;
  preview: string;
  recipient: string | null;
  senderId: string | null;
  provider: string | null;
  providerRef: string | null;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  providerStatus: number | null;
  providerResponse: string | null;
  credits: number | null;
  createdAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
}

interface GatewayView {
  provider: 'arkesel';
  enabled: boolean;
  configured: boolean;
  missingConfiguration: string[];
  apiKey: {
    configured: boolean;
    source: 'database' | 'environment' | 'none';
    masked: string | null;
    last4: string | null;
    error: string | null;
  };
  senderId: string | null;
  senderIdSource: 'database' | 'environment' | 'none';
  baseUrl: string;
  countryCode: string;
  lowBalanceThreshold: number;
  balance: {
    value: number | null;
    checkedAt: string | null;
    accountName: string | null;
    error: string | null;
    low: boolean;
    threshold: number;
  };
  updatedAt: string | null;
  updatedById: string | null;
  balanceCheck?: { ok: boolean; checkedAt: string; error: string | null };
}

const statusBadge = (status: string) => {
  if (status === 'DELIVERED') return <Badge className="text-[10px] font-bold">Delivered</Badge>;
  if (status === 'SENT') return <Badge variant="outline" className="text-[10px] font-bold">Accepted</Badge>;
  if (status === 'FAILED') return <Badge variant="destructive" className="text-[10px] font-bold">Failed</Badge>;
  return <Badge variant="outline" className="text-[10px] font-bold">{status}</Badge>;
};

const identityBadge = (status: SenderIdentity['status']) => {
  if (status === 'APPROVED') return <Badge className="text-[10px] font-bold">Approved</Badge>;
  if (status === 'PENDING') return <Badge variant="outline" className="text-[10px] font-bold">Pending</Badge>;
  if (status === 'REJECTED') return <Badge variant="destructive" className="text-[10px] font-bold">Rejected</Badge>;
  return <Badge variant="outline" className="text-[10px] font-bold">Not requested</Badge>;
};

export default function SuperAdminSmsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = collectUserRoles(user, activeSchoolId);
  const canOperate = isPlatformOperator(roles);
  const canConfigure = isPlatformSuperAdmin(roles);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [identities, setIdentities] = useState<SenderIdentity[]>([]);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [gateway, setGateway] = useState<GatewayView | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [testingGateway, setTestingGateway] = useState(false);
  const [credentialModal, setCredentialModal] = useState(false);
  const [savingCredentials, setSavingCredentials] = useState(false);
  const [credentialForm, setCredentialForm] = useState({
    apiKey: '',
    senderId: '',
    baseUrl: '',
    lowBalanceThreshold: '',
  });
  const [disableModal, setDisableModal] = useState(false);
  const [togglingGateway, setTogglingGateway] = useState(false);

  const [search, setSearch] = useState('');
  const [identityStatus, setIdentityStatus] = useState('');
  const [messageSchool, setMessageSchool] = useState('');
  const [messageStatus, setMessageStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [target, setTarget] = useState<SenderIdentity | null>(null);
  const [review, setReview] = useState({
    action: 'APPROVE' as 'APPROVE' | 'REJECT',
    senderId: '',
    brandName: '',
    reason: '',
    emailFromName: '',
    emailFromAddress: '',
  });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams();
      if (from) query.set('from', from);
      if (to) query.set('to', to);

      const [overviewResult, identityResult] = await Promise.allSettled([
        apiFetch(`/super-admin/sms/overview?${query.toString()}`),
        apiFetch(
          `/super-admin/sms/sender-identities?${new URLSearchParams({
            ...(search ? { search } : {}),
            ...(identityStatus ? { status: identityStatus } : {}),
          }).toString()}`,
        ),
      ]);

      if (overviewResult.status === 'fulfilled') {
        setOverview(overviewResult.value as Overview);
      } else {
        setError((overviewResult.reason as any)?.message || 'Unable to load SMS statistics.');
      }

      if (identityResult.status === 'fulfilled') {
        setIdentities(((identityResult.value as any)?.items as SenderIdentity[]) || []);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [from, to, search, identityStatus]);

  /**
   * The gateway read performs a live Arkesel balance check, so it is kept out of
   * the filter-driven loader; otherwise every keystroke in the search box would
   * call the provider.
   */
  const loadGateway = useCallback(async () => {
    try {
      const result = await apiFetch('/super-admin/sms/gateway');
      setGateway(result as GatewayView);
    } catch (err: any) {
      setError(err?.message || 'Unable to load the Arkesel gateway.');
    }
  }, []);

  const loadMessages = useCallback(async () => {
    const query = new URLSearchParams();
    if (messageSchool) query.set('schoolId', messageSchool);
    if (messageStatus) query.set('status', messageStatus);
    if (from) query.set('from', from);
    if (to) query.set('to', to);
    query.set('take', '100');
    try {
      const result = await apiFetch(`/super-admin/sms/messages?${query.toString()}`);
      setMessages(((result as any)?.items as MessageRow[]) || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load SMS records.');
    }
  }, [messageSchool, messageStatus, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    void loadGateway();
  }, [loadGateway]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  function openReview(identity: SenderIdentity, action: 'APPROVE' | 'REJECT') {
    setTarget(identity);
    setReview({
      action,
      senderId: identity.requestedSenderId || identity.approvedSenderId || '',
      brandName: identity.brandName || identity.schoolName,
      reason: '',
      emailFromName: identity.emailFromName || '',
      emailFromAddress: identity.emailFromAddress || '',
    });
  }

  async function submitReview() {
    if (!target) return;
    setSaving(true);
    try {
      await apiFetch(`/super-admin/sms/sender-identities/${target.schoolId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: review.action,
          ...(review.action === 'APPROVE'
            ? {
                senderId: review.senderId,
                brandName: review.brandName,
                emailFromName: review.emailFromName,
                emailFromAddress: review.emailFromAddress,
              }
            : { reason: review.reason }),
        }),
      });
      showFeedback(
        'SUCCESS',
        review.action === 'APPROVE'
          ? `Sender identity approved for ${target.schoolName}.`
          : `Sender request rejected for ${target.schoolName}.`,
      );
      setTarget(null);
      await load(true);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Unable to update the sender identity.');
    } finally {
      setSaving(false);
    }
  }

  async function refreshBalance() {
    setTestingGateway(true);
    try {
      const result = (await apiFetch('/super-admin/sms/gateway/test', {
        method: 'POST',
      })) as any;
      setGateway({
        ...(result.gateway as GatewayView),
        balanceCheck: {
          ok: Boolean(result.ok),
          checkedAt: new Date().toISOString(),
          error: result.balance?.error ?? null,
        },
      });
      showFeedback(
        result.ok ? 'SUCCESS' : 'ERROR',
        result.ok
          ? `Arkesel responded in ${result.latencyMs} ms. Account balance: ${result.balance?.balance} credits.`
          : result.balance?.error || 'Arkesel could not be reached.',
      );
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Unable to reach the Arkesel gateway.');
    } finally {
      setTestingGateway(false);
    }
  }

  function openCredentialModal() {
    setCredentialForm({
      apiKey: '',
      senderId: gateway?.senderId || '',
      baseUrl: gateway?.baseUrl || '',
      lowBalanceThreshold: String(gateway?.lowBalanceThreshold ?? 50),
    });
    setCredentialModal(true);
  }

  async function saveCredentials() {
    setSavingCredentials(true);
    try {
      const payload: Record<string, unknown> = {};
      const apiKey = credentialForm.apiKey.trim();
      if (apiKey) payload.apiKey = apiKey;
      const senderId = credentialForm.senderId.trim().toUpperCase();
      if (senderId !== (gateway?.senderId || '')) payload.senderId = senderId;
      const baseUrl = credentialForm.baseUrl.trim();
      if (baseUrl !== (gateway?.baseUrl || '')) payload.baseUrl = baseUrl;
      const threshold = Number(credentialForm.lowBalanceThreshold);
      if (
        credentialForm.lowBalanceThreshold.trim() !== '' &&
        Number.isFinite(threshold) &&
        threshold !== gateway?.lowBalanceThreshold
      ) {
        payload.lowBalanceThreshold = threshold;
      }

      if (!Object.keys(payload).length) {
        setCredentialModal(false);
        return;
      }

      const updated = (await apiFetch('/super-admin/sms/gateway', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })) as GatewayView;
      setGateway({ ...updated, balanceCheck: gateway?.balanceCheck });
      setCredentialModal(false);
      showFeedback(
        'SUCCESS',
        payload.apiKey
          ? 'Arkesel credentials saved. Run “Test connection” to confirm the new key.'
          : 'Arkesel gateway settings saved.',
      );
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Unable to save the gateway settings.');
    } finally {
      setSavingCredentials(false);
    }
  }

  async function changeGatewayState(enabled: boolean) {
    setTogglingGateway(true);
    try {
      const updated = (await apiFetch('/super-admin/sms/gateway/enabled', {
        method: 'PATCH',
        body: JSON.stringify({
          enabled,
          ...(enabled ? {} : { confirmDisable: true }),
        }),
      })) as GatewayView;
      setGateway({ ...updated, balanceCheck: gateway?.balanceCheck });
      setDisableModal(false);
      showFeedback(
        'SUCCESS',
        enabled
          ? 'Central SMS gateway enabled. Schools can send through their approved sender IDs again.'
          : 'Central SMS gateway disabled. No school can send SMS until it is re-enabled.',
      );
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Unable to change the gateway state.');
    } finally {
      setTogglingGateway(false);
    }
  }

  const pendingCount = useMemo(
    () => identities.filter((identity) => identity.hasPendingRequest).length,
    [identities],
  );

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/super-admin/sms-credits"
            className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700"
          >
            <ArrowLeft size={14} /> SMS credits &amp; billing
          </Link>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl mt-2">
            Central SMS &amp; Sender Identities
          </h1>
          <p className="text-sm text-warm-600">
            One Arkesel account owned by the platform. Every school sends through it under its own
            approved sender ID.
          </p>
        </div>
        <Button
          variant="outline"
          leftIcon={<RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />}
          onClick={() => {
            load(true);
            void loadGateway();
          }}
          disabled={refreshing}
        >
          Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-sm text-warm-500">
          <Loader2 className="mx-auto mb-2 animate-spin" size={20} /> Loading SMS operations…
        </div>
      ) : (
        <>
          {gateway && !gateway.enabled && (
            <div className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700">
              <AlertTriangle size={14} className="mr-1 inline" />
              SMS is disabled for the entire platform. No school can send until the gateway is
              re-enabled.
            </div>
          )}
          {gateway?.balance.error && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <AlertTriangle size={14} className="mr-1 inline" />
              Live balance check failed: {gateway.balance.error}
              {gateway.balance.value !== null &&
                ` Showing the last successful reading${gateway.balance.checkedAt ? ` from ${new Date(gateway.balance.checkedAt).toLocaleString()}` : ''}.`}
            </div>
          )}
          {gateway?.balance.low && (
            <div className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700">
              <AlertTriangle size={14} className="mr-1 inline" />
              Arkesel balance is {gateway.balance.value} credits, at or below the{' '}
              {gateway.balance.threshold}-credit alert threshold. Top up the central account before
              school messages start failing.
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Provider balance */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Wallet size={16} /> Arkesel account balance
                </CardTitle>
                <Button
                  variant="outline"
                  size="xs"
                  leftIcon={
                    <RefreshCw size={14} className={testingGateway ? 'animate-spin' : ''} />
                  }
                  onClick={refreshBalance}
                  disabled={testingGateway}
                >
                  Check now
                </Button>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="flex items-end gap-2">
                  <p className="text-3xl font-black text-charcoal-900">
                    {gateway?.balance.value ?? '—'}
                  </p>
                  <p className="pb-1 text-xs text-warm-500">credits</p>
                  {gateway && (
                    <Badge
                      variant={gateway.balance.low ? 'destructive' : 'outline'}
                      className="mb-1 text-[10px] font-bold"
                    >
                      {gateway.balance.low ? 'Low balance' : 'Healthy'}
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-warm-500">
                  Fetched from Arkesel&apos;s account-balance endpoint. This is the provider
                  wallet, never a SchoolMA estimate — school consumption is tracked separately
                  below.
                </p>
                <div className="grid gap-1 text-xs text-warm-600">
                  <p>
                    <span className="font-semibold">Account:</span>{' '}
                    {gateway?.balance.accountName || '—'}
                  </p>
                  <p>
                    <span className="font-semibold">Last successful check:</span>{' '}
                    {gateway?.balance.checkedAt
                      ? new Date(gateway.balance.checkedAt).toLocaleString()
                      : 'never'}
                  </p>
                  <p>
                    <span className="font-semibold">Low-balance alert at:</span>{' '}
                    {gateway?.balance.threshold ?? 50} credits
                  </p>
                  {gateway?.balance.error && (
                    <p className="text-red-600">Last error: {gateway.balance.error}</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Credentials & controls */}
            <Card>
              <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <ShieldCheck size={16} /> Central gateway &amp; API credentials
                </CardTitle>
                <Badge
                  variant={gateway?.enabled ? 'outline' : 'destructive'}
                  className="text-[10px] font-bold"
                >
                  {gateway?.enabled ? 'Gateway enabled' : 'Gateway disabled'}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-2 text-xs text-warm-600 sm:grid-cols-2">
                  <div>
                    <p className="text-[10px] font-bold uppercase text-warm-500">API key</p>
                    <p className="mt-0.5 font-mono text-sm text-charcoal-900">
                      {gateway?.apiKey.masked || 'Not set'}
                    </p>
                    <p className="text-[11px] text-warm-500">
                      Source: {gateway?.apiKey.source || 'none'} · stored encrypted on the backend
                    </p>
                    {gateway?.apiKey.error && (
                      <p className="text-[11px] text-red-600">{gateway.apiKey.error}</p>
                    )}
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase text-warm-500">
                      Platform sender
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-charcoal-900">
                      {gateway?.senderId || '—'}
                    </p>
                    <p className="text-[11px] text-warm-500">
                      Source: {gateway?.senderIdSource || 'none'} · platform messages only
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase text-warm-500">Base URL</p>
                    <p className="mt-0.5 break-all text-[11px] text-charcoal-900">
                      {gateway?.baseUrl || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase text-warm-500">Country</p>
                    <p className="mt-0.5 text-sm font-semibold text-charcoal-900">
                      +{gateway?.countryCode || '233'}
                    </p>
                  </div>
                </div>

                {gateway?.apiKey.error && (
                  <p className="rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800">
                    {gateway.apiKey.error}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {canConfigure && (
                    <Button
                      size="xs"
                      variant="outline"
                      leftIcon={<KeyRound size={13} />}
                      onClick={openCredentialModal}
                    >
                      Manage credentials
                    </Button>
                  )}
                  {canOperate && (
                    <Button
                      size="xs"
                      variant="outline"
                      leftIcon={
                        <ShieldCheck size={13} className={testingGateway ? 'animate-pulse' : ''} />
                      }
                      onClick={refreshBalance}
                      disabled={testingGateway}
                    >
                      {testingGateway ? 'Testing...' : 'Test connection'}
                    </Button>
                  )}
                  {canConfigure && (
                    gateway?.enabled ? (
                      <Button
                        size="xs"
                        variant="outline"
                        className="border-danger-200 text-danger-700"
                        leftIcon={<Power size={13} />}
                        onClick={() => setDisableModal(true)}
                      >
                        Disable SMS
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        leftIcon={<Power size={13} />}
                        onClick={() => changeGatewayState(true)}
                        disabled={togglingGateway}
                      >
                        {togglingGateway ? 'Enabling...' : 'Enable SMS'}
                      </Button>
                    )
                  )}
                </div>

                <p className="text-[11px] text-warm-500">
                  Keys never reach the browser: the dashboard only ever receives a masked value.
                  All Arkesel calls are made by the SchoolMA backend.
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Totals */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              { label: 'Schools', value: overview?.totalSchools ?? 0, icon: ShieldCheck },
              { label: 'Messages', value: overview?.total ?? 0, icon: Send },
              { label: 'Accepted', value: overview?.accepted ?? 0, icon: CheckCircle2 },
              { label: 'Delivered', value: overview?.delivered ?? 0, icon: Activity },
              { label: 'Failed', value: overview?.failed ?? 0, icon: XCircle },
              { label: 'Pending', value: overview?.pending ?? 0, icon: Clock },
              { label: 'Credits used', value: overview?.creditsUsed ?? 0, icon: Smartphone },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <div key={stat.label} className="rounded-xl border border-warm-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold uppercase text-warm-500">{stat.label}</p>
                    <Icon size={14} className="text-warm-400" />
                  </div>
                  <p className="mt-1 text-xl font-bold text-charcoal-900">{stat.value}</p>
                </div>
              );
            })}
          </div>

          {/* Sender identities */}
          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Phone size={16} /> Sender ID approvals
                {pendingCount > 0 && (
                  <Badge variant="destructive" className="text-[10px]">
                    {pendingCount} awaiting
                  </Badge>
                )}
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-2.5 text-warm-400" size={14} />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="School, brand or sender ID"
                    className="h-9 w-56 pl-7"
                  />
                </div>
                <select
                  value={identityStatus}
                  onChange={(event) => setIdentityStatus(event.target.value)}
                  className="h-9 rounded-lg border border-warm-200 bg-white px-2 text-xs"
                >
                  <option value="">All statuses</option>
                  <option value="PENDING">Pending</option>
                  <option value="APPROVED">Approved</option>
                  <option value="REJECTED">Rejected</option>
                  <option value="NONE">Not requested</option>
                </select>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-warm-200 text-left text-[10px] uppercase text-warm-500">
                    <th className="py-2 pr-4">School</th>
                    <th className="py-2 pr-4">Brand</th>
                    <th className="py-2 pr-4">Requested</th>
                    <th className="py-2 pr-4">Approved</th>
                    <th className="py-2 pr-4">Email identity</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {identities.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-xs text-warm-500">
                        No schools match this filter.
                      </td>
                    </tr>
                  )}
                  {identities.map((identity) => (
                    <tr key={identity.schoolId} className="border-b border-warm-100 last:border-0">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-charcoal-900">{identity.schoolName}</p>
                        <p className="text-[11px] text-warm-500">
                          {identity.schoolCode} · {identity.studentCount} students
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-xs">{identity.brandName || '—'}</td>
                      <td className="py-3 pr-4 text-xs font-semibold">
                        {identity.requestedSenderId || '—'}
                      </td>
                      <td className="py-3 pr-4 text-xs font-semibold">
                        {identity.approvedSenderId || '—'}
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        <p>{identity.emailFromName || '—'}</p>
                        <p className="text-[11px] text-warm-500">
                          {identity.emailFromAddress || 'platform address'}
                        </p>
                      </td>
                      <td className="py-3 pr-4">
                        {identityBadge(identity.status)}
                        {identity.status === 'APPROVED' && identity.hasPendingRequest && (
                          <p className="mt-1 text-[11px] font-semibold text-forest-700">
                            New ID awaiting review
                          </p>
                        )}
                        {identity.rejectedReason && (
                          <p className="mt-1 max-w-[180px] text-[11px] text-red-600">
                            {identity.rejectedReason}
                          </p>
                        )}
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-2">
                          {canOperate && (
                            <>
                              <Button
                                size="xs"
                                onClick={() => openReview(identity, 'APPROVE')}
                                disabled={
                                  !identity.requestedSenderId && !identity.approvedSenderId
                                }
                              >
                                {identity.status === 'APPROVED' ? 'Update' : 'Approve'}
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() => openReview(identity, 'REJECT')}
                              >
                                Reject
                              </Button>
                            </>
                          )}
                          {!canOperate && (
                            <span className="text-[10px] font-semibold uppercase text-warm-500">Read only</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Per-school usage */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Smartphone size={16} /> Usage by school
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-warm-200 text-left text-[10px] uppercase text-warm-500">
                    <th className="py-2 pr-4">School</th>
                    <th className="py-2 pr-4">Sender ID(s)</th>
                    <th className="py-2 pr-4">Messages</th>
                    <th className="py-2 pr-4">Accepted</th>
                    <th className="py-2 pr-4">Delivered</th>
                    <th className="py-2 pr-4">Failed</th>
                    <th className="py-2">Credits</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.schools || []).length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-xs text-warm-500">
                        No SMS activity in this period.
                      </td>
                    </tr>
                  )}
                  {(overview?.schools || []).map((school) => (
                    <tr key={school.schoolId} className="border-b border-warm-100 last:border-0">
                      <td className="py-2 pr-4 font-medium">{school.schoolName}</td>
                      <td className="py-2 pr-4 text-xs">
                        {school.senderIds.length ? school.senderIds.join(', ') : '—'}
                      </td>
                      <td className="py-2 pr-4">{school.total}</td>
                      <td className="py-2 pr-4">{school.accepted}</td>
                      <td className="py-2 pr-4">{school.delivered}</td>
                      <td className="py-2 pr-4">{school.failed}</td>
                      <td className="py-2">{school.creditsUsed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Message log */}
          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Mail size={16} /> SMS records
              </CardTitle>
              <div className="flex flex-wrap items-end gap-2">
                <select
                  value={messageSchool}
                  onChange={(event) => setMessageSchool(event.target.value)}
                  className="h-9 rounded-lg border border-warm-200 bg-white px-2 text-xs"
                >
                  <option value="">All schools</option>
                  {identities.map((identity) => (
                    <option key={identity.schoolId} value={identity.schoolId}>
                      {identity.schoolName}
                    </option>
                  ))}
                </select>
                <select
                  value={messageStatus}
                  onChange={(event) => setMessageStatus(event.target.value)}
                  className="h-9 rounded-lg border border-warm-200 bg-white px-2 text-xs"
                >
                  <option value="">All statuses</option>
                  <option value="SENT">Accepted</option>
                  <option value="DELIVERED">Delivered</option>
                  <option value="FAILED">Failed</option>
                  <option value="PENDING">Pending</option>
                </select>
                <Input
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                  className="h-9 w-36"
                  aria-label="From date"
                />
                <Input
                  type="date"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  className="h-9 w-36"
                  aria-label="To date"
                />
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-warm-200 text-left text-[10px] uppercase text-warm-500">
                    <th className="py-2 pr-4">School</th>
                    <th className="py-2 pr-4">Message</th>
                    <th className="py-2 pr-4">Sender</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Provider ref</th>
                    <th className="py-2">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {messages.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-xs text-warm-500">
                        No SMS records match these filters.
                      </td>
                    </tr>
                  )}
                  {messages.map((message) => (
                    <tr key={message.id} className="border-b border-warm-100 last:border-0">
                      <td className="py-2 pr-4 text-xs">
                        <p className="font-medium text-charcoal-900">
                          {message.schoolName || 'Platform'}
                        </p>
                        <p className="text-[11px] text-warm-500">{message.schoolCode || '—'}</p>
                      </td>
                      <td className="py-2 pr-4 max-w-xs">
                        <p className="truncate font-medium">{message.title}</p>
                        <p className="truncate text-[11px] text-warm-500">{message.preview}</p>
                        {message.errorMessage && (
                          <p className="truncate text-[11px] text-red-600">
                            {message.errorCode}: {message.errorMessage}
                          </p>
                        )}
                        {message.providerResponse && (
                          <details className="mt-1">
                            <summary className="cursor-pointer text-[10px] text-warm-500">
                              Provider response
                            </summary>
                            <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded bg-warm-50 p-1 text-[10px] text-warm-700">
                              {message.providerResponse}
                            </pre>
                          </details>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-xs font-semibold">
                        {message.senderId || '—'}
                      </td>
                      <td className="py-2 pr-4">{statusBadge(message.status)}</td>
                      <td className="py-2 pr-4 text-[11px] text-warm-500">
                        <p>{message.providerRef || '—'}</p>
                        {message.providerStatus !== null && (
                          <p className="text-[10px]">HTTP {message.providerStatus}</p>
                        )}
                      </td>
                      <td className="py-2 text-[11px] text-warm-500">
                        {message.createdAt
                          ? new Date(message.createdAt).toLocaleString()
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}

      <Modal
        isOpen={Boolean(target)}
        onClose={() => setTarget(null)}
        title={
          review.action === 'APPROVE'
            ? `Approve sender identity${target ? ` · ${target.schoolName}` : ''}`
            : `Reject sender request${target ? ` · ${target.schoolName}` : ''}`
        }
        footerActions={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTarget(null)} disabled={saving}>
              Cancel
            </Button>
            <Button
              onClick={submitReview}
              disabled={saving || (review.action === 'REJECT' && !review.reason.trim())}
              leftIcon={saving ? <Loader2 size={14} className="animate-spin" /> : undefined}
            >
              {review.action === 'APPROVE' ? 'Approve' : 'Reject request'}
            </Button>
          </div>
        }
      >
        {review.action === 'APPROVE' ? (
          <div className="space-y-3">
            <div>
              <label className="text-xs font-semibold">Sender ID</label>
              <Input
                value={review.senderId}
                onChange={(event) =>
                  setReview((current) => ({
                    ...current,
                    senderId: event.target.value.toUpperCase(),
                  }))
                }
                maxLength={11}
                placeholder="GREENWOOD"
              />
              <p className="mt-1 text-[11px] text-warm-500">
                Only approve an ID that is registered under the central Arkesel account. It must
                not be in use by another school.
              </p>
            </div>
            <div>
              <label className="text-xs font-semibold">Brand name</label>
              <Input
                value={review.brandName}
                onChange={(event) =>
                  setReview((current) => ({ ...current, brandName: event.target.value }))
                }
                maxLength={120}
              />
            </div>
            <div>
              <label className="text-xs font-semibold">Email display name</label>
              <Input
                value={review.emailFromName}
                onChange={(event) =>
                  setReview((current) => ({ ...current, emailFromName: event.target.value }))
                }
                maxLength={120}
              />
            </div>
            <div>
              <label className="text-xs font-semibold">Verified email address (optional)</label>
              <Input
                value={review.emailFromAddress}
                onChange={(event) =>
                  setReview((current) => ({
                    ...current,
                    emailFromAddress: event.target.value,
                  }))
                }
                type="email"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-warm-600">
              The school will keep its previous approved identity, but cannot send SMS under the
              rejected request.
            </p>
            <label className="text-xs font-semibold">Reason</label>
            <textarea
              value={review.reason}
              onChange={(event) =>
                setReview((current) => ({ ...current, reason: event.target.value }))
              }
              rows={3}
              maxLength={500}
              className="w-full rounded-lg border border-warm-200 p-2 text-sm"
              placeholder="Not registered with Arkesel, or another school already uses this ID."
            />
          </div>
        )}
      </Modal>
      <Modal
        isOpen={credentialModal}
        onClose={() => setCredentialModal(false)}
        title="Central Arkesel credentials"
        footerActions={
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setCredentialModal(false)}
              disabled={savingCredentials}
            >
              Cancel
            </Button>
            <Button
              onClick={saveCredentials}
              disabled={savingCredentials}
              leftIcon={savingCredentials ? <Loader2 size={14} className="animate-spin" /> : undefined}
            >
              Save credentials
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold">Arkesel API key</label>
            <Input
              type="password"
              autoComplete="off"
              value={credentialForm.apiKey}
              onChange={(event) =>
                setCredentialForm((current) => ({ ...current, apiKey: event.target.value }))
              }
              placeholder={gateway?.apiKey.masked || 'Paste the new API key'}
            />
            <p className="mt-1 text-[11px] text-warm-500">
              Stored encrypted on the backend and never returned in clear text. Leave blank to
              keep the current key.
            </p>
          </div>
          <div>
            <label className="text-xs font-semibold">Platform sender ID (optional)</label>
            <Input
              value={credentialForm.senderId}
              onChange={(event) =>
                setCredentialForm((current) => ({
                  ...current,
                  senderId: event.target.value.toUpperCase(),
                }))
              }
              maxLength={11}
              placeholder={gateway?.senderId || 'SchooMA'}
            />
            <p className="mt-1 text-[11px] text-warm-500">
              Used only for platform messages (sign-in codes, alerts). School SMS uses each
              school&apos;s approved sender. Leave blank to use the environment value.
            </p>
          </div>
          <div>
            <label className="text-xs font-semibold">API base URL</label>
            <Input
              value={credentialForm.baseUrl}
              onChange={(event) =>
                setCredentialForm((current) => ({ ...current, baseUrl: event.target.value }))
              }
              placeholder="https://sms.arkesel.com"
            />
          </div>
          <div>
            <label className="text-xs font-semibold">Low-balance alert threshold (credits)</label>
            <Input
              type="number"
              min={0}
              value={credentialForm.lowBalanceThreshold}
              onChange={(event) =>
                setCredentialForm((current) => ({
                  ...current,
                  lowBalanceThreshold: event.target.value,
                }))
              }
            />
            <p className="mt-1 text-[11px] text-warm-500">
              The dashboard warns when the live Arkesel balance falls to or below this value.
            </p>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={disableModal}
        onClose={() => setDisableModal(false)}
        title="Disable SMS for every school?"
        footerActions={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDisableModal(false)}>
              Keep SMS enabled
            </Button>
            <Button
              className="bg-danger-600 text-white hover:bg-danger-700"
              onClick={() => changeGatewayState(false)}
              disabled={togglingGateway}
              leftIcon={togglingGateway ? <Loader2 size={14} className="animate-spin" /> : undefined}
            >
              Disable SMS now
            </Button>
          </div>
        }
      >
        <div className="space-y-2 text-sm text-warm-700">
          <p>
            This is a platform-wide change: <strong>every school</strong> stops sending SMS
            immediately, including announcements, fee reminders and guardian messages.
          </p>
          <p>
            Schools keep their approved sender IDs, credit balances and history. Messages
            attempted while the gateway is off are recorded as failed and do not consume credits.
          </p>
          <p>Re-enable the gateway as soon as the outbound issue is resolved.</p>
        </div>
      </Modal>
    </div>
  );
}
