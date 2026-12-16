'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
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
import { ArrowRight, GraduationCap, RefreshCw } from 'lucide-react';

const PAGE_SIZE = 10;

interface NamedRef {
  id: string;
  name: string;
}

interface Enrollment {
  id: string;
  studentId: string;
  academicYearId: string;
  classId: string;
  sectionId: string | null;
  status: string;
  student?: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    studentNumber?: string | null;
  };
  class?: { id: string; name?: string | null } | null;
  section?: { id: string; name?: string | null } | null;
  academicYear?: { id: string; name?: string | null } | null;
}

interface ReportCardSummary {
  id: string;
  studentId: string;
  averagePercentage: number | null;
  promotionStatus: string | null;
  status: string;
  term?: { id: string; name?: string | null } | null;
}

function studentName(student?: Enrollment['student']) {
  if (!student) return 'Student';
  return [student.firstName, student.lastName].filter(Boolean).join(' ') || 'Student';
}

export default function StudentPromotionPage() {
  const { activeSchoolId } = useAuth();
  const router = useRouter();

  const [years, setYears] = useState<NamedRef[]>([]);
  const [classes, setClasses] = useState<NamedRef[]>([]);
  const [sections, setSections] = useState<NamedRef[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [cards, setCards] = useState<ReportCardSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [fromYearId, setFromYearId] = useState('');
  const [fromClassId, setFromClassId] = useState('');
  const [toYearId, setToYearId] = useState('');
  const [toClassId, setToClassId] = useState('');
  const [toSectionId, setToSectionId] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [yearData, classData, enrollmentData] = await Promise.all([
        apiFetch('/academic-years'),
        apiFetch('/classes'),
        apiFetch('/enrollments'),
      ]);
      const yearList: any[] = Array.isArray(yearData) ? yearData : [];
      setYears(yearList.map((year) => ({ id: year.id, name: year.name })));
      setClasses(
        (Array.isArray(classData) ? classData : []).map((item: any) => ({ id: item.id, name: item.name })),
      );
      setEnrollments(Array.isArray(enrollmentData) ? enrollmentData : []);
      setFromYearId((current) => {
        if (current) return current;
        const preferred = yearList.find((year) => year.isCurrent) || yearList[0];
        return preferred?.id || '';
      });
    } catch (err) {
      setEnrollments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void load();
  }, [activeSchoolId, load]);

  useEffect(() => {
    if (!activeSchoolId || !fromYearId || !fromClassId) {
      setCards([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/results/report-cards?academicYearId=${fromYearId}&classId=${fromClassId}`)
      .then((data: any) => {
        if (!cancelled) setCards(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setCards([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, fromYearId, fromClassId]);

  useEffect(() => {
    if (!activeSchoolId || !toClassId) {
      setSections([]);
      setToSectionId('');
      return;
    }
    let cancelled = false;
    apiFetch(`/sections/by-class/${toClassId}`)
      .then((data: any) => {
        if (cancelled) return;
        setSections(
          (Array.isArray(data) ? data : []).map((section: any) => ({ id: section.id, name: section.name })),
        );
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, toClassId]);

  useEffect(() => {
    setPage(1);
  }, [fromYearId, fromClassId, search]);

  const cardByStudent = useMemo(() => {
    const map = new Map<string, ReportCardSummary>();
    for (const card of cards) {
      const existing = map.get(card.studentId);
      // Prefer a published or locked card over a generated one.
      if (!existing || (card.status !== 'GENERATED' && existing.status === 'GENERATED')) {
        map.set(card.studentId, card);
      }
    }
    return map;
  }, [cards]);

  const candidates = useMemo(() => {
    const term = search.trim().toLowerCase();
    return enrollments.filter((enrollment) => {
      if (enrollment.status !== 'ACTIVE') return false;
      if (enrollment.academicYearId !== fromYearId) return false;
      if (enrollment.classId !== fromClassId) return false;
      if (!term) return true;
      return [studentName(enrollment.student), enrollment.student?.studentNumber]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [enrollments, fromYearId, fromClassId, search]);

  const paged = useMemo(
    () => candidates.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [candidates, page],
  );

  const destinationReady = Boolean(toYearId && toClassId && toYearId !== fromYearId);
  const destinationLabel = useMemo(() => {
    const year = years.find((item) => item.id === toYearId)?.name || 'year';
    const klass = classes.find((item) => item.id === toClassId)?.name || 'class';
    const section = sections.find((item) => item.id === toSectionId)?.name;
    return `${klass}${section ? ` · ${section}` : ''} · ${year}`;
  }, [years, classes, sections, toYearId, toClassId, toSectionId]);

  async function promote(enrollment: Enrollment) {
    if (!destinationReady) {
      showFeedback('ERROR', 'Choose a destination academic year and class first.');
      return;
    }
    setPromotingId(enrollment.id);
    try {
      await apiFetch(`/classes/${toClassId}/promote`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: enrollment.studentId,
          fromAcademicYearId: fromYearId,
          toAcademicYearId: toYearId,
          toClassId,
          toSectionId: toSectionId || undefined,
        }),
      });
      showFeedback('SUCCESS', `${studentName(enrollment.student)} promoted to ${destinationLabel}.`);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setPromotingId(null);
    }
  }

  async function promoteAll() {
    if (!destinationReady) return;
    setBulkRunning(true);
    let succeeded = 0;
    const failures: string[] = [];
    for (const enrollment of candidates) {
      try {
        await apiFetch(`/classes/${toClassId}/promote`, {
          method: 'POST',
          body: JSON.stringify({
            studentId: enrollment.studentId,
            fromAcademicYearId: fromYearId,
            toAcademicYearId: toYearId,
            toClassId,
            toSectionId: toSectionId || undefined,
          }),
        });
        succeeded += 1;
      } catch (err) {
        failures.push(`${studentName(enrollment.student)}: ${ApiError.getStandardErrorMessage(err)}`);
      }
    }
    setBulkRunning(false);
    setBulkOpen(false);
    if (failures.length === 0) {
      showFeedback('SUCCESS', `${succeeded} student${succeeded === 1 ? '' : 's'} promoted to ${destinationLabel}.`);
    } else {
      showFeedback(
        'ERROR',
        `${succeeded} promoted, ${failures.length} failed. ${failures.slice(0, 2).join(' | ')}`,
      );
    }
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Student promotion"
        description="Move students from an active enrollment in one academic year into a class in the next. Promotion closes the current enrollment and creates the new one in a single transaction."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={() => router.push('/dashboard/results')}>
              Back to results
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Promotion scope</CardTitle>
          <CardDescription>
            Candidates come from the active enrollments recorded for the source class and academic year.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FilterBar
            activeCount={[fromClassId, toYearId, toClassId, toSectionId, search.trim()].filter(Boolean).length}
            onReset={() => {
              setFromClassId('');
              setToYearId('');
              setToClassId('');
              setToSectionId('');
              setSearch('');
            }}
          >
            <div className="w-full sm:w-52">
              <Select
                label="From academic year"
                value={fromYearId}
                onChange={(event) => setFromYearId(event.target.value)}
                options={years.map((year) => ({ value: year.id, label: year.name }))}
                placeholder="Select a year"
              />
            </div>
            <div className="w-full sm:w-52">
              <Select
                label="From class"
                value={fromClassId}
                onChange={(event) => setFromClassId(event.target.value)}
                options={classes.map((item) => ({ value: item.id, label: item.name }))}
                placeholder="Select a class"
              />
            </div>
            <div className="w-full sm:w-52">
              <Select
                label="To academic year"
                value={toYearId}
                onChange={(event) => setToYearId(event.target.value)}
                options={years.map((year) => ({ value: year.id, label: year.name }))}
                placeholder="Select a year"
              />
            </div>
            <div className="w-full sm:w-52">
              <Select
                label="To class"
                value={toClassId}
                onChange={(event) => setToClassId(event.target.value)}
                options={classes.map((item) => ({ value: item.id, label: item.name }))}
                placeholder="Select a class"
              />
            </div>
            <div className="w-full sm:w-52">
              <Select
                label="To section"
                value={toSectionId}
                onChange={(event) => setToSectionId(event.target.value)}
                options={[{ value: '', label: 'No section' }, ...sections.map((section) => ({ value: section.id, label: section.name }))]}
                disabled={!toClassId}
              />
            </div>
            <div className="w-full sm:w-64">
              <SearchField value={search} onValueChange={setSearch} placeholder="Search candidates" />
            </div>
          </FilterBar>

          {!fromClassId ? (
            <Alert type="info" compact>
              Select the source academic year and class to list the students who can be promoted.
            </Alert>
          ) : null}
          {toYearId && toYearId === fromYearId ? (
            <Alert type="error" compact>
              The destination academic year must be different from the source year.
            </Alert>
          ) : null}
          {destinationReady ? (
            <Alert type="warning" compact>
              Promoting moves each student into {destinationLabel} and marks the current enrollment as promoted. A
              student who already has an enrollment in the destination year is rejected by the school record.
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-base font-semibold text-foreground">Promotion candidates</h2>
            <p className="text-xs text-muted-foreground">
              {candidates.length} active enrollment{candidates.length === 1 ? '' : 's'} match this scope.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={!destinationReady || candidates.length === 0}
            isLoading={bulkRunning}
            leftIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => setBulkOpen(true)}
          >
            Promote all listed
          </Button>
        </div>

        {loading ? (
          <div className="p-4 sm:p-6">
            <SkeletonTable rows={6} />
          </div>
        ) : error ? (
          <div className="p-4 sm:p-6">
            <ErrorState
              title="Promotion data could not be loaded"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void load()}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Current class</TableHead>
                    <TableHead align="right">Report card average</TableHead>
                    <TableHead>Report card outcome</TableHead>
                    <TableHead>Card status</TableHead>
                    <TableHead align="right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      <EmptyState
                        icon={<GraduationCap className="h-6 w-6" />}
                        title="No promotion candidates"
                        description="Choose a source academic year and class that has active enrollments."
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((enrollment) => {
                      const card = cardByStudent.get(enrollment.studentId);
                      return (
                        <TableRow key={enrollment.id}>
                          <TableCell className="font-medium text-foreground">
                            {studentName(enrollment.student)}
                            {enrollment.student?.studentNumber ? (
                              <span className="block text-xs text-muted-foreground">
                                {enrollment.student.studentNumber}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            {enrollment.class?.name || '—'}
                            {enrollment.section?.name ? ` · ${enrollment.section.name}` : ''}
                          </TableCell>
                          <TableCell align="right">
                            {card?.averagePercentage != null
                              ? `${Number(card.averagePercentage).toFixed(1)}%`
                              : '—'}
                          </TableCell>
                          <TableCell>
                            {card?.promotionStatus ? (
                              <StatusBadge status={card.promotionStatus} />
                            ) : (
                              <span className="text-xs text-muted-foreground">No report card</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {card ? <StatusBadge status={card.status} /> : <span className="text-xs text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell align="right">
                            <Button
                              size="xs"
                              variant="primary"
                              disabled={!destinationReady}
                              isLoading={promotingId === enrollment.id}
                              rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                              onClick={() => void promote(enrollment)}
                            >
                              Promote
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            {candidates.length > 0 ? (
              <div className="border-t border-border px-4 py-3">
                <Pagination page={page} pageSize={PAGE_SIZE} total={candidates.length} onPageChange={setPage} />
              </div>
            ) : null}
          </>
        )}
      </Card>

      <ConfirmDialog
        isOpen={bulkOpen}
        onClose={() => (bulkRunning ? undefined : setBulkOpen(false))}
        onConfirm={() => void promoteAll()}
        title="Promote every listed student"
        description={`This promotes ${candidates.length} student${
          candidates.length === 1 ? '' : 's'
        } into ${destinationLabel}. Students who already have an enrollment in the destination year are skipped and reported back to you.`}
        confirmLabel="Promote all"
        isLoading={bulkRunning}
      />
    </div>
  );
}
