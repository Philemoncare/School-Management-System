'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Input, Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { showFeedback } from '@/components/layout/global-feedback';
import { ArrowLeft, GraduationCap, ImagePlus, Loader2, Save, Trash2, Upload, UserPlus, Mail, Phone, Users } from 'lucide-react';
import { fileToDataUrl } from '@/lib/image';

interface Option {
  id: string;
  name: string;
  code?: string | null;
  isCurrent?: boolean;
  status?: string;
}

const today = () => new Date().toISOString().slice(0, 10);

export default function NewStudentPage() {
  const router = useRouter();
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canCreate = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST'].includes(role),
  );

  const [years, setYears] = useState<Option[]>([]);
  const [classes, setClasses] = useState<Option[]>([]);
  const [terms, setTerms] = useState<Option[]>([]);
  const [sections, setSections] = useState<Option[]>([]);
  const [guardians, setGuardians] = useState<{ id: string; firstName: string; lastName: string; email?: string | null; phone?: string | null }[]>([]);
  const [guardianLoading, setGuardianLoading] = useState(false);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');

  const [form, setForm] = useState({
    firstName: '',
    middleName: '',
    lastName: '',
    gender: '',
    dateOfBirth: '',
    admissionNumber: '',
    admissionDate: today(),
    studentNumber: '',
    photoUrl: '',
    academicYearId: '',
    termId: '',
    classId: '',
    sectionId: '',
    // Guardian fields (optional, linked after student creation)
    guardianFirstName: '',
    guardianLastName: '',
    guardianRelationship: '',
    guardianEmail: '',
    guardianPhone: '',
    guardianIsPrimary: false,
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [guardianTab, setGuardianTab] = useState<'none' | 'new' | 'existing'>('none');
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');

  async function handlePhotoFile(file: File | undefined) {
    if (!file) return;
    setPhotoError('');
    setPhotoBusy(true);
    try {
      const dataUrl = await fileToDataUrl(file, { maxSize: 400, quality: 0.85 });
      setForm((previous) => ({ ...previous, photoUrl: dataUrl }));
    } catch (err: any) {
      setPhotoError(err?.message || 'Could not use that image.');
    } finally {
      setPhotoBusy(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadOptions() {
      setOptionsLoading(true);
      setOptionsError('');
      try {
        const [yearData, classData] = await Promise.all([
          apiFetch('/academic-years'),
          apiFetch('/classes'),
        ]);
        if (cancelled) return;
        const yearList: Option[] = Array.isArray(yearData) ? yearData : [];
        const classList: Option[] = Array.isArray(classData) ? classData : [];
        setYears(yearList);
        setClasses(classList);
        const current =
          yearList.find((year) => year.isCurrent) ??
          yearList.find((year) => year.status === 'ACTIVE') ??
          yearList[0];
        if (current) {
          setForm((previous) => ({ ...previous, academicYearId: current.id }));
        }
      } catch (err: any) {
        if (!cancelled) setOptionsError(err?.message || 'Could not load academic setup.');
      } finally {
        if (!cancelled) setOptionsLoading(false);
      }
    }
    loadOptions();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setTerms([]);
    setForm((previous) => ({ ...previous, termId: '' }));
    if (!form.academicYearId) return;
    apiFetch(`/academic-terms/by-year/${form.academicYearId}`)
      .then((data) => {
        if (cancelled) return;
        const list: Option[] = Array.isArray(data) ? data : [];
        setTerms(list);
        const active = list.find((term) => term.status === 'ACTIVE') ?? list[0];
        if (active) setForm((previous) => ({ ...previous, termId: active.id }));
      })
      .catch((err) => {
        if (!cancelled) setTerms([]);
        if (!cancelled) showFeedback('ERROR', err?.message || 'Could not load terms.');
      });
    return () => {
      cancelled = true;
    };
  }, [form.academicYearId]);

  useEffect(() => {
    let cancelled = false;
    setSections([]);
    setForm((previous) => ({ ...previous, sectionId: '' }));
    if (!form.classId) return;
    apiFetch(`/sections/by-class/${form.classId}`)
      .then((data) => {
        if (cancelled) return;
        setSections(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) setSections([]);
        if (!cancelled) showFeedback('ERROR', err?.message || 'Could not load sections.');
      });
    return () => {
      cancelled = true;
    };
  }, [form.classId]);

  // Load existing guardians for the "link existing guardian" option
  useEffect(() => {
    let cancelled = false;
    async function loadGuardians() {
      setGuardianLoading(true);
      try {
        const data = await apiFetch('/guardians');
        if (cancelled) return;
        setGuardians(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setGuardians([]);
      } finally {
        if (!cancelled) setGuardianLoading(false);
      }
    }
    loadGuardians();
    return () => { cancelled = true; };
  }, []);

  function validate() {
    const errors: Record<string, string> = {};
    if (!form.firstName.trim()) errors.firstName = 'First name is required.';
    if (!form.lastName.trim()) errors.lastName = 'Last name is required.';
    if (!form.dateOfBirth) errors.dateOfBirth = 'Date of birth is required.';
    else if (new Date(form.dateOfBirth) > new Date()) {
      errors.dateOfBirth = 'Date of birth cannot be in the future.';
    }
    if (!form.admissionDate) errors.admissionDate = 'Admission date is required.';
    if (!form.academicYearId) errors.academicYearId = 'Select an academic year.';
    if (!form.classId) errors.classId = 'Select a class to place the student in.';

    // Guardian validation only when creating a new guardian
    if (guardianTab === 'new') {
      if (!form.guardianFirstName.trim()) errors.guardianFirstName = 'Guardian first name is required.';
      if (!form.guardianLastName.trim()) errors.guardianLastName = 'Guardian last name is required.';
      if (!form.guardianRelationship.trim()) errors.guardianRelationship = 'Relationship is required.';
      if (!form.guardianPhone.trim()) {
        errors.guardianPhone = 'A unique phone number is required for every guardian.';
      } else if (!/^\+?[\d\s\-()]{7,}$/.test(form.guardianPhone.trim())) {
        errors.guardianPhone = 'Enter a valid phone number.';
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError('');
    if (!validate()) {
      showFeedback('WARNING', 'Please complete the required fields.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        gender: form.gender || undefined,
        dateOfBirth: form.dateOfBirth,
        admissionDate: form.admissionDate,
        academicYearId: form.academicYearId,
        classId: form.classId,
        termId: form.termId || undefined,
        sectionId: form.sectionId || undefined,
      };
      if (form.middleName.trim()) payload.middleName = form.middleName.trim();
      if (form.admissionNumber.trim()) payload.admissionNumber = form.admissionNumber.trim();
      if (form.studentNumber.trim()) payload.studentNumber = form.studentNumber.trim();
      if (form.photoUrl) payload.photoUrl = form.photoUrl;

      const created = await apiFetch('/students', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const studentId = created?.id;

      // If a new guardian was specified, create and link them
      if (studentId && guardianTab === 'new' && form.guardianFirstName.trim() && form.guardianLastName.trim()) {
        try {
          const guardian = await apiFetch('/guardians', {
            method: 'POST',
            body: JSON.stringify({
              firstName: form.guardianFirstName.trim(),
              lastName: form.guardianLastName.trim(),
              email: form.guardianEmail.trim() || undefined,
              phone: form.guardianPhone.trim(),
            }),
          });
          await apiFetch(`/guardians/link/${studentId}`, {
            method: 'POST',
            body: JSON.stringify({
              guardianId: guardian.id,
              relation: form.guardianRelationship.trim(),
              isPrimary: form.guardianIsPrimary,
            }),
          });
        } catch (guardianErr: any) {
          // Guardian creation/link failure should not roll back the student
          showFeedback('WARNING', `Student registered, but guardian could not be linked: ${guardianErr?.message || 'unknown error'}`);
          router.push(`/dashboard/students/${studentId}`);
          return;
        }
      } else if (studentId && guardianTab === 'existing') {
        // Link to an existing guardian was not fully implemented in this flow;
        // the user can link from the student profile instead.
      }

      showFeedback('SUCCESS', 'Student registered successfully.');
      router.push(studentId ? `/dashboard/students/${studentId}` : '/dashboard/students');
    } catch (err: any) {
      const message = err?.message || 'Could not register the student.';
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!canCreate) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-12 text-center">
        <h1 className="text-xl font-bold text-charcoal-900">Not available for your role</h1>
        <p className="text-sm text-warm-500">
          Only a school administrator, principal, or receptionist can register students.
        </p>
        <Link href="/dashboard/students" className="text-sm font-semibold text-forest-700 underline">
          Back to students
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/students"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-warm-200 bg-card text-warm-600 transition-colors hover:text-charcoal-900"
          aria-label="Back to students"
        >
          <ArrowLeft size={18} />
        </Link>
        <div className="flex-1">
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-charcoal-900 sm:text-3xl">
            <UserPlus className="h-6 w-6 text-forest-700" />
            Register Student
          </h1>
          <p className="mt-0.5 text-xs font-medium text-warm-500 sm:text-sm">
            Create the student record, place them in a class, and optionally add a parent or guardian.
          </p>
        </div>
        <Link
          href="/dashboard/students/import"
          className="hidden items-center gap-2 rounded-xl border border-warm-200 bg-card px-3.5 py-2 text-xs font-bold text-warm-600 transition-colors hover:bg-warm-50 sm:inline-flex"
        >
          <Upload size={14} />
          Import a list instead
        </Link>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-forest-200 bg-forest-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <GraduationCap size={18} className="mt-0.5 shrink-0 text-forest-700" />
          <div>
            <p className="text-xs font-bold text-forest-900">Adding a student who is already admitted or enrolled</p>
            <p className="mt-0.5 text-[11px] font-medium text-forest-800/80">
              This creates the student record and enrollment immediately. For a new prospective applicant who still needs
              review, an offer and guardian acceptance, start an{' '}
              <Link href="/dashboard/admissions/applications/new" className="font-bold underline">
                admission application
              </Link>{' '}
              instead.
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/admissions/applications/new"
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-forest-300 bg-card px-3.5 py-2 text-[11px] font-bold text-forest-700 transition-colors hover:bg-forest-100"
        >
          <UserPlus size={14} /> Admit via application
        </Link>
      </div>

      {optionsError && (
        <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm font-semibold text-danger-700">
          {optionsError} Refresh the page after fixing the academic setup.
        </div>
      )}

      {optionsLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm font-medium text-warm-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading academic setup…
        </div>
      ) : (
        <>
          {years.length === 0 || classes.length === 0 ? (
            <div className="rounded-xl border border-warning-200 bg-warning-50 p-4 text-sm text-warning-800">
              <p className="font-semibold">Academic setup is incomplete.</p>
              <p className="mt-1">
                Create an academic year and at least one class before registering students.
              </p>
              <div className="mt-3 flex flex-wrap gap-3 text-xs font-bold">
                <Link href="/dashboard/academics/years" className="underline">
                  Manage academic years
                </Link>
                <Link href="/dashboard/academics/classes" className="underline">
                  Manage classes
                </Link>
              </div>
            </div>
          ) : null}

          {error && (
            <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm font-semibold text-danger-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6 rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-8">
            {/* Student Details Section */}
            <section className="space-y-4">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-warm-600">
                <GraduationCap size={16} /> Student details
              </h2>
              <div className="flex items-center gap-4 rounded-xl border border-warm-200 bg-ivory-50 p-3">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-warm-200 bg-sage-100 text-lg font-bold text-forest-800">
                  {form.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={form.photoUrl}
                      alt="Student photo preview"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    `${form.firstName[0] ?? ''}${form.lastName[0] ?? ''}`.toUpperCase() || 'ST'
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-charcoal-900">Student photo</p>
                  <p className="text-[11px] leading-snug text-warm-500">
                    Optional now, and also used on the student ID card and report card. You can
                    upload or change it later from the student profile.
                  </p>
                  {photoError && (
                    <p className="mt-1 text-[11px] font-semibold text-danger-600">{photoError}</p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      disabled={photoBusy}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 bg-card px-3 py-1.5 text-xs font-semibold text-charcoal-900 transition hover:bg-warm-50 disabled:opacity-60"
                    >
                      {photoBusy ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <ImagePlus size={13} />
                      )}
                      {form.photoUrl ? 'Change photo' : 'Upload photo'}
                    </button>
                    {form.photoUrl && (
                      <button
                        type="button"
                        onClick={() => setForm((previous) => ({ ...previous, photoUrl: '' }))}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-warm-500 transition hover:text-danger-600"
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    )}
                  </div>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => handlePhotoFile(event.target.files?.[0])}
                  />
                </div>
              </div>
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
                <Select
                  label="Gender"
                  value={form.gender}
                  onChange={(event) => setForm({ ...form, gender: event.target.value })}
                  placeholder="Not specified"
                  options={[
                    { value: '', label: 'Not specified' },
                    { value: 'Male', label: 'Male' },
                    { value: 'Female', label: 'Female' },
                  ]}
                />
                <Input
                  label="Date of birth *"
                  type="date"
                  required
                  max={today()}
                  value={form.dateOfBirth}
                  error={fieldErrors.dateOfBirth}
                  onChange={(event) => setForm({ ...form, dateOfBirth: event.target.value })}
                />
                <Input
                  label="Admission date *"
                  type="date"
                  required
                  value={form.admissionDate}
                  error={fieldErrors.admissionDate}
                  onChange={(event) => setForm({ ...form, admissionDate: event.target.value })}
                />
                <Input
                  label="Admission number"
                  placeholder="Optional, e.g. ADM-2026-014"
                  value={form.admissionNumber}
                  helperText="Leave blank if the school does not use admission numbers."
                  onChange={(event) => setForm({ ...form, admissionNumber: event.target.value })}
                />
                <Input
                  label="Student number"
                  placeholder="Optional — generated automatically"
                  value={form.studentNumber}
                  helperText="Leave blank to use the school's numbering rule."
                  onChange={(event) => setForm({ ...form, studentNumber: event.target.value })}
                />
              </div>
            </section>

            {/* Class Placement Section */}
            <section className="space-y-4 border-t border-warm-100 pt-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-warm-600">
                Class placement
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Select
                  label="Academic year *"
                  required
                  value={form.academicYearId}
                  error={fieldErrors.academicYearId}
                  placeholder="Select academic year"
                  options={years.map((year) => ({
                    value: year.id,
                    label: `${year.name}${year.isCurrent ? ' (current)' : ''}`,
                  }))}
                  onChange={(event) => setForm({ ...form, academicYearId: event.target.value })}
                />
                <Select
                  label="Term"
                  value={form.termId}
                  placeholder={form.academicYearId ? 'Select term' : 'Select an academic year first'}
                  disabled={!form.academicYearId || terms.length === 0}
                  options={terms.map((term) => ({ value: term.id, label: term.name }))}
                  onChange={(event) => setForm({ ...form, termId: event.target.value })}
                />
                <Select
                  label="Class *"
                  required
                  value={form.classId}
                  error={fieldErrors.classId}
                  placeholder="Select class"
                  options={classes.map((clazz) => ({
                    value: clazz.id,
                    label: clazz.code ? `${clazz.name} (${clazz.code})` : clazz.name,
                  }))}
                  onChange={(event) => setForm({ ...form, classId: event.target.value })}
                />
                <Select
                  label="Section / stream"
                  value={form.sectionId}
                  placeholder={
                    !form.classId
                      ? 'Select a class first'
                      : sections.length === 0
                        ? 'No sections defined for this class'
                        : 'No section'
                  }
                  disabled={!form.classId || sections.length === 0}
                  options={[
                    { value: '', label: 'No section' },
                    ...sections.map((section) => ({ value: section.id, label: section.name })),
                  ]}
                  onChange={(event) => setForm({ ...form, sectionId: event.target.value })}
                />
              </div>
              <p className="text-xs text-warm-500">
                The student is enrolled immediately. You can move or re-enroll them later from
                their profile.
              </p>
            </section>

            {/* Parent / Guardian Section */}
            <section className="space-y-4 border-t border-warm-100 pt-6">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-warm-600">
                <Users size={16} /> Parent &amp; Guardian
              </h2>
              <p className="text-xs text-warm-500">
                Linking a guardian creates a verified contact for SMS/Email communication and
                parent portal access. This step is optional — guardians can also be linked later
                from the student's profile.
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={guardianTab === 'none'}
                    onChange={() => setGuardianTab('none')}
                    className="h-4 w-4 rounded text-forest-600 focus:ring-forest-500"
                  />
                  <label className="text-xs font-medium text-warm-600 cursor-pointer">No guardian now</label>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={guardianTab === 'new'}
                    onChange={() => setGuardianTab('new')}
                    className="h-4 w-4 rounded text-forest-600 focus:ring-forest-500"
                  />
                  <label className="text-xs font-medium text-warm-600 cursor-pointer">Add new guardian</label>
                </div>
                {guardians.length > 0 && (
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={guardianTab === 'existing'}
                      onChange={() => setGuardianTab('existing')}
                      className="h-4 w-4 rounded text-forest-600 focus:ring-forest-500"
                    />
                    <label className="text-xs font-medium text-warm-600 cursor-pointer">Link existing guardian</label>
                  </div>
                )}
              </div>

              {guardianTab === 'new' && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Input
                    label="Guardian first name *"
                    required
                    value={form.guardianFirstName}
                    error={fieldErrors.guardianFirstName}
                    placeholder="e.g. Grace"
                    onChange={(event) => setForm({ ...form, guardianFirstName: event.target.value })}
                  />
                  <Input
                    label="Guardian last name *"
                    required
                    value={form.guardianLastName}
                    error={fieldErrors.guardianLastName}
                    placeholder="e.g. Mensah"
                    onChange={(event) => setForm({ ...form, guardianLastName: event.target.value })}
                  />
                  <div className="space-y-1.5">
                    <Select
                      label="Relationship *"
                      required
                      value={
                        ['Mother', 'Father', 'Guardian', 'Grandparent', 'Sibling', 'Uncle', 'Aunt', 'Sponsor'].includes(form.guardianRelationship)
                          ? form.guardianRelationship
                          : form.guardianRelationship
                          ? '__CUSTOM__'
                          : 'Mother'
                      }
                      error={fieldErrors.guardianRelationship}
                      options={[
                        { value: 'Mother', label: 'Mother' },
                        { value: 'Father', label: 'Father' },
                        { value: 'Guardian', label: 'Legal Guardian / Relative' },
                        { value: 'Grandparent', label: 'Grandparent' },
                        { value: 'Sibling', label: 'Older Sibling' },
                        { value: 'Uncle', label: 'Uncle' },
                        { value: 'Aunt', label: 'Aunt' },
                        { value: 'Sponsor', label: 'Sponsor / Benefactor' },
                        { value: '__CUSTOM__', label: 'Other (type manually)' },
                      ]}
                      onChange={(event) => {
                        const val = event.target.value;
                        if (val === '__CUSTOM__') {
                          setForm({ ...form, guardianRelationship: '' });
                        } else {
                          setForm({ ...form, guardianRelationship: val });
                        }
                      }}
                    />
                    {(!['Mother', 'Father', 'Guardian', 'Grandparent', 'Sibling', 'Uncle', 'Aunt', 'Sponsor'].includes(form.guardianRelationship)) && (
                      <Input
                        placeholder="Enter relationship..."
                        value={form.guardianRelationship}
                        error={fieldErrors.guardianRelationship}
                        onChange={(event) => setForm({ ...form, guardianRelationship: event.target.value })}
                      />
                    )}
                  </div>
                  <Input
                    label="Email"
                    type="email"
                    value={form.guardianEmail}
                    helperText="Used for parent portal access and email messages."
                    onChange={(event) => setForm({ ...form, guardianEmail: event.target.value })}
                  />
                  <Input
                    label="Phone *"
                    required
                    placeholder="+233 24 000 0000"
                    value={form.guardianPhone}
                    error={fieldErrors.guardianPhone}
                    helperText="Required and must not be used by another guardian."
                    onChange={(event) => setForm({ ...form, guardianPhone: event.target.value })}
                  />
                  <div className="col-span-1 sm:col-span-1 lg:col-span-1 flex items-center gap-2 pt-6">
                    <input
                      type="checkbox"
                      checked={form.guardianIsPrimary}
                      onChange={(event) => setForm({ ...form, guardianIsPrimary: event.target.checked })}
                      className="h-4 w-4 rounded border-warm-300 text-forest-600 focus:ring-forest-500"
                    />
                    <label className="text-xs font-medium text-warm-700 cursor-pointer">
                      Primary guardian
                    </label>
                  </div>
                </div>
              )}

              {guardianTab === 'existing' && !guardianLoading && guardians.length === 0 && (
                <p className="text-xs text-warm-500">No existing guardians found. Add one instead.</p>
              )}
            </section>

            <div className="flex flex-col gap-3 border-t border-warm-100 pt-4 sm:flex-row sm:justify-end">
              <Link
                href="/dashboard/students"
                className="rounded-xl border border-warm-200 px-5 py-2.5 text-center text-xs font-bold text-warm-600 transition-colors hover:bg-warm-50"
              >
                Cancel
              </Link>
              <Button
                type="submit"
                size="lg"
                isLoading={submitting}
                disabled={years.length === 0 || classes.length === 0}
                leftIcon={<Save size={16} />}
              >
                Register Student
              </Button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}