'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SearchField } from '@/components/ui/search-field';
import { Tabs } from '@/components/ui/tabs';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { showFeedback } from '@/components/layout/global-feedback';
import { useRealtime, useRealtimeEvent } from '@/hooks/use-realtime';
import { relativeTime } from '@/lib/format/relative-time';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  Info,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';

interface NotificationItem {
  id: string;
  title: string;
  content: string;
  type?: string;
  notificationType?: string;
  priority?: string | null;
  read?: boolean;
  readAt?: string | null;
  createdAt: string;
}

/**
 * The API stores `notificationType` as a free-form string, so anything that is
 * not one of the four known severities still has to render with a sensible
 * icon and its real label instead of collapsing to "Update".
 */
const TYPE_VISUALS: Record<string, { tile: string; icon: LucideIcon }> = {
  INFO: { tile: 'bg-forest-50 text-forest-700', icon: Info },
  SUCCESS: { tile: 'bg-success-50 text-success-600', icon: Check },
  WARNING: { tile: 'bg-warning-50 text-warning-600', icon: AlertTriangle },
  ERROR: { tile: 'bg-danger-50 text-danger-600', icon: AlertCircle },
};

const DEFAULT_VISUAL = { tile: 'bg-muted text-muted-foreground', icon: Bell };

function visualFor(type: string) {
  return TYPE_VISUALS[type.trim().toUpperCase()] ?? DEFAULT_VISUAL;
}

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

const GROUP_ORDER = ['Today', 'Yesterday', 'This week', 'Earlier'];

export default function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const { socket } = useRealtime();
  const requestRef = useRef(0);
  const realtimeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (options?: { silent?: boolean }) => {
    const requestId = ++requestRef.current;
    if (options?.silent) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const data = await apiFetch('/notifications?limit=200');
      if (requestId !== requestRef.current) return;

      const list: NotificationItem[] = Array.isArray(data) ? data : data?.items ?? [];
      setItems(list);
      setUnreadCount(
        typeof data?.unreadCount === 'number'
          ? data.unreadCount
          : list.filter(isUnread).length,
      );
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setItems([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      if (requestId === requestRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (realtimeTimer.current) clearTimeout(realtimeTimer.current);
    };
  }, []);

  // The API emits `notification` (not `notification.created`) and the payload
  // for message notifications carries no id, so a refetch is the only way to
  // stay consistent with the server for every producer.
  useRealtimeEvent(socket, 'notification', () => {
    if (realtimeTimer.current) clearTimeout(realtimeTimer.current);
    realtimeTimer.current = setTimeout(() => {
      void load({ silent: true });
    }, 1200);
  });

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
      showFeedback('SUCCESS', `“${item.title}” was marked as read.`);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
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
      const updated = Number(result?.updated ?? 0);
      showFeedback(
        'SUCCESS',
        `Marked ${updated} notification${updated === 1 ? '' : 's'} as read.`,
        { title: 'All caught up' },
      );
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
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
        (item.title || '').toLowerCase().includes(needle) ||
        (item.content || '').toLowerCase().includes(needle) ||
        (item.type ?? item.notificationType ?? '').toLowerCase().includes(needle)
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

  const hasFilters = search.trim().length > 0 || filter === 'UNREAD';

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Inbox"
        title="Notifications"
        description={
          unreadCount > 0
            ? `${unreadCount} unread ${unreadCount === 1 ? 'notice needs' : 'notices need'} your attention.`
            : 'Notices about enrolment, results, finance and school updates appear here.'
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load({ silent: true })}
              isLoading={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              onClick={markAllAsRead}
              isLoading={markingAll}
              disabled={unreadCount === 0}
              leftIcon={<CheckCheck className="h-4 w-4" />}
            >
              Mark all read
            </Button>
          </>
        }
      />

      <Card className="p-3 sm:p-4">
        <SearchField
          value={search}
          onValueChange={setSearch}
          debounceMs={300}
          placeholder="Search notifications…"
          aria-label="Search notifications"
        />
      </Card>

      <Tabs
        activeTab={filter}
        onChange={(id) => setFilter(id as 'ALL' | 'UNREAD')}
        tabs={[
          { id: 'ALL', label: `All (${items.length})` },
          { id: 'UNREAD', label: `Unread (${unreadCount})` },
        ]}
      >
        {loading ? (
          <ul className="space-y-3" aria-hidden="true">
            {[0, 1, 2, 3].map((row) => (
              <li
                key={row}
                className="flex animate-pulse items-start gap-3 rounded-surface border border-border bg-card p-4"
              >
                <div className="h-9 w-9 shrink-0 rounded-control bg-muted" />
                <div className="min-w-0 flex-1 space-y-2 py-0.5">
                  <div className="h-3 w-1/3 rounded bg-muted" />
                  <div className="h-2.5 w-full rounded bg-muted/70" />
                  <div className="h-2.5 w-2/3 rounded bg-muted/70" />
                </div>
              </li>
            ))}
          </ul>
        ) : error ? (
          <ErrorState
            title="Notifications could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={<Bell className="h-6 w-6" />}
            title={hasFilters ? 'No matching notifications' : 'No notifications yet'}
            description={
              hasFilters
                ? 'Clear the search or switch back to “All” to see other notifications.'
                : 'Notices about enrolment, results, finance and school updates will appear here.'
            }
            actionButton={
              hasFilters ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch('');
                    setFilter('ALL');
                  }}
                >
                  Reset filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-6">
            {groups.map((group) => (
              <section key={group.label} aria-label={group.label}>
                <div className="mb-2 flex items-center gap-3 px-1">
                  <h2 className="text-overline">{group.label}</h2>
                  <span className="h-px flex-1 bg-border" />
                  <span className="text-xs text-muted-foreground">{group.items.length}</span>
                </div>
                <ul className="space-y-2">
                  {group.items.map((item) => {
                    const unread = isUnread(item);
                    const type = item.type ?? item.notificationType ?? '';
                    const visual = visualFor(type);
                    const Icon = visual.icon;
                    return (
                      <li key={item.id}>
                        <Card
                          variant="plain"
                          className={`flex items-start gap-3 p-4 ${
                            unread ? 'border-forest-200 bg-forest-50/30' : ''
                          }`}
                        >
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control ${visual.tile}`}
                            aria-hidden="true"
                          >
                            <Icon className="h-4 w-4" strokeWidth={2.2} />
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                              <div className="min-w-0">
                                <p
                                  className={`text-sm leading-snug ${
                                    unread
                                      ? 'font-semibold text-foreground'
                                      : 'font-medium text-foreground/80'
                                  }`}
                                >
                                  {item.title}
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-2">
                                  <StatusBadge
                                    status={type}
                                    label={humanizeStatus(type || 'NOTICE')}
                                  />
                                  {item.priority && item.priority !== 'NORMAL' && (
                                    <StatusBadge status={item.priority} />
                                  )}
                                </div>
                              </div>
                              <time
                                dateTime={item.createdAt}
                                title={new Date(item.createdAt).toLocaleString()}
                                className="shrink-0 text-xs text-muted-foreground"
                              >
                                {relativeTime(item.createdAt)}
                              </time>
                            </div>

                            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                              {item.content}
                            </p>

                            <div className="mt-3">
                              {unread ? (
                                <Button
                                  variant="outline"
                                  size="xs"
                                  onClick={() => markAsRead(item)}
                                  isLoading={busyId === item.id}
                                  leftIcon={<Check className="h-3 w-3" />}
                                >
                                  Mark as read
                                </Button>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <CheckCheck className="h-3.5 w-3.5" /> Read
                                </span>
                              )}
                            </div>
                          </div>
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Tabs>
    </div>
  );
}
