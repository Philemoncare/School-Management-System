'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  SettingRow,
  SettingsLoading,
  SettingsNotice,
  SettingsPageHeader,
  SettingsSection,
  useSettingsAccess,
} from '@/components/settings/settings-ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  AlertTriangle, Bell, CheckCircle2, FileText, History, Loader2, Mail, Plus,
  RefreshCw, Send, Smartphone, XCircle, Zap,
} from 'lucide-react';

interface SmsIdentity {
  schoolId: string;
  schoolName: string;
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
}

interface SmsUsage {
  total: number;
  accepted: number;
  delivered: number;
  failed: number;
  pending: number;
  creditsUsed: number;
}

interface SmsMessageRow {
  id: string;
  title: string;
  preview: string;
  senderId: string | null;
  status: string;
  credits: number | null;
  createdAt: string | null;
  source: string;
}

const identityBadge = (status: SmsIdentity['status']) => {
  if (status === 'APPROVED') return <Badge className="text-[10px] font-bold">Approved</Badge>;
  if (status === 'PENDING') return <Badge variant="outline" className="text-[10px] font-bold">Awaiting approval</Badge>;
  if (status === 'REJECTED') return <Badge variant="destructive" className="text-[10px] font-bold">Rejected</Badge>;
  return <Badge variant="outline" className="text-[10px] font-bold">Not requested</Badge>;
};

/**
 * Communication settings.
 *
 * Shows the school's real SMS credit balance (`GET /school/sms/balance`) and
 * links into the modules that own sending, history and announcements. Provider
 * credentials stay on the platform side, so nothing here is editable.
 */
export default function CommunicationConfigPage() {
  const { canManage } = useSettingsAccess(['SCHOOL_ADMIN', 'ADMIN']);

  const [loading, setLoading] = useState(true);
  const [balance, setBalance] = useState<any>(null);
  const [balanceError, setBalanceError] = useState('');
  const [identity, setIdentity] = useState<SmsIdentity | null>(null);
  const [identityError, setIdentityError] = useState('');
  const [usage, setUsage] = useState<SmsUsage | null>(null);
  const [messages, setMessages] = useState<SmsMessageRow[]>([]);
  const [identityForm, setIdentityForm] = useState({
    brandName: '',
    senderId: '',
    emailFromName: '',
    emailFromAddress: '',
  });
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [identityNotice, setIdentityNotice] = useState('');
  const [identityFailure, setIdentityFailure] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setBalanceError('');
    setIdentityError('');
    const [balanceResult, identityResult, usageResult, messagesResult] =
      await Promise.allSettled([
        apiFetch('/school/sms/balance'),
        apiFetch('/school/sms/identity'),
        apiFetch('/school/sms/usage'),
        apiFetch('/school/sms/messages?take=10'),
      ]);

    if (balanceResult.status === 'fulfilled') {
      setBalance(balanceResult.value);
    } else {
      setBalance(null);
      setBalanceError(
        (balanceResult.reason as any)?.message || 'Unable to read the SMS credit balance.',
      );
    }

    if (identityResult.status === 'fulfilled') {
      const value = identityResult.value as SmsIdentity;
      setIdentity(value);
      setIdentityForm({
        brandName: value.brandName || value.schoolName || '',
        senderId: value.requestedSenderId || value.approvedSenderId || '',
        emailFromName: value.emailFromName || '',
        emailFromAddress: value.emailFromAddress || '',
      });
    } else {
      setIdentity(null);
      setIdentityError(
        (identityResult.reason as any)?.message || 'Unable to read the sender identity.',
      );
    }

    setUsage(usageResult.status === 'fulfilled' ? (usageResult.value as SmsUsage) : null);
    setMessages(
      messagesResult.status === 'fulfilled'
        ? (((messagesResult.value as any)?.items as SmsMessageRow[]) || [])
        : [],
    );

    setLoading(false);
  }, []);

  async function saveIdentity(event: React.FormEvent) {
    event.preventDefault();
    setSavingIdentity(true);
    setIdentityNotice('');
    setIdentityFailure('');
    try {
      const updated = await apiFetch('/school/sms/identity', {
        method: 'PATCH',
        body: JSON.stringify({
          brandName: identityForm.brandName.trim(),
          senderId: identityForm.senderId.trim() || undefined,
          emailFromName: identityForm.emailFromName.trim(),
          emailFromAddress: identityForm.emailFromAddress.trim(),
        }),
      });
      setIdentity(updated as SmsIdentity);
      setIdentityNotice(
        'Your request was saved. Messages keep using the currently approved identity until the platform administrator approves the new sender ID.',
      );
    } catch (err: any) {
      setIdentityFailure(err?.message || 'Unable to save the sender identity.');
    } finally {
      setSavingIdentity(false);
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <SettingsLoading label="Loading communication settings…" />;

  const lowBalance = balance && Number(balance.smsCreditBalance) < 10;

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <SettingsPageHeader
        title="Communication Settings"
        description="SMS credits, messaging channels and announcement access for your school."
        actions={
          canManage && (
            <Link href="/dashboard/sms/purchase">
              <Button leftIcon={<Plus className="w-4 h-4" />}>Purchase SMS Credits</Button>
            </Link>
          )
        }
      />

      {/* SMS Credit Balance */}
      <SettingsSection
        title="SMS Credit Balance"
        icon={Smartphone}
        actions={
          balance ? (
            <Badge variant={lowBalance ? 'destructive' : 'default'} className="text-[10px] font-bold">
              {balance.status || 'Unknown'}
            </Badge>
          ) : undefined
        }
      >
        {balanceError ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-warm-600">{balanceError}</p>
            <Button variant="outline" size="xs" leftIcon={<RefreshCw size={14} />} onClick={load}>
              Retry
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl sm:text-4xl font-bold text-charcoal-900">
                {Number(balance?.smsCreditBalance ?? 0)}
              </span>
              <span className="text-warm-500 font-medium">credits</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-3 rounded-lg border border-warm-200 bg-ivory-50">
                <p className="text-[10px] font-bold uppercase text-warm-500">School</p>
                <p className="text-sm font-medium text-charcoal-900 mt-1">
                  {balance?.schoolName || '—'}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-warm-200 bg-ivory-50">
                <p className="text-[10px] font-bold uppercase text-warm-500">Currency</p>
                <p className="text-sm font-medium text-charcoal-900 mt-1">
                  {balance?.currency || 'USD'}
                </p>
              </div>
            </div>
            {lowBalance && (
              <SettingsNotice
                kind="error"
                message="Low SMS credit balance (under 10 credits). Purchase more credits to keep messages flowing."
              />
            )}
            {canManage && (
              <Link href="/dashboard/sms/purchase" className="block">
                <Button variant="outline" size="sm">
                  Purchase SMS Credits
                </Button>
              </Link>
            )}
          </>
        )}
      </SettingsSection>

      {/* School SMS sender identity */}
      <SettingsSection
        title="SMS Sender Identity"
        icon={Send}
        actions={identity ? identityBadge(identity.status) : undefined}
      >
        {identityError ? (
          <p className="text-sm text-warm-600">{identityError}</p>
        ) : identity ? (
          <>
            <p className="text-sm text-warm-600">
              All SMS leave through the platform's central Arkesel account. Recipients see your
              school's approved sender ID, never the platform name and never another school's.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-3 rounded-lg border border-warm-200 bg-ivory-50">
                <p className="text-[10px] font-bold uppercase text-warm-500">Approved sender ID</p>
                <p className="text-sm font-semibold text-charcoal-900 mt-1">
                  {identity.approvedSenderId || '—'}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-warm-200 bg-ivory-50">
                <p className="text-[10px] font-bold uppercase text-warm-500">Email display name</p>
                <p className="text-sm font-medium text-charcoal-900 mt-1 break-words">
                  {identity.emailFromName ||
                    `${identity.brandName || identity.schoolName} Administration`}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-warm-200 bg-ivory-50">
                <p className="text-[10px] font-bold uppercase text-warm-500">Requested</p>
                <p className="text-sm font-medium text-charcoal-900 mt-1">
                  {identity.requestedSenderId || '—'}
                </p>
              </div>
            </div>

            {identity.hasPendingRequest && identity.status === 'APPROVED' && (
              <SettingsNotice
                kind="success"
                message="A new sender ID request is awaiting platform approval. Messages keep using your currently approved identity in the meantime."
              />
            )}

            {!identity.canSendSms && (
              <SettingsNotice
                kind="error"
                message={
                  identity.status === 'REJECTED'
                    ? `The requested sender ID was rejected${identity.rejectedReason ? `: ${identity.rejectedReason}` : ''}. SMS cannot be sent until a new request is approved.`
                    : identity.status === 'PENDING'
                      ? 'A sender ID request is awaiting platform approval. SMS sending is blocked until it is approved under the central Arkesel account.'
                      : 'No sender ID has been approved yet, so school SMS cannot be sent. Request one below.'
                }
              />
            )}

            {canManage && (
              <form onSubmit={saveIdentity} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-charcoal-700">
                      Preferred brand name
                    </label>
                    <Input
                      value={identityForm.brandName}
                      onChange={(event) =>
                        setIdentityForm((current) => ({
                          ...current,
                          brandName: event.target.value,
                        }))
                      }
                      placeholder="Greenwood International School"
                      maxLength={120}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-charcoal-700">
                      Requested SMS sender ID
                    </label>
                    <Input
                      value={identityForm.senderId}
                      onChange={(event) =>
                        setIdentityForm((current) => ({
                          ...current,
                          senderId: event.target.value.toUpperCase(),
                        }))
                      }
                      placeholder="GREENWOOD"
                      maxLength={11}
                    />
                    <p className="mt-1 text-[11px] text-warm-500">
                      3-11 letters or digits. The platform must register it with Arkesel before
                      approval.
                    </p>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-charcoal-700">
                      Email display name
                    </label>
                    <Input
                      value={identityForm.emailFromName}
                      onChange={(event) =>
                        setIdentityForm((current) => ({
                          ...current,
                          emailFromName: event.target.value,
                        }))
                      }
                      placeholder={`${identity.brandName || identity.schoolName} Administration`}
                      maxLength={120}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-charcoal-700">
                      Verified email address (optional)
                    </label>
                    <Input
                      value={identityForm.emailFromAddress}
                      onChange={(event) =>
                        setIdentityForm((current) => ({
                          ...current,
                          emailFromAddress: event.target.value,
                        }))
                      }
                      placeholder="noreply@yourschool.edu.gh"
                      type="email"
                    />
                    <p className="mt-1 text-[11px] text-warm-500">
                      Used only after the platform verifies it with the email provider.
                    </p>
                  </div>
                </div>

                {identityNotice && <SettingsNotice kind="success" message={identityNotice} />}
                {identityFailure && <SettingsNotice kind="error" message={identityFailure} />}

                <Button type="submit" disabled={savingIdentity} leftIcon={
                  savingIdentity ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />
                }>
                  {savingIdentity ? 'Saving request…' : 'Save identity request'}
                </Button>
              </form>
            )}
          </>
        ) : null}
      </SettingsSection>

      {/* SMS usage and recent sends */}
      <SettingsSection
        title="SMS Usage & Delivery"
        icon={History}
        actions={
          <Link href="/communications/delivery">
            <Button variant="outline" size="xs" leftIcon={<FileText size={14} />}>
              Full history
            </Button>
          </Link>
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: 'Total', value: usage?.total ?? 0 },
            { label: 'Accepted', value: usage?.accepted ?? 0 },
            { label: 'Delivered', value: usage?.delivered ?? 0 },
            { label: 'Failed', value: usage?.failed ?? 0 },
            { label: 'Pending', value: usage?.pending ?? 0 },
          ].map((stat) => (
            <div key={stat.label} className="p-3 rounded-lg border border-warm-200 bg-ivory-50">
              <p className="text-[10px] font-bold uppercase text-warm-500">{stat.label}</p>
              <p className="text-xl font-bold text-charcoal-900 mt-1">{stat.value}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-warm-500">
          {usage?.creditsUsed ?? 0} SMS credit(s) used. Acceptance means Arkesel queued the message;
          delivered is only shown once a carrier delivery report arrives.
        </p>

        {messages.length === 0 ? (
          <p className="text-sm text-warm-600">No SMS has been sent by this school yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase text-warm-500 border-b border-warm-200">
                  <th className="py-2 pr-4">Message</th>
                  <th className="py-2 pr-4">Sender ID</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Credits</th>
                  <th className="py-2">Date</th>
                </tr>
              </thead>
              <tbody>
                {messages.map((message) => (
                  <tr key={message.id} className="border-b border-warm-100 last:border-0">
                    <td className="py-2 pr-4 max-w-xs">
                      <p className="font-medium text-charcoal-900 truncate">{message.title}</p>
                      <p className="text-xs text-warm-500 truncate">{message.preview}</p>
                    </td>
                    <td className="py-2 pr-4 text-xs font-semibold">
                      {message.senderId || '—'}
                    </td>
                    <td className="py-2 pr-4">
                      <span className="inline-flex items-center gap-1 text-xs">
                        {message.status === 'DELIVERED' || message.status === 'SENT' ? (
                          <CheckCircle2 size={13} className="text-forest-600" />
                        ) : message.status === 'FAILED' ? (
                          <XCircle size={13} className="text-red-600" />
                        ) : (
                          <Loader2 size={13} className="text-warm-500" />
                        )}
                        {message.status}
                      </span>
                    </td>
                    <td className="py-2 pr-4 text-xs">{message.credits ?? '—'}</td>
                    <td className="py-2 text-xs text-warm-500">
                      {message.createdAt ? new Date(message.createdAt).toLocaleString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SettingsSection>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* SMS & Email */}
        <SettingsSection title="SMS & Email" icon={Mail}>
          <p className="text-sm text-warm-600">
            Configure school-level SMS and email communication preferences. Global SMS provider
            credentials and API keys are managed by the Platform Super Admin.
          </p>
          <SettingRow
            label="Send SMS & Email"
            description="Compose and send messages to students, parents, and staff."
            icon={Smartphone}
            href="/communications"
            canManage={canManage}
          />
          <SettingRow
            label="Message History"
            description="View delivery status and history of all school communications."
            icon={FileText}
            href="/communications/delivery"
            canManage={canManage}
          />
          <SettingRow
            label="Announcements"
            description="Publish school-wide announcements to students, parents, and staff."
            icon={Bell}
            href="/dashboard/announcements"
            canManage={canManage}
          />
        </SettingsSection>

        {/* Feature-gated channels */}
        <SettingsSection title="Channel Availability" icon={Bell}>
          <p className="text-sm text-warm-600">
            Which communication channels your school may use is decided by platform feature flags.
          </p>
          <SettingRow
            label="Feature Access"
            description="See which communication features (messaging, SMS) are enabled for your school."
            icon={Zap}
            href="/settings/features"
            canManage={canManage}
          />
          <SettingRow
            label="SMS Spend"
            description="Review the school's SMS balance and usage."
            icon={Smartphone}
            href="/dashboard/sms/balance"
            canManage={canManage}
          />
        </SettingsSection>

        {/* Platform callout */}
        <Card className="border-sage-200 bg-sage-50/50 lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-forest-700" /> Platform-Level SMS
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4">
            <p className="text-sm text-forest-800 mb-3">
              SMS gateway configuration, provider credentials (Twilio, Arkesel, etc.), and SMS
              package pricing are controlled exclusively by the Platform Super Admin. Your school
              can only purchase credits and send messages within its balance.
            </p>
            <div className="space-y-2">
              <div className="flex items-center gap-2 p-2 rounded-lg bg-forest-100/50 border border-forest-200/50 text-xs text-forest-800">
                <span className="w-2 h-2 rounded-full bg-forest-500" />
                <span>Platform SMS credentials are NOT accessible from school settings.</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded-lg bg-forest-100/50 border border-forest-200/50 text-xs text-forest-800">
                <span className="w-2 h-2 rounded-full bg-forest-500" />
                <span>SMS credit purchases and deductions are tracked per-school.</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
