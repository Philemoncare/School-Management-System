'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  Save,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';

export default function StudentProfilePage() {
  const { activeSchoolId } = useAuth();
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ contactPhone: '', contactEmail: '', address: '' });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    if (!activeSchoolId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch('/student/profile');
      setProfile(result);
      setForm({
        contactPhone: result.contactPhone || '',
        contactEmail: result.contactEmail || '',
        address: result.address || '',
      });
    } catch (err: any) {
      setError(err?.message || 'Could not load your profile.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSchoolId]);

  async function savePersonal() {
    setFormError('');
    const phone = form.contactPhone.trim();
    const email = form.contactEmail.trim();
    const address = form.address.trim();
    if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) {
      setFormError('Enter a valid contact phone number (7-20 digits, spaces, +, -, brackets allowed).');
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormError('Enter a valid contact email address.');
      return;
    }
    if (address.length > 300) {
      setFormError('Home address must be 300 characters or fewer.');
      return;
    }
    setSaving(true);
    try {
      const result = await apiFetch('/student/profile', {
        method: 'PATCH',
        body: JSON.stringify({ contactPhone: phone, contactEmail: email, address }),
      });
      setProfile(result);
      setForm({
        contactPhone: result.contactPhone || '',
        contactEmail: result.contactEmail || '',
        address: result.address || '',
      });
      showFeedback('SUCCESS', 'Personal details saved. Official records remain managed by your school.');
    } catch (err: any) {
      setFormError(err?.message || 'Could not save your personal details.');
    } finally {
      setSaving(false);
    }
  }

  if (loading && !profile) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-xs font-semibold text-warm-500">
        <RefreshCw size={16} className="animate-spin" /> Loading your profile…
      </div>
    );
  }

  if (error && !profile) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-danger-200 bg-danger-50 p-6 text-center">
        <AlertCircle className="mx-auto mb-2 text-danger-600" size={26} />
        <p className="text-sm font-bold text-danger-800">{error}</p>
        <Button className="mt-4" size="sm" variant="outline" onClick={() => void load()} leftIcon={<RefreshCw size={14} />}>
          Try again
        </Button>
      </div>
    );
  }

  if (!profile) return null;

  const enrollment = profile.enrollments?.[0] || null;
  const school = profile.school || {};
  const classTeacher = profile.classTeacher || null;
  const guardian = profile.guardian || null;
  const completion = profile.profileCompletion || { percentage: 0, items: [] };
  const fullName = `${profile.firstName} ${profile.middleName ? `${profile.middleName} ` : ''}${profile.lastName}`.trim();
  const initials = `${profile.firstName?.[0] || ''}${profile.lastName?.[0] || ''}`.toUpperCase();

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-center gap-4">
            {profile.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.photoUrl}
                alt={fullName}
                className="h-16 w-16 rounded-2xl border border-warm-200 object-cover sm:h-20 sm:w-20"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-sage-50 text-xl font-black text-forest-800 sm:h-20 sm:w-20 sm:text-2xl">
                {initials || 'ST'}
              </div>
            )}
            <div>
              <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">{fullName}</h1>
              <p className="mt-0.5 text-xs font-semibold text-warm-500">
                {profile.studentNumber || 'Student ID pending'}
                {enrollment?.class?.name ? ` · ${enrollment.class.name}` : ''}
                {enrollment?.section?.name ? ` / ${enrollment.section.name}` : ''}
              </p>
              <p className="mt-1 text-[11px] font-medium text-warm-500">{school.name || 'School'} {enrollment?.academicYear?.name ? `· ${enrollment.academicYear.name}` : ''}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/student/dashboard" className="inline-flex items-center gap-1.5 rounded-xl border border-warm-200 bg-ivory-50 px-3.5 py-2 text-xs font-bold text-warm-700 hover:bg-warm-100">
              Dashboard
            </Link>
            <Link href="/student/progress" className="inline-flex items-center gap-1.5 rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-2 text-xs font-bold text-forest-800 hover:bg-forest-100">
              Progress <ArrowRight size={13} />
            </Link>
          </div>
        </div>
        <div className="border-t border-warm-100 bg-ivory-50/40 px-5 py-4 sm:px-6">
          <div className="flex items-center justify-between text-xs font-bold text-charcoal-900">
            <span>Profile completion</span>
            <span className="tabular-nums text-forest-700">{completion.percentage}% ({completion.completedCount}/{completion.totalCount})</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-warm-100">
            <div className="h-full rounded-full bg-forest-600 transition-all" style={{ width: `${completion.percentage}%` }} />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Personal editable */}
        <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs xl:col-span-2">
          <div className="flex items-center gap-2 border-b border-warm-100 p-5 sm:p-6">
            <User size={19} className="text-forest-700" />
            <div>
              <h2 className="font-bold text-charcoal-900">My personal details</h2>
              <p className="mt-0.5 text-[11px] font-medium text-warm-500">You can update your contact phone, contact email and home address. Changes are logged for audit.</p>
            </div>
          </div>
          <div className="space-y-4 p-5 sm:p-6">
            {formError && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2.5 text-xs font-semibold text-danger-800">
                <AlertCircle size={15} className="mt-0.5 shrink-0" /> {formError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Contact phone</span>
                <input
                  value={form.contactPhone}
                  onChange={(event) => setForm((prev) => ({ ...prev, contactPhone: event.target.value }))}
                  placeholder="e.g. +233 20 123 4567"
                  maxLength={20}
                  className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500"
                />
              </label>
              <label className="block">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Contact email</span>
                <input
                  type="email"
                  value={form.contactEmail}
                  onChange={(event) => setForm((prev) => ({ ...prev, contactEmail: event.target.value }))}
                  placeholder="you@example.com"
                  maxLength={120}
                  className="mt-1.5 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Home address</span>
              <textarea
                value={form.address}
                onChange={(event) => setForm((prev) => ({ ...prev, address: event.target.value }))}
                rows={3}
                maxLength={300}
                placeholder="House number, street, area, town"
                className="mt-1.5 w-full rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-medium text-charcoal-900 outline-hidden focus:border-forest-500"
              />
              <span className="mt-1 block text-[10px] font-medium text-warm-400">{form.address.length}/300 characters</span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" onClick={() => void savePersonal()} disabled={saving} leftIcon={saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}>
                Save personal details
              </Button>
              <p className="text-[11px] font-medium text-warm-500">Saving only touches these three fields.</p>
            </div>
          </div>
        </section>

        {/* Completion checklist */}
        <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
          <div className="flex items-center gap-2 border-b border-warm-100 p-5">
            <CheckCircle2 size={19} className="text-forest-700" />
            <h2 className="font-bold text-charcoal-900">Profile checklist</h2>
          </div>
          <ul className="divide-y divide-warm-100">
            {(completion.items || []).map((item: any) => (
              <li key={item.key} className="flex items-start justify-between gap-3 px-5 py-3">
                <div className="flex items-start gap-2">
                  {item.completed ? (
                    <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-forest-600" />
                  ) : (
                    <AlertCircle size={15} className="mt-0.5 shrink-0 text-warning-600" />
                  )}
                  <div>
                    <p className={`text-xs font-bold ${item.completed ? 'text-charcoal-900' : 'text-warm-700'}`}>{item.label}</p>
                    {!item.completed && item.note && <p className="mt-0.5 text-[10px] font-medium text-warm-400">{item.note}</p>}
                    {!item.completed && item.editable && <p className="mt-0.5 text-[10px] font-bold text-forest-700">Editable by you above</p>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Official records */}
      <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warm-100 p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Lock size={19} className="text-warm-500" />
            <div>
              <h2 className="font-bold text-charcoal-900">Official school records</h2>
              <p className="mt-0.5 text-[11px] font-medium text-warm-500">These details are maintained by your school office and cannot be edited from the student portal.</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-warm-200 bg-ivory-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-warm-500">
            <ShieldCheck size={12} /> Read-only
          </span>
        </div>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
          <Detail label="Full name" value={fullName} />
          <Detail label="Student number" value={profile.studentNumber} />
          <Detail label="Admission number" value={profile.admissionNumber} />
          <Detail label="Gender" value={profile.gender} />
          <Detail label="Date of birth" value={profile.dateOfBirth ? new Date(profile.dateOfBirth).toLocaleDateString() : null} icon={<Calendar size={13} />} />
          <Detail label="Admission date" value={profile.admissionDate ? new Date(profile.admissionDate).toLocaleDateString() : null} />
          <Detail label="Status" value={profile.status} />
          <Detail label="Class" value={enrollment ? `${enrollment.class?.name || '-'}${enrollment.section?.name ? ` / ${enrollment.section.name}` : ''}` : null} icon={<GraduationCap size={13} />} />
          <Detail label="Academic year" value={enrollment?.academicYear?.name} />
          <Detail label="Term" value={enrollment?.term?.name} />
          <Detail label="Enrollment status" value={enrollment?.status} />
        </dl>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs lg:col-span-2">
          <div className="flex items-center gap-2 border-b border-warm-100 p-5">
            <Building2 size={19} className="text-forest-700" />
            <h2 className="font-bold text-charcoal-900">School information</h2>
          </div>
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
            <Detail label="School" value={school.name} />
            <Detail label="School code" value={school.code} />
            <Detail label="Motto" value={school.motto} />
            <Detail label="Head / Principal" value={school.principalName} />
            <Detail label="Address" value={school.address} />
            <Detail label="Phone" value={school.phone} icon={<Phone size={13} />} />
            <Detail label="Email" value={school.email} icon={<Mail size={13} />} />
          </div>
        </section>

        <div className="space-y-6">
          <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
            <div className="flex items-center gap-2 border-b border-warm-100 p-5">
              <GraduationCap size={19} className="text-forest-700" />
              <h2 className="font-bold text-charcoal-900">Class teacher</h2>
            </div>
            <div className="p-5">
              {classTeacher ? (
                <>
                  <p className="text-sm font-bold text-charcoal-900">{classTeacher.name}</p>
                  <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wide text-warm-400">
                    {String(classTeacher.designation || 'Class teacher').replace(/_/g, ' ')}
                    {classTeacher.specialization ? ` · ${classTeacher.specialization}` : ''}
                  </p>
                  <div className="mt-3 space-y-1.5 text-xs font-medium text-warm-600">
                    {classTeacher.email && <p className="flex items-center gap-1.5"><Mail size={12} /> {classTeacher.email}</p>}
                    {classTeacher.phone && <p className="flex items-center gap-1.5"><Phone size={12} /> {classTeacher.phone}</p>}
                  </div>
                </>
              ) : (
                <p className="text-xs font-medium text-warm-500">No class teacher has been assigned for your section yet. Your school office can confirm.</p>
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
            <div className="flex items-center gap-2 border-b border-warm-100 p-5">
              <Users size={19} className="text-forest-700" />
              <h2 className="font-bold text-charcoal-900">Primary guardian</h2>
            </div>
            <div className="p-5">
              {guardian ? (
                <>
                  <p className="text-sm font-bold text-charcoal-900">{guardian.name}</p>
                  <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wide text-warm-400">
                    {guardian.relation || 'Guardian'}
                    {guardian.isPrimary ? ' · Primary contact' : ''}
                  </p>
                  <div className="mt-3 space-y-1.5 text-xs font-medium text-warm-600">
                    {guardian.email && <p className="flex items-center gap-1.5"><Mail size={12} /> {guardian.email}</p>}
                    {guardian.phone && <p className="flex items-center gap-1.5"><Phone size={12} /> {guardian.phone}</p>}
                  </div>
                  <p className="mt-3 text-[10px] font-medium leading-relaxed text-warm-400">Guardian links are managed by your school office.</p>
                </>
              ) : (
                <p className="text-xs font-medium text-warm-500">No guardian is linked to your record yet.</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value, icon }: { label: string; value?: string | null; icon?: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[10px] font-extrabold uppercase tracking-wider text-warm-400">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-charcoal-900 sm:text-sm">
        {icon}
        {value || '-'}
      </dd>
    </div>
  );
}
