'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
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

export default function ParentChildProgressPage() {
  const params = useParams<{ studentId: string }>();
  const studentId = params?.studentId;
  const { activeSchoolId } = useAuth();
  const [filters, setFilters] = useState<ProgressFilterState>({});
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!studentId || !activeSchoolId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setData(await apiFetch(`/parent/children/${studentId}/progress${buildQuery(filters)}`));
    } catch (err: any) {
      setError(err?.message || 'Could not load this child’s progress analytics.');
    } finally {
      setLoading(false);
    }
  }, [studentId, activeSchoolId, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!studentId) return null;

  return (
    <ProgressDashboard
      data={data}
      loading={loading}
      error={error}
      onRetry={() => void load()}
      filters={filters}
      onFilterChange={setFilters}
      title="Child Academic Progress"
      subtitle="Verified performance trends, subject comparisons, attendance consistency and assignment completion for your linked child. Positions respect the school’s reporting policy."
      developmentHref={`/parent/children/${studentId}/development`}
      developmentLabel="Development & Feedback"
    />
  );
}
