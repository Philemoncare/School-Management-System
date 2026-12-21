'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import {
  ArrowLeft,
  CheckCircle,
  Clock,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCcw,
  Smartphone,
  Users,
  XCircle,
} from 'lucide-react';

const STATUS_STYLES: Record<string, string> = {
  SENT: 'bg-sage-50 text-forest-700',
  SENDING: 'bg-warning-50 text-warning-700',
  PARTIALLY_SENT: 'bg-warning-50 text-warning-700',
  FAILED: 'bg-danger-50 text-danger-700',
};

export default function GuardianMessagesPage() {
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/communications/guardians?limit=25');
      setMessages(Array.isArray(data?.items) ? data.items : []);
    } catch (err: any) {
      setMessages([]);
      setError(err?.message || 'Could not load guardian messages.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function openMessage(id: string) {
    setDetailLoading(true);
    setError('');
    try {
      const detail = await apiFetch(`/communications/guardians/${id}`);
      setSelected(detail);
    } catch (err: any) {
      setError(err?.message || 'Could not load this guardian message.');
    } finally {
      setDetailLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <Link
            href="/communications"
            className="mb-2 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-warm-400 hover:text-forest-700"
          >
            <ArrowLeft size={13} /> Communication hub
          </Link>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-3">
            <Users className="text-forest-700" /> Guardian messages
          </h1>
          <p className="mt-1 font-medium text-warm-500">
            Messages delivered to guardians through their stored phone numbers and email addresses.
          </p>
        </div>
        <Button variant="outline" onClick={load} leftIcon={<RefreshCcw size={15} />}>
          Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-20 text-center">
          <Loader2 className="mx-auto animate-spin text-forest-700" size={34} />
        </div>
      ) : messages.length === 0 ? (
        <EmptyState
          title="No guardian messages yet"
          description="Create a broadcast and choose the Guardians audience to reach every guardian contact."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {messages.map((message) => (
            <button
              type="button"
              key={message.id}
              onClick={() => openMessage(message.id)}
              className="rounded-2xl border border-warm-200 bg-card p-5 text-left shadow-xs transition-all hover:border-sage-300 hover:shadow-md sm:p-6"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    STATUS_STYLES[message.status] || 'bg-warm-100 text-warm-600'
                  }`}
                >
                  {message.status}
                </span>
                <span className="rounded bg-warm-100 px-2 py-0.5 text-[10px] font-bold uppercase text-warm-600">
                  {message.audienceType}
                </span>
                <span className="text-[10px] font-bold uppercase text-warm-400">
                  {message._count?.recipients ?? message.totalJobs ?? 0} recipient(s)
                </span>
              </div>
              <h3 className="mt-2 text-lg font-semibold text-charcoal-900">
                {message.subject || 'Message from your school'}
              </h3>
              <p className="mt-1 line-clamp-2 text-sm font-medium text-warm-500">{message.content}</p>
              <div className="mt-3 flex flex-wrap gap-4 text-[11px] font-semibold text-warm-400">
                <span>By {message.author ? `${message.author.firstName} ${message.author.lastName}` : 'System'}</span>
                <span>{new Date(message.createdAt).toLocaleString()}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-8">
          <div className="absolute inset-0 bg-charcoal-900/60" onClick={() => setSelected(null)} />
          <div className="relative flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-warm-100 bg-card shadow-xl">
            <div className="flex items-start justify-between border-b border-warm-100 p-5 sm:p-6">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">Guardian broadcast</p>
                <h2 className="text-xl font-semibold text-charcoal-900">
                  {selected.subject || 'Message from your school'}
                </h2>
                <p className="mt-1 text-xs font-semibold text-warm-500">
                  {selected.totalJobs} recipient(s) · {selected.succeededJobs} sent · {selected.failedJobs} failed
                </p>
              </div>
              <Button variant="outline" onClick={() => setSelected(null)}>
                Close
              </Button>
            </div>
            <div className="custom-scrollbar flex-1 overflow-y-auto p-5 sm:p-6">
              <p className="mb-6 whitespace-pre-wrap rounded-xl bg-ivory-50 p-4 text-sm font-medium leading-relaxed text-charcoal-900">
                {selected.content}
              </p>
              <div className="space-y-2">
                {selected.recipients?.map((recipient: any) => (
                  <div
                    key={recipient.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warm-100 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-charcoal-900">{recipient.recipientName}</p>
                      <p className="truncate text-[11px] font-semibold text-warm-400">
                        {recipient.phone || recipient.email || 'No contact detail'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <ChannelBadge channel={recipient.channel} />
                      <StatusIcon status={recipient.status} />
                      {recipient.errorMessage && (
                        <span className="max-w-[16rem] truncate text-[11px] font-semibold text-danger-700" title={recipient.errorMessage}>
                          {recipient.errorMessage}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
                {detailLoading && <p className="text-center text-xs font-semibold text-warm-400">Loading…</p>}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ChannelBadge({ channel }: { channel: string }) {
  const Icon = channel === 'SMS' ? Smartphone : channel === 'EMAIL' ? Mail : MessageSquare;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-warm-100 px-2 py-0.5 text-[10px] font-bold uppercase text-warm-600">
      <Icon size={11} /> {channel}
    </span>
  );
}

function StatusIcon({ status }: { status: string }) {
  if (status === 'DELIVERED' || status === 'SENT') {
    return <CheckCircle className="text-success-600" size={15} />;
  }
  if (status === 'FAILED') return <XCircle className="text-danger-600" size={15} />;
  return <Clock className="text-warning-600" size={15} />;
}
