'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Lock,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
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
import { SearchableChecklist } from '@/components/ui/checklist';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import { Tabs, TabsContent } from '@/components/ui/tabs';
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

interface RoleRef {
  id: string;
  name: string;
  description?: string | null;
  schoolId?: string | null;
}

interface MemberRoleRow {
  id: string;
  roleId?: string;
  role: RoleRef;
}

interface Member {
  id: string;
  userId: string;
  status: string;
  createdAt: string;
  user: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    email: string;
    isActive?: boolean;
    userRoles: MemberRoleRow[];
  };
}

interface Invitation {
  id: string;
  email: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  role: { id: string; name: string };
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
 * by the active school, and this list is a second guard so a mis-seeded tenant
 * role can never be offered here.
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

export default function SchoolUsersPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canInvite = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));
  const canManageAccess = roles.includes('SCHOOL_ADMIN');
  const currentUserId = user?.id as string | undefined;

  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [roleOptions, setRoleOptions] = useState<RoleRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [tab, setTab] = useState('members');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteResult, setInviteResult] = useState<InvitationResult | null>(null);
  const [roleMember, setRoleMember] = useState<Member | null>(null);
  const [statusTarget, setStatusTarget] = useState<Member | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<Invitation | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const [memberResult, inviteResult, roleResult] = await Promise.allSettled([
        apiFetch('/memberships'),
        canInvite ? apiFetch('/users/invitations') : Promise.resolve([]),
        canInvite ? apiFetch('/users/invitations/roles') : Promise.resolve([]),
      ]);

      if (memberResult.status === 'rejected') throw memberResult.reason;
      setMembers(Array.isArray(memberResult.value) ? (memberResult.value as Member[]) : []);

      const failures: string[] = [];
      if (inviteResult.status === 'rejected') {
        setInvitations([]);
        failures.push(`invitations (${ApiError.getStandardErrorMessage(inviteResult.reason)})`);
      } else {
        setInvitations(Array.isArray(inviteResult.value) ? (inviteResult.value as Invitation[]) : []);
      }

      if (roleResult.status === 'rejected') {
        setRoleOptions([]);
        failures.push(`roles (${ApiError.getStandardErrorMessage(roleResult.reason)})`);
      } else {
        const available = Array.isArray(roleResult.value) ? (roleResult.value as RoleRef[]) : [];
        setRoleOptions(
          available.filter((role) => !BLOCKED_ROLE_NAMES.has((role.name ?? '').toUpperCase())),
        );
      }

      setNotice(failures.length ? `Could not load ${failures.join(' and ')}.` : '');
    } catch (err) {
      setMembers([]);
      setInvitations([]);
      setRoleOptions([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [canInvite]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredMembers = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return members.filter((member) => {
      if (statusFilter !== 'ALL' && member.status !== statusFilter) return false;
      if (
        roleFilter !== 'ALL' &&
        !member.user.userRoles?.some((row) => row.role?.id === roleFilter)
      ) {
        return false;
      }
      if (!needle) return true;
      const name = `${member.user.firstName ?? ''} ${member.user.lastName ?? ''}`
        .trim()
        .toLowerCase();
      return name.includes(needle) || member.user.email.toLowerCase().includes(needle);
    });
  }, [members, search, statusFilter, roleFilter]);

  const pendingInvitations = useMemo(
    () => invitations.filter((invitation) => invitation.status === 'PENDING'),
    [invitations],
  );

  const filteredInvitations = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return invitations;
    return invitations.filter(
      (invitation) =>
        invitation.email.toLowerCase().includes(needle) ||
        invitation.role?.name?.toLowerCase().includes(needle),
    );
  }, [invitations, search]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, roleFilter, tab]);

  const pagedMembers = useMemo(
    () => filteredMembers.slice((page - 1) * pageSize, page * pageSize),
    [filteredMembers, page, pageSize],
  );
  const pagedInvitations = useMemo(
    () => filteredInvitations.slice((page - 1) * pageSize, page * pageSize),
    [filteredInvitations, page, pageSize],
  );

  const activeFilters =
    (search.trim() ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0) + (roleFilter !== 'ALL' ? 1 : 0);

  async function toggleStatus(member: Member) {
    if (!canManageAccess) return;
    const next = member.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setBusyId(member.id);
    try {
      await apiFetch(`/memberships/${member.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      showFeedback(
        'SUCCESS',
        next === 'ACTIVE' ? 'Membership reactivated.' : 'Membership suspended.',
      );
      setStatusTarget(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function revokeInvitation(invitation: Invitation) {
    setBusyId(invitation.id);
    try {
      await apiFetch(`/users/invitations/${invitation.id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Invitation revoked.');
      setRevokeTarget(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function resendInvitation(invitation: Invitation) {
    setBusyId(invitation.id);
    try {
      const result = await apiFetch(`/users/invitations/${invitation.id}/resend`, {
        method: 'POST',
      });
      showFeedback('SUCCESS', 'Invitation renewed.');
      setInviteResult({ ...(result ?? {}), email: invitation.email, role: invitation.role });
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const tabs = canInvite
    ? [
        { id: 'members', label: `Members (${members.length})` },
        { id: 'invitations', label: `Invitations (${pendingInvitations.length})` },
      ]
    : undefined;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Access & permissions"
        title="Users & permissions"
        description="Manage the staff, teachers and administrators who can sign in to this school, and the roles they hold here."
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
            {canInvite && (
              <Button
                onClick={() => setInviteOpen(true)}
                disabled={roleOptions.length === 0}
                tooltip={roleOptions.length === 0 ? 'No roles are available for this school yet.' : undefined}
                leftIcon={<UserPlus className="h-4 w-4" />}
              >
                Invite user
              </Button>
            )}
          </>
        }
      />

      {notice && (
        <Alert type="warning" title="Some data could not be loaded">
          {notice}
        </Alert>
      )}

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setStatusFilter('ALL');
          setRoleFilter('ALL');
        }}
      >
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search by name or email"
          aria-label="Search users"
          containerClassName="sm:w-72"
        />
        {tab === 'members' && (
          <>
            <Select
              label="Status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              options={[
                { value: 'ALL', label: 'All statuses' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'SUSPENDED', label: 'Suspended' },
              ]}
              className="sm:w-44"
            />
            <Select
              label="Role"
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value)}
              searchable={roleOptions.length > 10}
              options={[
                { value: 'ALL', label: 'All roles' },
                ...roleOptions.map((role) => ({ value: role.id, label: role.name })),
              ]}
              className="sm:w-56"
            />
          </>
        )}
      </FilterBar>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load the user directory"
              description={error}
              action={
                <Button variant="outline" onClick={load}>
                  Try again
                </Button>
              }
            />
          ) : (
            <Tabs tabs={tabs} activeTab={tab} onChange={setTab} className="p-4 sm:p-5">
              <TabsContent value="members">
                <TableContainer className="rounded-none border-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Member</TableHead>
                        <TableHead>School roles</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Joined</TableHead>
                        <TableHead align="right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pagedMembers.length === 0 ? (
                        <TableEmptyRow colSpan={5}>
                          {members.length === 0 ? (
                            <EmptyState
                              icon={<Users className="h-6 w-6" />}
                              title="No members yet"
                              description="Invite teachers, administrators and staff to give them access to this school."
                              actionButton={
                                canInvite ? (
                                  <Button
                                    onClick={() => setInviteOpen(true)}
                                    disabled={roleOptions.length === 0}
                                    leftIcon={<UserPlus className="h-4 w-4" />}
                                  >
                                    Invite user
                                  </Button>
                                ) : undefined
                              }
                            />
                          ) : (
                            <EmptyState
                              title="No members match these filters"
                              description="Change the search text, status or role to see other members."
                              actionButton={
                                <Button
                                  variant="outline"
                                  onClick={() => {
                                    setSearch('');
                                    setStatusFilter('ALL');
                                    setRoleFilter('ALL');
                                  }}
                                >
                                  Clear filters
                                </Button>
                              }
                            />
                          )}
                        </TableEmptyRow>
                      ) : (
                        pagedMembers.map((member) => {
                          const displayName =
                            `${member.user.firstName ?? ''} ${member.user.lastName ?? ''}`.trim() ||
                            'Unnamed user';
                          const isSelf = Boolean(currentUserId && member.userId === currentUserId);
                          return (
                            <TableRow key={member.id}>
                              <TableCell>
                                <div className="min-w-0">
                                  <p className="truncate font-medium text-foreground">
                                    {displayName}
                                    {isSelf && (
                                      <span className="ml-2 text-xs text-muted-foreground">(you)</span>
                                    )}
                                  </p>
                                  <p className="truncate text-xs text-muted-foreground">
                                    {member.user.email}
                                  </p>
                                </div>
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-wrap gap-1">
                                  {member.user.userRoles?.length ? (
                                    member.user.userRoles.map((row) => (
                                      <Badge key={row.id} variant="neutral">
                                        {row.role?.name ?? 'Unknown role'}
                                      </Badge>
                                    ))
                                  ) : (
                                    <span className="text-sm text-muted-foreground">
                                      No roles assigned
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell>
                                <StatusBadge status={member.status} />
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {new Date(member.createdAt).toLocaleDateString()}
                              </TableCell>
                              <TableCell align="right">
                                {canManageAccess ? (
                                  <div className="flex items-center justify-end gap-2">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setRoleMember(member)}
                                      disabled={roleOptions.length === 0}
                                      tooltip={
                                        roleOptions.length === 0
                                          ? 'No roles are available for this school yet.'
                                          : undefined
                                      }
                                      leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                                    >
                                      Roles
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => setStatusTarget(member)}
                                      isLoading={busyId === member.id}
                                      disabled={isSelf}
                                      tooltip={
                                        isSelf
                                          ? 'You cannot suspend your own access.'
                                          : member.status === 'ACTIVE'
                                            ? 'Suspend this membership'
                                            : 'Reactivate this membership'
                                      }
                                      leftIcon={<Lock className="h-3.5 w-3.5" />}
                                    >
                                      {member.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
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
              </TabsContent>

              {canInvite && (
                <TabsContent value="invitations">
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
                        {pagedInvitations.length === 0 ? (
                          <TableEmptyRow colSpan={6}>
                            {invitations.length === 0 ? (
                              <EmptyState
                                icon={<Send className="h-6 w-6" />}
                                title="No invitations yet"
                                description="Invitations you send appear here until they are accepted, revoked or expire."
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
                                title="No invitations match this search"
                                description="Try a different email address or role."
                                actionButton={
                                  <Button variant="outline" onClick={() => setSearch('')}>
                                    Clear search
                                  </Button>
                                }
                              />
                            )}
                          </TableEmptyRow>
                        ) : (
                          pagedInvitations.map((invitation) => {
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
                                  className={expired ? 'font-medium text-destructive' : 'text-muted-foreground'}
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
                                        onClick={() => resendInvitation(invitation)}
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
                </TabsContent>
              )}
            </Tabs>
          )}
        </CardContent>
      </Card>

      {!loading && !error && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={tab === 'members' ? filteredMembers.length : filteredInvitations.length}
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
          onCreated={async (result) => {
            setInviteOpen(false);
            setInviteResult(result);
            await load();
          }}
        />
      )}

      {inviteResult && (
        <InvitationResultModal result={inviteResult} onClose={() => setInviteResult(null)} />
      )}

      {roleMember && (
        <MemberRolesModal
          member={roleMember}
          roles={roleOptions}
          onClose={() => setRoleMember(null)}
          onSaved={async () => {
            setRoleMember(null);
            await load();
          }}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => {
          if (statusTarget) void toggleStatus(statusTarget);
        }}
        isLoading={Boolean(statusTarget && busyId === statusTarget.id)}
        variant={statusTarget?.status === 'ACTIVE' ? 'danger' : 'primary'}
        title={statusTarget?.status === 'ACTIVE' ? 'Suspend membership' : 'Reactivate membership'}
        confirmLabel={statusTarget?.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
        description={
          statusTarget
            ? statusTarget.status === 'ACTIVE'
              ? `${statusTarget.user.email} will lose access to this school until the membership is reactivated.`
              : `${statusTarget.user.email} will regain access to this school.`
            : undefined
        }
      />

      <ConfirmDialog
        isOpen={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) void revokeInvitation(revokeTarget);
        }}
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

function InviteModal({
  roles,
  onClose,
  onCreated,
}: {
  roles: RoleRef[];
  onClose: () => void;
  onCreated: (result: InvitationResult) => void | Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState(roles[0]?.id ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;
    if (!email.trim() || !EMAIL_PATTERN.test(email.trim())) {
      setError('Enter a valid email address to invite.');
      return;
    }
    if (!roleId) {
      setError('Select a role for the invited user.');
      return;
    }
    setSending(true);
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
      setSending(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={sending ? () => undefined : onClose}
      title="Invite a user"
      description="The invited person sets their own password and joins this school with the role you pick."
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button type="submit" form="invite-form" isLoading={sending} leftIcon={<Send className="h-4 w-4" />}>
            Send invitation
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <Alert type="error" title="Could not create the invitation">
            {error}
          </Alert>
        )}
        <Input
          label="Email address"
          type="email"
          required
          placeholder="teacher@school.edu.gh"
          value={email}
          error={error && !email.trim() ? error : undefined}
          onChange={(event) => setEmail(event.target.value)}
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

function MemberRolesModal({
  member,
  roles,
  onClose,
  onSaved,
}: {
  member: Member;
  roles: RoleRef[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>(
    (member.user.userRoles ?? []).map((row) => row.role?.id).filter(Boolean) as string[],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const items = useMemo(
    () =>
      roles.map((role) => ({
        id: role.id,
        label: role.name,
        description: role.description ?? undefined,
      })),
    [roles],
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (selectedIds.length === 0) {
      setError('Select at least one role for this member.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/memberships/${member.id}/roles`, {
        method: 'PATCH',
        body: JSON.stringify({ roleIds: selectedIds }),
      });
      showFeedback('SUCCESS', 'Roles updated.');
      await onSaved();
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
      title={`Roles for ${member.user.email}`}
      description="Only roles owned by this school can be assigned. Saving replaces the member's current roles in this school."
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="member-roles-form" isLoading={saving} leftIcon={<ShieldCheck className="h-4 w-4" />}>
            Save roles
          </Button>
        </>
      }
    >
      <form id="member-roles-form" onSubmit={submit} className="space-y-4">
        {error && (
          <Alert type="error" title="Could not update roles">
            {error}
          </Alert>
        )}
        <SearchableChecklist
          items={items}
          selectedIds={selectedIds}
          onToggle={(id) =>
            setSelectedIds((previous) =>
              previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id],
            )
          }
          label="School roles"
          searchPlaceholder="Search roles"
          emptyMessage="No roles are available for this school."
        />
      </form>
    </Modal>
  );
}
