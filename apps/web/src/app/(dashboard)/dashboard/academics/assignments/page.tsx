'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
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
import { Plus, RefreshCw, Trash2, Users, Pencil, Power, PowerOff, BarChart3, ArrowUpDown } from 'lucide-react';

interface NamedRef {
  id: string;
  name: string;
}

interface TeacherRef extends NamedRef {
  firstName?: string | null;
  lastName?: string | null;
}

interface Assignment {
  id: string;
  teacherId: string;
  subjectId: string;
  sectionId: string;
  academicYearId: string;
  termId: string | null;
  designation: string | null;
  status: string;
  teacher?: { id: string; firstName?: string | null; lastName?: string | null; staffId?: string | null; status?: string | null };
  subject?: { id: string; name?: string | null; code?: string | null };
  section?: { id: string; name?: string | null; code?: string | null; class?: { id: string; name?: string | null } | null };
  academicYear?: { id: string; name?: string | null };
  term?: { id: string; name?: string | null } | null;
}

interface WorkloadEntry {
  teacher: { id: string; firstName: string; lastName: string };
  assignments: Array<{
    id: string;
    subject: { id: string; name: string };
    section: { id: string; name: string; class: { id: string; name: string } };
    designation: string | null;
  }>;
  totalSubjects: number;
  totalSections: number;
}

const DESIGNATIONS = [
  { value: '', label: 'None' },
  { value: 'SUBJECT_TEACHER', label: 'Subject Teacher' },
  { value: 'CLASS_TEACHER', label: 'Class Teacher' },
  { value: 'FORM_MASTER', label: 'Form Master' },
  { value: 'FORM_MISTRESS', label: 'Form Mistress' },
  { value: 'HEAD_OF_DEPARTMENT', label: 'Head of Department' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
];

export default function TeacherAssignmentsPage() {
  const { activeSchoolId, user } = useAuth();
  const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
  const canManage = roles.some((r) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(r));

  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [teachers, setTeachers] = useState<TeacherRef[]>([]);
  const [classes, setClasses] = useState<NamedRef[]>([]);
  const [sections, setSections] = useState<NamedRef[]>([]);
  const [subjects, setSubjects] = useState<NamedRef[]>([]);
  const [years, setYears] = useState<NamedRef[]>([]);
  const [terms, setTerms] = useState<NamedRef[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refLoading, setRefLoading] = useState(true);

  const [teacherFilter, setTeacherFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    teacherId: '',
    subjectId: '',
    sectionId: '',
    academicYearId: '',
    termId: '',
    designation: '',
  });
  const [formClassId, setFormClassId] = useState('');
  const [formSections, setFormSections] = useState<NamedRef[]>([]);

  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editAssignment, setEditAssignment] = useState<Assignment | null>(null);
  const [editForm, setEditForm] = useState({
    teacherId: '',
    subjectId: '',
    sectionId: '',
    academicYearId: '',
    termId: '',
    designation: '',
  });
  const [editClassId, setEditClassId] = useState('');
  const [editSections, setEditSections] = useState<NamedRef[]>([]);

  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [statusActionId, setStatusActionId] = useState<string | null>(null);
  const [statusAction, setStatusAction] = useState<'deactivate' | 'reactivate'>('deactivate');
  const [statusLoading, setStatusLoading] = useState(false);

  const [workloadOpen, setWorkloadOpen] = useState(false);
  const [workload, setWorkload] = useState<WorkloadEntry[]>([]);
  const [workloadLoading, setWorkloadLoading] = useState(false);
  const [workloadSort, setWorkloadSort] = useState<{ column: 'name' | 'subjects' | 'sections'; direction: 'asc' | 'desc' }>({ column: 'subjects', direction: 'desc' });

  const sortedWorkload = useMemo(() => {
    const sorted = [...workload];
    sorted.sort((a, b) => {
      let cmp = 0;
      if (workloadSort.column === 'name') {
        const nameA = `${a.teacher.firstName} ${a.teacher.lastName}`.toLowerCase();
        const nameB = `${b.teacher.firstName} ${b.teacher.lastName}`.toLowerCase();
        cmp = nameA.localeCompare(nameB);
      } else if (workloadSort.column === 'subjects') {
        cmp = a.totalSubjects - b.totalSubjects;
      } else {
        cmp = a.totalSections - b.totalSections;
      }
      return workloadSort.direction === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [workload, workloadSort]);

  function toggleWorkloadSort(column: 'name' | 'subjects' | 'sections') {
    setWorkloadSort((prev) => ({
      column,
      direction: prev.column === column && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  }

  const loadReferences = useCallback(async () => {
    setRefLoading(true);
    try {
      const [teacherData, classData, subjectData, yearData] = await Promise.all([
        apiFetch('/teachers?limit=200&page=1').catch(() => []),
        apiFetch('/classes').catch(() => []),
        apiFetch('/subjects').catch(() => []),
        apiFetch('/academic-years').catch(() => []),
      ]);
      const tList: any[] = Array.isArray(teacherData) ? teacherData : (teacherData as any)?.data || [];
      setTeachers(tList.map((t: any) => ({
        id: t.id,
        name: [t.firstName, t.lastName].filter(Boolean).join(' ') || t.email || 'Teacher',
        firstName: t.firstName,
        lastName: t.lastName,
      })));
      const cList: any[] = Array.isArray(classData) ? classData : [];
      setClasses(cList.map((c: any) => ({ id: c.id, name: c.name })));
      const sList: any[] = Array.isArray(subjectData) ? subjectData : [];
      setSubjects(sList.map((s: any) => ({ id: s.id, name: s.name })));
      const yList: any[] = Array.isArray(yearData) ? yearData : [];
      setYears(yList.map((y: any) => ({ id: y.id, name: y.name })));
      const currentYear = yList.find((y: any) => y.isCurrent) || yList[0];
      if (currentYear) setYearFilter(currentYear.id);
    } catch {
      // Reference data loading is best-effort
    } finally {
      setRefLoading(false);
    }
  }, []);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (teacherFilter) params.set('teacherId', teacherFilter);
      if (classFilter) params.set('classId', classFilter);
      if (yearFilter) params.set('academicYearId', yearFilter);
      if (statusFilter) params.set('status', statusFilter);
      const data = await apiFetch(`/teacher-assignments?${params}`);
      setAssignments(Array.isArray(data) ? data : []);
    } catch (err) {
      setAssignments([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [teacherFilter, classFilter, yearFilter, statusFilter]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadReferences();
  }, [activeSchoolId, loadReferences]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadAssignments();
  }, [activeSchoolId, loadAssignments]);

  useEffect(() => {
    if (!yearFilter) {
      setTerms([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/academic-terms/by-year/${yearFilter}`)
      .then((data: any) => {
        if (cancelled) return;
        const list: any[] = Array.isArray(data) ? data : [];
        setTerms(list.map((t: any) => ({ id: t.id, name: t.name })));
      })
      .catch(() => { if (!cancelled) setTerms([]); });
    return () => { cancelled = true; };
  }, [yearFilter]);

  useEffect(() => {
    if (!classFilter) {
      setSections([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/sections/by-class/${classFilter}`)
      .then((data: any) => {
        if (cancelled) return;
        const list: any[] = Array.isArray(data) ? data : [];
        setSections(list.map((s: any) => ({ id: s.id, name: s.name })));
      })
      .catch(() => { if (!cancelled) setSections([]); });
    return () => { cancelled = true; };
  }, [classFilter]);

  // Load sections for create form class selection
  useEffect(() => {
    if (!formClassId) {
      setFormSections([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/sections/by-class/${formClassId}`)
      .then((data: any) => {
        if (cancelled) return;
        const list: any[] = Array.isArray(data) ? data : [];
        setFormSections(list.map((s: any) => ({ id: s.id, name: s.name })));
      })
      .catch(() => { if (!cancelled) setFormSections([]); });
    return () => { cancelled = true; };
  }, [formClassId]);

  // Load sections for edit form class selection
  useEffect(() => {
    if (!editClassId) {
      setEditSections([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/sections/by-class/${editClassId}`)
      .then((data: any) => {
        if (cancelled) return;
        const list: any[] = Array.isArray(data) ? data : [];
        setEditSections(list.map((s: any) => ({ id: s.id, name: s.name })));
      })
      .catch(() => { if (!cancelled) setEditSections([]); });
    return () => { cancelled = true; };
  }, [editClassId]);

  const activeFilters = [teacherFilter, classFilter, yearFilter, statusFilter].filter(Boolean).length;

  async function handleCreate() {
    if (!form.teacherId || !form.subjectId || !form.sectionId || !form.academicYearId) {
      showFeedback('ERROR', 'Teacher, subject, section and academic year are required.');
      return;
    }
    setCreating(true);
    try {
      await apiFetch('/teacher-assignments', {
        method: 'POST',
        body: JSON.stringify({
          teacherId: form.teacherId,
          subjectId: form.subjectId,
          sectionId: form.sectionId,
          academicYearId: form.academicYearId,
          termId: form.termId || undefined,
          designation: form.designation || undefined,
        }),
      });
      showFeedback('SUCCESS', 'Teacher assigned successfully.');
      setCreateOpen(false);
      resetCreateForm();
      await loadAssignments();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  function resetCreateForm() {
    setForm({ teacherId: '', subjectId: '', sectionId: '', academicYearId: '', termId: '', designation: '' });
    setFormClassId('');
    setFormSections([]);
  }

  function openEdit(a: Assignment) {
    setEditAssignment(a);
    setEditForm({
      teacherId: a.teacherId,
      subjectId: a.subjectId,
      sectionId: a.sectionId,
      academicYearId: a.academicYearId,
      termId: a.termId || '',
      designation: a.designation || '',
    });
    setEditClassId(a.section?.class?.id || '');
    setEditOpen(true);
  }

  async function handleEdit() {
    if (!editAssignment) return;
    if (!editForm.teacherId || !editForm.subjectId || !editForm.sectionId || !editForm.academicYearId) {
      showFeedback('ERROR', 'Teacher, subject, section and academic year are required.');
      return;
    }
    setEditing(true);
    try {
      await apiFetch(`/teacher-assignments/${editAssignment.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          teacherId: editForm.teacherId,
          subjectId: editForm.subjectId,
          sectionId: editForm.sectionId,
          academicYearId: editForm.academicYearId,
          termId: editForm.termId || null,
          designation: editForm.designation || undefined,
        }),
      });
      showFeedback('SUCCESS', 'Assignment updated.');
      setEditOpen(false);
      setEditAssignment(null);
      await loadAssignments();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setEditing(false);
    }
  }

  async function handleDelete() {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await apiFetch(`/teacher-assignments/${deleteId}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Assignment removed.');
      setDeleteId(null);
      await loadAssignments();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  function openStatusAction(id: string, action: 'deactivate' | 'reactivate') {
    setStatusActionId(id);
    setStatusAction(action);
  }

  async function handleStatusChange() {
    if (!statusActionId) return;
    setStatusLoading(true);
    try {
      await apiFetch(`/teacher-assignments/${statusActionId}/${statusAction}`, { method: 'PATCH' });
      showFeedback('SUCCESS', statusAction === 'deactivate' ? 'Assignment deactivated.' : 'Assignment reactivated.');
      setStatusActionId(null);
      await loadAssignments();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setStatusLoading(false);
    }
  }

  async function handleLoadWorkload() {
    setWorkloadOpen(true);
    setWorkloadLoading(true);
    try {
      const params = new URLSearchParams();
      if (yearFilter) params.set('academicYearId', yearFilter);
      const data: any = await apiFetch(`/teacher-assignments/workload?${params}`);
      setWorkload(Array.isArray(data) ? data : []);
    } catch {
      setWorkload([]);
    } finally {
      setWorkloadLoading(false);
    }
  }

  const teacherName = (a?: Assignment['teacher']) => {
    if (!a) return 'Teacher';
    return [a.firstName, a.lastName].filter(Boolean).join(' ') || 'Teacher';
  };

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Teacher assignments"
        description="Assign teachers to subjects and sections for the academic year. These assignments control timetable scheduling and mark entry permissions."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadAssignments()}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canManage && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleLoadWorkload()}
                  leftIcon={<BarChart3 className="h-4 w-4" />}
                >
                  Workload
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setCreateOpen(true)}
                  leftIcon={<Plus className="h-4 w-4" />}
                >
                  Assign teacher
                </Button>
              </>
            )}
          </>
        }
      />

      <Card>
        <div className="space-y-4 p-4 sm:p-5">
          <FilterBar
            activeCount={activeFilters}
            onReset={() => {
              setTeacherFilter('');
              setClassFilter('');
              setYearFilter('');
              setStatusFilter('');
            }}
          >
            <div className="w-full sm:w-56">
              <Select
                label="Academic year"
                value={yearFilter}
                loading={refLoading}
                onChange={(e) => setYearFilter(e.target.value)}
                options={years.map((y) => ({ value: y.id, label: y.name }))}
                placeholder="All years"
              />
            </div>
            <div className="w-full sm:w-56">
              <Select
                label="Teacher"
                value={teacherFilter}
                loading={refLoading}
                onChange={(e) => setTeacherFilter(e.target.value)}
                options={teachers.map((t) => ({ value: t.id, label: t.name }))}
                placeholder="All teachers"
              />
            </div>
            <div className="w-full sm:w-56">
              <Select
                label="Class"
                value={classFilter}
                loading={refLoading}
                onChange={(e) => setClassFilter(e.target.value)}
                options={classes.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="All classes"
              />
            </div>
            <div className="w-full sm:w-56">
              <Select
                label="Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={STATUS_OPTIONS}
              />
            </div>
          </FilterBar>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Users className="h-4 w-4 text-muted-foreground" />
            Assignments
          </h2>
          <p className="text-xs text-muted-foreground">
            {assignments.length} assignment{assignments.length === 1 ? '' : 's'} found.
          </p>
        </div>

        {loading ? (
          <div className="p-4 sm:p-6">
            <SkeletonTable rows={6} />
          </div>
        ) : error ? (
          <div className="p-4 sm:p-6">
            <ErrorState
              title="Assignments could not be loaded"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void loadAssignments()}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : (
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Teacher</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Section</TableHead>
                  <TableHead>Year</TableHead>
                  <TableHead>Term</TableHead>
                  <TableHead>Designation</TableHead>
                  <TableHead>Status</TableHead>
                  {canManage && <TableHead align="right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {assignments.length === 0 ? (
                  <TableEmptyRow colSpan={canManage ? 9 : 8}>
                    <EmptyState
                      title="No teacher assignments"
                      description="Assign teachers to subjects and sections to enable timetable scheduling and mark entry."
                    />
                  </TableEmptyRow>
                ) : (
                  assignments.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="font-medium text-foreground">
                        <div className="flex items-center gap-1.5">
                          {teacherName(a.teacher)}
                          {a.teacher?.status && a.teacher.status !== 'ACTIVE' && (
                            <Badge variant="warning" className="text-[10px] px-1.5 py-0">
                              {a.teacher.status.replace('_', ' ')}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {a.subject?.name || 'Subject'}
                        {a.subject?.code ? (
                          <span className="ml-1 text-xs text-muted-foreground">({a.subject.code})</span>
                        ) : null}
                      </TableCell>
                      <TableCell>{a.section?.class?.name || '-'}</TableCell>
                      <TableCell>{a.section?.name || '-'}</TableCell>
                      <TableCell>{a.academicYear?.name || '-'}</TableCell>
                      <TableCell>{a.term?.name || 'Annual'}</TableCell>
                      <TableCell>
                        {a.designation ? (
                          <Badge variant="info">
                            {DESIGNATIONS.find((d) => d.value === a.designation)?.label || a.designation}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={a.status === 'ACTIVE' ? 'success' : 'neutral'}>
                          {a.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      {canManage && (
                        <TableCell align="right">
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openEdit(a)}
                              leftIcon={<Pencil className="h-3.5 w-3.5" />}
                            >
                              Edit
                            </Button>
                            {a.status === 'ACTIVE' ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openStatusAction(a.id, 'deactivate')}
                                leftIcon={<PowerOff className="h-3.5 w-3.5 text-warning-600" />}
                              >
                                Deactivate
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openStatusAction(a.id, 'reactivate')}
                                leftIcon={<Power className="h-3.5 w-3.5 text-success-600" />}
                              >
                                Reactivate
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setDeleteId(a.id)}
                              leftIcon={<Trash2 className="h-3.5 w-3.5 text-danger-600" />}
                            >
                              Remove
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      {/* Create Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => (creating ? undefined : setCreateOpen(false))}
        title="Assign a teacher"
        description="Select the teacher, subject, section and academic period for this assignment."
        size="md"
        footerActions={
          <>
            <Button variant="outline" onClick={() => { setCreateOpen(false); resetCreateForm(); }} disabled={creating}>
              Cancel
            </Button>
            <Button variant="primary" isLoading={creating} onClick={() => void handleCreate()}>
              Assign
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Alert type="info" compact>
            This assignment allows the teacher to enter marks and appear on the timetable for the selected subject and section.
          </Alert>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Select
                label="Teacher"
                required
                value={form.teacherId}
                onChange={(e) => setForm((f) => ({ ...f, teacherId: e.target.value }))}
                options={teachers.map((t) => ({ value: t.id, label: t.name }))}
                placeholder="Select teacher"
              />
            </div>
            <div>
              <Select
                label="Subject"
                required
                value={form.subjectId}
                onChange={(e) => setForm((f) => ({ ...f, subjectId: e.target.value }))}
                options={subjects.map((s) => ({ value: s.id, label: s.name }))}
                placeholder="Select subject"
              />
            </div>
            <div>
              <Select
                label="Academic year"
                required
                value={form.academicYearId}
                onChange={(e) => setForm((f) => ({ ...f, academicYearId: e.target.value, termId: '' }))}
                options={years.map((y) => ({ value: y.id, label: y.name }))}
                placeholder="Select year"
              />
            </div>
            <div>
              <Select
                label="Term"
                value={form.termId}
                onChange={(e) => setForm((f) => ({ ...f, termId: e.target.value }))}
                options={terms.map((t) => ({ value: t.id, label: t.name }))}
                placeholder="Annual (no term)"
              />
            </div>
            <div>
              <Select
                label="Class"
                required
                value={formClassId}
                onChange={(e) => {
                  setFormClassId(e.target.value);
                  setForm((f) => ({ ...f, sectionId: '' }));
                }}
                options={classes.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="Select class"
              />
            </div>
            <div>
              <Select
                label="Section"
                required
                value={form.sectionId}
                onChange={(e) => setForm((f) => ({ ...f, sectionId: e.target.value }))}
                options={formSections.map((s) => ({ value: s.id, label: s.name }))}
                placeholder="Select section"
              />
            </div>
          </div>
          <Select
            label="Designation"
            value={form.designation}
            onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))}
            options={DESIGNATIONS}
          />
        </div>
      </Modal>

      {/* Edit Modal */}
      <Modal
        isOpen={editOpen}
        onClose={() => (editing ? undefined : setEditOpen(false))}
        title="Edit assignment"
        description="Update the teacher, subject, section or designation for this assignment."
        size="md"
        footerActions={
          <>
            <Button variant="outline" onClick={() => { setEditOpen(false); setEditAssignment(null); }} disabled={editing}>
              Cancel
            </Button>
            <Button variant="primary" isLoading={editing} onClick={() => void handleEdit()}>
              Save changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Select
                label="Teacher"
                required
                value={editForm.teacherId}
                onChange={(e) => setEditForm((f) => ({ ...f, teacherId: e.target.value }))}
                options={teachers.map((t) => ({ value: t.id, label: t.name }))}
                placeholder="Select teacher"
              />
            </div>
            <div>
              <Select
                label="Subject"
                required
                value={editForm.subjectId}
                onChange={(e) => setEditForm((f) => ({ ...f, subjectId: e.target.value }))}
                options={subjects.map((s) => ({ value: s.id, label: s.name }))}
                placeholder="Select subject"
              />
            </div>
            <div>
              <Select
                label="Academic year"
                required
                value={editForm.academicYearId}
                onChange={(e) => setEditForm((f) => ({ ...f, academicYearId: e.target.value, termId: '' }))}
                options={years.map((y) => ({ value: y.id, label: y.name }))}
                placeholder="Select year"
              />
            </div>
            <div>
              <Select
                label="Term"
                value={editForm.termId}
                onChange={(e) => setEditForm((f) => ({ ...f, termId: e.target.value }))}
                options={terms.map((t) => ({ value: t.id, label: t.name }))}
                placeholder="Annual (no term)"
              />
            </div>
            <div>
              <Select
                label="Class"
                required
                value={editClassId}
                onChange={(e) => {
                  setEditClassId(e.target.value);
                  setEditForm((f) => ({ ...f, sectionId: '' }));
                }}
                options={classes.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="Select class"
              />
            </div>
            <div>
              <Select
                label="Section"
                required
                value={editForm.sectionId}
                onChange={(e) => setEditForm((f) => ({ ...f, sectionId: e.target.value }))}
                options={editSections.map((s) => ({ value: s.id, label: s.name }))}
                placeholder="Select section"
              />
            </div>
          </div>
          <Select
            label="Designation"
            value={editForm.designation}
            onChange={(e) => setEditForm((f) => ({ ...f, designation: e.target.value }))}
            options={DESIGNATIONS}
          />
        </div>
      </Modal>

      {/* Delete Confirm */}
      <ConfirmDialog
        isOpen={deleteId !== null}
        onClose={() => (deleting ? undefined : setDeleteId(null))}
        onConfirm={() => void handleDelete()}
        title="Remove teacher assignment"
        description="This will permanently remove the teacher's assignment to this subject and section. The teacher will no longer be able to enter marks or appear on the timetable for this combination."
        confirmLabel="Remove assignment"
        variant="danger"
        isLoading={deleting}
      />

      {/* Status Change Confirm */}
      <ConfirmDialog
        isOpen={statusActionId !== null}
        onClose={() => (statusLoading ? undefined : setStatusActionId(null))}
        onConfirm={() => void handleStatusChange()}
        title={statusAction === 'deactivate' ? 'Deactivate assignment?' : 'Reactivate assignment?'}
        description={
          statusAction === 'deactivate'
            ? 'The teacher will no longer be able to enter marks or appear on the timetable for this subject and section. Historical records are preserved.'
            : 'The teacher will regain the ability to enter marks and appear on the timetable for this subject and section.'
        }
        confirmLabel={statusAction === 'deactivate' ? 'Deactivate' : 'Reactivate'}
        variant={statusAction === 'deactivate' ? 'danger' : 'primary'}
        isLoading={statusLoading}
      />

      {/* Workload Modal */}
      <Modal
        isOpen={workloadOpen}
        onClose={() => setWorkloadOpen(false)}
        title="Teacher workload overview"
        description="Summary of active assignments per teacher."
        size="lg"
      >
        {workloadLoading ? (
          <div className="p-4"><SkeletonTable rows={5} /></div>
        ) : workload.length === 0 ? (
          <EmptyState
            title="No active assignments"
            description="No active teacher assignments found for the selected filters."
          />
        ) : (
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <button
                      type="button"
                      className="flex items-center gap-1 font-medium hover:text-foreground"
                      onClick={() => toggleWorkloadSort('name')}
                    >
                      Teacher
                      <ArrowUpDown className="h-3 w-3" />
                      {workloadSort.column === 'name' && (
                        <span className="text-[10px]">{workloadSort.direction === 'asc' ? '↑' : '↓'}</span>
                      )}
                    </button>
                  </TableHead>
                  <TableHead>
                    <button
                      type="button"
                      className="flex items-center gap-1 font-medium hover:text-foreground"
                      onClick={() => toggleWorkloadSort('subjects')}
                    >
                      Subjects
                      <ArrowUpDown className="h-3 w-3" />
                      {workloadSort.column === 'subjects' && (
                        <span className="text-[10px]">{workloadSort.direction === 'asc' ? '↑' : '↓'}</span>
                      )}
                    </button>
                  </TableHead>
                  <TableHead>
                    <button
                      type="button"
                      className="flex items-center gap-1 font-medium hover:text-foreground"
                      onClick={() => toggleWorkloadSort('sections')}
                    >
                      Sections
                      <ArrowUpDown className="h-3 w-3" />
                      {workloadSort.column === 'sections' && (
                        <span className="text-[10px]">{workloadSort.direction === 'asc' ? '↑' : '↓'}</span>
                      )}
                    </button>
                  </TableHead>
                  <TableHead>Assignments</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedWorkload.map((w) => (
                  <TableRow key={w.teacher.id}>
                    <TableCell className="font-medium">
                      {w.teacher.firstName} {w.teacher.lastName}
                    </TableCell>
                    <TableCell>{w.totalSubjects}</TableCell>
                    <TableCell>{w.totalSections}</TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        {w.assignments.map((a) => (
                          <div key={a.id} className="text-xs text-muted-foreground">
                            {a.subject.name} - {a.section.class.name} {a.section.name}
                          </div>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Modal>
    </div>
  );
}
