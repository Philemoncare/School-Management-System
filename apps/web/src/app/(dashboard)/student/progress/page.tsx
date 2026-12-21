'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner } from '@/components/ui/loading-state';
import ProgressDashboard, { type ProgressFilterState } from '@/components/progress/progress-dashboard';

function buildQuery(filters: ProgressFilterState) {
  const params = new URLSearchParams();
  if (filters.academicYearId) params.set('academicYearId', filters.academicYearId);
  if (filters.termId) params.set('termId', filters.termId);
  if (filters.subjectId) params.set('subjectId', filters.subjectId);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  const query = params.toString();
  return query ? `?${query}` : '';
}

export default function StudentProgressPage() {
  const { activeSchoolId, loading: authLoading } = useAuth();
  const [filters, setFilters] = useState<ProgressFilterState>({});
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch(`/student/progress${buildQuery(filters)}`);
      setData(result);
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  if (authLoading || (loading && !data)) {
    return (
      <Card className="p-4 sm:p-6">
        <LoadingSpinner label="Loading your academic progress…" />
      </Card>
    );
  }

  if (!activeSchoolId) {
    return (
      <Card className="p-4 sm:p-6">
        <EmptyState
          title="No school selected"
          description="Choose a school from the workspace switcher to see your academic progress."
        />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Card className="p-4 sm:p-6">
        <ErrorState
          title="Could not load your progress"
          description={error}
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Try again
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <ProgressDashboard
      data={data}
      loading={loading}
      error={error}
      onRetry={() => void load()}
      filters={filters}
      onFilterChange={setFilters}
      title="Academic Progress"
      subtitle="Your verified performance trend, subject comparisons, attendance consistency and assignment completion - calculated only from records published by your school."
      developmentHref="/student/development"
      developmentLabel="Development & Feedback"
    />
  );
}
