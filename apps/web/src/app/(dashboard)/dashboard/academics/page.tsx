'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import { SkeletonTable, LoadingSpinner } from '@/components/ui/loading-state';
import { StatusBadge } from '@/components/ui/badge';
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
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Clock,
  GraduationCap,
  LayoutGrid,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react';

interface ClassRow {
  id: string;
  name: string;
  code: string;
  level: number;
  isActive: boolean;
  _count?: { sections: number; enrollments: number };
}

interface YearOption {
  id: string;
  name: string;
  status: string;
  isCurrent: boolean;
}

interface EnrollmentRow {
  id: string;
  status: string;
  studentId: string;
  academicYearId: string;
  academicYear?: { name: string };
  class?: { id: string; name: string };
  section?: { id: string; name: string } | null;
  student: { id: string; firstName: string; lastName: string; studentNumber: string };
}

interface Option {
  id: string;
  name: string;
}

const CLOSED_YEAR_STATUSES = ['COMPLETED', 'ARCHIVED'];
const PAGE_SIZE = 8;

const MODULES = [
  {
    name: 'Academic years',
    description: 'Sessions, terms and the current session.',
    href: '/dashboard/academics/years',
    icon: Calendar,
  },
  {
    name: 'Classes',
    description: 'Grade levels, sections and subject allocation.',
    href: '/dashboard/academics/classes',
    icon: GraduationCap,
  },
  {
    name: 'Subjects',
    description: 'The subject catalogue and teacher allocation.',
    href: '/dashboard/academics/subjects',
    icon: BookOpen,
  },
  {
    name: 'Enrollments',
    description: 'Student placements, moves and promotions.',
    href: '/dashboard/academics/enrollments',
    icon: Users,
  },
  {
    name: 'Timetable',
    description: 'Bell schedules, lessons and teacher cover.',
    href: '/dashboard/academics/timetable',
    icon: Clock,
  },
  {
    name: 'Rooms',
    description: 'Classrooms, laboratories and capacity.',
    href: '/dashboard/academics/rooms',
    icon: LayoutGrid,
  },
  {
    name: 'Academic calendar',
    description: 'Teaching days, holidays and examinations.',
    href: '/dashboard/academics/calendar',
    icon: Calendar,
  },
];

export default function AcademicsDashboard() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canPromote = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [years, setYears] = useState<YearOption[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [subjectCount, setSubjectCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [yearData, classData, subjectData] = await Promise.all([
        apiFetch('/academic-years'),
        apiFetch('/classes'),
        apiFetch('/subjects'),
      ]);
      setYears(Array.isArray(yearData) ? yearData : []);
      setClasses(Array.isArray(classData) ? classData : []);
      setSubjectCount(Array.isArray(subjectData) ? subjectData.length : 0);
    } catch (err) {
      setYears([]);
      setClasses([]);
      setSubjectCount(0);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const currentYear = years.find((year) => year.isCurrent);
  const totalEnrollments = classes.reduce(
    (sum, clazz) => sum + (clazz._count?.enrollments ?? 0),
    0,
  );

  const filteredClasses = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return classes;
    return classes.filter(
      (clazz) =>
        clazz.name.toLowerCase().includes(needle) || clazz.code.toLowerCase().includes(needle),
    );
  }, [classes, search]);

  const pageCount = Math.max(1, Math.ceil(filteredClasses.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const visibleClasses = filteredClasses.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academics"
        title="Academic operations"
        description="The institutional structure behind enrollment, attendance, timetables and results."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={load}
              disabled={loading}
              leftIcon={<RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
            {canPromote && (
              <Button
                size="sm"
                onClick={() => setPromoteOpen(true)}
                disabled={loading || years.length === 0 || classes.length === 0}
                leftIcon={<GraduationCap className="h-4 w-4" />}
              >
                Promote a student
              </Button>
            )}
          </>
        }
      />

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={6} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Academic data could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={load}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-4">
              <p className="text-overline">Current session</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {currentYear?.name ?? 'Not set'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {currentYear ? 'Marked as current' : 'Activate a year to continue'}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Academic years</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{years.length}</p>
              <p className="mt-1 text-xs text-muted-foreground">Configured sessions</p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Classes</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{classes.length}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {classes.filter((clazz) => clazz.isActive).length} active
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-overline">Subjects</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{subjectCount}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {totalEnrollments} enrollment{totalEnrollments === 1 ? '' : 's'} recorded
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {MODULES.map((module) => (
              <Link key={module.href} href={module.href} className="block">
                <Card hoverable className="h-full p-4">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-surface bg-muted text-foreground">
                      <module.icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <h2 className="mt-3 text-base font-semibold text-foreground">{module.name}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{module.description}</p>
                </Card>
              </Link>
            ))}
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <h2 className="text-base font-semibold text-foreground">Class strength</h2>
                <p className="text-sm text-muted-foreground">
                  Sections and enrollments recorded against each class.
                </p>
              </div>
              <div className="w-full sm:w-64">
                <SearchField
                  value={search}
                  onValueChange={(value) => {
                    setSearch(value);
                    setPage(1);
                  }}
                  placeholder="Search classes…"
                  aria-label="Search classes"
                />
              </div>
            </div>

            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Class</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead align="right">Sections</TableHead>
                    <TableHead align="right">Enrollments</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleClasses.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      <EmptyState
                        title={search ? 'No classes match this search' : 'No classes configured'}
                        description={
                          search
                            ? 'Try a different class name or code.'
                            : 'Add the grade levels this school runs before registering students.'
                        }
                        actionButton={
                          search ? (
                            <Button variant="outline" size="sm" onClick={() => setSearch('')}>
                              Clear search
                            </Button>
                          ) : (
                            <Link
                              href="/dashboard/academics/classes"
                              className="inline-flex items-center gap-2"
                            >
                              <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                                Add a class
                              </Button>
                            </Link>
                          )
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    visibleClasses.map((clazz) => (
                      <TableRow key={clazz.id}>
                        <TableCell>
                          <span className="font-medium text-foreground">{clazz.name}</span>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {clazz.code}
                        </TableCell>
                        <TableCell align="right">{clazz._count?.sections ?? 0}</TableCell>
                        <TableCell align="right">{clazz._count?.enrollments ?? 0}</TableCell>
                        <TableCell>
                          <StatusBadge status={clazz.isActive ? 'ACTIVE' : 'INACTIVE'} />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {filteredClasses.length > PAGE_SIZE && (
              <div className="border-t border-border px-4 py-3 sm:px-5">
                <Pagination
                  page={safePage}
                  pageSize={PAGE_SIZE}
                  total={filteredClasses.length}
                  onPageChange={setPage}
                  hideSummary
                />
              </div>
            )}
          </Card>
        </>
      )}

      {promoteOpen && (
        <PromotionModal
          years={years}
          classes={classes}
          onClose={() => setPromoteOpen(false)}
          onPromoted={() => {
            setPromoteOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function PromotionModal({
  years,
  classes,
  onClose,
  onPromoted,
}: {
  years: YearOption[];
  classes: ClassRow[];
  onClose: () => void;
  onPromoted: () => void;
}) {
  const [fromYearId, setFromYearId] = useState(
    years.find((year) => year.isCurrent)?.id ?? years[0]?.id ?? '',
  );
  const [toYearId, setToYearId] = useState(
    years.find((year) => !year.isCurrent && !CLOSED_YEAR_STATUSES.includes(year.status))?.id ?? '',
  );
  const [toClassId, setToClassId] = useState('');
  const [toSectionId, setToSectionId] = useState('');
  const [sections, setSections] = useState<Option[]>([]);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [studentId, setStudentId] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadStudents = useCallback(async () => {
    if (!fromYearId) return;
    setLoading(true);
    setError('');
    setStudentId('');
    try {
      const data = await apiFetch('/enrollments');
      const list: EnrollmentRow[] = Array.isArray(data) ? data : [];
      setEnrollments(
        list.filter(
          (enrollment) =>
            enrollment.status === 'ACTIVE' && enrollment.academicYearId === fromYearId,
        ),
      );
    } catch (err) {
      setEnrollments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [fromYearId]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  useEffect(() => {
    setSections([]);
    setToSectionId('');
    if (!toClassId) return;
    let cancelled = false;
    apiFetch(`/sections/by-class/${toClassId}`)
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setSections(list.filter((section: any) => section.isActive !== false));
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [toClassId]);

  const selected = enrollments.find((enrollment) => enrollment.studentId === studentId);
  const destinationYears = years.filter(
    (year) => year.id !== fromYearId && !CLOSED_YEAR_STATUSES.includes(year.status),
  );

  function validate() {
    if (!studentId || !fromYearId || !toYearId || !toClassId) {
      setError('Select the student, both academic years and the destination class.');
      return false;
    }
    if (fromYearId === toYearId) {
      setError('The destination year must be different from the current year.');
      return false;
    }
    if (!selected) {
      setError('Select an actively enrolled student.');
      return false;
    }
    setError('');
    return true;
  }

  function requestPromotion(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!validate()) return;
    setConfirmOpen(true);
  }

  async function promote() {
    if (!selected) return;
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/classes/${toClassId}/promote`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: selected.studentId,
          fromAcademicYearId: fromYearId,
          toAcademicYearId: toYearId,
          toClassId,
          ...(toSectionId ? { toSectionId } : {}),
        }),
      });
      setConfirmOpen(false);
      showFeedback('SUCCESS', 'Student promoted to the new academic year.');
      onPromoted();
    } catch (err) {
      setConfirmOpen(false);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Modal
        isOpen
        onClose={saving ? () => undefined : onClose}
        title="Promote a student"
        description="The current enrollment is closed as promoted and a new active enrollment is created."
        size="lg"
        footerActions={
          <>
            <Button variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="promotion-form" isLoading={saving}>
              Promote student
            </Button>
          </>
        }
      >
        <form id="promotion-form" onSubmit={requestPromotion} className="space-y-4" noValidate>
          {error && (
            <p
              role="alert"
              className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800"
            >
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="From academic year *"
              value={fromYearId}
              placeholder="Select year"
              options={years.map((year) => ({
                value: year.id,
                label: `${year.name}${year.isCurrent ? ' (current)' : ''}`,
              }))}
              onChange={(event) => setFromYearId(event.target.value)}
            />
            <Select
              label="To academic year *"
              value={toYearId}
              placeholder={
                destinationYears.length ? 'Select destination year' : 'No open destination year'
              }
              disabled={destinationYears.length === 0}
              options={destinationYears.map((year) => ({ value: year.id, label: year.name }))}
              helperText={
                destinationYears.length === 0
                  ? 'Create an upcoming academic year to promote into.'
                  : undefined
              }
              onChange={(event) => setToYearId(event.target.value)}
            />
          </div>

          {loading ? (
            <LoadingSpinner label="Loading enrolled students…" />
          ) : enrollments.length === 0 ? (
            <p className="rounded-surface border border-warning-200 bg-warning-50 p-3 text-sm text-warning-900">
              No active enrollments in the selected year. Enroll students first from the Enrollments
              page.
            </p>
          ) : (
            <Select
              label="Student *"
              value={studentId}
              searchable={enrollments.length > 10}
              placeholder="Select an active student"
              options={enrollments.map((enrollment) => ({
                value: enrollment.studentId,
                label: `${enrollment.student.firstName} ${enrollment.student.lastName}`,
                description: `${enrollment.student.studentNumber} · ${
                  enrollment.class?.name ?? 'No class'
                }`,
              }))}
              onChange={(event) => setStudentId(event.target.value)}
            />
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Destination class *"
              value={toClassId}
              placeholder="Select class"
              options={classes
                .filter((clazz) => clazz.isActive)
                .map((clazz) => ({ value: clazz.id, label: clazz.name, description: clazz.code }))}
              onChange={(event) => setToClassId(event.target.value)}
            />
            <Select
              label="Destination section"
              value={toSectionId}
              placeholder={
                !toClassId ? 'Select a class first' : sections.length ? 'No section' : 'No active sections'
              }
              disabled={!toClassId || sections.length === 0}
              options={[
                { value: '', label: 'No section' },
                ...sections.map((section) => ({ value: section.id, label: section.name })),
              ]}
              onChange={(event) => setToSectionId(event.target.value)}
            />
          </div>

          {selected && (
            <p className="rounded-surface border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
              Currently in <strong className="text-foreground">{selected.class?.name ?? '—'}</strong>
              {selected.section ? ` · ${selected.section.name}` : ''} for{' '}
              <strong className="text-foreground">
                {selected.academicYear?.name ?? 'this year'}
              </strong>
              .
            </p>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={promote}
        title="Confirm promotion"
        description={
          selected
            ? `${selected.student.firstName} ${selected.student.lastName} will be moved to the selected class for the destination academic year. The current enrollment is marked as promoted.`
            : undefined
        }
        confirmLabel="Promote student"
        isLoading={saving}
      />
    </>
  );
}
