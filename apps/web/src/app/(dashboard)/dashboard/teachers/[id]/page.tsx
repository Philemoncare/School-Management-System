'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Camera,
  ExternalLink,
  FileText,
  GraduationCap,
  Mail,
  PencilLine,
  Phone,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { Modal } from '@/components/ui/modal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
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
import { SkeletonTable } from '@/components/ui/loading-state';
import { ErrorState } from '@/components/ui/error-state';
import { EmptyState } from '@/components/ui/empty-state';

type TabId = 'teaching' | 'qualifications' | 'certifications' | 'documents' | 'duties';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'teaching', label: 'Teaching load' },
  { id: 'qualifications', label: 'Qualifications' },
  { id: 'certifications', label: 'Certifications' },
  { id: 'documents', label: 'Documents' },
  { id: 'duties', label: 'Duties & performance' },
];

const EMPLOYEE_STATUS_VARIANTS: Record<string, 'success' | 'warning' | 'error' | 'info' | 'neutral'> =
  {
    ACTIVE: 'success',
    PROBATION: 'warning',
    ON_LEAVE: 'info',
    SUSPENDED: 'error',
    TERMINATED: 'error',
    RESIGNED: 'neutral',
    RETIRED: 'neutral',
    INACTIVE: 'neutral',
  };

const STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PROBATION', label: 'On probation' },
  { value: 'ON_LEAVE', label: 'On leave' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'RESIGNED', label: 'Resigned' },
  { value: 'RETIRED', label: 'Retired' },
  { value: 'TERMINATED', label: 'Terminated' },
];

const DESIGNATION_OPTIONS = [
  { value: 'SUBJECT_TEACHER', label: 'Subject teacher' },
  { value: 'CLASS_TEACHER', label: 'Class teacher' },
  { value: 'FORM_MASTER', label: 'Form master' },
  { value: 'FORM_MISTRESS', label: 'Form mistress' },
  { value: 'HEAD_OF_DEPARTMENT', label: 'Head of department' },
];

const VERIFICATION_OPTIONS = [
  { value: 'PENDING', label: 'Pending verification' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'REJECTED', label: 'Rejected' },
];

const DOCUMENT_TYPES = [
  { value: 'GENERAL', label: 'General' },
  { value: 'ID_CARD', label: 'ID card' },
  { value: 'CERTIFICATE', label: 'Certificate' },
  { value: 'LICENSE', label: 'Licence' },
  { value: 'CONTRACT', label: 'Contract' },
];

const MAX_DOCUMENT_BYTES = 6 * 1024 * 1024;

function formatDate(value: unknown) {
  if (!value) return '—';
  const date = new Date(value as string);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function toDateInput(value: unknown) {
  if (!value) return '';
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

function resizeImageToDataUrl(file: File, maxDimension = 600): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = String(event.target?.result ?? '');
      const image = new Image();
      image.onload = () => {
        let { width, height } = image;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (context) {
          context.drawImage(image, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        } else {
          resolve(result);
        }
      };
      image.onerror = () => resolve(result);
      image.src = result;
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function TeacherProfilePage() {
  const params = useParams<{ id: string }>();
  const teacherId = params?.id;
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);

  // Mirrors the @Roles guards on the teacher endpoints.
  const canEdit = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER'].includes(role));
  const canManageRecords = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER'].includes(role),
  );
  const canAssignDuties = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'HR', 'HR_OFFICER', 'ACADEMIC_COORDINATOR'].includes(role),
  );
  const canAssignTeaching = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));
  const canInvite = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [teacher, setTeacher] = useState<any>(null);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [qualifications, setQualifications] = useState<any[]>([]);
  const [certifications, setCertifications] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [workSummary, setWorkSummary] = useState<any>(null);
  const [dutyCatalog, setDutyCatalog] = useState<any[]>([]);
  const [teacherDuties, setTeacherDuties] = useState<string[]>([]);
  const [savingDuties, setSavingDuties] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [partialWarning, setPartialWarning] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('teaching');

  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [qualOpen, setQualOpen] = useState(false);
  const [certOpen, setCertOpen] = useState(false);
  const [docOpen, setDocOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'assignment' | 'qualification' | 'certification' | 'document';
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!teacherId) return;
    setLoading(true);
    setError(null);
    setPartialWarning(null);
    try {
      const record = await apiFetch(`/teachers/${teacherId}`);
      setTeacher(record);

      const failed: string[] = [];
      const [qualificationData, certificationData, documentData, assignmentData] = await Promise.all([
        apiFetch(`/teachers/${teacherId}/qualifications`).catch(() => {
          failed.push('qualifications');
          return [];
        }),
        apiFetch(`/teachers/${teacherId}/certifications`).catch(() => {
          failed.push('certifications');
          return [];
        }),
        apiFetch(`/teachers/${teacherId}/documents`).catch(() => {
          failed.push('documents');
          return [];
        }),
        apiFetch('/teacher-assignments').catch(() => {
          failed.push('teaching assignments');
          return null;
        }),
      ]);

      setQualifications(Array.isArray(qualificationData) ? qualificationData : []);
      setCertifications(Array.isArray(certificationData) ? certificationData : []);
      setDocuments(Array.isArray(documentData) ? documentData : []);

      if (Array.isArray(assignmentData)) {
        setAssignments(assignmentData.filter((item: any) => item.teacherId === teacherId));
      } else {
        setAssignments(Array.isArray(record?.assignments) ? record.assignments : []);
      }

      setPartialWarning(
        failed.length ? `Some sections could not be loaded: ${failed.join(', ')}.` : null,
      );
    } catch (err) {
      setTeacher(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [teacherId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!teacherId || !canAssignDuties) return;
    let cancelled = false;
    apiFetch(`/teachers/${teacherId}/duties`)
      .then((result: any) => {
        if (cancelled) return;
        setDutyCatalog(Array.isArray(result?.available) ? result.available : []);
        setTeacherDuties((result?.duties || []).map((item: any) => item.duty));
      })
      .catch(() => {
        if (!cancelled) setDutyCatalog([]);
      });
    apiFetch(`/teachers/${teacherId}/work-summary`)
      .then((result) => {
        if (!cancelled) setWorkSummary(result);
      })
      .catch(() => {
        if (!cancelled) setWorkSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [teacherId, canAssignDuties]);

  async function toggleDuty(key: string) {
    if (!teacherId || savingDuties) return;
    const next = teacherDuties.includes(key)
      ? teacherDuties.filter((item) => item !== key)
      : [...teacherDuties, key];
    const previous = teacherDuties;
    setTeacherDuties(next);
    setSavingDuties(true);
    try {
      const result = await apiFetch(`/teachers/${teacherId}/duties`, {
        method: 'POST',
        body: JSON.stringify({ duties: next }),
      });
      setTeacherDuties((result?.duties || []).map((item: any) => item.duty));
      showFeedback('SUCCESS', next.length === 0 ? 'Duties cleared.' : 'Duties updated.');
    } catch (err) {
      setTeacherDuties(previous);
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setSavingDuties(false);
    }
  }

  async function handlePhotoUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !teacher) return;
    if (!file.type.startsWith('image/')) {
      showFeedback('WARNING', 'Select an image file (JPG, PNG or WEBP).');
      return;
    }
    setUploadingPhoto(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file, 600);
      await apiFetch(`/teachers/${teacher.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ photoUrl: dataUrl }),
      });
      showFeedback('SUCCESS', 'Profile photo updated.');
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function sendInvitation() {
    const email = teacher?.email || teacher?.user?.email;
    if (!email) return;
    setInviting(true);
    try {
      const result = await apiFetch('/users/invitations', {
        method: 'POST',
        body: JSON.stringify({ email, roleName: 'TEACHER' }),
      });
      if (result?.delivery && result.delivery.success === false) {
        showFeedback(
          'WARNING',
          `Invitation created but the email could not be delivered: ${
            result.delivery.error || 'unknown error'
          }. Share the invite link from Users & Permissions.`,
        );
      } else {
        showFeedback('SUCCESS', `Portal invitation sent to ${email}.`);
      }
      setInviteOpen(false);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setInviting(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || !teacherId) return;
    setDeleting(true);
    try {
      const endpoint =
        pendingDelete.kind === 'assignment'
          ? `/teacher-assignments/${pendingDelete.id}`
          : `/teachers/${teacherId}/${pendingDelete.kind}s/${pendingDelete.id}`;
      await apiFetch(endpoint, { method: 'DELETE' });
      showFeedback('SUCCESS', `${pendingDelete.label} removed.`);
      setPendingDelete(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  const displayName = `${teacher?.firstName ?? ''} ${teacher?.lastName ?? ''}`.trim();
  const accountEmail = teacher?.email || teacher?.user?.email || null;
  const hasAccount = Boolean(teacher?.userId);
  const accountActive = teacher?.user?.isActive === true;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Teachers"
        title={displayName || 'Teacher record'}
        description={
          teacher
            ? `${teacher.position?.name || teacher.specialization || 'No position'} · ${
                teacher.department?.name || 'No department'
              }`
            : 'Loading the teacher record.'
        }
        actions={
          <>
            <Link href="/dashboard/hr/staff?type=TEACHER">
              <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Directory
              </Button>
            </Link>
            <Button
              variant="outline"
              onClick={load}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canEdit && !loading && teacher && (
              <Button onClick={() => setEditOpen(true)} leftIcon={<PencilLine className="h-4 w-4" />}>
                Edit details
              </Button>
            )}
          </>
        }
      />

      {loading ? (
        <Card>
          <CardContent className="p-0">
            <SkeletonTable rows={8} />
          </CardContent>
        </Card>
      ) : error || !teacher ? (
        <Card>
          <CardContent className="p-0">
            <ErrorState
              title="Could not load this teacher"
              description={error || 'Teacher record not found.'}
              action={
                <Button variant="outline" onClick={load}>
                  Try again
                </Button>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <>
          {partialWarning && (
            <Alert type="warning" title="Some sections are incomplete">
              {partialWarning}
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-6">
              <Card>
                <CardContent className="space-y-5 p-5">
                  <div className="flex items-center gap-4">
                    <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-surface border border-border bg-muted">
                      {teacher.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={teacher.photoUrl}
                          alt={displayName || 'Teacher photo'}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                          <User className="h-8 w-8" />
                        </span>
                      )}
                      {canEdit && (
                        <label
                          title="Upload profile photo"
                          className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center bg-foreground/60 text-background opacity-0 transition-opacity hover:opacity-100"
                        >
                          <Camera className="h-5 w-5" />
                          <span className="mt-1 text-[10px] font-semibold uppercase tracking-wide">
                            {uploadingPhoto ? 'Saving…' : 'Upload'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={uploadingPhoto}
                            className="sr-only"
                            onChange={handlePhotoUpload}
                          />
                        </label>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="info">Teacher</Badge>
                        <Badge variant={EMPLOYEE_STATUS_VARIANTS[teacher.status] ?? 'neutral'}>
                          {humanizeStatus(teacher.status)}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {teacher.employeeId || 'No employee ID'}
                      </p>
                    </div>
                  </div>

                  <dl className="space-y-3">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 text-muted-foreground">
                        <Mail className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Email
                        </dt>
                        <dd className="truncate text-sm text-foreground">
                          {accountEmail || 'Not on file'}
                        </dd>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 text-muted-foreground">
                        <Phone className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Phone
                        </dt>
                        <dd className="truncate text-sm text-foreground">
                          {teacher.phone || teacher.user?.phone || 'Not on file'}
                        </dd>
                      </div>
                    </div>
                  </dl>

                  <dl className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Department
                      </dt>
                      <dd className="mt-1 text-sm text-foreground">
                        {teacher.department?.name || 'Unassigned'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Position
                      </dt>
                      <dd className="mt-1 text-sm text-foreground">
                        {teacher.position?.name || 'Unassigned'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Specialisation
                      </dt>
                      <dd className="mt-1 text-sm text-foreground">
                        {teacher.specialization || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Joined
                      </dt>
                      <dd className="mt-1 text-sm text-foreground">
                        {formatDate(teacher.dateOfJoining)}
                      </dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Portal access</CardTitle>
                  <CardDescription>
                    {hasAccount
                      ? accountActive
                        ? 'This teacher can sign in to the portal.'
                        : 'The login account exists but is suspended.'
                      : 'No login account has been created yet.'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <StatusBadge
                    status={hasAccount ? (accountActive ? 'ACTIVE' : 'SUSPENDED') : 'DRAFT'}
                    label={
                      hasAccount
                        ? accountActive
                          ? 'Account active'
                          : 'Account suspended'
                        : 'No account'
                    }
                  />
                  {!hasAccount && (
                    <p className="text-sm text-muted-foreground">
                      Send a teacher-role invitation so this teacher can sign in. The invitation
                      grants the teacher role only — no administrative permissions.
                    </p>
                  )}
                  {canInvite && !hasAccount && accountEmail ? (
                    <Button
                      onClick={() => setInviteOpen(true)}
                      leftIcon={<Send className="h-4 w-4" />}
                      fullWidth
                    >
                      Invite to portal
                    </Button>
                  ) : (
                    <Link href="/dashboard/users">
                      <Button variant="outline" fullWidth>
                        Manage in Users &amp; Permissions
                      </Button>
                    </Link>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Work score</CardTitle>
                  <CardDescription>
                    Derived from tasks, class attendance and the latest review.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {workSummary ? (
                    <div className="space-y-4">
                      <div className="flex items-baseline gap-2">
                        <p className="text-3xl font-semibold text-foreground">
                          {workSummary.score === null ? '—' : workSummary.score}
                        </p>
                        <span className="text-xs uppercase tracking-wide text-muted-foreground">
                          / 100
                        </span>
                        {workSummary.band && (
                          <Badge variant="info" className="ml-auto">
                            {humanizeStatus(workSummary.band)}
                          </Badge>
                        )}
                      </div>
                      <div className="space-y-2.5">
                        {(workSummary.components || []).map((component: any) => (
                          <div key={component.key}>
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-foreground">{component.label}</span>
                              <span className="text-muted-foreground">
                                {component.value === null ? '—' : `${component.value}%`}
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary"
                                style={{ width: `${component.value ?? 0}%` }}
                              />
                            </div>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              {component.detail}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Activity appears here once tasks, attendance or reviews are recorded.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="lg:col-span-2">
              <Card>
                <CardContent className="p-5 sm:p-6">
                  <Tabs
                    tabs={TABS}
                    activeTab={activeTab}
                    onChange={(id) => setActiveTab(id as TabId)}
                  >
                    <TabsContent value="teaching">
                      <div className="space-y-4">
                        {canAssignTeaching && (
                          <div className="flex justify-end">
                            <Button
                              size="sm"
                              onClick={() => setAssignOpen(true)}
                              leftIcon={<Plus className="h-4 w-4" />}
                            >
                              Assign subject &amp; class
                            </Button>
                          </div>
                        )}
                        <TableContainer>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Subject</TableHead>
                                <TableHead>Class &amp; section</TableHead>
                                <TableHead>Period</TableHead>
                                <TableHead>Designation</TableHead>
                                <TableHead>Status</TableHead>
                                {canAssignTeaching && <TableHead align="right">Action</TableHead>}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {assignments.length ? (
                                assignments.map((assignment: any) => (
                                  <TableRow key={assignment.id}>
                                    <TableCell className="font-medium text-foreground">
                                      {assignment.subject?.name ?? '—'}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {assignment.section?.class?.name ?? '—'}
                                      {assignment.section?.name
                                        ? ` · ${assignment.section.name}`
                                        : ''}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {assignment.academicYear?.name ?? '—'}
                                      {assignment.term?.name ? ` · ${assignment.term.name}` : ''}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {humanizeStatus(assignment.designation)}
                                    </TableCell>
                                    <TableCell>
                                      <StatusBadge status={assignment.status} />
                                    </TableCell>
                                    {canAssignTeaching && (
                                      <TableCell align="right">
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() =>
                                            setPendingDelete({
                                              kind: 'assignment',
                                              id: assignment.id,
                                              label: `${assignment.subject?.name ?? 'Subject'} — ${
                                                assignment.section?.class?.name ?? 'Class'
                                              }`,
                                            })
                                          }
                                          leftIcon={<Trash2 className="h-4 w-4" />}
                                        >
                                          Remove
                                        </Button>
                                      </TableCell>
                                    )}
                                  </TableRow>
                                ))
                              ) : (
                                <TableEmptyRow colSpan={canAssignTeaching ? 6 : 5}>
                                  <EmptyState
                                    icon={<BookOpen className="h-6 w-6" />}
                                    title="No teaching assignments"
                                    description="Assign this teacher to subjects and class sections to build their timetable."
                                  />
                                </TableEmptyRow>
                              )}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </div>
                    </TabsContent>

                    <TabsContent value="qualifications">
                      <div className="space-y-4">
                        {canManageRecords && (
                          <div className="flex justify-end">
                            <Button
                              size="sm"
                              onClick={() => setQualOpen(true)}
                              leftIcon={<Plus className="h-4 w-4" />}
                            >
                              Add qualification
                            </Button>
                          </div>
                        )}
                        <TableContainer>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Qualification</TableHead>
                                <TableHead>Institution</TableHead>
                                <TableHead>Period</TableHead>
                                <TableHead>Verification</TableHead>
                                {canManageRecords && <TableHead align="right">Action</TableHead>}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {qualifications.length ? (
                                qualifications.map((qualification: any) => (
                                  <TableRow key={qualification.id}>
                                    <TableCell>
                                      <p className="font-medium text-foreground">
                                        {qualification.qualification}
                                      </p>
                                      <p className="text-xs text-muted-foreground">
                                        {qualification.fieldOfStudy}
                                        {qualification.grade ? ` · Grade ${qualification.grade}` : ''}
                                      </p>
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {qualification.institution}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {formatDate(qualification.startDate)} –{' '}
                                      {formatDate(qualification.completionDate)}
                                    </TableCell>
                                    <TableCell>
                                      <StatusBadge status={qualification.verificationStatus} />
                                    </TableCell>
                                    {canManageRecords && (
                                      <TableCell align="right">
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() =>
                                            setPendingDelete({
                                              kind: 'qualification',
                                              id: qualification.id,
                                              label: qualification.qualification,
                                            })
                                          }
                                          leftIcon={<Trash2 className="h-4 w-4" />}
                                        >
                                          Remove
                                        </Button>
                                      </TableCell>
                                    )}
                                  </TableRow>
                                ))
                              ) : (
                                <TableEmptyRow colSpan={canManageRecords ? 5 : 4}>
                                  <EmptyState
                                    icon={<GraduationCap className="h-6 w-6" />}
                                    title="No qualifications recorded"
                                    description="Academic qualifications added to this teacher appear here."
                                  />
                                </TableEmptyRow>
                              )}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </div>
                    </TabsContent>

                    <TabsContent value="certifications">
                      <div className="space-y-4">
                        {canManageRecords && (
                          <div className="flex justify-end">
                            <Button
                              size="sm"
                              onClick={() => setCertOpen(true)}
                              leftIcon={<Plus className="h-4 w-4" />}
                            >
                              Add certification
                            </Button>
                          </div>
                        )}
                        <TableContainer>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Certification</TableHead>
                                <TableHead>Issuer</TableHead>
                                <TableHead>Validity</TableHead>
                                <TableHead>Verification</TableHead>
                                {canManageRecords && <TableHead align="right">Action</TableHead>}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {certifications.length ? (
                                certifications.map((certification: any) => (
                                  <TableRow key={certification.id}>
                                    <TableCell>
                                      <p className="font-medium text-foreground">
                                        {certification.name}
                                      </p>
                                      {certification.certificateNumber && (
                                        <p className="text-xs text-muted-foreground">
                                          No. {certification.certificateNumber}
                                        </p>
                                      )}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {certification.issuingOrganization}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {formatDate(certification.issueDate)} –{' '}
                                      {formatDate(certification.expiryDate)}
                                    </TableCell>
                                    <TableCell>
                                      <StatusBadge status={certification.verificationStatus} />
                                    </TableCell>
                                    {canManageRecords && (
                                      <TableCell align="right">
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() =>
                                            setPendingDelete({
                                              kind: 'certification',
                                              id: certification.id,
                                              label: certification.name,
                                            })
                                          }
                                          leftIcon={<Trash2 className="h-4 w-4" />}
                                        >
                                          Remove
                                        </Button>
                                      </TableCell>
                                    )}
                                  </TableRow>
                                ))
                              ) : (
                                <TableEmptyRow colSpan={canManageRecords ? 5 : 4}>
                                  <EmptyState
                                    icon={<Award className="h-6 w-6" />}
                                    title="No certifications recorded"
                                    description="Professional certifications added to this teacher appear here."
                                  />
                                </TableEmptyRow>
                              )}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </div>
                    </TabsContent>

                    <TabsContent value="documents">
                      <div className="space-y-4">
                        {canManageRecords && (
                          <div className="flex justify-end">
                            <Button
                              size="sm"
                              onClick={() => setDocOpen(true)}
                              leftIcon={<Plus className="h-4 w-4" />}
                            >
                              Add document
                            </Button>
                          </div>
                        )}
                        <TableContainer>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Document</TableHead>
                                <TableHead>Type</TableHead>
                                <TableHead>Added</TableHead>
                                <TableHead>Verification</TableHead>
                                <TableHead align="right">File</TableHead>
                                {canManageRecords && <TableHead align="right">Action</TableHead>}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {documents.length ? (
                                documents.map((document: any) => (
                                  <TableRow key={document.id}>
                                    <TableCell className="font-medium text-foreground">
                                      {document.title}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {humanizeStatus(document.documentType)}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {formatDate(document.createdAt)}
                                    </TableCell>
                                    <TableCell>
                                      <StatusBadge status={document.verificationStatus} />
                                    </TableCell>
                                    <TableCell align="right">
                                      {document.fileUrl ? (
                                        <a
                                          href={document.fileUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
                                        >
                                          Open <ExternalLink className="h-3.5 w-3.5" />
                                        </a>
                                      ) : (
                                        <span className="text-sm text-muted-foreground">—</span>
                                      )}
                                    </TableCell>
                                    {canManageRecords && (
                                      <TableCell align="right">
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() =>
                                            setPendingDelete({
                                              kind: 'document',
                                              id: document.id,
                                              label: document.title,
                                            })
                                          }
                                          leftIcon={<Trash2 className="h-4 w-4" />}
                                        >
                                          Remove
                                        </Button>
                                      </TableCell>
                                    )}
                                  </TableRow>
                                ))
                              ) : (
                                <TableEmptyRow colSpan={canManageRecords ? 6 : 5}>
                                  <EmptyState
                                    icon={<FileText className="h-6 w-6" />}
                                    title="No documents uploaded"
                                    description="Contracts, certificates and other documents appear here."
                                  />
                                </TableEmptyRow>
                              )}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </div>
                    </TabsContent>

                    <TabsContent value="duties">
                      {canAssignDuties ? (
                        <div className="space-y-4">
                          <p className="text-sm text-muted-foreground">
                            Extra school work this teacher may handle. Duties add shortcuts to their
                            account; the base teacher role does not change.
                          </p>
                          {dutyCatalog.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                              Duty options are unavailable right now. Refresh the page to try again.
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {dutyCatalog.map((definition: any) => {
                                const active = teacherDuties.includes(definition.key);
                                return (
                                  <button
                                    key={definition.key}
                                    type="button"
                                    onClick={() => toggleDuty(definition.key)}
                                    disabled={savingDuties}
                                    aria-pressed={active}
                                    className={`flex items-start gap-2.5 rounded-control border px-3 py-2.5 text-left transition-colors ${
                                      active
                                        ? 'border-primary bg-primary/5'
                                        : 'border-border bg-card hover:bg-muted'
                                    }`}
                                  >
                                    <span
                                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                        active
                                          ? 'border-primary bg-primary text-primary-foreground'
                                          : 'border-input bg-card'
                                      }`}
                                    >
                                      {active ? '✓' : ''}
                                    </span>
                                    <span className="min-w-0">
                                      <span className="block text-sm font-medium text-foreground">
                                        {definition.label}
                                      </span>
                                      <span className="block text-xs leading-snug text-muted-foreground">
                                        {definition.description}
                                      </span>
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : (
                        <EmptyState
                          title="Duties are managed by HR"
                          description="Only school administrators, principals and HR officers can change a teacher's duties."
                        />
                      )}
                    </TabsContent>
                  </Tabs>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}

      {editOpen && teacher && (
        <EditTeacherModal
          teacher={teacher}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            showFeedback('SUCCESS', 'Teacher details updated.');
            await load();
          }}
        />
      )}

      {assignOpen && teacher && (
        <AssignTeachingModal
          teacherId={teacher.id}
          onClose={() => setAssignOpen(false)}
          onSaved={async () => {
            setAssignOpen(false);
            showFeedback('SUCCESS', 'Teaching assignment added.');
            await load();
          }}
        />
      )}

      {qualOpen && teacher && (
        <QualificationModal
          teacherId={teacher.id}
          onClose={() => setQualOpen(false)}
          onSaved={async () => {
            setQualOpen(false);
            showFeedback('SUCCESS', 'Qualification added.');
            await load();
          }}
        />
      )}

      {certOpen && teacher && (
        <CertificationModal
          teacherId={teacher.id}
          onClose={() => setCertOpen(false)}
          onSaved={async () => {
            setCertOpen(false);
            showFeedback('SUCCESS', 'Certification added.');
            await load();
          }}
        />
      )}

      {docOpen && teacher && (
        <DocumentModal
          teacherId={teacher.id}
          onClose={() => setDocOpen(false)}
          onSaved={async () => {
            setDocOpen(false);
            showFeedback('SUCCESS', 'Document added.');
            await load();
          }}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        onClose={() => (deleting ? undefined : setPendingDelete(null))}
        onConfirm={confirmDelete}
        title={`Remove ${pendingDelete?.label ?? 'record'}?`}
        description="This permanently removes the record from the teacher's profile. This cannot be undone."
        confirmLabel="Remove"
        variant="danger"
        isLoading={deleting}
      />

      <ConfirmDialog
        isOpen={inviteOpen}
        onClose={() => (inviting ? undefined : setInviteOpen(false))}
        onConfirm={sendInvitation}
        title="Invite teacher to the portal"
        description={`Send a teacher-role invitation to ${accountEmail ?? ''}? The invitation only grants the teacher role — no administrative permissions.`}
        confirmLabel="Send invitation"
        isLoading={inviting}
      />
    </div>
  );
}

function EditTeacherModal({
  teacher,
  onClose,
  onSaved,
}: {
  teacher: any;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    firstName: teacher?.firstName ?? '',
    middleName: teacher?.middleName ?? '',
    lastName: teacher?.lastName ?? '',
    employeeId: teacher?.employeeId ?? '',
    email: teacher?.email ?? '',
    phone: teacher?.phone ?? '',
    specialization: teacher?.specialization ?? '',
    departmentId: teacher?.departmentId ?? teacher?.department?.id ?? '',
    positionId: teacher?.positionId ?? teacher?.position?.id ?? '',
    status: teacher?.status ?? 'ACTIVE',
    photoUrl: teacher?.photoUrl ?? '',
  });
  const [departments, setDepartments] = useState<any[]>([]);
  const [positions, setPositions] = useState<any[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadOptions() {
      setOptionsLoading(true);
      setOptionsError(null);
      try {
        const [departmentData, positionData] = await Promise.all([
          apiFetch('/hr/departments'),
          apiFetch('/hr/positions'),
        ]);
        if (cancelled) return;
        setDepartments(Array.isArray(departmentData) ? departmentData : []);
        setPositions(Array.isArray(positionData) ? positionData : []);
      } catch (err) {
        if (!cancelled) setOptionsError(ApiError.getStandardErrorMessage(err));
      } finally {
        if (!cancelled) setOptionsLoading(false);
      }
    }
    loadOptions();
    return () => {
      cancelled = true;
    };
  }, []);

  const departmentPositions = useMemo(() => {
    if (!form.departmentId) return positions;
    return positions.filter(
      (position) => !position.departmentId || position.departmentId === form.departmentId,
    );
  }, [positions, form.departmentId]);

  function changeDepartment(nextDepartmentId: string) {
    setForm((previous) => {
      const currentPosition = positions.find((position) => position.id === previous.positionId);
      const positionStillValid =
        !currentPosition ||
        !nextDepartmentId ||
        !currentPosition.departmentId ||
        currentPosition.departmentId === nextDepartmentId;
      return {
        ...previous,
        departmentId: nextDepartmentId,
        positionId: positionStillValid ? previous.positionId : '',
      };
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;

    const errors: Record<string, string> = {};
    if (!form.firstName.trim()) errors.firstName = 'First name is required.';
    if (!form.lastName.trim()) errors.lastName = 'Last name is required.';
    if (!form.email.trim()) errors.email = 'A teacher record requires an email address.';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (!form.phone.trim()) {
      errors.phone = 'A teacher record requires a phone number.';
    } else {
      const digits = form.phone.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) {
        errors.phone = 'Enter a valid phone number (7 to 15 digits).';
      }
    }
    if (form.employeeId.trim() && !/^[A-Za-z0-9._-]{2,40}$/.test(form.employeeId.trim())) {
      errors.employeeId = 'Use 2–40 letters, numbers, dots, hyphens or underscores.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      showFeedback('WARNING', 'Fix the highlighted fields before saving.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/teachers/${teacher.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          middleName: form.middleName.trim(),
          employeeId: form.employeeId.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          specialization: form.specialization.trim(),
          status: form.status,
          // Empty strings clear the department, position and photo.
          departmentId: form.departmentId,
          positionId: form.positionId,
          photoUrl: form.photoUrl.trim(),
        }),
      });
      onSaved();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Edit teacher details"
      size="xl"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="edit-teacher-form" isLoading={saving}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-teacher-form" onSubmit={submit} className="space-y-6" noValidate>
        {optionsError && (
          <p role="alert" className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
            {optionsError}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
            {error}
          </p>
        )}

        <div className="space-y-2">
          <p className="text-sm font-semibold text-foreground">Profile photo</p>
          <div className="flex flex-wrap items-center gap-4 rounded-surface border border-border p-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-surface border border-border bg-muted">
              {form.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={form.photoUrl} alt="Preview" className="h-full w-full object-cover" />
              ) : (
                <User className="h-7 w-7 text-muted-foreground" />
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-control border border-input bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
                <Upload className="h-4 w-4" />
                Upload image
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    if (!file.type.startsWith('image/')) {
                      showFeedback('WARNING', 'Select an image file (JPG, PNG or WEBP).');
                      return;
                    }
                    const dataUrl = await resizeImageToDataUrl(file, 600);
                    setForm((previous) => ({ ...previous, photoUrl: dataUrl }));
                  }}
                />
              </label>
              {form.photoUrl && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForm((previous) => ({ ...previous, photoUrl: '' }))}
                >
                  Remove photo
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="First name"
            required
            value={form.firstName}
            error={fieldErrors.firstName}
            onChange={(event) => setForm({ ...form, firstName: event.target.value })}
          />
          <Input
            label="Last name"
            required
            value={form.lastName}
            error={fieldErrors.lastName}
            onChange={(event) => setForm({ ...form, lastName: event.target.value })}
          />
          <Input
            label="Middle name"
            value={form.middleName}
            onChange={(event) => setForm({ ...form, middleName: event.target.value })}
          />
          <Input
            label="Employee ID"
            value={form.employeeId}
            error={fieldErrors.employeeId}
            helperText="Leave blank to keep the existing number."
            onChange={(event) => setForm({ ...form, employeeId: event.target.value })}
          />
          <Input
            label="Email"
            type="email"
            required
            value={form.email}
            error={fieldErrors.email}
            helperText="Used for the portal invitation and must be unique."
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
          <Input
            label="Phone"
            type="tel"
            required
            value={form.phone}
            error={fieldErrors.phone}
            helperText="Every teacher needs a unique phone number."
            onChange={(event) => setForm({ ...form, phone: event.target.value })}
          />
          <Select
            label="Department"
            value={form.departmentId}
            loading={optionsLoading}
            searchable={departments.length > 10}
            options={[
              { value: '', label: 'No department' },
              ...departments.map((department) => ({
                value: department.id,
                label: department.name,
                description: department.code,
              })),
            ]}
            onChange={(event) => changeDepartment(event.target.value)}
          />
          <Select
            label="Position"
            value={form.positionId}
            loading={optionsLoading}
            searchable={departmentPositions.length > 10}
            disabled={optionsLoading || (Boolean(form.departmentId) && departmentPositions.length === 0)}
            placeholder={
              form.departmentId && departmentPositions.length === 0
                ? 'No positions for this department'
                : 'No position'
            }
            options={[
              { value: '', label: 'No position' },
              ...departmentPositions.map((position) => ({
                value: position.id,
                label: position.name,
                description: position.department?.name,
              })),
            ]}
            onChange={(event) => setForm({ ...form, positionId: event.target.value })}
          />
          <Input
            label="Specialisation"
            value={form.specialization}
            onChange={(event) => setForm({ ...form, specialization: event.target.value })}
          />
          <Select
            label="Employment status"
            value={form.status}
            options={STATUS_OPTIONS}
            helperText="Only active teachers can be assigned to classes or timetables."
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />
        </div>

        <p className="text-sm text-muted-foreground">
          Employment type, contract dates and emergency contacts are held on the HR record. Open the
          staff profile to review them.
        </p>
      </form>
    </Modal>
  );
}

function AssignTeachingModal({
  teacherId,
  onClose,
  onSaved,
}: {
  teacherId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [terms, setTerms] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [form, setForm] = useState({
    academicYearId: '',
    termId: '',
    classId: '',
    sectionId: '',
    subjectId: '',
    designation: 'SUBJECT_TEACHER',
  });
  const [loading, setLoading] = useState(true);
  const [loadingSections, setLoadingSections] = useState(false);
  const [loadingTerms, setLoadingTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadOptions() {
      setLoading(true);
      setError(null);
      try {
        const [yearData, classData, subjectData] = await Promise.all([
          apiFetch('/academic-years'),
          apiFetch('/classes'),
          apiFetch('/subjects'),
        ]);
        if (cancelled) return;
        const years = Array.isArray(yearData) ? yearData : [];
        setAcademicYears(years);
        setClasses(Array.isArray(classData) ? classData : []);
        setSubjects(Array.isArray(subjectData) ? subjectData : []);
        const current = years.find((year: any) => year.isCurrent) ?? years[0];
        if (current) setForm((previous) => ({ ...previous, academicYearId: current.id }));
      } catch (err) {
        if (!cancelled) setError(ApiError.getStandardErrorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadOptions();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!form.classId) {
      setSections([]);
      return;
    }
    let cancelled = false;
    setLoadingSections(true);
    apiFetch(`/sections/by-class/${form.classId}`)
      .then((result) => {
        if (!cancelled) setSections(Array.isArray(result) ? result : []);
      })
      .catch((err) => {
        if (!cancelled) {
          setSections([]);
          setError(ApiError.getStandardErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSections(false);
      });
    return () => {
      cancelled = true;
    };
  }, [form.classId]);

  useEffect(() => {
    if (!form.academicYearId) {
      setTerms([]);
      return;
    }
    let cancelled = false;
    setLoadingTerms(true);
    apiFetch(`/academic-terms/by-year/${form.academicYearId}`)
      .then((result) => {
        if (!cancelled) setTerms(Array.isArray(result) ? result : []);
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingTerms(false);
      });
    return () => {
      cancelled = true;
    };
  }, [form.academicYearId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.academicYearId || !form.classId || !form.sectionId || !form.subjectId) {
      setError('Select an academic year, class, section and subject.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/teacher-assignments', {
        method: 'POST',
        body: JSON.stringify({
          teacherId,
          subjectId: form.subjectId,
          sectionId: form.sectionId,
          academicYearId: form.academicYearId,
          ...(form.termId ? { termId: form.termId } : {}),
          designation: form.designation,
        }),
      });
      onSaved();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Assign subject and class"
      description="Creates a teaching assignment for this teacher."
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="assign-teaching-form" isLoading={saving}>
            Assign
          </Button>
        </>
      }
    >
      <form id="assign-teaching-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
            {error}
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Academic year"
            required
            value={form.academicYearId}
            loading={loading}
            searchable={academicYears.length > 10}
            options={academicYears.map((year) => ({
              value: year.id,
              label: year.name,
              description: year.isCurrent ? 'Current year' : undefined,
            }))}
            onChange={(event) =>
              setForm({ ...form, academicYearId: event.target.value, termId: '' })
            }
          />
          <Select
            label="Term"
            value={form.termId}
            loading={loadingTerms}
            disabled={!form.academicYearId}
            options={[
              { value: '', label: 'Whole academic year' },
              ...terms.map((term) => ({ value: term.id, label: term.name })),
            ]}
            onChange={(event) => setForm({ ...form, termId: event.target.value })}
          />
          <Select
            label="Class"
            required
            value={form.classId}
            loading={loading}
            searchable={classes.length > 10}
            options={classes.map((item) => ({ value: item.id, label: item.name }))}
            onChange={(event) =>
              setForm({ ...form, classId: event.target.value, sectionId: '' })
            }
          />
          <Select
            label="Section"
            required
            value={form.sectionId}
            loading={loadingSections}
            searchable={sections.length > 10}
            disabled={!form.classId}
            placeholder={form.classId ? 'Select a section' : 'Select a class first'}
            emptyMessage="This class has no sections yet."
            options={sections.map((section) => ({ value: section.id, label: section.name }))}
            onChange={(event) => setForm({ ...form, sectionId: event.target.value })}
          />
          <Select
            label="Subject"
            required
            value={form.subjectId}
            loading={loading}
            searchable={subjects.length > 10}
            options={subjects.map((subject) => ({
              value: subject.id,
              label: subject.name,
              description: subject.code,
            }))}
            onChange={(event) => setForm({ ...form, subjectId: event.target.value })}
          />
          <Select
            label="Designation"
            value={form.designation}
            options={DESIGNATION_OPTIONS}
            onChange={(event) => setForm({ ...form, designation: event.target.value })}
          />
        </div>
      </form>
    </Modal>
  );
}

function QualificationModal({
  teacherId,
  onClose,
  onSaved,
}: {
  teacherId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    institution: '',
    qualification: '',
    fieldOfStudy: '',
    startDate: '',
    completionDate: '',
    grade: '',
    verificationStatus: 'PENDING',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (
      !form.institution.trim() ||
      !form.qualification.trim() ||
      !form.fieldOfStudy.trim() ||
      !form.startDate
    ) {
      setError('Institution, qualification, field of study and start date are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/teachers/${teacherId}/qualifications`, {
        method: 'POST',
        body: JSON.stringify({
          institution: form.institution.trim(),
          qualification: form.qualification.trim(),
          fieldOfStudy: form.fieldOfStudy.trim(),
          startDate: new Date(`${form.startDate}T00:00:00Z`).toISOString(),
          ...(form.completionDate
            ? { completionDate: new Date(`${form.completionDate}T00:00:00Z`).toISOString() }
            : {}),
          ...(form.grade.trim() ? { grade: form.grade.trim() } : {}),
          verificationStatus: form.verificationStatus,
        }),
      });
      onSaved();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Add educational qualification"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="qualification-form" isLoading={saving}>
            Add qualification
          </Button>
        </>
      }
    >
      <form id="qualification-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
            {error}
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Qualification"
            required
            placeholder="e.g. B.Sc. Mathematics"
            value={form.qualification}
            onChange={(event) => setForm({ ...form, qualification: event.target.value })}
          />
          <Input
            label="Institution"
            required
            value={form.institution}
            onChange={(event) => setForm({ ...form, institution: event.target.value })}
          />
          <Input
            label="Field of study"
            required
            value={form.fieldOfStudy}
            onChange={(event) => setForm({ ...form, fieldOfStudy: event.target.value })}
          />
          <Input
            label="Grade"
            value={form.grade}
            onChange={(event) => setForm({ ...form, grade: event.target.value })}
          />
          <DateField
            label="Start date"
            required
            value={form.startDate}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(value) => setForm({ ...form, startDate: value })}
          />
          <DateField
            label="Completion date"
            value={form.completionDate}
            min={form.startDate || undefined}
            onChange={(value) => setForm({ ...form, completionDate: value })}
          />
        </div>
        <Select
          label="Verification status"
          value={form.verificationStatus}
          options={VERIFICATION_OPTIONS}
          onChange={(event) => setForm({ ...form, verificationStatus: event.target.value })}
        />
      </form>
    </Modal>
  );
}

function CertificationModal({
  teacherId,
  onClose,
  onSaved,
}: {
  teacherId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    name: '',
    issuingOrganization: '',
    certificateNumber: '',
    issueDate: '',
    expiryDate: '',
    verificationStatus: 'PENDING',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.issuingOrganization.trim() || !form.issueDate) {
      setError('Certification name, issuing organisation and issue date are required.');
      return;
    }
    if (form.expiryDate && form.expiryDate < form.issueDate) {
      setError('The expiry date must be on or after the issue date.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/teachers/${teacherId}/certifications`, {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          issuingOrganization: form.issuingOrganization.trim(),
          ...(form.certificateNumber.trim()
            ? { certificateNumber: form.certificateNumber.trim() }
            : {}),
          issueDate: new Date(`${form.issueDate}T00:00:00Z`).toISOString(),
          ...(form.expiryDate
            ? { expiryDate: new Date(`${form.expiryDate}T00:00:00Z`).toISOString() }
            : {}),
          verificationStatus: form.verificationStatus,
        }),
      });
      onSaved();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Add professional certification"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="certification-form" isLoading={saving}>
            Add certification
          </Button>
        </>
      }
    >
      <form id="certification-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
            {error}
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Certification name"
            required
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Issuing organisation"
            required
            value={form.issuingOrganization}
            onChange={(event) => setForm({ ...form, issuingOrganization: event.target.value })}
          />
          <Input
            label="Certificate number"
            value={form.certificateNumber}
            onChange={(event) => setForm({ ...form, certificateNumber: event.target.value })}
          />
          <Select
            label="Verification status"
            value={form.verificationStatus}
            options={VERIFICATION_OPTIONS}
            onChange={(event) => setForm({ ...form, verificationStatus: event.target.value })}
          />
          <DateField
            label="Issue date"
            required
            value={form.issueDate}
            onChange={(value) => setForm({ ...form, issueDate: value })}
          />
          <DateField
            label="Expiry date"
            value={form.expiryDate}
            min={form.issueDate || undefined}
            onChange={(value) => setForm({ ...form, expiryDate: value })}
          />
        </div>
      </form>
    </Modal>
  );
}

function DocumentModal({
  teacherId,
  onClose,
  onSaved,
}: {
  teacherId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState('');
  const [documentType, setDocumentType] = useState('GENERAL');
  const [fileName, setFileName] = useState('');
  const [filePath, setFilePath] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!fileName.trim() || !filePath.trim()) {
      setError('Attach a file or paste a link to the document.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/teachers/${teacherId}/documents`, {
        method: 'POST',
        body: JSON.stringify({
          // The API requires fileName and filePath.
          fileName: fileName.trim(),
          filePath: filePath.trim(),
          title: title.trim() || fileName.trim(),
          documentType,
          fileUrl: filePath.trim(),
          storageKey: fileName.trim(),
          ...(expiryDate ? { expiryDate: new Date(`${expiryDate}T00:00:00Z`).toISOString() } : {}),
        }),
      });
      onSaved();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Add document"
      size="md"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="teacher-document-form" isLoading={saving}>
            Add document
          </Button>
        </>
      }
    >
      <form id="teacher-document-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
            {error}
          </p>
        )}

        <Input
          label="Title"
          value={title}
          helperText="Defaults to the file name when left blank."
          onChange={(event) => setTitle(event.target.value)}
        />
        <Select
          label="Document type"
          value={documentType}
          options={DOCUMENT_TYPES}
          onChange={(event) => setDocumentType(event.target.value)}
        />

        <div className="space-y-2">
          <p className="text-sm font-medium text-foreground">Document file</p>
          <div className="space-y-3 rounded-surface border border-border p-4">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-control border border-input bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
              <Upload className="h-4 w-4" />
              Select a file
              <input
                type="file"
                className="sr-only"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  if (file.size > MAX_DOCUMENT_BYTES) {
                    setError('The file must be 6 MB or smaller.');
                    return;
                  }
                  const dataUrl = await fileToDataUrl(file);
                  setFileName(file.name);
                  setFilePath(dataUrl);
                  setTitle((current) => current.trim() || file.name);
                  setError(null);
                }}
              />
            </label>
            {fileName && <p className="text-sm text-muted-foreground">Attached: {fileName}</p>}
            <Input
              label="Or paste an external link"
              type="url"
              placeholder="https://…"
              value={filePath.startsWith('data:') ? '' : filePath}
              onChange={(event) => {
                setFilePath(event.target.value);
                setFileName(event.target.value ? event.target.value.split('/').pop() || 'Document' : '');
              }}
            />
          </div>
        </div>

        <DateField label="Expiry date" value={expiryDate} onChange={setExpiryDate} />
      </form>
    </Modal>
  );
}
