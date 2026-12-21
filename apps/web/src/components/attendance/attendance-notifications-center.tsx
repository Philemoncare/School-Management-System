'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Clock3,
  FileSpreadsheet,
  Filter,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Smartphone,
  User,
  X,
} from 'lucide-react';

const STATUS_STYLES: Record<string, string> = {
  PENDING: 'bg-warning-50 text-warning-700 ring-warning-200',
  QUEUED: 'bg-sky-50 text-sky-700 ring-sky-200',
  SENT: 'bg-forest-50 text-forest-700 ring-forest-200',
  DELIVERED: 'bg-success-50 text-success-700 ring-success-200',
  FAILED: 'bg-danger-50 text-danger-700 ring-danger-200',
};

const CHANNEL_LABELS: Record<string, string> = {
  SMS: 'SMS',
  EMAIL: 'Email',
  IN_APP: 'In-app',
};

const EVENT_LABELS: Record<string, string> = {
  CLOCK_IN: 'Clock-in',
  LATE: 'Late arrival',
  ABSENT: 'Absence',
  CLOCK_OUT: 'Clock-out',
  CORRECTED: 'Correction',
  EXCUSED: 'Excused',
};

const FAILURE_TITLES: Record<string, string> = {
  SENDER_NOT_APPROVED: 'Sender ID not approved',
  PROVIDER_UNAUTHORIZED: 'SMS provider authentication failed',
  INVALID_REQUEST: 'Message rejected by provider',
  INVALID_PHONE_NUMBER: 'Invalid phone number',
  INVALID_EMAIL: 'Invalid email address',
  INVALID_RECIPIENT: 'Invalid recipient',
  MISSING_PHONE: 'No phone number on file',
  MISSING_EMAIL: 'No email address on file',
  PROVIDER_REJECTED: 'Provider rejected the message',
  PROVIDER_ERROR: 'SMS provider error',
};

function failureTitle(item: any) {
  const code = String(item?.errorCode || '').toUpperCase();
  return FAILURE_TITLES[code] || 'Delivery failed';
}

function formatDateTime(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ChannelIcon({ channel }: { channel: string }) {
  if (channel === 'EMAIL') return <Mail size={12} />;
  if (channel === 'SMS') return <Smartphone size={12} />;
  return <Bell size={12} />;
}

function NotificationCard({
  item,
  canRetry,
  retrying,
  onRetry,
}: {
  item: any;
  canRetry: boolean;
  retrying: boolean;
  onRetry: (id: string) => void;
}) {
  const [showMessage, setShowMessage] = useState(false);
  const [showFailure, setShowFailure] = useState(false);
  const studentName = item.student?.fullName || item.student?.name || item.student?.firstName || 'Student';
  const studentNumber = item.student?.studentNumber || '';
  const guardianName = item.guardian?.name || item.recipientName || '-';
  const recipient = item.phone || item.email || '-';
  const message = String(item.message || '');
  const failure = String(item.failureReason || '');
  const longMessage = message.length > 150 || message.split('\n').length > 3;
  const longFailure = failure.length > 160;
  const channel = String(item.channel || 'SMS');
  const status = String(item.status || 'PENDING');
  const event = EVENT_LABELS[item.event] || item.event || 'Alert';

  return (
    <article className="flex min-w-0 flex-col rounded-2xl border border-warm-200 bg-card p-3.5 shadow-xs transition-colors hover:border-warm-300 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ivory-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-forest-800">
              <ChannelIcon channel={channel} />
              {event}
            </span>
            <span className="rounded-full border border-warm-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warm-600">
              {CHANNEL_LABELS[channel] || channel}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ring-1 ring-inset ${
                STATUS_STYLES[status] || 'bg-warm-100 text-warm-700 ring-warm-200'
              }`}
            >
              {status}
            </span>
          </div>
          <h2 className="mt-2 break-words text-sm font-black leading-tight text-charcoal-900 sm:text-[15px]">
            {studentName}
          </h2>
          {studentNumber && (
            <p className="mt-0.5 font-mono text-[10px] font-semibold text-warm-500">{studentNumber}</p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className="flex items-center justify-end gap-1 text-[10px] font-semibold text-warm-500 sm:text-[11px]">
            <Clock3 size={11} /> {formatDateTime(item.createdAt)}
          </p>
          {item.attemptCount > 0 && (
            <p className="mt-0.5 text-[10px] font-semibold text-warm-400">
              Attempt {item.attemptCount}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-warm-200/80 bg-ivory-50/70 p-3 text-xs sm:grid-cols-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[9px] font-extrabold uppercase tracking-[0.12em] text-warm-500">
            <User size={11} /> Guardian
          </p>
          <p className="mt-1 break-words font-bold text-charcoal-900">{guardianName}</p>
        </div>
        <div className="min-w-0">
          <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-warm-500">
            Recipient
          </p>
          <p className="mt-1 break-all font-mono text-[11px] font-semibold text-charcoal-900">
            {recipient}
          </p>
        </div>
      </div>

      {message && (
        <div className="mt-3 min-w-0">
          <p className="flex items-center gap-1.5 text-[9px] font-extrabold uppercase tracking-[0.12em] text-warm-500">
            <MessageSquare size={11} /> Message
          </p>
          <p
            className={`mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-warm-700 ${
              !showMessage && longMessage ? 'line-clamp-2' : ''
            }`}
          >
            {message}
          </p>
          {longMessage && (
            <button
              type="button"
              onClick={() => setShowMessage((value) => !value)}
              className="mt-1 text-[11px] font-bold text-forest-700 hover:underline"
            >
              {showMessage ? 'Show less' : 'Read full message'}
            </button>
          )}
        </div>
      )}

      {failure && (
        <div className="mt-3 rounded-xl border border-danger-200/80 bg-danger-50/70 p-3">
          <div className="flex items-start gap-2">
            <AlertCircle size={15} className="mt-0.5 shrink-0 text-danger-600" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="text-[11px] font-extrabold text-danger-800">{failureTitle(item)}</p>
                {item.errorCode && (
                  <span className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-danger-600">
                    {item.errorCode}
                  </span>
                )}
              </div>
              <p
                className={`mt-1 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-danger-700 ${
                  !showFailure && longFailure ? 'line-clamp-2' : ''
                }`}
              >
                {failure}
              </p>
              {longFailure && (
                <button
                  type="button"
                  onClick={() => setShowFailure((value) => !value)}
                  className="mt-1 text-[11px] font-bold text-danger-700 underline-offset-2 hover:underline"
                >
                  {showFailure ? 'Show less' : 'Show provider details'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {item.scheduledFor && status !== 'SENT' && status !== 'DELIVERED' && (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-warning-700">
          <CalendarClock size={13} /> Scheduled for {formatDateTime(item.scheduledFor)}
        </p>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-medium text-warm-500">
          {item.smsSenderId && (
            <span className="break-all">
              Sender <span className="font-mono font-semibold text-warm-700">{item.smsSenderId}</span>
            </span>
          )}
          {item.smsSegments > 0 && (
            <span>
              {item.smsSegments} SMS segment{item.smsSegments === 1 ? '' : 's'}
            </span>
          )}
          {item.providerRef && (
            <span className="break-all">
              Ref <span className="font-mono font-semibold text-warm-700">{item.providerRef}</span>
            </span>
          )}
        </div>
        {canRetry && item.retryable && (
          <Button
            size="sm"
            variant="outline"
            disabled={retrying}
            onClick={() => onRetry(item.id)}
            leftIcon={
              retrying ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />
            }
          >
            Retry
          </Button>
        )}
      </div>
    </article>
  );
}

export default function AttendanceNotificationsCenter({
  canRetry = false,
  settingsHref = '/settings/attendance',
  reportsHref = '/dashboard/attendance/reports',
}: {
  canRetry?: boolean;
  settingsHref?: string;
  reportsHref?: string;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  const [event, setEvent] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [retrying, setRetrying] = useState<string | null>(null);

  const query = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), limit: '25' });
    if (search.trim()) params.set('search', search.trim());
    if (status) params.set('status', status);
    if (channel) params.set('channel', channel);
    if (event) params.set('event', event);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    return params.toString();
  }, [page, search, status, channel, event, startDate, endDate]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiFetch(`/attendance/notifications?${query}`);
      setData(result);
    } catch (err: any) {
      setError(err?.message || 'Could not load attendance notifications.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [search, status, channel, event, startDate, endDate]);

  async function retry(id: string) {
    setRetrying(id);
    try {
      await apiFetch(`/attendance/notifications/retry/${id}`, { method: 'POST' });
      showFeedback('SUCCESS', 'Notification queued for retry.');
      await load();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not retry the notification.');
    } finally {
      setRetrying(null);
    }
  }

  function resetFilters() {
    setSearch('');
    setStatus('');
    setChannel('');
    setEvent('');
    setStartDate('');
    setEndDate('');
  }

  const items: any[] = Array.isArray(data?.items) ? data.items : [];
  const summary = data?.summary || {};
  const byStatus = summary.byStatus || {};
  const totalPages = data?.total ? Math.ceil(data.total / (data.limit || 25)) : 1;
  const activeFilterCount = [search.trim(), status, channel, event, startDate, endDate].filter(Boolean).length;
  const from = data?.total ? (page - 1) * (data.limit || 25) + 1 : 0;
  const to = data?.total ? Math.min(page * (data.limit || 25), data.total) : 0;

  const summaryCards = [
    { label: 'Total', value: data?.total ?? 0, filterStatus: '' },
    { label: 'Sent', value: byStatus.SENT ?? 0, filterStatus: 'SENT' },
    { label: 'Delivered', value: byStatus.DELIVERED ?? 0, filterStatus: 'DELIVERED' },
    { label: 'Failed', value: byStatus.FAILED ?? 0, filterStatus: 'FAILED' },
    { label: 'Scheduled', value: summary.pendingScheduled ?? 0 },
    { label: 'SMS credits used', value: summary.smsCreditsUsed ?? 0 },
  ];

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight text-charcoal-900 sm:text-3xl">
            <Bell className="shrink-0 text-forest-700" size={28} /> Guardian Alerts
          </h1>
          <p className="mt-1 max-w-2xl text-sm font-medium text-warm-500">
            Attendance alerts sent to guardians for clock-in, late arrival, absence, clock-out and
            corrected records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRetry && (
            <Link href={settingsHref}>
              <Button variant="outline" size="sm" leftIcon={<Settings size={14} />}>
                Notification Settings
              </Button>
            </Link>
          )}
          <Link href={reportsHref}>
            <Button variant="outline" size="sm" leftIcon={<FileSpreadsheet size={14} />}>
              Attendance Reports
            </Button>
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            leftIcon={<RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 xl:grid-cols-6">
        {summaryCards.map((card) => {
          const clickable = card.filterStatus !== undefined;
          const selected = clickable && status === card.filterStatus;
          const content = (
            <>
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                {card.label}
              </p>
              <p className="mt-1 text-xl font-black text-charcoal-900">{card.value}</p>
            </>
          );
          if (!clickable) {
            return (
              <div key={card.label} className="rounded-2xl border border-warm-200 bg-card p-3 shadow-xs sm:p-4">
                {content}
              </div>
            );
          }
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => setStatus(card.filterStatus || '')}
              className={`rounded-2xl border bg-card p-3 text-left shadow-xs transition hover:border-forest-300 sm:p-4 ${
                selected ? 'border-forest-600 ring-1 ring-forest-600/20' : 'border-warm-200'
              }`}
            >
              {content}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-sm font-semibold text-danger-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      <div className="rounded-2xl border border-warm-200 bg-card p-3.5 shadow-xs sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-warm-600">
            <Filter size={14} /> Filters
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-forest-50 px-2 py-0.5 text-[10px] font-extrabold text-forest-700">
                {activeFilterCount} active
              </span>
            )}
          </p>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 hover:underline"
            >
              <X size={12} /> Clear filters
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <div className="sm:col-span-2">
            <Input
              label="Search"
              placeholder="Student, guardian, phone or message"
              value={search}
              leftIcon={<Search size={14} />}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Select label="Status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {['PENDING', 'QUEUED', 'SENT', 'DELIVERED', 'FAILED'].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
          <Select label="Channel" value={channel} onChange={(event) => setChannel(event.target.value)}>
            <option value="">All channels</option>
            {['SMS', 'EMAIL', 'IN_APP'].map((value) => (
              <option key={value} value={value}>
                {CHANNEL_LABELS[value]}
              </option>
            ))}
          </Select>
          <Select label="Event" value={event} onChange={(event) => setEvent(event.target.value)}>
            <option value="">All events</option>
            {Object.keys(EVENT_LABELS).map((value) => (
              <option key={value} value={value}>
                {EVENT_LABELS[value]}
              </option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-2 sm:col-span-2 xl:col-span-1">
            <Input
              label="From"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
            <Input
              label="To"
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-warm-600">
          {data?.total
            ? `Showing ${from}-${to} of ${data.total} alert${data.total === 1 ? '' : 's'}`
            : 'No alerts to show'}
        </p>
        {loading && data && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-warm-500">
            <Loader2 size={13} className="animate-spin" /> Updating…
          </span>
        )}
      </div>

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-warm-200 bg-card py-16 text-sm font-semibold text-warm-500 shadow-xs">
          <Loader2 className="animate-spin text-forest-700" size={20} /> Loading guardian alerts…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-warm-200 bg-card px-6 py-14 text-center shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-ivory-100 text-warm-500">
            <Bell size={20} />
          </div>
          <h2 className="mt-3 text-sm font-black text-charcoal-900">No guardian alerts found</h2>
          <p className="mx-auto mt-1 max-w-sm text-xs font-medium text-warm-500">
            {activeFilterCount > 0
              ? 'Try clearing filters or changing the date range.'
              : 'Alerts will appear here when attendance notifications are sent to guardians.'}
          </p>
          {activeFilterCount > 0 && (
            <Button variant="outline" size="sm" className="mt-4" onClick={resetFilters}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {items.map((item) => (
            <NotificationCard
              key={item.id}
              item={item}
              canRetry={canRetry}
              retrying={retrying === item.id}
              onRetry={(id) => void retry(id)}
            />
          ))}
        </div>
      )}

      {data?.total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-warm-200 bg-card px-4 py-3 text-xs font-semibold text-warm-600 shadow-xs sm:flex-row">
          <span>
            Page {page} of {Math.max(1, totalPages)} · {data.total} notifications
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
