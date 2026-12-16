'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner } from '@/components/ui/loading-state';
import DevelopmentView from '@/components/progress/development-view';
import type { ProgressFilterState } from '@/components/progress/progress-dashboard';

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

export default function StudentDevelopmentPage() {
  const { activeSchoolId, loading: authLoading } = useAuth();
  const [filters, setFilters] = useState<ProgressFilterState>({});
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (showSpinner = true) => {
    if (!activeSchoolId) {
      setLoading(false);
      return;
    }
    if (showSpinner) setLoading(true);
    setError(null);
    try {
      const result = await apiFetch(`/student/development${buildQuery(filters)}`);
      setData(result);
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [activeSchoolId, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createGoal(payload: any) {
    await apiFetch('/student/goals', { method: 'POST', body: JSON.stringify(payload) });
    showFeedback('SUCCESS', 'Personal goal created.');
    await load(false);
  }

  async function updateGoal(goalId: string, payload: any) {
    await apiFetch(`/student/goals/${goalId}`, { method: 'PATCH', body: JSON.stringify(payload) });
    showFeedback('SUCCESS', 'Goal updated.');
    await load(false);
  }

  async function deleteGoal(goalId: string) {
    await apiFetch(`/student/goals/${goalId}`, { method: 'DELETE' });
    showFeedback('SUCCESS', 'Goal deleted.');
    await load(false);
  }

  if (authLoading || (loading && !data)) {
    return (
      <Card className="p-4 sm:p-6">
        <LoadingSpinner label="Loading your development records…" />
      </Card>
    );
  }

  if (!activeSchoolId) {
    return (
      <Card className="p-4 sm:p-6">
        <EmptyState
          title="No school selected"
          description="Choose a school from the workspace switcher to see your development records."
        />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Card className="p-4 sm:p-6">
        <ErrorState
          title="Could not load your development records"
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
    <DevelopmentView
      data={data}
      loading={loading}
      error={error}
      onRetry={() => void load()}
      filters={filters}
      onFilterChange={setFilters}
      title="Development & Engagement"
      subtitle="Track your personal goals with real progress, view upcoming exams, approved teacher feedback, shared learning resources, achievements and school announcements."
      showGoals
      onCreateGoal={createGoal}
      onUpdateGoal={updateGoal}
      onDeleteGoal={deleteGoal}
    >
      <div className="flex justify-end">
        <Link
          href="/student/progress"
          className="inline-flex h-9 items-center gap-2 rounded-control border border-input bg-card px-3 text-sm font-medium text-foreground shadow-surface transition-colors hover:border-warm-400 hover:bg-muted"
        >
          View Progress Analytics
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </DevelopmentView>
  );
}
