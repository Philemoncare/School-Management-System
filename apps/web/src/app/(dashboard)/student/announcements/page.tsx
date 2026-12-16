'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, humanizeStatus, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import { Megaphone, RefreshCw } from 'lucide-react';

interface Announcement {
  id: string;
  title?: string | null;
  content?: string | null;
  priority?: string | null;
  publishAt?: string | null;
  expiresAt?: string | null;
  createdAt?: string | null;
  author?: { firstName?: string | null; lastName?: string | null } | null;
}

const PRIORITY_VARIANTS: Record<string, BadgeVariant> = {
  CRITICAL: 'error',
  HIGH: 'warning',
  NORMAL: 'info',
  LOW: 'neutral',
};

const PAGE_SIZE = 10;
const NOT_PROVIDED = 'Not provided';

function priorityLabel(priority?: string | null) {
  if (!priority) return 'Not set';
  return `${humanizeStatus(priority)} priority`;
}

function priorityVariant(priority?: string | null): BadgeVariant {
  if (!priority) return 'neutral';
  return PRIORITY_VARIANTS[priority] ?? 'neutral';
}

function authorName(author?: Announcement['author']) {
  if (!author) return NOT_PROVIDED;
  const name = [author.firstName, author.lastName].filter(Boolean).join(' ').trim();
  return name || NOT_PROVIDED;
}

function formatDate(value?: string | null) {
  if (!value) return NOT_PROVIDED;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return NOT_PROVIDED;
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export default function StudentAnnouncements() {
  const { activeSchoolId } = useAuth();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setAnnouncements([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/student/announcements');
      setAnnouncements(Array.isArray(data) ? data : []);
    } catch (err) {
      setAnnouncements([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const priorityOptions = useMemo(() => {
    const values = new Set<string>();
    for (const announcement of announcements) {
      if (announcement.priority) values.add(announcement.priority);
    }
    return Array.from(values).sort();
  }, [announcements]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return announcements.filter((announcement) => {
      if (priority && announcement.priority !== priority) return false;
      if (!needle) return true;
      const haystack = [
        announcement.title,
        announcement.content,
        authorName(announcement.author),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [announcements, priority, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const activeFilterCount = (search.trim() ? 1 : 0) + (priority ? 1 : 0);

  function resetFilters() {
    setSearch('');
    setPriority('');
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Communication"
        title="Announcements"
        description="Notices published for you, your class or your section by the school."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            isLoading={loading}
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
        }
      />

      {loading ? (
        <SkeletonTable rows={5} />
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Announcements could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : announcements.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<Megaphone className="h-6 w-6" />}
            title="No announcements yet"
            description="Notices published for you, your class or your section will appear here."
          />
        </Card>
      ) : (
        <>
          <FilterBar activeCount={activeFilterCount} onReset={resetFilters}>
            <div className="sm:w-72">
              <SearchField
                value={search}
                onValueChange={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
                debounceMs={250}
                placeholder="Search notices…"
                aria-label="Search announcements"
              />
            </div>
            <div className="sm:w-56">
              <Select
                label="Priority"
                value={priority}
                onChange={(event) => {
                  setPriority(event.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All priorities' },
                  ...priorityOptions.map((value) => ({ value, label: humanizeStatus(value) })),
                ]}
              />
            </div>
          </FilterBar>

          {filtered.length === 0 ? (
            <Card className="p-4 sm:p-6">
              <EmptyState
                title="No announcements match your search"
                description="Try a different keyword or priority."
                actionButton={
                  <Button variant="outline" size="sm" onClick={resetFilters}>
                    Clear search and filters
                  </Button>
                }
              />
            </Card>
          ) : (
            <>
              <div className="space-y-4">
                {visible.map((announcement) => (
                  <Card key={announcement.id} className="p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h2 className="text-base font-semibold leading-snug text-foreground">
                        {announcement.title || NOT_PROVIDED}
                      </h2>
                      <Badge variant={priorityVariant(announcement.priority)}>
                        {priorityLabel(announcement.priority)}
                      </Badge>
                    </div>

                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
                      {announcement.content || NOT_PROVIDED}
                    </p>

                    <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
                      <span>Posted by {authorName(announcement.author)}</span>
                      <span>
                        Published {formatDate(announcement.publishAt ?? announcement.createdAt)}
                      </span>
                      {announcement.expiresAt && (
                        <span>Expires {formatDate(announcement.expiresAt)}</span>
                      )}
                    </div>
                  </Card>
                ))}
              </div>

              <Pagination
                page={safePage}
                pageSize={pageSize}
                total={filtered.length}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
                pageSizeOptions={[10, 25, 50]}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
