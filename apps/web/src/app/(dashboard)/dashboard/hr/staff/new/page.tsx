'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Loader2,
  Save,
  Users,
  Mail,
  Briefcase,
  Phone,
  GraduationCap,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Building2,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { FormActions, FormError, FormGrid, FormNotice, FormSection } from '@/components/ui/form';
import { showFeedback } from '@/components/layout/global-feedback';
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
  { value: 'PROBATION', label: 'Probation' },
  { value: 'ON_LEAVE', label: 'On leave' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'TERMINATED', label: 'Terminated' },
  { value: 'RESIGNED', label: 'Resigned' },
  { value: 'RETIRED', label: 'Retired' },
  { value: 'INACTIVE', label: 'Inactive' },
];

const GENDER_OPTIONS = [
  { value: '', label: 'Select gender...' },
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
  // Contact & personal
  email: '',
  phone: '',
  altPhone: '',
  address: '',
  gender: '',
  dateOfBirth: '',
  photoUrl: '',
  // Employment
  employmentType: 'FULL_TIME',
  appointmentDate: '',
  commencementDate: '',
  contractEndDate: '',
  responsibilities: '',
  // Emergency contact
  emergencyContactName: '',
  emergencyContactPhone: '',
  emergencyContactRelationship: '',
};

export default function NewStaffPage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [departments, setDepartments] = useState<Department[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const [creatingDepartment, setCreatingDepartment] = useState(false);

  const [form, setForm] = useState({ ...EMPTY_FORM });

  const refreshDepartments = async () => {
    try {
      const data = await apiFetch('/hr/departments');
      if (Array.isArray(data)) setDepartments(data);
    } catch {
      // ignore
    }
  };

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

  function set<K extends keyof typeof EMPTY_FORM>(key: K, value: any) {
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
    if (
      (form.isTeacher || form.phone.trim()) &&
      !/^[+()\d\s-]{7,20}$/.test(form.phone.trim())
    ) {
      errors.phone = form.isTeacher
        ? 'A unique phone number is required for every teacher.'
        : 'Enter a valid phone number.';
    }
    if (
      form.contractEndDate &&
      form.commencementDate &&
      form.contractEndDate < form.commencementDate
    ) {
      errors.contractEndDate = 'Contract end date must be on or after the commencement date.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');
    if (!validate()) {
      showFeedback('WARNING', 'Please fix highlighted errors in the form.');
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

      if (!payload.designation && form.isTeacher) {
        payload.designation = 'Teacher';
      }

      for (const key of ['dateOfBirth', 'appointmentDate', 'commencementDate', 'contractEndDate'] as const) {
        if (form[key]) payload[key] = new Date(`${form[key]}T00:00:00`).toISOString();
      }

      if (form.responsibilities.trim()) payload.responsibilities = form.responsibilities.trim();

      const created = await apiFetch('/staff', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      showFeedback('SUCCESS', `${form.isTeacher ? 'Teacher' : 'Staff member'} registered successfully.`);
      const recordType = created?.entityType ?? (form.isTeacher ? 'TEACHER' : 'STAFF');
      router.push(
        created?.id
          ? `/dashboard/hr/staff/${created.id}?type=${recordType}`
          : '/dashboard/hr/staff',
      );
    } catch (err: any) {
      const message = err?.message || 'Could not register the employee.';
      setError(message);
      showFeedback('ERROR', message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Back & Title Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/hr/staff"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground hover:bg-muted/50"
            aria-label="Back to staff directory"
          >
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-700 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
                Workforce Onboarding
              </span>
            </div>
            <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl mt-0.5">
              Register {form.isTeacher ? 'Teacher' : 'Staff Member'}
            </h1>
          </div>
        </div>
      </div>

      {optionsError && <FormError message={optionsError} />}
      {error && <FormError message={error} />}

      {/* Role Selection Switcher */}
      <div className="grid grid-cols-2 gap-3 rounded-2xl border border-border/80 bg-card p-2 shadow-2xs">
        <button
          type="button"
          onClick={() => {
            set('isTeacher', true);
            if (!form.designation) set('designation', 'Teacher');
          }}
          className={`flex items-center justify-center gap-2.5 rounded-xl p-3.5 text-xs font-bold transition-all ${
            form.isTeacher
              ? 'bg-forest-700 text-white shadow-sm'
              : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'
          }`}
        >
          <GraduationCap size={18} />
          Teaching Staff (Teacher)
        </button>
        <button
          type="button"
          onClick={() => {
            set('isTeacher', false);
            if (form.designation === 'Teacher') set('designation', '');
          }}
          className={`flex items-center justify-center gap-2.5 rounded-xl p-3.5 text-xs font-bold transition-all ${
            !form.isTeacher
              ? 'bg-forest-700 text-white shadow-sm'
              : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'
          }`}
        >
          <Briefcase size={18} />
          Non-Teaching / Administrative Staff
        </button>
      </div>

      <FormNotice title="Employment Profile & Credentials">
        Creating a record registers the employee into the institutional directory. Portal logins and user invitations can be issued anytime under <Link href="/dashboard/users" className="font-bold underline text-forest-700">Users & Permissions</Link>.
      </FormNotice>

      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-2xl border border-border/80 bg-card p-5 shadow-sm sm:p-8"
        noValidate
      >
        <FormSection title="Personal Information" icon={<Users size={16} />}>
          <FormGrid columns={3}>
            <Input
              label="First Name *"
              required
              placeholder="e.g. Kwame"
              value={form.firstName}
              error={fieldErrors.firstName}
              onChange={(event) => set('firstName', event.target.value)}
            />
            <Input
              label="Middle Name"
              placeholder="Optional"
              value={form.middleName}
              onChange={(event) => set('middleName', event.target.value)}
            />
            <Input
              label="Last Name *"
              required
              placeholder="e.g. Appiah"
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
            <Input
              label="Date of Birth"
              type="date"
              value={form.dateOfBirth}
              onChange={(event) => set('dateOfBirth', event.target.value)}
            />
            <Input
              label="Photo URL"
              type="url"
              placeholder="https://... (optional)"
              value={form.photoUrl}
              helperText="Link to profile image or document photo"
              onChange={(event) => set('photoUrl', event.target.value)}
            />
          </FormGrid>
        </FormSection>

        <FormSection title="Contact Details" icon={<Mail size={16} />}>
          <FormGrid>
            <Input
              label="Official / Personal Email"
              type="email"
              placeholder="name@school.edu"
              value={form.email}
              error={fieldErrors.email}
              helperText="Used for official communications & invitations"
              onChange={(event) => set('email', event.target.value)}
            />
            <Input
              label="Primary Phone Number"
              type="tel"
              placeholder="+233 24 000 0000"
              value={form.phone}
              error={fieldErrors.phone}
              required={form.isTeacher}
              helperText={
                form.isTeacher
                  ? 'Required and must not be used by another teacher.'
                  : 'Optional for non-teaching staff.'
              }
              onChange={(event) => set('phone', event.target.value)}
            />
            <Input
              label="Alternative Phone"
              type="tel"
              placeholder="Optional"
              value={form.altPhone}
              onChange={(event) => set('altPhone', event.target.value)}
            />
            <Input
              label="Residential Address"
              placeholder="House number, Street, District..."
              value={form.address}
              onChange={(event) => set('address', event.target.value)}
            />
          </FormGrid>
        </FormSection>

        <FormSection
          title="Employment & Role Assignment"
          description="Assign department, official position, and contract dates."
          icon={<Briefcase size={16} />}
        >
          <FormGrid>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="staff-department-select" className="block text-xs font-semibold text-charcoal-800">
                  Department
                </label>
                <button
                  type="button"
                  onClick={() => setCreatingDepartment(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 hover:text-forest-900 hover:underline"
                >
                  <Building2 size={12} /> + Create department
                </button>
              </div>
              <Select
                id="staff-department-select"
                value={form.departmentId}
                placeholder="Select department..."
                options={[
                  { value: '', label: 'General / No Department' },
                  ...departments.map((department) => ({
                    value: department.id,
                    label: `${department.name} (${department.code})`,
                  })),
                ]}
                loading={optionsLoading}
                onChange={(event) => changeDepartment(event.target.value)}
              />
            </div>
            <Select
              label="Position / Role"
              value={form.positionId}
              placeholder={
                !form.departmentId
                  ? 'Select position...'
                  : departmentPositions.length
                    ? 'Select position...'
                    : 'No positions for this department'
              }
              options={[
                { value: '', label: 'General Staff Position' },
                ...departmentPositions.map((position) => ({
                  value: position.id,
                  label: position.name,
                  description: position.department?.name,
                })),
              ]}
              loading={optionsLoading}
              disabled={optionsLoading || (Boolean(form.departmentId) && departmentPositions.length === 0)}
              onChange={(event) => set('positionId', event.target.value)}
            />
            <Input
              label="Employee Staff ID"
              placeholder="e.g. STF-2024-001"
              value={form.employeeId}
              error={fieldErrors.employeeId}
              helperText="Leave blank for auto-generated ID"
              onChange={(event) => set('employeeId', event.target.value)}
            />
            <Input
              label="Job Designation"
              placeholder={form.isTeacher ? 'e.g. Senior Physics Teacher' : 'e.g. HR Manager / Accountant'}
              value={form.designation}
              onChange={(event) => set('designation', event.target.value)}
            />
            <Select
              label="Employment Type"
              value={form.employmentType}
              options={EMPLOYMENT_TYPE_OPTIONS}
              onChange={(event) => set('employmentType', event.target.value)}
            />
            <Select
              label="Employment Status"
              value={form.status}
              options={STATUS_OPTIONS}
              onChange={(event) => set('status', event.target.value)}
            />
            <Input
              label="Appointment Date"
              type="date"
              value={form.appointmentDate}
              onChange={(event) => set('appointmentDate', event.target.value)}
            />
            <Input
              label="Commencement Date"
              type="date"
              value={form.commencementDate}
              onChange={(event) => set('commencementDate', event.target.value)}
            />
            <Input
              label="Contract End Date"
              type="date"
              value={form.contractEndDate}
              error={fieldErrors.contractEndDate}
              onChange={(event) => set('contractEndDate', event.target.value)}
            />
          </FormGrid>
          <div className="space-y-1.5 mt-3">
            <label className="text-xs font-bold text-foreground">
              Key Job Responsibilities
            </label>
            <Textarea
              rows={3}
              placeholder="Brief summary of duties and subject/class assignments..."
              value={form.responsibilities}
              onChange={(event) => set('responsibilities', event.target.value)}
            />
          </div>
        </FormSection>

        <FormSection
          title="Emergency Contact"
          description="Contact person in case of medical or urgent workplace emergencies."
          icon={<Phone size={16} />}
        >
          <FormGrid columns={3}>
            <Input
              label="Contact Full Name"
              placeholder="e.g. Mary Appiah"
              value={form.emergencyContactName}
              onChange={(event) => set('emergencyContactName', event.target.value)}
            />
            <Input
              label="Contact Phone"
              type="tel"
              placeholder="+233 20 000 0000"
              value={form.emergencyContactPhone}
              onChange={(event) => set('emergencyContactPhone', event.target.value)}
            />
            <div className="space-y-1.5">
              <Select
                label="Relationship"
                value={
                  ['Spouse', 'Sibling', 'Parent', 'Child', 'Relative', 'Friend'].includes(form.emergencyContactRelationship)
                    ? form.emergencyContactRelationship
                    : form.emergencyContactRelationship
                    ? '__CUSTOM__'
                    : ''
                }
                options={[
                  { value: '', label: 'Select relationship...' },
                  { value: 'Spouse', label: 'Spouse' },
                  { value: 'Sibling', label: 'Sibling' },
                  { value: 'Parent', label: 'Parent' },
                  { value: 'Child', label: 'Child' },
                  { value: 'Relative', label: 'Relative' },
                  { value: 'Friend', label: 'Friend' },
                  { value: '__CUSTOM__', label: 'Other (type manually)' },
                ]}
                onChange={(event) => {
                  const val = event.target.value;
                  if (val === '__CUSTOM__') {
                    set('emergencyContactRelationship', '');
                  } else {
                    set('emergencyContactRelationship', val);
                  }
                }}
              />
              {(!['Spouse', 'Sibling', 'Parent', 'Child', 'Relative', 'Friend', ''].includes(form.emergencyContactRelationship)) && (
                <Input
                  placeholder="Enter relationship..."
                  value={form.emergencyContactRelationship}
                  onChange={(event) => set('emergencyContactRelationship', event.target.value)}
                />
              )}
            </div>
          </FormGrid>
        </FormSection>

        <FormActions>
          <Link
            href="/dashboard/hr/staff"
            className="rounded-xl border border-border px-5 py-2.5 text-center text-xs font-bold text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
          >
            Cancel
          </Link>
          <Button
            type="submit"
            size="lg"
            isLoading={saving}
            leftIcon={<UserPlus size={16} />}
            disabled={optionsLoading}
            className="bg-forest-700 hover:bg-forest-800 text-white font-bold px-6 shadow-sm"
          >
            Register {form.isTeacher ? 'Teacher' : 'Employee'}
          </Button>
        </FormActions>
      </form>

      {creatingDepartment && (
        <DepartmentModal
          onClose={() => setCreatingDepartment(false)}
          onSaved={(newDept) => {
            setCreatingDepartment(false);
            refreshDepartments();
            if (newDept?.id) {
              setForm((prev) => ({ ...prev, departmentId: newDept.id }));
            }
          }}
        />
      )}
    </div>
  );
}
