'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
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
import { Textarea } from '@/components/ui/textarea';
import {
  Bell,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';

type AnnouncementStatus = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'EXPIRED' | 'CANCELLED';

interface AnnouncementAudience {
  id: string;
  audienceType: string;
  classId?: string | null;
  sectionId?: string | null;
  roleId?: string | null;
}

interface Announcement {
  id: string;
  title: string;
  content: string;
  priority: string;
  status: AnnouncementStatus;
  publishAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  author?: { firstName?: string | null; lastName?: string | null } | null;
  audiences?: AnnouncementAudience[];
  _count?: { notifications?: number };
}

interface ClassOption {
  id: string;
  name: string;
  code?: string | null;
}

interface SectionOption {
  id: string;
  name: string;
}

const AUDIENCE_OPTIONS = [
  { value: 'ALL', label: 'Everyone in the school' },
  { value: 'TEACHERS', label: 'Teachers' },
  { value: 'STAFF', label: 'Staff' },
  { value: 'STUDENTS', label: 'Students' },
  { value: 'PARENTS', label: 'Guardians' },
  { value: 'CLASS', label: 'A class' },
  { value: 'SECTION', label: 'A section' },
  { value: 'ROLE', label: 'A role' },
];

const PRIORITY_OPTIONS = [
  { value: 'LOW', label: 'Low' },
  { value: 'NORMAL', label: 'Normal' },
  { value: 'HIGH', label: 'High' },
  { value: 'CRITICAL', label: 'Critical' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const EMPTY_FORM = {
  title: '',
  content: '',
  priority: 'NORMAL',
  audiences: ['ALL'] as string[],
  classId: '',
  sectionId: '',
  roleId: '',
  publishAt: '',
  expiresAt: '',
  mode: 'DRAFT' as 'DRAFT' | 'SCHEDULED' | 'PUBLISHED',
};

function toLocalInput(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

export default function AnnouncementsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN'].includes(role));
  const canDelete = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [items, setItems] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [sections, setSections] = useState<SectionOption[]>([]);
  const [rolesOptions, setRolesOptions] = useState<Array<{ id: string; name: string }>>([]);

  const [pendingDelete, setPendingDelete] = useState<Announcement | null>(null);
  const [pendingCancel, setPendingCancel] = useState<Announcement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/announcements');
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setItems([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    load();
  }, [activeSchoolId, load]);

  // Targeting options are only needed by the composer, and only managers may
  // create announcements at all.
  useEffect(() => {
    if (!canManage || !activeSchoolId) return;
    let cancelled = false;
    apiFetch('/classes')
      .then((data) => {
        if (!cancelled) setClasses(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setClasses([]);
      });
    // Role targeting has no dedicated endpoint; the messaging group options are
    // the only source of school roles. If messaging is not entitled the ROLE
    // audience is simply not offered rather than shown as a dead control.
    apiFetch('/messages/group-options')
      .then((data) => {
        if (!cancelled) setRolesOptions(Array.isArray(data?.roles) ? data.roles : []);
      })
      .catch(() => {
        if (!cancelled) setRolesOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [canManage, activeSchoolId]);

  useEffect(() => {
    if (!form.classId) {
      setSections([]);
      return;
    }
    let cancelled = false;
    apiFetch(`/sections/by-class/${form.classId}`)
      .then((data) => {
        if (!cancelled) setSections(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [form.classId]);

  const availableAudienceOptions = useMemo(
    () => AUDIENCE_OPTIONS.filter((option) => option.value !== 'ROLE' || rolesOptions.length > 0),
    [rolesOptions],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter && item.status !== statusFilter) return false;
      if (!term) return true;
      return `${item.title} ${item.content}`.toLowerCase().includes(term);
    });
  }, [items, search, statusFilter]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page, pageSize],
  );

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setFormOpen(true);
  }

  function openEdit(item: Announcement) {
    const audiences = (item.audiences ?? []).map((audience) => audience.audienceType);
    setEditing(item);
    setForm({
      title: item.title,
      content: item.content,
      priority: item.priority ?? 'NORMAL',
      audiences: audiences.length > 0 ? audiences : ['ALL'],
      classId: item.audiences?.find((a) => a.classId)?.classId ?? '',
      sectionId: item.audiences?.find((a) => a.sectionId)?.sectionId ?? '',
      roleId: item.audiences?.find((a) => a.roleId)?.roleId ?? '',
      publishAt: toLocalInput(item.publishAt),
      expiresAt: toLocalInput(item.expiresAt),
      mode: item.status === 'SCHEDULED' ? 'SCHEDULED' : 'DRAFT',
    });
    setFormError('');
    setFormOpen(true);
  }

  function toggleAudience(value: string) {
    setForm((previous) => ({
      ...previous,
      audiences: previous.audiences.includes(value)
        ? previous.audiences.filter((entry) => entry !== value)
        : [...previous.audiences, value],
    }));
  }

  function validate(): string {
    if (!form.title.trim()) return 'Enter an announcement title.';
    if (!form.content.trim()) return 'Enter the announcement content.';
    if (form.audiences.length === 0) return 'Select at least one audience.';
    if (form.audiences.includes('CLASS') && !form.classId) {
      return 'Select the class that should receive this announcement.';
    }
    if (form.audiences.includes('SECTION')) {
      if (!form.classId) return 'Select the class that owns the section.';
      if (!form.sectionId) return 'Select the section that should receive this announcement.';
    }
    if (form.audiences.includes('ROLE')) {
      if (rolesOptions.length === 0) {
        return 'Role targeting is unavailable because the list of school roles could not be loaded. Choose another audience.';
      }
      if (!form.roleId) return 'Select the role that should receive this announcement.';
    }
    if (!editing && form.mode === 'SCHEDULED') {
      if (!form.publishAt) return 'Choose when the announcement should be published.';
      if (new Date(form.publishAt).getTime() <= Date.now()) {
        return 'The publish date must be in the future.';
      }
    }
    if (form.expiresAt) {
      const expires = new Date(form.expiresAt).getTime();
      if (Number.isNaN(expires)) return 'Enter a valid expiry date.';
      if (form.publishAt && expires <= new Date(form.publishAt).getTime()) {
        return 'The expiry date must be after the publish date.';
      }
    }
    return '';
  }

  async function submitForm() {
    const message = validate();
    if (message) {
      setFormError(message);
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const payload: Record<string, unknown> = {
        title: form.title.trim(),
        content: form.content.trim(),
        priority: form.priority,
        audienceTypes: form.audiences,
        classId: form.classId || undefined,
        sectionId: form.sectionId || undefined,
        roleId: form.roleId || undefined,
        publishAt: form.publishAt ? new Date(form.publishAt).toISOString() : undefined,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : undefined,
      };
      if (editing) {
        // The API refuses to change the status of an existing announcement, so
        // publishing stays an explicit row action.
        await apiFetch(`/announcements/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showFeedback('SUCCESS', 'Announcement updated.');
      } else {
        await apiFetch('/announcements', {
          method: 'POST',
          body: JSON.stringify({ ...payload, status: form.mode }),
        });
        showFeedback(
          'SUCCESS',
          form.mode === 'PUBLISHED'
            ? 'Announcement published and sent to its audience.'
            : form.mode === 'SCHEDULED'
              ? 'Announcement scheduled.'
              : 'Announcement saved as a draft.',
        );
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      const text = ApiError.getStandardErrorMessage(err);
      setFormError(text);
      showFeedback('ERROR', text);
    } finally {
      setSaving(false);
    }
  }

  async function runAction(
    item: Announcement,
    action: 'publish' | 'resend' | 'cancel' | 'delete',
  ) {
    setBusyId(item.id);
    try {
      if (action === 'delete') {
        await apiFetch(`/announcements/${item.id}`, { method: 'DELETE' });
        showFeedback('SUCCESS', 'Announcement deleted.');
      } else {
        const result = await apiFetch(`/announcements/${item.id}/${action}`, {
          method: 'PATCH',
        });
        const delivered =
          typeof result?.deliveredCount === 'number' ? result.deliveredCount : null;
        showFeedback(
          'SUCCESS',
          action === 'publish'
            ? `Announcement published${delivered === null ? '' : ` and sent to ${delivered} account(s)`}.`
            : action === 'resend'
              ? `Announcement resent${delivered === null ? '' : ` to ${delivered} account(s)`}.`
              : 'Announcement cancelled.',
        );
      }
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
      setPendingDelete(null);
      setPendingCancel(null);
    }
  }

  const columnCount = canManage ? 7 : 5;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Communication"
        title="Announcements"
        description={
          canManage
            ? 'Create school notices, target the right audience and publish them immediately or on a schedule.'
            : 'Notices published by your school.'
        }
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
              <Button onClick={openCreate} leftIcon={<Plus className="h-4 w-4" />}>
                New announcement
              </Button>
            )}
          </>
        }
      />

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={6} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Announcements could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={load}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
            <div className="w-full sm:max-w-sm">
              <SearchField
                value={search}
                onValueChange={setSearch}
                placeholder="Search announcements…"
                aria-label="Search announcements"
              />
            </div>
            {canManage && (
              <div className="w-full sm:w-56">
                <Select
                  label="Status"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  options={STATUS_OPTIONS}
                />
              </div>
            )}
          </div>

          <TableContainer className="rounded-none border-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Announcement</TableHead>
                  <TableHead>Audience</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Publish date</TableHead>
                  {canManage && <TableHead align="right">Reached</TableHead>}
                  {canManage && <TableHead align="right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {paged.length === 0 ? (
                  <TableEmptyRow colSpan={columnCount}>
                    <EmptyState
                      icon={<Bell className="h-6 w-6" />}
                      title={
                        search || statusFilter
                          ? 'No announcements match your filters'
                          : 'No announcements yet'
                      }
                      description={
                        search || statusFilter
                          ? 'Clear the search or status filter to see every announcement.'
                          : canManage
                            ? 'Create the first announcement to reach students, guardians, teachers or staff.'
                            : 'Notices published by your school will appear here.'
                      }
                      actionButton={
                        search || statusFilter ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSearch('');
                              setStatusFilter('');
                            }}
                          >
                            Clear filters
                          </Button>
                        ) : canManage ? (
                          <Button size="sm" onClick={openCreate}>
                            New announcement
                          </Button>
                        ) : undefined
                      }
                    />
                  </TableEmptyRow>
                ) : (
                  paged.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="max-w-md">
                        <p className="font-medium text-foreground">{item.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {item.content}
                        </p>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {(item.audiences ?? []).map((audience) => (
                            <Badge key={audience.id} variant="neutral">
                              {humanizeStatus(audience.audienceType)}
                            </Badge>
                          ))}
                          {(item.audiences ?? []).length === 0 && (
                            <span className="text-xs text-muted-foreground">-</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            item.priority === 'CRITICAL' || item.priority === 'HIGH'
                              ? 'warning'
                              : 'neutral'
                          }
                        >
                          {humanizeStatus(item.priority)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.status} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatDateTime(item.publishAt ?? item.createdAt)}
                      </TableCell>
                      {canManage && (
                        <TableCell align="right" className="text-muted-foreground">
                          {item._count?.notifications ?? 0}
                        </TableCell>
                      )}
                      {canManage && (
                        <TableCell align="right">
                          <div className="flex flex-wrap items-center justify-end gap-1">
                            {(item.status === 'DRAFT' || item.status === 'SCHEDULED') && (
                              <Button
                                size="xs"
                                isLoading={busyId === item.id}
                                leftIcon={<Send className="h-3.5 w-3.5" />}
                                onClick={() => runAction(item, 'publish')}
                              >
                                Publish
                              </Button>
                            )}
                            {item.status === 'PUBLISHED' && (
                              <Button
                                size="xs"
                                variant="outline"
                                isLoading={busyId === item.id}
                                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                                onClick={() => runAction(item, 'resend')}
                              >
                                Resend
                              </Button>
                            )}
                            {(item.status === 'DRAFT' || item.status === 'SCHEDULED') && (
                              <Button
                                size="xs"
                                variant="outline"
                                leftIcon={<Pencil className="h-3.5 w-3.5" />}
                                onClick={() => openEdit(item)}
                              >
                                Edit
                              </Button>
                            )}
                            {item.status === 'PUBLISHED' && (
                              <Button
                                size="xs"
                                variant="outline"
                                leftIcon={<XCircle className="h-3.5 w-3.5" />}
                                onClick={() => setPendingCancel(item)}
                              >
                                Cancel
                              </Button>
                            )}
                            {canDelete && item.status !== 'PUBLISHED' && (
                              <Button
                                size="xs"
                                variant="ghost"
                                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                                onClick={() => setPendingDelete(item)}
                              >
                                Delete
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>

          <div className="border-t border-border p-4 sm:p-5">
            <Pagination
              page={page}
              pageSize={pageSize}
              total={filtered.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </div>
        </Card>
      )}

      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit announcement' : 'New announcement'}
        description="Announcements appear in the portal of everyone in the selected audience and are delivered by email and SMS where contact details exist."
        size="lg"
        footerActions={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              onClick={submitForm}
              isLoading={saving}
              leftIcon={<Megaphone className="h-4 w-4" />}
            >
              {editing
                ? 'Save changes'
                : form.mode === 'PUBLISHED'
                  ? 'Publish now'
                  : form.mode === 'SCHEDULED'
                    ? 'Schedule'
                    : 'Save draft'}
            </Button>
          </>
        }
      >
        {formError && (
          <Alert type="error" title="This announcement cannot be saved yet">
            {formError}
          </Alert>
        )}

        <Input
          label="Title"
          required
          value={form.title}
          onChange={(event) => setForm({ ...form, title: event.target.value })}
          placeholder="e.g. Mid-term break begins Friday"
        />

        <Textarea
          label="Content"
          required
          rows={6}
          value={form.content}
          onChange={(event) => setForm({ ...form, content: event.target.value })}
          placeholder="Write the notice exactly as recipients should read it."
          helperText={`${form.content.length} characters`}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Priority"
            value={form.priority}
            onChange={(event) => setForm({ ...form, priority: event.target.value })}
            options={PRIORITY_OPTIONS}
          />
          {!editing && (
            <Select
              label="When to publish"
              value={form.mode}
              onChange={(event) =>
                setForm({ ...form, mode: event.target.value as typeof form.mode })
              }
              options={[
                { value: 'DRAFT', label: 'Save as draft' },
                { value: 'SCHEDULED', label: 'Schedule for later' },
                { value: 'PUBLISHED', label: 'Publish immediately' },
              ]}
            />
          )}
        </div>

        {editing && (
          <Alert type="info">
            Publishing is a separate action. Save your changes, then use “Publish” on the row to
            send this announcement.
          </Alert>
        )}

        <div>
          <p className="mb-2 text-sm font-medium text-foreground">Audience</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {availableAudienceOptions.map((option) => (
              <label
                key={option.value}
                className="flex cursor-pointer items-center gap-2 rounded-control border border-border px-3 py-2 text-sm text-foreground hover:bg-muted"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={form.audiences.includes(option.value)}
                  onChange={() => toggleAudience(option.value)}
                />
                {option.label}
              </label>
            ))}
          </div>
        </div>

        {(form.audiences.includes('CLASS') || form.audiences.includes('SECTION')) && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Class"
              value={form.classId}
              onChange={(event) =>
                setForm({ ...form, classId: event.target.value, sectionId: '' })
              }
              options={[
                { value: '', label: 'Select a class' },
                ...classes.map((item) => ({
                  value: item.id,
                  label: item.name,
                  description: item.code ?? undefined,
                })),
              ]}
              searchable={classes.length > 10}
              emptyMessage="No classes available"
            />
            {form.audiences.includes('SECTION') && (
              <Select
                label="Section"
                value={form.sectionId}
                onChange={(event) => setForm({ ...form, sectionId: event.target.value })}
                options={[
                  { value: '', label: 'Select a section' },
                  ...sections.map((section) => ({ value: section.id, label: section.name })),
                ]}
                disabled={!form.classId}
                emptyMessage="This class has no sections"
              />
            )}
          </div>
        )}

        {form.audiences.includes('ROLE') && rolesOptions.length > 0 && (
          <Select
            label="Role"
            value={form.roleId}
            onChange={(event) => setForm({ ...form, roleId: event.target.value })}
            options={[
              { value: '', label: 'Select a role' },
              ...rolesOptions.map((role) => ({
                value: role.id,
                label: humanizeStatus(role.name),
              })),
            ]}
            searchable={rolesOptions.length > 10}
            emptyMessage="No roles available"
          />
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            type="datetime-local"
            label={!editing && form.mode === 'SCHEDULED' ? 'Publish at' : 'Publish at (optional)'}
            required={!editing && form.mode === 'SCHEDULED'}
            value={form.publishAt}
            onChange={(event) => setForm({ ...form, publishAt: event.target.value })}
            helperText={
              !editing && form.mode === 'PUBLISHED'
                ? 'Publishing now ignores this field.'
                : 'Leave empty to publish manually.'
            }
          />
          <Input
            type="datetime-local"
            label="Expires at (optional)"
            value={form.expiresAt}
            onChange={(event) => setForm({ ...form, expiresAt: event.target.value })}
            helperText="The notice disappears from portals after this date."
          />
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => pendingDelete && runAction(pendingDelete, 'delete')}
        title="Delete announcement"
        description={`Delete “${pendingDelete?.title ?? ''}”? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        isLoading={Boolean(pendingDelete) && busyId === pendingDelete?.id}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingCancel)}
        onClose={() => setPendingCancel(null)}
        onConfirm={() => pendingCancel && runAction(pendingCancel, 'cancel')}
        title="Cancel announcement"
        description={`Cancel “${pendingCancel?.title ?? ''}”? It will be withdrawn from every portal.`}
        confirmLabel="Cancel announcement"
        variant="danger"
        isLoading={Boolean(pendingCancel) && busyId === pendingCancel?.id}
      />
    </div>
  );
}
