'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, UserCheck, Save, UserPlus, Info } from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Input, Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

interface Option {
  id: string;
  name: string;
  code?: string | null;
  isCurrent?: boolean;
  isActive?: boolean;
}

export default function NewApplicationPage() {
  const router = useRouter();
  const [years, setYears] = useState<Option[]>([]);
  const [classes, setClasses] = useState<Option[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    academicYearId: '',
    classId: '',
    campaignId: '',
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '',
    gender: 'MALE',
    guardianFirstName: '',
    guardianLastName: '',
    guardianRelationship: 'Parent',
    guardianPhone: '',
    guardianEmail: '',
  });

  useEffect(() => {
    let cancelled = false;
    async function loadOptions() {
      setOptionsLoading(true);
      try {
        const [yearData, classData, campaignData] = await Promise.all([
          apiFetch('/academic-years'),
          apiFetch('/classes'),
          apiFetch('/admissions/campaigns'),
        ]);
        if (cancelled) return;
        const yearList: Option[] = Array.isArray(yearData) ? yearData : yearData?.items ?? [];
        const classList: Option[] = Array.isArray(classData) ? classData : classData?.items ?? [];
        const campaignList: any[] = Array.isArray(campaignData) ? campaignData : campaignData?.items ?? [];
        setYears(yearList);
        setClasses(classList.filter((item) => item.isActive !== false));
        setCampaigns(campaignList);
        const activeYear = yearList.find((year) => year.isCurrent) ?? yearList[0];
        if (activeYear) {
          setForm((previous) => ({ ...previous, academicYearId: activeYear.id }));
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Could not load academic setup and campaigns.');
      } finally {
        if (!cancelled) setOptionsLoading(false);
      }
    }
    loadOptions();
    return () => {
      cancelled = true;
    };
  }, []);

  const yearOptions = useMemo(
    () => years.map((year) => ({ value: year.id, label: year.name, description: year.code || undefined })),
    [years],
  );
  const classOptions = useMemo(
    () => classes.map((item) => ({ value: item.id, label: item.name, description: item.code || undefined })),
    [classes],
  );
  const campaignOptions = useMemo(() => {
    const matching = campaigns.filter(
      (campaign) => !form.academicYearId || campaign.academicYearId === form.academicYearId,
    );
    return [
      { value: '', label: 'Front desk / walk-in (no campaign)' },
      ...matching.map((campaign) => ({
        value: campaign.id,
        label: campaign.name,
        description: String(campaign.status || '').replace(/_/g, ' '),
      })),
    ];
  }, [campaigns, form.academicYearId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!form.academicYearId || !form.classId) {
      setError('Select the academic year and the class being applied for.');
      return;
    }
    if (!form.dateOfBirth) {
      setError('Enter the applicant date of birth.');
      return;
    }
    setLoading(true);

    try {
      const payload: Record<string, unknown> = {
        academicYearId: form.academicYearId,
        classId: form.classId,
        firstName: form.firstName.trim(),
        middleName: form.middleName.trim() || undefined,
        lastName: form.lastName.trim(),
        dateOfBirth: new Date(`${form.dateOfBirth}T00:00:00`).toISOString(),
        gender: form.gender,
        guardianFirstName: form.guardianFirstName.trim(),
        guardianLastName: form.guardianLastName.trim(),
        guardianRelationship: form.guardianRelationship.trim(),
        guardianPhone: form.guardianPhone.trim(),
      };
      if (form.campaignId) payload.campaignId = form.campaignId;
      if (form.guardianEmail.trim()) payload.guardianEmail = form.guardianEmail.trim();

      const created = await apiFetch('/admissions/applications', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      router.push(created?.id ? `/dashboard/admissions/applications/${created.id}` : '/dashboard/admissions/applications');
    } catch (err: any) {
      setError(err?.message || 'Failed to record application.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/admissions/applications"
          className="rounded-xl border border-warm-200 bg-card p-2.5 text-warm-600 transition-colors hover:text-charcoal-900"
          aria-label="Back to applications"
        >
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-2.5">
            <UserCheck className="text-forest-700" /> Record Admission Application
          </h1>
          <p className="mt-0.5 text-xs font-medium text-warm-500 sm:text-sm">
            Register a prospective student for review, offer and enrollment.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-forest-200 bg-forest-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Info size={18} className="mt-0.5 shrink-0 text-forest-700" />
          <div>
            <p className="text-xs font-bold text-forest-900">This does not create a student record yet</p>
            <p className="mt-0.5 text-[11px] font-medium text-forest-800/80">
              The applicant enters the admissions pipeline (review → decision → offer → acceptance → final enrollment).
              If the child has already been admitted or is transferring in and should be enrolled immediately,{' '}
              <Link href="/dashboard/students/new" className="font-bold underline">
                add the student directly
              </Link>
              .
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/students/new"
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-forest-300 bg-card px-3.5 py-2 text-[11px] font-bold text-forest-700 transition-colors hover:bg-forest-100"
        >
          <UserPlus size={14} /> Add enrolled student
        </Link>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-xs font-semibold text-danger-700 sm:text-sm"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6 rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-8">
        <div className="space-y-4">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Placement</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Select
              label="Academic year *"
              value={form.academicYearId}
              onChange={(event) => setForm({ ...form, academicYearId: event.target.value, campaignId: '' })}
              options={yearOptions}
              placeholder={optionsLoading ? 'Loading…' : 'Select academic year'}
              loading={optionsLoading}
            />
            <Select
              label="Class applying for *"
              value={form.classId}
              onChange={(event) => setForm({ ...form, classId: event.target.value })}
              options={classOptions}
              placeholder={optionsLoading ? 'Loading…' : 'Select class'}
              loading={optionsLoading}
            />
            <Select
              label="Intake campaign"
              value={form.campaignId}
              onChange={(event) => setForm({ ...form, campaignId: event.target.value })}
              options={campaignOptions}
              placeholder="Front desk / walk-in"
            />
          </div>
        </div>

        <div className="space-y-4 border-t border-warm-100 pt-6">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Applicant details</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Applicant first name *"
              required
              placeholder="e.g. Yaw"
              value={form.firstName}
              onChange={(event) => setForm({ ...form, firstName: event.target.value })}
            />
            <Input
              label="Applicant last name *"
              required
              placeholder="e.g. Mensah"
              value={form.lastName}
              onChange={(event) => setForm({ ...form, lastName: event.target.value })}
            />
            <Input
              label="Middle name"
              placeholder="Optional"
              value={form.middleName}
              onChange={(event) => setForm({ ...form, middleName: event.target.value })}
            />
            <Input
              label="Date of birth *"
              type="date"
              required
              value={form.dateOfBirth}
              onChange={(event) => setForm({ ...form, dateOfBirth: event.target.value })}
            />
            <Select
              label="Gender *"
              value={form.gender}
              onChange={(event) => setForm({ ...form, gender: event.target.value })}
              options={[
                { value: 'MALE', label: 'Male' },
                { value: 'FEMALE', label: 'Female' },
              ]}
            />
          </div>
        </div>

        <div className="space-y-4 border-t border-warm-100 pt-6">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Parent or guardian</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Guardian first name *"
              required
              placeholder="e.g. John"
              value={form.guardianFirstName}
              onChange={(event) => setForm({ ...form, guardianFirstName: event.target.value })}
            />
            <Input
              label="Guardian last name *"
              required
              placeholder="e.g. Mensah"
              value={form.guardianLastName}
              onChange={(event) => setForm({ ...form, guardianLastName: event.target.value })}
            />
            <Input
              label="Relationship *"
              required
              placeholder="e.g. Father, Mother, Guardian"
              value={form.guardianRelationship}
              onChange={(event) => setForm({ ...form, guardianRelationship: event.target.value })}
            />
            <Input
              label="Guardian phone *"
              required
              placeholder="e.g. +233 24 111 2222"
              value={form.guardianPhone}
              onChange={(event) => setForm({ ...form, guardianPhone: event.target.value })}
              helperText="Required for SMS updates and enrollment contact."
            />
            <div className="sm:col-span-2">
              <Input
                label="Guardian email"
                type="email"
                placeholder="guardian@example.com"
                value={form.guardianEmail}
                onChange={(event) => setForm({ ...form, guardianEmail: event.target.value })}
                helperText="Optional. Used for email updates and performance reports."
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-end gap-3 border-t border-warm-100 pt-4 sm:flex-row">
          <Link
            href="/dashboard/admissions/applications"
            className="rounded-xl border border-warm-200 px-5 py-2.5 text-center text-xs font-bold text-warm-600 transition-colors hover:bg-warm-50"
          >
            Cancel
          </Link>
          <Button type="submit" isLoading={loading} leftIcon={<Save size={16} />}>
            Submit Application
          </Button>
        </div>
      </form>
    </div>
  );
}
