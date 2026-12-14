'use client';

import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { ChatPanel } from '@/components/messages/chat-panel';
import { BroadcastsPanel } from '@/components/messages/broadcasts-panel';
import { Loader2, MessageSquare, Megaphone, AlertCircle } from 'lucide-react';

type Tab = 'chats' | 'broadcasts';

export default function MessagesPage() {
  const { user, activeSchoolId } = useAuth();
  const currentUserId = user?.id ?? '';
  const searchParams = useSearchParams();

  const initialTab = (searchParams.get('tab') as Tab) || 'chats';
  const [tab, setTab] = useState<Tab>(initialTab);
  const [options, setOptions] = useState<any>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');

  useEffect(() => {
    const urlTab = searchParams.get('tab') as Tab;
    if (urlTab && ['chats', 'broadcasts'].includes(urlTab)) {
      setTab(urlTab);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!activeSchoolId) return;
    let cancelled = false;
    setOptionsLoading(true);
    setOptionsError('');
    apiFetch('/messages/group-options')
      .then((data) => {
        if (!cancelled) setOptions(data ?? null);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setOptions(null);
          setOptionsError(
            err?.message || 'Messaging options could not be loaded.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setOptionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Reload permissions, classes and departments for the newly active school.
  }, [activeSchoolId]);

  return (
    <div className="flex h-[calc(100vh-64px)] flex-col overflow-hidden bg-ivory-50">
      <header className="shrink-0 border-b border-warm-200 bg-card px-4 py-3 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-charcoal-900">
              Messages & Announcements
            </h1>
            <p className="truncate text-xs font-semibold text-warm-500 mt-0.5">
              {tab === 'chats'
                ? 'Direct 1-on-1 private messaging with teachers, staff, guardians, and students'
                : 'School announcements, class messaging, guardian broadcasts, and delivery logs'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1 rounded-2xl bg-warm-100/90 p-1 border border-warm-200/60 shadow-2xs">
            <button
              type="button"
              onClick={() => setTab('chats')}
              aria-pressed={tab === 'chats'}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                tab === 'chats'
                  ? 'bg-card text-forest-800 shadow-xs'
                  : 'text-warm-500 hover:text-charcoal-800'
              }`}
            >
              <MessageSquare size={14} /> Direct Messages
            </button>

            <button
              type="button"
              onClick={() => setTab('broadcasts')}
              aria-pressed={tab === 'broadcasts'}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                tab === 'broadcasts'
                  ? 'bg-card text-forest-800 shadow-xs'
                  : 'text-warm-500 hover:text-charcoal-800'
              }`}
            >
              <Megaphone size={14} /> Broadcasts & Announcements
            </button>
          </div>
        </div>

        {optionsLoading && (
          <div className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-warm-400">
            <Loader2 size={12} className="animate-spin" /> Checking messaging permissions…
          </div>
        )}
        {!optionsLoading && optionsError && (
          <div
            role="alert"
            className="mt-2 flex items-center gap-2 rounded-xl bg-danger-50 px-3 py-2 text-[11px] font-semibold text-danger-700"
          >
            <AlertCircle size={13} />
            <span className="flex-1">{optionsError}</span>
            {optionsError.toLowerCase().includes('subscription') && (
              <a href="/dashboard/settings" className="font-bold underline hover:text-danger-900">
                Upgrade plan &rarr;
              </a>
            )}
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {tab === 'chats' ? (
          <ChatPanel key={activeSchoolId ?? 'default'} currentUserId={currentUserId} />
        ) : (
          <BroadcastsPanel options={options} />
        )}
      </div>
    </div>
  );
}
