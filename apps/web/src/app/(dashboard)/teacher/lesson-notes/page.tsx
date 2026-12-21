'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { confirmAction } from '@/components/ui/confirm-dialog';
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
import { BookOpenCheck, Calendar, CheckCircle2, Clock, Edit3, Eye, Plus, Send, Trash2 } from 'lucide-react';

interface LessonNote {
  id: string;
  weekNumber: number;
  date: string;
  topic: string;
  objectives: string | null;
  content: string | null;
  materials: string | null;
  activities: string | null;
  assessment: string | null;
  homework: string | null;
  remarks: string | null;
  status: string;
  submittedAt: string | null;
  approvedAt: string | null;
  teacher: { id: string; firstName: string; lastName: string };
  subject: { id: string; name: string; code: string };
  class: { id: string; name: string };
  academicYear: { id: string; name: string };
  term: { id: string; name: string } | null;
}

interface AcademicYear { id: string; name: string; isCurrent: boolean }
interface Term { id: string; name: string }
interface ClassOption { id: string; name: string }
interface SubjectOption { id: string; name: string; code: string }
interface TeacherOption { id: string; firstName: string; lastName: string }

const STATUS_BADGE: Record<string, { variant: 'neutral' | 'info' | 'success' | 'warning'; label: string }> = {
  DRAFT: { variant: 'neutral', label: 'Draft' },
  SUBMITTED: { variant: 'info', label: 'Submitted' },
  APPROVED: { variant: 'success', label: 'Approved' },
};

export default function TeacherLessonNotesPage() {
  const { activeSchoolId, user } = useAuth();
  const isAdmin = user?.roles?.some((r: string) => ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'].includes(r));

  const [notes, setNotes] = useState<LessonNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);

  const [filterTeacherId, setFilterTeacherId] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [filterYearId, setFilterYearId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editingNote, setEditingNote] = useState<LessonNote | null>(null);
  const [viewingNote, setViewingNote] = useState<LessonNote | null>(null);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState({
    teacherId: '',
    subjectId: '',
    classId: '',
    academicYearId: '',
    termId: '',
    weekNumber: 1,
    date: '',
    topic: '',
    objectives: '',
    content: '',
    materials: '',
    activities: '',
    assessment: '',
    homework: '',
    remarks: '',
  });

  const loadNotes = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterTeacherId) params.set('teacherId', filterTeacherId);
      if (filterClassId) params.set('classId', filterClassId);
      if (filterYearId) params.set('academicYearId', filterYearId);
      if (filterStatus) params.set('status', filterStatus);
      const data: any = await apiFetch(`/lesson-notes?${params}`);
      setNotes(Array.isArray(data) ? data : []);
    } catch {
      setNotes([]);
    } finally {
      setLoading(false);
    }
  }, [filterTeacherId, filterClassId, filterYearId, filterStatus]);

  useEffect(() => {
    if (activeSchoolId) void loadNotes();
  }, [activeSchoolId, loadNotes]);

  useEffect(() => {
    if (!activeSchoolId) return;
    Promise.all([
      apiFetch('/teachers').then((d: any) => Array.isArray(d) ? d : d?.items || []),
      apiFetch('/subjects').then((d: any) => Array.isArray(d) ? d : d?.items || []),
      apiFetch('/classes').then((d: any) => Array.isArray(d) ? d : d?.items || []),
      apiFetch('/academic-years').then((d: any) => Array.isArray(d) ? d : d?.items || []),
    ]).then(([t, s, c, y]) => {
      setTeachers(t);
      setSubjects(s);
      setClasses(c);
      setAcademicYears(y);
      const current = y.find((yr: AcademicYear) => yr.isCurrent);
      if (current) {
        setFilterYearId(current.id);
        setFormData((f) => ({ ...f, academicYearId: current.id }));
      }
    }).catch(() => {});
  }, [activeSchoolId]);

  useEffect(() => {
    if (!filterYearId) { setTerms([]); return; }
    apiFetch(`/academic-years/${filterYearId}/terms`)
      .then((d: any) => setTerms(Array.isArray(d) ? d : d?.items || []))
      .catch(() => setTerms([]));
  }, [filterYearId]);

  function openCreateForm() {
    setEditingNote(null);
    setFormData({
      teacherId: '',
      subjectId: '',
      classId: '',
      academicYearId: filterYearId || '',
      termId: '',
      weekNumber: 1,
      date: new Date().toISOString().split('T')[0],
      topic: '',
      objectives: '',
      content: '',
      materials: '',
      activities: '',
      assessment: '',
      homework: '',
      remarks: '',
    });
    setShowForm(true);
  }

  function openEditForm(note: LessonNote) {
    setEditingNote(note);
    setFormData({
      teacherId: note.teacher.id,
      subjectId: note.subject.id,
      classId: note.class.id,
      academicYearId: note.academicYear.id,
      termId: note.term?.id || '',
      weekNumber: note.weekNumber,
      date: note.date.split('T')[0],
      topic: note.topic,
      objectives: note.objectives || '',
      content: note.content || '',
      materials: note.materials || '',
      activities: note.activities || '',
      assessment: note.assessment || '',
      homework: note.homework || '',
      remarks: note.remarks || '',
    });
    setShowForm(true);
  }

  async function handleSave() {
    if (!formData.topic || !formData.teacherId || !formData.subjectId || !formData.classId || !formData.academicYearId) {
      showFeedback('ERROR', 'Fill in all required fields.');
      return;
    }
    setSaving(true);
    try {
      if (editingNote) {
        await apiFetch(`/lesson-notes/${editingNote.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            topic: formData.topic,
            objectives: formData.objectives || undefined,
            content: formData.content || undefined,
            materials: formData.materials || undefined,
            activities: formData.activities || undefined,
            assessment: formData.assessment || undefined,
            homework: formData.homework || undefined,
            remarks: formData.remarks || undefined,
            weekNumber: formData.weekNumber,
            date: formData.date || undefined,
          }),
        });
        showFeedback('SUCCESS', 'Lesson note updated.');
      } else {
        await apiFetch('/lesson-notes', {
          method: 'POST',
          body: JSON.stringify({
            ...formData,
            termId: formData.termId || undefined,
            weekNumber: Number(formData.weekNumber),
          }),
        });
        showFeedback('SUCCESS', 'Lesson note created.');
      }
      setShowForm(false);
      void loadNotes();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(note: LessonNote) {
    const confirmed = await confirmAction({
      title: 'Submit lesson note?',
      description: `Submit "${note.topic}" for review? You won't be able to edit it after submission.`,
      confirmLabel: 'Submit',
    });
    if (!confirmed) return;
    try {
      await apiFetch(`/lesson-notes/${note.id}/submit`, { method: 'PATCH' });
      showFeedback('SUCCESS', 'Lesson note submitted for review.');
      void loadNotes();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    }
  }

  async function handleApprove(note: LessonNote) {
    const confirmed = await confirmAction({
      title: 'Approve lesson note?',
      description: `Approve "${note.topic}"? This marks it as reviewed.`,
      confirmLabel: 'Approve',
    });
    if (!confirmed) return;
    try {
      await apiFetch(`/lesson-notes/${note.id}/approve`, { method: 'PATCH' });
      showFeedback('SUCCESS', 'Lesson note approved.');
      void loadNotes();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    }
  }

  async function handleDelete(note: LessonNote) {
    const confirmed = await confirmAction({
      title: 'Delete lesson note?',
      description: `Delete "${note.topic}"? This cannot be undone.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      await apiFetch(`/lesson-notes/${note.id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Lesson note deleted.');
      void loadNotes();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    }
  }

  const teacherOptions = [{ value: '', label: 'All teachers' }, ...teachers.map((t) => ({ value: t.id, label: `${t.firstName} ${t.lastName}` }))];
  const classOptions = [{ value: '', label: 'All classes' }, ...classes.map((c) => ({ value: c.id, label: c.name }))];
  const yearOptions = [{ value: '', label: 'All years' }, ...academicYears.map((y) => ({ value: y.id, label: y.name }))];
  const statusOptions = [
    { value: '', label: 'All statuses' },
    { value: 'DRAFT', label: 'Draft' },
    { value: 'SUBMITTED', label: 'Submitted' },
    { value: 'APPROVED', label: 'Approved' },
  ];

  const formTeacherOptions = teachers.map((t) => ({ value: t.id, label: `${t.firstName} ${t.lastName}` }));
  const formSubjectOptions = subjects.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }));
  const formClassOptions = classes.map((c) => ({ value: c.id, label: c.name }));
  const formYearOptions = academicYears.map((y) => ({ value: y.id, label: y.name }));
  const formTermOptions = [{ value: '', label: 'None' }, ...terms.map((t) => ({ value: t.id, label: t.name }))];

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Lesson Notes"
        description="Plan, submit, and track weekly lesson notes for review and approval."
        actions={
          <Button variant="primary" size="sm" onClick={openCreateForm} leftIcon={<Plus className="h-4 w-4" />}>
            New lesson note
          </Button>
        }
      />

      <Card>
        <CardContent className="p-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select label="Teacher" value={filterTeacherId} onChange={(e) => setFilterTeacherId(e.target.value)} options={teacherOptions} />
            <Select label="Class" value={filterClassId} onChange={(e) => setFilterClassId(e.target.value)} options={classOptions} />
            <Select label="Academic year" value={filterYearId} onChange={(e) => setFilterYearId(e.target.value)} options={yearOptions} />
            <Select label="Status" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} options={statusOptions} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-5"><SkeletonTable rows={5} /></div>
          ) : notes.length === 0 ? (
            <EmptyState
              icon={<BookOpenCheck className="h-6 w-6" />}
              title="No lesson notes"
              description="Create a lesson note to start planning your lessons."
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Week</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Teacher</TableHead>
                    <TableHead>Topic</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {notes.map((note) => {
                    const badge = STATUS_BADGE[note.status] || STATUS_BADGE.DRAFT;
                    return (
                      <TableRow key={note.id}>
                        <TableCell>{note.weekNumber}</TableCell>
                        <TableCell>{new Date(note.date).toLocaleDateString()}</TableCell>
                        <TableCell>{note.subject.name}</TableCell>
                        <TableCell>{note.class.name}</TableCell>
                        <TableCell>{note.teacher.firstName} {note.teacher.lastName}</TableCell>
                        <TableCell className="max-w-[200px] truncate">{note.topic}</TableCell>
                        <TableCell>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="sm" onClick={() => setViewingNote(note)} title="View">
                              <Eye className="h-4 w-4" />
                            </Button>
                            {note.status === 'DRAFT' && (
                              <>
                                <Button variant="ghost" size="sm" onClick={() => openEditForm(note)} title="Edit">
                                  <Edit3 className="h-4 w-4" />
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => handleSubmit(note)} title="Submit">
                                  <Send className="h-4 w-4" />
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => handleDelete(note)} title="Delete">
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </>
                            )}
                            {note.status === 'SUBMITTED' && isAdmin && (
                              <Button variant="ghost" size="sm" onClick={() => handleApprove(note)} title="Approve">
                                <CheckCircle2 className="h-4 w-4 text-success" />
                              </Button>
                            )}
                          </div>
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

      <Modal isOpen={showForm} onClose={() => setShowForm(false)} title={editingNote ? 'Edit lesson note' : 'New lesson note'} size="lg">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Teacher" value={formData.teacherId} onChange={(e) => setFormData({ ...formData, teacherId: e.target.value })} options={[{ value: '', label: 'Select teacher' }, ...formTeacherOptions]} />
            <Select label="Subject" value={formData.subjectId} onChange={(e) => setFormData({ ...formData, subjectId: e.target.value })} options={[{ value: '', label: 'Select subject' }, ...formSubjectOptions]} />
            <Select label="Class" value={formData.classId} onChange={(e) => setFormData({ ...formData, classId: e.target.value })} options={[{ value: '', label: 'Select class' }, ...formClassOptions]} />
            <Select label="Academic year" value={formData.academicYearId} onChange={(e) => setFormData({ ...formData, academicYearId: e.target.value })} options={[{ value: '', label: 'Select year' }, ...formYearOptions]} />
            <Select label="Term (optional)" value={formData.termId} onChange={(e) => setFormData({ ...formData, termId: e.target.value })} options={formTermOptions} />
            <Input label="Week number" type="number" min={1} max={52} value={String(formData.weekNumber)} onChange={(e) => setFormData({ ...formData, weekNumber: parseInt(e.target.value) || 1 })} />
            <Input label="Date" type="date" value={formData.date} onChange={(e) => setFormData({ ...formData, date: e.target.value })} />
          </div>
          <Input label="Topic" value={formData.topic} onChange={(e) => setFormData({ ...formData, topic: e.target.value })} placeholder="e.g. Introduction to Algebra" />
          <Textarea label="Objectives" value={formData.objectives} onChange={(e) => setFormData({ ...formData, objectives: e.target.value })} placeholder="Learning objectives for this lesson" rows={2} />
          <Textarea label="Content" value={formData.content} onChange={(e) => setFormData({ ...formData, content: e.target.value })} placeholder="Lesson content outline" rows={3} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Textarea label="Teaching materials" value={formData.materials} onChange={(e) => setFormData({ ...formData, materials: e.target.value })} placeholder="Textbooks, charts, etc." rows={2} />
            <Textarea label="Activities" value={formData.activities} onChange={(e) => setFormData({ ...formData, activities: e.target.value })} placeholder="Class activities" rows={2} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Textarea label="Assessment" value={formData.assessment} onChange={(e) => setFormData({ ...formData, assessment: e.target.value })} placeholder="How learning will be assessed" rows={2} />
            <Textarea label="Homework" value={formData.homework} onChange={(e) => setFormData({ ...formData, homework: e.target.value })} placeholder="Take-home assignments" rows={2} />
          </div>
          <Textarea label="Remarks" value={formData.remarks} onChange={(e) => setFormData({ ...formData, remarks: e.target.value })} placeholder="Any additional notes" rows={2} />
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSave} isLoading={saving}>
              {editingNote ? 'Update' : 'Create'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={!!viewingNote} onClose={() => setViewingNote(null)} title="Lesson note details" size="lg">
        {viewingNote && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 text-sm">
              <div><span className="font-medium">Teacher:</span> {viewingNote.teacher.firstName} {viewingNote.teacher.lastName}</div>
              <div><span className="font-medium">Subject:</span> {viewingNote.subject.name}</div>
              <div><span className="font-medium">Class:</span> {viewingNote.class.name}</div>
              <div><span className="font-medium">Week:</span> {viewingNote.weekNumber}</div>
              <div><span className="font-medium">Date:</span> {new Date(viewingNote.date).toLocaleDateString()}</div>
              <div><span className="font-medium">Status:</span> <Badge variant={STATUS_BADGE[viewingNote.status]?.variant || 'neutral'}>{STATUS_BADGE[viewingNote.status]?.label || viewingNote.status}</Badge></div>
            </div>
            <div className="space-y-3 text-sm">
              <div><span className="font-medium">Topic:</span> {viewingNote.topic}</div>
              {viewingNote.objectives && <div><span className="font-medium">Objectives:</span><p className="mt-1 text-muted-foreground">{viewingNote.objectives}</p></div>}
              {viewingNote.content && <div><span className="font-medium">Content:</span><p className="mt-1 text-muted-foreground">{viewingNote.content}</p></div>}
              {viewingNote.materials && <div><span className="font-medium">Materials:</span><p className="mt-1 text-muted-foreground">{viewingNote.materials}</p></div>}
              {viewingNote.activities && <div><span className="font-medium">Activities:</span><p className="mt-1 text-muted-foreground">{viewingNote.activities}</p></div>}
              {viewingNote.assessment && <div><span className="font-medium">Assessment:</span><p className="mt-1 text-muted-foreground">{viewingNote.assessment}</p></div>}
              {viewingNote.homework && <div><span className="font-medium">Homework:</span><p className="mt-1 text-muted-foreground">{viewingNote.homework}</p></div>}
              {viewingNote.remarks && <div><span className="font-medium">Remarks:</span><p className="mt-1 text-muted-foreground">{viewingNote.remarks}</p></div>}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
