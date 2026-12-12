'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { EmptyState } from '@/components/ui/empty-state';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  User,
  Briefcase,
  FileText,
  Mail,
  Phone,
  Building,
  ShieldCheck,
  ChevronLeft,
  Loader2,
  AlertCircle,
  CheckCircle,
  GraduationCap,
  CalendarClock,
  Plus,
  ExternalLink,
  PencilLine,
  ClipboardCheck,
  Camera,
  Upload,
} from 'lucide-react';
import Link from 'next/link';

type TabId = 'employment' | 'qualifications' | 'documents' | 'attendance' | 'leave';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'employment', label: 'Employment' },
  { id: 'qualifications', label: 'Qualifications' },
  { id: 'documents', label: 'Documents' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'leave', label: 'Leave History' },
];

function formatDate(value: unknown) {
  if (!value) return '—';
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

function formatTime(value: unknown) {
  if (!value) return '—';
  const date = new Date(value as string);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function resizeImageToDataUrl(file: File, maxDimension = 600): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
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
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        } else {
          resolve(String(e.target?.result));
        }
      };
      img.onerror = () => resolve(String(e.target?.result));
      img.src = String(e.target?.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function StaffProfilePage() {
  const { staffId } = useParams<{ staffId: string }>();
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) => ['HR_OFFICER', 'SCHOOL_ADMIN', 'PRINCIPAL', 'ADMIN'].includes(role));
  const canAssignDuties = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'HR', 'HR_OFFICER', 'ACADEMIC_COORDINATOR'].includes(role),
  );

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<TabId>('employment');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [dutyCatalog, setDutyCatalog] = useState<any[]>([]);
  const [teacherDuties, setTeacherDuties] = useState<string[]>([]);
  const [savingDuties, setSavingDuties] = useState(false);
  const [workSummary, setWorkSummary] = useState<any>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const profile = await apiFetch(`/hr/staff/${staffId}/profile`);
      setData(profile);
    } catch (err: any) {
      setData(null);
      setError(err?.message || 'Could not load this staff record.');
    } finally {
      setLoading(false);
    }
  }, [staffId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const teacherId = data?.entityType === 'TEACHER' ? data?.profile?.id : null;

  useEffect(() => {
    if (!teacherId || !canAssignDuties) return;
    apiFetch(`/teachers/${teacherId}/duties`)
      .then((result: any) => {
        setDutyCatalog(Array.isArray(result?.available) ? result.available : []);
        setTeacherDuties((result?.duties || []).map((item: any) => item.duty));
      })
      .catch(() => {
        setDutyCatalog([]);
      });
    apiFetch(`/teachers/${teacherId}/work-summary`)
      .then(setWorkSummary)
      .catch(() => setWorkSummary(null));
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
    } catch (err: any) {
      setTeacherDuties(previous);
      showFeedback('ERROR', err?.message || 'Could not save duties.');
    } finally {
      setSavingDuties(false);
    }
  }

  async function handleDirectPhotoUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showFeedback('WARNING', 'Please select a valid image file (JPG, PNG, WEBP).');
      return;
    }
    setUploadingPhoto(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file, 600);
      const endpoint = data?.entityType === 'TEACHER' ? `/teachers/${data.profile.id}` : `/staff/${data.profile.id}`;
      await apiFetch(endpoint, {
        method: 'PATCH',
        body: JSON.stringify({ photoUrl: dataUrl }),
      });
      showFeedback('SUCCESS', 'Profile photo updated successfully.');
      loadProfile();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not update profile photo.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 p-16 text-sm font-medium text-warm-500">
        <Loader2 className="h-5 w-5 animate-spin text-forest-700" /> Loading staff record…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-5 p-4 sm:p-6 lg:p-8">
        <Link href="/dashboard/hr/staff" className="inline-flex items-center gap-2 text-sm font-semibold text-forest-700">
          <ChevronLeft size={16} /> Back to staff directory
        </Link>
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} /> {error || 'Staff record not found.'}
          </span>
          <Button variant="outline" size="sm" onClick={loadProfile}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const profile = data.profile;
  const summary = data.summary ?? {};
  const displayName = `${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`.trim();

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <Link
          href="/dashboard/hr/staff"
          aria-label="Back to staff directory"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-warm-200 bg-card text-warm-400 shadow-sm transition-all hover:text-forest-700"
        >
          <ChevronLeft size={20} />
        </Link>
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight text-charcoal-900 sm:text-3xl">
            <span className="truncate">{displayName || 'Staff record'}</span>
            <span className="rounded-full bg-sage-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-forest-700">
              {data.entityType === 'TEACHER' ? 'Teacher' : 'Staff'}
            </span>
            <span
              className={`rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                profile?.status === 'ACTIVE' ? 'bg-success-50 text-success-700' : 'bg-warm-100 text-warm-600'
              }`}
            >
              {String(profile?.status ?? 'UNKNOWN').replace(/_/g, ' ')}
            </span>
          </h1>
          <p className="mt-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-warm-500">
            <Briefcase size={14} className="text-warm-400" />
            {profile?.position?.name || profile?.designation || profile?.specialization || 'Unassigned position'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <section className="rounded-xl border border-warm-200 bg-card p-5 shadow-sm sm:p-6">
            <div className="group relative mb-6 flex h-24 w-24 items-center justify-center overflow-hidden rounded-3xl border-4 border-white bg-ivory-50 text-warm-200 shadow-sm">
              {profile?.photoUrl ? (
                <img src={profile.photoUrl} alt={displayName || 'Staff photo'} className="h-full w-full object-cover" />
              ) : (
                <User size={56} />
              )}
              {canManage && (
                <label
                  title="Upload profile photo"
                  className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center bg-charcoal-900/60 text-white opacity-0 transition-opacity group-hover:opacity-100"
                >
                  {uploadingPhoto ? (
                    <Loader2 size={22} className="animate-spin" />
                  ) : (
                    <>
                      <Camera size={22} />
                      <span className="mt-1 text-[9px] font-bold uppercase tracking-wider">Upload</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingPhoto}
                    className="sr-only"
                    onChange={handleDirectPhotoUpload}
                  />
                </label>
              )}
            </div>
            {data.completion && (
              <div className="mb-5">
                <div className="mb-1 flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">Profile completion</p>
                  <p className="text-[11px] font-bold text-forest-700">{data.completion.percent}%</p>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-forest-700" style={{ width: `${data.completion.percent}%` }} />
                </div>
                {!data.completion.complete && data.completion.missingFields?.length > 0 && (
                  <p className="mt-2 text-[11px] font-medium text-warm-500">
                    Missing: {data.completion.missingFields.join(', ')}
                  </p>
                )}
              </div>
            )}
            <div className="space-y-5">
              <ContactItem icon={<Mail size={16} />} label="Email address" value={profile?.email || profile?.user?.email || 'Not on file'} />
              <ContactItem icon={<Phone size={16} />} label="Phone number" value={profile?.phone || profile?.user?.phone || 'Not on file'} />
              <ContactItem icon={<Building size={16} />} label="Department" value={profile?.department?.name || 'Unassigned'} />
              <ContactItem icon={<ShieldCheck size={16} />} label="Staff number" value={profile?.employeeId || 'Not assigned'} />
            </div>
          </section>

          <section className="rounded-xl bg-charcoal-900 p-5 text-white shadow-sm sm:p-6">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide">Workforce pulse</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/5 bg-white/5 p-3">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-warm-400">Attendance</p>
                <p className="text-lg font-semibold">
                  {summary.attendanceRate == null ? '—' : `${summary.attendanceRate}%`}
                </p>
                <p className="text-[10px] text-warm-400">
                  {summary.attendanceRecords
                    ? `${summary.attendanceRecords} recent record${summary.attendanceRecords === 1 ? '' : 's'}`
                    : 'No attendance recorded'}
                </p>
              </div>
              <div className="rounded-2xl border border-white/5 bg-white/5 p-3">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-warm-400">Leave used</p>
                <p className="text-lg font-semibold">
                  {data.leaveBalances?.length ? `${summary.usedDays ?? 0}/${summary.entitledDays ?? 0}` : '—'}
                </p>
                <p className="text-[10px] text-warm-400">
                  {data.leaveBalances?.length
                    ? `${summary.pendingLeaveRequests ?? 0} pending request${(summary.pendingLeaveRequests ?? 0) === 1 ? '' : 's'}`
                    : 'No leave balances set up'}
                </p>
              </div>
            </div>
          </section>

          {data.entityType === 'TEACHER' && canAssignDuties && (
            <section className="rounded-xl border border-warm-200 bg-card p-5 shadow-sm sm:p-6">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-charcoal-900">
                  Work score
                </h2>
                {workSummary && (
                  <span className="rounded-full bg-forest-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-forest-800">
                    {String(workSummary.band).replace(/_/g, ' ')}
                  </span>
                )}
              </div>
              {workSummary ? (
                <>
                  <p className="text-3xl font-bold text-charcoal-900">
                    {workSummary.score === null ? '—' : workSummary.score}
                    <span className="ml-1 text-xs font-semibold uppercase tracking-wide text-warm-400">
                      / 100
                    </span>
                  </p>
                  <div className="mt-4 space-y-2.5">
                    {(workSummary.components || []).map((component: any) => (
                      <div key={component.key}>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-charcoal-900">{component.label}</span>
                          <span className="font-bold text-warm-500">
                            {component.value === null ? '—' : `${component.value}%`}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-warm-100">
                          <div
                            className="h-full rounded-full bg-forest-600"
                            style={{ width: `${component.value ?? 0}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-xs text-warm-500">
                  Activity will appear here once attendance, tasks or reviews are recorded.
                </p>
              )}
            </section>
          )}
        </div>

        <div className="lg:col-span-2">
          <div className="rounded-xl border border-warm-200 bg-card p-4 shadow-sm sm:p-6">
            <div
              role="tablist"
              aria-label="Staff record sections"
              className="mb-6 flex gap-6 overflow-x-auto border-b border-warm-100 pb-3"
            >
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`whitespace-nowrap border-b-2 pb-2 text-[11px] font-semibold uppercase tracking-wide transition-all ${
                    activeTab === tab.id
                      ? 'border-forest-700 text-forest-700'
                      : 'border-transparent text-warm-400 hover:text-warm-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === 'employment' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-warm-500">
                    Employment details
                  </h3>
                  {canManage && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setEditOpen(true)}
                      leftIcon={<PencilLine size={14} />}
                    >
                      Edit details
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-6 rounded-xl border border-warm-100 bg-ivory-50 p-5 sm:grid-cols-2 sm:p-6">
                  <ProfileField label="Employee ID" value={profile?.employeeId || 'Not assigned'} />
                  <ProfileField label="Employment status" value={String(profile?.status ?? '—').replace(/_/g, ' ')} />
                  <ProfileField label="Department" value={profile?.department?.name || 'Unassigned'} />
                  <ProfileField label="Position" value={profile?.position?.name || 'Unassigned'} />
                  <ProfileField
                    label={data.entityType === 'TEACHER' ? 'Specialisation' : 'Designation'}
                    value={
                      (data.entityType === 'TEACHER'
                        ? profile?.specialization
                        : profile?.designation) || '—'
                    }
                  />
                  <ProfileField label="Record created" value={formatDate(profile?.createdAt)} />
                  <ProfileField label="Employment type" value={profile?.employmentType ? String(profile.employmentType).replace(/_/g, ' ') : '—'} />
                  <ProfileField label="Commencement date" value={formatDate(profile?.commencementDate)} />
                  <ProfileField label="Staff email" value={profile?.email || 'Not on file'} />
                  <ProfileField label="Staff phone" value={profile?.phone || 'Not on file'} />
                  <ProfileField label="Account email" value={profile?.user?.email || 'No login account'} />
                  <ProfileField
                    label="Account status"
                    value={
                      data.accountStatus === 'ACTIVE'
                        ? 'Active'
                        : data.accountStatus === 'SUSPENDED'
                          ? 'Suspended'
                          : 'No login account'
                    }
                  />
                </div>
                {data.entityType === 'TEACHER' && canAssignDuties && (
                  <div className="rounded-2xl border border-warm-200 bg-card p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
                          <ClipboardCheck size={16} className="text-forest-700" /> Daily duties
                        </h3>
                        <p className="mt-1 text-xs text-warm-500">
                          Let this teacher handle extra school work such as attendance, results or
                          the library. Duties add shortcuts to their account; their base teacher
                          role stays the same.
                        </p>
                      </div>
                      {savingDuties && (
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-warm-400">
                          <Loader2 size={12} className="animate-spin" /> Saving
                        </span>
                      )}
                    </div>

                    {dutyCatalog.length === 0 ? (
                      <p className="mt-4 rounded-xl bg-ivory-50 px-3 py-3 text-xs font-medium text-warm-500">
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
                              disabled={!canAssignDuties || savingDuties}
                              className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                                active
                                  ? 'border-forest-200 bg-forest-50/70'
                                  : 'border-warm-100 bg-ivory-50 hover:border-warm-200'
                              } ${!canAssignDuties ? 'cursor-default opacity-70' : ''}`}
                            >
                              <span
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                  active
                                    ? 'border-forest-600 bg-forest-600 text-white'
                                    : 'border-warm-300 bg-card'
                                }`}
                              >
                                {active && <CheckCircle size={12} />}
                              </span>
                              <span className="min-w-0">
                                <span className="block text-sm font-semibold text-charcoal-900">
                                  {definition.label}
                                </span>
                                <span className="block text-[11px] leading-snug text-warm-500">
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
            )}

            {activeTab === 'qualifications' && (
              <div className="space-y-3">
                {data.qualifications?.length ? (
                  data.qualifications.map((qualification: any) => (
                    <div
                      key={qualification.id}
                      className="flex items-start justify-between gap-4 rounded-2xl border border-warm-100 bg-card p-4"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="rounded-xl bg-ivory-50 p-2.5 text-warm-400">
                          <GraduationCap size={18} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-charcoal-900">
                            {qualification.qualification}
                          </p>
                          <p className="text-[11px] font-bold uppercase tracking-tight text-warm-400">
                            {qualification.institution} • {qualification.fieldOfStudy}
                          </p>
                          <p className="mt-1 text-[11px] text-warm-500">
                            {formatDate(qualification.startDate)} – {formatDate(qualification.completionDate)}
                            {qualification.grade ? ` • Grade ${qualification.grade}` : ''}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-lg px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          qualification.verificationStatus === 'VERIFIED'
                            ? 'bg-success-50 text-success-700'
                            : 'bg-warning-50 text-warning-700'
                        }`}
                      >
                        {qualification.verificationStatus}
                      </span>
                    </div>
                  ))
                ) : (
                  <EmptyState
                    icon={<GraduationCap className="h-7 w-7" />}
                    title="No qualifications recorded"
                    description="Academic and professional qualifications added to this staff record will appear here."
                  />
                )}
              </div>
            )}

            {activeTab === 'documents' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-warm-500">
                    {data.documents?.length ?? 0} document{data.documents?.length === 1 ? '' : 's'}
                  </p>
                  {canManage && (
                    <Button variant="outline" size="sm" onClick={() => setUploadOpen(true)} leftIcon={<Plus size={14} />}>
                      Add document
                    </Button>
                  )}
                </div>
                {data.documents?.length ? (
                  data.documents.map((document: any) => (
                    <div
                      key={document.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warm-100 bg-card p-4"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="rounded-xl bg-ivory-50 p-2.5 text-warm-400">
                          <FileText size={18} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-charcoal-900">{document.title}</p>
                          <p className="text-[11px] font-bold uppercase tracking-tight text-warm-400">
                            {document.documentType} • {formatDate(document.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            document.verificationStatus === 'VERIFIED'
                              ? 'bg-success-50 text-success-700'
                              : 'bg-warning-50 text-warning-700'
                          }`}
                        >
                          {document.verificationStatus}
                        </span>
                        <a
                          href={document.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-warm-200 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-forest-700 hover:bg-ivory-50"
                        >
                          Open <ExternalLink size={12} />
                        </a>
                      </div>
                    </div>
                  ))
                ) : (
                  <EmptyState
                    icon={<FileText className="h-7 w-7" />}
                    title="No documents uploaded"
                    description="Add contracts, certificates and other staff documents."
                  />
                )}
              </div>
            )}

            {activeTab === 'attendance' && (
              <div>
                {data.attendance?.length ? (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-warm-100 text-[10px] font-semibold uppercase tracking-wide text-warm-400">
                          <th className="pb-3">Date</th>
                          <th className="pb-3">Status</th>
                          <th className="pb-3">Check-in</th>
                          <th className="pb-3">Check-out</th>
                          <th className="pb-3">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-warm-100 font-medium text-warm-700">
                        {data.attendance.map((record: any) => (
                          <tr key={record.id}>
                            <td className="py-3 font-semibold text-charcoal-900">{formatDate(record.date)}</td>
                            <td className="py-3">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                  ['PRESENT', 'REMOTE', 'LATE', 'HALF_DAY'].includes(String(record.status))
                                    ? 'bg-success-50 text-success-700'
                                    : 'bg-danger-50 text-danger-700'
                                }`}
                              >
                                {String(record.status).replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="py-3">{formatTime(record.checkIn)}</td>
                            <td className="py-3">{formatTime(record.checkOut)}</td>
                            <td className="py-3 text-warm-500">{record.notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState
                    icon={<CalendarClock className="h-7 w-7" />}
                    title="No attendance records"
                    description="Attendance recorded by HR for this staff member will appear here."
                  />
                )}
              </div>
            )}

            {activeTab === 'leave' && (
              <div className="space-y-6">
                <div>
                  <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-warm-500">
                    Leave balances
                  </h3>
                  {data.leaveBalances?.length ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {data.leaveBalances.map((balance: any) => (
                        <div key={balance.id} className="rounded-2xl border border-warm-100 bg-ivory-50/60 p-4">
                          <p className="text-xs font-semibold text-charcoal-900">
                            {balance.leaveType?.name ?? 'Leave'}
                          </p>
                          <p className="mt-1 text-[11px] font-bold uppercase tracking-tight text-warm-400">
                            Period {balance.period}
                          </p>
                          <p className="mt-2 text-sm font-semibold text-charcoal-900">
                            {Number(balance.usedDays ?? 0)} used of {Number(balance.entitledDays ?? 0)} days
                          </p>
                          <p className="text-[11px] text-warm-500">
                            {Math.max(
                              Number(balance.entitledDays ?? 0) -
                                Number(balance.usedDays ?? 0) -
                                Number(balance.pendingDays ?? 0),
                              0,
                            )}{' '}
                            remaining
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-dashed border-warm-200 p-4 text-center text-xs font-semibold uppercase tracking-wide text-warm-400">
                      No leave balances set up
                    </p>
                  )}
                </div>

                <div>
                  <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-warm-500">
                    Leave requests
                  </h3>
                  {data.leaveRequests?.length ? (
                    <div className="space-y-3">
                      {data.leaveRequests.map((request: any) => (
                        <div
                          key={request.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warm-100 bg-card p-4"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-charcoal-900">
                              {request.leaveType?.name ?? 'Leave'}
                            </p>
                            <p className="text-[11px] font-bold uppercase tracking-tight text-warm-400">
                              {formatDate(request.startDate)} – {formatDate(request.endDate)} •{' '}
                              {Number(request.totalDays)} day{Number(request.totalDays) === 1 ? '' : 's'}
                            </p>
                            <p className="mt-1 line-clamp-2 text-[11px] text-warm-500">{request.reason}</p>
                          </div>
                          <span
                            className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              request.status === 'APPROVED'
                                ? 'bg-success-50 text-success-700'
                                : request.status === 'REJECTED'
                                  ? 'bg-danger-50 text-danger-700'
                                  : 'bg-warning-50 text-warning-700'
                            }`}
                          >
                            {String(request.status).replace(/_/g, ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-dashed border-warm-200 p-4 text-center text-xs font-semibold uppercase tracking-wide text-warm-400">
                      No leave requests
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {editOpen && (
        <EditEmploymentModal
          entityType={data.entityType === 'TEACHER' ? 'TEACHER' : 'STAFF'}
          record={profile}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            showFeedback('SUCCESS', 'Employment details updated.');
            loadProfile();
          }}
        />
      )}

      {uploadOpen && (
        <UploadDocumentModal
          staffId={data.entityType === 'STAFF' ? profile.id : undefined}
          teacherId={data.entityType === 'TEACHER' ? profile.id : undefined}
          onClose={() => setUploadOpen(false)}
          onSaved={() => {
            setUploadOpen(false);
            showFeedback('SUCCESS', 'Document added to the staff record.');
            loadProfile();
          }}
        />
      )}
    </div>
  );
}

function ContactItem({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-4">
      <div className="rounded-xl bg-ivory-50 p-2.5 text-warm-400">{icon}</div>
      <div className="min-w-0">
        <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-warm-400">{label}</p>
        <p className="truncate text-xs font-bold text-warm-700">{value}</p>
      </div>
    </div>
  );
}

function ProfileField({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">{label}</p>
      <p className="text-sm font-bold text-warm-700">{value}</p>
    </div>
  );
}

const EMPLOYMENT_STATUSES = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'TERMINATED', label: 'Terminated' },
  { value: 'RETIRED', label: 'Retired' },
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

function EditEmploymentModal({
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
    employmentType: record?.employmentType ?? '',
    commencementDate: record?.commencementDate ? String(record.commencementDate).slice(0, 10) : '',
    photoUrl: record?.photoUrl ?? '',
  });
  const [departments, setDepartments] = useState<any[]>([]);
  const [positions, setPositions] = useState<any[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setOptionsLoading(true);
      setOptionsError('');
      try {
        const [departmentData, positionData] = await Promise.all([
          apiFetch('/hr/departments'),
          apiFetch('/hr/positions'),
        ]);
        if (cancelled) return;
        setDepartments(Array.isArray(departmentData) ? departmentData : []);
        setPositions(Array.isArray(positionData) ? positionData : []);
      } catch (err: any) {
        if (!cancelled) setOptionsError(err?.message || 'Could not load HR options.');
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
      errors.employeeId = 'Use 2–40 letters, numbers, dots, hyphens or underscores.';
    }
    if (entityType === 'STAFF' && form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      showFeedback('WARNING', 'Please fix the highlighted fields.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload: Record<string, unknown> = {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        status: form.status,
        departmentId: form.departmentId,
        positionId: form.positionId,
      };
      if (form.middleName.trim()) payload.middleName = form.middleName.trim();
      if (form.employeeId.trim()) payload.employeeId = form.employeeId.trim();
      if (form.photoUrl.trim()) payload.photoUrl = form.photoUrl.trim();
      if (entityType === 'TEACHER') {
        payload.specialization = form.title.trim();
      } else {
        payload.designation = form.title.trim();
        if (form.email.trim()) payload.email = form.email.trim();
        if (form.phone.trim()) payload.phone = form.phone.trim();
        if (form.employmentType) payload.employmentType = form.employmentType;
        if (form.commencementDate)
          payload.commencementDate = new Date(`${form.commencementDate}T00:00:00`).toISOString();
      }

      await apiFetch(entityType === 'TEACHER' ? `/teachers/${record.id}` : `/staff/${record.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onSaved();
    } catch (err: any) {
      const message = err?.message || 'Could not update the employment details.';
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Edit employment details"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="edit-employment-form" isLoading={saving}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-employment-form" onSubmit={submit} className="space-y-4" noValidate>
        {optionsError && (
          <p role="alert" className="rounded-lg bg-danger-50 p-3 text-xs font-semibold text-danger-700">
            {optionsError}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-danger-50 p-3 text-xs font-semibold text-danger-700">
            {error}
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="First name *"
            required
            value={form.firstName}
            error={fieldErrors.firstName}
            onChange={(event) => setForm({ ...form, firstName: event.target.value })}
          />
          <Input
            label="Last name *"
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
            helperText="Leave blank to keep the existing staff number."
            onChange={(event) => setForm({ ...form, employeeId: event.target.value })}
          />
          <Select
            label="Department"
            value={form.departmentId}
            placeholder="No department"
            loading={optionsLoading}
            options={[
              { value: '', label: 'No department' },
              ...departments.map((department) => ({
                value: department.id,
                label: department.name,
                description: department.code,
              })),
            ]}
            emptyMessage="No departments yet. Add one from HR → Departments."
            onChange={(event) => changeDepartment(event.target.value)}
          />
          <Select
            label="Position"
            value={form.positionId}
            placeholder={
              form.departmentId && departmentPositions.length === 0
                ? 'No positions for this department'
                : 'No position'
            }
            loading={optionsLoading}
            disabled={
              optionsLoading ||
              (Boolean(form.departmentId) && departmentPositions.length === 0)
            }
            options={[
              { value: '', label: 'No position' },
              ...departmentPositions.map((position) => ({
                value: position.id,
                label: position.name,
                description: position.department?.name,
              })),
            ]}
            emptyMessage="No positions defined for this department."
            onChange={(event) => setForm({ ...form, positionId: event.target.value })}
          />
          <Input
            label={entityType === 'TEACHER' ? 'Specialisation' : 'Designation'}
            value={form.title}
            placeholder={
              entityType === 'TEACHER' ? 'e.g. Mathematics' : 'e.g. Senior Physics Teacher'
            }
            onChange={(event) => setForm({ ...form, title: event.target.value })}
          />
          <Select
            label="Employment status"
            value={form.status}
            options={EMPLOYMENT_STATUSES}
            helperText="Only active employees can be assigned to classes or timetables."
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />

          <div className="space-y-2 sm:col-span-2">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">
              Profile photo
            </label>
            <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-warm-100 bg-ivory-50 p-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-white bg-card text-warm-300 shadow-sm">
                {form.photoUrl ? (
                  <img src={form.photoUrl} alt="Preview" className="h-full w-full object-cover" />
                ) : (
                  <User size={36} />
                )}
              </div>
              <div className="flex-1 space-y-2">
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-forest-700 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-white transition-colors hover:bg-forest-800">
                    <Upload size={14} /> Upload image file
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          if (!file.type.startsWith('image/')) {
                            showFeedback('WARNING', 'Select an image file (JPG, PNG, WEBP).');
                            return;
                          }
                          const dataUrl = await resizeImageToDataUrl(file, 600);
                          setForm({ ...form, photoUrl: dataUrl });
                        }
                      }}
                    />
                  </label>
                  {form.photoUrl && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, photoUrl: '' })}
                      className="rounded-xl border border-danger-200 bg-card px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-danger-700 hover:bg-danger-50"
                    >
                      Remove photo
                    </button>
                  )}
                </div>
                <p className="text-[10px] text-warm-400">
                  Select a JPG, PNG, or WEBP image file from your device.
                </p>
              </div>
            </div>
          </div>

          {entityType === 'STAFF' && (
            <>
              <Input
                label="Email address"
                type="email"
                value={form.email}
                error={fieldErrors.email}
                helperText="Stored on the staff record, separate from the login account."
                onChange={(event) => setForm({ ...form, email: event.target.value })}
              />
              <Input
                label="Primary phone"
                type="tel"
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
              />
              <Select
                label="Employment type"
                value={form.employmentType}
                options={EMPLOYMENT_TYPE_OPTIONS}
                onChange={(event) => setForm({ ...form, employmentType: event.target.value })}
              />
              <Input
                label="Commencement date"
                type="date"
                value={form.commencementDate}
                onChange={(event) => setForm({ ...form, commencementDate: event.target.value })}
              />
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}

const DOCUMENT_TYPES = [
  'Contract',
  'Certificate',
  'Identification',
  'Police clearance',
  'Medical report',
  'Reference letter',
  'Other',
];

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
  const [form, setForm] = useState({
    title: '',
    documentType: 'Contract',
    fileUrl: '',
    expiryDate: '',
  });
  const [selectedFileName, setSelectedFileName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.title.trim() || !form.fileUrl.trim()) {
      setError('Enter a document title and upload a document file.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch('/hr/documents', {
        method: 'POST',
        body: JSON.stringify({
          staffId,
          teacherId,
          title: form.title.trim(),
          documentType: form.documentType,
          fileUrl: form.fileUrl.trim(),
          storageKey: form.fileUrl.trim(),
          expiryDate: form.expiryDate
            ? new Date(`${form.expiryDate}T00:00:00`).toISOString()
            : undefined,
        }),
      });
      onSaved();
    } catch (err: any) {
      setError(err?.message || 'Could not save the document.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Add staff document"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="staff-document-form" isLoading={saving}>
            Add document
          </Button>
        </>
      }
    >
      <form id="staff-document-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-lg bg-danger-50 p-3 text-xs font-semibold text-danger-700">
            {error}
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Title *"
            required
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
          />
          <Select
            label="Document type *"
            value={form.documentType}
            options={DOCUMENT_TYPES.map((type) => ({ value: type, label: type }))}
            onChange={(event) => setForm({ ...form, documentType: event.target.value })}
          />
        </div>

        <div className="space-y-2">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">
            Document file *
          </label>
          <div className="rounded-2xl border border-warm-100 bg-ivory-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-forest-700 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-white transition-colors hover:bg-forest-800">
                <Upload size={15} /> Select file from computer
                <input
                  type="file"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      if (file.size > 10 * 1024 * 1024) {
                        setError('File size must be under 10 MB.');
                        return;
                      }
                      const dataUrl = await fileToDataUrl(file);
                      setForm((prev) => ({
                        ...prev,
                        title: prev.title.trim() || file.name,
                        fileUrl: dataUrl,
                      }));
                      setSelectedFileName(file.name);
                      setError('');
                    }
                  }}
                />
              </label>
              {selectedFileName && (
                <span className="text-xs font-semibold text-forest-700 flex items-center gap-1">
                  <CheckCircle size={14} /> {selectedFileName}
                </span>
              )}
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-medium text-warm-400">Or paste an external web link:</p>
              <input
                type="url"
                placeholder="https://…"
                value={form.fileUrl}
                onChange={(event) => setForm({ ...form, fileUrl: event.target.value })}
                className="w-full rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-medium text-charcoal-900 outline-none focus:border-forest-600"
              />
            </div>
          </div>
        </div>

        <Input
          label="Expiry date"
          type="date"
          value={form.expiryDate}
          onChange={(event) => setForm({ ...form, expiryDate: event.target.value })}
        />
      </form>
    </Modal>
  );
}
