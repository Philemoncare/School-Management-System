'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Modal } from '@/components/ui/modal';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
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
import { SkeletonTable } from '@/components/ui/loading-state';
import { ErrorState } from '@/components/ui/error-state';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert } from '@/components/ui/alert';
import {
  ArrowRightLeft,
  ExternalLink,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react';

interface EnrollmentStudent {
  id: string;
  firstName: string;
  lastName: string;
  studentNumber: string;
}

interface Enrollment {
  id: string;
  studentId: string;
  classId: string;
  sectionId?: string | null;
  status: string;
  student?: EnrollmentStudent | null;
  class?: { id: string; name: string } | null;
  section?: { id: string; name: string } | null;
  academicYear?: { id: string; name: string } | null;
}

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  studentNumber: string;
}

interface ClassOption {
  id: string;
  name: string;
  isActive: boolean;
}

interface SectionOption {
  id: string;
  name: string;
  isActive: boolean;
}

interface AcademicYearOption {
  id: string;
  name: string;
  isCurrent: boolean;
  status: string;
}

/** Mirrors the `EnrollmentStatus` enum in the Prisma schema. */
const ENROLLMENT_STATUSES = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'PROMOTED', label: 'Promoted' },
  { value: 'TRANSFERRED', label: 'Transferred' },
  { value: 'WITHDRAWN', label: 'Withdrawn' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const STATUS_FILTERS = [{ value: 'ALL', label: 'All statuses' }, ...ENROLLMENT_STATUSES];

/** Only these statuses can be re-pointed by `PATCH /enrollments/:id/move`. */
const MOVABLE_STATUSES = ['ACTIVE', 'PENDING'];

function studentName(student?: EnrollmentStudent | null) {
  if (!student) return 'Unknown student';
  return `${student.firstName} ${student.lastName}`.trim();
}

export default function EnrollmentsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [classFilter, setClassFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState<Enrollment | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/enrollments');
      setEnrollments(Array.isArray(data) ? (data as Enrollment[]) : []);
    } catch (err) {
      setEnrollments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const classOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const enrollment of enrollments) {
      if (enrollment.class?.id) map.set(enrollment.class.id, enrollment.class.name);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ value: id, label: name }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [enrollments]);

  const yearOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const enrollment of enrollments) {
      if (enrollment.academicYear?.id) {
        map.set(enrollment.academicYear.id, enrollment.academicYear.name);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ value: id, label: name }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [enrollments]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return enrollments.filter((enrollment) => {
      if (statusFilter !== 'ALL' && enrollment.status !== statusFilter) return false;
      if (classFilter !== 'ALL' && enrollment.class?.id !== classFilter) return false;
      if (yearFilter !== 'ALL' && enrollment.academicYear?.id !== yearFilter) return false;
      if (!needle) return true;
      return (
        studentName(enrollment.student).toLowerCase().includes(needle) ||
        String(enrollment.student?.studentNumber ?? '')
          .toLowerCase()
          .includes(needle) ||
        String(enrollment.class?.name ?? '')
          .toLowerCase()
          .includes(needle) ||
        String(enrollment.section?.name ?? '')
          .toLowerCase()
          .includes(needle) ||
        String(enrollment.academicYear?.name ?? '')
          .toLowerCase()
          .includes(needle)
      );
    });
  }, [enrollments, search, statusFilter, classFilter, yearFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, classFilter, yearFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * pageSize, page * pageSize),
    [visible, page, pageSize],
  );

  const activeFilters =
    (search.trim() ? 1 : 0) +
    (statusFilter !== 'ALL' ? 1 : 0) +
    (classFilter !== 'ALL' ? 1 : 0) +
    (yearFilter !== 'ALL' ? 1 : 0);

  function resetFilters() {
    setSearch('');
    setStatusFilter('ALL');
    setClassFilter('ALL');
    setYearFilter('ALL');
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academics"
        title="Class enrollments"
        description="Student placements in classes and sections for each academic year."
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
            {canManage && (
              <Button size="sm" onClick={() => setEnrollOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                Enroll student
              </Button>
            )}
          </>
        }
      />

      <FilterBar activeCount={activeFilters} onReset={resetFilters}>
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search by student, number, class, section or year"
          aria-label="Search enrollments"
          containerClassName="sm:w-80"
        />
        <Select
          label="Academic year"
          value={yearFilter}
          onChange={(event) => setYearFilter(event.target.value)}
          options={[{ value: 'ALL', label: 'All years' }, ...yearOptions]}
          className="sm:w-52"
        />
        <Select
          label="Class"
          value={classFilter}
          onChange={(event) => setClassFilter(event.target.value)}
          searchable={classOptions.length > 10}
          options={[{ value: 'ALL', label: 'All classes' }, ...classOptions]}
          className="sm:w-52"
        />
        <Select
          label="Status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={STATUS_FILTERS}
          className="sm:w-48"
        />
      </FilterBar>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load enrollments"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void load()}>
                  Try again
                </Button>
              }
            />
          ) : (
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Class &amp; section</TableHead>
                    <TableHead>Academic year</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      {enrollments.length === 0 ? (
                        <EmptyState
                          icon={<Users className="h-6 w-6" />}
                          title="No enrollments yet"
                          description="Enroll a student to place them in a class and section for an academic year."
                          actionButton={
                            canManage ? (
                              <Button
                                size="sm"
                                onClick={() => setEnrollOpen(true)}
                                leftIcon={<Plus className="h-4 w-4" />}
                              >
                                Enroll student
                              </Button>
                            ) : undefined
                          }
                        />
                      ) : (
                        <EmptyState
                          title="No enrollments match these filters"
                          description="Change the search text, academic year, class or status filter."
                          actionButton={
                            <Button variant="outline" size="sm" onClick={resetFilters}>
                              Clear filters
                            </Button>
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    paged.map((enrollment) => (
                      <TableRow key={enrollment.id}>
                        <TableCell className="max-w-xs">
                          <p className="font-medium text-foreground">
                            {studentName(enrollment.student)}
                          </p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {enrollment.student?.studentNumber ?? '-'}
                          </p>
                        </TableCell>
                        <TableCell>
                          <p className="text-foreground">{enrollment.class?.name ?? '-'}</p>
                          <p className="text-xs text-muted-foreground">
                            {enrollment.section?.name || 'No section'}
                          </p>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {enrollment.academicYear?.name ?? '-'}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={enrollment.status} />
                        </TableCell>
                        <TableCell align="right">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {canManage && MOVABLE_STATUSES.includes(enrollment.status) && (
                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() => setMoveTarget(enrollment)}
                                leftIcon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                              >
                                Move
                              </Button>
                            )}
                            <Link
                              href={`/dashboard/students/${enrollment.studentId}`}
                              className="inline-flex h-8 items-center gap-1.5 rounded-control border border-input px-2.5 text-xs font-medium text-foreground shadow-surface transition-colors hover:border-warm-400 hover:bg-muted"
                            >
                              <ExternalLink className="h-3.5 w-3.5" /> Profile
                            </Link>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {!loading && !error && visible.length > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={visible.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}

      {enrollOpen && (
        <EnrollModal
          onClose={() => setEnrollOpen(false)}
          onSaved={() => {
            setEnrollOpen(false);
            void load();
          }}
        />
      )}

      {moveTarget && (
        <MoveEnrollmentModal
          enrollment={moveTarget}
          onClose={() => setMoveTarget(null)}
          onSaved={() => {
            setMoveTarget(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

/** Loads the classes and sections used by both enrollment dialogs. */
function useClassOptions() {
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/classes');
      setClasses(Array.isArray(data) ? (data as ClassOption[]) : []);
    } catch (err) {
      setClasses([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { classes, loading, error, reload: load };
}

function useSectionOptions(classId: string) {
  const [sections, setSections] = useState<SectionOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!classId) {
      setSections([]);
      return;
    }
    setLoading(true);
    apiFetch(`/sections/by-class/${classId}`)
      .then((data) => {
        if (!cancelled) setSections(Array.isArray(data) ? (data as SectionOption[]) : []);
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  return { sections, loading };
}

function EnrollModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(true);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [years, setYears] = useState<AcademicYearOption[]>([]);
  const [yearsLoading, setYearsLoading] = useState(true);
  const { classes, loading: classesLoading, error: classesError } = useClassOptions();

  const [form, setForm] = useState({
    studentId: '',
    academicYearId: '',
    classId: '',
    sectionId: '',
    status: 'ACTIVE',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { sections, loading: sectionsLoading } = useSectionOptions(form.classId);

  const loadReference = useCallback(async () => {
    setStudentsLoading(true);
    setYearsLoading(true);
    setStudentsError(null);
    try {
      const allStudents: StudentOption[] = [];
      let page = 1;
      let hasMore = true;
      while (hasMore) {
        const studentData: any = await apiFetch(`/students?page=${page}&limit=100`);
        const items = Array.isArray(studentData?.items)
          ? (studentData.items as StudentOption[])
          : Array.isArray(studentData)
            ? (studentData as StudentOption[])
            : [];
        allStudents.push(...items);
        hasMore = items.length === 100;
        page += 1;
      }
      const yearData = await apiFetch('/academic-years');
      setStudents(allStudents);
      const yearList: AcademicYearOption[] = Array.isArray(yearData) ? yearData : [];
      setYears(yearList);
      const preferred = yearList.find((year) => year.isCurrent) ?? yearList[0];
      if (preferred) setForm((previous) => ({ ...previous, academicYearId: preferred.id }));
    } catch (err) {
      setStudents([]);
      setYears([]);
      setStudentsError(ApiError.getStandardErrorMessage(err));
    } finally {
      setStudentsLoading(false);
      setYearsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReference();
  }, [loadReference]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.studentId) {
      setError('Select the student to enroll.');
      return;
    }
    if (!form.academicYearId) {
      setError('Select the academic year.');
      return;
    }
    if (!form.classId) {
      setError('Select the class.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch('/enrollments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: form.studentId,
          academicYearId: form.academicYearId,
          classId: form.classId,
          ...(form.sectionId ? { sectionId: form.sectionId } : {}),
          status: form.status,
        }),
      });
      showFeedback('SUCCESS', 'Student enrolled.');
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const referenceError = studentsError || classesError;

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Enroll student"
      description="A student can only hold one enrollment per academic year and term."
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="enroll-form"
            isLoading={saving}
            disabled={Boolean(referenceError)}
          >
            Enroll student
          </Button>
        </>
      }
    >
      <form id="enroll-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        {referenceError && (
          <Alert type="error" title="Reference data could not be loaded">
            {referenceError}
            <div className="mt-2">
              <Button variant="outline" size="sm" onClick={() => void loadReference()}>
                Try again
              </Button>
            </div>
          </Alert>
        )}

        <Select
          label="Student"
          required
          searchable
          loading={studentsLoading}
          value={form.studentId}
          options={students.map((student) => ({
            value: student.id,
            label: `${student.firstName} ${student.lastName}`.trim(),
            description: student.studentNumber,
            keywords: student.studentNumber,
          }))}
          emptyMessage="No students found"
          placeholder="Select a student"
          onChange={(event) => setForm({ ...form, studentId: event.target.value })}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Academic year"
            required
            loading={yearsLoading}
            value={form.academicYearId}
            options={years.map((year) => ({
              value: year.id,
              label: year.isCurrent ? `${year.name} (current)` : year.name,
            }))}
            placeholder="Select a year"
            onChange={(event) => setForm({ ...form, academicYearId: event.target.value })}
          />
          <Select
            label="Status"
            value={form.status}
            options={ENROLLMENT_STATUSES}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />
          <Select
            label="Class"
            required
            searchable={classes.length > 10}
            loading={classesLoading}
            value={form.classId}
            options={classes.map((clazz) => ({ value: clazz.id, label: clazz.name }))}
            placeholder="Select a class"
            onChange={(event) => setForm({ ...form, classId: event.target.value, sectionId: '' })}
          />
          <Select
            label="Section"
            loading={sectionsLoading}
            disabled={!form.classId || sections.length === 0}
            value={form.sectionId}
            options={sections.map((section) => ({ value: section.id, label: section.name }))}
            placeholder={form.classId ? 'No section' : 'Select a class first'}
            helperText="Leave empty to place the student in the class without a section."
            onChange={(event) => setForm({ ...form, sectionId: event.target.value })}
          />
        </div>
      </form>
    </Modal>
  );
}

function MoveEnrollmentModal({
  enrollment,
  onClose,
  onSaved,
}: {
  enrollment: Enrollment;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { classes, loading: classesLoading, error: classesError } = useClassOptions();
  const [form, setForm] = useState({
    newClassId: '',
    newSectionId: '',
    reason: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { sections, loading: sectionsLoading } = useSectionOptions(form.newClassId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.newClassId) {
      setError('Select the destination class.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/enrollments/${enrollment.id}/move`, {
        method: 'PATCH',
        body: JSON.stringify({
          newClassId: form.newClassId,
          ...(form.newSectionId ? { newSectionId: form.newSectionId } : {}),
          ...(form.reason.trim() ? { reason: form.reason.trim() } : {}),
        }),
      });
      showFeedback('SUCCESS', `${studentName(enrollment.student)} moved to the new class.`);
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Move enrollment"
      description={`${studentName(enrollment.student)} is currently in ${
        enrollment.class?.name ?? 'an unknown class'
      }${enrollment.section?.name ? ` · ${enrollment.section.name}` : ''}.`}
      size="md"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="move-enrollment-form" isLoading={saving}>
            Move student
          </Button>
        </>
      }
    >
      <form id="move-enrollment-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        {classesError && <Alert type="error">{classesError}</Alert>}
        <Select
          label="New class"
          required
          searchable={classes.length > 10}
          loading={classesLoading}
          value={form.newClassId}
          options={classes.map((clazz) => ({ value: clazz.id, label: clazz.name }))}
          placeholder="Select the destination class"
          onChange={(event) =>
            setForm({ ...form, newClassId: event.target.value, newSectionId: '' })
          }
        />
        <Select
          label="New section"
          loading={sectionsLoading}
          disabled={!form.newClassId || sections.length === 0}
          value={form.newSectionId}
          options={sections.map((section) => ({ value: section.id, label: section.name }))}
          placeholder={form.newClassId ? 'No section' : 'Select a class first'}
          helperText="Leave empty to place the student in the class without a section."
          onChange={(event) => setForm({ ...form, newSectionId: event.target.value })}
        />
        <Textarea
          label="Reason"
          rows={2}
          placeholder="Recorded in the audit trail, for example a stream rebalance."
          value={form.reason}
          onChange={(event) => setForm({ ...form, reason: event.target.value })}
        />
      </form>
    </Modal>
  );
}
