'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { Tabs } from '@/components/ui/tabs';
import { ChatPanel } from '@/components/messages/chat-panel';
import { BroadcastsPanel } from '@/components/messages/broadcasts-panel';
import { Megaphone, MessageSquare, RefreshCw } from 'lucide-react';

type Tab = 'chats' | 'broadcasts';

const TABS: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
  { id: 'chats', label: 'Direct messages', icon: <MessageSquare className="h-4 w-4" /> },
  { id: 'broadcasts', label: 'Broadcasts', icon: <Megaphone className="h-4 w-4" /> },
];

function isTab(value: string | null): value is Tab {
  return value === 'chats' || value === 'broadcasts';
}

function MessagesContent() {
  const { user, activeSchoolId } = useAuth();
  const currentUserId = user?.id ?? '';
  const searchParams = useSearchParams();

  const [tab, setTab] = useState<Tab>(() => {
    const urlTab = searchParams.get('tab');
    return isTab(urlTab) ? urlTab : 'chats';
  });
  const [options, setOptions] = useState<any>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');

  useEffect(() => {
    const urlTab = searchParams.get('tab');
    if (isTab(urlTab)) setTab(urlTab);
  }, [searchParams]);

  const loadOptions = useCallback(async () => {
    if (!activeSchoolId) return;
    setOptionsLoading(true);
    setOptionsError('');
    try {
      const data = await apiFetch('/messages/group-options');
      setOptions(data ?? null);
    } catch (err) {
      setOptions(null);
      setOptionsError(ApiError.getStandardErrorMessage(err));
    } finally {
      setOptionsLoading(false);
    }
  }, [activeSchoolId]);

  // Reload permissions, classes and departments for the newly active school.
  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col overflow-hidden">
      <div className="shrink-0 px-4 pt-6 sm:px-6 lg:px-8">
        <PageHeader
          badge="Communication"
          title="Messages"
          description={
            tab === 'chats'
              ? 'Private one-to-one conversations with teachers, staff, guardians and students.'
              : 'Bulk broadcasts and guardian messages, with their delivery history.'
          }
          actions={
            <Button
              variant="outline"
              size="sm"
              onClick={loadOptions}
              isLoading={optionsLoading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh permissions
            </Button>
          }
        />

        <Tabs tabs={TABS} activeTab={tab} onChange={(id) => setTab(id as Tab)} />

        {!optionsLoading && optionsError && (
          <div className="mb-4">
            <Alert type="error" title="Messaging permissions could not be loaded">
              <p>{optionsError}</p>
              <p className="mt-2">
                <Button variant="outline" size="xs" onClick={loadOptions}>
                  Try again
                </Button>
              </p>
            </Alert>
          </div>
        )}
      </div>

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

export default function MessagesPage() {
  return (
    <Suspense fallback={<LoadingSpinner label="Loading messages…" />}>
      <MessagesContent />
    </Suspense>
  );
}
