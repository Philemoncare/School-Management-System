'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CreditCard, MessageSquare, RefreshCw, Smartphone, Wallet } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable } from '@/components/ui/loading-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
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

interface SmsBalance {
  schoolId: string;
  schoolName: string;
  schoolCode: string;
  status: string;
  currency: string;
  smsCreditBalance: number;
}

interface SmsUsage {
  total: number;
  accepted: number;
  delivered: number;
  failed: number;
  pending: number;
  creditsUsed: number;
}

interface SmsTransaction {
  id: string;
  type: string;
  amount: number | string;
  credits: number;
  currency: string;
  description: string;
  createdAt: string;
  reference?: string | null;
}

/**
 * The API exposes no low-balance threshold, so the warning below this many
 * credits is a display policy for this screen only.
 */
const LOW_BALANCE_THRESHOLD = 10;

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

export default function SmsBalancePage() {
  const [balance, setBalance] = useState<SmsBalance | null>(null);
  const [usage, setUsage] = useState<SmsUsage | null>(null);
  const [transactions, setTransactions] = useState<SmsTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [balanceResult, transactionResult, usageResult] = await Promise.all([
        apiFetch('/school/sms/balance'),
        apiFetch('/school/sms/transactions'),
        apiFetch('/school/sms/usage').catch(() => null),
      ]);
      setBalance(balanceResult ?? null);
      setTransactions(Array.isArray(transactionResult) ? transactionResult : []);
      setUsage(usageResult ?? null);
    } catch (err) {
      setBalance(null);
      setTransactions([]);
      setUsage(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return transactions;
    return transactions.filter((transaction) =>
      [transaction.description, transaction.reference, transaction.type]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [transactions, search]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page, pageSize],
  );

  useEffect(() => {
    setPage(1);
  }, [search]);

  const credits = Number(balance?.smsCreditBalance ?? 0);
  const isLow = Number.isFinite(credits) && credits < LOW_BALANCE_THRESHOLD;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Messaging"
        title="SMS credit balance"
        description="Your school's SMS credit balance, credit usage and the credits that have been granted to you."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={load}
              disabled={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Link href="/dashboard/sms/purchase">
              <Button size="sm" leftIcon={<CreditCard className="h-4 w-4" />}>
                Purchase credits
              </Button>
            </Link>
          </>
        }
      />

      {loading ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <Card key={index} className="p-4">
                <div className="h-3 w-24 animate-pulse rounded-control bg-muted" />
                <div className="mt-3 h-7 w-28 animate-pulse rounded-control bg-muted" />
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
            title="The SMS credit balance could not be loaded"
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-4">
              <p className="text-overline">Current balance</p>
              <p className="mt-1 flex items-baseline gap-2 text-2xl font-semibold text-foreground">
                {formatCredits(credits)}
                <span className="text-sm font-normal text-muted-foreground">credits</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {isLow ? 'Below the low-balance threshold' : 'Balance is healthy'}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Credits used</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {formatCredits(usage?.creditsUsed)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {usage ? `${formatCredits(usage.total)} SMS message(s) recorded` : 'Usage unavailable'}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Delivered</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {formatCredits(usage?.delivered)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {usage ? `${formatCredits(usage.failed)} failed · ${formatCredits(usage.pending)} pending` : '-'}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">School</p>
              <p className="mt-1 truncate text-base font-semibold text-foreground">
                {balance?.schoolName ?? '-'}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <StatusBadge status={balance?.status} />
                {balance?.schoolCode && (
                  <span className="text-xs text-muted-foreground">{balance.schoolCode}</span>
                )}
              </div>
            </Card>
          </div>

          {isLow && (
            <Alert type="warning" title="Low SMS credit balance">
              Your balance is below {LOW_BALANCE_THRESHOLD} credits. Request more credits so messaging
              is not interrupted. Credits are added only after the platform confirms the payment.
            </Alert>
          )}

          <Card className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                  Credit grants
                </h2>
                <p className="text-sm text-muted-foreground">
                  The most recent confirmed credit purchases for this school.
                </p>
              </div>
              <Link href="/dashboard/sms/purchase">
                <Button variant="ghost" size="sm" leftIcon={<MessageSquare className="h-4 w-4" />}>
                  See all requests
                </Button>
              </Link>
            </div>

            <div className="p-4 sm:px-5">
              <FilterBar
                activeCount={search.trim() ? 1 : 0}
                onReset={() => setSearch('')}
              >
                <div className="min-w-[220px] flex-1">
                  <SearchField
                    value={search}
                    onValueChange={setSearch}
                    placeholder="Search description or reference…"
                    aria-label="Search credit grants"
                  />
                </div>
              </FilterBar>
            </div>

            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead align="right">Credits</TableHead>
                    <TableHead align="right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      <EmptyState
                        icon={<Smartphone className="h-6 w-6" />}
                        title={
                          transactions.length === 0
                            ? 'No credit grants yet'
                            : 'No grants match this search'
                        }
                        description={
                          transactions.length === 0
                            ? 'Credits appear here once a purchase request has been confirmed by the platform.'
                            : 'Adjust the search to see more grants.'
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((transaction) => (
                      <TableRow key={transaction.id}>
                        <TableCell>{formatDate(transaction.createdAt)}</TableCell>
                        <TableCell className="font-medium text-foreground">
                          {transaction.description}
                        </TableCell>
                        <TableCell>{transaction.reference || '-'}</TableCell>
                        <TableCell>
                          <StatusBadge status={transaction.type} />
                        </TableCell>
                        <TableCell align="right" className="font-medium text-foreground">
                          +{formatCredits(transaction.credits)}
                        </TableCell>
                        <TableCell align="right">
                          {money(transaction.amount, transaction.currency)}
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

          <p className="text-xs text-muted-foreground">
            {humanizeStatus(balance?.status)} school · amounts shown in{' '}
            {balance?.currency ?? 'the school currency'}.
          </p>
        </>
      )}
    </div>
  );
}
