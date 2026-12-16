'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { useFeatureStatus } from '@/hooks/use-feature-status';
import { CommunicationComposer } from '@/components/communications/communication-composer';
import { UnsupportedFeatureBanner } from '@/components/common/unsupported-feature-banner';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner, SkeletonLine } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import {
  Bell,
  CheckCircle2,
  Clock,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Smartphone,
  Users,
  XCircle,
} from 'lucide-react';

interface DashboardStats {
  sentToday: number;
  failedToday: number;
  scheduledCount: number;
  activeAnnouncements: number;
}

interface RecentCommunication {
  id: string;
  title: string;
  content: string;
  status: string;
  channels?: string[];
  createdAt: string;
  author?: { firstName?: string | null; lastName?: string | null } | null;
  _count?: { recipients?: number };
  contactRecipientCount?: number;
}

interface SmsUsage {
  total: number;
  delivered: number;
  failed: number;
  pending: number;
  creditsUsed: number;
}

function StatTile({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: number;
  hint: string;
  icon: React.ReactNode;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-overline">{label}</p>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground">
          {icon}
        </span>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        {value.toLocaleString()}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </Card>
  );
}

function ChannelIcon({ channel }: { channel: string }) {
  const icons: Record<string, React.ComponentType<{ className?: string }>> = {
    IN_APP: MessageSquare,
    EMAIL: Mail,
    SMS: Smartphone,
    WEBSOCKET: Send,
  };
  const Icon = icons[channel] ?? Send;
  return <Icon className="h-3.5 w-3.5" />;
}

export default function CommunicationsDashboard() {
  const { user, activeSchoolId } = useAuth();
  const roles = collectUserRoles(user, activeSchoolId);
  const canCompose = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN', 'TEACHER', 'ACADEMIC_COORDINATOR', 'HR', 'HR_OFFICER'].includes(
      role,
    ),
  );
  const canSeeSmsLedger = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT'].includes(role),
  );

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recent, setRecent] = useState<RecentCommunication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [smsBalance, setSmsBalance] = useState<number | null>(null);
  const [smsUsage, setSmsUsage] = useState<SmsUsage | null>(null);
  const [senderId, setSenderId] = useState<string | null>(null);
  const [smsError, setSmsError] = useState('');

  const [composerOpen, setComposerOpen] = useState(false);

  const { allStatuses, loading: checkingIntegrations, refresh: refreshIntegrations } =
    useFeatureStatus();

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [statsData, commsData] = await Promise.all([
        apiFetch('/communications/dashboard'),
        apiFetch('/communications?limit=5'),
      ]);
      setStats(statsData ?? null);
      setRecent(Array.isArray(commsData?.items) ? commsData.items : []);
    } catch (err) {
      setStats(null);
      setRecent([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSms = useCallback(async () => {
    if (!canSeeSmsLedger) return;
    setSmsError('');
    try {
      const [balance, usage, identity] = await Promise.all([
        apiFetch('/school/sms/balance'),
        apiFetch('/school/sms/usage'),
        apiFetch('/school/sms/identity'),
      ]);
      setSmsBalance(Number(balance?.smsCreditBalance ?? 0));
      setSmsUsage(usage ?? null);
      setSenderId(identity?.approvedSenderId ?? null);
    } catch (err) {
      setSmsBalance(null);
      setSmsUsage(null);
      setSenderId(null);
      setSmsError(ApiError.getStandardErrorMessage(err));
    }
  }, [canSeeSmsLedger]);

  useEffect(() => {
    if (!activeSchoolId) return;
    load();
  }, [activeSchoolId, load]);

  useEffect(() => {
    if (!activeSchoolId) return;
    loadSms();
  }, [activeSchoolId, loadSms]);

  const smsStatus = allStatuses?.SMS;
  const emailStatus = allStatuses?.EMAIL;

  function refreshAll() {
    load();
    loadSms();
    refreshIntegrations();
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="School communication"
        title="Communications"
        description="Send school-wide SMS, email and in-app messages and review delivery history."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={refreshAll}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canCompose && (
              <Button onClick={() => setComposerOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                New broadcast
              </Button>
            )}
          </>
        }
      />

      {smsStatus && !smsStatus.configured && (
        <UnsupportedFeatureBanner
          reason="SERVICE_UNCONFIGURED"
          serviceName="SMS Gateway"
          message="SMS messaging is not set up for this school yet. Ask your school administrator or SchooMA support to finish setting it up."
          compact
        />
      )}

      {loading ? (
        <Card className="p-6">
          <LoadingSpinner label="Loading communication overview…" />
        </Card>
      ) : error ? (
        <Card className="p-6">
          <ErrorState
            title="The communication overview could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={load}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label="Sent today"
              value={stats?.sentToday ?? 0}
              hint="Messages created today"
              icon={<Send className="h-4 w-4" />}
            />
            <StatTile
              label="Failed today"
              value={stats?.failedToday ?? 0}
              hint="Deliveries the provider rejected"
              icon={<XCircle className="h-4 w-4" />}
            />
            <StatTile
              label="Scheduled"
              value={stats?.scheduledCount ?? 0}
              hint="Broadcasts waiting for their send time"
              icon={<Clock className="h-4 w-4" />}
            />
            <StatTile
              label="Active notices"
              value={stats?.activeAnnouncements ?? 0}
              hint="Published announcements"
              icon={<Bell className="h-4 w-4" />}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card>
                <CardHeader className="flex-row items-start justify-between gap-3 sm:flex">
                  <div className="space-y-1">
                    <CardTitle>Recent broadcasts</CardTitle>
                    <CardDescription>The five most recent bulk messages.</CardDescription>
                  </div>
                  <Link
                    href="/communications/delivery"
                    className="shrink-0 text-sm font-medium text-primary underline-offset-4 hover:underline"
                  >
                    View delivery logs
                  </Link>
                </CardHeader>
                <CardContent className="p-0 sm:p-0">
                  {recent.length === 0 ? (
                    <EmptyState
                      icon={<MessageSquare className="h-6 w-6" />}
                      title="No broadcasts yet"
                      description="Bulk messages you send to classes, guardians or the whole school will appear here."
                      actionButton={
                        canCompose ? (
                          <Button size="sm" onClick={() => setComposerOpen(true)}>
                            New broadcast
                          </Button>
                        ) : undefined
                      }
                    />
                  ) : (
                    <ul className="divide-y divide-border">
                      {recent.map((item) => (
                        <li key={item.id} className="px-4 py-4 sm:px-5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge status={item.status} />
                              <span className="flex items-center gap-1 text-muted-foreground">
                                {(item.channels ?? []).map((channel) => (
                                  <span key={channel} title={humanizeStatus(channel)}>
                                    <ChannelIcon channel={channel} />
                                  </span>
                                ))}
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {new Date(item.createdAt).toLocaleString()}
                            </p>
                          </div>
                          <p className="mt-2 text-sm font-medium text-foreground">{item.title}</p>
                          <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                            {item.content}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {(item._count?.recipients ?? 0) + (item.contactRecipientCount ?? 0)}{' '}
                            recipient(s)
                            {item.author
                              ? ` · ${`${item.author.firstName ?? ''} ${item.author.lastName ?? ''}`.trim()}`
                              : ''}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Link href="/communications/guardians" className="block">
                  <Card hoverable className="h-full p-4 sm:p-5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-surface bg-muted text-muted-foreground">
                      <Users className="h-4 w-4" />
                    </span>
                    <p className="mt-3 text-sm font-medium text-foreground">Guardian messages</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Reach guardians by SMS and email and retry failed recipients.
                    </p>
                  </Card>
                </Link>
                <Link href="/communications/delivery" className="block">
                  <Card hoverable className="h-full p-4 sm:p-5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-surface bg-muted text-muted-foreground">
                      <Send className="h-4 w-4" />
                    </span>
                    <p className="mt-3 text-sm font-medium text-foreground">Delivery logs</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Trace every dispatch and see the status the provider reported.
                    </p>
                  </Card>
                </Link>
                <Link href="/communications/failed" className="block">
                  <Card hoverable className="h-full p-4 sm:p-5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-surface bg-muted text-muted-foreground">
                      <XCircle className="h-4 w-4" />
                    </span>
                    <p className="mt-3 text-sm font-medium text-foreground">Failed deliveries</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Review provider rejections and re-queue the ones that can be retried.
                    </p>
                  </Card>
                </Link>
              </div>
            </div>

            <div className="space-y-6">
              {canSeeSmsLedger && (
                <Card>
                  <CardHeader>
                    <CardTitle>SMS usage</CardTitle>
                    <CardDescription>
                      Messages sent through the central SchooMA SMS service for this school.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {smsError ? (
                      <Alert type="error" title="SMS usage could not be loaded">
                        <p>{smsError}</p>
                        <p className="mt-2">
                          <Button variant="outline" size="xs" onClick={loadSms}>
                            Try again
                          </Button>
                        </p>
                      </Alert>
                    ) : (
                      <>
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-sm text-muted-foreground">Credits available</span>
                          <span className="text-lg font-semibold text-foreground">
                            {smsBalance === null ? '—' : smsBalance.toLocaleString()}
                          </span>
                        </div>
                        <dl className="grid grid-cols-2 gap-3 text-sm">
                          <div className="rounded-surface border border-border p-3">
                            <dt className="text-xs text-muted-foreground">Sent</dt>
                            <dd className="mt-1 font-medium text-foreground">
                              {smsUsage ? smsUsage.total.toLocaleString() : '—'}
                            </dd>
                          </div>
                          <div className="rounded-surface border border-border p-3">
                            <dt className="text-xs text-muted-foreground">Delivered</dt>
                            <dd className="mt-1 font-medium text-foreground">
                              {smsUsage ? smsUsage.delivered.toLocaleString() : '—'}
                            </dd>
                          </div>
                          <div className="rounded-surface border border-border p-3">
                            <dt className="text-xs text-muted-foreground">Failed</dt>
                            <dd className="mt-1 font-medium text-foreground">
                              {smsUsage ? smsUsage.failed.toLocaleString() : '—'}
                            </dd>
                          </div>
                          <div className="rounded-surface border border-border p-3">
                            <dt className="text-xs text-muted-foreground">Credits used</dt>
                            <dd className="mt-1 font-medium text-foreground">
                              {smsUsage ? smsUsage.creditsUsed.toLocaleString() : '—'}
                            </dd>
                          </div>
                        </dl>
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="text-muted-foreground">Approved sender ID</span>
                          {senderId ? (
                            <Badge variant="neutral">{senderId}</Badge>
                          ) : (
                            <span className="text-muted-foreground">Not approved yet</span>
                          )}
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <CardTitle>Service status</CardTitle>
                  <CardDescription>
                    Whether the central messaging services are configured for this school.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {checkingIntegrations ? (
                    <div className="space-y-2">
                      <SkeletonLine className="h-4 w-2/3" />
                      <SkeletonLine className="h-4 w-1/2" />
                    </div>
                  ) : (
                    <>
                      <ServiceRow
                        label="SMS gateway"
                        configured={smsStatus?.configured}
                        provider={smsStatus?.provider}
                      />
                      <ServiceRow
                        label="Email relay"
                        configured={emailStatus?.configured}
                        provider={emailStatus?.provider}
                      />
                    </>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}

      <Modal
        isOpen={composerOpen}
        onClose={() => setComposerOpen(false)}
        title="New broadcast"
        size="xl"
      >
        <div className="h-[70vh] min-h-[480px]">
          <CommunicationComposer
            onCancel={() => setComposerOpen(false)}
            onSuccess={() => {
              setComposerOpen(false);
              showFeedback('SUCCESS', 'Broadcast queued.');
              refreshAll();
            }}
          />
        </div>
      </Modal>
    </div>
  );
}

function ServiceRow({
  label,
  configured,
  provider,
}: {
  label: string;
  configured?: boolean;
  provider?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border pb-3 last:border-b-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{label}</p>
        {provider && <p className="truncate text-xs text-muted-foreground">{provider}</p>}
      </div>
      {configured ? (
        <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-success-700">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Configured
        </span>
      ) : (
        <span className="shrink-0 text-xs font-medium text-muted-foreground">Not set up</span>
      )}
    </div>
  );
}
