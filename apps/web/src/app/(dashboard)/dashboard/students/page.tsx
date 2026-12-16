'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ChevronRight,
  CreditCard,
  Download,
  GraduationCap,
  Plus,
  RefreshCw,
  Upload,
  Users,
} from 'lucide-react';
import { apiFetch, apiFetchBlob, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';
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

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'APPLICANT', label: 'Applicant' },
  { value: 'ADMITTED', label: 'Admitted' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'TRANSFERRED', label: 'Transferred' },
  { value: 'GRADUATED', label: 'Graduated' },
  { value: 'WITHDRAWN', label: 'Withdrawn' },
  { value: 'DECEASED', label: 'Deceased' },
];

const ENROLLMENT_OPTIONS = [
  { value: '', label: 'Any enrollment' },
  { value: 'ENROLLED', label: 'Enrolled' },
  { value: 'NOT_ENROLLED', label: 'Not enrolled' },
];

interface NamedRef {
  id: string;
  name: string;
}

interface StudentRow {
  id: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  studentNumber: string;
  admissionNumber?: string | null;
  photoUrl?: string | null;
  status: string;
  gender?: string | null;
  user?: { id: string; email?: string | null; isActive?: boolean } | null;
  guardians?: Array<{ guardianId: string }>;
  currentEnrollment?: {
    class?: { name: string } | null;
    section?: { name: string } | null;
    academicYear?: { name: string } | null;
  } | null;
}

interface ListMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const EMPTY_META: ListMeta = { total: 0, page: 1, limit: 25, totalPages: 1 };

function studentName(student: StudentRow) {
  return [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ');
}

export default function StudentsListPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canCreate = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST'].includes(role),
  );
  const canPrintIdCards = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [items, setItems] = useState<StudentRow[]>([]);
  const [meta, setMeta] = useState<ListMeta>(EMPTY_META);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [classId, setClassId] = useState('');
  const [academicYearId, setAcademicYearId] = useState('');
  const [enrollment, setEnrollment] = useState('');

  const [classes, setClasses] = useState<NamedRef[]>([]);
  const [years, setYears] = useState<NamedRef[]>([]);
  const [referenceLoading, setReferenceLoading] = useState(true);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  // Debounce typing so each keystroke does not issue a request.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadReference = useCallback(async () => {
    setReferenceLoading(true);
    try {
      const [classData, yearData] = await Promise.all([
        apiFetch('/classes').catch(() => []),
        apiFetch('/academic-years').catch(() => []),
      ]);
      const classList: any[] = Array.isArray(classData) ? classData : [];
      const yearList: any[] = Array.isArray(yearData) ? yearData : [];
      setClasses(classList.map((item) => ({ id: item.id, name: item.name })));
      setYears(yearList.map((item) => ({ id: item.id, name: item.name })));
    } finally {
      setReferenceLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadReference();
  }, [activeSchoolId, loadReference]);

  const buildQuery = useCallback(
    (includePaging: boolean) => {
      const params = new URLSearchParams();
      if (includePaging) {
        params.set('page', String(page));
        params.set('limit', String(pageSize));
      }
      if (search) params.set('search', search);
      if (status) params.set('status', status);
      if (classId) params.set('classId', classId);
      if (academicYearId) params.set('academicYearId', academicYearId);
      if (enrollment) params.set('enrollment', enrollment);
      return params;
    },
    [page, pageSize, search, status, classId, academicYearId, enrollment],
  );

  const loadStudents = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result: any = await apiFetch(`/students?${buildQuery(true).toString()}`);
      setItems(Array.isArray(result?.items) ? (result.items as StudentRow[]) : []);
      setMeta({ ...EMPTY_META, limit: pageSize, ...(result?.meta ?? {}) });
    } catch (err) {
      setItems([]);
      setMeta(EMPTY_META);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [buildQuery, pageSize]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadStudents();
  }, [activeSchoolId, loadStudents]);

  // Any filter change must restart at page 1, otherwise a narrow filter can
  // leave the table stranded on a page that no longer exists.
  useEffect(() => {
    setPage(1);
  }, [search, status, classId, academicYearId, enrollment]);

  const activeFilters =
    (search ? 1 : 0) +
    (status ? 1 : 0) +
    (classId ? 1 : 0) +
    (academicYearId ? 1 : 0) +
    (enrollment ? 1 : 0);

  function resetFilters() {
    setSearchInput('');
    setSearch('');
    setStatus('');
    setClassId('');
    setAcademicYearId('');
    setEnrollment('');
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const { blob, filename } = await apiFetchBlob(`/students/export?${buildQuery(false).toString()}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || `students-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showFeedback('SUCCESS', 'Student register exported.');
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Students"
        title="Student directory"
        description="Every registered student with their current class placement, status and portal account. Search, filter and export the register for this school."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadStudents()}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void exportCsv()}
              isLoading={exporting}
              leftIcon={<Download className="h-4 w-4" />}
            >
              Export CSV
            </Button>
            {canPrintIdCards ? (
              <Link href="/dashboard/id-cards">
                <Button variant="outline" size="sm" leftIcon={<CreditCard className="h-4 w-4" />}>
                  ID cards
                </Button>
              </Link>
            ) : null}
            {canCreate ? (
              <>
                <Link href="/dashboard/students/import">
                  <Button variant="outline" size="sm" leftIcon={<Upload className="h-4 w-4" />}>
                    Import
                  </Button>
                </Link>
                <Link href="/dashboard/students/new">
                  <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                    Register student
                  </Button>
                </Link>
              </>
            ) : null}
          </>
        }
      />

      <FilterBar activeCount={activeFilters} onReset={resetFilters}>
        <SearchField
          value={searchInput}
          onValueChange={setSearchInput}
          placeholder="Name, student number or admission number"
          aria-label="Search students"
          containerClassName="sm:w-72"
        />
        <div className="w-full sm:w-52">
          <Select
            label="Class"
            value={classId}
            loading={referenceLoading}
            searchable={classes.length > 10}
            onChange={(event) => setClassId(event.target.value)}
            options={[
              { value: '', label: 'All classes' },
              ...classes.map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
        </div>
        <div className="w-full sm:w-52">
          <Select
            label="Academic year"
            value={academicYearId}
            loading={referenceLoading}
            searchable={years.length > 10}
            onChange={(event) => setAcademicYearId(event.target.value)}
            options={[
              { value: '', label: 'All years' },
              ...years.map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
        </div>
        <div className="w-full sm:w-44">
          <Select
            label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            options={STATUS_OPTIONS}
          />
        </div>
        <div className="w-full sm:w-44">
          <Select
            label="Enrollment"
            value={enrollment}
            onChange={(event) => setEnrollment(event.target.value)}
            options={ENROLLMENT_OPTIONS}
          />
        </div>
      </FilterBar>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="p-4 sm:p-6">
              <SkeletonTable rows={8} />
            </div>
          ) : error ? (
            <ErrorState
              title="The student directory could not be loaded"
              description={error}
              action={
                <Button variant="outline" onClick={() => void loadStudents()}>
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
                    <TableHead>Numbers</TableHead>
                    <TableHead>Class placement</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Guardians</TableHead>
                    <TableHead align="right">Profile</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      {activeFilters > 0 ? (
                        <EmptyState
                          title="No students match your filters"
                          description="Clear the search or filters to see the full register."
                          actionButton={
                            <Button variant="outline" onClick={resetFilters}>
                              Clear filters
                            </Button>
                          }
                        />
                      ) : (
                        <EmptyState
                          icon={<Users className="h-6 w-6" />}
                          title="No students registered yet"
                          description="Register the first student, or import a list, to start building class lists, attendance and billing."
                          actionButton={
                            canCreate ? (
                              <div className="flex flex-wrap items-center justify-center gap-2">
                                <Link href="/dashboard/students/new">
                                  <Button leftIcon={<Plus className="h-4 w-4" />}>
                                    Register student
                                  </Button>
                                </Link>
                                <Link href="/dashboard/students/import">
                                  <Button variant="outline" leftIcon={<Upload className="h-4 w-4" />}>
                                    Import a list
                                  </Button>
                                </Link>
                              </div>
                            ) : undefined
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    items.map((student) => {
                      const placement = student.currentEnrollment;
                      const classLabel = placement?.class
                        ? `${placement.class.name}${placement.section ? ` · ${placement.section.name}` : ''}`
                        : 'Not enrolled';
                      return (
                        <TableRow key={student.id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              {student.photoUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={student.photoUrl}
                                  alt={studentName(student)}
                                  className="h-9 w-9 shrink-0 rounded-full border border-border bg-muted object-cover"
                                />
                              ) : (
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                                  <GraduationCap className="h-4 w-4" aria-hidden="true" />
                                </span>
                              )}
                              <div className="min-w-0">
                                <p className="truncate font-medium text-foreground">
                                  {studentName(student)}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {student.gender || 'Gender not recorded'}
                                  {student.user?.email ? ` · ${student.user.email}` : ''}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <p className="font-mono text-xs text-foreground">
                              {student.studentNumber}
                            </p>
                            <p className="font-mono text-xs text-muted-foreground">
                              {student.admissionNumber || 'No admission number'}
                            </p>
                          </TableCell>
                          <TableCell>
                            <p
                              className={
                                placement?.class
                                  ? 'text-sm text-foreground'
                                  : 'text-sm text-muted-foreground'
                              }
                            >
                              {classLabel}
                            </p>
                            {placement?.academicYear?.name ? (
                              <p className="text-xs text-muted-foreground">
                                {placement.academicYear.name}
                              </p>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={student.status} />
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {student.guardians?.length
                              ? `${student.guardians.length} linked`
                              : 'None linked'}
                          </TableCell>
                          <TableCell align="right">
                            <Link
                              href={`/dashboard/students/${student.id}`}
                              aria-label={`Open the profile of ${studentName(student)}`}
                            >
                              <Button
                                variant="ghost"
                                size="sm"
                                rightIcon={<ChevronRight className="h-4 w-4" />}
                              >
                                Open
                              </Button>
                            </Link>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {!loading && !error && meta.total > 0 ? (
        <Pagination
          page={meta.page}
          pageSize={meta.limit}
          total={meta.total}
          isLoading={loading}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      ) : null}
    </div>
  );
}
