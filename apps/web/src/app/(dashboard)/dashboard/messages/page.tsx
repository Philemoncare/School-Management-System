'use client';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { ChatPanel } from '@/components/messages/chat-panel';
import { GroupPanel } from '@/components/messages/group-panel';
import { Loader2, MessageSquare, Megaphone, AlertCircle } from 'lucide-react';

type Tab = 'chats' | 'groups';

export default function MessagesPage() {
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';

  const [tab, setTab] = useState<Tab>('chats');
  const [options, setOptions] = useState<any>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');

  useEffect(() => {
    let cancelled = false;
    apiFetch('/messages/group-options')
      .then((data) => {
        if (!cancelled) setOptions(data ?? null);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setOptions(null);
          setOptionsError(
            err?.message || 'Group messaging options could not be loaded.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setOptionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const canGroup = Boolean(options?.canGroupMessage);

  return (
    <div className="flex h-[calc(100vh-64px)] flex-col overflow-hidden bg-ivory-50">
      <header className="shrink-0 border-b border-warm-200 bg-card px-4 py-3 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-charcoal-900">
              Messages
            </h1>
            <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-warm-400">
              {tab === 'chats'
                ? 'Private conversations with people you are allowed to reach'
                : 'Class, guardian, and staff announcements'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1 rounded-2xl bg-warm-100 p-1">
            <button
              type="button"
              onClick={() => setTab('chats')}
              aria-pressed={tab === 'chats'}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-[11px] font-bold uppercase tracking-wide transition-all ${
                tab === 'chats'
                  ? 'bg-card text-forest-800 shadow-sm'
                  : 'text-warm-500 hover:text-charcoal-800'
              }`}
            >
              <MessageSquare size={14} /> Individual
            </button>
            {canGroup && (
              <button
                type="button"
                onClick={() => setTab('groups')}
                aria-pressed={tab === 'groups'}
                className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-[11px] font-bold uppercase tracking-wide transition-all ${
                  tab === 'groups'
                    ? 'bg-card text-forest-800 shadow-sm'
                    : 'text-warm-500 hover:text-charcoal-800'
                }`}
              >
                <Megaphone size={14} /> Class / Group
              </button>
            )}
          </div>
        </div>

        {optionsLoading && (
          <div className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-warm-400">
            <Loader2 size={12} className="animate-spin" /> Checking your messaging
            permissions…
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
              <a
                href="/dashboard/settings"
                className="font-bold underline hover:text-danger-900"
              >
                Upgrade plan &rarr;
              </a>
            )}
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {tab === 'chats' ? (
          <ChatPanel currentUserId={currentUserId} />
        ) : (
          <GroupPanel options={options} />
        )}
      </div>
    </div>
  );
}
