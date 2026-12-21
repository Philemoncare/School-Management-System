'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, apiFetchBlob, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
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
import { Award, Download, FileSpreadsheet, GraduationCap } from 'lucide-react';

interface SubjectResult {
  id: string;
  subjectId: string;
  academicYearId: string;
  termId: string | null;
  weightedScore: number;
  percentage: number;
  grade: string;
  gradePoint: number | null;
  remark: string | null;
  subject?: { name?: string; code?: string };
  academicYear?: { name?: string };
  term?: { name?: string } | null;
}

interface OverallResult {
  id: string;
  academicYearId: string;
  termId: string | null;
  totalScore: number;
  averagePercentage: number;
  averageGradePoint: number | null;
  position: number | null;
  totalStudents: number | null;
  remark: string | null;
  academicYear?: { name?: string };
  term?: { name?: string } | null;
  class?: { name?: string } | null;
}

interface ReportCard {
  id: string;
  academicYearId: string;
  termId: string | null;
  gpa: number | null;
  rank: number | null;
  averagePercentage: number | null;
  status: string;
  publishedAt: string | null;
  issueDate: string | null;
  academicYear?: { name?: string };
  term?: { name?: string } | null;
  class?: { name?: string } | null;
}

function periodKey(academicYearId: string, termId: string | null) {
  return `${academicYearId}::${termId ?? 'annual'}`;
}

export default function StudentResultsPage() {
  const { activeSchoolId } = useAuth();
  const [subjectResults, setSubjectResults] = useState<SubjectResult[]>([]);
  const [overallResults, setOverallResults] = useState<OverallResult[]>([]);
  const [reportCards, setReportCards] = useState<ReportCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [period, setPeriod] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [results, cards] = await Promise.all([
        apiFetch('/student/results'),
        apiFetch('/student/report-cards').catch(() => []),
      ]);
      setSubjectResults(Array.isArray(results?.subjectResults) ? results.subjectResults : []);
      setOverallResults(Array.isArray(results?.overallResults) ? results.overallResults : []);
      setReportCards(Array.isArray(cards) ? cards : []);
    } catch (err) {
      setSubjectResults([]);
      setOverallResults([]);
      setReportCards([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    load();
  }, [activeSchoolId, load]);

  const periods = useMemo(() => {
    const map = new Map<string, string>();
    for (const result of [...overallResults, ...subjectResults]) {
      const key = periodKey(result.academicYearId, result.termId);
      if (!map.has(key)) {
        const year = result.academicYear?.name ?? 'Academic year';
        const term = result.term?.name ?? 'Annual';
        map.set(key, `${year} - ${term}`);
      }
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [overallResults, subjectResults]);

  useEffect(() => {
    if (!period && periods.length > 0) setPeriod(periods[0].value);
  }, [period, periods]);

  const visibleSubjects = useMemo(
    () =>
      period
        ? subjectResults.filter((result) => periodKey(result.academicYearId, result.termId) === period)
        : subjectResults,
    [subjectResults, period],
  );

  const activeOverall = useMemo(
    () =>
      period
        ? overallResults.find((result) => periodKey(result.academicYearId, result.termId) === period) ?? null
        : overallResults[0] ?? null,
    [overallResults, period],
  );

  const visibleReportCards = useMemo(
    () =>
      period
        ? reportCards.filter((card) => periodKey(card.academicYearId, card.termId) === period)
        : reportCards,
    [reportCards, period],
  );

  async function downloadReportCard(card: ReportCard) {
    setDownloadingId(card.id);
    try {
      const { blob, filename } = await apiFetchBlob(`/student/report-cards/${card.id}/pdf`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || 'report-card.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Results"
        description="Published subject results, your overall performance and official report cards."
        actions={
          periods.length > 0 ? (
            <div className="w-full sm:w-72">
              <Select
                label="Academic period"
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
                options={periods}
              />
            </div>
          ) : undefined
        }
      />

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={6} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Results could not be loaded"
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
          {activeOverall && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Card className="p-4">
                <p className="text-overline">Average</p>
                <p className="mt-1 text-2xl font-semibold text-foreground">
                  {activeOverall.averagePercentage?.toFixed(1)}%
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {activeOverall.class?.name ?? 'Class'} · {activeOverall.term?.name ?? 'Annual'}
                </p>
              </Card>
              <Card className="p-4">
                <p className="text-overline">GPA</p>
                <p className="mt-1 text-2xl font-semibold text-foreground">
                  {activeOverall.averageGradePoint != null
                    ? activeOverall.averageGradePoint.toFixed(2)
                    : '-'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Average grade point</p>
              </Card>
              <Card className="p-4">
                <p className="text-overline">Position</p>
                <p className="mt-1 text-2xl font-semibold text-foreground">
                  {activeOverall.position != null ? activeOverall.position : '-'}
                  {activeOverall.totalStudents ? (
                    <span className="text-base font-normal text-muted-foreground">
                      {' '}
                      / {activeOverall.totalStudents}
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">In your class</p>
              </Card>
              <Card className="p-4">
                <p className="text-overline">Total score</p>
                <p className="mt-1 text-2xl font-semibold text-foreground">
                  {activeOverall.totalScore?.toFixed(1)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {activeOverall.academicYear?.name ?? 'Academic year'}
                </p>
              </Card>
            </div>
          )}

          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 py-3 sm:px-5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                Subject results
              </h2>
            </div>
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Subject</TableHead>
                    <TableHead>Academic year</TableHead>
                    <TableHead>Term</TableHead>
                    <TableHead align="right">Weighted score</TableHead>
                    <TableHead align="right">Percentage</TableHead>
                    <TableHead>Grade</TableHead>
                    <TableHead>Remark</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleSubjects.length === 0 ? (
                    <TableEmptyRow colSpan={7}>
                      <EmptyState
                        icon={<GraduationCap className="h-6 w-6" />}
                        title="No published results"
                        description="Your school has not published results for this period yet."
                      />
                    </TableEmptyRow>
                  ) : (
                    visibleSubjects.map((result) => (
                      <TableRow key={result.id}>
                        <TableCell className="font-medium text-foreground">
                          {result.subject?.name ?? 'Subject'}
                          {result.subject?.code ? (
                            <span className="ml-1 text-xs text-muted-foreground">
                              ({result.subject.code})
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>{result.academicYear?.name ?? '-'}</TableCell>
                        <TableCell>{result.term?.name ?? 'Annual'}</TableCell>
                        <TableCell align="right">{result.weightedScore?.toFixed(1)}</TableCell>
                        <TableCell align="right">{result.percentage?.toFixed(1)}%</TableCell>
                        <TableCell>
                          <Badge variant="secondary">{result.grade}</Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{result.remark ?? '-'}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 py-3 sm:px-5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <Award className="h-4 w-4" aria-hidden="true" />
                Report cards
              </h2>
            </div>
            {visibleReportCards.length === 0 ? (
              <EmptyState
                icon={<Award className="h-6 w-6" />}
                title="No report cards available"
                description="Official report cards appear here once your school publishes them."
              />
            ) : (
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Academic year</TableHead>
                      <TableHead>Term</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead align="right">Average</TableHead>
                      <TableHead align="right">GPA</TableHead>
                      <TableHead align="right">Rank</TableHead>
                      <TableHead align="right">Download</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleReportCards.map((card) => (
                      <TableRow key={card.id}>
                        <TableCell>{card.academicYear?.name ?? '-'}</TableCell>
                        <TableCell>{card.term?.name ?? 'Annual'}</TableCell>
                        <TableCell>{card.class?.name ?? '-'}</TableCell>
                        <TableCell align="right">
                          {card.averagePercentage != null ? `${card.averagePercentage.toFixed(1)}%` : '-'}
                        </TableCell>
                        <TableCell align="right">
                          {card.gpa != null ? card.gpa.toFixed(2) : '-'}
                        </TableCell>
                        <TableCell align="right">{card.rank ?? '-'}</TableCell>
                        <TableCell align="right">
                          <Button
                            variant="outline"
                            size="xs"
                            isLoading={downloadingId === card.id}
                            onClick={() => downloadReportCard(card)}
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            PDF
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
