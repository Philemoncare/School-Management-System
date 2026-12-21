'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, GraduationCap, RefreshCw, Save, Upload, Users } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { uploadFileToStorage } from '@/lib/storage';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DateField } from '@/components/ui/date-field';
import { ErrorState } from '@/components/ui/error-state';
import { FileUpload } from '@/components/ui/file-upload';
import { FormActions, FormError, FormGrid, FormNotice, FormSection } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { LoadingSpinner } from '@/components/ui/loading-state';

interface Option {
  id: string;
  name: string;
  code?: string | null;
  isCurrent?: boolean;
  status?: string;
}

interface GuardianOption {
  id: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
}

type GuardianMode = 'none' | 'new' | 'existing';

const RELATIONSHIP_PRESETS = [
  'Mother',
  'Father',
  'Guardian',
  'Grandparent',
  'Sibling',
  'Uncle',
  'Aunt',
  'Sponsor',
];
const OTHER_RELATIONSHIP = '__OTHER__';

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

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
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const [termsLoading, setTermsLoading] = useState(false);
  const [sectionsLoading, setSectionsLoading] = useState(false);

  const [guardians, setGuardians] = useState<GuardianOption[]>([]);
  const [guardianLoading, setGuardianLoading] = useState(false);
  const [guardianMode, setGuardianMode] = useState<GuardianMode>('none');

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
    photoAssetId: '',
    academicYearId: '',
    termId: '',
    classId: '',
    sectionId: '',
    guardianFirstName: '',
    guardianLastName: '',
    guardianRelationship: 'Mother',
    guardianEmail: '',
    guardianPhone: '',
    guardianIsPrimary: false,
    existingGuardianId: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoResetKey, setPhotoResetKey] = useState(0);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);
    setOptionsError('');
    try {
      const [yearData, classData] = await Promise.all([
        apiFetch('/academic-years'),
        apiFetch('/classes'),
      ]);
      const yearList: Option[] = Array.isArray(yearData) ? yearData : [];
      const classList: Option[] = Array.isArray(classData) ? classData : [];
      setYears(yearList);
      setClasses(classList);
      const current =
        yearList.find((year) => year.isCurrent) ??
        yearList.find((year) => year.status === 'ACTIVE') ??
        yearList[0];
      if (current) {
        setForm((previous) =>
          previous.academicYearId ? previous : { ...previous, academicYearId: current.id },
        );
      }
    } catch (err) {
      setYears([]);
      setClasses([]);
      setOptionsError(ApiError.getStandardErrorMessage(err));
    } finally {
      setOptionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadOptions();
  }, [activeSchoolId, loadOptions]);

  useEffect(() => {
    let cancelled = false;
    setTerms([]);
    setForm((previous) => ({ ...previous, termId: '' }));
    if (!form.academicYearId) return;

    setTermsLoading(true);
    apiFetch(`/academic-terms/by-year/${form.academicYearId}`)
      .then((data) => {
        if (cancelled) return;
        const list: Option[] = Array.isArray(data) ? data : [];
        setTerms(list);
        const active = list.find((term) => term.status === 'ACTIVE') ?? list[0];
        if (active) setForm((previous) => ({ ...previous, termId: active.id }));
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      })
      .finally(() => {
        if (!cancelled) setTermsLoading(false);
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

    setSectionsLoading(true);
    apiFetch(`/sections/by-class/${form.classId}`)
      .then((data) => {
        if (!cancelled) setSections(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      })
      .finally(() => {
        if (!cancelled) setSectionsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [form.classId]);

  const loadGuardians = useCallback(async () => {
    setGuardianLoading(true);
    try {
      // The endpoint is paginated: it answers `{ items, meta }`, not a bare array.
      const data: any = await apiFetch('/guardians?page=1&limit=100');
      const list: any[] = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
      setGuardians(
        list.map((guardian) => ({
          id: guardian.id,
          firstName: guardian.firstName ?? '',
          lastName: guardian.lastName ?? '',
          email: guardian.email ?? null,
          phone: guardian.phone ?? null,
        })),
      );
    } catch {
      setGuardians([]);
    } finally {
      setGuardianLoading(false);
    }
  }, []);

  // Only fetch the guardian directory once the user actually wants to link one.
  useEffect(() => {
    if (guardianMode !== 'existing' || guardians.length > 0 || guardianLoading) return;
    void loadGuardians();
  }, [guardianMode, guardians.length, guardianLoading, loadGuardians]);

  async function handlePhotoFile(file: File | undefined) {
    if (!file) return;
    setPhotoError('');
    setPhotoBusy(true);
    try {
      const uploaded = await uploadFileToStorage(file, { purpose: 'STUDENT_PHOTO' });
      set('photoUrl', uploaded.url);
      set('photoAssetId', uploaded.assetId);
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setPhotoError(message);
      showFeedback('ERROR', message);
      setPhotoResetKey((key) => key + 1);
    } finally {
      setPhotoBusy(false);
    }
  }

  function validate() {
    const errors: Record<string, string> = {};
    if (!form.firstName.trim()) errors.firstName = 'First name is required.';
    if (!form.lastName.trim()) errors.lastName = 'Last name is required.';
    if (!form.dateOfBirth) {
      errors.dateOfBirth = 'Date of birth is required.';
    } else if (new Date(form.dateOfBirth) > new Date()) {
      errors.dateOfBirth = 'Date of birth cannot be in the future.';
    }
    if (!form.admissionDate) errors.admissionDate = 'Admission date is required.';
    if (!form.academicYearId) errors.academicYearId = 'Select an academic year.';
    if (!form.classId) errors.classId = 'Select a class to place the student in.';

    if (guardianMode === 'new') {
      if (!form.guardianFirstName.trim()) {
        errors.guardianFirstName = 'Guardian first name is required.';
      }
      if (!form.guardianLastName.trim()) {
        errors.guardianLastName = 'Guardian last name is required.';
      }
      if (!form.guardianRelationship.trim()) {
        errors.guardianRelationship = 'Relationship is required.';
      }
      if (!form.guardianPhone.trim()) {
        errors.guardianPhone = 'A unique phone number is required for every guardian.';
      } else if (!/^\+?[\d\s\-()]{7,}$/.test(form.guardianPhone.trim())) {
        errors.guardianPhone = 'Enter a valid phone number.';
      }
      if (form.guardianEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.guardianEmail.trim())) {
        errors.guardianEmail = 'Enter a valid email address.';
      }
    }

    if (guardianMode === 'existing') {
      if (!form.existingGuardianId) {
        errors.existingGuardianId = 'Choose a guardian to link.';
      }
      if (!form.guardianRelationship.trim()) {
        errors.guardianRelationship = 'Relationship is required.';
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
      if (form.photoAssetId) payload.photoAssetId = form.photoAssetId;

      const created: any = await apiFetch('/students', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const studentId: string | undefined = created?.id;

      // The student already exists at this point, so a guardian failure must
      // never be reported as a failed registration.
      if (studentId && guardianMode !== 'none') {
        try {
          if (guardianMode === 'new') {
            const guardian: any = await apiFetch('/guardians', {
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
          } else {
            await apiFetch(`/guardians/link/${studentId}`, {
              method: 'POST',
              body: JSON.stringify({
                guardianId: form.existingGuardianId,
                relation: form.guardianRelationship.trim(),
                isPrimary: form.guardianIsPrimary,
              }),
            });
          }
        } catch (guardianErr) {
          showFeedback(
            'WARNING',
            `Student registered, but the guardian could not be linked: ${ApiError.getStandardErrorMessage(
              guardianErr,
            )} Link them from the student profile.`,
          );
          router.push(`/dashboard/students/${studentId}`);
          return;
        }
      }

      showFeedback(
        'SUCCESS',
        guardianMode === 'none'
          ? 'Student registered successfully.'
          : 'Student registered and guardian linked.',
      );
      router.push(studentId ? `/dashboard/students/${studentId}` : '/dashboard/students');
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!canCreate) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <Card>
          <CardContent className="p-6 text-center">
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">Not available for your role</h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              Only a school administrator, principal or receptionist can register students.
            </p>
            <div className="mt-5 flex justify-center">
              <Link href="/dashboard/students">
                <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                  Back to students
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const setupIncomplete = !optionsLoading && (years.length === 0 || classes.length === 0);
  const relationshipIsPreset = RELATIONSHIP_PRESETS.includes(form.guardianRelationship);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Students"
        title="Register student"
        description="Create the student record, place them in a class for the current academic year and optionally link a parent or guardian."
        actions={
          <>
            <Link href="/dashboard/students">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Back to directory
              </Button>
            </Link>
            <Link href="/dashboard/students/import">
              <Button variant="outline" size="sm" leftIcon={<Upload className="h-4 w-4" />}>
                Import a list instead
              </Button>
            </Link>
          </>
        }
      />

      <FormNotice tone="info" title="Adding a student who is already admitted or enrolled">
        This creates the student record and their first enrollment immediately. For a prospective
        applicant who still needs review, an offer and guardian acceptance, start an{' '}
        <Link href="/dashboard/admissions/applications/new" className="font-semibold underline">
          admission application
        </Link>{' '}
        instead.
      </FormNotice>

      {optionsLoading ? (
        <Card>
          <CardContent className="p-0">
            <LoadingSpinner label="Loading academic setup…" />
          </CardContent>
        </Card>
      ) : optionsError ? (
        <Card>
          <CardContent className="p-0">
            <ErrorState
              title="Academic setup could not be loaded"
              description={optionsError}
              action={
                <Button
                  variant="outline"
                  onClick={() => void loadOptions()}
                  leftIcon={<RefreshCw className="h-4 w-4" />}
                >
                  Try again
                </Button>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <>
          {setupIncomplete ? (
            <Alert type="warning" title="Academic setup is incomplete">
              Create an academic year and at least one class before registering students.{' '}
              <Link href="/dashboard/academics/years" className="font-semibold underline">
                Manage academic years
              </Link>
              {' · '}
              <Link href="/dashboard/academics/classes" className="font-semibold underline">
                Manage classes
              </Link>
            </Alert>
          ) : null}

          <Card>
            <CardContent className="p-5 sm:p-8">
              <form onSubmit={handleSubmit} className="space-y-6" noValidate>
                {error ? <FormError message={error} /> : null}

                <FormSection
                  title="Student details"
                  icon={<GraduationCap className="h-4 w-4 text-muted-foreground" />}
                >
                  <div className="flex flex-col gap-4 rounded-surface border border-border bg-muted/40 p-4 sm:flex-row sm:items-center">
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-surface border border-border bg-card text-lg font-semibold text-foreground">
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
                      <FileUpload
                        key={photoResetKey}
                        label="Student photo"
                        accept="image/*"
                        maxSize={MAX_PHOTO_BYTES}
                        disabled={photoBusy}
                        error={photoError || undefined}
                        helperText="Optional. Used on the student ID card and report card; you can change it later from the profile."
                        onFilesChange={(files) => void handlePhotoFile(files[0])}
                      />
                      {form.photoUrl ? (
                        <Button
                          variant="link"
                          size="sm"
                          className="mt-2"
                          onClick={() => {
                            set('photoUrl', '');
                            set('photoAssetId', '');
                            setPhotoResetKey((key) => key + 1);
                          }}
                        >
                          Remove photo
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <FormGrid columns={3}>
                    <Input
                      label="First name"
                      required
                      value={form.firstName}
                      error={fieldErrors.firstName}
                      onChange={(event) => set('firstName', event.target.value)}
                    />
                    <Input
                      label="Middle name"
                      value={form.middleName}
                      onChange={(event) => set('middleName', event.target.value)}
                    />
                    <Input
                      label="Last name"
                      required
                      value={form.lastName}
                      error={fieldErrors.lastName}
                      onChange={(event) => set('lastName', event.target.value)}
                    />
                  </FormGrid>

                  <FormGrid columns={3}>
                    <Select
                      label="Gender"
                      value={form.gender}
                      onChange={(event) => set('gender', event.target.value)}
                      options={[
                        { value: '', label: 'Not specified' },
                        { value: 'Male', label: 'Male' },
                        { value: 'Female', label: 'Female' },
                      ]}
                    />
                    <DateField
                      label="Date of birth"
                      required
                      max={today()}
                      value={form.dateOfBirth}
                      error={fieldErrors.dateOfBirth}
                      onChange={(value) => set('dateOfBirth', value)}
                    />
                    <DateField
                      label="Admission date"
                      required
                      value={form.admissionDate}
                      error={fieldErrors.admissionDate}
                      onChange={(value) => set('admissionDate', value)}
                    />
                  </FormGrid>

                  <FormGrid>
                    <Input
                      label="Admission number"
                      placeholder="Optional, e.g. ADM-2026-014"
                      helperText="Leave blank if the school does not use admission numbers."
                      value={form.admissionNumber}
                      onChange={(event) => set('admissionNumber', event.target.value)}
                    />
                    <Input
                      label="Student number"
                      placeholder="Optional - generated automatically"
                      helperText="Leave blank to use the school's numbering rule."
                      value={form.studentNumber}
                      onChange={(event) => set('studentNumber', event.target.value)}
                    />
                  </FormGrid>
                </FormSection>

                <FormSection title="Class placement">
                  <FormGrid>
                    <Select
                      label="Academic year"
                      required
                      value={form.academicYearId}
                      error={fieldErrors.academicYearId}
                      placeholder="Select academic year"
                      options={years.map((year) => ({
                        value: year.id,
                        label: `${year.name}${year.isCurrent ? ' (current)' : ''}`,
                      }))}
                      onChange={(event) => set('academicYearId', event.target.value)}
                    />
                    <Select
                      label="Term"
                      value={form.termId}
                      loading={termsLoading}
                      placeholder={
                        form.academicYearId ? 'Select term' : 'Select an academic year first'
                      }
                      disabled={!form.academicYearId || terms.length === 0}
                      options={terms.map((term) => ({ value: term.id, label: term.name }))}
                      onChange={(event) => set('termId', event.target.value)}
                    />
                    <Select
                      label="Class"
                      required
                      searchable={classes.length > 10}
                      value={form.classId}
                      error={fieldErrors.classId}
                      placeholder="Select class"
                      options={classes.map((clazz) => ({
                        value: clazz.id,
                        label: clazz.code ? `${clazz.name} (${clazz.code})` : clazz.name,
                      }))}
                      onChange={(event) => set('classId', event.target.value)}
                    />
                    <Select
                      label="Section / stream"
                      value={form.sectionId}
                      loading={sectionsLoading}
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
                      onChange={(event) => set('sectionId', event.target.value)}
                    />
                  </FormGrid>
                  <p className="text-xs text-muted-foreground">
                    The student is enrolled immediately. You can move or re-enroll them later from
                    their profile.
                  </p>
                </FormSection>

                <FormSection
                  title="Parent & guardian"
                  icon={<Users className="h-4 w-4 text-muted-foreground" />}
                  description="Linking a guardian creates a verified contact for SMS and email communication and for parent portal access. This step is optional."
                >
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium text-foreground">Guardian</legend>
                    <div className="flex flex-wrap gap-4">
                      {(
                        [
                          { value: 'none', label: 'No guardian now' },
                          { value: 'new', label: 'Add a new guardian' },
                          { value: 'existing', label: 'Link an existing guardian' },
                        ] as const
                      ).map((option) => (
                        <label
                          key={option.value}
                          htmlFor={`guardian-mode-${option.value}`}
                          className="flex cursor-pointer items-center gap-2 text-sm text-foreground"
                        >
                          <input
                            id={`guardian-mode-${option.value}`}
                            type="radio"
                            name="guardian-mode"
                            value={option.value}
                            checked={guardianMode === option.value}
                            onChange={() => setGuardianMode(option.value)}
                            className="h-4 w-4 rounded border-input text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
                          />
                          {option.label}
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  {guardianMode !== 'none' ? (
                    <div className="space-y-4">
                      {guardianMode === 'new' ? (
                        <FormGrid columns={3}>
                          <Input
                            label="Guardian first name"
                            required
                            placeholder="e.g. Grace"
                            value={form.guardianFirstName}
                            error={fieldErrors.guardianFirstName}
                            onChange={(event) => set('guardianFirstName', event.target.value)}
                          />
                          <Input
                            label="Guardian last name"
                            required
                            placeholder="e.g. Mensah"
                            value={form.guardianLastName}
                            error={fieldErrors.guardianLastName}
                            onChange={(event) => set('guardianLastName', event.target.value)}
                          />
                          <Input
                            label="Email"
                            type="email"
                            helperText="Used for parent portal access and email messages."
                            value={form.guardianEmail}
                            error={fieldErrors.guardianEmail}
                            onChange={(event) => set('guardianEmail', event.target.value)}
                          />
                        </FormGrid>
                      ) : (
                        <Select
                          label="Existing guardian"
                          required
                          searchable
                          loading={guardianLoading}
                          value={form.existingGuardianId}
                          error={fieldErrors.existingGuardianId}
                          placeholder={
                            guardians.length === 0
                              ? 'No guardians registered yet'
                              : 'Choose a guardian'
                          }
                          emptyMessage="No guardians match that search."
                          options={guardians.map((guardian) => ({
                            value: guardian.id,
                            label: `${guardian.firstName} ${guardian.lastName}`.trim(),
                            description: guardian.phone || guardian.email || undefined,
                          }))}
                          onChange={(event) => set('existingGuardianId', event.target.value)}
                        />
                      )}

                      <FormGrid columns={3}>
                        <div className="space-y-2">
                          <Select
                            label="Relationship"
                            required
                            value={relationshipIsPreset ? form.guardianRelationship : OTHER_RELATIONSHIP}
                            error={fieldErrors.guardianRelationship}
                            options={[
                              ...RELATIONSHIP_PRESETS.map((value) => ({ value, label: value })),
                              { value: OTHER_RELATIONSHIP, label: 'Other (type manually)' },
                            ]}
                            onChange={(event) => {
                              const value = event.target.value;
                              set('guardianRelationship', value === OTHER_RELATIONSHIP ? '' : value);
                            }}
                          />
                          {!relationshipIsPreset ? (
                            <Input
                              aria-label="Relationship"
                              placeholder="Enter relationship…"
                              value={form.guardianRelationship}
                              error={fieldErrors.guardianRelationship}
                              onChange={(event) => set('guardianRelationship', event.target.value)}
                            />
                          ) : null}
                        </div>

                        {guardianMode === 'new' ? (
                          <Input
                            label="Phone"
                            required
                            type="tel"
                            placeholder="+233 24 000 0000"
                            helperText="Required, and must not already belong to another guardian."
                            value={form.guardianPhone}
                            error={fieldErrors.guardianPhone}
                            onChange={(event) => set('guardianPhone', event.target.value)}
                          />
                        ) : null}

                        <label
                          htmlFor="guardian-is-primary"
                          className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm text-foreground"
                        >
                          <input
                            id="guardian-is-primary"
                            type="checkbox"
                            checked={form.guardianIsPrimary}
                            onChange={(event) => set('guardianIsPrimary', event.target.checked)}
                            className="h-4 w-4 rounded border-input text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
                          />
                          Primary guardian
                        </label>
                      </FormGrid>
                    </div>
                  ) : null}
                </FormSection>

                <FormActions>
                  <Link href="/dashboard/students">
                    <Button variant="outline" disabled={submitting}>
                      Cancel
                    </Button>
                  </Link>
                  <Button
                    type="submit"
                    isLoading={submitting}
                    disabled={setupIncomplete}
                    leftIcon={<Save className="h-4 w-4" />}
                  >
                    Register student
                  </Button>
                </FormActions>
              </form>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
