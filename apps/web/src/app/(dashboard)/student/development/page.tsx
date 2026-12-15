'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { showFeedback } from '@/components/layout/global-feedback';
import DevelopmentView from '@/components/progress/development-view';
import type { ProgressFilterState } from '@/components/progress/progress-dashboard';
import { ArrowRight } from 'lucide-react';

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
  const { activeSchoolId } = useAuth();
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
    } catch (err: any) {
      setError(err?.message || 'Could not load your development records.');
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
          className="inline-flex items-center gap-1.5 rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-2 text-xs font-bold text-forest-800 transition hover:bg-forest-100"
        >
          View Progress Analytics <ArrowRight size={14} />
        </Link>
      </div>
    </DevelopmentView>
  );
}
