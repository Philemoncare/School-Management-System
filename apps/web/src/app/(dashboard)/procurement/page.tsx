'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';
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
import {
  ArrowRight,
  ClipboardList,
  FileText,
  RefreshCw,
  ShoppingCart,
  Truck,
  Users,
} from 'lucide-react';

interface PurchaseOrder {
  id: string;
  poNumber: string;
  status: string;
  totalAmount: string | number | null;
  currency?: string | null;
  createdAt: string;
  supplier?: { id: string; name: string } | null;
}

interface Dashboard {
  pendingRequests: number;
  pendingOrders: number;
  suppliersCount: number;
  recentOrders: PurchaseOrder[];
}

function money(value: string | number | null | undefined, currency?: string | null) {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = currency?.trim().toUpperCase();
  if (code && /^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(safe);
    } catch {
      /* fall through to the plain number */
    }
  }
  return safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function ProcurementDashboard() {
  const [stats, setStats] = useState<Dashboard | null>(null);
  const [schoolCurrency, setSchoolCurrency] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dashboard, school] = await Promise.all([
        apiFetch('/procurement/dashboard'),
        apiFetch('/schools/me').catch(() => null),
      ]);
      setStats(dashboard as Dashboard);
      setSchoolCurrency((school as any)?.currency ?? null);
    } catch (err) {
      setStats(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Operations"
        title="Procurement"
        description="Purchase requests, supplier records and goods receiving for this school."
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
            <Link href="/procurement/receipts/new">
              <Button variant="outline" size="sm" leftIcon={<Truck size={14} />}>
                Receive goods
              </Button>
            </Link>
            <Link href="/procurement/requests/new">
              <Button size="sm" leftIcon={<ClipboardList size={14} />}>
                New request
              </Button>
            </Link>
          </>
        }
      />

      {loading && !stats ? (
        <SkeletonTable rows={4} />
      ) : error ? (
        <ErrorState
          title="Procurement summary unavailable"
          description={error}
          action={
            <Button onClick={load} leftIcon={<RefreshCw size={14} />}>
              Retry
            </Button>
          }
        />
      ) : !stats ? (
        <EmptyState
          title="No procurement data"
          description="The procurement summary could not be loaded for this school."
          actionButton={<Button onClick={load}>Retry</Button>}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatTile
              label="Requests under review"
              value={stats.pendingRequests}
              icon={<FileText size={16} />}
              href="/procurement/requests"
            />
            <StatTile
              label="Approved purchase orders"
              value={stats.pendingOrders}
              icon={<ShoppingCart size={16} />}
            />
            <StatTile
              label="Registered suppliers"
              value={stats.suppliersCount}
              icon={<Users size={16} />}
              href="/procurement/suppliers"
            />
          </div>

          <Card variant="plain">
            <CardHeader>
              <CardTitle>Recent purchase orders</CardTitle>
              <CardDescription>
                The five most recent orders raised for this school.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <TableContainer className="rounded-none border-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Order</TableHead>
                      <TableHead>Supplier</TableHead>
                      <TableHead align="right">Total</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="right">Raised</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.recentOrders.length === 0 ? (
                      <TableEmptyRow colSpan={5}>
                        <EmptyState
                          title="No purchase orders yet"
                          description="Purchase orders appear here once they are raised against an approved request."
                        />
                      </TableEmptyRow>
                    ) : (
                      stats.recentOrders.map((order) => (
                        <TableRow key={order.id}>
                          <TableCell className="font-medium">{order.poNumber}</TableCell>
                          <TableCell>{order.supplier?.name ?? '—'}</TableCell>
                          <TableCell align="right" className="font-medium">
                            {money(order.totalAmount, order.currency ?? schoolCurrency)}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={order.status} />
                          </TableCell>
                          <TableCell align="right" className="text-muted-foreground">
                            {new Date(order.createdAt).toLocaleDateString()}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Link href="/procurement/requests">
              <Card hoverable className="h-full p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Purchase requests</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Review, approve or reject internal requisitions.
                    </p>
                  </div>
                  <ArrowRight size={16} className="mt-1 shrink-0 text-muted-foreground" />
                </div>
              </Card>
            </Link>
            <Link href="/procurement/suppliers">
              <Card hoverable className="h-full p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Supplier registry</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Vendors and service providers the school buys from.
                    </p>
                  </div>
                  <ArrowRight size={16} className="mt-1 shrink-0 text-muted-foreground" />
                </div>
              </Card>
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  icon,
  href,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  href?: string;
}) {
  const content = (
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-2 text-2xl font-semibold text-foreground">{value}</p>
      </div>
      <span className="flex h-9 w-9 items-center justify-center rounded-surface bg-muted text-muted-foreground">
        {icon}
      </span>
    </div>
  );

  if (href) {
    return (
      <Link href={href}>
        <Card hoverable className="h-full p-5">
          {content}
        </Card>
      </Link>
    );
  }

  return <Card className="h-full p-5">{content}</Card>;
}
