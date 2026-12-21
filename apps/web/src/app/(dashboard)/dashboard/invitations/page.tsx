'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Mail,
  RefreshCw,
  Send,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles, PLATFORM_ROLE_VALUES } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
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

interface Invitation {
  id: string;
  email: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  role: { id: string; name: string };
}

interface Role {
  id: string;
  name: string;
  description?: string | null;
}

interface InvitationResult {
  id?: string;
  email: string;
  status?: string;
  expiresAt?: string;
  role?: { id: string; name: string };
  inviteLink?: string;
  delivery?: { success?: boolean; error?: string };
}

/**
 * Platform roles are never school-grantable. The API only returns roles owned
 * by the active school; this list is a second guard against a mis-seeded
 * tenant role.
 */
const BLOCKED_ROLE_NAMES = new Set<string>([...PLATFORM_ROLE_VALUES, 'SUPER_ADMIN']);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    textarea.remove();
  }
}

export default function InvitationsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [roleOptions, setRoleOptions] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [result, setResult] = useState<InvitationResult | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<Invitation | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!canManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [invitesData, rolesData] = await Promise.all([
        apiFetch('/users/invitations'),
        apiFetch('/users/invitations/roles'),
      ]);
      setInvitations(Array.isArray(invitesData) ? (invitesData as Invitation[]) : []);
      const available = Array.isArray(rolesData) ? (rolesData as Role[]) : [];
      setRoleOptions(
        available.filter((role) => !BLOCKED_ROLE_NAMES.has((role.name ?? '').toUpperCase())),
      );
    } catch (err) {
      setInvitations([]);
      setRoleOptions([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const counts = useMemo(
    () => ({
      total: invitations.length,
      pending: invitations.filter((invitation) => invitation.status === 'PENDING').length,
      accepted: invitations.filter((invitation) => invitation.status === 'ACCEPTED').length,
    }),
    [invitations],
  );

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return invitations.filter((invitation) => {
      if (statusFilter !== 'ALL' && invitation.status !== statusFilter) return false;
      if (!needle) return true;
      return (
        invitation.email.toLowerCase().includes(needle) ||
        (invitation.role?.name ?? '').toLowerCase().includes(needle)
      );
    });
  }, [invitations, search, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const paged = useMemo(
    () => visible.slice((page - 1) * pageSize, page * pageSize),
    [visible, page, pageSize],
  );

  const activeFilters = (search.trim() ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0);

  async function resend(invitation: Invitation) {
    setBusyId(invitation.id);
    try {
      const response = await apiFetch(`/users/invitations/${invitation.id}/resend`, {
        method: 'POST',
      });
      showFeedback('SUCCESS', 'Invitation renewed.');
      setResult({ ...(response ?? {}), email: invitation.email, role: invitation.role });
      await loadData();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function revoke() {
    if (!revokeTarget) return;
    setBusyId(revokeTarget.id);
    try {
      await apiFetch(`/users/invitations/${revokeTarget.id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Invitation revoked.');
      setRevokeTarget(null);
      await loadData();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (!canManage) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader
          badge="Access & permissions"
          title="Staff invitations"
          description="Invite teachers and staff to join this school."
        />
        <Card>
          <CardContent className="p-0">
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="Not available for your role"
              description="Only a school administrator or principal can send or manage invitations."
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Access & permissions"
        title="Staff invitations"
        description="Invite teachers and staff to this school. An invitation expires seven days after it is sent or renewed."
        actions={
          <>
            <Button
              variant="outline"
              onClick={loadData}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              onClick={() => setInviteOpen(true)}
              disabled={roleOptions.length === 0}
              tooltip={
                roleOptions.length === 0 ? 'No roles are available for this school yet.' : undefined
              }
              leftIcon={<UserPlus className="h-4 w-4" />}
            >
              Invite user
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard title="Total invitations" value={counts.total} icon={<Mail className="h-5 w-5" />} />
        <StatCard title="Pending" value={counts.pending} icon={<Clock className="h-5 w-5" />} />
        <StatCard
          title="Accepted"
          value={counts.accepted}
          icon={<CheckCircle2 className="h-5 w-5" />}
        />
      </div>

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setStatusFilter('ALL');
        }}
      >
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search by email or role"
          aria-label="Search invitations"
          containerClassName="sm:w-72"
        />
        <Select
          label="Status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={[
            { value: 'ALL', label: 'All statuses' },
            { value: 'PENDING', label: 'Pending' },
            { value: 'ACCEPTED', label: 'Accepted' },
            { value: 'EXPIRED', label: 'Expired' },
            { value: 'REVOKED', label: 'Revoked' },
          ]}
          className="sm:w-48"
        />
      </FilterBar>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load invitations"
              description={error}
              action={
                <Button variant="outline" onClick={loadData}>
                  Try again
                </Button>
              }
            />
          ) : (
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Sent</TableHead>
                    <TableHead>Expires</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      {invitations.length === 0 ? (
                        <EmptyState
                          icon={<Send className="h-6 w-6" />}
                          title="No invitations yet"
                          description="Invite a teacher or member of staff to give them access to this school."
                          actionButton={
                            <Button
                              onClick={() => setInviteOpen(true)}
                              disabled={roleOptions.length === 0}
                              leftIcon={<UserPlus className="h-4 w-4" />}
                            >
                              Invite user
                            </Button>
                          }
                        />
                      ) : (
                        <EmptyState
                          title="No invitations match these filters"
                          description="Change the search text or status to see other invitations."
                          actionButton={
                            <Button
                              variant="outline"
                              onClick={() => {
                                setSearch('');
                                setStatusFilter('ALL');
                              }}
                            >
                              Clear filters
                            </Button>
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    paged.map((invitation) => {
                      const expired = new Date(invitation.expiresAt) < new Date();
                      const isPending = invitation.status === 'PENDING';
                      return (
                        <TableRow key={invitation.id}>
                          <TableCell className="font-medium text-foreground">
                            {invitation.email}
                          </TableCell>
                          <TableCell>
                            <Badge variant="neutral">{invitation.role?.name ?? '-'}</Badge>
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={invitation.status} />
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {new Date(invitation.createdAt).toLocaleDateString()}
                          </TableCell>
                          <TableCell
                            className={
                              expired ? 'font-medium text-destructive' : 'text-muted-foreground'
                            }
                          >
                            {new Date(invitation.expiresAt).toLocaleDateString()}
                            {expired ? ' (expired)' : ''}
                          </TableCell>
                          <TableCell align="right">
                            {isPending ? (
                              <div className="flex items-center justify-end gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => resend(invitation)}
                                  isLoading={busyId === invitation.id}
                                  leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                                >
                                  Resend
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setRevokeTarget(invitation)}
                                  disabled={busyId === invitation.id}
                                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                                >
                                  Revoke
                                </Button>
                              </div>
                            ) : (
                              <span className="text-sm text-muted-foreground">-</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {!loading && !error && visible.length > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={visible.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}

      {inviteOpen && (
        <InviteModal
          roles={roleOptions}
          onClose={() => setInviteOpen(false)}
          onCreated={async (created) => {
            setInviteOpen(false);
            setResult(created);
            await loadData();
          }}
        />
      )}

      {result && <InvitationResultModal result={result} onClose={() => setResult(null)} />}

      <ConfirmDialog
        isOpen={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={revoke}
        isLoading={Boolean(revokeTarget && busyId === revokeTarget.id)}
        variant="danger"
        title="Revoke invitation"
        confirmLabel="Revoke"
        description={
          revokeTarget
            ? `The invitation link sent to ${revokeTarget.email} will stop working.`
            : undefined
        }
      />
    </div>
  );
}

function StatCard({
  title,
  value,
  icon,
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {title}
          </p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{value}</p>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground">
          {icon}
        </span>
      </CardContent>
    </Card>
  );
}

function InviteModal({
  roles,
  onClose,
  onCreated,
}: {
  roles: Role[];
  onClose: () => void;
  onCreated: (result: InvitationResult) => void | Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState(roles[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!email.trim() || !EMAIL_PATTERN.test(email.trim())) {
      setError('Enter a valid email address to invite.');
      return;
    }
    if (!roleId) {
      setError('Select a role for the invited user.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const invitation = await apiFetch('/users/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim().toLowerCase(), roleId }),
      });
      showFeedback('SUCCESS', 'Invitation created.');
      await onCreated(invitation as InvitationResult);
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
      title="Invite a user"
      description="The invited person sets their own password and joins this school with the role you pick."
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="invite-user-form" isLoading={saving} leftIcon={<Send className="h-4 w-4" />}>
            Send invitation
          </Button>
        </>
      }
    >
      <form id="invite-user-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <Alert type="error" title="Could not create the invitation">
            {error}
          </Alert>
        )}
        <Input
          label="Email address"
          type="email"
          required
          value={email}
          error={error && !email.trim() ? error : undefined}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="teacher@school.edu"
          leftIcon={<Mail className="h-4 w-4" />}
        />
        <Select
          label="Role"
          required
          value={roleId}
          searchable={roles.length > 10}
          options={roles.map((role) => ({
            value: role.id,
            label: role.name,
            description: role.description ?? undefined,
          }))}
          onChange={(event) => setRoleId(event.target.value)}
          helperText="Only roles owned by this school can be granted."
        />
      </form>
    </Modal>
  );
}

function InvitationResultModal({
  result,
  onClose,
}: {
  result: InvitationResult;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!result.inviteLink) return;
    await copyToClipboard(result.inviteLink);
    setCopied(true);
    showFeedback('SUCCESS', 'Invitation link copied.');
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Invitation ready"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose}>
            Done
          </Button>
          {result.inviteLink && (
            <Button onClick={copy} leftIcon={<Copy className="h-4 w-4" />}>
              {copied ? 'Copied' : 'Copy invite link'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-surface border border-success-200 bg-success-50 p-4 text-sm text-success-900">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Invitation for {result.email}</p>
            <p className="mt-1">
              {result.role?.name ? `Role: ${result.role.name}. ` : ''}
              {result.expiresAt
                ? `Expires ${new Date(result.expiresAt).toLocaleDateString()}.`
                : ''}
            </p>
          </div>
        </div>

        {result.delivery && result.delivery.success === false && (
          <div className="flex items-start gap-2 rounded-surface border border-warning-200 bg-warning-50 p-3 text-sm text-warning-900">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              The invitation was saved, but the email could not be sent
              {result.delivery.error ? `: ${result.delivery.error}` : '.'} Copy the link and share
              it directly.
            </span>
          </div>
        )}

        {result.inviteLink && (
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Invitation link
            </p>
            <Input
              readOnly
              value={result.inviteLink}
              onFocus={(event) => event.currentTarget.select()}
              aria-label="Invitation link"
            />
          </div>
        )}
      </div>
    </Modal>
  );
}
