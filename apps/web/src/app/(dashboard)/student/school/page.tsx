'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { Building2, Clock, Mail, MapPin, Phone, RefreshCw } from 'lucide-react';

interface SchoolInfo {
  id?: string | null;
  name?: string | null;
  code?: string | null;
  logo?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  timezone?: string | null;
}

const NOT_PROVIDED = 'Not provided';

function valueOrFallback(value?: string | null) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || NOT_PROVIDED;
}

export default function StudentSchoolInfo() {
  const { activeSchoolId } = useAuth();
  const [school, setSchool] = useState<SchoolInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setSchool(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/student/school');
      setSchool(data ?? null);
    } catch (err) {
      setSchool(null);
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
        badge="Learning"
        title="School information"
        description="The official contact details your school has published for students."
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
          <LoadingSpinner label="Loading school details…" />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="School details could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : !school ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<Building2 className="h-6 w-6" />}
            title="School details are unavailable"
            description="No school record was returned for your account."
            actionButton={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : (
        <Card className="p-4 sm:p-6">
          <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center">
            {school.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={school.logo}
                alt={`${valueOrFallback(school.name)} logo`}
                className="h-16 w-16 shrink-0 rounded-surface border border-border object-contain"
              />
            ) : (
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground">
                <Building2 className="h-7 w-7" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-foreground">{valueOrFallback(school.name)}</h2>
              <p className="text-sm text-muted-foreground">School code: {valueOrFallback(school.code)}</p>
            </div>
          </div>

          <dl className="divide-y divide-border">
            <DetailRow icon={<MapPin className="h-4 w-4" aria-hidden="true" />} label="Address" value={valueOrFallback(school.address)} />
            <DetailRow
              icon={<Phone className="h-4 w-4" aria-hidden="true" />}
              label="Phone"
              value={valueOrFallback(school.phone)}
              href={school.phone ? `tel:${school.phone}` : undefined}
            />
            <DetailRow
              icon={<Mail className="h-4 w-4" aria-hidden="true" />}
              label="Email"
              value={valueOrFallback(school.email)}
              href={school.email ? `mailto:${school.email}` : undefined}
            />
            <DetailRow
              icon={<Clock className="h-4 w-4" aria-hidden="true" />}
              label="Time zone"
              value={valueOrFallback(school.timezone)}
            />
          </dl>
        </Card>
      )}
    </div>
  );
}

function DetailRow({
  icon,
  label,
  value,
  href,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  href?: string;
}) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-6">
      <dt className="flex items-center gap-2 text-sm text-muted-foreground sm:w-48 sm:shrink-0">
        {icon}
        {label}
      </dt>
      <dd className="min-w-0 text-sm text-foreground">
        {href ? (
          <a href={href} className="break-words hover:underline">
            {value}
          </a>
        ) : (
          <span className="break-words">{value}</span>
        )}
      </dd>
    </div>
  );
}
