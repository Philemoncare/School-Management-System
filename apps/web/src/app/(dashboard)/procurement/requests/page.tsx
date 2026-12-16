'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { showFeedback } from '@/components/layout/global-feedback';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import { FilterBar } from '@/components/ui/filter-bar';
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
import { ClipboardList, RefreshCw, Search } from 'lucide-react';

interface RequestItem {
  id: string;
  description: string;
  quantity: number;
  estimatedUnitPrice: string | number | null;
}

interface PurchaseRequest {
  id: string;
  requestNumber: string;
  reason: string | null;
  priority: string;
  status: string;
  createdAt: string;
  requester?: { firstName: string; lastName: string } | null;
  items: RequestItem[];
}

/** Mirrors ProcurementService.REQUEST_TRANSITIONS so the UI only offers real moves. */
const TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['ORDERED', 'CANCELLED'],
  REJECTED: ['UNDER_REVIEW'],
  ORDERED: ['PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED'],
  PARTIALLY_FULFILLED: ['FULFILLED'],
  FULFILLED: [],
  CANCELLED: [],
};

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All statuses' },
  ...Object.keys(TRANSITIONS).map((status) => ({ value: status, label: humanizeStatus(status) })),
];

const PAGE_SIZE = 10;

export default function PurchaseRequestsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canDecide = roles.some((role) => ['SCHOOL_ADMIN', 'PROCUREMENT_OFFICER'].includes(role));

  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<PurchaseRequest | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/procurement/requests');
      setRequests(Array.isArray(data) ? (data as PurchaseRequest[]) : []);
    } catch (err) {
      setRequests([]);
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
    return requests.filter((request) => {
      if (status !== 'ALL' && request.status !== status) return false;
      if (!needle) return true;
      const requester = `${request.requester?.firstName ?? ''} ${request.requester?.lastName ?? ''}`;
      return (
        request.requestNumber.toLowerCase().includes(needle) ||
        (request.reason ?? '').toLowerCase().includes(needle) ||
        requester.toLowerCase().includes(needle) ||
        request.items.some((item) => item.description.toLowerCase().includes(needle))
      );
    });
  }, [requests, search, status]);

  const paged = useMemo(
    () => visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visible, page],
  );

  useEffect(() => {
    setPage(1);
  }, [search, status]);

  async function changeStatus(request: PurchaseRequest, nextStatus: string) {
    setUpdating(nextStatus);
    try {
      const updated = await apiFetch(`/procurement/requests/${request.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      showFeedback('SUCCESS', `Request ${request.requestNumber} marked ${humanizeStatus(nextStatus)}.`);
      setRequests((current) =>
        current.map((entry) => (entry.id === request.id ? { ...entry, ...(updated as object) } : entry)),
      );
      setSelected((current) =>
        current && current.id === request.id ? { ...current, ...(updated as object) } : current,
      );
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setUpdating(null);
    }
  }

  const filtersActive = Boolean(search) || status !== 'ALL';

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Procurement"
        title="Purchase requests"
        description="Internal requisitions for goods and services, and the decisions taken on them."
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
            <Link href="/procurement/requests/new">
              <Button size="sm" leftIcon={<ClipboardList size={14} />}>
                New request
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
            placeholder="Search by number, requester, reason or item…"
            aria-label="Search purchase requests"
          />
        </div>
        <div className="w-full sm:w-56">
          <Select
            aria-label="Filter by status"
            value={status}
            options={STATUS_OPTIONS}
            onChange={(event) => setStatus(event.target.value)}
          />
        </div>
      </FilterBar>

      {loading && requests.length === 0 ? (
        <SkeletonTable rows={5} />
      ) : error ? (
        <ErrorState
          title="Purchase requests unavailable"
          description={error}
          action={
            <Button onClick={load} leftIcon={<RefreshCw size={14} />}>
              Retry
            </Button>
          }
        />
      ) : requests.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No purchase requests yet"
          description="Raise a request for the goods or services your department needs."
          actionButton={
            <Link href="/procurement/requests/new">
              <Button>Create the first request</Button>
            </Link>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<Search className="h-6 w-6" />}
          title="No requests match these filters"
          description="Change the search text or status filter to see other requests."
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
                      <TableHead>Request</TableHead>
                      <TableHead>Requester</TableHead>
                      <TableHead>Priority</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="right">Items</TableHead>
                      <TableHead align="right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paged.map((request) => (
                      <TableRow key={request.id}>
                        <TableCell>
                          <p className="font-medium text-foreground">{request.requestNumber}</p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(request.createdAt).toLocaleDateString()}
                            {request.reason ? ` · ${request.reason}` : ''}
                          </p>
                        </TableCell>
                        <TableCell>
                          {request.requester
                            ? `${request.requester.firstName} ${request.requester.lastName}`
                            : '—'}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={request.priority} />
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={request.status} />
                        </TableCell>
                        <TableCell align="right">{request.items.length}</TableCell>
                        <TableCell align="right">
                          <Button variant="outline" size="xs" onClick={() => setSelected(request)}>
                            Review
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={visible.length}
            onPageChange={setPage}
          />
        </>
      )}

      {selected && (
        <Modal
          isOpen
          onClose={() => setSelected(null)}
          title={`Request ${selected.requestNumber}`}
          description={selected.reason ?? undefined}
          size="lg"
          footerActions={
            <Button variant="outline" onClick={() => setSelected(null)}>
              Close
            </Button>
          }
        >
          <div className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Requester
                </dt>
                <dd className="mt-0.5 text-sm text-foreground">
                  {selected.requester
                    ? `${selected.requester.firstName} ${selected.requester.lastName}`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Priority
                </dt>
                <dd className="mt-0.5">
                  <StatusBadge status={selected.priority} />
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Status
                </dt>
                <dd className="mt-0.5">
                  <StatusBadge status={selected.status} />
                </dd>
              </div>
            </dl>

            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead align="right">Quantity</TableHead>
                    <TableHead align="right">Estimated unit price</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selected.items.length === 0 ? (
                    <TableEmptyRow colSpan={3}>No items were recorded on this request.</TableEmptyRow>
                  ) : (
                    selected.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>{item.description}</TableCell>
                        <TableCell align="right">{item.quantity}</TableCell>
                        <TableCell align="right">
                          {item.estimatedUnitPrice === null || item.estimatedUnitPrice === undefined
                            ? '—'
                            : Number(item.estimatedUnitPrice).toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {canDecide ? (
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Available decisions
                </p>
                {(TRANSITIONS[selected.status] ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    This request has reached a final state and can no longer be changed.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {(TRANSITIONS[selected.status] ?? []).map((next) => (
                      <Button
                        key={next}
                        size="sm"
                        variant={next === 'REJECTED' || next === 'CANCELLED' ? 'danger' : 'primary'}
                        isLoading={updating === next}
                        disabled={updating !== null}
                        onClick={() => changeStatus(selected, next)}
                      >
                        {humanizeStatus(next)}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Only a procurement officer or school administrator can decide on this request.
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
