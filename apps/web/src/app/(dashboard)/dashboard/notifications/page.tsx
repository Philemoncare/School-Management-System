'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { showFeedback } from '@/components/layout/global-feedback';
import { useRealtime, useRealtimeEvent } from '@/hooks/use-realtime';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  Info,
  RefreshCw,
  Search,
} from 'lucide-react';

interface NotificationItem {
  id: string;
  title: string;
  content: string;
  type?: string;
  notificationType?: string;
  read?: boolean;
  readAt?: string | null;
  createdAt: string;
}

const TYPE_STYLES: Record<
  string,
  { tile: string; icon: ReactNode; label: string }
> = {
  INFO: {
    tile: 'bg-forest-50 text-forest-700',
    icon: <Info size={16} strokeWidth={2.2} />,
    label: 'Update',
  },
  SUCCESS: {
    tile: 'bg-success-50 text-success-600',
    icon: <Check size={16} strokeWidth={2.4} />,
    label: 'Success',
  },
  WARNING: {
    tile: 'bg-warning-50 text-warning-600',
    icon: <AlertTriangle size={16} strokeWidth={2.2} />,
    label: 'Attention',
  },
  ERROR: {
    tile: 'bg-danger-50 text-danger-600',
    icon: <AlertCircle size={16} strokeWidth={2.2} />,
    label: 'Problem',
  },
};

function isUnread(item: NotificationItem) {
  return !item.read && !item.readAt;
}

function startOfDay(value: Date) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
}

function groupLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Earlier';
  const today = startOfDay(new Date());
  const day = startOfDay(date);
  const diff = Math.round((today - day) / 86_400_000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return 'This week';
  return 'Earlier';
}

function relativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const GROUP_ORDER = ['Today', 'Yesterday', 'This week', 'Earlier'];

export default function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const { socket } = useRealtime();

  useRealtimeEvent(
    socket,
    "notification.created",
    (incoming: NotificationItem) => {
      if (!incoming?.id) return;
      setItems((previous) => {
        if (previous.some((item) => item.id === incoming.id)) return previous;
        return [incoming, ...previous].slice(0, 100);
      });
      if (isUnread(incoming)) {
        setUnreadCount((previous) => previous + 1);
      }
    },
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/notifications?limit=100');
      const list: NotificationItem[] = Array.isArray(data) ? data : data?.items ?? [];
      setItems(list);
      setUnreadCount(
        typeof data?.unreadCount === 'number'
          ? data.unreadCount
          : list.filter(isUnread).length,
      );
    } catch (err: any) {
      setItems([]);
      setError(err?.message || 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function markAsRead(item: NotificationItem) {
    if (busyId) return;
    setBusyId(item.id);
    try {
      await apiFetch(`/notifications/${item.id}/read`, { method: 'PATCH' });
      setItems((previous) =>
        previous.map((entry) =>
          entry.id === item.id
            ? { ...entry, read: true, readAt: new Date().toISOString() }
            : entry,
        ),
      );
      setUnreadCount((previous) => Math.max(0, previous - 1));
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not mark the notification as read.');
    } finally {
      setBusyId(null);
    }
  }

  async function markAllAsRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      const result = await apiFetch('/notifications/read-all', { method: 'PATCH' });
      setItems((previous) =>
        previous.map((entry) => ({
          ...entry,
          read: true,
          readAt: entry.readAt ?? new Date().toISOString(),
        })),
      );
      setUnreadCount(0);
      showFeedback(
        'SUCCESS',
        `Marked ${result?.updated ?? 0} notification${result?.updated === 1 ? '' : 's'} as read.`,
        { title: 'All caught up' },
      );
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not mark all notifications as read.');
    } finally {
      setMarkingAll(false);
    }
  }

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'UNREAD' && !isUnread(item)) return false;
      if (!needle) return true;
      return (
        item.title.toLowerCase().includes(needle) ||
        item.content.toLowerCase().includes(needle)
      );
    });
  }, [items, filter, search]);

  const groups = useMemo(() => {
    const buckets = new Map<string, NotificationItem[]>();
    for (const item of visible) {
      const label = groupLabel(item.createdAt);
      const list = buckets.get(label) ?? [];
      list.push(item);
      buckets.set(label, list);
    }
    return GROUP_ORDER.filter((label) => buckets.has(label)).map((label) => ({
      label,
      items: buckets.get(label) as NotificationItem[],
    }));
  }, [visible]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-forest-50 text-forest-700">
              <Bell size={16} strokeWidth={2.2} />
            </span>
            <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-forest-700">
              Inbox
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-black tracking-tight text-charcoal-900 sm:text-3xl">
            Notifications
          </h1>
          <p className="mt-1 text-xs font-medium text-muted-foreground sm:text-sm">
            {unreadCount > 0
              ? `${unreadCount} unread ${unreadCount === 1 ? 'notice needs' : 'notices need'} your attention.`
              : 'Every notice about enrollment, results, finance and school updates lives here.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={load}
            disabled={loading}
            leftIcon={<RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />}
          >
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={markAllAsRead}
            isLoading={markingAll}
            disabled={unreadCount === 0}
            leftIcon={<CheckCheck size={14} />}
          >
            Mark all read
          </Button>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-col gap-3 rounded-2xl border border-warm-200/80 bg-card p-3 shadow-2xs sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <Input
            type="search"
            aria-label="Search notifications"
            placeholder="Search notifications…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            leftIcon={<Search size={16} />}
          />
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-warm-200/80 bg-muted/40 p-0.5">
            {(['ALL', 'UNREAD'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setFilter(option)}
                className={`rounded-[10px] px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wide transition-colors ${
                  filter === option
                    ? 'bg-card text-forest-800 shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {option === 'ALL' ? 'All' : 'Unread'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-sm font-semibold text-danger-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-start gap-2">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            {error}
          </span>
          <Button variant="outline" size="sm" onClick={load}>
            Try again
          </Button>
        </div>
      )}

      {loading && items.length === 0 ? (
        <ul className="space-y-3" aria-hidden="true">
          {[0, 1, 2, 3].map((row) => (
            <li
              key={row}
              className="flex animate-pulse items-start gap-3 rounded-2xl border border-warm-200/70 bg-card p-4"
            >
              <div className="h-9 w-9 shrink-0 rounded-xl bg-muted" />
              <div className="min-w-0 flex-1 space-y-2 py-0.5">
                <div className="h-3 w-1/3 rounded bg-muted" />
                <div className="h-2.5 w-full rounded bg-muted/70" />
                <div className="h-2.5 w-2/3 rounded bg-muted/70" />
              </div>
            </li>
          ))}
        </ul>
      ) : visible.length === 0 && !error ? (
        <EmptyState
          icon={<Bell className="h-8 w-8" />}
          title={search || filter === 'UNREAD' ? 'No matching notifications' : 'No notifications yet'}
          description={
            search || filter === 'UNREAD'
              ? 'Change the search or filter to see other notifications.'
              : 'Notices about enrollment, results, finance and school updates will appear here.'
          }
        />
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <div className="mb-2 flex items-center gap-3 px-1">
                <h2 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">
                  {group.label}
                </h2>
                <span className="h-px flex-1 bg-warm-200/70" />
                <span className="text-[10px] font-bold text-muted-foreground/70">
                  {group.items.length}
                </span>
              </div>
              <ul className="space-y-2.5">
                {group.items.map((item) => {
                  const unread = isUnread(item);
                  const type = item.type ?? item.notificationType ?? 'INFO';
                  const style = TYPE_STYLES[type] ?? TYPE_STYLES.INFO;
                  return (
                    <li
                      key={item.id}
                      className={`group relative flex items-start gap-3 overflow-hidden rounded-2xl border p-4 shadow-2xs transition-colors ${
                        unread
                          ? 'border-forest-200/70 bg-forest-50/30'
                          : 'border-warm-200/80 bg-card hover:bg-muted/20'
                      }`}
                    >
                      {unread && (
                        <span
                          className="absolute inset-y-0 left-0 w-0.5 bg-forest-600"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${style.tile}`}
                        aria-hidden="true"
                      >
                        {style.icon}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                          <div className="min-w-0">
                            <p
                              className={`text-sm leading-snug ${
                                unread
                                  ? 'font-extrabold text-charcoal-900'
                                  : 'font-bold text-charcoal-800/80'
                              }`}
                            >
                              {item.title}
                            </p>
                            <p className="mt-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground/80">
                              {style.label}
                            </p>
                          </div>
                          <time
                            dateTime={item.createdAt}
                            title={new Date(item.createdAt).toLocaleString()}
                            className="shrink-0 text-[11px] font-semibold text-muted-foreground"
                          >
                            {relativeTime(item.createdAt)}
                          </time>
                        </div>

                        <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                          {item.content}
                        </p>

                        <div className="mt-3 flex items-center gap-3">
                          {unread ? (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => markAsRead(item)}
                              isLoading={busyId === item.id}
                              leftIcon={<Check size={12} />}
                            >
                              Mark as read
                            </Button>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground/70">
                              <CheckCheck size={12} /> Read
                            </span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
