"use client";
import { showFeedback } from '@/components/layout/global-feedback';
import { confirmAction, promptAction } from '@/components/ui/confirm-dialog';

import { Select } from '@/components/ui/input';
import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/auth-context";
import { apiFetch } from "@/lib/api/client";
import {
  User,
  Shield,
  Sliders,
  Bell,
  Activity,
  LogOut,
  Building,
  CheckCircle,
  Lock,
  Globe,
  Smartphone,
  Check,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";

type TabType = "profile" | "security" | "preferences" | "notifications" | "sessions" | "memberships";

const PROFILE_NOTIFICATION_OPTIONS = [
  {
    notificationType: "ANNOUNCEMENT",
    channel: "EMAIL",
    label: "School announcements",
    description: "Announcements sent to your email address.",
  },
  {
    notificationType: "ATTENDANCE",
    channel: "EMAIL",
    label: "Attendance alerts",
    description: "Email alerts for attendance follow-ups.",
  },
  {
    notificationType: "MESSAGE",
    channel: "IN_APP",
    label: "In-app message alerts",
    description: "Show new direct messages in your notification tray.",
  },
] as const;

function formatSessionDevice(session: any): string {
  const agent = String(session?.userAgent || "").trim();
  if (!agent) return "Unknown device";
  if (/edg/i.test(agent)) return "Microsoft Edge";
  if (/chrome/i.test(agent) && !/chromium/i.test(agent)) return "Google Chrome";
  if (/firefox/i.test(agent)) return "Mozilla Firefox";
  if (/safari/i.test(agent) && !/chrome/i.test(agent)) return "Safari";
  return agent.length > 60 ? `${agent.slice(0, 57)}…` : agent;
}

export default function GlobalProfilePage() {
  const { user: authUser } = useAuth();
  const [activeTab, setActiveTab] = useState<TabType>("profile");
  const [profileData, setProfileData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Form states
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [sessions, setSessions] = useState<any[]>([]);
  const [activityLogs, setActivityLogs] = useState<any[]>([]);
  const [memberships, setMemberships] = useState<any[]>([]);

  // Preferences & Notifications states
  const [timezone, setTimezone] = useState("UTC");
  const [language, setLanguage] = useState("English");
  const [notificationPrefs, setNotificationPrefs] = useState<any[]>([]);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [savingNotification, setSavingNotification] = useState<string | null>(null);

  useEffect(() => {
    loadAllData();
  }, []);

  async function loadAllData() {
    setLoading(true);
    setError("");
    try {
      const [me, sess, logs, mems, prefs, notifPrefs] = await Promise.all([
        apiFetch("/users/me"),
        apiFetch("/users/me/sessions"),
        apiFetch("/users/me/security/activity"),
        apiFetch("/users/me/memberships"),
        apiFetch("/users/me/preferences"),
        apiFetch("/users/me/notifications/preferences"),
      ]);
      setProfileData(me);
      setFirstName(me.firstName || "");
      setLastName(me.lastName || "");
      setPhone(me.phone || "");
      setSessions(sess || []);
      setActivityLogs(logs || []);
      setMemberships(mems || []);
      const storedPrefs = Array.isArray(prefs) ? prefs : [];
      setLanguage(String(storedPrefs.find((item: any) => item.key === "language")?.value || "English"));
      setTimezone(String(storedPrefs.find((item: any) => item.key === "timezone")?.value || "UTC"));
      setNotificationPrefs(Array.isArray(notifPrefs) ? notifPrefs : []);
    } catch (err: any) {
      setError(err.message || "Failed to load account data");
    } finally {
      setLoading(false);
    }
  }

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    try {
      const res = await apiFetch("/users/me", {
        method: "PATCH",
        body: JSON.stringify({ firstName, lastName, phone }),
      });
      setProfileData(res);
      setSuccessMsg("Profile information updated successfully.");
    } catch (err: any) {
      setError(err.message || "Failed to update profile");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("Please fill in your current password, new password and confirmation.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }
    if (
      newPassword.length < 12 ||
      !/(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^a-zA-Z0-9])/.test(newPassword)
    ) {
      setError(
        "Your new password must be at least 12 characters and include uppercase, lowercase, a number and a symbol.",
      );
      return;
    }

    try {
      await apiFetch("/users/me/password/change", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMsg("Password changed. Other devices have been signed out.");
      const updatedSessions = await apiFetch("/users/me/sessions").catch(() => null);
      if (Array.isArray(updatedSessions)) setSessions(updatedSessions);
    } catch (err: any) {
      setError(err.message || "Failed to change password");
    }
  };

  const handleRevokeSession = async (id: string) => {
    if (
      !(await confirmAction({
        title: "Revoke this session?",
        description: "This device will need to sign in again.",
        confirmLabel: "Revoke session",
        variant: "danger",
      }))
    )
      return;
    try {
      await apiFetch(`/users/me/sessions/${id}`, { method: "DELETE" });
      setSessions(sessions.filter((s) => s.id !== id));
      setSuccessMsg("Session revoked successfully.");
    } catch (err: any) {
      setError(err.message || "Failed to revoke session");
    }
  };

  const handleRevokeOthers = async () => {
    if (
      !(await confirmAction({
        title: "Revoke all other active sessions?",
        description: "You will stay signed in on this device.",
        confirmLabel: "Revoke other sessions",
        variant: "danger",
      }))
    )
      return;
    try {
      await apiFetch("/users/me/sessions/revoke-others", { method: "POST" });
      const current = sessions.find((s) => s.id === authUser?.sessionId);
      setSessions(current ? [current] : []);
      setSuccessMsg("Other sessions revoked successfully.");
    } catch (err: any) {
      setError(err.message || "Failed to revoke other sessions");
    }
  };

  const handleSavePreferences = async () => {
    setError("");
    setSuccessMsg("");
    setSavingPreferences(true);
    try {
      await Promise.all([
        apiFetch("/users/me/preferences", {
          method: "PATCH",
          body: JSON.stringify({ key: "language", value: language }),
        }),
        apiFetch("/users/me/preferences", {
          method: "PATCH",
          body: JSON.stringify({ key: "timezone", value: timezone }),
        }),
      ]);
      setSuccessMsg("Your preferences were saved.");
    } catch (err: any) {
      setError(err.message || "Unable to save your preferences.");
    } finally {
      setSavingPreferences(false);
    }
  };

  const isNotificationEnabled = (option: typeof PROFILE_NOTIFICATION_OPTIONS[number]) => {
    const existing = notificationPrefs.find(
      (item: any) => item.notificationType === option.notificationType && item.channel === option.channel,
    );
    return existing ? existing.isEnabled !== false : true;
  };

  const handleToggleNotification = async (option: typeof PROFILE_NOTIFICATION_OPTIONS[number]) => {
    const key = `${option.notificationType}:${option.channel}`;
    const nextValue = !isNotificationEnabled(option);
    const previous = notificationPrefs;
    setError("");
    setSuccessMsg("");
    setSavingNotification(key);
    setNotificationPrefs((items) => {
      const exists = items.some(
        (item: any) => item.notificationType === option.notificationType && item.channel === option.channel,
      );
      return exists
        ? items.map((item: any) =>
            item.notificationType === option.notificationType && item.channel === option.channel
              ? { ...item, isEnabled: nextValue }
              : item,
          )
        : [...items, { notificationType: option.notificationType, channel: option.channel, isEnabled: nextValue }];
    });
    try {
      await apiFetch("/users/me/notifications/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          notificationType: option.notificationType,
          channel: option.channel,
          isEnabled: nextValue,
        }),
      });
      setSuccessMsg("Your notification preference was updated.");
    } catch (err: any) {
      setNotificationPrefs(previous);
      setError(err.message || "Unable to update your notification preference.");
    } finally {
      setSavingNotification(null);
    }
  };

  const handleRequestDeactivation = async () => {
    const reason = await promptAction({
      title: "Request account deactivation",
      description: "Provide a reason for account deactivation. An administrator will review the request.",
      label: "Reason",
      placeholder: "Reason for deactivation",
      required: true,
      minLength: 3,
      confirmLabel: "Submit request",
    });
    if (reason === null) return;
    try {
      await apiFetch("/users/me/deactivation-request", {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      showFeedback('SUCCESS', 'Deactivation request submitted successfully to administrator.');
    } catch (err: any) {
      setError(err.message || "Failed to submit request");
    }
  };

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center bg-card rounded-3xl border border-warm-100 shadow-xs">
        <RefreshCw size={32} className="animate-spin text-forest-700 mb-4" />
        <p className="text-warm-500 font-bold uppercase tracking-wide text-xs">Loading account settings…</p>
      </div>
    );
  }

  const initials = profileData
    ? `${profileData.firstName?.[0] || ""}${profileData.lastName?.[0] || ""}`.toUpperCase()
    : "U";

  // Authoritative calculation of profile completion percentage
  const completionFields = [profileData?.firstName, profileData?.lastName, profileData?.phone, profileData?.emailVerified];
  const completedCount = completionFields.filter(Boolean).length;
  const completionPercentage = Math.round((completedCount / completionFields.length) * 100);

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      {/* Header Profile Hero Card */}
      <div className="bg-card border border-warm-200 rounded-xl p-6 md:p-8 shadow-xs flex flex-col sm:flex-row items-center gap-6">
        <div className="w-24 h-24 rounded-2xl bg-forest-700 text-white flex items-center justify-center font-semibold text-3xl shadow-xs shadow-sage-200 shrink-0">
          {initials}
        </div>
        <div className="flex-1 text-center sm:text-left">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
              {profileData?.firstName} {profileData?.lastName}
            </h1>
            <span className="inline-flex mx-auto sm:mx-0 items-center px-2.5 py-0.5 rounded-full bg-success-100 text-success-800 text-[11px] font-bold uppercase tracking-wider">
              {profileData?.accountState || "ACTIVE"}
            </span>
          </div>
          <p className="text-sm font-medium text-warm-500 mt-1">{profileData?.email}</p>
          <div className="mt-4 flex flex-wrap gap-4 items-center justify-center sm:justify-start text-xs font-bold text-warm-400 uppercase tracking-wider">
            <div>Verification: <span className="text-charcoal-900">{profileData?.emailVerified ? "Verified" : "Pending"}</span></div>
            <div className="hidden sm:block text-warm-200">|</div>
            <div>Completion: <span className="text-forest-700 font-semibold">{completionPercentage}%</span></div>
          </div>
        </div>
      </div>

      {/* Status Messages */}
      {error && (
        <div className="p-4 bg-danger-50 border border-danger-100 text-danger-700 rounded-xl font-semibold text-sm flex items-center gap-2">
          <AlertTriangle size={18} /> {error}
        </div>
      )}
      {successMsg && (
        <div className="p-4 bg-success-50 border border-success-100 text-success-700 rounded-xl font-semibold text-sm flex items-center gap-2">
          <CheckCircle size={18} /> {successMsg}
        </div>
      )}

      {/* Main Settings Navigation Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        {/* Navigation Sidebar Tabs */}
        <aside className="space-y-1">
          <TabButton id="profile" label="Personal Profile" icon={User} current={activeTab} set={setActiveTab} />
          <TabButton id="security" label="Security & Password" icon={Shield} current={activeTab} set={setActiveTab} />
          <TabButton id="preferences" label="Account Preferences" icon={Sliders} current={activeTab} set={setActiveTab} />
          <TabButton id="notifications" label="Notifications" icon={Bell} current={activeTab} set={setActiveTab} />
          <TabButton id="sessions" label="Active Sessions" icon={Activity} current={activeTab} set={setActiveTab} />
          <TabButton id="memberships" label="School Memberships" icon={Building} current={activeTab} set={setActiveTab} />

          <div className="pt-6 border-t border-warm-200 mt-6">
            <button
              onClick={handleRequestDeactivation}
              className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-bold text-danger-600 hover:bg-danger-50 transition-all text-left uppercase tracking-wider"
            >
              Request Deactivation
            </button>
          </div>
        </aside>

        {/* Workspace Active Area Container */}
        <div className="lg:col-span-3 bg-card border border-warm-200 rounded-xl p-6 md:p-8 shadow-xs">
          {activeTab === "profile" && (
            <form onSubmit={handleUpdateProfile} className="space-y-6">
              <div>
                <h3 className="text-lg font-bold text-charcoal-900">Personal Information</h3>
                <p className="text-xs text-warm-500 font-medium">Update your personal information.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-warm-700 uppercase tracking-wider mb-2">First Name</label>
                  <input
                    type="text"
                    className="w-full border border-warm-200 rounded-xl px-4 py-2.5 font-semibold text-sm focus:ring-2 focus:ring-forest-700 focus:border-transparent transition-all"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-warm-700 uppercase tracking-wider mb-2">Last Name</label>
                  <input
                    type="text"
                    className="w-full border border-warm-200 rounded-xl px-4 py-2.5 font-semibold text-sm focus:ring-2 focus:ring-forest-700 focus:border-transparent transition-all"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-warm-700 uppercase tracking-wider mb-2">Phone Number</label>
                <input
                  type="text"
                  className="w-full border border-warm-200 rounded-xl px-4 py-2.5 font-semibold text-sm focus:ring-2 focus:ring-forest-700 focus:border-transparent transition-all"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +233 20 000 0000"
                />
              </div>

              <div>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-forest-700 hover:bg-forest-800 text-white font-bold text-sm rounded-xl shadow-lg shadow-sage-100 transition-all"
                >
                  Save Changes
                </button>
              </div>
            </form>
          )}

          {activeTab === "security" && (
            <div className="space-y-8">
              <form onSubmit={handleChangePassword} className="space-y-6">
                <div>
                  <h3 className="text-lg font-bold text-charcoal-900">Change Account Password</h3>
                  <p className="text-xs text-warm-500 font-medium">Use at least 12 characters with uppercase, lowercase, a number and a symbol.</p>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-warm-700 uppercase tracking-wider mb-2">Current Password</label>
                    <input
                      type="password"
                      className="w-full border border-warm-200 rounded-xl px-4 py-2.5 font-semibold text-sm focus:ring-2 focus:ring-forest-700 focus:border-transparent transition-all"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-warm-700 uppercase tracking-wider mb-2">New Password</label>
                    <input
                      type="password"
                      className="w-full border border-warm-200 rounded-xl px-4 py-2.5 font-semibold text-sm focus:ring-2 focus:ring-forest-700 focus:border-transparent transition-all"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-warm-700 uppercase tracking-wider mb-2">Confirm New Password</label>
                    <input
                      type="password"
                      className="w-full border border-warm-200 rounded-xl px-4 py-2.5 font-semibold text-sm focus:ring-2 focus:ring-forest-700 focus:border-transparent transition-all"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div>
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-forest-700 hover:bg-forest-800 text-white font-bold text-sm rounded-xl shadow-lg shadow-sage-100 transition-all"
                  >
                    Update Password
                  </button>
                </div>
              </form>

              <div className="pt-6 border-t border-warm-100">
                <h4 className="text-sm font-bold text-charcoal-900 mb-4 uppercase tracking-wider">Recent Security Activity</h4>
                <div className="space-y-3">
                  {activityLogs.length === 0 ? (
                    <p className="text-xs text-warm-400">No recent security events registered.</p>
                  ) : (
                    activityLogs.map((log) => (
                      <div key={log.id} className="flex justify-between items-center text-xs p-3 bg-ivory-50 rounded-xl border border-warm-100">
                        <div>
                          <p className="font-bold text-charcoal-900 uppercase">{log.eventType}</p>
                          <p className="text-warm-500 font-medium">IP: {log.ipAddress || "Unknown"}</p>
                        </div>
                        <span className="text-warm-400 font-semibold">{new Date(log.createdAt).toLocaleString()}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "preferences" && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-bold text-charcoal-900">Regional Preferences</h3>
                <p className="text-xs text-warm-500 font-medium">Choose the language and timezone used for your account.</p>
              </div>

              <div className="space-y-4">
                <Select
                  label="Preferred Language"
                  value={language}
                  placeholder="Select language"
                  options={[{ value: "English", label: "English" }, { value: "Français", label: "Français" }, { value: "Español", label: "Español" }]}
                  onChange={(e) => setLanguage(e.target.value)}
                />

                <Select
                  label="Timezone"
                  value={timezone}
                  placeholder="Select timezone"
                  options={[{ value: "UTC", label: "UTC" }, { value: "GMT", label: "GMT" }, { value: "America/New_York", label: "America/New_York" }, { value: "Europe/London", label: "Europe/London" }, { value: "Africa/Accra", label: "Africa/Accra" }]}
                  onChange={(e) => setTimezone(e.target.value)}
                />
              </div>

              <div>
                <button
                  type="button"
                  onClick={handleSavePreferences}
                  disabled={savingPreferences}
                  className="px-6 py-2.5 bg-forest-700 hover:bg-forest-800 text-white font-bold text-sm rounded-xl shadow-lg shadow-sage-100 transition-all disabled:opacity-50"
                >
                  {savingPreferences ? "Saving…" : "Save Preferences"}
                </button>
              </div>
            </div>
          )}

          {activeTab === "notifications" && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-bold text-charcoal-900">Notification Preferences</h3>
                <p className="text-xs text-warm-500 font-medium">
                  Choose which updates you want to receive. Changes are saved straight away.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex justify-between items-center gap-4 p-4 bg-ivory-50 rounded-xl border border-warm-100">
                  <div>
                    <p className="text-sm font-bold text-charcoal-800">Security alerts</p>
                    <p className="text-xs text-warm-500 mt-0.5">Important sign-in and password alerts. Always on.</p>
                  </div>
                  <input type="checkbox" checked disabled aria-label="Security alerts" className="h-4 w-4" />
                </div>
                {PROFILE_NOTIFICATION_OPTIONS.map((option) => {
                  const key = `${option.notificationType}:${option.channel}`;
                  const enabled = isNotificationEnabled(option);
                  return (
                    <div key={key} className="flex justify-between items-center gap-4 p-4 bg-ivory-50 rounded-xl border border-warm-100">
                      <div>
                        <p className="text-sm font-bold text-charcoal-800">{option.label}</p>
                        <p className="text-xs text-warm-500 mt-0.5">{option.description}</p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={enabled}
                          disabled={savingNotification !== null}
                          aria-label={option.label}
                          onChange={() => handleToggleNotification(option)}
                        />
                        <div className="w-9 h-5 bg-warm-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-card after:border-warm-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-forest-700"></div>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "sessions" && (
            <div className="space-y-6">
              <div className="flex justify-between items-start gap-4">
                <div>
                  <h3 className="text-lg font-bold text-charcoal-900">Active Sessions</h3>
                  <p className="text-xs text-warm-500 font-medium">Review the devices signed in to your account and sign out any you do not recognise.</p>
                </div>
                {sessions.length > 1 && (
                  <button
                    onClick={handleRevokeOthers}
                    className="px-3 py-1.5 bg-danger-50 hover:bg-danger-100 text-danger-600 text-xs font-bold uppercase tracking-wider rounded-lg transition-all"
                  >
                    Sign out other devices
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {sessions.map((sess) => (
                  <div key={sess.id} className="p-4 bg-ivory-50 rounded-xl border border-warm-200 flex justify-between items-center gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-charcoal-900 truncate">
                          {formatSessionDevice(sess)}
                        </p>
                        {sess.id === authUser?.sessionId && (
                          <span className="px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide bg-sage-100 text-forest-800 rounded">
                            Current
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-warm-500 font-semibold mt-1">IP Address: {sess.ipAddress || "Unknown"}</p>
                      <p className="text-[11px] text-warm-400 font-medium uppercase tracking-tight mt-0.5">
                        Last Active: {new Date(sess.lastSeenAt).toLocaleString()}
                      </p>
                    </div>
                    {sess.id !== authUser?.sessionId && (
                      <button
                        onClick={() => handleRevokeSession(sess.id)}
                        className="p-2 hover:bg-danger-50 text-danger-500 rounded-lg transition-colors"
                        title="Revoke Session"
                      >
                        <LogOut size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "memberships" && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-bold text-charcoal-900">School Memberships</h3>
                <p className="text-xs text-warm-500 font-medium">Schools linked to your account.</p>
              </div>

              <div className="space-y-3">
                {memberships.length === 0 ? (
                  <p className="text-xs text-warm-400">No school memberships are linked to your account.</p>
                ) : (
                  memberships.map((m) => (
                    <div key={m.id} className="p-4 bg-ivory-50 rounded-xl border border-warm-100 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-bold text-charcoal-900">{m.school?.name}</p>
                        <p className="text-xs text-warm-500 font-medium">Code: {m.school?.code}</p>
                      </div>
                      <span className="text-xs font-semibold uppercase tracking-wide text-forest-700 bg-sage-50 px-2.5 py-1 rounded-full">
                        {m.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface TabButtonProps {
  id: TabType;
  label: string;
  icon: any;
  current: TabType;
  set: (id: TabType) => void;
}

function TabButton({ id, label, icon: Icon, current, set }: TabButtonProps) {
  const isSelected = current === id;
  return (
    <button
      onClick={() => set(id)}
      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all text-left ${
        isSelected
          ? "bg-forest-700 text-white shadow-lg shadow-sage-100 scale-[1.01]"
          : "text-warm-600 hover:bg-warm-100 text-warm-700"
      }`}
    >
      <Icon size={18} className={isSelected ? "text-white" : "text-warm-400"} />
      <span>{label}</span>
    </button>
  );
}

