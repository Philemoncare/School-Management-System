'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { CommunicationComposer } from '@/components/communications/communication-composer';
import {
  Megaphone,
  Plus,
  Search,
  RefreshCw,
  Bell,
  Users,
  MessageSquare,
  Mail,
  Smartphone,
  Send,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  CalendarClock,
  Trash2,
  RotateCcw,
} from 'lucide-react';

const CHANNEL_ICONS: Record<string, any> = {
  IN_APP: MessageSquare,
  EMAIL: Mail,
  SMS: Smartphone,
  WEBSOCKET: Send,
};

function statusStyle(status?: string) {
  const value = String(status ?? '').toUpperCase();
  if (['SENT', 'DELIVERED', 'PUBLISHED', 'READ'].includes(value)) {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  }
  if (['FAILED', 'CANCELLED'].includes(value)) {
    return 'border-danger-200 bg-danger-50 text-danger-800';
  }
  if (['SCHEDULED'].includes(value)) {
    return 'border-amber-200 bg-amber-50 text-amber-800';
  }
  return 'border-warm-200 bg-warm-100 text-warm-700';
}

function StatusIcon({ status }: { status?: string }) {
  const value = String(status ?? '').toUpperCase();
  if (['SENT', 'DELIVERED', 'PUBLISHED'].includes(value)) return <CheckCircle2 size={13} />;
  if (['FAILED', 'CANCELLED'].includes(value)) return <XCircle size={13} />;
  if (value === 'SCHEDULED') return <Clock size={13} />;
  return <Loader2 size={13} />;
}

export function BroadcastsPanel({ options }: { options?: any }) {
  const { user, activeSchoolId } = useAuth();
  const roles = collectUserRoles(user, activeSchoolId);
  const canManage =
    roles.includes('SCHOOL_ADMIN') ||
    roles.includes('PRINCIPAL') ||
    roles.includes('ADMIN') ||
    roles.includes('TEACHER');

  const [feed, setFeed] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [composerOpen, setComposerOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<any>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    loadHistory();
  }, [activeSchoolId]);

  async function loadHistory() {
    setLoading(true);
    setError('');
    try {
      const [broadcasts, guardians, announcementsData] = await Promise.allSettled([
        apiFetch('/communications?limit=30'),
        apiFetch('/communications/guardians?limit=30'),
        apiFetch('/announcements'),
      ]);

      const rows: any[] = [];
      if (broadcasts.status === 'fulfilled') {
        const list = Array.isArray(broadcasts.value?.items)
          ? broadcasts.value.items
          : Array.isArray(broadcasts.value)
            ? broadcasts.value
            : [];
        rows.push(...list.map((item: any) => ({ ...item, __kind: 'broadcast' })));
      }
      if (guardians.status === 'fulfilled') {
        const list = Array.isArray(guardians.value?.items)
          ? guardians.value.items
          : Array.isArray(guardians.value)
            ? guardians.value
            : [];
        rows.push(
          ...list
            .filter(
              (item: any) =>
                item?.audienceMeta?.source !== 'COMMUNICATION_CONTACTS',
            )
            .map((item: any) => ({ ...item, __kind: 'guardian' })),
        );
      }
      if (announcementsData.status === 'fulfilled') {
        const list = Array.isArray(announcementsData.value) ? announcementsData.value : [];
        rows.push(...list.map((item: any) => ({ ...item, __kind: 'announcement' })));
      }

      const seen = new Set();
      const unique = rows.filter((item) => {
        const key = `${item.__kind}-${item.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      unique.sort(
        (a, b) =>
          new Date(b.createdAt || b.publishAt || 0).getTime() -
          new Date(a.createdAt || a.publishAt || 0).getTime(),
      );

      setFeed(unique);
    } catch (err: any) {
      setError(err?.message || 'Could not load broadcast history.');
    } finally {
      setLoading(false);
    }
  }

  const stats = useMemo(() => {
    const counts = { total: feed.length, published: 0, scheduled: 0, drafts: 0 };
    for (const item of feed) {
      const st = String(item.status ?? '').toUpperCase();
      if (['SENT', 'DELIVERED', 'PUBLISHED'].includes(st)) counts.published += 1;
      else if (st === 'SCHEDULED') counts.scheduled += 1;
      else if (st === 'DRAFT') counts.drafts += 1;
    }
    return counts;
  }, [feed]);

  const filteredFeed = useMemo(() => {
    const term = search.trim().toLowerCase();
    return feed.filter((item) => {
      const kind = item.__kind;
      if (categoryFilter !== 'ALL') {
        if (categoryFilter === 'ANNOUNCEMENTS' && kind !== 'announcement') return false;
        if (categoryFilter === 'GUARDIANS' && kind !== 'guardian') return false;
        if (categoryFilter === 'CLASS' && item.audienceConfig?.type !== 'CLASS') return false;
      }

      const st = String(item.status ?? '').toUpperCase();
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'SENT' && !['SENT', 'DELIVERED', 'PUBLISHED'].includes(st))
          return false;
        if (statusFilter === 'SCHEDULED' && st !== 'SCHEDULED') return false;
        if (statusFilter === 'DRAFT' && st !== 'DRAFT') return false;
      }

      if (term) {
        const text = `${item.title || ''} ${item.subject || ''} ${item.content || ''}`.toLowerCase();
        if (!text.includes(term)) return false;
      }

      return true;
    });
  }, [feed, search, categoryFilter, statusFilter]);

  async function actAnnouncement(id: string, action: 'publish' | 'cancel' | 'resend') {
    setBusyId(id);
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/announcements/${id}/${action}`, { method: 'PATCH' });
      setSuccess(`Announcement ${action}ed successfully.`);
      await loadHistory();
    } catch (err: any) {
      setError(err?.message || `Could not ${action} announcement.`);
    } finally {
      setBusyId(null);
    }
  }

  async function deleteAnnouncement(id: string) {
    setBusyId(id);
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/announcements/${id}`, { method: 'DELETE' });
      setSuccess('Announcement deleted.');
      setPendingDelete(null);
      await loadHistory();
    } catch (err: any) {
      setError(err?.message || 'Could not delete announcement.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Banner */}
        <section className="overflow-hidden rounded-3xl border border-sage-100 bg-sage-50/70 shadow-2xs">
          <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-forest-700 text-white shadow-lg shadow-sage-200">
                <Megaphone size={22} />
              </div>
              <div>
                <h2 className="text-lg font-bold leading-tight text-forest-950">
                  Broadcasts & Announcements
                </h2>
                <p className="mt-1 max-w-xl text-xs font-medium text-forest-800/70">
                  Send announcements, class updates, and guardian broadcasts by SMS, email, or in-app. Delivery and history are logged here.
                </p>
              </div>
            </div>
            {canManage && (
              <Button
                onClick={() => setComposerOpen(true)}
                leftIcon={<Plus size={16} />}
                className="shrink-0 bg-forest-700 text-white font-bold"
              >
                New Broadcast
              </Button>
            )}
          </div>
        </section>

        {(error || success) && (
          <div
            role="status"
            className={`flex items-start gap-3 rounded-2xl border p-4 text-xs font-bold shadow-2xs ${
              error
                ? 'border-danger-200 bg-danger-50 text-danger-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            {error ? <AlertCircle size={17} className="mt-0.5 shrink-0 text-danger-600" /> : <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-600" />}
            <span className="flex-1">{error || success}</span>
            <button
              type="button"
              onClick={() => { setError(''); setSuccess(''); }}
              className="shrink-0 p-1 rounded-lg text-muted-foreground hover:bg-black/5"
            >
              <XCircle size={15} />
            </button>
          </div>
        )}

        {/* Stats Grid */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Total Broadcasts', value: stats.total, icon: Megaphone },
            { label: 'Sent / Published', value: stats.published, icon: CheckCircle2 },
            { label: 'Scheduled', value: stats.scheduled, icon: CalendarClock },
            { label: 'Drafts', value: stats.drafts, icon: Clock },
          ].map((stat) => (
            <div key={stat.label} className="rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">{stat.label}</p>
                <div className="p-2 rounded-xl bg-forest-50 text-forest-700 border border-forest-200/60 shadow-2xs">
                  <stat.icon size={15} />
                </div>
              </div>
              <p className="mt-2 text-2xl sm:text-3xl font-black text-foreground">{stat.value}</p>
            </div>
          ))}
        </div>

        {/* Search & Filter Controls */}
        <div className="rounded-3xl border border-warm-200/80 bg-card p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1">
              <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-warm-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search history by title, subject, or content..."
                className="w-full rounded-2xl border border-warm-200 bg-ivory-50 py-2.5 pl-10 pr-4 text-xs font-semibold text-charcoal-900 placeholder:text-warm-400 outline-none focus:border-forest-600"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadHistory}
                className="flex items-center gap-1.5 rounded-2xl border border-warm-200 bg-card px-4 py-2.5 text-xs font-bold text-warm-700 hover:border-sage-300"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
              </button>
              <Link
                href="/communications/delivery"
                className="flex items-center gap-1 rounded-2xl border border-forest-200 bg-sage-50 px-4 py-2.5 text-xs font-bold text-forest-800 hover:bg-sage-100"
              >
                Delivery Logs &rarr;
              </Link>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-warm-100">
            <span className="text-[10px] font-bold uppercase tracking-wider text-warm-400 py-1 mr-1">Category:</span>
            {[
              { id: 'ALL', label: 'All' },
              { id: 'ANNOUNCEMENTS', label: 'School Notices' },
              { id: 'GUARDIANS', label: 'Guardian Alerts' },
              { id: 'CLASS', label: 'Class Messages' },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider transition-all ${
                  categoryFilter === cat.id
                    ? 'bg-forest-700 text-white'
                    : 'border border-warm-200 bg-card text-warm-600 hover:border-sage-300'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* History Feed */}
        <section className="rounded-3xl border border-warm-200 bg-card shadow-xs overflow-hidden">
          <div className="border-b border-warm-200 p-5 bg-ivory-50/50 flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-charcoal-900">
              Broadcast Activity Log
            </h3>
            <span className="text-[11px] font-bold text-warm-400">
              {filteredFeed.length} entry{filteredFeed.length === 1 ? '' : 'ies'}
            </span>
          </div>

          <div className="divide-y divide-warm-200/60">
            {loading ? (
              <div className="space-y-3 p-5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-16 animate-pulse rounded-2xl bg-warm-50" />
                ))}
              </div>
            ) : filteredFeed.length === 0 ? (
              <div className="p-12 text-center">
                <CalendarClock size={28} className="mx-auto mb-2 text-warm-300" />
                <p className="text-xs font-bold uppercase tracking-wide text-warm-400">
                  {feed.length === 0 ? 'No broadcasts sent yet' : 'No entries match filters'}
                </p>
                <p className="mt-1 text-[11px] font-medium text-warm-400">
                  Click "New Broadcast" to compose a message to classes, guardians, or the school.
                </p>
              </div>
            ) : (
              filteredFeed.map((item) => {
                const kind = item.__kind;
                const isAnnouncement = kind === 'announcement';
                const isGuardian = kind === 'guardian';
                const channels: string[] = Array.isArray(item.channels)
                  ? item.channels
                  : ['IN_APP'];
                const recipients = isGuardian
                  ? item._count?.recipients ?? item.recipients ?? 0
                  : item._count?.recipients ?? item.recipients ?? null;

                return (
                  <div
                    key={`${kind}-${item.id}`}
                    className="flex flex-col gap-3 p-5 transition-colors hover:bg-ivory-50/60 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${statusStyle(
                            item.status,
                          )}`}
                        >
                          <StatusIcon status={item.status} />
                          {item.status ?? 'SENT'}
                        </span>
                        <span className="rounded-full border border-warm-200 bg-warm-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-warm-600">
                          {isAnnouncement
                            ? 'School Announcement'
                            : isGuardian
                              ? 'Guardian Broadcast'
                              : 'Group Broadcast'}
                        </span>
                        {item.scheduledFor && (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                            Scheduled · {new Date(item.scheduledFor).toLocaleString()}
                          </span>
                        )}
                        {channels.map((channel) => {
                          const Icon = CHANNEL_ICONS[channel] ?? MessageSquare;
                          return (
                            <span
                              key={channel}
                              className="rounded-md border border-warm-200 bg-card p-1 text-warm-500"
                              title={channel}
                            >
                              <Icon size={11} />
                            </span>
                          );
                        })}
                      </div>

                      <h4 className="text-sm font-bold text-charcoal-900 leading-snug">
                        {item.title || item.subject || 'School Broadcast'}
                      </h4>
                      <p className="line-clamp-2 text-xs font-medium leading-relaxed text-warm-600">
                        {item.content}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center justify-between sm:flex-col sm:items-end sm:justify-start gap-2">
                      <div className="text-left sm:text-right">
                        {recipients !== null && (
                          <p className="text-xs font-bold text-charcoal-900">
                            {recipients} recipient{Number(recipients) === 1 ? '' : 's'}
                          </p>
                        )}
                        <p className="text-[10px] font-bold uppercase text-warm-400">
                          {new Date(item.createdAt || item.publishAt || Date.now()).toLocaleString()}
                        </p>
                      </div>

                      {/* Announcement Actions */}
                      {isAnnouncement && canManage && (
                        <div className="flex items-center gap-1 pt-1">
                          {(item.status === 'DRAFT' || item.status === 'SCHEDULED') && (
                            <Button
                              size="sm"
                              onClick={() => actAnnouncement(item.id, 'publish')}
                              isLoading={busyId === item.id}
                              className="bg-forest-700 text-white font-bold h-7 text-[10px] px-2.5 rounded-lg"
                            >
                              Publish
                            </Button>
                          )}
                          {item.status === 'PUBLISHED' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => actAnnouncement(item.id, 'resend')}
                              isLoading={busyId === item.id}
                              className="font-bold h-7 text-[10px] px-2.5 rounded-lg text-forest-700 border-forest-200"
                            >
                              <RotateCcw size={11} className="mr-1" /> Resend
                            </Button>
                          )}
                          {item.status !== 'PUBLISHED' && (
                            <button
                              type="button"
                              onClick={() => setPendingDelete(item)}
                              disabled={busyId === item.id}
                              className="p-1 rounded-lg text-danger-600 hover:bg-danger-50"
                              title="Delete announcement"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Sleek Pop-up Composer Modal */}
      {composerOpen && mounted && createPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-4 md:p-6 bg-charcoal-950/60 backdrop-blur-md animate-in fade-in duration-200">
          <div
            className="fixed inset-0"
            onClick={() => setComposerOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex flex-col w-full max-w-3xl h-[88vh] max-h-[760px] min-h-[480px] overflow-hidden rounded-3xl border border-warm-200/80 bg-card text-card-foreground shadow-2xl animate-in zoom-in-95 duration-200">
            <CommunicationComposer
              options={
                options
                  ? {
                      classes: options.classes ?? [],
                      departments: options.departments ?? [],
                      roles: options.roles ?? [],
                      audienceKinds: options.audienceKinds,
                      teacherScoped: options.teacherScoped,
                      canSchedule: options.canSchedule,
                      canManageTemplates: options.canManageTemplates,
                      heading: options.teacherScoped
                        ? 'New Class Message'
                        : 'New School Broadcast',
                    }
                  : undefined
              }
              onCancel={() => setComposerOpen(false)}
              onSuccess={() => {
                setComposerOpen(false);
                loadHistory();
              }}
            />
          </div>
        </div>,
        document.body
      )}

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        title="Delete Announcement"
        size="sm"
        footerActions={
          <>
            <Button variant="outline" size="sm" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => pendingDelete && deleteAnnouncement(pendingDelete.id)}
              isLoading={!!pendingDelete && busyId === pendingDelete.id}
              className="bg-danger-600 hover:bg-danger-700 text-white font-bold gap-1"
            >
              <Trash2 size={14} /> Delete
            </Button>
          </>
        }
      >
        <p className="text-xs font-medium text-muted-foreground">
          Are you sure you want to delete &ldquo;{pendingDelete?.title}&rdquo;? This action cannot be undone.
        </p>
      </Modal>
    </div>
  );
}
