'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { SkeletonTable } from '@/components/ui/loading-state';
import { SearchField } from '@/components/ui/search-field';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  ClipboardList,
  FileText,
  Layers,
  Plus,
  RefreshCw,
  Trophy,
} from 'lucide-react';

const RECENT_LIMIT = 8;
const NOT_PROVIDED = '-';

interface Assessment {
  id: string;
  name: string;
  code: string;
  status: string;
  totalMarks: number;
  assessmentType?: { name: string } | null;
  class?: { name: string } | null;
  section?: { name: string } | null;
  subject?: { name: string } | null;
  _count?: { scores: number };
}

interface ModuleLink {
  name: string;
  description: string;
  href: string;
  icon: typeof FileText;
}

const MODULES: ModuleLink[] = [
  {
    name: 'Assessments',
    description: 'Create exams, quizzes and assignments, then enter scores.',
    href: '/dashboard/assessments/list',
    icon: FileText,
  },
  {
    name: 'Evaluation types',
    description: 'Categories such as exam, quiz and continuous assessment.',
    href: '/dashboard/assessments/types',
    icon: Layers,
  },
  {
    name: 'Grading & assessment setup',
    description: 'Grading policies, Ghanaian presets, scales, GPA rules and assessment structures.',
    href: '/dashboard/assessments/grading',
    icon: Trophy,
  },
  {
    name: 'Continuous assessment',
    description: 'View per-student CA performance across all published assessments.',
    href: '/dashboard/continuous-assessment',
    icon: BarChart3,
  },
  {
    name: 'Results & report cards',
    description: 'Calculate, approve and publish term results.',
    href: '/dashboard/results',
    icon: BookOpenCheck,
  },
];

export default function AssessmentDashboard() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER'].includes(role));

  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/assessments');
      setAssessments(Array.isArray(data) ? data : []);
    } catch (err) {
      setAssessments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void load();
  }, [activeSchoolId, load]);

  const published = assessments.filter((item) => item.status === 'PUBLISHED').length;
  const draft = assessments.filter((item) => item.status === 'DRAFT').length;
  const scored = assessments.reduce((sum, item) => sum + (item._count?.scores ?? 0), 0);

  const recent = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return assessments
      .filter((assessment) => {
        if (!needle) return true;
        return (
          assessment.name.toLowerCase().includes(needle) ||
          assessment.code.toLowerCase().includes(needle) ||
          (assessment.subject?.name ?? '').toLowerCase().includes(needle) ||
          (assessment.class?.name ?? '').toLowerCase().includes(needle) ||
          (assessment.assessmentType?.name ?? '').toLowerCase().includes(needle)
        );
      })
      .slice(0, RECENT_LIMIT);
  }, [assessments, search]);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Assessments"
        title="Examination hub"
        description="Assessment setup, score entry, grading and result publication."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              disabled={loading}
              leftIcon={<RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
            {canManage && (
              <Link href="/dashboard/assessments/list">
                <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                  New assessment
                </Button>
              </Link>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-overline">Assessments</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{assessments.length}</p>
          <p className="mt-1 text-xs text-muted-foreground">Recorded in this school</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Draft</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{draft}</p>
          <p className="mt-1 text-xs text-muted-foreground">Still being prepared</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Published</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{published}</p>
          <p className="mt-1 text-xs text-muted-foreground">Visible in results</p>
        </Card>
        <Card className="p-4">
          <p className="text-overline">Scores entered</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{scored}</p>
          <p className="mt-1 text-xs text-muted-foreground">Across every assessment</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MODULES.map((module) => (
          <Link key={module.name} href={module.href} className="group block focus-visible:outline-hidden">
            <Card
              hoverable
              className="h-full p-4 transition-colors group-hover:border-warm-300 group-focus-visible:ring-2 group-focus-visible:ring-ring/40 sm:p-5"
            >
              <div className="flex items-start gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-surface bg-primary text-primary-foreground">
                  <module.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    {module.name}
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {module.description}
                  </p>
                </div>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </div>
            </Card>
          </Link>
        ))}
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Recent assessments
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              The latest assessments created for this school.
            </p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="w-full sm:w-64">
              <SearchField
                value={search}
                onValueChange={setSearch}
                placeholder="Search recent assessments…"
                aria-label="Search recent assessments"
              />
            </div>
            <Link href="/dashboard/assessments/list" className="shrink-0">
              <Button variant="link" size="sm">
                View all
              </Button>
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="p-4 sm:p-5">
            <SkeletonTable rows={5} />
          </div>
        ) : error ? (
          <div className="p-4 sm:p-5">
            <ErrorState
              title="Assessments could not be loaded"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void load()}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : recent.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<ClipboardList className="h-6 w-6" />}
              title={search ? 'No matching assessments' : 'No assessments yet'}
              description={
                search
                  ? 'Clear the search or open the full assessment list.'
                  : 'Create the first assessment, enter scores, then submit and publish it for results.'
              }
              actionButton={
                search ? (
                  <Button variant="outline" onClick={() => setSearch('')}>
                    Clear search
                  </Button>
                ) : canManage ? (
                  <Link href="/dashboard/assessments/list">
                    <Button leftIcon={<Plus className="h-4 w-4" />}>Create assessment</Button>
                  </Link>
                ) : undefined
              }
            />
          </div>
        ) : (
          <TableContainer className="rounded-none border-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Assessment</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead align="right">Marks</TableHead>
                  <TableHead align="right">Scores</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead align="right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((assessment) => (
                  <TableRow key={assessment.id}>
                    <TableCell className="font-medium text-foreground">
                      {assessment.name}
                      <span className="block text-xs text-muted-foreground">
                        {assessment.assessmentType?.name ?? 'Assessment'} ·{' '}
                        <span className="font-mono">{assessment.code}</span>
                      </span>
                    </TableCell>
                    <TableCell>
                      {assessment.class?.name ?? NOT_PROVIDED}
                      {assessment.section?.name ? (
                        <span className="block text-xs text-muted-foreground">
                          {assessment.section.name}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {assessment.subject?.name ?? NOT_PROVIDED}
                    </TableCell>
                    <TableCell align="right">{Number(assessment.totalMarks)}</TableCell>
                    <TableCell align="right" className="text-muted-foreground">
                      {assessment._count?.scores ?? 0}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={assessment.status} />
                    </TableCell>
                    <TableCell align="right">
                      <Link href={`/dashboard/assessments/${assessment.id}/scores`}>
                        <Button
                          variant="outline"
                          size="xs"
                          leftIcon={<BarChart3 className="h-3.5 w-3.5" />}
                        >
                          Scores
                        </Button>
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground sm:px-5">
          <span>Scores must be submitted before an assessment can be published.</span>
          <Link href="/dashboard/results">
            <Button variant="link" size="xs">
              Go to results
            </Button>
          </Link>
        </div>
      </Card>

      {!loading && !error && assessments.length > RECENT_LIMIT && (
        <p className="text-xs text-muted-foreground">
          Showing the {RECENT_LIMIT} most recent assessments. Open the assessment list for the full
          register.
        </p>
      )}
    </div>
  );
}
