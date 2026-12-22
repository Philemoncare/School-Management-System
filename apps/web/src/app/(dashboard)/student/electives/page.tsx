'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { CheckCircle2, GripVertical, RefreshCw, Send } from 'lucide-react';

interface Subject {
  id: string;
  name: string;
  code: string;
  description: string | null;
}

interface ElectiveChoice {
  id: string;
  choices: string[];
  status: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  resolvedChoices: Array<{ id: string; name: string; code: string }>;
  academicYear: { id: string; name: string };
}

interface AcademicYear {
  id: string;
  name: string;
  isCurrent: boolean;
}

const STATUS_CONFIG: Record<string, { variant: 'neutral' | 'info' | 'success' | 'error'; label: string }> = {
  PENDING: { variant: 'info', label: 'Pending Review' },
  APPROVED: { variant: 'success', label: 'Approved' },
  REJECTED: { variant: 'error', label: 'Rejected' },
};

export default function StudentElectivesPage() {
  const { activeSchoolId, user } = useAuth();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [selectedYearId, setSelectedYearId] = useState('');
  const [myChoice, setMyChoice] = useState<ElectiveChoice | null>(null);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [subs, dash]: any = await Promise.all([
        apiFetch('/electives/available'),
        apiFetch('/student/dashboard'),
      ]);
      setSubjects(Array.isArray(subs) ? subs : []);
      // Students cannot list every academic year, but their enrolment carries
      // the current one — the only year they submit electives for.
      const year = dash?.enrollment?.academicYear;
      const years: AcademicYear[] = year
        ? [{ id: year.id, name: year.name, isCurrent: true }]
        : [];
      setAcademicYears(years);
      if (year) setSelectedYearId(year.id);
    } catch {
      showFeedback('ERROR', 'Failed to load elective subjects.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSchoolId) void loadData();
  }, [activeSchoolId, loadData]);

  useEffect(() => {
    if (!activeSchoolId || !selectedYearId) return;
    apiFetch(`/electives/my-choice?academicYearId=${selectedYearId}`)
      .then((data: any) => {
        if (data && data.id) {
          setMyChoice(data);
          setSelectedSubjects(data.choices as string[]);
        } else {
          setMyChoice(null);
          setSelectedSubjects([]);
        }
      })
      .catch(() => {
        setMyChoice(null);
        setSelectedSubjects([]);
      });
  }, [activeSchoolId, selectedYearId]);

  function toggleSubject(id: string) {
    if (myChoice?.status === 'APPROVED') return;
    setSelectedSubjects((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
    );
  }

  function moveUp(index: number) {
    if (index === 0) return;
    const next = [...selectedSubjects];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    setSelectedSubjects(next);
  }

  function moveDown(index: number) {
    if (index === selectedSubjects.length - 1) return;
    const next = [...selectedSubjects];
    [next[index], next[index + 1]] = [next[index + 1], next[index]];
    setSelectedSubjects(next);
  }

  async function handleSubmit() {
    if (selectedSubjects.length === 0) {
      showFeedback('ERROR', 'Select at least one elective subject.');
      return;
    }
    if (!user?.studentId) {
      showFeedback('ERROR', 'Student profile not found.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/electives/submit', {
        method: 'POST',
        body: JSON.stringify({
          studentId: user.studentId,
          academicYearId: selectedYearId,
          choices: selectedSubjects,
        }),
      });
      showFeedback('SUCCESS', 'Elective choices submitted for review.');
      await loadData();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const yearOptions = [
    { value: '', label: 'Select academic year' },
    ...academicYears.map((y) => ({ value: y.id, label: y.name + (y.isCurrent ? ' (current)' : '') })),
  ];

  const availableSubjects = subjects.filter((s) => !selectedSubjects.includes(s.id));
  const selectedSubjectDetails = selectedSubjects
    .map((id) => subjects.find((s) => s.id === id))
    .filter((s): s is Subject => !!s);

  const statusConfig = myChoice ? STATUS_CONFIG[myChoice.status] || STATUS_CONFIG.PENDING : null;

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <SkeletonTable rows={5} />
      </div>
    );
  }

  if (subjects.length === 0) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader badge="Academic" title="Elective Subjects" description="Choose your elective subjects for the academic year." />
        <EmptyState
          icon={<CheckCircle2 className="h-6 w-6" />}
          title="No elective subjects available"
          description="Your school has not configured elective subjects yet. Contact your administrator."
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Elective Subject Selection"
        description="Select and rank your preferred elective subjects. Order matters - your top choices are prioritised."
        actions={
          <Button variant="outline" size="sm" onClick={() => void loadData()} leftIcon={<RefreshCw className="h-4 w-4" />}>
            Refresh
          </Button>
        }
      />

      <Card>
        <CardContent className="p-5">
          <div className="w-full sm:w-72">
            <Select label="Academic year" value={selectedYearId} onChange={(e) => setSelectedYearId(e.target.value)} options={yearOptions} />
          </div>
        </CardContent>
      </Card>

      {myChoice && statusConfig && (
        <Alert type={myChoice.status === 'APPROVED' ? 'success' : myChoice.status === 'REJECTED' ? 'error' : 'info'} compact>
          <div className="flex items-center gap-2">
            <Badge variant={statusConfig.variant}>{statusConfig.label}</Badge>
            {myChoice.reviewNotes && <span className="text-sm">- {myChoice.reviewNotes}</span>}
          </div>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardContent className="space-y-3 p-5">
            <h3 className="text-sm font-semibold text-foreground">Available subjects</h3>
            <p className="text-xs text-muted-foreground">Click to add subjects to your selection.</p>
            {availableSubjects.length === 0 ? (
              <p className="text-sm text-muted-foreground">All subjects selected.</p>
            ) : (
              <div className="space-y-2">
                {availableSubjects.map((subject) => (
                  <button
                    key={subject.id}
                    type="button"
                    onClick={() => toggleSubject(subject.id)}
                    disabled={myChoice?.status === 'APPROVED'}
                    className="flex w-full items-center justify-between rounded-md border border-border p-3 text-left hover:bg-muted disabled:opacity-50"
                  >
                    <div>
                      <div className="text-sm font-medium">{subject.name}</div>
                      <div className="text-xs text-muted-foreground">{subject.code}</div>
                      {subject.description && <div className="mt-1 text-xs text-muted-foreground">{subject.description}</div>}
                    </div>
                    <span className="text-xs text-primary">Add</span>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-3 p-5">
            <h3 className="text-sm font-semibold text-foreground">Your selections ({selectedSubjects.length})</h3>
            <p className="text-xs text-muted-foreground">Reorder to set your preference. First choice is highest priority.</p>
            {selectedSubjectDetails.length === 0 ? (
              <p className="text-sm text-muted-foreground">No subjects selected yet.</p>
            ) : (
              <div className="space-y-2">
                {selectedSubjectDetails.map((subject, index) => (
                  <div
                    key={subject.id}
                    className="flex items-center gap-2 rounded-md border border-border bg-muted/30 p-3"
                  >
                    <GripVertical className="h-4 w-4 text-muted-foreground" />
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                      {index + 1}
                    </span>
                    <div className="flex-1">
                      <div className="text-sm font-medium">{subject.name}</div>
                      <div className="text-xs text-muted-foreground">{subject.code}</div>
                    </div>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => moveUp(index)} disabled={index === 0 || myChoice?.status === 'APPROVED'}>
                        ↑
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => moveDown(index)} disabled={index === selectedSubjectDetails.length - 1 || myChoice?.status === 'APPROVED'}>
                        ↓
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => toggleSubject(subject.id)} disabled={myChoice?.status === 'APPROVED'}>
                        ✕
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {myChoice?.status !== 'APPROVED' && (
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div className="text-sm text-muted-foreground">
              {selectedSubjects.length > 0
                ? `${selectedSubjects.length} subject${selectedSubjects.length > 1 ? 's' : ''} selected`
                : 'Select subjects to continue'}
            </div>
            <Button
              variant="primary"
              onClick={handleSubmit}
              isLoading={submitting}
              disabled={selectedSubjects.length === 0}
              leftIcon={<Send className="h-4 w-4" />}
            >
              Submit choices
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
