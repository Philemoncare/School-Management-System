'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Mail, MapPin, Phone, Save, Users } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { FormGrid, FormSection } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchField } from '@/components/ui/search-field';

interface GuardianForm {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  relation: string;
  isPrimary: boolean;
  studentId: string;
}

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  studentNumber: string;
  currentEnrollment?: { class?: { name?: string | null } | null } | null;
}

const EMPTY_FORM: GuardianForm = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  address: '',
  relation: '',
  isPrimary: false,
  studentId: '',
};

const PHONE_PATTERN = /^\+?[\d\s\-()]{7,}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AddGuardianPage() {
  const router = useRouter();
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canManage = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST'].includes(role),
  );

  const [form, setForm] = useState<GuardianForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Set once the guardian row exists, so a failed link cannot create a duplicate.
  const [createdGuardianId, setCreatedGuardianId] = useState('');

  const update = useCallback(
    <K extends keyof GuardianForm>(key: K, value: GuardianForm[K]) => {
      setForm((previous) => ({ ...previous, [key]: value }));
      setErrors((previous) => {
        if (!previous[key as string]) return previous;
        const next = { ...previous };
        delete next[key as string];
        return next;
      });
    },
    [],
  );

  const validate = useCallback(() => {
    const next: Record<string, string> = {};
    if (!form.firstName.trim()) next.firstName = 'First name is required.';
    if (!form.lastName.trim()) next.lastName = 'Last name is required.';
    if (form.email.trim() && !EMAIL_PATTERN.test(form.email.trim())) {
      next.email = 'Enter a valid email address.';
    }
    if (!form.phone.trim()) {
      next.phone = 'A phone number is required for every guardian.';
    } else if (!PHONE_PATTERN.test(form.phone.trim())) {
      next.phone = 'Enter a valid phone number.';
    }
    if (!form.studentId) next.studentId = 'Select the student this guardian looks after.';
    if (!form.relation.trim()) next.relation = 'Enter the relationship to the student.';
    setErrors(next);
    return Object.keys(next).length === 0;
  }, [form]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || createdGuardianId) return;
    setApiError('');
    if (!validate()) {
      showFeedback('WARNING', 'Please complete the required fields.');
      return;
    }

    setSubmitting(true);
    try {
      const guardian = await apiFetch('/guardians', {
        method: 'POST',
        body: JSON.stringify({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim().toLowerCase() || undefined,
          phone: form.phone.trim(),
          address: form.address.trim() || undefined,
        }),
      });

      if (!guardian?.id) {
        throw new Error('The server did not return the new guardian. Please try again.');
      }

      try {
        await apiFetch(`/guardians/link/${form.studentId}`, {
          method: 'POST',
          body: JSON.stringify({
            guardianId: guardian.id,
            relation: form.relation.trim(),
            isPrimary: form.isPrimary,
          }),
        });
      } catch (linkError) {
        setCreatedGuardianId(guardian.id);
        setApiError(
          `The guardian was saved, but linking them to the student failed: ${ApiError.getStandardErrorMessage(
            linkError,
          )} A guardian only appears in this school once linked to a student, so open the student's profile and link them there.`,
        );
        return;
      }

      showFeedback('SUCCESS', 'Guardian added and linked to the student.');
      router.push(`/dashboard/guardians/${guardian.id}`);
    } catch (error) {
      setApiError(ApiError.getStandardErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  if (!canManage) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader
          badge="Students & families"
          title="Add guardian"
          description="Register a parent or guardian and link them to a student."
        />
        <Card>
          <CardContent className="p-0">
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="Not available for your role"
              description="Only a school administrator, principal or receptionist can add guardians."
              actionButton={
                <Button variant="outline" onClick={() => router.push('/dashboard/guardians')}>
                  Back to guardians
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Students & families"
        title="Add guardian"
        description="Register a parent or guardian and link them to a student in this school."
      >
        <Link
          href="/dashboard/guardians"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to guardians
        </Link>
      </PageHeader>

      {apiError && (
        <Alert type="error" title="Could not finish adding this guardian">
          {apiError}
        </Alert>
      )}

      <Card>
        <CardContent className="p-4 sm:p-6">
          <form onSubmit={submit} className="space-y-6" noValidate>
            <FormSection
              title="Guardian details"
              description="The phone number must be unique - it is how attendance alerts reach the guardian."
            >
              <FormGrid>
                <Input
                  label="First name"
                  required
                  value={form.firstName}
                  error={errors.firstName}
                  onChange={(event) => update('firstName', event.target.value)}
                  placeholder="e.g. Sarah"
                />
                <Input
                  label="Last name"
                  required
                  value={form.lastName}
                  error={errors.lastName}
                  onChange={(event) => update('lastName', event.target.value)}
                  placeholder="e.g. Johnson"
                />
                <Input
                  label="Email address"
                  type="email"
                  value={form.email}
                  error={errors.email}
                  onChange={(event) => update('email', event.target.value)}
                  leftIcon={<Mail className="h-4 w-4" />}
                  placeholder="e.g. sarah.johnson@email.com"
                  helperText="Optional. Used for parent portal access and email alerts."
                />
                <Input
                  label="Phone number"
                  type="tel"
                  required
                  value={form.phone}
                  error={errors.phone}
                  onChange={(event) => update('phone', event.target.value)}
                  leftIcon={<Phone className="h-4 w-4" />}
                  placeholder="+233 20 000 0000"
                  helperText="Required and must not belong to another guardian."
                />
              </FormGrid>
              <Input
                label="Address"
                value={form.address}
                onChange={(event) => update('address', event.target.value)}
                leftIcon={<MapPin className="h-4 w-4" />}
                placeholder="Residential address"
                helperText="Optional."
              />
            </FormSection>

            <FormSection
              title="Link to a student"
              description="A guardian only appears in this school's directory once they are linked to a student."
            >
              <StudentPicker
                value={form.studentId}
                onChange={(studentId) => update('studentId', studentId)}
                error={errors.studentId}
              />
              <FormGrid>
                <Input
                  label="Relationship"
                  required
                  value={form.relation}
                  error={errors.relation}
                  onChange={(event) => update('relation', event.target.value)}
                  placeholder="e.g. Mother, Father, Uncle"
                />
                <div className="flex items-center gap-2 pt-6">
                  <input
                    id="guardian-is-primary"
                    type="checkbox"
                    className="h-4 w-4 rounded border-input text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
                    checked={form.isPrimary}
                    onChange={(event) => update('isPrimary', event.target.checked)}
                  />
                  <Label htmlFor="guardian-is-primary">Primary guardian for this student</Label>
                </div>
              </FormGrid>
            </FormSection>

            <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-end">
              <Button variant="outline" onClick={() => router.push('/dashboard/guardians')}>
                Cancel
              </Button>
              <Button
                type="submit"
                isLoading={submitting}
                disabled={Boolean(createdGuardianId)}
                leftIcon={<Save className="h-4 w-4" />}
              >
                Save guardian
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function StudentPicker({
  value,
  onChange,
  error,
  excludeIds = [],
}: {
  value: string;
  onChange: (studentId: string) => void;
  error?: string;
  excludeIds?: string[];
}) {
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [selected, setSelected] = useState<StudentOption | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const excludeKey = excludeIds.join(',');

  const load = useCallback(
    async (search: string) => {
      setLoading(true);
      setLoadError('');
      try {
        const params = new URLSearchParams({ page: '1', limit: '50' });
        if (search) params.set('search', search);
        const result = await apiFetch(`/students?${params.toString()}`);
        const items: StudentOption[] = Array.isArray(result?.items) ? result.items : [];
        const excluded = excludeKey ? excludeKey.split(',') : [];
        setStudents(items.filter((student) => !excluded.includes(student.id)));
      } catch (err) {
        setStudents([]);
        setLoadError(ApiError.getStandardErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [excludeKey],
  );

  useEffect(() => {
    load(query);
  }, [load, query]);

  const options = useMemo(() => {
    const list = [...students];
    if (selected && !list.some((student) => student.id === selected.id)) {
      list.unshift(selected);
    }
    return list.map((student) => ({
      value: student.id,
      label: `${student.firstName} ${student.lastName}`.trim(),
      description: [student.studentNumber, student.currentEnrollment?.class?.name]
        .filter(Boolean)
        .join(' · '),
      keywords: student.studentNumber,
    }));
  }, [students, selected]);

  return (
    <div className="space-y-2">
      <SearchField
        value={query}
        onValueChange={setQuery}
        debounceMs={300}
        placeholder="Search students by name or student number"
        aria-label="Search students"
      />
      <Select
        label="Student"
        required
        value={value}
        error={error}
        loading={loading}
        searchable
        placeholder="Select a student"
        emptyMessage={query ? 'No students match this search.' : 'No students available.'}
        options={options}
        onChange={(event) => {
          const nextId = event.target.value;
          onChange(nextId);
          setSelected(students.find((student) => student.id === nextId) ?? null);
        }}
      />
      {loadError && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {loadError}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Showing up to 50 matches. Type a name or student number to narrow the list.
      </p>
    </div>
  );
}
