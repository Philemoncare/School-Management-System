'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, humanizeStatus } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { Mail, Phone, RefreshCw, Users } from 'lucide-react';

interface TeacherRecord {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  photoUrl?: string | null;
  specialization?: string | null;
}

interface SubjectRef {
  name?: string | null;
  code?: string | null;
}

interface TeacherAssignment {
  id: string;
  designation?: string | null;
  teacher?: TeacherRecord | null;
  subject?: SubjectRef | null;
}

const DESIGNATION_LABELS: Record<string, string> = {
  SUBJECT_TEACHER: 'Subject teacher',
  CLASS_TEACHER: 'Class teacher',
  FORM_MASTER: 'Form master',
  FORM_MISTRESS: 'Form mistress',
  HEAD_OF_DEPARTMENT: 'Head of department',
};

const PAGE_SIZE = 10;

function designationLabel(designation?: string | null) {
  if (!designation) return 'Teacher';
  return DESIGNATION_LABELS[designation] ?? humanizeStatus(designation);
}

function teacherName(teacher?: TeacherRecord | null) {
  if (!teacher) return 'Unnamed teacher';
  const name = [teacher.firstName, teacher.middleName, teacher.lastName]
    .filter(Boolean)
    .join(' ')
    .trim();
  return name || 'Unnamed teacher';
}

function initials(teacher?: TeacherRecord | null) {
  const first = teacher?.firstName?.[0] ?? '';
  const last = teacher?.lastName?.[0] ?? '';
  return `${first}${last}`.toUpperCase() || 'T';
}

export default function StudentTeachers() {
  const { activeSchoolId } = useAuth();
  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [designation, setDesignation] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setAssignments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/student/teachers');
      setAssignments(Array.isArray(data) ? data : []);
    } catch (err) {
      setAssignments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const designationOptions = useMemo(() => {
    const values = new Set<string>();
    for (const assignment of assignments) {
      if (assignment.designation) values.add(assignment.designation);
    }
    return Array.from(values).sort();
  }, [assignments]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return assignments.filter((assignment) => {
      if (designation && assignment.designation !== designation) return false;
      if (!needle) return true;
      const haystack = [
        teacherName(assignment.teacher),
        assignment.teacher?.email,
        assignment.teacher?.specialization,
        assignment.subject?.name,
        assignment.subject?.code,
        designationLabel(assignment.designation),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [assignments, designation, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const activeFilterCount = (search.trim() ? 1 : 0) + (designation ? 1 : 0);

  function resetFilters() {
    setSearch('');
    setDesignation('');
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Learning"
        title="My teachers"
        description="The teachers assigned to your section, with the subject each of them teaches."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            isLoading={loading}
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
        }
      />

      {loading ? (
        <SkeletonTable rows={6} />
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Teachers could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : assignments.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No teachers assigned yet"
            description="Teachers appear here once your school assigns them to your section."
          />
        </Card>
      ) : (
        <>
          <FilterBar activeCount={activeFilterCount} onReset={resetFilters}>
            <div className="sm:w-72">
              <SearchField
                value={search}
                onValueChange={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
                debounceMs={250}
                placeholder="Search teacher, subject or specialisation…"
                aria-label="Search teachers"
              />
            </div>
            <div className="sm:w-60">
              <Select
                label="Role"
                value={designation}
                onChange={(event) => {
                  setDesignation(event.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All roles' },
                  ...designationOptions.map((value) => ({
                    value,
                    label: designationLabel(value),
                  })),
                ]}
              />
            </div>
          </FilterBar>

          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Teacher</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Contact</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 ? (
                  <TableEmptyRow colSpan={4}>
                    <EmptyState
                      title="No teachers match your search"
                      description="Try a different name, subject or role."
                      actionButton={
                        <Button variant="outline" size="sm" onClick={resetFilters}>
                          Clear search and filters
                        </Button>
                      }
                    />
                  </TableEmptyRow>
                ) : (
                  visible.map((assignment) => {
                    const teacher = assignment.teacher;
                    return (
                      <TableRow key={assignment.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            {teacher?.photoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={teacher.photoUrl}
                                alt=""
                                className="h-9 w-9 shrink-0 rounded-full border border-border object-cover"
                              />
                            ) : (
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                                {initials(teacher)}
                              </span>
                            )}
                            <div className="min-w-0">
                              <p className="font-medium text-foreground">{teacherName(teacher)}</p>
                              {teacher?.specialization && (
                                <p className="text-xs text-muted-foreground">{teacher.specialization}</p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <p className="font-medium text-foreground">{assignment.subject?.name || 'Not provided'}</p>
                          {assignment.subject?.code && (
                            <p className="text-xs text-muted-foreground">{assignment.subject.code}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{designationLabel(assignment.designation)}</Badge>
                        </TableCell>
                        <TableCell>
                          {teacher?.email || teacher?.phone ? (
                            <div className="space-y-1 text-xs text-muted-foreground">
                              {teacher.email && (
                                <a
                                  href={`mailto:${teacher.email}`}
                                  className="flex items-center gap-1.5 hover:text-foreground hover:underline"
                                >
                                  <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span className="truncate">{teacher.email}</span>
                                </a>
                              )}
                              {teacher.phone && (
                                <a
                                  href={`tel:${teacher.phone}`}
                                  className="flex items-center gap-1.5 hover:text-foreground hover:underline"
                                >
                                  <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span className="truncate">{teacher.phone}</span>
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">Not provided</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </TableContainer>

          <Pagination
            page={safePage}
            pageSize={pageSize}
            total={filtered.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            pageSizeOptions={[10, 25, 50]}
          />
        </>
      )}
    </div>
  );
}
