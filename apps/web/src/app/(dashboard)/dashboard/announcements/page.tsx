'use client';

import React from 'react';
import { BroadcastsPanel } from '@/components/messages/broadcasts-panel';

export default function AnnouncementsPage() {
  return (
    <div className="flex h-[calc(100vh-64px)] flex-col overflow-hidden bg-ivory-50">
      <BroadcastsPanel />
    </div>
  );
}
