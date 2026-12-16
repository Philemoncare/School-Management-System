'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';
import { Select } from '@/components/ui/input';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable } from '@/components/ui/loading-state';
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
import { ArrowRight, Monitor, Plus, RefreshCw, Search } from 'lucide-react';

interface Asset {
  id: string;
  name: string;
  assetTag: string;
  serialNumber: string | null;
  condition: string;
  status: string;
  location?: { id: string; name: string } | null;
  staff?: { firstName: string; lastName: string } | null;
  department?: { id: string; name: string } | null;
}

const CONDITION_OPTIONS = [
  { value: 'ALL', label: 'All conditions' },
  { value: 'NEW', label: 'New' },
  { value: 'GOOD', label: 'Good' },
  { value: 'FAIR', label: 'Fair' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'CRITICAL', label: 'Critical' },
  { value: 'UNUSABLE', label: 'Unusable' },
];

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'IN_STORAGE', label: 'In storage' },
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'UNDER_MAINTENANCE', label: 'Under maintenance' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'LOST', label: 'Lost' },
  { value: 'DISPOSED', label: 'Disposed' },
  { value: 'RETIRED', label: 'Retired' },
];

const PAGE_SIZE = 10;

export default function AssetsPage() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [condition, setCondition] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/inventory/assets');
      setAssets(Array.isArray(data) ? (data as Asset[]) : []);
    } catch (err) {
      setAssets([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return assets.filter((asset) => {
      if (condition !== 'ALL' && asset.condition !== condition) return false;
      if (status !== 'ALL' && asset.status !== status) return false;
      if (!needle) return true;
      return (
        asset.name.toLowerCase().includes(needle) ||
        asset.assetTag.toLowerCase().includes(needle) ||
        (asset.serialNumber ?? '').toLowerCase().includes(needle) ||
        (asset.location?.name ?? '').toLowerCase().includes(needle)
      );
    });
  }, [assets, search, condition, status]);

  const paged = useMemo(
    () => visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visible, page],
  );

  useEffect(() => {
    setPage(1);
  }, [search, condition, status]);

  const activeFilters =
    (search ? 1 : 0) + (condition !== 'ALL' ? 1 : 0) + (status !== 'ALL' ? 1 : 0);

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Inventory"
        title="Asset register"
        description="Fixed assets, equipment and property owned by this school."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={load}
              disabled={loading}
              leftIcon={<RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />}
            >
              Refresh
            </Button>
            <Link href="/assets/new">
              <Button size="sm" leftIcon={<Plus size={14} />}>
                Register asset
              </Button>
            </Link>
          </>
        }
      />

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setCondition('ALL');
          setStatus('ALL');
        }}
      >
        <div className="min-w-[220px] flex-1">
          <SearchField
            value={search}
            onValueChange={setSearch}
            placeholder="Search by name, tag, serial or location…"
            aria-label="Search assets"
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            aria-label="Filter by condition"
            value={condition}
            options={CONDITION_OPTIONS}
            onChange={(event) => setCondition(event.target.value)}
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            aria-label="Filter by status"
            value={status}
            options={STATUS_OPTIONS}
            onChange={(event) => setStatus(event.target.value)}
          />
        </div>
      </FilterBar>

      {loading && assets.length === 0 ? (
        <SkeletonTable rows={5} />
      ) : error ? (
        <ErrorState
          title="Asset register unavailable"
          description={error}
          action={
            <Button onClick={load} leftIcon={<RefreshCw size={14} />}>
              Retry
            </Button>
          }
        />
      ) : assets.length === 0 ? (
        <EmptyState
          icon={<Monitor className="h-6 w-6" />}
          title="No assets registered"
          description="Register the school's fixed assets to track custody, maintenance and disposal."
          actionButton={
            <Link href="/assets/new">
              <Button>Register the first asset</Button>
            </Link>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<Search className="h-6 w-6" />}
          title="No assets match these filters"
          description="Change the search text, condition or status filter."
          actionButton={
            <Button
              variant="outline"
              onClick={() => {
                setSearch('');
                setCondition('ALL');
                setStatus('ALL');
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <>
          <Card variant="plain">
            <CardContent className="p-0">
              <TableContainer className="rounded-none border-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Asset</TableHead>
                      <TableHead>Assignment / location</TableHead>
                      <TableHead>Condition</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="right">Details</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paged.length === 0 ? (
                      <TableEmptyRow colSpan={5}>No assets on this page.</TableEmptyRow>
                    ) : (
                      paged.map((asset) => (
                        <TableRow key={asset.id}>
                          <TableCell>
                            <p className="font-medium text-foreground">{asset.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {asset.assetTag}
                              {asset.serialNumber ? ` · ${asset.serialNumber}` : ''}
                            </p>
                          </TableCell>
                          <TableCell>
                            {asset.status === 'ASSIGNED' ? (
                              <div>
                                <p className="text-sm text-foreground">
                                  {asset.staff
                                    ? `${asset.staff.firstName} ${asset.staff.lastName}`
                                    : asset.department?.name ?? 'Unassigned'}
                                </p>
                                {asset.department?.name && asset.staff && (
                                  <p className="text-xs text-muted-foreground">
                                    {asset.department.name}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-sm text-muted-foreground">
                                {asset.location?.name ?? 'Location not recorded'}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={asset.condition} />
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={asset.status} />
                          </TableCell>
                          <TableCell align="right">
                            <Link href={`/assets/${asset.id}`}>
                              <Button variant="ghost" size="xs" rightIcon={<ArrowRight size={12} />}>
                                Open
                              </Button>
                            </Link>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          <Pagination page={page} pageSize={PAGE_SIZE} total={visible.length} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
