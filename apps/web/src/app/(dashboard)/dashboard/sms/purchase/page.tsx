'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable } from '@/components/ui/loading-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Badge, StatusBadge } from '@/components/ui/badge';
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

interface SmsPackage {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  credits: number;
  price: string | number;
  currency: string;
  isFeatured: boolean;
  displayOrder: number;
}

interface SmsPurchase {
  id: string;
  packageId: string;
  credits: number;
  amount: string | number;
  currency: string;
  status: string;
  purchasedAt: string;
  completedAt?: string | null;
  externalReference?: string | null;
  package?: { id: string; name: string; code: string } | null;
}

function money(value: unknown, currency?: string | null) {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (/^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(safe);
    } catch {
      // Unknown ISO code - fall through to a plain amount.
    }
  }
  return safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatCredits(value: unknown) {
  const credits = Number(value ?? 0);
  return (Number.isFinite(credits) ? credits : 0).toLocaleString();
}

export default function SmsPurchasePage() {
  const [packages, setPackages] = useState<SmsPackage[]>([]);
  const [purchases, setPurchases] = useState<SmsPurchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [lastRequest, setLastRequest] = useState<SmsPurchase | null>(null);

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [cancelTarget, setCancelTarget] = useState<SmsPurchase | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [packageResult, purchaseResult] = await Promise.all([
        apiFetch('/school/sms/packages'),
        apiFetch('/school/sms/purchases'),
      ]);
      setPackages(Array.isArray(packageResult) ? packageResult : []);
      setPurchases(Array.isArray(purchaseResult) ? purchaseResult : []);
    } catch (err) {
      setPackages([]);
      setPurchases([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selectedPackage = useMemo(
    () => packages.find((item) => item.id === selectedPackageId) ?? null,
    [packages, selectedPackageId],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return purchases;
    return purchases.filter((purchase) =>
      [purchase.package?.name, purchase.package?.code, purchase.status, purchase.externalReference]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [purchases, search]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page, pageSize],
  );

  useEffect(() => {
    setPage(1);
  }, [search]);

  async function requestPurchase() {
    if (!selectedPackage || submitting) return;
    setSubmitting(true);
    setRequestError('');
    try {
      const result = await apiFetch('/school/sms/purchase', {
        method: 'POST',
        body: JSON.stringify({ packageId: selectedPackage.id }),
      });
      setLastRequest(result);
      setSelectedPackageId(null);
      showFeedback(
        'SUCCESS',
        `Request for ${formatCredits(result?.credits)} credits submitted. Credits are added only after the platform confirms payment.`,
      );
      await load();
    } catch (err) {
      setRequestError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelPurchase() {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    try {
      await apiFetch(`/school/sms/purchases/${encodeURIComponent(cancelTarget.id)}/cancel`, {
        method: 'POST',
      });
      showFeedback('SUCCESS', 'The pending credit request was cancelled.');
      setCancelTarget(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Messaging"
        title="Purchase SMS credits"
        description="Request an SMS credit package. Credits are added to your balance only after the platform confirms the payment."
        actions={
          <>
            <Link href="/dashboard/sms/balance">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Back to balance
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={load}
              disabled={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
          </>
        }
      />

      {loading ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((index) => (
              <Card key={index} className="p-5">
                <div className="h-4 w-32 animate-pulse rounded-control bg-muted" />
                <div className="mt-3 h-8 w-24 animate-pulse rounded-control bg-muted" />
                <div className="mt-4 h-9 w-full animate-pulse rounded-control bg-muted" />
              </Card>
            ))}
          </div>
          <Card className="p-4 sm:p-6">
            <SkeletonTable rows={5} />
          </Card>
        </>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="SMS packages could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={load}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          {lastRequest && (
            <Alert type="info" title="Request submitted">
              Your request for {formatCredits(lastRequest.credits)} credits is{' '}
              <span className="font-semibold">{lastRequest.status}</span>. No credits have been added
              to your balance - they are added only after the platform confirms the payment.
            </Alert>
          )}

          {requestError && <Alert type="error">{requestError}</Alert>}

          <section className="space-y-3">
            <div>
              <h2 className="text-base font-semibold text-foreground">Available packages</h2>
              <p className="text-sm text-muted-foreground">
                Choose a package, then submit the request. Prices are shown in each package&apos;s
                own currency.
              </p>
            </div>

            {packages.length === 0 ? (
              <Card className="p-4 sm:p-6">
                <EmptyState
                  icon={<Smartphone className="h-6 w-6" />}
                  title="No SMS packages are available"
                  description="No package has been published yet. Contact SchooMA support."
                />
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {packages.map((item) => {
                  const isSelected = item.id === selectedPackageId;
                  return (
                    <Card
                      key={item.id}
                      className={`flex flex-col p-5 ${
                        isSelected ? 'border-primary ring-1 ring-primary/40' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-semibold text-foreground">{item.name}</h3>
                          <p className="text-xs text-muted-foreground">{item.code}</p>
                        </div>
                        {item.isFeatured && <Badge variant="info">Featured</Badge>}
                      </div>

                      {item.description && (
                        <p className="mt-2 text-sm text-muted-foreground">{item.description}</p>
                      )}

                      <p className="mt-4 flex items-baseline gap-2">
                        <span className="text-2xl font-semibold text-foreground">
                          {formatCredits(item.credits)}
                        </span>
                        <span className="text-sm text-muted-foreground">credits</span>
                      </p>
                      <p className="mt-1 text-sm font-medium text-foreground">
                        {money(item.price, item.currency)}
                      </p>

                      <Button
                        className="mt-5"
                        variant={isSelected ? 'secondary' : 'outline'}
                        onClick={() =>
                          setSelectedPackageId((current) => (current === item.id ? null : item.id))
                        }
                        leftIcon={
                          isSelected ? (
                            <CheckCircle2 className="h-4 w-4" />
                          ) : (
                            <CreditCard className="h-4 w-4" />
                          )
                        }
                      >
                        {isSelected ? 'Selected' : 'Select package'}
                      </Button>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>

          {selectedPackage && (
            <Card className="p-4 sm:p-6">
              <h2 className="text-base font-semibold text-foreground">Confirm request</h2>
              <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <dt className="text-overline">Package</dt>
                  <dd className="text-sm text-foreground">{selectedPackage.name}</dd>
                </div>
                <div>
                  <dt className="text-overline">Credits</dt>
                  <dd className="text-sm text-foreground">
                    +{formatCredits(selectedPackage.credits)}
                  </dd>
                </div>
                <div>
                  <dt className="text-overline">Total</dt>
                  <dd className="text-sm font-semibold text-foreground">
                    {money(selectedPackage.price, selectedPackage.currency)}
                  </dd>
                </div>
              </dl>
              <p className="mt-4 text-xs text-muted-foreground">
                Submitting creates a pending request. Credits are added to your balance only after
                the platform confirms the payment - this screen cannot confirm it.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button onClick={requestPurchase} isLoading={submitting}>
                  Submit request
                </Button>
                <Button variant="outline" onClick={() => setSelectedPackageId(null)} disabled={submitting}>
                  Cancel
                </Button>
              </div>
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 py-3 sm:px-5">
              <h2 className="text-base font-semibold text-foreground">Credit requests</h2>
              <p className="text-sm text-muted-foreground">
                Every request for this school, newest first. Pending requests can be cancelled.
              </p>
            </div>

            <div className="p-4 sm:px-5">
              <FilterBar activeCount={search.trim() ? 1 : 0} onReset={() => setSearch('')}>
                <div className="min-w-[220px] flex-1">
                  <SearchField
                    value={search}
                    onValueChange={setSearch}
                    placeholder="Search package, status or reference…"
                    aria-label="Search credit requests"
                  />
                </div>
              </FilterBar>
            </div>

            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Package</TableHead>
                    <TableHead align="right">Credits</TableHead>
                    <TableHead align="right">Value</TableHead>
                    <TableHead>Requested</TableHead>
                    <TableHead>Completed</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={8}>
                      <EmptyState
                        icon={<CreditCard className="h-6 w-6" />}
                        title={
                          purchases.length === 0
                            ? 'No credit requests yet'
                            : 'No requests match this search'
                        }
                        description={
                          purchases.length === 0
                            ? 'Choose a package above to request SMS credits.'
                            : 'Adjust the search to see more requests.'
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((purchase) => (
                      <TableRow key={purchase.id}>
                        <TableCell className="font-medium text-foreground">
                          {purchase.package?.name ?? purchase.packageId}
                          {purchase.package?.code && (
                            <p className="mt-0.5 text-xs font-normal text-muted-foreground">
                              {purchase.package.code}
                            </p>
                          )}
                        </TableCell>
                        <TableCell align="right">{formatCredits(purchase.credits)}</TableCell>
                        <TableCell align="right">
                          {money(purchase.amount, purchase.currency)}
                        </TableCell>
                        <TableCell>{formatDate(purchase.purchasedAt)}</TableCell>
                        <TableCell>{formatDate(purchase.completedAt)}</TableCell>
                        <TableCell>{purchase.externalReference || '-'}</TableCell>
                        <TableCell>
                          <StatusBadge
                            status={purchase.status}
                            label={
                              purchase.status === 'PENDING'
                                ? 'Awaiting payment confirmation'
                                : undefined
                            }
                          />
                        </TableCell>
                        <TableCell align="right">
                          {purchase.status === 'PENDING' ? (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => setCancelTarget(purchase)}
                              leftIcon={<XCircle className="h-3.5 w-3.5" />}
                            >
                              Cancel
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">-</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {filtered.length > 0 && (
              <div className="border-t border-border px-4 py-3 sm:px-5">
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={filtered.length}
                  onPageChange={setPage}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
                />
              </div>
            )}
          </Card>
        </>
      )}

      <ConfirmDialog
        isOpen={Boolean(cancelTarget)}
        onClose={() => (cancelling ? undefined : setCancelTarget(null))}
        onConfirm={cancelPurchase}
        title="Cancel this credit request?"
        description={
          cancelTarget
            ? `The pending request for ${formatCredits(cancelTarget.credits)} credits will be cancelled. You can submit a new request at any time.`
            : undefined
        }
        confirmLabel="Cancel request"
        cancelLabel="Keep request"
        variant="danger"
        isLoading={cancelling}
      />
    </div>
  );
}
