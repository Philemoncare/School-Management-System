'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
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
import { BarChart3, Download, Eye, Filter, RefreshCw } from 'lucide-react';

interface AcademicYear {
  id: string;
  name: string;
  isCurrent: boolean;
}

interface Term {
  id: string;
  name: string;
}

interface ClassOption {
  id: string;
  name: string;
}

interface SectionOption {
  id: string;
  name: string;
}

interface SubjectOption {
  id: string;
  name: string;
  code: string;
}

interface AssessmentInfo {
  id: string;
  name: string;
  code: string;
  typeName: string;
  category: string;
  totalMarks: number;
  weight: number;
  status: string;
  componentCount: number;
}

interface StudentAssessmentBreakdown {
  assessmentId: string;
  assessmentName: string;
  assessmentCode: string;
  typeName: string;
  category: string;
  totalMarks: number;
  weight: number;
  status: string;
  studentStatus: 'COMPLETED' | 'PARTIAL' | 'MISSING' | 'ABSENT' | 'EXCUSED' | 'EXEMPTED';
  rawScore: number | null;
  maximumScore: number;
  percentage: number | null;
}

interface StudentCaSummary {
  totalAssessments: number;
  completed: number;
  missing: number;
  absent: number;
  excused: number;
  exempted: number;
  totalRawScore: number;
  totalMaximumScore: number;
  caPercentage: number | null;
  completionStatus: 'COMPLETE' | 'INCOMPLETE' | 'NOT_STARTED';
}

interface StudentCaCompilation {
  studentId: string;
  studentName: string;
  studentNumber: string | null;
  enrollmentId: string;
  assessments: StudentAssessmentBreakdown[];
  summary: StudentCaSummary;
}

interface CaCompilationData {
  academicYear: { id: string; name: string };
  term: { id: string } | null;
  class: { id: string; name: string };
  section: { id: string } | null;
  subject: { id: string; name: string; code: string };
  assessments: AssessmentInfo[];
  students: StudentCaCompilation[];
  summary: {
    totalAssessments: number;
    totalStudents: number;
    studentsWithCompleteCA: number;
    studentsWithPartialCA: number;
    studentsWithNoCA: number;
    completionRate: number;
  };
}

const STATUS_BADGE: Record<string, { variant: 'neutral' | 'info' | 'success' | 'warning' | 'error'; label: string }> = {
  COMPLETED: { variant: 'success', label: 'Completed' },
  PARTIAL: { variant: 'warning', label: 'Partial' },
  MISSING: { variant: 'error', label: 'Missing' },
  ABSENT: { variant: 'warning', label: 'Absent' },
  EXCUSED: { variant: 'info', label: 'Excused' },
  EXEMPTED: { variant: 'neutral', label: 'Exempted' },
};

const COMPLETION_BADGE: Record<string, { variant: 'neutral' | 'success' | 'warning' | 'error'; label: string }> = {
  COMPLETE: { variant: 'success', label: 'Complete' },
  INCOMPLETE: { variant: 'warning', label: 'Incomplete' },
  NOT_STARTED: { variant: 'error', label: 'Not Started' },
};

export default function ContinuousAssessmentPage() {
  const { activeSchoolId } = useAuth();

  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [sections, setSections] = useState<SectionOption[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);

  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedTermId, setSelectedTermId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<CaCompilationData | null>(null);
  const [error, setError] = useState('');

  const [viewingStudent, setViewingStudent] = useState<StudentCaCompilation | null>(null);

  // Load reference data
  useEffect(() => {
    if (!activeSchoolId) return;

    Promise.all([
      apiFetch('/academic-years').catch(() => []),
      apiFetch('/classes').catch(() => []),
      apiFetch('/subjects').catch(() => []),
    ]).then(([yearsData, classesData, subjectsData]) => {
      const years = Array.isArray(yearsData) ? yearsData : (yearsData as any)?.items || [];
      const classes = Array.isArray(classesData) ? classesData : [];
      const subjects = Array.isArray(subjectsData) ? subjectsData : [];

      setAcademicYears(years);
      setClasses(classes.map((c: any) => ({ id: c.id, name: c.name })));
      setSubjects(subjects.map((s: any) => ({ id: s.id, name: s.name, code: s.code || '' })));

      const currentYear = years.find((y: AcademicYear) => y.isCurrent);
      if (currentYear) setSelectedYearId(currentYear.id);
    }).catch(() => {});
  }, [activeSchoolId]);

  // Load terms when year changes
  useEffect(() => {
    if (!selectedYearId) {
      setTerms([]);
      return;
    }

    apiFetch(`/academic-terms/by-year/${selectedYearId}`)
      .then((data: any) => {
        const termsList = Array.isArray(data) ? data : [];
        setTerms(termsList.map((t: any) => ({ id: t.id, name: t.name })));
      })
      .catch(() => setTerms([]));
  }, [selectedYearId]);

  // Load sections when class changes
  useEffect(() => {
    if (!selectedClassId) {
      setSections([]);
      setSelectedSectionId('');
      return;
    }

    apiFetch(`/sections/by-class/${selectedClassId}`)
      .then((data: any) => {
        const sectionsList = Array.isArray(data) ? data : [];
        setSections(sectionsList.map((s: any) => ({ id: s.id, name: s.name })));
      })
      .catch(() => setSections([]));
  }, [selectedClassId]);

  const canLoad = selectedYearId && selectedClassId && selectedSubjectId;

  const loadCaCompilation = useCallback(async () => {
    if (!canLoad) return;

    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        academicYearId: selectedYearId,
        classId: selectedClassId,
        subjectId: selectedSubjectId,
      });
      if (selectedTermId) params.set('termId', selectedTermId);
      if (selectedSectionId) params.set('sectionId', selectedSectionId);

      const result = await apiFetch(`/assessments/ca-compilation?${params}`);
      setData(result as CaCompilationData);
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [canLoad, selectedYearId, selectedTermId, selectedClassId, selectedSectionId, selectedSubjectId]);

  useEffect(() => {
    if (canLoad) {
      void loadCaCompilation();
    } else {
      setData(null);
    }
  }, [canLoad, loadCaCompilation]);

  const handleExport = () => {
    if (!data) return;

    const headers = [
      'Student Name',
      'Student Number',
      'Total Assessments',
      'Completed',
      'Missing',
      'Absent',
      'CA Score',
      'CA Maximum',
      'CA Percentage',
      'Status',
    ];

    const rows = data.students.map((s) => [
      s.studentName,
      s.studentNumber || '',
      s.summary.totalAssessments,
      s.summary.completed,
      s.summary.missing,
      s.summary.absent,
      s.summary.totalRawScore,
      s.summary.totalMaximumScore,
      s.summary.caPercentage !== null ? `${s.summary.caPercentage}%` : '',
      s.summary.completionStatus,
    ]);

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ca-compilation-${data.class.name}-${data.subject.code || data.subject.name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Continuous Assessment"
        description="Track student performance across published CA assessments. Only assessments that have been published are included, so these figures align with the result calculation engine."
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadCaCompilation()}
              disabled={!canLoad || loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {data && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleExport}
                leftIcon={<Download className="h-4 w-4" />}
              >
                Export CSV
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <CardContent className="p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Filter className="h-4 w-4" />
            Select academic period, class and subject to view CA compilation
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              label="Academic Year"
              value={selectedYearId}
              onChange={(e) => {
                setSelectedYearId(e.target.value);
                setSelectedTermId('');
              }}
              options={[
                { value: '', label: 'Select year' },
                ...academicYears.map((y) => ({ value: y.id, label: y.name })),
              ]}
            />
            <Select
              label="Term"
              value={selectedTermId}
              onChange={(e) => setSelectedTermId(e.target.value)}
              options={[
                { value: '', label: 'All terms' },
                ...terms.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
            <Select
              label="Class"
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setSelectedSectionId('');
              }}
              options={[
                { value: '', label: 'Select class' },
                ...classes.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
            <Select
              label="Section"
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
              options={[
                { value: '', label: 'All sections' },
                ...sections.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <Select
              label="Subject"
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              options={[
                { value: '', label: 'Select subject' },
                ...subjects.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {loading && (
        <Card>
          <CardContent className="p-5">
            <SkeletonTable rows={8} />
          </CardContent>
        </Card>
      )}

      {error && (
        <Card>
          <CardContent className="p-5">
            <EmptyState
              title="Error loading CA compilation"
              description={error}
              actionButton={
                <Button variant="outline" size="sm" onClick={() => void loadCaCompilation()}>
                  Try again
                </Button>
              }
            />
          </CardContent>
        </Card>
      )}

      {data && !loading && (
        <>
          <Card>
            <CardContent className="p-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-border p-4">
                  <div className="text-sm text-muted-foreground">Total Assessments</div>
                  <div className="mt-1 text-2xl font-semibold">{data.summary.totalAssessments}</div>
                </div>
                <div className="rounded-lg border border-border p-4">
                  <div className="text-sm text-muted-foreground">Total Students</div>
                  <div className="mt-1 text-2xl font-semibold">{data.summary.totalStudents}</div>
                </div>
                <div className="rounded-lg border border-border p-4">
                  <div className="text-sm text-muted-foreground">Completion Rate</div>
                  <div className="mt-1 text-2xl font-semibold">{data.summary.completionRate}%</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {data.summary.studentsWithCompleteCA} complete, {data.summary.studentsWithPartialCA} partial
                  </div>
                </div>
                <div className="rounded-lg border border-border p-4">
                  <div className="text-sm text-muted-foreground">Class / Subject</div>
                  <div className="mt-1 text-lg font-semibold">{data.class.name}</div>
                  <div className="text-sm text-muted-foreground">{data.subject.name}</div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              <div className="border-b border-border px-5 py-3">
                <h3 className="flex items-center gap-2 text-base font-semibold">
                  <BarChart3 className="h-4 w-4 text-muted-foreground" />
                  Student CA Performance
                </h3>
                <p className="text-xs text-muted-foreground">
                  {data.students.length} student{data.students.length !== 1 ? 's' : ''} enrolled
                </p>
              </div>

              {data.students.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    title="No students found"
                    description="No students are enrolled in this class for the selected period."
                  />
                </div>
              ) : (
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Student</TableHead>
                        <TableHead>Number</TableHead>
                        <TableHead>Completed</TableHead>
                        <TableHead>Missing</TableHead>
                        <TableHead>CA Score</TableHead>
                        <TableHead>CA %</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.students.map((student) => {
                        const completionBadge = COMPLETION_BADGE[student.summary.completionStatus];
                        return (
                          <TableRow key={student.studentId}>
                            <TableCell className="font-medium">{student.studentName}</TableCell>
                            <TableCell>{student.studentNumber || '-'}</TableCell>
                            <TableCell>
                              <span className="text-success-600">{student.summary.completed}</span>
                              <span className="text-muted-foreground">/{student.summary.totalAssessments}</span>
                            </TableCell>
                            <TableCell>
                              {student.summary.missing > 0 ? (
                                <span className="text-danger-600">{student.summary.missing}</span>
                              ) : (
                                <span className="text-muted-foreground">0</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {student.summary.totalRawScore}
                              <span className="text-muted-foreground">/{student.summary.totalMaximumScore}</span>
                            </TableCell>
                            <TableCell>
                              {student.summary.caPercentage !== null ? (
                                <span className="font-medium">{student.summary.caPercentage}%</span>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <Badge variant={completionBadge.variant}>{completionBadge.label}</Badge>
                            </TableCell>
                            <TableCell>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setViewingStudent(student)}
                                leftIcon={<Eye className="h-4 w-4" />}
                              >
                                View
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {!canLoad && !loading && !error && (
        <Card>
          <CardContent className="p-5">
            <EmptyState
              title="Select filters to view CA compilation"
              description="Choose an academic year, class, and subject to view continuous assessment data."
            />
          </CardContent>
        </Card>
      )}

      <Modal
        isOpen={!!viewingStudent}
        onClose={() => setViewingStudent(null)}
        title={`CA Breakdown: ${viewingStudent?.studentName || ''}`}
        size="lg"
      >
        {viewingStudent && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 text-sm">
              <div>
                <span className="font-medium">Student Number:</span>{' '}
                {viewingStudent.studentNumber || '-'}
              </div>
              <div>
                <span className="font-medium">Completion:</span>{' '}
                <Badge variant={COMPLETION_BADGE[viewingStudent.summary.completionStatus].variant}>
                  {COMPLETION_BADGE[viewingStudent.summary.completionStatus].label}
                </Badge>
              </div>
              <div>
                <span className="font-medium">CA Score:</span>{' '}
                {viewingStudent.summary.totalRawScore}/{viewingStudent.summary.totalMaximumScore}
              </div>
              <div>
                <span className="font-medium">CA Percentage:</span>{' '}
                {viewingStudent.summary.caPercentage !== null
                  ? `${viewingStudent.summary.caPercentage}%`
                  : '-'}
              </div>
            </div>

            <div className="border-t border-border pt-4">
              <h4 className="mb-3 text-sm font-semibold">Assessment Breakdown</h4>
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Assessment</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Score</TableHead>
                      <TableHead>%</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {viewingStudent.assessments.map((a) => {
                      const statusBadge = STATUS_BADGE[a.studentStatus];
                      return (
                        <TableRow key={a.assessmentId}>
                          <TableCell className="font-medium">{a.assessmentName}</TableCell>
                          <TableCell>{a.typeName}</TableCell>
                          <TableCell>
                            {a.rawScore !== null ? (
                              <>
                                {a.rawScore}/{a.maximumScore}
                              </>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {a.percentage !== null ? (
                              <span className="font-medium">{a.percentage}%</span>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
