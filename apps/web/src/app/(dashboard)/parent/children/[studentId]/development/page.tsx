'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import DevelopmentView from '@/components/progress/development-view';
import type { ProgressFilterState } from '@/components/progress/progress-dashboard';
import { ArrowLeft, ArrowRight } from 'lucide-react';

function buildQuery(filters: ProgressFilterState) {
  const params = new URLSearchParams();
  if (filters.academicYearId) params.set('academicYearId', filters.academicYearId);
  if (filters.termId) params.set('termId', filters.termId);
  if (filters.subjectId) params.set('subjectId', filters.subjectId);
  const query = params.toString();
  return query ? `?${query}` : '';
}

export default function ParentChildDevelopmentPage() {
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
      setData(await apiFetch(`/parent/children/${studentId}/development${buildQuery(filters)}`));
    } catch (err: any) {
      setError(err?.message || 'Could not load this child’s development records.');
    } finally {
      setLoading(false);
    }
  }, [studentId, activeSchoolId, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!studentId) return null;

  return (
    <DevelopmentView
      data={data}
      loading={loading}
      error={error}
      onRetry={() => void load()}
      filters={filters}
      onFilterChange={setFilters}
      title="Child Development & Engagement"
      subtitle="Upcoming examinations, approved teacher feedback, published report remarks, achievements, shared learning resources and school announcements for your linked child."
      showGoals={false}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/parent/children/${studentId}`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-warm-200 bg-ivory-50 px-3.5 py-2 text-xs font-bold text-warm-700 transition hover:bg-warm-100"
        >
          <ArrowLeft size={14} /> Child Profile
        </Link>
        <Link
          href={`/parent/children/${studentId}/progress`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-2 text-xs font-bold text-forest-800 transition hover:bg-forest-100"
        >
          View Progress Analytics <ArrowRight size={14} />
        </Link>
      </div>
    </DevelopmentView>
  );
}
