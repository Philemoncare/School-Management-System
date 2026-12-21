'use client';

import React, { useEffect, useState } from 'react';
import { ClipboardList, RefreshCw, Calendar, FileText, CheckCircle, Clock } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { useChild } from '@/context/child-context';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable } from '@/components/ui/loading-state';

interface Assignment {
  id: string;
  title: string;
  description?: string | null;
  dueDate?: string | null;
  status: string;
  subject?: { name?: string; code?: string } | null;
  submissions?: Array<{ id: string; status: string; submittedAt?: string }>;
}

export default function ParentAssignments() {
  const { activeChild, loading: childLoading } = useChild();
  const { activeSchoolId } = useAuth();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  async function load() {
    if (!activeChild || !activeSchoolId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const data = await apiFetch(`/parent/children/${activeChild.id}/assignments`);
      setAssignments(Array.isArray(data) ? data : []);
    } catch (err) {
      setAssignments([]);
      if (err instanceof ApiError && err.isPermissionDenied()) setDenied(true);
      else setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [activeChild, activeSchoolId]);

  if (childLoading || loading) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <SkeletonTable rows={4} />
      </div>
    );
  }

  if (denied) {
    return (
      <div className="mx-auto w-full max-w-content px-4 py-6 sm:px-6 lg:px-8">
        <ErrorState title="Access denied" description="You do not have permission to view this child's assignments." />
      </div>
    );
  }

  const submitted = assignments.filter((a) => a.submissions && a.submissions.length > 0);
  const pending = assignments.filter((a) => !a.submissions || a.submissions.length === 0);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-foreground sm:text-2xl">
            <ClipboardList className="h-5 w-5 text-forest-700" />
            Assignments
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Class assignments and homework for {activeChild?.firstName || 'your child'}.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} leftIcon={<RefreshCw className="h-4 w-4" />}>
          Refresh
        </Button>
      </div>

      {error ? (
        <ErrorState title="Could not load assignments" description={error} action={<Button variant="outline" size="sm" onClick={() => void load()}>Try again</Button>} />
      ) : assignments.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ClipboardList className="h-6 w-6" />}
            title="No assignments"
            description="There are no class assignments recorded for this student's current enrollment."
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-xs font-medium text-muted-foreground">Total</p>
              <p className="mt-1 text-2xl font-bold text-foreground">{assignments.length}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-medium text-muted-foreground">Submitted</p>
              <p className="mt-1 text-2xl font-bold text-forest-700">{submitted.length}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-medium text-muted-foreground">Pending</p>
              <p className="mt-1 text-2xl font-bold text-warning-700">{pending.length}</p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {assignments.map((assignment) => {
              const submission = assignment.submissions?.[0];
              const isOverdue = assignment.dueDate && new Date(assignment.dueDate) < new Date() && !submission;
              return (
                <Card key={assignment.id} className="flex flex-col justify-between p-5">
                  <div>
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <Badge variant="info">{assignment.subject?.name || 'Subject'}</Badge>
                      {submission ? (
                        <Badge variant="success">
                          <CheckCircle className="mr-1 h-3 w-3" /> Submitted
                        </Badge>
                      ) : isOverdue ? (
                        <Badge variant="error">
                          <Clock className="mr-1 h-3 w-3" /> Overdue
                        </Badge>
                      ) : (
                        <Badge variant="warning">Pending</Badge>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-foreground">{assignment.title}</h3>
                    {assignment.description && (
                      <p className="mt-1 text-sm text-muted-foreground line-clamp-3">{assignment.description}</p>
                    )}
                    {assignment.dueDate && (
                      <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                        <Calendar className="h-3 w-3" />
                        Due: {new Date(assignment.dueDate).toLocaleDateString()}
                      </p>
                    )}
                  </div>
                  {submission && (
                    <div className="mt-3 rounded-surface bg-muted p-2 text-xs text-muted-foreground">
                      <FileText className="mr-1 inline h-3 w-3" />
                      Submitted {submission.submittedAt ? new Date(submission.submittedAt).toLocaleDateString() : ''}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
