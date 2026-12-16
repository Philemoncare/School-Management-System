'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Input, Select } from '@/components/ui/input';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { SearchField } from '@/components/ui/search-field';
import {
  ArrowUpDown,
  BookOpen,
  Briefcase,
  Bus,
  ChevronRight,
  FileText,
  Filter,
  GraduationCap,
  RotateCcw,
  Save,
  Search,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';

interface SearchResultItem {
  id: string;
  entityType?: string | null;
  title?: string | null;
  subtitle?: string | null;
  status?: string | null;
  module?: string | null;
  route?: string | null;
}

interface SavedSearch {
  id: string;
  name?: string | null;
  query?: string | null;
  filters?: Record<string, unknown> | null;
  entityScope?: string[] | null;
}

interface SearchState {
  query: string;
  entity: string;
  status: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
}

const SEARCHABLE_ENTITIES = [
  { value: 'STUDENT', label: 'Students', icon: Users },
  { value: 'TEACHER', label: 'Teachers', icon: GraduationCap },
  { value: 'STAFF', label: 'Staff', icon: Briefcase },
  { value: 'ADMISSION_APPLICATION', label: 'Admissions', icon: UserCheck },
  { value: 'INVOICE', label: 'Invoices', icon: FileText },
  { value: 'PAYMENT', label: 'Payments', icon: Wallet },
  { value: 'LIBRARY_BOOK', label: 'Library books', icon: BookOpen },
  { value: 'TRANSPORT_ROUTE', label: 'Transport routes', icon: Bus },
];

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'PENDING', label: 'Pending' },
];

const SORT_OPTIONS = [
  { value: 'updatedAt', label: 'Last updated' },
  { value: 'title', label: 'Alphabetical' },
  { value: 'createdAt', label: 'Date created' },
];

const RESULT_LIMIT = 100;

const INITIAL_STATE: SearchState = {
  query: '',
  entity: 'STUDENT',
  status: '',
  sortBy: 'updatedAt',
  sortOrder: 'desc',
};

function entityIcon(entityType?: string | null) {
  const match = SEARCHABLE_ENTITIES.find((entity) => entity.value === entityType);
  const Icon = match?.icon ?? FileText;
  return <Icon className="h-5 w-5" aria-hidden="true" />;
}

export default function AdvancedSearchPage() {
  const [search, setSearch] = useState<SearchState>(INITIAL_STATE);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const loadSavedSearches = useCallback(async () => {
    try {
      const data = await apiFetch('/search/saved');
      setSavedSearches(Array.isArray(data) ? data : []);
    } catch {
      setSavedSearches([]);
    }
  }, []);

  useEffect(() => {
    void loadSavedSearches();
  }, [loadSavedSearches]);

  const performSearch = useCallback(async (overrides?: Partial<SearchState>) => {
    const active = { ...search, ...overrides };

    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        entity: active.entity,
        filters: JSON.stringify(active.status ? { status: active.status } : {}),
        sortBy: active.sortBy,
        sortOrder: active.sortOrder,
      });
      if (active.query.trim()) params.set('q', active.query.trim());

      const data = await apiFetch(`/search/advanced?${params.toString()}`);
      setResults(Array.isArray(data) ? data : []);
    } catch (err) {
      setResults([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void performSearch({ entity: search.entity, status: search.status, sortBy: search.sortBy, sortOrder: search.sortOrder });
    // Control changes re-run the search; the query text only runs on submit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.entity, search.status, search.sortBy, search.sortOrder]);

  const applySavedSearch = (saved: SavedSearch) => {
    const next: SearchState = {
      query: saved.query ?? '',
      entity: saved.entityScope?.[0] ?? search.entity,
      status: typeof saved.filters?.status === 'string' ? saved.filters.status : '',
      sortBy: search.sortBy,
      sortOrder: search.sortOrder,
    };
    setSearch(next);
    void performSearch(next);
  };

  const resetSearch = () => {
    setSearch(INITIAL_STATE);
    void performSearch(INITIAL_STATE);
  };

  const openSaveDialog = () => {
    setSaveName('');
    setSaveError('');
    setSaveOpen(true);
  };

  const handleSaveSearch = async () => {
    const name = saveName.trim();
    if (!name) {
      setSaveError('Enter a name for this search.');
      return;
    }

    setIsSaving(true);
    setSaveError('');
    try {
      await apiFetch('/search/saved', {
        method: 'POST',
        body: JSON.stringify({
          name,
          query: search.query.trim(),
          filters: search.status ? { status: search.status } : {},
          entityScope: [search.entity],
        }),
      });
      showFeedback('SUCCESS', 'Search saved.');
      setSaveOpen(false);
      await loadSavedSearches();
    } catch (err) {
      setSaveError(ApiError.getStandardErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  const activeEntity = SEARCHABLE_ENTITIES.find((entity) => entity.value === search.entity);
  const activeFilterCount = search.status ? 1 : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Discovery"
        title="Advanced search"
        description="Search a single school module at a time, with status and sorting controls."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={openSaveDialog} leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}>
              Save search
            </Button>
            <Button variant="ghost" size="sm" onClick={resetSearch} leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}>
              Reset
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        <div className="space-y-4 lg:col-span-1">
          <Card className="p-4 sm:p-6">
            <h2 className="flex items-center gap-2 text-overline">
              <Filter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              Record type
            </h2>
            <div className="mt-3 space-y-1">
              {SEARCHABLE_ENTITIES.map((entity) => {
                const Icon = entity.icon;
                const active = search.entity === entity.value;
                return (
                  <button
                    key={entity.value}
                    type="button"
                    onClick={() => setSearch((previous) => ({ ...previous, entity: entity.value }))}
                    aria-pressed={active}
                    className={`flex w-full items-center gap-3 rounded-control px-3 py-2 text-left text-sm transition-colors ${
                      active
                        ? 'bg-accent font-semibold text-accent-foreground'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {entity.label}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card className="p-4 sm:p-6">
            <h2 className="flex items-center gap-2 text-overline">
              <Filter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              Filters
            </h2>
            <div className="mt-3 space-y-4">
              <Select
                label="Status"
                value={search.status}
                onChange={(event) => setSearch((previous) => ({ ...previous, status: event.target.value }))}
                options={STATUS_OPTIONS}
              />
              {activeFilterCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSearch((previous) => ({ ...previous, status: '' }))}
                >
                  Clear status filter
                </Button>
              )}
            </div>
          </Card>

          <Card className="p-4 sm:p-6">
            <h2 className="flex items-center gap-2 text-overline">
              <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              Sorting
            </h2>
            <div className="mt-3 space-y-4">
              <Select
                label="Sort by"
                value={search.sortBy}
                onChange={(event) => setSearch((previous) => ({ ...previous, sortBy: event.target.value }))}
                options={SORT_OPTIONS}
              />
              <div className="flex gap-2" role="group" aria-label="Sort direction">
                <Button
                  variant={search.sortOrder === 'asc' ? 'secondary' : 'outline'}
                  size="sm"
                  className="flex-1"
                  onClick={() => setSearch((previous) => ({ ...previous, sortOrder: 'asc' }))}
                >
                  Ascending
                </Button>
                <Button
                  variant={search.sortOrder === 'desc' ? 'secondary' : 'outline'}
                  size="sm"
                  className="flex-1"
                  onClick={() => setSearch((previous) => ({ ...previous, sortOrder: 'desc' }))}
                >
                  Descending
                </Button>
              </div>
            </div>
          </Card>

          <Card className="p-4 sm:p-6">
            <h2 className="flex items-center gap-2 text-overline">
              <Save className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              Saved searches
            </h2>
            {savedSearches.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Save a search to reuse its record type, query and status filter.
              </p>
            ) : (
              <ul className="mt-3 space-y-1">
                {savedSearches.map((saved) => (
                  <li key={saved.id}>
                    <button
                      type="button"
                      onClick={() => applySavedSearch(saved)}
                      className="w-full rounded-control px-3 py-2 text-left transition-colors hover:bg-muted"
                    >
                      <span className="block truncate text-sm font-medium text-foreground">{saved.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {SEARCHABLE_ENTITIES.find((entity) => entity.value === saved.entityScope?.[0])?.label ?? 'All records'}
                        {saved.query ? ` · “${saved.query}”` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-3">
          <Card className="p-4 sm:p-6">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void performSearch();
              }}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <label htmlFor="advanced-search-query" className="mb-1.5 block text-sm font-medium text-foreground">
                  Search {activeEntity?.label.toLowerCase() ?? 'records'}
                </label>
                <SearchField
                  id="advanced-search-query"
                  value={search.query}
                  onValueChange={(value) => setSearch((previous) => ({ ...previous, query: value }))}
                  placeholder={`Search ${activeEntity?.label.toLowerCase() ?? 'records'}…`}
                />
              </div>
              <Button type="submit" isLoading={loading} leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}>
                Search
              </Button>
            </form>
          </Card>

          {loading ? (
            <Card className="p-4 sm:p-6">
              <LoadingSpinner label="Searching school records…" />
            </Card>
          ) : error ? (
            <Card className="p-4 sm:p-6">
              <ErrorState
                title="Search could not be completed"
                description={error}
                action={
                  <Button variant="outline" size="sm" onClick={() => void performSearch()}>
                    Try again
                  </Button>
                }
              />
            </Card>
          ) : results.length === 0 ? (
            <Card className="p-4 sm:p-6">
              <EmptyState
                icon={<Search className="h-6 w-6" />}
                title="No matching records"
                description="No records of this type match the current query and filters. Try a different record type, a shorter query or a cleared status filter."
              />
            </Card>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {results.length} {results.length === 1 ? 'result' : 'results'}
                {results.length >= RESULT_LIMIT
                  ? ` · showing the first ${RESULT_LIMIT} matches, narrow the query to see the rest`
                  : ''}
              </p>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {results.map((item) => {
                  const route = item.route && item.route !== '#' ? item.route : null;
                  const body = (
                    <>
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground">
                        {entityIcon(item.entityType)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="mb-1 flex flex-wrap items-center gap-2">
                          {item.module && <Badge variant="outline">{item.module}</Badge>}
                          {item.status && <StatusBadge status={item.status} />}
                        </span>
                        <span className="block truncate text-sm font-semibold text-foreground">
                          {item.title || 'Untitled record'}
                        </span>
                        {item.subtitle && (
                          <span className="mt-0.5 block truncate text-sm text-muted-foreground">{item.subtitle}</span>
                        )}
                      </span>
                      {route && (
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      )}
                    </>
                  );

                  return route ? (
                    <Link
                      key={`${item.entityType ?? 'record'}-${item.id}`}
                      href={route}
                      className="flex items-start gap-3 rounded-surface border border-border bg-card p-4 transition-colors hover:bg-muted"
                    >
                      {body}
                    </Link>
                  ) : (
                    <div
                      key={`${item.entityType ?? 'record'}-${item.id}`}
                      className="flex items-start gap-3 rounded-surface border border-border bg-card p-4"
                    >
                      {body}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      <Modal
        isOpen={saveOpen}
        onClose={() => setSaveOpen(false)}
        title="Save this search"
        description="Saved searches keep the record type, query and status filter."
        size="sm"
        footerActions={
          <>
            <Button variant="ghost" size="sm" onClick={() => setSaveOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void handleSaveSearch()} isLoading={isSaving}>
              Save search
            </Button>
          </>
        }
      >
        <Input
          label="Search name"
          value={saveName}
          onChange={(event) => setSaveName(event.target.value)}
          placeholder="e.g. Active JHS students"
          error={saveError || undefined}
          autoFocus
        />
      </Modal>
    </div>
  );
}
