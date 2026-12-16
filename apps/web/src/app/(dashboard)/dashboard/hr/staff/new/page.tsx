'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Briefcase, GraduationCap, RefreshCw, UserPlus } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DateField } from '@/components/ui/date-field';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FormActions, FormError, FormGrid, FormNotice, FormSection } from '@/components/ui/form';
import { ErrorState } from '@/components/ui/error-state';
import { DepartmentModal } from '@/components/hr/department-modal';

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
  { value: 'PROBATION', label: 'On probation' },
  { value: 'ON_LEAVE', label: 'On leave' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'TERMINATED', label: 'Terminated' },
  { value: 'RESIGNED', label: 'Resigned' },
  { value: 'RETIRED', label: 'Retired' },
  { value: 'INACTIVE', label: 'Inactive' },
];

const GENDER_OPTIONS = [
  { value: '', label: 'Select gender…' },
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'OTHER', label: 'Other' },
  { value: 'UNSPECIFIED', label: 'Unspecified' },
];

const EMPLOYMENT_TYPE_OPTIONS = [
  { value: 'FULL_TIME', label: 'Full-time' },
  { value: 'PART_TIME', label: 'Part-time' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'CASUAL', label: 'Casual' },
  { value: 'INTERN', label: 'Intern' },
  { value: 'VOLUNTEER', label: 'Volunteer' },
];

const RELATIONSHIP_PRESETS = ['Spouse', 'Sibling', 'Parent', 'Child', 'Relative', 'Friend'];
const OTHER_RELATIONSHIP = '__OTHER__';

const EMPTY_FORM = {
  isTeacher: true,
  firstName: '',
  middleName: '',
  lastName: '',
  employeeId: '',
  designation: '',
  departmentId: '',
  positionId: '',
  status: 'ACTIVE',
  email: '',
  phone: '',
  altPhone: '',
  address: '',
  gender: '',
  dateOfBirth: '',
  photoUrl: '',
  employmentType: 'FULL_TIME',
  appointmentDate: '',
  commencementDate: '',
  contractEndDate: '',
  responsibilities: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  emergencyContactRelationship: '',
};

type FormState = typeof EMPTY_FORM;

export default function NewStaffPage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [departments, setDepartments] = useState<Department[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [creatingDepartment, setCreatingDepartment] = useState(false);

  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM });
  const [customRelationship, setCustomRelationship] = useState(false);

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);
    setOptionsError(null);
    try {
      const [departmentData, positionData] = await Promise.all([
        apiFetch('/hr/departments'),
        apiFetch('/hr/positions'),
      ]);
      setDepartments(Array.isArray(departmentData) ? (departmentData as Department[]) : []);
      setPositions(Array.isArray(positionData) ? (positionData as Position[]) : []);
    } catch (err) {
      setOptionsError(ApiError.getStandardErrorMessage(err));
    } finally {
      setOptionsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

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

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function validate() {
    const errors: Record<string, string> = {};
    if (!form.firstName.trim()) errors.firstName = 'First name is required.';
    if (!form.lastName.trim()) errors.lastName = 'Last name is required.';
    if (form.employeeId.trim() && !/^[A-Za-z0-9._-]{2,40}$/.test(form.employeeId.trim())) {
      errors.employeeId = 'Use 2–40 letters, numbers, dots, hyphens or underscores.';
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    const phoneDigits = form.phone.replace(/\D/g, '');
    if (form.isTeacher && !form.phone.trim()) {
      errors.phone = 'A unique phone number is required for every teacher.';
    } else if (form.phone.trim() && (phoneDigits.length < 7 || phoneDigits.length > 15)) {
      errors.phone = 'Enter a valid phone number (7 to 15 digits).';
    }
    if (form.emergencyContactPhone.trim()) {
      const emergencyDigits = form.emergencyContactPhone.replace(/\D/g, '');
      if (emergencyDigits.length < 7 || emergencyDigits.length > 15) {
        errors.emergencyContactPhone = 'Enter a valid phone number (7 to 15 digits).';
      }
    }
    if (form.contractEndDate && form.commencementDate && form.contractEndDate < form.commencementDate) {
      errors.contractEndDate = 'Contract end date must be on or after the commencement date.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    if (!validate()) {
      showFeedback('WARNING', 'Fix the highlighted fields before saving.');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        employeeType: form.isTeacher ? 'TEACHER' : 'STAFF',
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        status: form.status,
      };

      const optionalStringKeys = [
        'middleName',
        'employeeId',
        'designation',
        'departmentId',
        'positionId',
        'email',
        'phone',
        'altPhone',
        'address',
        'gender',
        'photoUrl',
        'employmentType',
        'emergencyContactName',
        'emergencyContactPhone',
        'emergencyContactRelationship',
      ] as const;

      for (const key of optionalStringKeys) {
        const value = form[key].trim();
        if (value) payload[key] = value;
      }

      if (!payload.designation && form.isTeacher) payload.designation = 'Teacher';

      for (const key of [
        'dateOfBirth',
        'appointmentDate',
        'commencementDate',
        'contractEndDate',
      ] as const) {
        if (form[key]) payload[key] = new Date(`${form[key]}T00:00:00Z`).toISOString();
      }

      if (form.responsibilities.trim()) payload.responsibilities = form.responsibilities.trim();

      const created = await apiFetch('/staff', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      showFeedback(
        'SUCCESS',
        `${form.isTeacher ? 'Teacher' : 'Staff member'} registered successfully.`,
      );
      const recordType = created?.entityType ?? (form.isTeacher ? 'TEACHER' : 'STAFF');
      router.push(
        created?.id
          ? `/dashboard/hr/staff/${created.id}?type=${recordType}`
          : '/dashboard/hr/staff',
      );
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Human resources"
        title={form.isTeacher ? 'Register teacher' : 'Register staff member'}
        description="Create the employee record that the directory, timetable, attendance and payroll flows all read from."
        actions={
          <Link href="/dashboard/hr/staff">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to directory
            </Button>
          </Link>
        }
      />

      {optionsError ? (
        <Card>
          <CardContent className="p-0">
            <ErrorState
              title="Could not load departments and positions"
              description={optionsError}
              action={
                <Button
                  variant="outline"
                  onClick={loadOptions}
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                set('isTeacher', true);
                if (!form.designation) set('designation', 'Teacher');
              }}
              aria-pressed={form.isTeacher}
              className={`flex items-center justify-center gap-2 rounded-surface border p-4 text-sm font-medium transition-colors ${
                form.isTeacher
                  ? 'border-primary bg-primary/5 text-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <GraduationCap className="h-4 w-4" />
              Teaching staff (teacher)
            </button>
            <button
              type="button"
              onClick={() => {
                set('isTeacher', false);
                if (form.designation === 'Teacher') set('designation', '');
              }}
              aria-pressed={!form.isTeacher}
              className={`flex items-center justify-center gap-2 rounded-surface border p-4 text-sm font-medium transition-colors ${
                !form.isTeacher
                  ? 'border-primary bg-primary/5 text-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <Briefcase className="h-4 w-4" />
              Non-teaching staff
            </button>
          </div>

          <FormNotice tone="info" title="Portal access is issued separately">
            Registering an employee creates the directory record only. Issue the login invitation
            from the employee profile or from{' '}
            <Link href="/dashboard/users" className="font-semibold underline">
              Users &amp; Permissions
            </Link>
            .
          </FormNotice>

          <Card>
            <CardContent className="p-5 sm:p-8">
              <form onSubmit={handleSubmit} className="space-y-6" noValidate>
                {error && <FormError message={error} />}

                <FormSection title="Personal information">
                  <FormGrid columns={3}>
                    <Input
                      label="First name"
                      required
                      placeholder="Kwame"
                      value={form.firstName}
                      error={fieldErrors.firstName}
                      onChange={(event) => set('firstName', event.target.value)}
                    />
                    <Input
                      label="Middle name"
                      placeholder="Optional"
                      value={form.middleName}
                      onChange={(event) => set('middleName', event.target.value)}
                    />
                    <Input
                      label="Last name"
                      required
                      placeholder="Appiah"
                      value={form.lastName}
                      error={fieldErrors.lastName}
                      onChange={(event) => set('lastName', event.target.value)}
                    />
                  </FormGrid>
                  <FormGrid columns={3}>
                    <Select
                      label="Gender"
                      value={form.gender}
                      options={GENDER_OPTIONS}
                      onChange={(event) => set('gender', event.target.value)}
                    />
                    <DateField
                      label="Date of birth"
                      value={form.dateOfBirth}
                      max={new Date().toISOString().slice(0, 10)}
                      onChange={(value) => set('dateOfBirth', value)}
                    />
                    <Input
                      label="Photo URL"
                      type="url"
                      placeholder="https://…"
                      helperText="Optional link to the profile photo"
                      value={form.photoUrl}
                      onChange={(event) => set('photoUrl', event.target.value)}
                    />
                  </FormGrid>
                </FormSection>

                <FormSection title="Contact details">
                  <FormGrid>
                    <Input
                      label="Email"
                      type="email"
                      placeholder="name@school.edu"
                      value={form.email}
                      error={fieldErrors.email}
                      helperText="Used for official communication and the portal invitation"
                      onChange={(event) => set('email', event.target.value)}
                    />
                    <Input
                      label="Primary phone"
                      type="tel"
                      placeholder="+233 24 000 0000"
                      value={form.phone}
                      error={fieldErrors.phone}
                      required={form.isTeacher}
                      helperText={
                        form.isTeacher
                          ? 'Required and must not belong to another teacher.'
                          : 'Optional for non-teaching staff.'
                      }
                      onChange={(event) => set('phone', event.target.value)}
                    />
                    <Input
                      label="Alternative phone"
                      type="tel"
                      placeholder="Optional"
                      value={form.altPhone}
                      onChange={(event) => set('altPhone', event.target.value)}
                    />
                    <Input
                      label="Residential address"
                      placeholder="House number, street, district"
                      value={form.address}
                      onChange={(event) => set('address', event.target.value)}
                    />
                  </FormGrid>
                </FormSection>

                <FormSection
                  title="Employment & role assignment"
                  description="Department, position, contract dates and employment status."
                >
                  <FormGrid>
                    <div className="space-y-1.5">
                      <Select
                        label="Department"
                        value={form.departmentId}
                        loading={optionsLoading}
                        searchable={departments.length > 10}
                        options={[
                          { value: '', label: 'No department' },
                          ...departments.map((department) => ({
                            value: department.id,
                            label: department.code
                              ? `${department.name} (${department.code})`
                              : department.name,
                          })),
                        ]}
                        onChange={(event) => changeDepartment(event.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setCreatingDepartment(true)}
                        className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                      >
                        Create a new department
                      </button>
                    </div>
                    <Select
                      label="Position"
                      value={form.positionId}
                      loading={optionsLoading}
                      searchable={departmentPositions.length > 10}
                      disabled={
                        optionsLoading ||
                        (Boolean(form.departmentId) && departmentPositions.length === 0)
                      }
                      placeholder={
                        form.departmentId && departmentPositions.length === 0
                          ? 'No positions for this department'
                          : 'Select a position'
                      }
                      options={[
                        { value: '', label: 'No position' },
                        ...departmentPositions.map((position) => ({
                          value: position.id,
                          label: position.name,
                          description: position.department?.name,
                        })),
                      ]}
                      onChange={(event) => set('positionId', event.target.value)}
                    />
                    <Input
                      label="Employee ID"
                      placeholder="STF-2026-001"
                      value={form.employeeId}
                      error={fieldErrors.employeeId}
                      helperText="Leave blank to generate one automatically"
                      onChange={(event) => set('employeeId', event.target.value)}
                    />
                    <Input
                      label="Job designation"
                      placeholder={
                        form.isTeacher ? 'Senior Physics Teacher' : 'HR Manager / Accountant'
                      }
                      value={form.designation}
                      onChange={(event) => set('designation', event.target.value)}
                    />
                    <Select
                      label="Employment type"
                      value={form.employmentType}
                      options={EMPLOYMENT_TYPE_OPTIONS}
                      onChange={(event) => set('employmentType', event.target.value)}
                    />
                    <Select
                      label="Employment status"
                      value={form.status}
                      options={STATUS_OPTIONS}
                      onChange={(event) => set('status', event.target.value)}
                    />
                    <DateField
                      label="Appointment date"
                      value={form.appointmentDate}
                      onChange={(value) => set('appointmentDate', value)}
                    />
                    <DateField
                      label="Commencement date"
                      value={form.commencementDate}
                      onChange={(value) => set('commencementDate', value)}
                    />
                    <DateField
                      label="Contract end date"
                      value={form.contractEndDate}
                      error={fieldErrors.contractEndDate}
                      onChange={(value) => set('contractEndDate', value)}
                    />
                  </FormGrid>
                  <Textarea
                    label="Key responsibilities"
                    rows={3}
                    placeholder="Brief summary of duties, subjects and classes"
                    value={form.responsibilities}
                    onChange={(event) => set('responsibilities', event.target.value)}
                  />
                </FormSection>

                <FormSection
                  title="Emergency contact"
                  description="Who to reach in a medical or urgent workplace emergency."
                >
                  <FormGrid columns={3}>
                    <Input
                      label="Contact name"
                      placeholder="Mary Appiah"
                      value={form.emergencyContactName}
                      onChange={(event) => set('emergencyContactName', event.target.value)}
                    />
                    <Input
                      label="Contact phone"
                      type="tel"
                      placeholder="+233 20 000 0000"
                      value={form.emergencyContactPhone}
                      error={fieldErrors.emergencyContactPhone}
                      onChange={(event) => set('emergencyContactPhone', event.target.value)}
                    />
                    <div className="space-y-2">
                      <Select
                        label="Relationship"
                        value={
                          customRelationship
                            ? OTHER_RELATIONSHIP
                            : form.emergencyContactRelationship
                        }
                        options={[
                          { value: '', label: 'Select relationship…' },
                          ...RELATIONSHIP_PRESETS.map((value) => ({
                            value,
                            label: value,
                          })),
                          { value: OTHER_RELATIONSHIP, label: 'Other' },
                        ]}
                        onChange={(event) => {
                          const value = event.target.value;
                          if (value === OTHER_RELATIONSHIP) {
                            setCustomRelationship(true);
                            set('emergencyContactRelationship', '');
                          } else {
                            setCustomRelationship(false);
                            set('emergencyContactRelationship', value);
                          }
                        }}
                      />
                      {customRelationship && (
                        <Input
                          label="Relationship"
                          placeholder="e.g. Uncle, Guardian"
                          value={form.emergencyContactRelationship}
                          onChange={(event) =>
                            set('emergencyContactRelationship', event.target.value)
                          }
                        />
                      )}
                    </div>
                  </FormGrid>
                </FormSection>

                <FormActions>
                  <Link href="/dashboard/hr/staff">
                    <Button variant="outline">Cancel</Button>
                  </Link>
                  <Button
                    type="submit"
                    isLoading={saving}
                    disabled={optionsLoading}
                    leftIcon={<UserPlus className="h-4 w-4" />}
                  >
                    Register {form.isTeacher ? 'teacher' : 'employee'}
                  </Button>
                </FormActions>
              </form>
            </CardContent>
          </Card>
        </>
      )}

      {creatingDepartment && (
        <DepartmentModal
          onClose={() => setCreatingDepartment(false)}
          onSaved={(newDepartment) => {
            setCreatingDepartment(false);
            loadOptions();
            if (newDepartment?.id) {
              setForm((previous) => ({ ...previous, departmentId: newDepartment.id }));
            }
          }}
        />
      )}
    </div>
  );
}
