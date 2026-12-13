'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { CommunicationComposer } from '@/components/communications/communication-composer';
import {
  Users,
  GraduationCap,
  Building2,
  Megaphone,
  Mail,
  Smartphone,
  MessageSquare,
  Clock,
  Loader2,
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Send,
} from 'lucide-react';

const CHANNEL_ICONS: Record<string, any> = {
  IN_APP: MessageSquare,
  EMAIL: Mail,
  SMS: Smartphone,
  WEBSOCKET: Send,
  WHATSAPP: Smartphone,
};

const PREFERRED_ORDER = ['CLASS', 'GUARDIANS', 'STUDENTS', 'TEACHERS', 'STAFF'];

function audienceLabel(config: any) {
  const type = String(config?.type ?? '').toUpperCase();
  const classCount = Array.isArray(config?.classIds)
    ? config.classIds.length
    : config?.classId
      ? 1
      : 0;
  if (type === 'CLASS') {
    return classCount > 1 ? `${classCount} classes` : 'Class';
  }
  if (type === 'PARENTS') return 'Guardians';
  if (type === 'STUDENTS') return classCount ? `${classCount} class(es)` : 'All students';
  if (type === 'TEACHERS') return 'All teachers';
  if (type === 'STAFF') return 'All staff';
  if (type === 'DEPARTMENT') return 'Department';
  if (type === 'ROLE') return 'Role';
  if (type === 'ALL') return 'Whole school';
  return type || 'Audience';
}

function statusStyle(status?: string) {
  const value = String(status ?? '').toUpperCase();
  if (['SENT', 'DELIVERED', 'READ'].includes(value)) {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  }
  if (['FAILED', 'CANCELLED'].includes(value)) {
    return 'border-terracotta-200 bg-terracotta-50 text-terracotta-800';
  }
  if (['PARTIALLY_SENT'].includes(value)) {
    return 'border-amber-200 bg-amber-50 text-amber-800';
  }
  if (['SCHEDULED'].includes(value)) {
    return 'border-sky-200 bg-sky-50 text-sky-800';
  }
  return 'border-warm-200 bg-warm-50 text-warm-700';
}

function StatusIcon({ status }: { status?: string }) {
  const value = String(status ?? '').toUpperCase();
  if (['SENT', 'DELIVERED'].includes(value)) return <CheckCircle2 size={13} />;
  if (['FAILED', 'CANCELLED'].includes(value)) return <XCircle size={13} />;
  if (value === 'SCHEDULED') return <Clock size={13} />;
  return <Loader2 size={13} />;
}

export function GroupPanel({ options }: { options: any }) {
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [initialAudience, setInitialAudience] = useState('PARENTS');

  const teacherScoped = Boolean(options?.teacherScoped);
  const audienceKinds: string[] = Array.isArray(options?.audienceKinds)
    ? options.audienceKinds
    : [];

  useEffect(() => {
    loadHistory();
  }, []);

  async function loadHistory() {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const [broadcasts, guardians] = await Promise.allSettled([
        apiFetch('/communications?limit=12'),
        apiFetch('/communications/guardians?limit=8'),
      ]);
      const rows: any[] = [];
      if (broadcasts.status === 'fulfilled') {
        const items = Array.isArray(broadcasts.value?.items)
          ? broadcasts.value.items
          : [];
        rows.push(...items.map((item: any) => ({ ...item, __kind: 'broadcast' })));
      }
      if (guardians.status === 'fulfilled') {
        const items = Array.isArray(guardians.value?.items)
          ? guardians.value.items
          : [];
        rows.push(...items.map((item: any) => ({ ...item, __kind: 'guardian' })));
      }
      if (rows.length === 0) {
        const failure = [broadcasts, guardians].find(
          (result) => result.status === 'rejected',
        ) as PromiseRejectedResult | undefined;
        if (failure) {
          setHistoryError(
            failure.reason?.message || 'Group message history could not be loaded.',
          );
        }
      }
      rows.sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      setHistory(rows.slice(0, 15));
    } catch (err: any) {
      setHistoryError(err?.message || 'Group message history could not be loaded.');
    } finally {
      setHistoryLoading(false);
    }
  }

  function openComposer(audience: string) {
    setInitialAudience(audience);
    setComposerOpen(true);
  }

  const hasAudience = (kind: string) =>
    audienceKinds.includes(kind) || (kind === 'GUARDIANS' && audienceKinds.includes('PARENTS'));

  const shortcuts = useMemo(
    () =>
      [
        {
          kind: 'CLASS',
          audience: 'CLASS',
          title: 'Message a class',
          description: 'Send an announcement to students in one or more classes',
          icon: GraduationCap,
        },
        {
          kind: 'GUARDIANS',
          audience: 'PARENTS',
          title: 'Message guardians',
          description: teacherScoped
            ? 'Reach parents of the classes you teach by SMS, email, or in-app'
            : 'Reach every parent or the guardians of chosen classes',
          icon: Users,
        },
        {
          kind: 'STAFF',
          audience: 'STAFF',
          title: 'Message staff',
          description: 'Send an internal notice to staff or a whole department',
          icon: Building2,
        },
      ].filter((shortcut) => hasAudience(shortcut.kind)),
    [audienceKinds, teacherScoped],
  );

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <section className="overflow-hidden rounded-3xl border border-sage-100 bg-sage-50">
          <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-forest-700 text-white shadow-lg shadow-sage-200">
                <Megaphone size={22} />
              </div>
              <div>
                <h2 className="text-lg font-semibold leading-tight text-forest-950">
                  Class & group messages
                </h2>
                <p className="mt-1 max-w-xl text-sm font-medium text-forest-800/70">
                  {teacherScoped
                    ? 'Send announcements to your classes and reach the guardians of the students you teach. Every send is scoped to your classes.'
                    : 'Broadcast to a class, several classes, guardians, teachers, staff, a department, or the whole school. Delivery is logged for accountability.'}
                </p>
              </div>
            </div>
            <Button
              onClick={() => openComposer(audienceKinds.includes('CLASS') ? 'CLASS' : 'PARENTS')}
              leftIcon={<Send size={16} />}
              className="shrink-0"
            >
              Compose group message
            </Button>
          </div>
        </section>

        {shortcuts.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {shortcuts.map((shortcut) => (
              <button
                key={shortcut.kind}
                type="button"
                onClick={() => openComposer(shortcut.audience)}
                className="group rounded-3xl border border-warm-200 bg-card p-5 text-left shadow-xs transition-all hover:border-forest-500/40 hover:shadow-md"
              >
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-forest-700 text-white transition-transform group-hover:scale-105">
                  <shortcut.icon size={18} />
                </div>
                <h3 className="text-xs font-bold text-foreground group-hover:text-forest-800">
                  {shortcut.title}
                </h3>
                <p className="mt-0.5 text-[11px] font-medium leading-relaxed text-muted-foreground">
                  {shortcut.description}
                </p>
              </button>
            ))}
          </div>
        )}

        <section className="rounded-3xl border border-warm-200 bg-card shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-warm-200 p-5">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
                Group message history
              </h3>
              <p className="text-[11px] font-medium text-muted-foreground">
                {teacherScoped
                  ? 'Messages you sent to classes and guardians.'
                  : 'Recent broadcasts and guardian sends from your school.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadHistory}
                className="flex items-center gap-1.5 rounded-xl border border-warm-200 bg-card px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-warm-600 transition-colors hover:border-sage-300"
              >
                <RefreshCw size={13} /> Refresh
              </button>
              <Link
                href={options?.schoolWideBroadcast ? '/communications/delivery' : '/dashboard/messages'}
                className="text-[11px] font-bold uppercase tracking-wide text-forest-700 hover:underline"
              >
                {options?.schoolWideBroadcast ? 'Delivery logs' : 'Message history'}
              </Link>
            </div>
          </div>

          <div className="divide-y divide-warm-200/60">
            {historyLoading ? (
              <div className="space-y-3 p-5">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div
                    key={index}
                    className="h-16 animate-pulse rounded-2xl bg-warm-50"
                  />
                ))}
              </div>
            ) : historyError ? (
              <div className="flex flex-col items-center gap-3 p-8 text-center">
                <AlertCircle size={20} className="text-danger-600" />
                <p className="text-xs font-semibold text-danger-700">{historyError}</p>
                <Button variant="outline" size="sm" onClick={loadHistory}>
                  Try again
                </Button>
              </div>
            ) : history.length === 0 ? (
              <div className="p-10 text-center">
                <CalendarClock
                  size={26}
                  className="mx-auto mb-2 text-warm-300"
                />
                <p className="text-xs font-bold uppercase tracking-wide text-warm-400">
                  No group messages sent yet
                </p>
                <p className="mt-1 text-[11px] text-warm-400">
                  Compose a class or group message to reach many people at once.
                </p>
              </div>
            ) : (
              history.map((item) => {
                const isGuardian = item.__kind === 'guardian';
                const channels: string[] = Array.isArray(item.channels)
                  ? item.channels
                  : [];
                const recipients = isGuardian
                  ? item._count?.recipients ?? item.recipients ?? 0
                  : item._count?.recipients ?? item.recipients ?? null;
                return (
                  <div
                    key={`${item.__kind}-${item.id}`}
                    className="flex flex-col gap-2 p-5 transition-colors hover:bg-ivory-50/60 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusStyle(item.status)}`}
                        >
                          <StatusIcon status={item.status} />
                          {item.status ?? 'SENT'}
                        </span>
                        <span className="rounded-full border border-warm-200 bg-warm-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warm-600">
                          {isGuardian
                            ? `Guardians · ${audienceLabel({
                                type: item.audienceType,
                                ...(item.audienceMeta ?? {}),
                              })}`
                            : `Group · ${audienceLabel(item.audienceConfig)}`}
                        </span>
                        {item.scheduledFor && (
                          <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-800">
                            {new Date(item.scheduledFor) > new Date()
                              ? 'Scheduled'
                              : 'Scheduled send'}{' '}
                            · {new Date(item.scheduledFor).toLocaleString()}
                          </span>
                        )}
                        {channels.map((channel) => {
                          const Icon = CHANNEL_ICONS[channel] ?? MessageSquare;
                          return (
                            <span
                              key={channel}
                              className="rounded-md border border-warm-200 bg-muted/60 p-1 text-muted-foreground"
                              title={channel}
                            >
                              <Icon size={11} />
                            </span>
                          );
                        })}
                      </div>
                      <p className="truncate text-sm font-bold text-foreground">
                        {item.subject || item.title || 'Guardian message'}
                      </p>
                      <p className="line-clamp-1 text-[11px] font-medium text-muted-foreground">
                        {item.content}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-right">
                      <div>
                        {recipients !== null && (
                          <p className="text-xs font-bold text-foreground">
                            {recipients} recipient{Number(recipients) === 1 ? '' : 's'}
                          </p>
                        )}
                        <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                          {new Date(item.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {composerOpen && (
        <div className="fixed inset-0 z-[99999] grid place-items-center p-2 sm:p-4 md:p-8">
          <div
            className="fixed inset-0 bg-charcoal-950/60 backdrop-blur-md"
            onClick={() => setComposerOpen(false)}
          />
          <div className="relative z-10 w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl border border-warm-200/80 bg-card p-2 shadow-2xl">
            <CommunicationComposer
              key={initialAudience}
              options={{
                classes: options?.classes ?? [],
                departments: options?.departments ?? [],
                roles: options?.roles ?? [],
                audienceKinds,
                teacherScoped,
                canSchedule: true,
                canManageTemplates: Boolean(options?.schoolWideBroadcast),
                initialAudience,
                heading: teacherScoped ? 'New class message' : 'New group message',
              }}
              onCancel={() => setComposerOpen(false)}
              onSuccess={() => {
                setComposerOpen(false);
                loadHistory();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
