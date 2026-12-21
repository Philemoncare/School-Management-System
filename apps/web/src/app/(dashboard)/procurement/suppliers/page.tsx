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
import { Building2, Plus, RefreshCw, Search } from 'lucide-react';

interface Supplier {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  categories: string[];
  status: string;
}

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'ARCHIVED', label: 'Archived' },
];

const PAGE_SIZE = 10;

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/procurement/suppliers');
      setSuppliers(Array.isArray(data) ? (data as Supplier[]) : []);
    } catch (err) {
      setSuppliers([]);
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
    return suppliers.filter((supplier) => {
      if (status !== 'ALL' && supplier.status !== status) return false;
      if (!needle) return true;
      return (
        supplier.name.toLowerCase().includes(needle) ||
        supplier.code.toLowerCase().includes(needle) ||
        (supplier.email ?? '').toLowerCase().includes(needle) ||
        (supplier.contactName ?? '').toLowerCase().includes(needle)
      );
    });
  }, [suppliers, search, status]);

  const paged = useMemo(
    () => visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visible, page],
  );

  useEffect(() => {
    setPage(1);
  }, [search, status]);

  const filtersActive = Boolean(search) || status !== 'ALL';

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Procurement"
        title="Suppliers"
        description="Vendors and service providers the school buys from."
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
            <Link href="/procurement/suppliers/new">
              <Button size="sm" leftIcon={<Plus size={14} />}>
                Add supplier
              </Button>
            </Link>
          </>
        }
      />

      <FilterBar
        activeCount={filtersActive ? 1 : 0}
        onReset={() => {
          setSearch('');
          setStatus('ALL');
        }}
      >
        <div className="min-w-[240px] flex-1">
          <SearchField
            value={search}
            onValueChange={setSearch}
            placeholder="Search by name, code, contact or email…"
            aria-label="Search suppliers"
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

      {loading && suppliers.length === 0 ? (
        <SkeletonTable rows={5} />
      ) : error ? (
        <ErrorState
          title="Suppliers unavailable"
          description={error}
          action={
            <Button onClick={load} leftIcon={<RefreshCw size={14} />}>
              Retry
            </Button>
          }
        />
      ) : suppliers.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="No suppliers registered"
          description="Add the vendors the school buys from so purchase orders can be raised."
          actionButton={
            <Link href="/procurement/suppliers/new">
              <Button>Add the first supplier</Button>
            </Link>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<Search className="h-6 w-6" />}
          title="No suppliers match these filters"
          description="Change the search text or status filter."
          actionButton={
            <Button
              variant="outline"
              onClick={() => {
                setSearch('');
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
                      <TableHead>Supplier</TableHead>
                      <TableHead>Contact</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Categories</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paged.length === 0 ? (
                      <TableEmptyRow colSpan={6}>No suppliers on this page.</TableEmptyRow>
                    ) : (
                      paged.map((supplier) => (
                        <TableRow key={supplier.id}>
                          <TableCell>
                            <p className="font-medium text-foreground">{supplier.name}</p>
                            <p className="text-xs text-muted-foreground">{supplier.code}</p>
                          </TableCell>
                          <TableCell>{supplier.contactName || '-'}</TableCell>
                          <TableCell>{supplier.email || '-'}</TableCell>
                          <TableCell>{supplier.phone || '-'}</TableCell>
                          <TableCell>
                            {supplier.categories?.length ? supplier.categories.join(', ') : '-'}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={supplier.status} />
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
