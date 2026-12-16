'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { Bus, MapPin, RefreshCw } from 'lucide-react';

interface StopRef {
  name?: string | null;
}

interface VehicleRef {
  registrationNumber?: string | null;
  make?: string | null;
  model?: string | null;
  type?: string | null;
  seatingCapacity?: number | null;
}

interface TransportAssignment {
  id: string;
  effectiveDate?: string | null;
  endDate?: string | null;
  status?: string | null;
  feeAmount?: string | number | null;
  route?: { name?: string | null; code?: string | null } | null;
  pickupStop?: StopRef | null;
  dropoffStop?: StopRef | null;
  Vehicle?: VehicleRef | null;
}

const NOT_PROVIDED = 'Not provided';
const NOT_ASSIGNED = 'Not assigned';

function valueOrFallback(value?: string | null, fallback = NOT_PROVIDED) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || fallback;
}

function formatDate(value?: string | null) {
  if (!value) return NOT_PROVIDED;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return NOT_PROVIDED;
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

function feeLabel(feeAmount?: string | number | null, currency?: string | null) {
  if (feeAmount === null || feeAmount === undefined || feeAmount === '') return 'Not set';
  const amount = Number(feeAmount);
  if (!Number.isFinite(amount)) return 'Not set';
  const code = currency?.trim().toUpperCase();
  if (code && /^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(amount);
    } catch {
      // Unknown currency code: fall back to a plain amount.
    }
  }
  return amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function vehicleDescription(vehicle?: VehicleRef | null) {
  if (!vehicle) return NOT_ASSIGNED;
  const parts = [vehicle.make, vehicle.model].filter(Boolean).join(' ').trim();
  return parts || valueOrFallback(vehicle.registrationNumber);
}

export default function StudentTransport() {
  const { activeSchoolId } = useAuth();
  const [assignments, setAssignments] = useState<TransportAssignment[]>([]);
  const [currency, setCurrency] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setAssignments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [data, school] = await Promise.all([
        apiFetch('/student/transport'),
        apiFetch('/student/school').catch(() => null),
      ]);
      setAssignments(Array.isArray(data) ? data : []);
      setCurrency(typeof school?.currency === 'string' ? school.currency : null);
    } catch (err) {
      setAssignments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Campus life"
        title="Transport"
        description="The bus route, stops and vehicle assigned to you."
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
        <Card className="p-4 sm:p-6">
          <LoadingSpinner label="Loading your transport assignment…" />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Transport details could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : assignments.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<Bus className="h-6 w-6" />}
            title="No transport assignment"
            description="You do not have an active bus route assigned to your student record. Your school office can arrange one."
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {assignments.map((assignment) => {
            const vehicle = assignment.Vehicle;
            return (
              <Card key={assignment.id} className="p-4 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground">
                      <Bus className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-lg font-semibold text-foreground">
                        {valueOrFallback(assignment.route?.name)}
                      </h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        {assignment.route?.code && (
                          <Badge variant="outline">{assignment.route.code}</Badge>
                        )}
                        {assignment.status && <StatusBadge status={assignment.status} />}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-surface border border-border p-3">
                    <p className="flex items-center gap-2 text-overline">
                      <MapPin className="h-3.5 w-3.5 text-success-600" aria-hidden="true" />
                      Pickup stop
                    </p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {valueOrFallback(assignment.pickupStop?.name, NOT_ASSIGNED)}
                    </p>
                  </div>
                  <div className="rounded-surface border border-border p-3">
                    <p className="flex items-center gap-2 text-overline">
                      <MapPin className="h-3.5 w-3.5 text-danger-600" aria-hidden="true" />
                      Drop-off stop
                    </p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {valueOrFallback(assignment.dropoffStop?.name, NOT_ASSIGNED)}
                    </p>
                  </div>
                </div>

                <dl className="mt-4 divide-y divide-border">
                  <DetailRow
                    label="Vehicle"
                    value={vehicle ? vehicleDescription(vehicle) : NOT_ASSIGNED}
                  />
                  <DetailRow
                    label="Registration number"
                    value={vehicle ? valueOrFallback(vehicle.registrationNumber) : NOT_ASSIGNED}
                  />
                  <DetailRow label="Vehicle type" value={vehicle ? valueOrFallback(vehicle.type) : NOT_ASSIGNED} />
                  <DetailRow
                    label="Seating capacity"
                    value={
                      vehicle && vehicle.seatingCapacity !== null && vehicle.seatingCapacity !== undefined
                        ? String(vehicle.seatingCapacity)
                        : NOT_ASSIGNED
                    }
                  />
                  <DetailRow label="Effective from" value={formatDate(assignment.effectiveDate)} />
                  <DetailRow label="Effective until" value={formatDate(assignment.endDate)} />
                  <DetailRow label="Transport fee" value={feeLabel(assignment.feeAmount, currency)} />
                </dl>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-6">
      <dt className="text-sm text-muted-foreground sm:w-48 sm:shrink-0">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-foreground">{value}</dd>
    </div>
  );
}
