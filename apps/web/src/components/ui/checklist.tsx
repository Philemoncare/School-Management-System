'use client';

import React, { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { SearchField } from './search-field';

export interface ChecklistItem {
  id: string;
  label: string;
  description?: string;
}

/**
 * Scrollable multi-select checklist with a filter box. Used where a school or
 * another long reference list must be targeted explicitly (platform
 * announcements, maintenance windows, support access).
 */
export function SearchableChecklist({
  items,
  selectedIds,
  onToggle,
  emptyMessage = 'No options available.',
  searchPlaceholder = 'Search…',
  columns = 2,
  maxHeight = 'max-h-56',
  label,
}: {
  items: ChecklistItem[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  emptyMessage?: string;
  searchPlaceholder?: string;
  columns?: 1 | 2;
  maxHeight?: string;
  label?: string;
}) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) =>
      `${item.label} ${item.description ?? ''}`.toLowerCase().includes(needle),
    );
  }, [items, query]);

  return (
    <div className="space-y-2">
      {label && (
        <p className="text-sm font-medium text-foreground">
          {label}
          {selectedIds.length > 0 && (
            <span className="ml-1 text-muted-foreground">({selectedIds.length} selected)</span>
          )}
        </p>
      )}

      <SearchField
        value={query}
        onValueChange={setQuery}
        placeholder={searchPlaceholder}
        aria-label={label ? `Filter ${label}` : 'Filter options'}
      />

      <div
        className={cn(
          'grid grid-cols-1 gap-1 overflow-y-auto rounded-surface border border-border p-2',
          columns === 2 && 'sm:grid-cols-2',
          maxHeight,
        )}
      >
        {filtered.length === 0 ? (
          <p className="col-span-full px-2 py-4 text-center text-sm text-muted-foreground">
            {query.trim() ? `No matches for “${query.trim()}”.` : emptyMessage}
          </p>
        ) : (
          filtered.map((item) => (
            <label
              key={item.id}
              className="flex cursor-pointer items-center gap-2 rounded-control px-2 py-2 hover:bg-muted"
            >
              <input
                type="checkbox"
                checked={selectedIds.includes(item.id)}
                onChange={() => onToggle(item.id)}
                className="h-4 w-4 shrink-0 rounded border-input text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
              />
              <span className="min-w-0">
                <span className="block truncate text-sm text-foreground">{item.label}</span>
                {item.description && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {item.description}
                  </span>
                )}
              </span>
            </label>
          ))
        )}
      </div>
    </div>
  );
}
