'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import {
  SettingsError,
  SettingsLoading,
  SettingsNotice,
  SettingsPageHeader,
  SettingsSection,
  useSettingsAccess,
} from '@/components/settings/settings-ui';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Activity,
  Check,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  Save,
  ShieldCheck,
} from 'lucide-react';

const MFA_LABELS: Record<string, string> = {
  OPTIONAL: 'Optional',
  REQUIRED_FOR_ADMINS: 'Required for administrators',
  REQUIRED_FOR_ALL: 'Required for all users',
};

const EVENT_LABELS: Record<string, string> = {
  LOGIN_SUCCESS: 'Signed in',
  LOGIN_FAILURE: 'Failed sign-in',
  LOGOUT: 'Signed out',
  PROFILE_UPDATED: 'Profile updated',
  PASSWORD_CHANGED: 'Password changed',
  SESSION_REVOKED: 'Device signed out',
  SECURITY_POLICY_CHANGED: 'Security policy changed',
  MFA_ENABLED: 'Two-step verification enabled',
  MFA_DISABLED: 'Two-step verification disabled',
  MFA_VERIFICATION_FAILED: 'Two-step verification failed',
  ACCOUNT_LOCKED: 'Account locked',
  PERMISSION_DENIED: 'Access denied',
};

function formatDevice(session: any): string {
  const agent = String(session?.userAgent || '').trim();
  if (!agent) return 'Unknown device';
  if (/edg/i.test(agent)) return 'Microsoft Edge';
  if (/chrome/i.test(agent) && !/chromium/i.test(agent)) return 'Google Chrome';
  if (/firefox/i.test(agent)) return 'Mozilla Firefox';
  if (/safari/i.test(agent) && !/chrome/i.test(agent)) return 'Safari';
  return agent.length > 60 ? `${agent.slice(0, 57)}…` : agent;
}

function relativeTime(value?: string) {
  if (!value) return 'Unknown';
  const date = new Date(value);
  const diff = Date.now() - date.getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return date.toLocaleString();
}

function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description: string;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-xl border border-warm-200 bg-card p-3">
      <span>
        <span className="block text-xs font-bold text-charcoal-900">{label}</span>
        <span className="mt-0.5 block text-[11px] text-warm-500">{description}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`mt-0.5 relative h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-forest-700' : 'bg-warm-300'
        } ${disabled ? 'opacity-50' : ''}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            checked ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </label>
  );
}

export default function SecurityAccessPage() {
  const { canManage } = useSettingsAccess(['SCHOOL_ADMIN', 'ADMIN']);
  const { user } = useAuth();
  const currentSessionId = (user as any)?.sessionId;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [policy, setPolicy] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyError, setPolicyError] = useState('');
  const [policyNotice, setPolicyNotice] = useState('');

  const [sessions, setSessions] = useState<any[]>([]);
  const [sessionError, setSessionError] = useState('');
  const [sessionNotice, setSessionNotice] = useState('');
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);

  const [activity, setActivity] = useState<any[]>([]);

  const [roles, setRoles] = useState<any[]>([]);
  const [rolesError, setRolesError] = useState('');
  const [rolesNotice, setRolesNotice] = useState('');
  const [savingRoleId, setSavingRoleId] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const loadSessions = useCallback(async () => {
    setSessionError('');
    try {
      const data = await apiFetch('/users/me/sessions');
      setSessions(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setSessionError(err?.message || 'Unable to load active sessions.');
    }
  }, []);

  const loadRoles = useCallback(async () => {
    if (!canManage) return;
    setRolesError('');
    try {
      const data = await apiFetch('/security/roles');
      setRoles(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setRolesError(err?.message || 'Unable to load roles.');
    }
  }, [canManage]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const policyData = await apiFetch('/security/policy');
      setPolicy(policyData ?? null);
      setDraft(policyData ?? null);
    } catch (err: any) {
      setError(err?.message || 'Unable to load security settings');
    } finally {
      setLoading(false);
    }
    await Promise.all([
      loadSessions(),
      loadRoles(),
      apiFetch('/users/me/security/activity')
        .then((rows) => setActivity(Array.isArray(rows) ? rows : []))
        .catch(() => setActivity([])),
    ]);
  }, [loadSessions, loadRoles]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSavePolicy() {
    if (!draft) return;
    setPolicyError('');
    setPolicyNotice('');
    setSavingPolicy(true);
    try {
      const saved = await apiFetch('/security/policy', {
        method: 'PATCH',
        body: JSON.stringify({
          passwordMinLength: Number(draft.passwordMinLength),
          passwordRequireUpper: Boolean(draft.passwordRequireUpper),
          passwordRequireNumber: Boolean(draft.passwordRequireNumber),
          passwordRequireSymbol: Boolean(draft.passwordRequireSymbol),
          mfaEnforcement: draft.mfaEnforcement,
          sessionTimeoutMinutes: Number(draft.sessionTimeoutMinutes),
          idleTimeoutMinutes: Number(draft.idleTimeoutMinutes),
          maxConcurrentSessions: Number(draft.maxConcurrentSessions),
          lockoutThreshold: Number(draft.lockoutThreshold),
          lockoutDurationMinutes: Number(draft.lockoutDurationMinutes),
        }),
      });
      setPolicy(saved);
      setDraft(saved);
      setPolicyNotice('Security policy updated for your school.');
    } catch (err: any) {
      setPolicyError(err?.message || 'Unable to save security policy.');
    } finally {
      setSavingPolicy(false);
    }
  }

  async function handleChangePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError('');
    setPasswordNotice('');

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError('Please fill in your current password, new password and confirmation.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new password and confirmation do not match.');
      return;
    }
    const minLength = Number(policy?.passwordMinLength ?? 12);
    const problems: string[] = [];
    if (newPassword.length < minLength) problems.push(`at least ${minLength} characters`);
    if (policy?.passwordRequireUpper !== false && !/[A-Z]/.test(newPassword)) problems.push('an uppercase letter');
    if (policy?.passwordRequireNumber !== false && !/[0-9]/.test(newPassword)) problems.push('a number');
    if (policy?.passwordRequireSymbol !== false && !/[^a-zA-Z0-9]/.test(newPassword)) problems.push('a symbol');
    if (problems.length > 0) {
      setPasswordError(`Your new password must include ${problems.join(', ')}.`);
      return;
    }

    setChangingPassword(true);
    try {
      await apiFetch('/users/me/password/change', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordNotice('Password updated. Other devices were signed out; this device stays signed in.');
      await loadSessions();
    } catch (err: any) {
      setPasswordError(err?.message || 'Unable to change your password. Please try again.');
    } finally {
      setChangingPassword(false);
    }
  }

  async function handleRevokeSession(id: string) {
    if (
      !(await confirmAction({
        title: 'Sign out this device?',
        description: 'It will need to sign in again.',
        confirmLabel: 'Sign out device',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setSessionBusyId(id);
    setSessionError('');
    setSessionNotice('');
    try {
      await apiFetch(`/users/me/sessions/${id}`, { method: 'DELETE' });
      setSessions((current) => current.filter((session) => session.id !== id));
      setSessionNotice('The selected device was signed out.');
    } catch (err: any) {
      setSessionError(err?.message || 'Unable to sign out that device.');
    } finally {
      setSessionBusyId(null);
    }
  }

  async function handleRevokeOthers() {
    if (
      !(await confirmAction({
        title: 'Sign out all other devices?',
        description: 'You will stay signed in on this device.',
        confirmLabel: 'Sign out other devices',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setSessionBusyId('others');
    setSessionError('');
    setSessionNotice('');
    try {
      await apiFetch('/users/me/sessions/revoke-others', { method: 'POST' });
      await loadSessions();
      setSessionNotice('All other devices were signed out.');
    } catch (err: any) {
      setSessionError(err?.message || 'Unable to sign out other devices.');
    } finally {
      setSessionBusyId(null);
    }
  }

  async function toggleRolePermission(role: any, permissionName: string, nextGranted: boolean) {
    setRolesError('');
    setRolesNotice('');
    setSavingRoleId(role.id);
    try {
      const permissionNames = (role.grantable || [])
        .filter((permission: any) =>
          permission.name === permissionName ? nextGranted : permission.granted,
        )
        .map((permission: any) => permission.name);
      const updated = await apiFetch(`/security/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissionNames }),
      });
      setRoles(Array.isArray(updated) ? updated : []);
      setRolesNotice('Role permissions updated for this school.');
    } catch (err: any) {
      setRolesError(err?.message || 'Unable to update role permissions.');
    } finally {
      setSavingRoleId(null);
    }
  }

  if (loading) return <SettingsLoading label="Loading security settings…" />;
  if (error) {
    return <SettingsError title="Unable to load security settings" message={error} onRetry={load} />;
  }

  const otherSessions = sessions.filter((session) => session.id !== currentSessionId);
  const activePolicy = draft || policy;

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        title="Security & Access"
        description="Control password rules, sign-in sessions and monitoring for your school. Changes apply to every account in this school."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SettingsSection
          title="Account Password"
          description="Update the password you use to sign in."
          icon={KeyRound}
        >
          {passwordNotice && <SettingsNotice kind="success" message={passwordNotice} />}
          {passwordError && <SettingsNotice kind="error" message={passwordError} />}
          <form onSubmit={handleChangePassword} className="space-y-3">
            <Input
              label="Current password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              disabled={changingPassword}
            />
            <Input
              label="New password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              disabled={changingPassword}
              helperText={`At least ${policy?.passwordMinLength ?? 12} characters.`}
            />
            <Input
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              disabled={changingPassword}
            />
            <Button
              type="submit"
              size="sm"
              disabled={changingPassword}
              leftIcon={changingPassword ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
            >
              {changingPassword ? 'Updating…' : 'Update password'}
            </Button>
          </form>
        </SettingsSection>

        <SettingsSection
          title="Active Sessions"
          description="Devices currently signed in to your account."
          icon={MonitorSmartphone}
          actions={
            <Button variant="outline" size="xs" onClick={loadSessions} disabled={sessionBusyId !== null}>
              <RefreshCw size={13} />
              Refresh
            </Button>
          }
        >
          {sessionNotice && <SettingsNotice kind="success" message={sessionNotice} />}
          {sessionError && <SettingsNotice kind="error" message={sessionError} />}
          {sessions.length === 0 ? (
            <p className="text-sm text-warm-600">No active sessions were found.</p>
          ) : (
            <div className="space-y-2">
              {sessions.map((session) => {
                const isCurrent = session.id === currentSessionId;
                return (
                  <div
                    key={session.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                      isCurrent ? 'border-forest-200 bg-forest-50/50' : 'border-warm-200 bg-ivory-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 truncate text-xs font-bold text-charcoal-900">
                        {formatDevice(session)}
                        {isCurrent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-forest-700 px-2 py-0.5 text-[9px] font-bold uppercase text-white">
                            <Check size={9} /> This device
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-[11px] text-warm-500">
                        {relativeTime(session.lastSeenAt)}
                        {session.ipAddress ? ` · ${session.ipAddress}` : ''}
                      </p>
                    </div>
                    {!isCurrent && (
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => handleRevokeSession(session.id)}
                        disabled={sessionBusyId !== null}
                        leftIcon={<LogOut size={13} />}
                      >
                        {sessionBusyId === session.id ? 'Signing out…' : 'Sign out'}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {otherSessions.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleRevokeOthers} disabled={sessionBusyId !== null}>
              {sessionBusyId === 'others' ? 'Signing out other devices…' : 'Sign out all other devices'}
            </Button>
          )}
        </SettingsSection>

        <SettingsSection
          title="Recent Security Activity"
          description="Latest sign-ins and security events on your account."
          icon={Activity}
        >
          {activity.length === 0 ? (
            <p className="text-sm text-warm-600">No security activity recorded yet.</p>
          ) : (
            <ol className="space-y-2">
              {activity.slice(0, 8).map((event) => (
                <li key={event.id} className="flex items-start gap-2 rounded-xl border border-warm-200 bg-ivory-50 p-2.5">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-forest-600" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-charcoal-900">
                      {EVENT_LABELS[event.eventType] || String(event.eventType).replace(/_/g, ' ')}
                    </p>
                    <p className="text-[10px] text-warm-500">{relativeTime(event.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </SettingsSection>
      </div>

      <SettingsSection
        title="School Security Policy"
        description={
          canManage
            ? 'Set the minimum protection rules enforced for all accounts in this school.'
            : 'These protection rules are currently applied to your school.'
        }
        icon={ShieldCheck}
        actions={
          canManage && (
            <Button
              size="sm"
              onClick={handleSavePolicy}
              isLoading={savingPolicy}
              leftIcon={<Save size={14} />}
            >
              Save policy
            </Button>
          )
        }
      >
        {policyError && <SettingsNotice kind="error" message={policyError} />}
        {policyNotice && <SettingsNotice kind="success" message={policyNotice} />}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <div className="rounded-xl border border-warm-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-charcoal-900">Password strength</p>
              <Badge variant="default" className="text-[9px]">Required</Badge>
            </div>
            <Input
              label="Minimum length"
              type="number"
              min={8}
              max={128}
              value={activePolicy?.passwordMinLength ?? 12}
              disabled={!canManage}
              onChange={(e) => setDraft({ ...draft, passwordMinLength: Number(e.target.value) })}
            />
            <Toggle
              label="Uppercase letter"
              description="At least one A-Z character."
              checked={activePolicy?.passwordRequireUpper !== false}
              disabled={!canManage}
              onChange={(next) => setDraft({ ...draft, passwordRequireUpper: next })}
            />
            <Toggle
              label="Number"
              description="At least one digit."
              checked={activePolicy?.passwordRequireNumber !== false}
              disabled={!canManage}
              onChange={(next) => setDraft({ ...draft, passwordRequireNumber: next })}
            />
            <Toggle
              label="Symbol"
              description="At least one punctuation or special character."
              checked={activePolicy?.passwordRequireSymbol !== false}
              disabled={!canManage}
              onChange={(next) => setDraft({ ...draft, passwordRequireSymbol: next })}
            />
          </div>

          <div className="rounded-xl border border-warm-200 p-4 space-y-3">
            <p className="text-xs font-bold text-charcoal-900">Sessions & devices</p>
            <Input
              label="Maximum session length (minutes)"
              type="number"
              min={5}
              max={1440}
              value={activePolicy?.sessionTimeoutMinutes ?? 120}
              disabled={!canManage}
              onChange={(e) => setDraft({ ...draft, sessionTimeoutMinutes: Number(e.target.value) })}
            />
            <Input
              label="Idle timeout (minutes)"
              type="number"
              min={1}
              max={720}
              value={activePolicy?.idleTimeoutMinutes ?? 30}
              disabled={!canManage}
              onChange={(e) => setDraft({ ...draft, idleTimeoutMinutes: Number(e.target.value) })}
            />
            <Input
              label="Maximum devices at once"
              type="number"
              min={1}
              max={50}
              value={activePolicy?.maxConcurrentSessions ?? 5}
              disabled={!canManage}
              onChange={(e) => setDraft({ ...draft, maxConcurrentSessions: Number(e.target.value) })}
            />
          </div>

          <div className="rounded-xl border border-warm-200 p-4 space-y-3">
            <p className="text-xs font-bold text-charcoal-900">Protection & two-step verification</p>
            <Select
              label="Two-step verification"
              value={String(activePolicy?.mfaEnforcement || 'OPTIONAL')}
              disabled={!canManage}
              onChange={(e) => setDraft({ ...draft, mfaEnforcement: e.target.value })}
              options={Object.entries(MFA_LABELS).map(([value, label]) => ({ value, label }))}
            />
            <Input
              label="Failed attempts before lockout"
              type="number"
              min={3}
              max={20}
              value={activePolicy?.lockoutThreshold ?? 5}
              disabled={!canManage}
              onChange={(e) => setDraft({ ...draft, lockoutThreshold: Number(e.target.value) })}
            />
            <Input
              label="Lockout duration (minutes)"
              type="number"
              min={1}
              max={1440}
              value={activePolicy?.lockoutDurationMinutes ?? 30}
              disabled={!canManage}
              onChange={(e) => setDraft({ ...draft, lockoutDurationMinutes: Number(e.target.value) })}
            />
            {policy?.updatedAt && (
              <p className="text-[10px] text-warm-500">
                Last updated {new Date(policy.updatedAt).toLocaleString()}
              </p>
            )}
          </div>
        </div>
      </SettingsSection>

      {canManage && (
        <SettingsSection
          title="Roles & Permissions"
          description="Grant specific, high-impact access on top of a role's standard permissions. Changes apply to everyone in this school who holds the role."
          icon={ShieldCheck}
        >
          {rolesError && <SettingsNotice kind="error" message={rolesError} />}
          {rolesNotice && <SettingsNotice kind="success" message={rolesNotice} />}
          {roles.filter((role) => (role.grantable || []).length > 0).length === 0 ? (
            <p className="text-sm text-warm-600">No optional permissions are available to grant right now.</p>
          ) : (
            <div className="space-y-3">
              {roles
                .filter((role) => (role.grantable || []).length > 0)
                .map((role) => (
                  <div key={role.id} className="rounded-xl border border-warm-200 bg-card p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-charcoal-900">{role.name}</p>
                        <p className="mt-0.5 text-[11px] text-warm-500">
                          {role.defaultPermissionCount} standard permissions included by default.
                        </p>
                      </div>
                      {role.isSystem && <Badge variant="default" className="text-[9px]">System role</Badge>}
                    </div>
                    <div className="mt-3 space-y-2">
                      {role.grantable.map((permission: any) => (
                        <Toggle
                          key={permission.name}
                          label={permission.label}
                          description={permission.description}
                          checked={permission.granted}
                          disabled={savingRoleId === role.id}
                          onChange={(next) => toggleRolePermission(role, permission.name, next)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </SettingsSection>
      )}
    </div>
  );
}
