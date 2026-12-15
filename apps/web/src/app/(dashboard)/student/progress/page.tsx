'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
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
  const { activeSchoolId } = useAuth();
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
    } catch (err: any) {
      setError(err?.message || 'Could not load your progress analytics.');
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ProgressDashboard
      data={data}
      loading={loading}
      error={error}
      onRetry={() => void load()}
      filters={filters}
      onFilterChange={setFilters}
      title="Academic Progress"
      subtitle="Your verified performance trend, subject comparisons, attendance consistency and assignment completion — calculated only from records published by your school."
      developmentHref="/student/development"
      developmentLabel="Development & Feedback"
    />
  );
}
