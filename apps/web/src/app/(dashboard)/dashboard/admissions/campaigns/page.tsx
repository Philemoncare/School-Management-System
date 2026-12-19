'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, Loader2, AlertCircle, CalendarDays, ExternalLink } from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';

const STATUS_STYLES: Record<string, string> = {
  DRAFT: 'bg-warm-100 text-warm-600',
  OPEN: 'bg-success-100 text-success-800',
  PAUSED: 'bg-warning-100 text-warning-800',
  CLOSED: 'bg-danger-100 text-danger-700',
  ARCHIVED: 'bg-muted text-muted-foreground',
};

function formatDate(value: unknown) {
  if (!value) return '—';
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function AdmissionsCampaignsPage() {
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/admissions/campaigns');
      setCampaigns(Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : []);
    } catch (err: any) {
      setCampaigns([]);
      setError(err?.message || 'Could not load admission campaigns.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function updateStatus(campaign: any, status: string) {
    if (
      status === 'CLOSED' &&
      !(await confirmAction({
        title: `Close "${campaign.name}"?`,
        description: 'Public applications will stop immediately.',
        confirmLabel: 'Close campaign',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setBusyId(campaign.id);
    setError('');
    try {
      const updated = await apiFetch(`/admissions/campaigns/${campaign.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setCampaigns((previous) => previous.map((item) => (item.id === campaign.id ? { ...item, ...updated } : item)));
    } catch (err: any) {
      setError(err?.message || 'Could not update the campaign status.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/admissions"
            className="rounded-xl border border-warm-200 bg-card p-2.5 text-warm-600 transition-colors hover:text-charcoal-900"
            aria-label="Back to admissions"
          >
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-2.5">
              <CalendarDays className="text-forest-700" /> Admissions Campaigns
            </h1>
            <p className="mt-0.5 text-xs font-medium text-warm-500 sm:text-sm">
              Open intakes, public application links and front-desk walk-in intake windows.
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/admissions/campaigns/new"
          className="flex items-center justify-center gap-2 rounded-xl bg-forest-700 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-forest-800 sm:text-sm"
        >
          <Plus size={16} /> New Campaign
        </Link>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700 sm:flex-row sm:items-center sm:justify-between sm:text-sm"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} /> {error}
          </span>
          <Button variant="outline" size="sm" onClick={load}>
            Try again
          </Button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-3 rounded-2xl border border-warm-200 bg-card py-20 text-sm font-medium text-warm-500">
          <Loader2 className="h-5 w-5 animate-spin text-forest-700" /> Loading campaigns…
        </div>
      ) : campaigns.length === 0 ? (
        <div className="rounded-2xl border border-warm-200 bg-card p-6 sm:p-10">
          <EmptyState
            icon={<CalendarDays className="h-8 w-8" />}
            title="No admission campaigns yet"
            description="Create an intake campaign to start receiving online applications, or use the front desk form to record walk-in applicants."
            actionButton={
              <Link
                href="/dashboard/admissions/campaigns/new"
                className="inline-flex items-center gap-2 rounded-xl bg-forest-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800"
              >
                <Plus size={16} /> Create campaign
              </Link>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {campaigns.map((campaign) => {
            const status = String(campaign.status || 'DRAFT');
            const busy = busyId === campaign.id;
            const canOpen = ['DRAFT', 'PAUSED', 'CLOSED'].includes(status);
            const canPause = status === 'OPEN';
            const canClose = status === 'OPEN' || status === 'PAUSED';
            return (
              <div key={campaign.id} className="space-y-4 rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-bold text-charcoal-900">{campaign.name}</h3>
                    <p className="mt-0.5 text-xs font-semibold text-warm-500">
                      {campaign.academicYear?.name || 'Academic year not set'}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      STATUS_STYLES[status] || STATUS_STYLES.DRAFT
                    }`}
                  >
                    {status}
                  </span>
                </div>

                {campaign.description && (
                  <p className="line-clamp-2 text-xs font-medium text-warm-500">{campaign.description}</p>
                )}

                <div className="grid grid-cols-2 gap-3 rounded-xl bg-ivory-50 p-3 text-[11px]">
                  <div>
                    <p className="font-bold uppercase tracking-wide text-warm-400">Applications close</p>
                    <p className="mt-0.5 font-semibold text-charcoal-900">{formatDate(campaign.applicationCloseDate)}</p>
                  </div>
                  <div>
                    <p className="font-bold uppercase tracking-wide text-warm-400">Campaign window</p>
                    <p className="mt-0.5 font-semibold text-charcoal-900">
                      {formatDate(campaign.startDate)} – {formatDate(campaign.endDate)}
                    </p>
                  </div>
                  <div>
                    <p className="font-bold uppercase tracking-wide text-warm-400">Applications received</p>
                    <p className="mt-0.5 font-semibold text-charcoal-900">{campaign._count?.applications ?? 0}</p>
                  </div>
                  <div>
                    <p className="font-bold uppercase tracking-wide text-warm-400">Application fee</p>
                    <p className="mt-0.5 font-semibold text-charcoal-900">
                      {campaign.applicationFee ? Number(campaign.applicationFee).toFixed(2) : 'Free'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-warm-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/dashboard/admissions/applications?campaignId=${campaign.id}`}
                      className="rounded-lg border border-warm-200 px-3 py-1.5 text-[11px] font-bold text-warm-600 transition-colors hover:bg-warm-50"
                    >
                      View applicants
                    </Link>
                    {status === 'OPEN' ? (
                      <Link
                        href={`/admissions/apply/${campaign.slug}`}
                        target="_blank"
                        className="inline-flex items-center gap-1 rounded-lg border border-forest-200 bg-forest-50 px-3 py-1.5 text-[11px] font-bold text-forest-700 transition-colors hover:bg-forest-100"
                      >
                        Public form <ExternalLink size={12} />
                      </Link>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {busy ? (
                      <Loader2 size={16} className="animate-spin text-forest-700" />
                    ) : (
                      <>
                        {canOpen && (
                          <Button size="sm" disabled={busy} onClick={() => updateStatus(campaign, 'OPEN')}>
                            Open
                          </Button>
                        )}
                        {canPause && (
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => updateStatus(campaign, 'PAUSED')}>
                            Pause
                          </Button>
                        )}
                        {canClose && (
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => updateStatus(campaign, 'CLOSED')}>
                            Close
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
