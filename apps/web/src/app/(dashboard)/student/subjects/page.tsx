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
import { LoadingSpinner } from '@/components/ui/loading-state';
import { SearchField } from '@/components/ui/search-field';
import { BookOpen, RefreshCw, User } from 'lucide-react';

interface TeacherRef {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
}

interface SubjectTeacherAssignment {
  id: string;
  designation?: string | null;
  teacher?: TeacherRef | null;
}

interface ClassSubject {
  id: string;
  subject?: {
    name?: string | null;
    code?: string | null;
    description?: string | null;
    teacherAssignments?: SubjectTeacherAssignment[] | null;
  } | null;
}

const DESIGNATION_LABELS: Record<string, string> = {
  SUBJECT_TEACHER: 'Subject teacher',
  CLASS_TEACHER: 'Class teacher',
  FORM_MASTER: 'Form master',
  FORM_MISTRESS: 'Form mistress',
  HEAD_OF_DEPARTMENT: 'Head of department',
};

const NOT_PROVIDED = 'Not provided';

function designationLabel(designation?: string | null) {
  if (!designation) return 'Teacher';
  return DESIGNATION_LABELS[designation] ?? humanizeStatus(designation);
}

function teacherName(teacher?: TeacherRef | null) {
  if (!teacher) return 'Unnamed teacher';
  const name = [teacher.firstName, teacher.middleName, teacher.lastName]
    .filter(Boolean)
    .join(' ')
    .trim();
  return name || 'Unnamed teacher';
}

export default function StudentSubjects() {
  const { activeSchoolId } = useAuth();
  const [subjects, setSubjects] = useState<ClassSubject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setSubjects([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/student/subjects');
      setSubjects(Array.isArray(data) ? data : []);
    } catch (err) {
      setSubjects([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return subjects;
    return subjects.filter((item) => {
      const assignments = item.subject?.teacherAssignments ?? [];
      const haystack = [
        item.subject?.name,
        item.subject?.code,
        item.subject?.description,
        ...assignments.map((assignment) => teacherName(assignment.teacher)),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [search, subjects]);

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Learning"
        title="My subjects"
        description="The subjects attached to your class and section, with the teachers assigned to each one."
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
        <Card className="p-4 sm:p-6">
          <LoadingSpinner label="Loading your subjects…" />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Subjects could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : subjects.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="No subjects assigned yet"
            description="Your class subjects will appear here once your school has enrolled you in a class and assigned subjects to it."
          />
        </Card>
      ) : (
        <>
          <FilterBar
            activeCount={search.trim() ? 1 : 0}
            onReset={() => setSearch('')}
            resetLabel="Clear search"
          >
            <div className="sm:w-80">
              <SearchField
                value={search}
                onValueChange={setSearch}
                debounceMs={250}
                placeholder="Search subject, code or teacher…"
                aria-label="Search subjects"
              />
            </div>
            <p className="text-sm text-muted-foreground sm:pb-2.5">
              {filtered.length} of {subjects.length} {subjects.length === 1 ? 'subject' : 'subjects'}
            </p>
          </FilterBar>

          {filtered.length === 0 ? (
            <Card className="p-4 sm:p-6">
              <EmptyState
                title="No subjects match your search"
                description="Try a different subject name, code or teacher."
                actionButton={
                  <Button variant="outline" size="sm" onClick={() => setSearch('')}>
                    Clear search
                  </Button>
                }
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filtered.map((item) => {
                const assignments = item.subject?.teacherAssignments ?? [];
                return (
                  <Card key={item.id} className="flex flex-col gap-4 p-4 sm:p-5">
                    <div className="flex items-start gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground">
                        <BookOpen className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-base font-semibold leading-snug text-foreground">
                          {item.subject?.name || NOT_PROVIDED}
                        </h2>
                        {item.subject?.code && (
                          <Badge variant="outline" className="mt-1">
                            {item.subject.code}
                          </Badge>
                        )}
                      </div>
                    </div>

                    {item.subject?.description && (
                      <p className="text-sm leading-relaxed text-muted-foreground">
                        {item.subject.description}
                      </p>
                    )}

                    <div className="mt-auto space-y-2 border-t border-border pt-3">
                      <p className="text-overline">Assigned teachers</p>
                      {assignments.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No teachers assigned yet.</p>
                      ) : (
                        <ul className="space-y-2">
                          {assignments.map((assignment) => (
                            <li key={assignment.id} className="flex items-center gap-2">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                                <User className="h-3.5 w-3.5" aria-hidden="true" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm text-foreground">
                                  {teacherName(assignment.teacher)}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {designationLabel(assignment.designation)}
                                </p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
