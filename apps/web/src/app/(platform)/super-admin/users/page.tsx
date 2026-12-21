'use client';
import { confirmAction, promptAction } from '@/components/ui/confirm-dialog';
import { showFeedback } from '@/components/layout/global-feedback';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Filter,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Unlock,
  Users,
  Plus,
  Search,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles, isPlatformOperator } from '@/lib/auth/roles';

const PLATFORM_ROLE_OPTIONS = [
  { value: 'PLATFORM_SUPER_ADMIN', label: 'Platform Super Admin' },
  { value: 'PLATFORM_OPERATIONS_ADMIN', label: 'Platform Operations Admin' },
  { value: 'PLATFORM_SUPPORT_ADMIN', label: 'Platform Support Admin' },
];

export default function SuperAdminUsers() {
  const { user: currentUser, activeSchoolId } = useAuth();
  const canOperate = isPlatformOperator(collectUserRoles(currentUser, activeSchoolId));
  const [data, setData] = useState<any>({ items: [], total: 0, roles: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const take = 20;
  const [roleModal, setRoleModal] = useState(false);
  const [roleTarget, setRoleTarget] = useState<any>(null);
  const [roleForm, setRoleForm] = useState({ role: '', reason: '' });
  const [roleSaving, setRoleSaving] = useState(false);
  const [roleError, setRoleError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    loadUsers();
  }, [debouncedSearch, status, role, page]);

  async function loadUsers() {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({
        skip: String((page - 1) * take),
        take: String(take),
        ...(debouncedSearch && { search: debouncedSearch }),
        ...(status && { status }),
        ...(role && { role }),
      });
      setData(await apiFetch(`/super-admin/users?${query}`));
    } catch (err: any) {
      setError(err.message || 'Unable to load users');
    } finally {
      setLoading(false);
    }
  }

  async function toggleStatus(user: any) {
    const action = user.isActive ? 'disable' : 'enable';
    let reason = 'Enabled by Super Admin';
    if (user.isActive) {
      const input = await promptAction({
        title: `Disable ${user.email}?`,
        description: 'The account will be disabled and the reason is recorded in the audit log.',
        label: 'Reason',
        placeholder: 'Reason for disabling this account',
        helperText: 'At least 3 characters.',
        required: true,
        minLength: 3,
        minLengthMessage: 'Provide a reason of at least 3 characters to disable an account.',
        confirmLabel: 'Disable account',
        variant: 'danger',
      });
      if (!input) return;
      reason = input;
    } else if (
      !(await confirmAction({
        title: `Enable ${user.email}?`,
        description: 'The account will be able to sign in again.',
        confirmLabel: 'Enable account',
      }))
    ) {
      return;
    }
    setBusy(`status-${user.id}`);
    setError('');
    try {
      await apiFetch(`/super-admin/users/${user.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !user.isActive, reason }),
      });
      await loadUsers();
    } catch (err: any) {
      setError(err.message || 'Unable to update user');
    } finally {
      setBusy('');
    }
  }

  async function sendReset(user: any) {
    if (
      !(await confirmAction({
        title: 'Send password reset?',
        description: `Send a secure password reset email to ${user.email}?`,
        confirmLabel: 'Send reset email',
      }))
    ) {
      return;
    }
    setBusy(`reset-${user.id}`);
    setError('');
    try {
      await apiFetch(`/super-admin/users/${user.id}/send-password-reset`, { method: 'POST' });
      setError('');
      showFeedback('SUCCESS', `Password reset instructions sent to ${user.email}.`);
    } catch (err: any) {
      setError(err.message || 'Unable to send reset email');
    } finally {
      setBusy('');
    }
  }

  async function openRoleAssignment(user: any) {
    setRoleTarget(user);
    setRoleForm({ role: '', reason: '' });
    setRoleError('');
    setRoleModal(true);
  }

  async function closeRoleModal() {
    setRoleModal(false);
    setRoleTarget(null);
    setRoleForm({ role: '', reason: '' });
    setRoleError('');
  }

  async function assignRole() {
    if (!roleForm.role) return setRoleError('Select a platform role.');
    if (roleForm.reason.trim().length < 3) return setRoleError('Provide a reason of at least 3 characters.');
    setRoleSaving(true);
    setRoleError('');
    try {
      await apiFetch(`/super-admin/users/${roleTarget.id}/platform-role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: roleForm.role, reason: roleForm.reason.trim() }),
      });
      await loadUsers();
      closeRoleModal();
    } catch (err: any) {
      setRoleError(err.message || 'Unable to assign platform role');
    } finally {
      setRoleSaving(false);
    }
  }

  function hasPlatformRole(user: any): boolean {
    return user.userRoles?.some(
      (ur: any) => ur.role?.schoolId === null && ur.role?.name?.startsWith('PLATFORM_'),
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Users className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Global Account Governance
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Platform User Directory
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Search, inspect, and manage accounts across all onboarded institutions and platform administrators.
          </p>
        </div>
      </div>

      {error && <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">{error}</div>}

      <div className="bg-card border border-warm-200/80 rounded-3xl shadow-xs overflow-hidden">
        {/* Search Bar */}
        <div className="p-4 sm:p-5 border-b border-warm-200/60 space-y-3 bg-muted/20">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="flex-1 bg-card border border-warm-200/80 px-4 py-2.5 rounded-2xl flex items-center shadow-2xs">
              <Search size={16} className="text-muted-foreground mr-2.5 shrink-0" />
              <input
                type="text"
                placeholder="Search by user name, email, or phone number..."
                className="bg-transparent border-none w-full focus:ring-0 text-xs font-bold outline-hidden text-foreground"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            <div className="w-full md:w-48">
              <select
                value={status}
                onChange={(e) => { setStatus(e.target.value); setPage(1); }}
                className="w-full h-11 rounded-2xl border border-warm-200/80 bg-card px-3 text-xs font-bold text-foreground outline-hidden focus:ring-2 focus:ring-forest-600 shadow-2xs"
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
                <option value="pending">Unverified</option>
                <option value="locked">Locked</option>
              </select>
            </div>
            <Button variant="outline" onClick={() => setShowFilters((value) => !value)} className="gap-2 font-bold h-11 rounded-2xl">
              <Filter size={14} /> Filters
            </Button>
          </div>

          {showFilters && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-warm-200/80 bg-card p-4 shadow-2xs">
              <Select label="Role" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
                <option value="">All roles</option>
                {data.roles?.map((item: string) => <option key={item} value={item}>{item}</option>)}
              </Select>
              <div className="flex items-end">
                <Button variant="ghost" className="w-full font-bold" onClick={() => { setStatus(''); setRole(''); setSearch(''); setPage(1); }}>Clear filters</Button>
              </div>
            </div>
          )}
        </div>

        {/* Directory Table */}
        <div className="relative overflow-x-auto">
          {loading && (
            <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
              <Loader2 className="animate-spin text-forest-700" size={24} /> Loading user directory…
            </div>
          )}

          {!loading && (
            <table className="min-w-full divide-y divide-warm-200/60">
              <thead className="bg-muted/30">
                <tr>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">User Profile</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Roles & Permissions</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Memberships</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Security</th>
                  <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
                  <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-200/40">
                {data.items.map((user: any) => (
                  <tr key={user.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-forest-800 flex items-center justify-center font-black text-white text-xs shrink-0 shadow-2xs">
                          {user.firstName?.[0] || 'U'}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">{user.firstName} {user.lastName}</p>
                          <p className="text-[11px] font-semibold text-muted-foreground mt-0.5 truncate flex items-center gap-1">
                            <Mail size={11} className="shrink-0 text-muted-foreground/70" /> {user.email}
                          </p>
                          <p className="text-[10px] font-medium text-muted-foreground mt-0.5 flex items-center gap-1">
                            <Calendar size={10} className="shrink-0 text-muted-foreground/70" /> Joined {new Date(user.createdAt).toLocaleDateString()}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap gap-1 max-w-[220px]">
                        {user.userRoles.map((ur: any) => (
                          <span key={ur.id} className="px-2 py-0.5 bg-forest-50 text-forest-800 border border-forest-200 rounded-lg text-[10px] font-extrabold uppercase" title={ur.school?.name || 'Platform'}>
                            {ur.role.name}
                          </span>
                        ))}
                        {user.userRoles.length === 0 && <span className="text-[11px] text-muted-foreground italic font-medium">No roles</span>}
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <p className="text-xs font-bold text-foreground">{user.memberships.length} school(s)</p>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase mt-0.5 truncate max-w-[160px]">
                        {user.memberships[0]?.school.name || 'Standalone'}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-col gap-1">
                        <span className={`inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase border ${user.emailVerified ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                          <ShieldCheck size={10} /> {user.emailVerified ? 'Verified' : 'Unverified'}
                        </span>
                        <span className="text-[10px] font-semibold text-muted-foreground">
                          {user.MfaMethod?.some((method: any) => method.verifiedAt) ? 'MFA active' : 'MFA inactive'}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${user.isActive ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-danger-50 text-danger-800 border-danger-200'}`}>
                        {user.isActive ? 'Active' : 'Disabled'}
                      </span>
                      <p className="mt-1 text-[10px] font-semibold uppercase text-muted-foreground">{user.accountState}</p>
                    </td>
                    <td className="px-5 py-4 text-right">
                      {canOperate ? (
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => sendReset(user)} disabled={busy === `reset-${user.id}`} className="p-2 text-muted-foreground hover:text-forest-700 hover:bg-muted/60 rounded-xl transition-colors disabled:opacity-40" title="Send password reset email">
                            {busy === `reset-${user.id}` ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
                          </button>
                          <button onClick={() => toggleStatus(user)} disabled={busy === `status-${user.id}`} className={`p-2 rounded-xl transition-colors disabled:opacity-40 ${user.isActive ? 'text-muted-foreground hover:text-terracotta-700 hover:bg-terracotta-50' : 'text-muted-foreground hover:text-emerald-700 hover:bg-emerald-50'}`} title={user.isActive ? 'Disable account' : 'Enable account'}>
                            {busy === `status-${user.id}` ? <Loader2 size={16} className="animate-spin" /> : user.isActive ? <Lock size={16} /> : <Unlock size={16} />}
                          </button>
                          {!hasPlatformRole(user) && (
                            <button
                              onClick={() => openRoleAssignment(user)}
                              disabled={busy === `status-${user.id}`}
                              className="p-2 text-forest-700 hover:bg-forest-50 rounded-xl transition-colors disabled:opacity-40"
                              title="Assign platform role"
                            >
                              <Plus size={16} />
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-[10px] font-semibold uppercase text-muted-foreground">Read only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {data.items.length === 0 && !loading && (
            <div className="py-16 text-center text-muted-foreground">
              <Users className="mx-auto mb-2 text-muted-foreground/40" size={48} />
              <p className="text-xs font-bold uppercase tracking-wider">No users found matching these filters</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-muted/20 border-t border-warm-200/80 flex items-center justify-between">
          <p className="text-xs font-bold text-muted-foreground">Showing {data.items.length} of {data.total} users</p>
          <div className="flex gap-2">
            <button onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page === 1} className="p-2 bg-card border border-warm-200/80 rounded-xl disabled:opacity-30 shadow-2xs hover:bg-muted/40 transition-colors">
              <ChevronLeft size={16} />
            </button>
            <button onClick={() => setPage((value) => value + 1)} disabled={page * take >= data.total} className="p-2 bg-card border border-warm-200/80 rounded-xl disabled:opacity-30 shadow-2xs hover:bg-muted/40 transition-colors">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      <PlatformRoleModal
        isOpen={roleModal}
        onClose={closeRoleModal}
        target={roleTarget}
        form={roleForm}
        setForm={setRoleForm}
        saving={roleSaving}
        assignRole={assignRole}
        error={roleError}
      />
    </div>
  );
}

function PlatformRoleModal({
  isOpen,
  onClose,
  target,
  form,
  setForm,
  saving,
  assignRole,
  error,
}: {
  isOpen: boolean;
  onClose: () => void;
  target: any;
  form: any;
  setForm: (value: any) => void;
  saving: boolean;
  assignRole: () => void;
  error?: string;
}) {
  if (!isOpen || !target) return null;
  const platformRoles = target.userRoles?.filter(
    (ur: any) => ur.role?.schoolId === null,
  );
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Assign Platform Role" size="md">
      <div className="space-y-4">
        {error && (
          <div className="rounded-2xl border border-danger-200 bg-danger-50 p-3 text-xs font-bold text-danger-700">{error}</div>
        )}
        <p className="text-xs font-medium text-muted-foreground">
          Assign a platform-wide administrative role to <strong>{target.email}</strong>.
        </p>
        {platformRoles && platformRoles.length > 0 && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs font-bold text-amber-900">
            This account already has platform role(s):{' '}
            {platformRoles.map((ur: any) => ur.role?.name).join(', ')}.
          </div>
        )}
        <Select
          label="Platform role"
          value={form.role}
          onChange={(e) => setForm({ ...form, role: e.target.value })}
          options={[{ value: '', label: 'Select a role' }].concat(PLATFORM_ROLE_OPTIONS)}
        />
        <Input
          label="Reason (required for audit)"
          value={form.reason}
          onChange={(e) => setForm({ ...form, reason: e.target.value })}
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={assignRole} isLoading={saving} disabled={!form.role || !form.reason.trim()} className="bg-forest-700 text-white font-bold">
            Assign Role
          </Button>
        </div>
      </div>
    </Modal>
  );
}
