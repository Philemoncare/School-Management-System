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
import { Input, Select } from '@/components/ui/input';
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
import { BookMarked, CheckCircle2, Eye, XCircle } from 'lucide-react';

interface ElectiveChoice {
  id: string;
  choices: string[];
  status: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewedById: string | null;
  reviewNotes: string | null;
  resolvedChoices: Array<{ id: string; name: string; code: string }>;
  student: { id: string; firstName: string; lastName: string; studentNumber: string | null };
  academicYear: { id: string; name: string };
}

interface AcademicYear { id: string; name: string; isCurrent: boolean }

const STATUS_CONFIG: Record<string, { variant: 'neutral' | 'info' | 'success' | 'error'; label: string }> = {
  PENDING: { variant: 'info', label: 'Pending' },
  APPROVED: { variant: 'success', label: 'Approved' },
  REJECTED: { variant: 'error', label: 'Rejected' },
};

export default function AdminElectivesPage() {
  const { activeSchoolId } = useAuth();
  const [choices, setChoices] = useState<ElectiveChoice[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterYearId, setFilterYearId] = useState('');
  const [filterStatus, setFilterStatus] = useState('PENDING');
  const [search, setSearch] = useState('');

  const [viewingChoice, setViewingChoice] = useState<ElectiveChoice | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewing, setReviewing] = useState(false);

  const loadChoices = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterYearId) params.set('academicYearId', filterYearId);
      if (filterStatus) params.set('status', filterStatus);
      const data: any = await apiFetch(`/electives?${params}`);
      setChoices(Array.isArray(data) ? data : []);
    } catch {
      setChoices([]);
    } finally {
      setLoading(false);
    }
  }, [filterYearId, filterStatus]);

  useEffect(() => {
    if (activeSchoolId) void loadChoices();
  }, [activeSchoolId, loadChoices]);

  useEffect(() => {
    if (!activeSchoolId) return;
    apiFetch('/academic-years')
      .then((d: any) => {
        const yrs = Array.isArray(d) ? d : d?.items || [];
        setAcademicYears(yrs);
        const current = yrs.find((y: AcademicYear) => y.isCurrent);
        if (current) setFilterYearId(current.id);
      })
      .catch(() => {});
  }, [activeSchoolId]);

  async function handleReview(choice: ElectiveChoice, status: 'APPROVED' | 'REJECTED') {
    const action = status === 'APPROVED' ? 'approve' : 'reject';
    const confirmed = await confirmAction({
      title: `${action === 'approve' ? 'Approve' : 'Reject'} elective choices?`,
      description: `${action === 'approve' ? 'Approve' : 'Reject'} choices for ${choice.student.firstName} ${choice.student.lastName}?`,
      confirmLabel: action === 'approve' ? 'Approve' : 'Reject',
      variant: action === 'reject' ? 'danger' : undefined,
    });
    if (!confirmed) return;
    setReviewing(true);
    try {
      await apiFetch(`/electives/${choice.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewNotes: reviewNotes || undefined }),
      });
      showFeedback('SUCCESS', `Elective choices ${action}d.`);
      setViewingChoice(null);
      setReviewNotes('');
      void loadChoices();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setReviewing(false);
    }
  }

  const yearOptions = [
    { value: '', label: 'All years' },
    ...academicYears.map((y) => ({ value: y.id, label: y.name + (y.isCurrent ? ' (current)' : '') })),
  ];
  const statusOptions = [
    { value: '', label: 'All statuses' },
    { value: 'PENDING', label: 'Pending' },
    { value: 'APPROVED', label: 'Approved' },
    { value: 'REJECTED', label: 'Rejected' },
  ];

  const filtered = choices.filter((c) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      c.student.firstName.toLowerCase().includes(q) ||
      c.student.lastName.toLowerCase().includes(q) ||
      (c.student.studentNumber || '').toLowerCase().includes(q)
    );
  });

  const pendingCount = choices.filter((c) => c.status === 'PENDING').length;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Elective Subject Choices"
        description="Review and approve student elective subject selections."
      />

      <Card>
        <CardContent className="p-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select label="Academic year" value={filterYearId} onChange={(e) => setFilterYearId(e.target.value)} options={yearOptions} />
            <Select label="Status" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} options={statusOptions} />
            <div className="sm:col-span-2">
              <Input label="Search student" placeholder="Name or student number..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          {pendingCount > 0 && (
            <div className="mt-3">
              <Badge variant="info">{pendingCount} choice{pendingCount > 1 ? 's' : ''} pending review</Badge>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-5"><SkeletonTable rows={5} /></div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<BookMarked className="h-6 w-6" />}
              title="No elective choices"
              description="No elective choices match the current filters."
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Student No.</TableHead>
                    <TableHead>Academic Year</TableHead>
                    <TableHead>Subjects</TableHead>
                    <TableHead>Submitted</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((choice) => {
                    const config = STATUS_CONFIG[choice.status] || STATUS_CONFIG.PENDING;
                    return (
                      <TableRow key={choice.id}>
                        <TableCell>{choice.student.firstName} {choice.student.lastName}</TableCell>
                        <TableCell>{choice.student.studentNumber || '-'}</TableCell>
                        <TableCell>{choice.academicYear.name}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {choice.resolvedChoices.map((s, i) => (
                              <Badge key={s.id} variant="neutral">{i + 1}. {s.code}</Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>{choice.submittedAt ? new Date(choice.submittedAt).toLocaleDateString() : '-'}</TableCell>
                        <TableCell>
                          <Badge variant={config.variant}>{config.label}</Badge>
                        </TableCell>
                        <TableCell>
                          <Button variant="ghost" size="sm" onClick={() => { setViewingChoice(choice); setReviewNotes(choice.reviewNotes || ''); }}>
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

      <Modal isOpen={!!viewingChoice} onClose={() => { setViewingChoice(null); setReviewNotes(''); }} title="Review elective choices" size="lg"
        footerActions={
          viewingChoice?.status === 'PENDING' ? (
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => { setViewingChoice(null); setReviewNotes(''); }}>Cancel</Button>
              <Button variant="danger" onClick={() => handleReview(viewingChoice, 'REJECTED')} isLoading={reviewing} leftIcon={<XCircle className="h-4 w-4" />}>
                Reject
              </Button>
              <Button variant="primary" onClick={() => handleReview(viewingChoice, 'APPROVED')} isLoading={reviewing} leftIcon={<CheckCircle2 className="h-4 w-4" />}>
                Approve
              </Button>
            </div>
          ) : undefined
        }
      >
        {viewingChoice && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 text-sm">
              <div><span className="font-medium">Student:</span> {viewingChoice.student.firstName} {viewingChoice.student.lastName}</div>
              <div><span className="font-medium">Student No.:</span> {viewingChoice.student.studentNumber || '-'}</div>
              <div><span className="font-medium">Academic Year:</span> {viewingChoice.academicYear.name}</div>
              <div><span className="font-medium">Status:</span> <Badge variant={STATUS_CONFIG[viewingChoice.status]?.variant || 'neutral'}>{STATUS_CONFIG[viewingChoice.status]?.label || viewingChoice.status}</Badge></div>
              {viewingChoice.submittedAt && <div><span className="font-medium">Submitted:</span> {new Date(viewingChoice.submittedAt).toLocaleDateString()}</div>}
              {viewingChoice.reviewedAt && <div><span className="font-medium">Reviewed:</span> {new Date(viewingChoice.reviewedAt).toLocaleDateString()}</div>}
            </div>

            <div>
              <h4 className="mb-2 text-sm font-medium">Selected subjects (in order of preference):</h4>
              <div className="space-y-2">
                {viewingChoice.resolvedChoices.map((s, i) => (
                  <div key={s.id} className="flex items-center gap-3 rounded-md border border-border p-3">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      {i + 1}
                    </span>
                    <div>
                      <div className="text-sm font-medium">{s.name}</div>
                      <div className="text-xs text-muted-foreground">{s.code}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {viewingChoice.status === 'PENDING' && (
              <div>
                <Input label="Review notes (optional)" value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} placeholder="Add notes for the student..." />
              </div>
            )}

            {viewingChoice.reviewNotes && viewingChoice.status !== 'PENDING' && (
              <div className="text-sm">
                <span className="font-medium">Review notes:</span>
                <p className="mt-1 text-muted-foreground">{viewingChoice.reviewNotes}</p>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
