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
import { Select, Input } from '@/components/ui/input';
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
import { BookOpenCheck, CheckCircle2, Eye, XCircle, RotateCcw, Download } from 'lucide-react';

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

interface TeacherOption { id: string; firstName: string; lastName: string }
interface ClassOption { id: string; name: string }
interface AcademicYear { id: string; name: string; isCurrent: boolean }

const STATUS_BADGE: Record<string, { variant: 'neutral' | 'info' | 'success' | 'warning'; label: string }> = {
  DRAFT: { variant: 'neutral', label: 'Draft' },
  SUBMITTED: { variant: 'warning', label: 'Awaiting Review' },
  APPROVED: { variant: 'success', label: 'Approved' },
};

export default function AdminLessonNotesPage() {
  const { activeSchoolId } = useAuth();
  const [notes, setNotes] = useState<LessonNote[]>([]);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterTeacherId, setFilterTeacherId] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [filterYearId, setFilterYearId] = useState('');
  const [filterStatus, setFilterStatus] = useState('SUBMITTED');

  const [viewingNote, setViewingNote] = useState<LessonNote | null>(null);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkApproving, setBulkApproving] = useState(false);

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
      apiFetch('/classes').then((d: any) => Array.isArray(d) ? d : d?.items || []),
      apiFetch('/academic-years').then((d: any) => Array.isArray(d) ? d : d?.items || []),
    ]).then(([t, c, y]) => {
      setTeachers(t);
      setClasses(c);
      setAcademicYears(y);
      const current = y.find((yr: AcademicYear) => yr.isCurrent);
      if (current) setFilterYearId(current.id);
    }).catch(() => {});
  }, [activeSchoolId]);

  async function handleApprove(note: LessonNote) {
    const confirmed = await confirmAction({
      title: 'Approve lesson note?',
      description: `Approve "${note.topic}" by ${note.teacher.firstName} ${note.teacher.lastName}?`,
      confirmLabel: 'Approve',
    });
    if (!confirmed) return;
    setApproving(true);
    try {
      await apiFetch(`/lesson-notes/${note.id}/approve`, { method: 'PATCH' });
      showFeedback('SUCCESS', 'Lesson note approved.');
      setViewingNote(null);
      void loadNotes();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setApproving(false);
    }
  }

  async function handleReject(note: LessonNote) {
    if (!rejectReason.trim()) {
      showFeedback('ERROR', 'Please provide a reason for returning the note.');
      return;
    }
    setRejecting(true);
    try {
      await apiFetch(`/lesson-notes/${note.id}/reject`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: rejectReason }),
      });
      showFeedback('SUCCESS', 'Lesson note returned for revision.');
      setViewingNote(null);
      setRejectReason('');
      void loadNotes();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setRejecting(false);
    }
  }

  function handleExport() {
    const params = new URLSearchParams();
    if (filterTeacherId) params.set('teacherId', filterTeacherId);
    if (filterClassId) params.set('classId', filterClassId);
    if (filterYearId) params.set('academicYearId', filterYearId);
    if (filterStatus) params.set('status', filterStatus);
    window.open(`/api/lesson-notes/export?${params}`, '_blank');
  }

  async function handleBulkApprove() {
    if (selectedIds.size === 0) {
      showFeedback('ERROR', 'Select at least one lesson note to approve.');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Approve selected lesson notes?',
      description: `Approve ${selectedIds.size} lesson note${selectedIds.size > 1 ? 's' : ''}?`,
      confirmLabel: 'Approve All',
    });
    if (!confirmed) return;
    setBulkApproving(true);
    try {
      await apiFetch('/lesson-notes/bulk-approve', {
        method: 'POST',
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      showFeedback('SUCCESS', `${selectedIds.size} lesson note${selectedIds.size > 1 ? 's' : ''} approved.`);
      setSelectedIds(new Set());
      void loadNotes();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBulkApproving(false);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selectedIds.size === notes.filter((n) => n.status === 'SUBMITTED').length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(notes.filter((n) => n.status === 'SUBMITTED').map((n) => n.id)));
    }
  }

  const teacherOptions = [{ value: '', label: 'All teachers' }, ...teachers.map((t) => ({ value: t.id, label: `${t.firstName} ${t.lastName}` }))];
  const classOptions = [{ value: '', label: 'All classes' }, ...classes.map((c) => ({ value: c.id, label: c.name }))];
  const yearOptions = [{ value: '', label: 'All years' }, ...academicYears.map((y) => ({ value: y.id, label: y.name }))];
  const statusOptions = [
    { value: '', label: 'All statuses' },
    { value: 'DRAFT', label: 'Draft' },
    { value: 'SUBMITTED', label: 'Awaiting Review' },
    { value: 'APPROVED', label: 'Approved' },
  ];

  const pendingCount = notes.filter((n) => n.status === 'SUBMITTED').length;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Lesson Notes Review"
        description="Review and approve lesson notes submitted by teachers."
        actions={
          <Button variant="outline" size="sm" onClick={handleExport} leftIcon={<Download className="h-4 w-4" />}>
            Export CSV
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
          {pendingCount > 0 && (
            <div className="mt-3">
              <Badge variant="warning">{pendingCount} note{pendingCount > 1 ? 's' : ''} awaiting review</Badge>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {selectedIds.size > 0 && (
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <span className="text-sm text-muted-foreground">{selectedIds.size} selected</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setSelectedIds(new Set())}>
                  Clear
                </Button>
                <Button variant="primary" size="sm" onClick={handleBulkApprove} isLoading={bulkApproving} leftIcon={<CheckCircle2 className="h-4 w-4" />}>
                  Approve Selected
                </Button>
              </div>
            </div>
          )}
          {loading ? (
            <div className="p-5"><SkeletonTable rows={5} /></div>
          ) : notes.length === 0 ? (
            <EmptyState
              icon={<BookOpenCheck className="h-6 w-6" />}
              title="No lesson notes"
              description="No lesson notes match the current filters."
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">
                      <input
                        type="checkbox"
                        checked={selectedIds.size > 0 && selectedIds.size === notes.filter((n) => n.status === 'SUBMITTED').length}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 rounded border-border"
                      />
                    </TableHead>
                    <TableHead>Week</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Teacher</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Class</TableHead>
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
                        <TableCell>
                          {note.status === 'SUBMITTED' && (
                            <input
                              type="checkbox"
                              checked={selectedIds.has(note.id)}
                              onChange={() => toggleSelect(note.id)}
                              className="h-4 w-4 rounded border-border"
                            />
                          )}
                        </TableCell>
                        <TableCell>{note.weekNumber}</TableCell>
                        <TableCell>{new Date(note.date).toLocaleDateString()}</TableCell>
                        <TableCell>{note.teacher.firstName} {note.teacher.lastName}</TableCell>
                        <TableCell>{note.subject.name}</TableCell>
                        <TableCell>{note.class.name}</TableCell>
                        <TableCell className="max-w-[200px] truncate">{note.topic}</TableCell>
                        <TableCell>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </TableCell>
                        <TableCell>
                          <Button variant="ghost" size="sm" onClick={() => setViewingNote(note)}>
                            <Eye className="mr-1 h-4 w-4" />
                            Review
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

      <Modal isOpen={!!viewingNote} onClose={() => { setViewingNote(null); setRejectReason(''); }} title="Review lesson note" size="lg"
        footerActions={
          viewingNote?.status === 'SUBMITTED' ? (
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => { setViewingNote(null); setRejectReason(''); }}>Close</Button>
              <Button variant="danger" onClick={() => handleReject(viewingNote)} isLoading={rejecting} leftIcon={<RotateCcw className="h-4 w-4" />} disabled={!rejectReason.trim()}>
                Return for Revision
              </Button>
              <Button variant="primary" onClick={() => handleApprove(viewingNote)} isLoading={approving} leftIcon={<CheckCircle2 className="h-4 w-4" />}>
                Approve
              </Button>
            </div>
          ) : undefined
        }
      >
        {viewingNote && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 text-sm">
              <div><span className="font-medium">Teacher:</span> {viewingNote.teacher.firstName} {viewingNote.teacher.lastName}</div>
              <div><span className="font-medium">Subject:</span> {viewingNote.subject.name} ({viewingNote.subject.code})</div>
              <div><span className="font-medium">Class:</span> {viewingNote.class.name}</div>
              <div><span className="font-medium">Week:</span> {viewingNote.weekNumber}</div>
              <div><span className="font-medium">Date:</span> {new Date(viewingNote.date).toLocaleDateString()}</div>
              <div><span className="font-medium">Status:</span> <Badge variant={STATUS_BADGE[viewingNote.status]?.variant || 'neutral'}>{STATUS_BADGE[viewingNote.status]?.label || viewingNote.status}</Badge></div>
              {viewingNote.submittedAt && <div><span className="font-medium">Submitted:</span> {new Date(viewingNote.submittedAt).toLocaleDateString()}</div>}
              {viewingNote.approvedAt && <div><span className="font-medium">Approved:</span> {new Date(viewingNote.approvedAt).toLocaleDateString()}</div>}
            </div>
            <div className="space-y-3 text-sm">
              <div><span className="font-medium">Topic:</span> {viewingNote.topic}</div>
              {viewingNote.objectives && <div><span className="font-medium">Objectives:</span><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{viewingNote.objectives}</p></div>}
              {viewingNote.content && <div><span className="font-medium">Content:</span><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{viewingNote.content}</p></div>}
              {viewingNote.materials && <div><span className="font-medium">Materials:</span><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{viewingNote.materials}</p></div>}
              {viewingNote.activities && <div><span className="font-medium">Activities:</span><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{viewingNote.activities}</p></div>}
              {viewingNote.assessment && <div><span className="font-medium">Assessment:</span><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{viewingNote.assessment}</p></div>}
              {viewingNote.homework && <div><span className="font-medium">Homework:</span><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{viewingNote.homework}</p></div>}
              {viewingNote.remarks && <div><span className="font-medium">Remarks:</span><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{viewingNote.remarks}</p></div>}
            </div>
            {viewingNote.status === 'SUBMITTED' && (
              <div className="border-t border-border pt-4">
                <Input
                  label="Return reason (required to return for revision)"
                  placeholder="e.g. Missing learning objectives, insufficient detail..."
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
