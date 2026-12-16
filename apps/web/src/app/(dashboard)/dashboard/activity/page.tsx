'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Select } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable } from '@/components/ui/loading-state';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableEmptyRow,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Activity, RefreshCw } from 'lucide-react';

interface AuditActor {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
}

interface AuditEntry {
  id: string;
  action: string;
  module: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  createdAt: string;
  userId?: string | null;
  user?: AuditActor | null;
}

/** The API caps the audit feed at 200 rows, so paging happens over that window. */
const PAGE_SIZE_OPTIONS = [25, 50, 100];

function actorName(entry: AuditEntry) {
  if (!entry.user) return 'System';
  const name = `${entry.user.firstName ?? ''} ${entry.user.lastName ?? ''}`.trim();
  return name || entry.user.email || 'System';
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isToday(value?: string | null) {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return date.toDateString() === new Date().toDateString();
}

export default function SchoolActivityPage() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (moduleFilter) params.set('module', moduleFilter);
    const query = params.toString();

    try {
      setError(null);
      const data = await apiFetch(
        `/schools/dashboard/activity${query ? `?${query}` : ''}`,
      );
      if (requestId !== requestRef.current) return;

      const rows: AuditEntry[] = Array.isArray(data) ? data : [];
      setEntries(rows);

      // The module list is only trustworthy while the feed is unfiltered, so
      // refresh it from unfiltered responses and keep the previous list
      // otherwise (otherwise selecting a module would collapse the options).
      if (!moduleFilter && !search.trim()) {
        setModules(
          Array.from(new Set(rows.map((row) => row.module).filter(Boolean))).sort((a, b) =>
            a.localeCompare(b),
          ),
        );
      }
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setEntries([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      if (requestId === requestRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [search, moduleFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = () => {
    setRefreshing(true);
    void load();
  };

  const handleResetFilters = () => {
    setSearch('');
    setModuleFilter('');
    setPage(1);
  };

  const activeFilterCount = (search.trim() ? 1 : 0) + (moduleFilter ? 1 : 0);

  const total = entries.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const visible = useMemo(
    () => entries.slice((safePage - 1) * pageSize, safePage * pageSize),
    [entries, safePage, pageSize],
  );

  const todayCount = useMemo(
    () => entries.filter((entry) => isToday(entry.createdAt)).length,
    [entries],
  );

  const moduleOptions = useMemo(
    () => [
      { value: '', label: 'All modules' },
      ...modules.map((module) => ({ value: module, label: humanizeStatus(module) })),
    ],
    [modules],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Audit trail"
        title="School activity"
        description="Administrative actions recorded for this school. The feed returns the 200 most recent entries."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            isLoading={refreshing}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Refresh
          </Button>
        }
      />

      <FilterBar activeCount={activeFilterCount} onReset={handleResetFilters}>
        <div className="min-w-[16rem] flex-1">
          <SearchField
            value={search}
            onValueChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
            debounceMs={400}
            placeholder="Search action, module, resource or actor…"
            aria-label="Search activity"
          />
        </div>
        <div className="w-full sm:w-56">
          <Select
            label="Module"
            value={moduleFilter}
            onChange={(event) => {
              setModuleFilter(event.target.value);
              setPage(1);
            }}
            options={moduleOptions}
            searchable={moduleOptions.length > 10}
            emptyMessage="No modules recorded yet"
          />
        </div>
      </FilterBar>

      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 gap-4 border-b border-border px-4 py-3 sm:grid-cols-3 sm:px-5">
          <div>
            <dt className="text-overline">Entries loaded</dt>
            <dd className="mt-0.5 text-lg font-semibold text-foreground">
              {total.toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-overline">Recorded today</dt>
            <dd className="mt-0.5 text-lg font-semibold text-foreground">
              {todayCount.toLocaleString()}
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-overline">Modules in view</dt>
            <dd className="mt-0.5 text-lg font-semibold text-foreground">
              {new Set(entries.map((entry) => entry.module).filter(Boolean)).size.toLocaleString()}
            </dd>
          </div>
        </dl>

        {loading ? (
          <div className="p-4 sm:p-5">
            <SkeletonTable rows={8} />
          </div>
        ) : error ? (
          <ErrorState
            title="The activity log could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={handleRefresh} isLoading={refreshing}>
                Try again
              </Button>
            }
          />
        ) : (
          <>
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Action</TableHead>
                    <TableHead>Module</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Resource</TableHead>
                    <TableHead align="right">When</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      <EmptyState
                        icon={<Activity className="h-6 w-6" />}
                        title={
                          activeFilterCount > 0
                            ? 'No activity matches these filters'
                            : 'No recorded activity'
                        }
                        description={
                          activeFilterCount > 0
                            ? 'Clear the search or module filter to see the full audit feed.'
                            : 'Administrative actions in this school are written to the audit log automatically.'
                        }
                        actionButton={
                          activeFilterCount > 0 ? (
                            <Button variant="outline" size="sm" onClick={handleResetFilters}>
                              Reset filters
                            </Button>
                          ) : undefined
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    visible.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="font-medium text-foreground">
                          {humanizeStatus(entry.action)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge
                            status={entry.module}
                            label={humanizeStatus(entry.module)}
                          />
                        </TableCell>
                        <TableCell>{actorName(entry)}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {entry.resourceId ? (
                            <span className="font-mono text-xs">{entry.resourceId}</span>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell align="right" className="text-muted-foreground">
                          {formatDateTime(entry.createdAt)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            <div className="border-t border-border px-4 py-3 sm:px-5">
              <Pagination
                page={safePage}
                pageSize={pageSize}
                total={total}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                isLoading={refreshing}
              />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
