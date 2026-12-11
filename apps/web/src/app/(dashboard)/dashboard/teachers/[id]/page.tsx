'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { FormActions, FormError } from '@/components/ui/form';
import { showFeedback } from '@/components/layout/global-feedback';
import { TeacherAvatar, AvatarUploader } from '@/components/teacher/avatar';
import {
  ArrowLeft,
  Edit3,
  Loader2,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  ShieldCheck,
  Save,
  User,
  Users,
  FileText,
  GraduationCap,
  Award,
  Trash2,
  CheckCircle2,
  Clock as ClockIcon,
  Target,
  ClipboardCheck,
  Sparkles,
} from 'lucide-react';

interface Teacher {
  id: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  employeeId?: string | null;
  specialization?: string | null;
  photoUrl?: string | null;
  status: string;
  departmentId?: string | null;
  positionId?: string | null;
  userId?: string | null;
  schoolId: string;
  department?: { id: string; name: string } | null;
  position?: { id: string; name: string } | null;
  user?: { id: string; email: string; firstName: string; lastName: string; isActive: boolean; phone?: string | null } | null;
  duties?: Array<{ id?: string; duty: string; label?: string }>;
  assignments?: Array<{
    id: string;
    subject: { id: string; name: string };
    section: { id: string; name: string; class: { id: string; name: string } };
  }>;
}

interface DutyDefinition {
  key: string;
  label: string;
  description: string;
  href: string;
}

interface WorkSummary {
  score: number | null;
  band: string;
  classes: number;
  subjects: number;
  students: number;
  scoresEntered: number;
  attendanceSessions: number;
  tasks: { total: number; completed: number; onTime: number; overdue: number };
  review: { rating?: number | null; reviewPeriod?: string | null } | null;
  components: Array<{ key: string; label: string; value: number | null; weight: number; detail: string }>;
}

const BAND_STYLES: Record<string, { label: string; className: string }> = {
  EXCELLENT: { label: 'Excellent', className: 'bg-success-100 text-success-800' },
  GOOD: { label: 'Good', className: 'bg-forest-50 text-forest-800' },
  FAIR: { label: 'Fair', className: 'bg-warning-100 text-warning-800' },
  NEEDS_SUPPORT: { label: 'Needs support', className: 'bg-danger-50 text-danger-700' },
  NO_DATA: { label: 'Building up', className: 'bg-warm-100 text-warm-700' },
};

interface Department {
  id: string;
  name: string;
  code?: string;
}

interface Position {
  id: string;
  name: string;
  departmentId?: string | null;
  department?: { id: string; name: string } | null;
}

const STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'INACTIVE', label: 'Inactive' },
];

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: 'bg-success-100 text-success-800',
  SUSPENDED: 'bg-warning-100 text-warning-800',
  INACTIVE: 'bg-warm-100 text-warm-700',
};

export default function TeacherProfilePage() {
  const params = useParams();
  const rawId = params?.id;
  const teacherId = Array.isArray(rawId) ? rawId[0] : rawId;
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'RECEPTIONIST'].includes(role),
  );
  const canAssignDuties = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'HR', 'HR_OFFICER', 'ACADEMIC_COORDINATOR'].includes(role),
  );

  const [data, setData] = useState<Teacher | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [summary, setSummary] = useState<WorkSummary | null>(null);
  const [duties, setDuties] = useState<string[]>([]);
  const [dutyCatalog, setDutyCatalog] = useState<DutyDefinition[]>([]);
  const [savingDuties, setSavingDuties] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);

  const [editOpen, setEditOpen] = useState(false);

  const [qualifications, setQualifications] = useState<any[]>([]);
  const [certifications, setCertifications] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [qualOpen, setQualOpen] = useState(false);
  const [certOpen, setCertOpen] = useState(false);
  const [docOpen, setDocOpen] = useState(false);
  const [qualForm, setQualForm] = useState({ institution: '', qualification: '', fieldOfStudy: '', startDate: '', completionDate: '', grade: '', verificationStatus: 'PENDING' as any });
  const [certForm, setCertForm] = useState({ name: '', issuingOrganization: '', certificateNumber: '', issueDate: '', expiryDate: '', verificationStatus: 'PENDING' as any });
  const [docForm, setDocForm] = useState({ title: '', documentType: 'GENERAL', fileUrl: '', storageKey: '', description: '' });
  const [submittingQual, setSubmittingQual] = useState(false);
  const [submittingCert, setSubmittingCert] = useState(false);
  const [submittingDoc, setSubmittingDoc] = useState(false);

  const load = useCallback(async () => {
    if (!teacherId) return;
    setLoading(true);
    setError('');
    try {
      const result = await apiFetch(`/teachers/${teacherId}`);
      setData(result);
      setDuties((result?.duties || []).map((item: any) => item.duty));
    } catch (err: any) {
      setData(null);
      setError(err?.message || 'Could not load this teacher.');
    } finally {
      setLoading(false);
    }
  }, [teacherId]);

  const loadOverview = useCallback(async () => {
    if (!teacherId) return;
    const [summaryResult, dutiesResult] = await Promise.allSettled([
      apiFetch(`/teachers/${teacherId}/work-summary`),
      apiFetch(`/teachers/${teacherId}/duties`),
    ]);
    if (summaryResult.status === 'fulfilled') setSummary(summaryResult.value);
    if (dutiesResult.status === 'fulfilled') {
      setDutyCatalog(Array.isArray(dutiesResult.value?.available) ? dutiesResult.value.available : []);
      setDuties((dutiesResult.value?.duties || []).map((item: any) => item.duty));
    }
  }, [teacherId]);

  const loadQualifications = useCallback(async () => {
    if (!teacherId) return;
    try {
      const result = await apiFetch(`/teachers/${teacherId}/qualifications`);
      setQualifications(Array.isArray(result) ? result : []);
    } catch {
      // Non-fatal
    }
  }, [teacherId]);

  const loadCertifications = useCallback(async () => {
    if (!teacherId) return;
    try {
      const result = await apiFetch(`/teachers/${teacherId}/certifications`);
      setCertifications(Array.isArray(result) ? result : []);
    } catch {
      // Non-fatal
    }
  }, [teacherId]);

  const loadDocuments = useCallback(async () => {
    if (!teacherId) return;
    try {
      const result = await apiFetch(`/teachers/${teacherId}/documents`);
      setDocuments(Array.isArray(result) ? result : []);
    } catch {
      // Non-fatal
    }
  }, [teacherId]);

  useEffect(() => {
    load();
    loadOverview();
  }, [load, loadOverview]);

  useEffect(() => {
    loadQualifications();
    loadCertifications();
    loadDocuments();
  }, [loadQualifications, loadCertifications, loadDocuments, data]);

  async function toggleDuty(key: string) {
    if (!teacherId || savingDuties) return;
    const next = duties.includes(key)
      ? duties.filter((item) => item !== key)
      : [...duties, key];
    setSavingDuties(true);
    const previous = duties;
    setDuties(next);
    try {
      const result = await apiFetch(`/teachers/${teacherId}/duties`, {
        method: 'POST',
        body: JSON.stringify({ duties: next }),
      });
      setDuties((result?.duties || []).map((item: any) => item.duty));
      showFeedback('SUCCESS', next.length === 0 ? 'Duties cleared.' : 'Duties updated.');
    } catch (err: any) {
      setDuties(previous);
      showFeedback('ERROR', err?.message || 'Could not save duties.');
    } finally {
      setSavingDuties(false);
    }
  }

  async function updatePhoto(photoUrl: string | null) {
    if (!teacherId) return;
    setSavingPhoto(true);
    try {
      await apiFetch(`/teachers/${teacherId}`, {
        method: 'PATCH',
        body: JSON.stringify({ photoUrl: photoUrl || '' }),
      });
      setData((current) => (current ? { ...current, photoUrl } : current));
      showFeedback('SUCCESS', photoUrl ? 'Photo updated.' : 'Photo removed.');
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not save the photo.');
    } finally {
      setSavingPhoto(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-sm font-medium text-warm-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading teacher profile…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-danger-50 text-danger-600">
          <User size={24} />
        </div>
        <h1 className="text-xl font-bold text-charcoal-900">Teacher not available</h1>
        <p className="text-sm text-warm-500">{error || 'This teacher could not be found in your school.'}</p>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <Button variant="outline" onClick={load} leftIcon={<RefreshCw size={16} />}>
            Try again
          </Button>
          <Link href="/dashboard/teachers">
            <Button variant="primary">Back to teachers</Button>
          </Link>
        </div>
      </div>
    );
  }

  const { firstName, middleName, lastName, employeeId, specialization, status, department, position, user: teacherUser } = data;
  const fullName = `${firstName} ${middleName ? middleName + ' ' : ''}${lastName}`;
  const activeSchool = user?.memberships?.find(
    (membership: any) => membership.schoolId === activeSchoolId,
  )?.school;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Link
          href="/dashboard/teachers"
          className="inline-flex items-center gap-2 text-xs font-semibold text-warm-600 hover:text-charcoal-900"
        >
          <ArrowLeft size={16} /> Back to teachers
        </Link>
        <Button
          variant="outline"
          size="sm"
          onClick={load}
          disabled={loading}
          leftIcon={<RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />}
        >
          Refresh
        </Button>
        {canManage && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setEditOpen(true)}
            leftIcon={<Edit3 size={14} />}
          >
            Edit
          </Button>
        )}
      </div>

      <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            {canManage ? (
              <AvatarUploader
                photoUrl={data.photoUrl}
                firstName={firstName}
                lastName={lastName}
                onChange={updatePhoto}
                disabled={savingPhoto}
                label="Change teacher photo"
              />
            ) : (
              <TeacherAvatar
                photoUrl={data.photoUrl}
                firstName={firstName}
                lastName={lastName}
                size={80}
              />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-charcoal-900 sm:text-2xl">
                  {fullName}
                </h1>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${STATUS_STYLES[status] ?? 'bg-warm-100 text-warm-700'}`}
                >
                  {status}
                </span>
              </div>
              <p className="mt-1 font-mono text-xs text-warm-600">
                {employeeId}
                {department?.name ? ` · ${department.name}` : ''}
                {position?.name ? ` · ${position.name}` : ''}
              </p>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-warm-500">
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="text-md" />
                  {teacherUser?.email || 'No email on file'}
                </span>
                {teacherUser?.phone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="text-md" />
                    {teacherUser.phone}
                  </span>
                )}
              </div>
            </div>
          </div>

          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditOpen(true)}
                leftIcon={<Edit3 size={14} />}
              >
                Edit
              </Button>
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6 lg:col-span-2">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
                <Target size={16} className="text-forest-700" /> Work score
              </h2>
              <p className="mt-0.5 text-xs text-warm-500">
                Attendance, task delivery and review rating at a glance.
              </p>
            </div>
            {summary && (
              <span
                className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide ${
                  (BAND_STYLES[summary.band] || BAND_STYLES.NO_DATA).className
                }`}
              >
                {(BAND_STYLES[summary.band] || BAND_STYLES.NO_DATA).label}
              </span>
            )}
          </div>

          {summary ? (
            <>
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-2xl border border-warm-100 bg-ivory-50">
                  <span className="text-3xl font-bold text-charcoal-900">
                    {summary.score === null ? '—' : summary.score}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wide text-warm-400">
                    out of 100
                  </span>
                </div>
                <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
                  <SummaryStat label="Classes" value={summary.classes} />
                  <SummaryStat label="Students" value={summary.students} />
                  <SummaryStat label="Scores entered" value={summary.scoresEntered} />
                  <SummaryStat
                    label="Tasks done"
                    value={`${summary.tasks.completed}/${summary.tasks.total}`}
                  />
                </div>
              </div>
              <div className="mt-5 space-y-3">
                {summary.components.map((component) => (
                  <div key={component.key}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-charcoal-900">{component.label}</span>
                      <span className="font-bold text-warm-600">
                        {component.value === null ? '—' : `${component.value}%`}
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-warm-100">
                      <div
                        className="h-full rounded-full bg-forest-600"
                        style={{ width: `${component.value ?? 0}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-warm-500">{component.detail}</p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-warm-500">
              Work activity will appear here once attendance, tasks or reviews are recorded.
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
          <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
            <Sparkles size={16} className="text-forest-700" /> Duties
          </h2>
          <p className="mt-1 text-xs text-warm-500">
            Extra responsibilities for this account. Duties add workspace shortcuts; they do not
            change the teacher&apos;s base role.
          </p>
          <div className="mt-4 space-y-2">
            {dutyCatalog.length === 0 &&
              (data.duties || []).map((duty: any) => (
                <div
                  key={duty.duty}
                  className="flex items-center gap-2 rounded-lg border border-warm-100 bg-ivory-50 px-3 py-2 text-sm font-semibold text-charcoal-900"
                >
                  <ClipboardCheck size={15} className="text-forest-700" />
                  {duty.label || duty.duty}
                </div>
              ))}
            {dutyCatalog.map((definition) => {
              const active = duties.includes(definition.key);
              return (
                <button
                  key={definition.key}
                  type="button"
                  onClick={() => toggleDuty(definition.key)}
                  disabled={!canAssignDuties || savingDuties}
                  className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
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
                    {active && <CheckCircle2 size={12} />}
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
          {!canAssignDuties && (
            <p className="mt-3 text-[11px] text-warm-500">
              Only school admins, principals and HR can change duties.
            </p>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
        <h2 className="text-sm font-bold text-charcoal-900 mb-4">Employment Details</h2>
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <dt className="text-[10px] font-bold uppercase tracking-wide text-warm-500">
            Employee ID
          </dt>
          <dd className="mt-1 text-sm font-semibold text-charcoal-900 font-mono">
            {employeeId}
          </dd>
          <dt className="text-[10px] font-bold uppercase tracking-wide text-warm-500">
            Specialization
          </dt>
          <dd className="mt-1 text-sm font-semibold text-charcoal-900">
            {specialization || '—'}
          </dd>
          <dt className="text-[10px] font-bold uppercase tracking-wide text-warm-500">
            Department
          </dt>
          <dd className="mt-1 text-sm font-semibold text-charcoal-900">
            {department?.name || '—'}
          </dd>
          <dt className="text-[10px] font-bold uppercase tracking-wide text-warm-500">
            Position
          </dt>
          <dd className="mt-1 text-sm font-semibold text-charcoal-900">
            {position?.name || '—'}
          </dd>
          <dt className="text-[10px] font-bold uppercase tracking-wide text-warm-500">
            Account Status
          </dt>
          <dd className="mt-1 text-sm font-semibold text-charcoal-900">
            {teacherUser?.isActive ? 'Active' : 'Inactive'}
          </dd>
          <dt className="text-[10px] font-bold uppercase tracking-wide text-warm-500">
            School
          </dt>
          <dd className="mt-1 text-sm font-semibold text-charcoal-900">
            {activeSchool?.name || '—'}
          </dd>
        </dl>
      </section>

      {(data.assignments?.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
          <h2 className="mb-1 text-sm font-bold text-charcoal-900">Teaching load</h2>
          <p className="mb-4 text-xs text-warm-500">
            {data.assignments!.length} assignment{data.assignments!.length === 1 ? '' : 's'} across{' '}
            {new Set(data.assignments!.map((item) => item.section.class.name)).size} class
            {new Set(data.assignments!.map((item) => item.section.class.name)).size === 1 ? '' : 'es'}.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.assignments!.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-warm-100 bg-ivory-50 px-3 py-2.5"
              >
                <p className="text-sm font-semibold text-charcoal-900">{item.subject.name}</p>
                <p className="text-[11px] text-warm-500">
                  {item.section.class.name} · {item.section.name}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {canManage && (
        <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-charcoal-900 flex items-center gap-2">
              <GraduationCap className="h-4 w-4 text-forest-700" />
              Educational Qualifications
            </h2>
            <Button size="sm" onClick={() => { setQualForm({ institution: '', qualification: '', fieldOfStudy: '', startDate: '', completionDate: '', grade: '', verificationStatus: 'PENDING' }); setQualOpen(true); }} leftIcon={<Plus size={14} />}>
              Add Qualification
            </Button>
          </div>
          <div className="space-y-2">
            {qualifications.length === 0 ? (
              <p className="text-sm text-warm-500">No qualifications recorded.</p>
            ) : (
              qualifications.map((q) => (
                <div key={q.id} className="flex items-start gap-3 p-3 rounded-lg border border-warm-100 bg-warm-50">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-forest-50 text-forest-700">
                    <GraduationCap className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-charcoal-900">{q.qualification}</p>
                    <p className="text-[11px] text-warm-600">{q.institution}</p>
                    <p className="text-[11px] text-warm-500">{q.fieldOfStudy} {q.completionDate ? `· Completed ${new Date(q.completionDate).toLocaleDateString()}` : ''}</p>
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${q.verificationStatus === 'VERIFIED' ? 'bg-success-100 text-success-800' : 'bg-warm-100 text-warm-700'}`}>
                      {q.verificationStatus}
                    </span>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => () => {}} className="text-[11px] p-1.5">
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {canManage && (
        <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-charcoal-900 flex items-center gap-2">
              <Award className="h-4 w-4 text-forest-700" />
              Professional Certifications
            </h2>
            <Button size="sm" onClick={() => { setCertForm({ name: '', issuingOrganization: '', certificateNumber: '', issueDate: '', expiryDate: '', verificationStatus: 'PENDING' }); setCertOpen(true); }} leftIcon={<Plus size={14} />}>
              Add Certification
            </Button>
          </div>
          <div className="space-y-2">
            {certifications.length === 0 ? (
              <p className="text-sm text-warm-500">No certifications recorded.</p>
            ) : (
              certifications.map((c) => (
                <div key={c.id} className="flex items-start gap-3 p-3 rounded-lg border border-warm-100 bg-warm-50">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-forest-50 text-forest-700">
                    <Award className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-charcoal-900">{c.name}</p>
                    <p className="text-[11px] text-warm-600">{c.issuingOrganization}</p>
                    <p className="text-[11px] text-warm-500">{c.certificateNumber ? `Cert #${c.certificateNumber}` : ''} {c.expiryDate ? `· Expires ${new Date(c.expiryDate).toLocaleDateString()}` : ''}</p>
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${c.verificationStatus === 'VERIFIED' ? 'bg-success-100 text-success-800' : 'bg-warm-100 text-warm-700'}`}>
                      {c.verificationStatus}
                    </span>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => () => {}} className="text-[11px] p-1.5">
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {canManage && (
        <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-charcoal-900 flex items-center gap-2">
              <FileText className="h-4 w-4 text-forest-700" />
              Documents
            </h2>
            <Button size="sm" onClick={() => { setDocForm({ title: '', documentType: 'GENERAL', fileUrl: '', storageKey: '', description: '' }); setDocOpen(true); }} leftIcon={<Plus size={14} />}>
              Add Document
            </Button>
          </div>
          <div className="space-y-2">
            {documents.length === 0 ? (
              <p className="text-sm text-warm-500">No documents uploaded.</p>
            ) : (
              documents.map((d) => (
                <div key={d.id} className="flex items-start gap-3 p-3 rounded-lg border border-warm-100 bg-warm-50">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-forest-50 text-forest-700">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-charcoal-900">{d.title}</p>
                    <p className="text-[11px] text-warm-600">{d.documentType}</p>
                    <p className="text-[11px] text-warm-500">{d.fileUrl}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => () => {}} className="text-[11px] p-1.5">
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      <QualificationModal
        teacherId={teacherId!}
        isOpen={qualOpen}
        onClose={() => setQualOpen(false)}
        onSaved={loadQualifications}
      />
      <CertificationModal
        teacherId={teacherId!}
        isOpen={certOpen}
        onClose={() => setCertOpen(false)}
        onSaved={loadCertifications}
      />
      <DocumentModal
        teacherId={teacherId!}
        isOpen={docOpen}
        onClose={() => setDocOpen(false)}
        onSaved={loadDocuments}
      />
      {editOpen && (
        <EditTeacherModal
          teacher={data}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            load();
          }}
        />
      )}
      </div>
  );
}

function SummaryStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-warm-100 bg-ivory-50 px-3 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wide text-warm-400">{label}</p>
      <p className="mt-0.5 text-lg font-bold text-charcoal-900">{value}</p>
    </div>
  );
}

function EditTeacherModal({
  teacher,
  onClose,
  onSaved,
}: {
  teacher: Teacher;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    firstName: teacher.firstName ?? '',
    middleName: teacher.middleName ?? '',
    lastName: teacher.lastName ?? '',
    email: teacher.user?.email ?? '',
    phone: teacher.user?.phone ?? '',
    employeeId: teacher.employeeId ?? '',
    specialization: teacher.specialization ?? '',
    departmentId: teacher.departmentId ?? '',
    positionId: teacher.positionId ?? '',
    status: teacher.status,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [departments, setDepartments] = useState<Department[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');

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
        if (!cancelled) {
          setOptionsError(err?.message || 'Could not load departments and positions.');
        }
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

  function validate() {
    const errors: Record<string, string> = {};
    if (!form.firstName.trim()) errors.firstName = 'First name is required.';
    if (!form.lastName.trim()) errors.lastName = 'Last name is required.';
    if (!form.email.trim()) errors.email = 'Email address is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errors.email = 'Please enter a valid email address.';
    }
    if (form.phone.trim() && !/^\+?[\d\s\-()]{7,}$/.test(form.phone.trim())) {
      errors.phone = 'Please enter a valid phone number.';
    }
    setFieldErrors(errors);
    setError('');
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!validate()) {
      showFeedback('WARNING', 'Please complete the required fields.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await apiFetch(`/teachers/${teacher.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          middleName: form.middleName.trim() || undefined,
          email: form.email.trim(),
          phone: form.phone.trim() || undefined,
          employeeId: form.employeeId.trim() || undefined,
          specialization: form.specialization.trim() || undefined,
          departmentId: form.departmentId || undefined,
          positionId: form.positionId || undefined,
          status: form.status,
        }),
      });
      showFeedback('SUCCESS', 'Teacher updated successfully.');
      onSaved();
    } catch (err: any) {
      const message = err?.message || 'Could not update the teacher.';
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
      title="Edit Teacher"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="edit-teacher-form"
            isLoading={saving}
            leftIcon={<Save size={16} />}
          >
            Save Changes
          </Button>
        </>
      }
    >
      <form id="edit-teacher-form" onSubmit={handleSubmit} className="space-y-4">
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
            label="Email address *"
            type="email"
            required
            value={form.email}
            error={fieldErrors.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
            leftIcon={<Mail className="h-4 w-4" />}
            helperText="Used for teacher portal login and communications."
          />
          <Input
            label="Phone number"
            value={form.phone}
            error={fieldErrors.phone}
            onChange={(event) => setForm({ ...form, phone: event.target.value })}
            leftIcon={<Phone className="h-4 w-4" />}
            helperText="Optional contact number."
          />
          <Input
            label="Employee ID"
            value={form.employeeId}
            error={fieldErrors.employeeId}
            onChange={(event) => setForm({ ...form, employeeId: event.target.value })}
            helperText="Unique employee identifier."
          />
          <Input
            label="Specialization"
            value={form.specialization}
            onChange={(event) => setForm({ ...form, specialization: event.target.value })}
            helperText="Subject area this teacher specializes in."
          />
          <Select
            label="Department"
            value={form.departmentId}
            placeholder="No department"
            options={[
              { value: '', label: 'No department' },
              ...departments.map((department) => ({
                value: department.id,
                label: department.name,
                description: department.code,
              })),
            ]}
            loading={optionsLoading}
            emptyMessage="No departments yet."
            onChange={(event) => changeDepartment(event.target.value)}
          />
          <Select
            label="Position"
            value={form.positionId}
            placeholder={
              !form.departmentId
                ? 'Select a position'
                : departmentPositions.length
                  ? 'Select a position'
                  : 'No positions for this department'
            }
            options={[
              { value: '', label: 'No position' },
              ...departmentPositions.map((position) => ({
                value: position.id,
                label: position.name,
                description: position.department?.name,
              })),
            ]}
            loading={optionsLoading}
            disabled={optionsLoading || (Boolean(form.departmentId) && departmentPositions.length === 0)}
            emptyMessage="No positions defined for this department."
            onChange={(event) => setForm({ ...form, positionId: event.target.value })}
          />
          <Select
            label="Employment status"
            value={form.status}
            options={STATUS_OPTIONS}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
          />
        </div>

        <FormActions>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="edit-teacher-form"
            isLoading={saving}
            leftIcon={<Save size={16} />}
          >
            Save Changes
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function QualificationModal({
  teacherId,
  isOpen,
  onClose,
  onSaved,
}: {
  teacherId: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({ institution: '', qualification: '', fieldOfStudy: '', startDate: '', completionDate: '', grade: '', verificationStatus: 'PENDING' as any });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const VERIFICATION_OPTIONS = [
    { value: 'PENDING', label: 'Pending' },
    { value: 'VERIFIED', label: 'Verified' },
    { value: 'REJECTED', label: 'Rejected' },
  ];

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');
    if (!form.institution.trim() || !form.qualification.trim() || !form.fieldOfStudy.trim() || !form.startDate) {
      setError('Institution, qualification, field of study, and start date are required.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/teachers/${teacherId}/qualifications`, {
        method: 'POST',
        body: JSON.stringify({
          institution: form.institution.trim(),
          qualification: form.qualification.trim(),
          fieldOfStudy: form.fieldOfStudy.trim(),
          startDate: form.startDate,
          ...(form.completionDate ? { completionDate: form.completionDate } : {}),
          ...(form.grade ? { grade: form.grade.trim() } : {}),
          verificationStatus: form.verificationStatus,
        }),
      });
      onClose();
      onSaved();
    } catch (err: any) {
      setError(err?.message || 'Could not add qualification.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add Educational Qualification" size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-danger-50 p-3 text-xs font-semibold text-danger-700">{error}</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Institution *" required value={form.institution} onChange={(e) => setForm({ ...form, institution: e.target.value })} />
          <Input label="Qualification *" required value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} />
          <Input label="Field of Study *" required value={form.fieldOfStudy} onChange={(e) => setForm({ ...form, fieldOfStudy: e.target.value })} />
          <Input label="Start Date *" required type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          <Input label="Completion Date" type="date" value={form.completionDate} onChange={(e) => setForm({ ...form, completionDate: e.target.value })} />
          <Input label="Grade" value={form.grade} onChange={(e) => setForm({ ...form, grade: e.target.value })} />
          <Select label="Verification Status" value={form.verificationStatus} options={VERIFICATION_OPTIONS} onChange={(e) => setForm({ ...form, verificationStatus: e.target.value })} />
        </div>
        <FormActions>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" isLoading={saving} leftIcon={<Save size={16} />}>Add Qualification</Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function CertificationModal({
  teacherId,
  isOpen,
  onClose,
  onSaved,
}: {
  teacherId: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({ name: '', issuingOrganization: '', certificateNumber: '', issueDate: '', expiryDate: '', verificationStatus: 'PENDING' as any });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const VERIFICATION_OPTIONS = [
    { value: 'PENDING', label: 'Pending' },
    { value: 'VERIFIED', label: 'Verified' },
    { value: 'REJECTED', label: 'Rejected' },
  ];

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');
    if (!form.name.trim() || !form.issuingOrganization.trim() || !form.issueDate) {
      setError('Certification name, issuing organization, and issue date are required.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/teachers/${teacherId}/certifications`, {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          issuingOrganization: form.issuingOrganization.trim(),
          ...(form.certificateNumber ? { certificateNumber: form.certificateNumber.trim() } : {}),
          issueDate: form.issueDate,
          ...(form.expiryDate ? { expiryDate: form.expiryDate } : {}),
          verificationStatus: form.verificationStatus,
        }),
      });
      onClose();
      onSaved();
    } catch (err: any) {
      setError(err?.message || 'Could not add certification.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add Professional Certification" size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-danger-50 p-3 text-xs font-semibold text-danger-700">{error}</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Certification Name *" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Issuing Organization *" required value={form.issuingOrganization} onChange={(e) => setForm({ ...form, issuingOrganization: e.target.value })} />
          <Input label="Certificate Number" value={form.certificateNumber} onChange={(e) => setForm({ ...form, certificateNumber: e.target.value })} />
          <Input label="Issue Date *" required type="date" value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} />
          <Input label="Expiry Date" type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} />
          <Select label="Verification Status" value={form.verificationStatus} options={VERIFICATION_OPTIONS} onChange={(e) => setForm({ ...form, verificationStatus: e.target.value })} />
        </div>
        <FormActions>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" isLoading={saving} leftIcon={<Save size={16} />}>Add Certification</Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function DocumentModal({
  teacherId,
  isOpen,
  onClose,
  onSaved,
}: {
  teacherId: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({ title: '', documentType: 'GENERAL', fileUrl: '', storageKey: '', description: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const DOCUMENT_TYPES = [
    { value: 'GENERAL', label: 'General' },
    { value: 'ID_CARD', label: 'ID Card' },
    { value: 'CERTIFICATE', label: 'Certificate' },
    { value: 'LICENSE', label: 'License' },
    { value: 'CONTRACT', label: 'Contract' },
  ];

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');
    if (!form.title.trim() || !form.fileUrl.trim()) {
      setError('Title and file URL are required.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/teachers/${teacherId}/documents`, {
        method: 'POST',
        body: JSON.stringify({
          title: form.title.trim(),
          documentType: form.documentType,
          fileUrl: form.fileUrl.trim(),
          storageKey: form.storageKey.trim() || null,
          description: form.description.trim() || null,
        }),
      });
      onClose();
      onSaved();
    } catch (err: any) {
      setError(err?.message || 'Could not add document.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add Document" size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-danger-50 p-3 text-xs font-semibold text-danger-700">{error}</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Document Title *" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Select label="Document Type" value={form.documentType} options={DOCUMENT_TYPES} onChange={(e) => setForm({ ...form, documentType: e.target.value })} />
          <Input label="File URL *" required value={form.fileUrl} onChange={(e) => setForm({ ...form, fileUrl: e.target.value })} helperText="URL to the uploaded document." />
          <Input label="Storage Key" value={form.storageKey} onChange={(e) => setForm({ ...form, storageKey: e.target.value })} />
          <Input label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <FormActions>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" isLoading={saving} leftIcon={<Save size={16} />}>Add Document</Button>
        </FormActions>
      </form>
    </Modal>
  );
}