'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Link2,
  Mail,
  MapPin,
  PencilLine,
  Phone,
  RefreshCw,
  Save,
  Trash2,
  UserCircle,
  Users,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { SearchField } from '@/components/ui/search-field';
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

interface GuardianStudentLink {
  studentId: string;
  guardianId: string;
  relation: string;
  isPrimary: boolean;
  student: {
    id: string;
    firstName: string;
    lastName: string;
    studentNumber: string;
    status?: string;
  };
}

interface Guardian {
  id: string;
  userId?: string | null;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  smsAlertsEnabled?: boolean;
  emailAlertsEnabled?: boolean;
  inAppAlertsEnabled?: boolean;
  preferredLanguage?: string | null;
  createdAt?: string;
  students?: GuardianStudentLink[];
}

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  studentNumber: string;
  currentEnrollment?: { class?: { name?: string | null } | null } | null;
}

const LANGUAGE_OPTIONS = [
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'es', label: 'Español' },
];

const PHONE_PATTERN = /^\+?[\d\s\-()]{7,}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatDate(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString();
}

export default function GuardianDetailPage() {
  const params = useParams();
  const rawId = params?.id;
  const guardianId = Array.isArray(rawId) ? rawId[0] : rawId;
  const router = useRouter();
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST'].includes(role),
  );

  const [data, setData] = useState<Guardian | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkToEdit, setLinkToEdit] = useState<GuardianStudentLink | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<GuardianStudentLink | null>(null);
  const [unlinking, setUnlinking] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const editRequested = useRef(false);

  const load = useCallback(async () => {
    if (!guardianId) {
      setLoading(false);
      setError('This guardian could not be found.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await apiFetch(`/guardians/${guardianId}`);
      setData(result as Guardian);
    } catch (err) {
      setData(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [guardianId]);

  useEffect(() => {
    load();
  }, [load]);

  // Deep link from the directory: /dashboard/guardians/:id?edit=1 opens the editor once.
  useEffect(() => {
    if (editRequested.current || !data || !canManage || typeof window === 'undefined') return;
    if (new URLSearchParams(window.location.search).get('edit') !== '1') return;
    editRequested.current = true;
    setEditOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.delete('edit');
    window.history.replaceState({}, '', url.toString());
  }, [data, canManage]);

  const links = useMemo(
    () => (data?.students ?? []).filter((link) => Boolean(link?.student)),
    [data],
  );
  const linkedStudentIds = useMemo(() => links.map((link) => link.studentId), [links]);

  async function unlink() {
    if (!unlinkTarget || unlinking) return;
    const lastLink = links.length === 1;
    setUnlinking(true);
    try {
      await apiFetch(`/guardians/unlink/${unlinkTarget.studentId}/${guardianId}`, {
        method: 'DELETE',
      });
      showFeedback('SUCCESS', 'Guardian unlinked from the student.');
      setUnlinkTarget(null);
      // A guardian with no student left in this school is no longer visible
      // here, so send the administrator back to the directory instead of
      // leaving them on a record that no longer resolves.
      if (lastLink) {
        router.push('/dashboard/guardians');
        return;
      }
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setUnlinking(false);
    }
  }

  async function remove() {
    if (!guardianId || deleting) return;
    setDeleting(true);
    try {
      await apiFetch(`/guardians/${guardianId}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Guardian deleted.');
      setDeleteOpen(false);
      router.push('/dashboard/guardians');
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <Card>
          <CardContent className="p-0">
            <LoadingSpinner label="Loading guardian…" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader
          badge="Students & families"
          title="Guardian not available"
          description={error || 'This guardian could not be found.'}
        >
          <Link
            href="/dashboard/guardians"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Back to guardians
          </Link>
        </PageHeader>
        <Card>
          <CardContent className="p-0">
            <ErrorState
              title="Guardian not available"
              description={
                error ||
                'This guardian does not exist, or is not linked to a student in this school.'
              }
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button variant="outline" onClick={load} leftIcon={<RefreshCw className="h-4 w-4" />}>
                    Try again
                  </Button>
                  <Button onClick={() => router.push('/dashboard/guardians')}>Back to guardians</Button>
                </div>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const fullName = `${data.firstName} ${data.lastName}`.trim();

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Students & families"
        title={fullName}
        description="Guardian record, contact details and the students they look after."
        actions={
          <>
            <Button
              variant="outline"
              onClick={load}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canManage && (
              <>
                <Button onClick={() => setEditOpen(true)} leftIcon={<PencilLine className="h-4 w-4" />}>
                  Edit guardian
                </Button>
                <Button
                  variant="danger"
                  onClick={() => setDeleteOpen(true)}
                  disabled={links.length > 0}
                  tooltip={
                    links.length > 0
                      ? 'Unlink this guardian from every student before deleting.'
                      : undefined
                  }
                  leftIcon={<Trash2 className="h-4 w-4" />}
                >
                  Delete
                </Button>
              </>
            )}
          </>
        }
      >
        <Link
          href="/dashboard/guardians"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to guardians
        </Link>
      </PageHeader>

      {links.length > 0 && canManage && (
        <Alert type="info" title="Linked students">
          A guardian can only be deleted once they are unlinked from every student. Use the actions
          in the table below to unlink them.
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Contact details</CardTitle>
          <CardDescription>
            Used for attendance alerts, messages and parent portal access.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Detail label="Email">
              {data.email ? (
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  {data.email}
                </span>
              ) : (
                <span className="text-muted-foreground">No email on file</span>
              )}
            </Detail>
            <Detail label="Phone">
              {data.phone ? (
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  {data.phone}
                </span>
              ) : (
                <span className="text-muted-foreground">No phone on file</span>
              )}
            </Detail>
            <Detail label="Address">
              {data.address ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  {data.address}
                </span>
              ) : (
                <span className="text-muted-foreground">No address on file</span>
              )}
            </Detail>
            <Detail label="Preferred language">
              {LANGUAGE_OPTIONS.find((option) => option.value === data.preferredLanguage)?.label ??
                'Not set'}
            </Detail>
            <Detail label="Parent portal">
              <Badge variant={data.userId ? 'success' : 'neutral'}>
                {data.userId ? 'Account linked' : 'No portal account'}
              </Badge>
            </Detail>
            <Detail label="Registered">{formatDate(data.createdAt)}</Detail>
          </dl>

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <span className="text-sm font-medium text-muted-foreground">Alerts:</span>
            <Badge variant={data.smsAlertsEnabled === false ? 'neutral' : 'success'}>
              SMS {data.smsAlertsEnabled === false ? 'off' : 'on'}
            </Badge>
            <Badge variant={data.emailAlertsEnabled === false ? 'neutral' : 'success'}>
              Email {data.emailAlertsEnabled === false ? 'off' : 'on'}
            </Badge>
            <Badge variant={data.inAppAlertsEnabled === false ? 'neutral' : 'success'}>
              In-app {data.inAppAlertsEnabled === false ? 'off' : 'on'}
            </Badge>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Linked students ({links.length})</CardTitle>
            <CardDescription>
              Only students in this school are listed. The relationship drives who is contacted
              first.
            </CardDescription>
          </div>
          {canManage && (
            <Button onClick={() => setLinkOpen(true)} leftIcon={<Link2 className="h-4 w-4" />}>
              Link student
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          <TableContainer className="rounded-none border-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Student number</TableHead>
                  <TableHead>Relationship</TableHead>
                  <TableHead>Primary</TableHead>
                  <TableHead align="right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {links.length === 0 ? (
                  <TableEmptyRow colSpan={5}>
                    <EmptyState
                      icon={<Users className="h-6 w-6" />}
                      title="No students linked"
                      description="Link this guardian to a student so they receive alerts and appear in the directory."
                      actionButton={
                        canManage ? (
                          <Button
                            onClick={() => setLinkOpen(true)}
                            leftIcon={<Link2 className="h-4 w-4" />}
                          >
                            Link student
                          </Button>
                        ) : undefined
                      }
                    />
                  </TableEmptyRow>
                ) : (
                  links.map((link) => (
                    <TableRow key={link.studentId}>
                      <TableCell className="font-medium text-foreground">
                        <Link
                          href={`/dashboard/students/${link.student.id}`}
                          className="inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline"
                        >
                          <UserCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          {link.student.firstName} {link.student.lastName}
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {link.student.studentNumber}
                      </TableCell>
                      <TableCell>{link.relation}</TableCell>
                      <TableCell>
                        {link.isPrimary ? (
                          <Badge variant="success">Primary</Badge>
                        ) : (
                          <span className="text-sm text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        {canManage ? (
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setLinkToEdit(link)}
                              leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                            >
                              Edit link
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setUnlinkTarget(link)}
                              leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                            >
                              Unlink
                            </Button>
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">-</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      {editOpen && (
        <EditGuardianModal
          guardian={data}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            await load();
          }}
        />
      )}

      {linkOpen && (
        <LinkStudentModal
          guardianId={data.id}
          guardianName={fullName}
          excludeIds={linkedStudentIds}
          onClose={() => setLinkOpen(false)}
          onSaved={async () => {
            setLinkOpen(false);
            await load();
          }}
        />
      )}

      {linkToEdit && (
        <EditLinkModal
          link={linkToEdit}
          onClose={() => setLinkToEdit(null)}
          onSaved={async () => {
            setLinkToEdit(null);
            await load();
          }}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(unlinkTarget)}
        onClose={() => setUnlinkTarget(null)}
        onConfirm={unlink}
        isLoading={unlinking}
        variant="danger"
        title="Unlink student"
        confirmLabel="Unlink"
        description={
          unlinkTarget
            ? `${fullName} will no longer be linked to ${unlinkTarget.student.firstName} ${unlinkTarget.student.lastName}. The guardian record and the student record are both kept.`
            : undefined
        }
      />

      <ConfirmDialog
        isOpen={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={remove}
        isLoading={deleting}
        variant="danger"
        title="Delete guardian"
        confirmLabel="Delete guardian"
        description={`This permanently removes the guardian record for ${fullName}. It cannot be undone.`}
      />
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm text-foreground">{children}</dd>
    </div>
  );
}

function EditGuardianModal({
  guardian,
  onClose,
  onSaved,
}: {
  guardian: Guardian;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState({
    firstName: guardian.firstName ?? '',
    lastName: guardian.lastName ?? '',
    email: guardian.email ?? '',
    phone: guardian.phone ?? '',
    address: guardian.address ?? '',
    smsAlertsEnabled: guardian.smsAlertsEnabled !== false,
    emailAlertsEnabled: guardian.emailAlertsEnabled !== false,
    inAppAlertsEnabled: guardian.inAppAlertsEnabled !== false,
    preferredLanguage: guardian.preferredLanguage ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next: Record<string, string> = {};
    if (!form.firstName.trim()) next.firstName = 'First name is required.';
    if (!form.lastName.trim()) next.lastName = 'Last name is required.';
    if (form.email.trim() && !EMAIL_PATTERN.test(form.email.trim())) {
      next.email = 'Enter a valid email address.';
    }
    if (!form.phone.trim()) {
      next.phone = 'A phone number is required for every guardian.';
    } else if (!PHONE_PATTERN.test(form.phone.trim())) {
      next.phone = 'Enter a valid phone number.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      showFeedback('WARNING', 'Please correct the highlighted fields.');
      return;
    }

    setSaving(true);
    setApiError('');
    try {
      await apiFetch(`/guardians/${guardian.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          // An empty string clears the stored email, which the API supports.
          email: form.email.trim().toLowerCase(),
          phone: form.phone.trim(),
          address: form.address.trim(),
          smsAlertsEnabled: form.smsAlertsEnabled,
          emailAlertsEnabled: form.emailAlertsEnabled,
          inAppAlertsEnabled: form.inAppAlertsEnabled,
          preferredLanguage: form.preferredLanguage,
        }),
      });
      showFeedback('SUCCESS', 'Guardian updated.');
      await onSaved();
    } catch (error) {
      setApiError(ApiError.getStandardErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="Edit guardian"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="edit-guardian-form" isLoading={saving} leftIcon={<Save className="h-4 w-4" />}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-guardian-form" onSubmit={submit} className="space-y-4" noValidate>
        {apiError && (
          <Alert type="error" title="Could not update this guardian">
            {apiError}
          </Alert>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="First name"
            required
            value={form.firstName}
            error={errors.firstName}
            onChange={(event) => setForm({ ...form, firstName: event.target.value })}
          />
          <Input
            label="Last name"
            required
            value={form.lastName}
            error={errors.lastName}
            onChange={(event) => setForm({ ...form, lastName: event.target.value })}
          />
          <Input
            label="Email address"
            type="email"
            value={form.email}
            error={errors.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
            leftIcon={<Mail className="h-4 w-4" />}
            helperText="Leave empty to remove the stored email."
          />
          <Input
            label="Phone number"
            type="tel"
            required
            value={form.phone}
            error={errors.phone}
            onChange={(event) => setForm({ ...form, phone: event.target.value })}
            leftIcon={<Phone className="h-4 w-4" />}
          />
        </div>
        <Input
          label="Address"
          value={form.address}
          onChange={(event) => setForm({ ...form, address: event.target.value })}
          leftIcon={<MapPin className="h-4 w-4" />}
        />

        <div className="space-y-3 rounded-surface border border-border bg-muted/40 p-3">
          <p className="text-sm font-medium text-foreground">Alert preferences</p>
          <div className="flex flex-wrap gap-4">
            <Checkbox
              id="guardian-sms-alerts"
              label="SMS alerts"
              checked={form.smsAlertsEnabled}
              onChange={(checked) => setForm({ ...form, smsAlertsEnabled: checked })}
            />
            <Checkbox
              id="guardian-email-alerts"
              label="Email alerts"
              checked={form.emailAlertsEnabled}
              onChange={(checked) => setForm({ ...form, emailAlertsEnabled: checked })}
            />
            <Checkbox
              id="guardian-in-app-alerts"
              label="In-app alerts"
              checked={form.inAppAlertsEnabled}
              onChange={(checked) => setForm({ ...form, inAppAlertsEnabled: checked })}
            />
          </div>
          <Select
            label="Preferred language"
            value={form.preferredLanguage}
            onChange={(event) => setForm({ ...form, preferredLanguage: event.target.value })}
            options={[{ value: '', label: 'Not set' }, ...LANGUAGE_OPTIONS]}
          />
        </div>
      </form>
    </Modal>
  );
}

function LinkStudentModal({
  guardianId,
  guardianName,
  excludeIds,
  onClose,
  onSaved,
}: {
  guardianId: string;
  guardianName: string;
  excludeIds: string[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [studentId, setStudentId] = useState('');
  const [relation, setRelation] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next: Record<string, string> = {};
    if (!studentId) next.studentId = 'Select a student to link.';
    if (!relation.trim()) next.relation = 'Enter the relationship to the student.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    setApiError('');
    try {
      await apiFetch(`/guardians/link/${studentId}`, {
        method: 'POST',
        body: JSON.stringify({
          guardianId,
          relation: relation.trim(),
          isPrimary,
        }),
      });
      showFeedback('SUCCESS', 'Guardian linked to the student.');
      await onSaved();
    } catch (error) {
      setApiError(ApiError.getStandardErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title={`Link ${guardianName} to a student`}
      description="Only students in this school can be linked."
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="link-student-form" isLoading={saving} leftIcon={<Link2 className="h-4 w-4" />}>
            Link student
          </Button>
        </>
      }
    >
      <form id="link-student-form" onSubmit={submit} className="space-y-4" noValidate>
        {apiError && (
          <Alert type="error" title="Could not link this student">
            {apiError}
          </Alert>
        )}
        <StudentPicker
          value={studentId}
          onChange={setStudentId}
          error={errors.studentId}
          excludeIds={excludeIds}
        />
        <Input
          label="Relationship"
          required
          value={relation}
          error={errors.relation}
          onChange={(event) => setRelation(event.target.value)}
          placeholder="e.g. Mother, Father, Uncle"
        />
        <Checkbox
          id="link-student-primary"
          label="Primary guardian for this student"
          checked={isPrimary}
          onChange={setIsPrimary}
        />
      </form>
    </Modal>
  );
}

function EditLinkModal({
  link,
  onClose,
  onSaved,
}: {
  link: GuardianStudentLink;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [relation, setRelation] = useState(link.relation ?? '');
  const [isPrimary, setIsPrimary] = useState(Boolean(link.isPrimary));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!relation.trim()) {
      setError('Enter the relationship to the student.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/guardians/link/${link.studentId}/${link.guardianId}`, {
        method: 'PATCH',
        body: JSON.stringify({ relation: relation.trim(), isPrimary }),
      });
      showFeedback('SUCCESS', 'Relationship updated.');
      await onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title={`Relationship with ${link.student.firstName} ${link.student.lastName}`}
      size="sm"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="edit-link-form" isLoading={saving}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-link-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <Alert type="error" title="Could not update this link">
            {error}
          </Alert>
        )}
        <Input
          label="Relationship"
          required
          value={relation}
          error={error && !relation.trim() ? error : undefined}
          onChange={(event) => setRelation(event.target.value)}
          placeholder="e.g. Mother, Father, Uncle"
        />
        <Checkbox
          id="edit-link-primary"
          label="Primary guardian for this student"
          checked={isPrimary}
          onChange={setIsPrimary}
        />
      </form>
    </Modal>
  );
}

function Checkbox({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        id={id}
        type="checkbox"
        className="h-4 w-4 rounded border-input text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <Label htmlFor={id}>{label}</Label>
    </div>
  );
}

function StudentPicker({
  value,
  onChange,
  error,
  excludeIds = [],
}: {
  value: string;
  onChange: (studentId: string) => void;
  error?: string;
  excludeIds?: string[];
}) {
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [selected, setSelected] = useState<StudentOption | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const excludeKey = excludeIds.join(',');

  const load = useCallback(
    async (search: string) => {
      setLoading(true);
      setLoadError('');
      try {
        const params = new URLSearchParams({ page: '1', limit: '50' });
        if (search) params.set('search', search);
        const result = await apiFetch(`/students?${params.toString()}`);
        const items: StudentOption[] = Array.isArray(result?.items) ? result.items : [];
        const excluded = excludeKey ? excludeKey.split(',') : [];
        setStudents(items.filter((student) => !excluded.includes(student.id)));
      } catch (err) {
        setStudents([]);
        setLoadError(ApiError.getStandardErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [excludeKey],
  );

  useEffect(() => {
    load(query);
  }, [load, query]);

  const options = useMemo(() => {
    const list = [...students];
    if (selected && !list.some((student) => student.id === selected.id)) {
      list.unshift(selected);
    }
    return list.map((student) => ({
      value: student.id,
      label: `${student.firstName} ${student.lastName}`.trim(),
      description: [student.studentNumber, student.currentEnrollment?.class?.name]
        .filter(Boolean)
        .join(' · '),
      keywords: student.studentNumber,
    }));
  }, [students, selected]);

  return (
    <div className="space-y-2">
      <SearchField
        value={query}
        onValueChange={setQuery}
        debounceMs={300}
        placeholder="Search students by name or student number"
        aria-label="Search students"
      />
      <Select
        label="Student"
        required
        value={value}
        error={error}
        loading={loading}
        searchable
        placeholder="Select a student"
        emptyMessage={query ? 'No students match this search.' : 'No students available.'}
        options={options}
        onChange={(event) => {
          const nextId = event.target.value;
          onChange(nextId);
          setSelected(students.find((student) => student.id === nextId) ?? null);
        }}
      />
      {loadError && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {loadError}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Showing up to 50 matches. Type a name or student number to narrow the list.
      </p>
    </div>
  );
}
