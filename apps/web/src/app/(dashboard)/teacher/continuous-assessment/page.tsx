'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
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

interface StudentSummary {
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

interface StudentCompilation {
  studentId: string;
  studentName: string;
  studentNumber: string | null;
  enrollmentId: string;
  assessments: StudentAssessmentBreakdown[];
  summary: StudentSummary;
}

interface CaCompilationResponse {
  academicYear: { id: string; name: string };
  term: { id: string } | null;
  class: { id: string; name: string };
  section: { id: string } | null;
  subject: { id: string; name: string; code: string };
  assessments: AssessmentInfo[];
  students: StudentCompilation[];
  summary: {
    totalAssessments: number;
    totalStudents: number;
    studentsWithCompleteCA: number;
    studentsWithPartialCA: number;
    studentsWithNoCA: number;
    completionRate: number;
  };
}

const STATUS_BADGE: Record<string, { label: string; variant: 'success' | 'warning' | 'error' | 'info' | 'neutral' }> = {
  COMPLETED: { label: 'Completed', variant: 'success' },
  PARTIAL: { label: 'Partial', variant: 'warning' },
  MISSING: { label: 'Missing', variant: 'error' },
  ABSENT: { label: 'Absent', variant: 'warning' },
  EXCUSED: { label: 'Excused', variant: 'info' },
  EXEMPTED: { label: 'Exempted', variant: 'neutral' },
};

const COMPLETION_BADGE: Record<string, { label: string; variant: 'success' | 'warning' | 'error' }> = {
  COMPLETE: { label: 'Complete', variant: 'success' },
  INCOMPLETE: { label: 'Incomplete', variant: 'warning' },
  NOT_STARTED: { label: 'Not started', variant: 'error' },
};

export default function TeacherContinuousAssessmentPage() {
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [sections, setSections] = useState<SectionOption[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [myAssignments, setMyAssignments] = useState<any[]>([]);

  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedTermId, setSelectedTermId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');

  const [data, setData] = useState<CaCompilationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<StudentCompilation | null>(null);

  // Load initial data
  useEffect(() => {
    Promise.allSettled([
      apiFetch('/academic-years'),
      apiFetch('/teacher-assignments?status=ACTIVE'),
    ]).then(([yearsResult, assignmentsResult]) => {
      const yearsData = yearsResult.status === 'fulfilled' && Array.isArray(yearsResult.value) ? yearsResult.value : [];
      const assignmentsData = assignmentsResult.status === 'fulfilled' && Array.isArray(assignmentsResult.value) ? assignmentsResult.value : [];

      setYears(yearsData);
      setMyAssignments(assignmentsData);

      const currentYear = yearsData.find((y: AcademicYear) => y.isCurrent) || yearsData[0];
      if (currentYear) setSelectedYearId(currentYear.id);

      // Derive classes from assignments
      const classMap = new Map<string, ClassOption>();
      for (const a of assignmentsData) {
        if (a.section?.class?.id && a.section?.class?.name) {
          classMap.set(a.section.class.id, { id: a.section.class.id, name: a.section.class.name });
        }
      }
      setClasses(Array.from(classMap.values()));

      // Derive subjects from assignments
      const subjectMap = new Map<string, SubjectOption>();
      for (const a of assignmentsData) {
        if (a.subject?.id && a.subject?.name) {
          subjectMap.set(a.subject.id, { id: a.subject.id, name: a.subject.name, code: a.subject.code || '' });
        }
      }
      setSubjects(Array.from(subjectMap.values()));
    });
  }, []);

  // Load terms when year changes
  useEffect(() => {
    if (!selectedYearId) {
      setTerms([]);
      return;
    }
    apiFetch(`/academic-terms/by-year/${selectedYearId}`)
      .then((data) => setTerms(Array.isArray(data) ? data : []))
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
      .then((data) => setSections(Array.isArray(data) ? data : []))
      .catch(() => setSections([]));
  }, [selectedClassId]);

  const canLoad = Boolean(selectedYearId && selectedClassId && selectedSubjectId);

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

      const result = await apiFetch(`/assessments/ca-compilation?${params.toString()}`);
      setData(result);
    } catch (err) {
      setData(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [canLoad, selectedYearId, selectedTermId, selectedClassId, selectedSectionId, selectedSubjectId]);

  useEffect(() => {
    if (canLoad) {
      void loadCaCompilation();
    }
  }, [canLoad, loadCaCompilation]);

  const handleExportCsv = () => {
    if (!data) return;

    const headers = [
      'Student Name',
      'Student Number',
      'Completed',
      'Missing',
      'Absent',
      'CA Score',
      'CA %',
      'Status',
    ];

    const rows = data.students.map((student) => [
      student.studentName,
      student.studentNumber || '',
      student.summary.completed.toString(),
      student.summary.missing.toString(),
      student.summary.absent.toString(),
      student.summary.totalRawScore.toString(),
      student.summary.caPercentage?.toString() || '',
      student.summary.completionStatus,
    ]);

    const csv = [headers, ...rows].map((row) => row.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ca-compilation-${data.class.name}-${data.subject.code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Filter classes/subjects based on assignments for the selected class
  const availableSubjects = useMemo(() => {
    if (!selectedClassId) return subjects;
    const subjectIds = new Set<string>();
    for (const a of myAssignments) {
      if (a.section?.class?.id === selectedClassId && a.subject?.id) {
        subjectIds.add(a.subject.id);
      }
    }
    return subjectIds.size > 0 ? subjects.filter((s) => subjectIds.has(s.id)) : subjects;
  }, [myAssignments, selectedClassId, subjects]);

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-3">
            <BarChart3 className="text-forest-700" /> My Continuous Assessment
          </h1>
          <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-warm-500">
            Track student CA performance across your published assessments
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadCaCompilation()}
            disabled={!canLoad || loading}
            leftIcon={<RefreshCw size={16} className={loading ? 'animate-spin' : ''} />}
          >
            Refresh
          </Button>
          {data && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              leftIcon={<Download size={16} />}
            >
              Export CSV
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-2 mb-4">
            <Filter size={18} className="text-forest-700" />
            <span className="text-sm font-semibold text-charcoal-900">Filters</span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              label="Academic Year *"
              value={selectedYearId}
              onChange={(e) => {
                setSelectedYearId(e.target.value);
                setSelectedTermId('');
              }}
              options={[
                { value: '', label: 'Select year' },
                ...years.map((y) => ({ value: y.id, label: y.name })),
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
              label="Class *"
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setSelectedSectionId('');
                setSelectedSubjectId('');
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
              label="Subject *"
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              options={[
                { value: '', label: 'Select subject' },
                ...availableSubjects.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <Card>
          <CardContent className="p-4">
            <SkeletonTable rows={8} />
          </CardContent>
        </Card>
      ) : error ? (
        <Card>
          <CardContent className="p-8 text-center">
            <p className="text-sm font-semibold text-danger-700">{error}</p>
          </CardContent>
        </Card>
      ) : !data ? (
        <Card>
          <CardContent className="p-8">
            <EmptyState
              icon={<BarChart3 size={48} className="text-warm-400" />}
              title="Select filters to view CA compilation"
              description="Choose an academic year, class, and subject to view continuous assessment data."
            />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">Assessments</p>
                <p className="mt-2 text-2xl font-bold text-charcoal-900">{data.summary.totalAssessments}</p>
                <p className="mt-1 text-xs text-warm-400">Published CA assessments</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">Students</p>
                <p className="mt-2 text-2xl font-bold text-charcoal-900">{data.summary.totalStudents}</p>
                <p className="mt-1 text-xs text-warm-400">Enrolled in this class</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">Completion Rate</p>
                <p className="mt-2 text-2xl font-bold text-charcoal-900">{data.summary.completionRate}%</p>
                <p className="mt-1 text-xs text-warm-400">Students with all CA scores</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">Class / Subject</p>
                <p className="mt-2 text-lg font-bold text-charcoal-900 truncate">{data.class.name}</p>
                <p className="mt-1 text-xs text-warm-400 truncate">{data.subject.name}</p>
              </CardContent>
            </Card>
          </div>

          {/* Student performance table */}
          {data.students.length === 0 ? (
            <Card>
              <CardContent className="p-8">
                <EmptyState
                  icon={<BarChart3 size={48} className="text-warm-400" />}
                  title="No students found"
                  description="No students are enrolled in this class for the selected period."
                />
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="p-0">
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Student Name</TableHead>
                        <TableHead>Number</TableHead>
                        <TableHead align="center">Completed</TableHead>
                        <TableHead align="center">Missing</TableHead>
                        <TableHead align="right">CA Score</TableHead>
                        <TableHead align="right">CA %</TableHead>
                        <TableHead align="center">Status</TableHead>
                        <TableHead align="right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.students.length === 0 ? (
                        <TableEmptyRow colSpan={8}>
                          <EmptyState
                            icon={<BarChart3 size={48} className="text-warm-400" />}
                            title="No students found"
                            description="No students are enrolled in this class for the selected period."
                          />
                        </TableEmptyRow>
                      ) : (
                        data.students.map((student) => {
                          const completionBadge = COMPLETION_BADGE[student.summary.completionStatus];
                          return (
                            <TableRow key={student.studentId}>
                              <TableCell className="font-semibold text-charcoal-900">
                                {student.studentName}
                              </TableCell>
                              <TableCell className="text-warm-600">
                                {student.studentNumber || '\u2014'}
                              </TableCell>
                              <TableCell align="center">
                                <span className="font-semibold text-forest-700">
                                  {student.summary.completed}
                                </span>
                                <span className="text-warm-400">/{student.summary.totalAssessments}</span>
                              </TableCell>
                              <TableCell align="center">
                                {student.summary.missing > 0 ? (
                                  <span className="font-semibold text-danger-700">
                                    {student.summary.missing}
                                  </span>
                                ) : (
                                  <span className="text-warm-400">0</span>
                                )}
                              </TableCell>
                              <TableCell align="right" className="font-semibold text-charcoal-900">
                                {student.summary.totalRawScore}
                                <span className="text-warm-400">/{student.summary.totalMaximumScore}</span>
                              </TableCell>
                              <TableCell align="right" className="font-semibold text-charcoal-900">
                                {student.summary.caPercentage !== null
                                  ? `${student.summary.caPercentage.toFixed(1)}%`
                                  : '\u2014'}
                              </TableCell>
                              <TableCell align="center">
                                <Badge variant={completionBadge.variant}>
                                  {completionBadge.label}
                                </Badge>
                              </TableCell>
                              <TableCell align="right">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setSelectedStudent(student)}
                                  leftIcon={<Eye size={14} />}
                                >
                                  View
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* Student detail modal */}
      {selectedStudent && (
        <Modal
          isOpen
          onClose={() => setSelectedStudent(null)}
          title={selectedStudent.studentName}
          size="lg"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">Completed</p>
                <p className="mt-1 text-lg font-bold text-forest-700">
                  {selectedStudent.summary.completed}/{selectedStudent.summary.totalAssessments}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">Missing</p>
                <p className="mt-1 text-lg font-bold text-danger-700">
                  {selectedStudent.summary.missing}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">CA Score</p>
                <p className="mt-1 text-lg font-bold text-charcoal-900">
                  {selectedStudent.summary.totalRawScore}/{selectedStudent.summary.totalMaximumScore}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">CA %</p>
                <p className="mt-1 text-lg font-bold text-charcoal-900">
                  {selectedStudent.summary.caPercentage !== null
                    ? `${selectedStudent.summary.caPercentage.toFixed(1)}%`
                    : '\u2014'}
                </p>
              </div>
            </div>

            <div className="border-t border-warm-200 pt-4">
              <h3 className="text-sm font-semibold text-charcoal-900 mb-3">Assessment Breakdown</h3>
              <div className="space-y-2">
                {selectedStudent.assessments.map((assessment) => {
                  const statusBadge = STATUS_BADGE[assessment.studentStatus];
                  return (
                    <div
                      key={assessment.assessmentId}
                      className="flex items-center justify-between rounded-lg border border-warm-200 p-3"
                    >
                      <div className="flex-1">
                        <p className="text-sm font-semibold text-charcoal-900">
                          {assessment.assessmentName}
                        </p>
                        <p className="text-xs text-warm-500">
                          {assessment.typeName} \u00b7 Max {assessment.totalMarks} \u00b7 Weight {assessment.weight}
                        </p>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="text-sm font-semibold text-charcoal-900">
                            {assessment.rawScore !== null
                              ? `${assessment.rawScore}/${assessment.maximumScore}`
                              : '\u2014'}
                          </p>
                          <p className="text-xs text-warm-500">
                            {assessment.percentage !== null
                              ? `${assessment.percentage.toFixed(1)}%`
                              : '\u2014'}
                          </p>
                        </div>
                        <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
