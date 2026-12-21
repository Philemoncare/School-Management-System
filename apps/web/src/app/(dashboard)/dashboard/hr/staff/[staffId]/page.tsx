'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Camera,
  ExternalLink,
  GraduationCap,
  Mail,
  PencilLine,
  Phone,
  Plus,
  RefreshCw,
  Send,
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
import { Textarea } from '@/components/ui/textarea';
import { DateField } from '@/components/ui/date-field';
import { Modal } from '@/components/ui/modal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Tabs, TabsContent } from '@/components/ui/tabs';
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

type TabId = 'employment' | 'qualifications' | 'documents' | 'attendance' | 'leave';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'employment', label: 'Employment' },
  { id: 'qualifications', label: 'Qualifications' },
  { id: 'documents', label: 'Documents' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'leave', label: 'Leave' },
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

const ATTENDANCE_VARIANTS: Record<string, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  PRESENT: 'success',
  LATE: 'warning',
  ABSENT: 'error',
  EXCUSED: 'info',
  ON_LEAVE: 'info',
  REMOTE: 'info',
  HALF_DAY: 'warning',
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

const EMPLOYMENT_TYPE_OPTIONS = [
  { value: '', label: 'Not specified' },
  { value: 'FULL_TIME', label: 'Full-time' },
  { value: 'PART_TIME', label: 'Part-time' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'CASUAL', label: 'Casual' },
  { value: 'INTERN', label: 'Intern' },
  { value: 'VOLUNTEER', label: 'Volunteer' },
];

const GENDER_OPTIONS = [
  { value: '', label: 'Not specified' },
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'OTHER', label: 'Other' },
  { value: 'UNSPECIFIED', label: 'Unspecified' },
];

const DOCUMENT_TYPES = [
  'Contract',
  'Certificate',
  'Identification',
  'Police clearance',
  'Medical report',
  'Reference letter',
  'Other',
];

const MAX_DOCUMENT_BYTES = 6 * 1024 * 1024;

function formatDate(value: unknown) {
  if (!value) return '-';
  const date = new Date(value as string);
  return Number.isNaN(date.getTime())
    ? '-'
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatTime(value: unknown) {
  if (!value) return '-';
  const date = new Date(value as string);
  return Number.isNaN(date.getTime())
    ? '-'
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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

export default function StaffProfilePage() {
  const { staffId } = useParams<{ staffId: string }>();
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);

  const canEditStaff = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'HR', 'HR_OFFICER'].includes(role),
  );
  const canEditTeacher = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER'].includes(role),
  );
  // Matches @Roles on POST /hr/documents.
  const canManageDocuments = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR'].includes(role),
  );
  const canAssignDuties = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'HR', 'HR_OFFICER', 'ACADEMIC_COORDINATOR'].includes(role),
  );
  const canInvite = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('employment');
  const [editOpen, setEditOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [dutyCatalog, setDutyCatalog] = useState<any[]>([]);
  const [teacherDuties, setTeacherDuties] = useState<string[]>([]);
  const [savingDuties, setSavingDuties] = useState(false);
  const [workSummary, setWorkSummary] = useState<any>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const profile = await apiFetch(`/hr/staff/${staffId}/profile`);
      setData(profile);
    } catch (err) {
      setData(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [staffId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const entityType: 'STAFF' | 'TEACHER' = data?.entityType === 'TEACHER' ? 'TEACHER' : 'STAFF';
  const teacherId = entityType === 'TEACHER' ? data?.profile?.id : null;
  const canEdit = entityType === 'TEACHER' ? canEditTeacher : canEditStaff;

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
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showFeedback('WARNING', 'Select an image file (JPG, PNG or WEBP).');
      return;
    }
    setUploadingPhoto(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file, 600);
      await apiFetch(entityType === 'TEACHER' ? `/teachers/${data.profile.id}` : `/staff/${data.profile.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ photoUrl: dataUrl }),
      });
      showFeedback('SUCCESS', 'Profile photo updated.');
      await loadProfile();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function sendInvitation() {
    const email = data?.profile?.email || data?.profile?.user?.email;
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

  const profile = data?.profile;
  const summary = data?.summary ?? {};
  const displayName = `${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`.trim();
  const accountEmail = profile?.email || profile?.user?.email || null;
  const canInviteTeacher =
    canInvite && entityType === 'TEACHER' && data?.accountStatus === 'NOT_CREATED' && Boolean(accountEmail);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Human resources"
        title={displayName || 'Employee record'}
        description={
          profile
            ? `${profile.position?.name || profile.designation || profile.specialization || 'No position'} · ${
                profile.department?.name || 'No department'
              }`
            : 'Loading the employee record.'
        }
        actions={
          <>
            <Link href="/dashboard/hr/staff">
              <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Directory
              </Button>
            </Link>
            <Button
              variant="outline"
              onClick={loadProfile}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canEdit && !loading && data && (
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
      ) : error || !data ? (
        <Card>
          <CardContent className="p-0">
            <ErrorState
              title="Could not load this employee record"
              description={error || 'Employee record not found.'}
              action={
                <Button variant="outline" onClick={loadProfile}>
                  Try again
                </Button>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6">
            <Card>
              <CardContent className="space-y-5 p-5">
                <div className="flex items-center gap-4">
                  <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-surface border border-border bg-muted">
                    {profile?.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={profile.photoUrl}
                        alt={displayName || 'Employee photo'}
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
                      <Badge variant={entityType === 'TEACHER' ? 'info' : 'neutral'}>
                        {entityType === 'TEACHER' ? 'Teacher' : 'Staff'}
                      </Badge>
                      <Badge variant={EMPLOYEE_STATUS_VARIANTS[profile?.status] ?? 'neutral'}>
                        {humanizeStatus(profile?.status)}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {profile?.employeeId || 'No employee ID'}
                    </p>
                  </div>
                </div>

                {data.completion && (
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Profile completion
                      </p>
                      <p className="text-xs font-semibold text-foreground">
                        {data.completion.percent}%
                      </p>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${data.completion.percent}%` }}
                      />
                    </div>
                    {!data.completion.complete && data.completion.missingFields?.length > 0 && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Missing: {data.completion.missingFields.join(', ')}
                      </p>
                    )}
                  </div>
                )}

                <dl className="space-y-3">
                  <ContactRow
                    icon={<Mail className="h-4 w-4" />}
                    label="Email"
                    value={accountEmail || 'Not on file'}
                  />
                  <ContactRow
                    icon={<Phone className="h-4 w-4" />}
                    label="Phone"
                    value={profile?.phone || profile?.user?.phone || 'Not on file'}
                  />
                </dl>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Portal access</CardTitle>
                <CardDescription>
                  {data.accountStatus === 'ACTIVE'
                    ? 'This employee can sign in to the portal.'
                    : data.accountStatus === 'SUSPENDED'
                      ? 'The login account exists but is suspended.'
                      : 'No login account has been created yet.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <StatusBadge
                  status={
                    data.accountStatus === 'ACTIVE'
                      ? 'ACTIVE'
                      : data.accountStatus === 'SUSPENDED'
                        ? 'SUSPENDED'
                        : 'DRAFT'
                  }
                  label={
                    data.accountStatus === 'ACTIVE'
                      ? 'Account active'
                      : data.accountStatus === 'SUSPENDED'
                        ? 'Account suspended'
                        : 'No account'
                  }
                />
                {data.accountStatus === 'NOT_CREATED' && entityType === 'TEACHER' && (
                  <p className="text-sm text-muted-foreground">
                    Send a teacher-role invitation so this teacher can sign in. The invitation grants
                    the teacher role only - no administrative permissions.
                  </p>
                )}
                {canInviteTeacher ? (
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
                <CardTitle>Workforce pulse</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Attendance
                  </p>
                  <p className="mt-1 text-xl font-semibold text-foreground">
                    {summary.attendanceRate == null ? '-' : `${summary.attendanceRate}%`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {summary.attendanceRecords
                      ? `${summary.attendanceRecords} recent record${
                          summary.attendanceRecords === 1 ? '' : 's'
                        }`
                      : 'No attendance recorded'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Leave used
                  </p>
                  <p className="mt-1 text-xl font-semibold text-foreground">
                    {data.leaveBalances?.length
                      ? `${summary.usedDays ?? 0}/${summary.entitledDays ?? 0}`
                      : '-'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {data.leaveBalances?.length
                      ? `${summary.pendingLeaveRequests ?? 0} pending request${
                          (summary.pendingLeaveRequests ?? 0) === 1 ? '' : 's'
                        }`
                      : 'No leave balances set up'}
                  </p>
                </div>
              </CardContent>
            </Card>

            {entityType === 'TEACHER' && canAssignDuties && (
              <Card>
                <CardHeader>
                  <CardTitle>Work score</CardTitle>
                  <CardDescription>
                    Derived from attendance, tasks, classes and results.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {workSummary ? (
                    <div className="space-y-4">
                      <div className="flex items-baseline gap-2">
                        <p className="text-3xl font-semibold text-foreground">
                          {workSummary.score === null ? '-' : workSummary.score}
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
                                {component.value === null ? '-' : `${component.value}%`}
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary"
                                style={{ width: `${component.value ?? 0}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Activity appears here once attendance, tasks or reviews are recorded.
                    </p>
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          <div className="lg:col-span-2">
            <Card>
              <CardContent className="p-5 sm:p-6">
                <Tabs
                  tabs={TABS}
                  activeTab={activeTab}
                  onChange={(id) => setActiveTab(id as TabId)}
                >
                  <TabsContent value="employment">
                    <div className="space-y-6">
                      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <ProfileField label="Employee ID" value={profile?.employeeId || 'Not assigned'} />
                        <ProfileField label="Employment status" value={humanizeStatus(profile?.status)} />
                        <ProfileField label="Department" value={profile?.department?.name || 'Unassigned'} />
                        <ProfileField label="Position" value={profile?.position?.name || 'Unassigned'} />
                        <ProfileField
                          label={entityType === 'TEACHER' ? 'Specialisation' : 'Designation'}
                          value={
                            (entityType === 'TEACHER'
                              ? profile?.specialization
                              : profile?.designation) || '-'
                          }
                        />
                        <ProfileField
                          label="Employment type"
                          value={profile?.employmentType ? humanizeStatus(profile.employmentType) : '-'}
                        />
                        <ProfileField label="Commencement date" value={formatDate(profile?.commencementDate)} />
                        <ProfileField label="Contract end date" value={formatDate(profile?.contractEndDate)} />
                        <ProfileField label="Record email" value={profile?.email || 'Not on file'} />
                        <ProfileField label="Record phone" value={profile?.phone || 'Not on file'} />
                        <ProfileField label="Login email" value={profile?.user?.email || 'No login account'} />
                        <ProfileField label="Record created" value={formatDate(profile?.createdAt)} />
                      </dl>

                      {entityType === 'TEACHER' && profile?.responsibilities && (
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Responsibilities
                          </p>
                          <p className="mt-1 text-sm text-foreground">{profile.responsibilities}</p>
                        </div>
                      )}

                      {entityType === 'STAFF' && profile?.responsibilities && (
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Responsibilities
                          </p>
                          <p className="mt-1 text-sm text-foreground">{profile.responsibilities}</p>
                        </div>
                      )}

                      {entityType === 'TEACHER' && canAssignDuties && (
                        <div className="border-t border-border pt-5">
                          <h3 className="text-sm font-semibold text-foreground">Daily duties</h3>
                          <p className="mt-1 text-sm text-muted-foreground">
                            Extra school work this teacher may handle. Duties add shortcuts to their
                            account; the base teacher role does not change.
                          </p>
                          {dutyCatalog.length === 0 ? (
                            <p className="mt-4 text-sm text-muted-foreground">
                              Duty options are unavailable right now. Refresh the page to try again.
                            </p>
                          ) : (
                            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                      )}
                    </div>
                  </TabsContent>

                  <TabsContent value="qualifications">
                    <TableContainer>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Qualification</TableHead>
                            <TableHead>Institution</TableHead>
                            <TableHead>Period</TableHead>
                            <TableHead>Verification</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.qualifications?.length ? (
                            data.qualifications.map((qualification: any) => (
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
                                  {formatDate(qualification.startDate)} -{' '}
                                  {formatDate(qualification.completionDate)}
                                </TableCell>
                                <TableCell>
                                  <StatusBadge status={qualification.verificationStatus} />
                                </TableCell>
                              </TableRow>
                            ))
                          ) : (
                            <TableEmptyRow colSpan={4}>
                              <EmptyState
                                icon={<GraduationCap className="h-6 w-6" />}
                                title="No qualifications recorded"
                                description="Academic and professional qualifications added to this record appear here."
                              />
                            </TableEmptyRow>
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </TabsContent>

                  <TabsContent value="documents">
                    <div className="space-y-4">
                      {canManageDocuments && (
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            onClick={() => setUploadOpen(true)}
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
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {data.documents?.length ? (
                              data.documents.map((document: any) => (
                                <TableRow key={document.id}>
                                  <TableCell className="font-medium text-foreground">
                                    {document.title}
                                  </TableCell>
                                  <TableCell className="text-muted-foreground">
                                    {document.documentType}
                                  </TableCell>
                                  <TableCell className="text-muted-foreground">
                                    {formatDate(document.createdAt)}
                                  </TableCell>
                                  <TableCell>
                                    <StatusBadge status={document.verificationStatus} />
                                  </TableCell>
                                  <TableCell align="right">
                                    <a
                                      href={document.fileUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
                                    >
                                      Open <ExternalLink className="h-3.5 w-3.5" />
                                    </a>
                                  </TableCell>
                                </TableRow>
                              ))
                            ) : (
                              <TableEmptyRow colSpan={5}>
                                <EmptyState
                                  title="No documents uploaded"
                                  description="Add contracts, certificates and other employment documents."
                                />
                              </TableEmptyRow>
                            )}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    </div>
                  </TabsContent>

                  <TabsContent value="attendance">
                    <TableContainer>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Date</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Check in</TableHead>
                            <TableHead>Check out</TableHead>
                            <TableHead>Notes</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.attendance?.length ? (
                            data.attendance.map((record: any) => (
                              <TableRow key={record.id}>
                                <TableCell className="text-foreground">
                                  {formatDate(record.date)}
                                </TableCell>
                                <TableCell>
                                  <Badge variant={ATTENDANCE_VARIANTS[record.status] ?? 'neutral'}>
                                    {humanizeStatus(record.status)}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-muted-foreground">
                                  {formatTime(record.checkIn)}
                                </TableCell>
                                <TableCell className="text-muted-foreground">
                                  {formatTime(record.checkOut)}
                                </TableCell>
                                <TableCell className="text-muted-foreground">
                                  {record.notes || '-'}
                                </TableCell>
                              </TableRow>
                            ))
                          ) : (
                            <TableEmptyRow colSpan={5}>
                              <EmptyState
                                title="No attendance records"
                                description="Attendance recorded for this employee appears here."
                                actionButton={
                                  <Link href="/dashboard/hr/attendance">
                                    <Button variant="outline">Open the attendance register</Button>
                                  </Link>
                                }
                              />
                            </TableEmptyRow>
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </TabsContent>

                  <TabsContent value="leave">
                    <div className="space-y-6">
                      <div>
                        <h3 className="mb-3 text-sm font-semibold text-foreground">Leave balances</h3>
                        <TableContainer>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Leave type</TableHead>
                                <TableHead>Period</TableHead>
                                <TableHead align="right">Entitled</TableHead>
                                <TableHead align="right">Used</TableHead>
                                <TableHead align="right">Pending</TableHead>
                                <TableHead align="right">Remaining</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {data.leaveBalances?.length ? (
                                data.leaveBalances.map((balance: any) => (
                                  <TableRow key={balance.id}>
                                    <TableCell className="font-medium text-foreground">
                                      {balance.leaveType?.name ?? 'Leave'}
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {balance.period}
                                    </TableCell>
                                    <TableCell align="right" className="text-foreground">
                                      {Number(balance.entitledDays ?? 0)}
                                    </TableCell>
                                    <TableCell align="right" className="text-foreground">
                                      {Number(balance.usedDays ?? 0)}
                                    </TableCell>
                                    <TableCell align="right" className="text-foreground">
                                      {Number(balance.pendingDays ?? 0)}
                                    </TableCell>
                                    <TableCell align="right" className="text-foreground">
                                      {Math.max(
                                        Number(balance.entitledDays ?? 0) -
                                          Number(balance.usedDays ?? 0) -
                                          Number(balance.pendingDays ?? 0),
                                        0,
                                      )}
                                    </TableCell>
                                  </TableRow>
                                ))
                              ) : (
                                <TableEmptyRow colSpan={6}>
                                  <EmptyState
                                    title="No leave balances set up"
                                    description="Leave balances are configured per leave type and period."
                                  />
                                </TableEmptyRow>
                              )}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </div>

                      <div>
                        <h3 className="mb-3 text-sm font-semibold text-foreground">Leave requests</h3>
                        <TableContainer>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Leave type</TableHead>
                                <TableHead>Period</TableHead>
                                <TableHead align="right">Days</TableHead>
                                <TableHead>Status</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {data.leaveRequests?.length ? (
                                data.leaveRequests.map((request: any) => (
                                  <TableRow key={request.id}>
                                    <TableCell>
                                      <p className="font-medium text-foreground">
                                        {request.leaveType?.name ?? 'Leave'}
                                      </p>
                                      <p className="line-clamp-2 text-xs text-muted-foreground">
                                        {request.reason}
                                      </p>
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      {formatDate(request.startDate)} - {formatDate(request.endDate)}
                                    </TableCell>
                                    <TableCell align="right" className="text-foreground">
                                      {Number(request.totalDays)}
                                    </TableCell>
                                    <TableCell>
                                      <StatusBadge status={request.status} />
                                    </TableCell>
                                  </TableRow>
                                ))
                              ) : (
                                <TableEmptyRow colSpan={4}>
                                  <EmptyState
                                    title="No leave requests"
                                    description="Requests submitted by this employee appear here."
                                  />
                                </TableEmptyRow>
                              )}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {editOpen && data && (
        <EditDetailsModal
          entityType={entityType}
          record={profile}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            showFeedback('SUCCESS', 'Employee details updated.');
            await loadProfile();
          }}
        />
      )}

      {uploadOpen && data && (
        <UploadDocumentModal
          staffId={entityType === 'STAFF' ? profile.id : undefined}
          teacherId={entityType === 'TEACHER' ? profile.id : undefined}
          onClose={() => setUploadOpen(false)}
          onSaved={async () => {
            setUploadOpen(false);
            showFeedback('SUCCESS', 'Document added to the employee record.');
            await loadProfile();
          }}
        />
      )}

      <ConfirmDialog
        isOpen={inviteOpen}
        onClose={() => (inviting ? undefined : setInviteOpen(false))}
        onConfirm={sendInvitation}
        title="Invite teacher to the portal"
        description={`Send a teacher-role invitation to ${accountEmail ?? ''}? The invitation only grants the teacher role - no administrative permissions.`}
        confirmLabel="Send invitation"
        isLoading={inviting}
      />
    </div>
  );
}

function ContactRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-muted-foreground">{icon}</span>
      <div className="min-w-0">
        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
        <dd className="truncate text-sm text-foreground">{value}</dd>
      </div>
    </div>
  );
}

function ProfileField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm text-foreground">{value}</dd>
    </div>
  );
}

function EditDetailsModal({
  entityType,
  record,
  onClose,
  onSaved,
}: {
  entityType: 'STAFF' | 'TEACHER';
  record: any;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    firstName: record?.firstName ?? '',
    middleName: record?.middleName ?? '',
    lastName: record?.lastName ?? '',
    employeeId: record?.employeeId ?? '',
    title: (entityType === 'TEACHER' ? record?.specialization : record?.designation) ?? '',
    departmentId: record?.departmentId ?? record?.department?.id ?? '',
    positionId: record?.positionId ?? record?.position?.id ?? '',
    status: record?.status ?? 'ACTIVE',
    email: record?.email ?? '',
    phone: record?.phone ?? '',
    altPhone: record?.altPhone ?? '',
    address: record?.address ?? '',
    gender: record?.gender ?? '',
    dateOfBirth: toDateInput(record?.dateOfBirth),
    emergencyContactName: record?.emergencyContactName ?? '',
    emergencyContactPhone: record?.emergencyContactPhone ?? '',
    emergencyContactRelationship: record?.emergencyContactRelationship ?? '',
    employmentType: record?.employmentType ?? '',
    appointmentDate: toDateInput(record?.appointmentDate),
    commencementDate: toDateInput(record?.commencementDate),
    contractEndDate: toDateInput(record?.contractEndDate),
    responsibilities: record?.responsibilities ?? '',
    photoUrl: record?.photoUrl ?? '',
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
    async function load() {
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
    load();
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
    if (form.employeeId.trim() && !/^[A-Za-z0-9._-]{2,40}$/.test(form.employeeId.trim())) {
      errors.employeeId = 'Use 2-40 letters, numbers, dots, hyphens or underscores.';
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (entityType === 'TEACHER' && !form.email.trim()) {
      errors.email = 'A teacher record requires an email address.';
    }
    if (entityType === 'TEACHER' && !form.phone.trim()) {
      errors.phone = 'A teacher record requires a phone number.';
    }
    for (const key of ['phone', 'altPhone', 'emergencyContactPhone'] as const) {
      const value = form[key].trim();
      if (!value) continue;
      const digits = value.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) {
        errors[key] = 'Enter a valid phone number (7 to 15 digits).';
      }
    }
    if (form.contractEndDate && form.commencementDate && form.contractEndDate < form.commencementDate) {
      errors.contractEndDate = 'Contract end date must be on or after the commencement date.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      showFeedback('WARNING', 'Fix the highlighted fields before saving.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        status: form.status,
        // An empty string clears the department / position on both endpoints.
        departmentId: form.departmentId,
        positionId: form.positionId,
        // Always sent so "Remove photo" really clears the stored image.
        photoUrl: form.photoUrl.trim(),
      };
      if (form.middleName.trim()) payload.middleName = form.middleName.trim();
      if (form.employeeId.trim()) payload.employeeId = form.employeeId.trim();

      if (entityType === 'TEACHER') {
        payload.specialization = form.title.trim();
        payload.email = form.email.trim();
        payload.phone = form.phone.trim();
      } else {
        payload.designation = form.title.trim();
        payload.email = form.email.trim();
        payload.phone = form.phone.trim();
        payload.altPhone = form.altPhone.trim();
        payload.address = form.address.trim();
        payload.gender = form.gender;
        payload.dateOfBirth = form.dateOfBirth
          ? new Date(`${form.dateOfBirth}T00:00:00Z`).toISOString()
          : '';
        payload.emergencyContactName = form.emergencyContactName.trim();
        payload.emergencyContactPhone = form.emergencyContactPhone.trim();
        payload.emergencyContactRelationship = form.emergencyContactRelationship.trim();
        payload.employmentType = form.employmentType;
        payload.appointmentDate = form.appointmentDate
          ? new Date(`${form.appointmentDate}T00:00:00Z`).toISOString()
          : '';
        payload.commencementDate = form.commencementDate
          ? new Date(`${form.commencementDate}T00:00:00Z`).toISOString()
          : '';
        payload.contractEndDate = form.contractEndDate
          ? new Date(`${form.contractEndDate}T00:00:00Z`).toISOString()
          : '';
        payload.responsibilities = form.responsibilities.trim();
      }

      await apiFetch(entityType === 'TEACHER' ? `/teachers/${record.id}` : `/staff/${record.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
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
      title="Edit employee details"
      size="xl"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="edit-employee-form" isLoading={saving}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-employee-form" onSubmit={submit} className="space-y-6" noValidate>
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
            required={entityType === 'TEACHER'}
            value={form.email}
            error={fieldErrors.email}
            helperText="Stored on the employee record and used for the portal invitation."
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
          <Input
            label="Primary phone"
            type="tel"
            required={entityType === 'TEACHER'}
            value={form.phone}
            error={fieldErrors.phone}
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
            label={entityType === 'TEACHER' ? 'Specialisation' : 'Designation'}
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
          />
          <Select
            label="Employment status"
            value={form.status}
            options={STATUS_OPTIONS}
            helperText="Only active employees can be assigned to classes or timetables."
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />
        </div>

        {entityType === 'STAFF' && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Alternative phone"
                type="tel"
                value={form.altPhone}
                error={fieldErrors.altPhone}
                onChange={(event) => setForm({ ...form, altPhone: event.target.value })}
              />
              <Select
                label="Gender"
                value={form.gender}
                options={GENDER_OPTIONS}
                onChange={(event) => setForm({ ...form, gender: event.target.value })}
              />
              <DateField
                label="Date of birth"
                value={form.dateOfBirth}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(value) => setForm({ ...form, dateOfBirth: value })}
              />
              <Input
                label="Residential address"
                value={form.address}
                onChange={(event) => setForm({ ...form, address: event.target.value })}
              />
              <Input
                label="Emergency contact name"
                value={form.emergencyContactName}
                onChange={(event) => setForm({ ...form, emergencyContactName: event.target.value })}
              />
              <Input
                label="Emergency contact phone"
                type="tel"
                value={form.emergencyContactPhone}
                error={fieldErrors.emergencyContactPhone}
                onChange={(event) =>
                  setForm({ ...form, emergencyContactPhone: event.target.value })
                }
              />
              <Input
                label="Emergency contact relationship"
                value={form.emergencyContactRelationship}
                onChange={(event) =>
                  setForm({ ...form, emergencyContactRelationship: event.target.value })
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Employment type"
                value={form.employmentType}
                options={EMPLOYMENT_TYPE_OPTIONS}
                onChange={(event) => setForm({ ...form, employmentType: event.target.value })}
              />
              <DateField
                label="Appointment date"
                value={form.appointmentDate}
                onChange={(value) => setForm({ ...form, appointmentDate: value })}
              />
              <DateField
                label="Commencement date"
                value={form.commencementDate}
                onChange={(value) => setForm({ ...form, commencementDate: value })}
              />
              <DateField
                label="Contract end date"
                value={form.contractEndDate}
                error={fieldErrors.contractEndDate}
                onChange={(value) => setForm({ ...form, contractEndDate: value })}
              />
            </div>

            <Textarea
              label="Responsibilities"
              rows={3}
              value={form.responsibilities}
              onChange={(event) => setForm({ ...form, responsibilities: event.target.value })}
            />
          </>
        )}

        {entityType === 'TEACHER' && (
          <p className="text-sm text-muted-foreground">
            Employment type, contract dates and emergency contact for teachers are held on the
            employment record created when the teacher was registered. Contact details for teachers
            are limited to email and phone on this form.
          </p>
        )}
      </form>
    </Modal>
  );
}

function UploadDocumentModal({
  staffId,
  teacherId,
  onClose,
  onSaved,
}: {
  staffId?: string;
  teacherId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState('');
  const [documentType, setDocumentType] = useState('Contract');
  const [fileUrl, setFileUrl] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!title.trim() || !fileUrl.trim()) {
      setError('Enter a document title and attach the file.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/hr/documents', {
        method: 'POST',
        body: JSON.stringify({
          staffId,
          teacherId,
          title: title.trim(),
          documentType,
          fileUrl: fileUrl.trim(),
          storageKey: selectedFileName || fileUrl.trim(),
          expiryDate: expiryDate ? new Date(`${expiryDate}T00:00:00Z`).toISOString() : undefined,
        }),
      });
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Add employee document"
      size="md"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="employee-document-form" isLoading={saving}>
            Add document
          </Button>
        </>
      }
    >
      <form id="employee-document-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
            {error}
          </p>
        )}

        <Input
          label="Title"
          required
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Select
          label="Document type"
          value={documentType}
          options={DOCUMENT_TYPES.map((type) => ({ value: type, label: type }))}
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
                  setFileUrl(dataUrl);
                  setSelectedFileName(file.name);
                  setTitle((current) => current.trim() || file.name);
                  setError(null);
                }}
              />
            </label>
            {selectedFileName && (
              <p className="text-sm text-muted-foreground">Attached: {selectedFileName}</p>
            )}
            <Input
              label="Or paste an external link"
              type="url"
              placeholder="https://…"
              value={fileUrl.startsWith('data:') ? '' : fileUrl}
              onChange={(event) => {
                setFileUrl(event.target.value);
                setSelectedFileName('');
              }}
            />
          </div>
        </div>

        <DateField label="Expiry date" value={expiryDate} onChange={setExpiryDate} />
      </form>
    </Modal>
  );
}
