'use client';

import React from 'react';
import { useAuth } from '@/context/auth-context';
import { ChatPanel } from '@/components/messages/chat-panel';
import { PageHeader } from '@/components/layout/page-header';

export default function StudentMessagesPage() {
  const { user, activeSchoolId } = useAuth();
  const currentUserId = user?.id ?? '';

  return (
    <div className="flex h-[calc(100vh-64px)] flex-col overflow-hidden bg-ivory-50">
      <div className="shrink-0 px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        <PageHeader
          badge="Communication"
          title="Messages"
          description="Direct messages with your teachers and the school office."
          className="mb-4"
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <ChatPanel key={activeSchoolId ?? 'default'} currentUserId={currentUserId} />
      </div>
    </div>
  );
}
