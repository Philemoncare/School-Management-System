'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Megaphone, Save, Loader2 } from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Input, Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

interface AcademicYearOption {
  id: string;
  name: string;
  code?: string | null;
  isCurrent?: boolean;
}

function inputDate(date: Date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

function addDays(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

function startOfDay(value: string) {
  return new Date(`${value}T00:00:00`).toISOString();
}

function endOfDay(value: string) {
  return new Date(`${value}T23:59:59`).toISOString();
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export default function NewCampaignPage() {
  const router = useRouter();
  const [years, setYears] = useState<AcademicYearOption[]>([]);
  const [yearsLoading, setYearsLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [openImmediately, setOpenImmediately] = useState(true);
  const [form, setForm] = useState({
    academicYearId: '',
    name: '',
    slug: '',
    description: '',
    startDate: inputDate(new Date()),
    endDate: inputDate(addDays(90)),
    applicationOpenDate: inputDate(new Date()),
    applicationCloseDate: inputDate(addDays(60)),
    applicationFee: '',
    instructions: '',
  });

  useEffect(() => {
    let cancelled = false;
    apiFetch('/academic-years')
      .then((data) => {
        if (cancelled) return;
        const list: AcademicYearOption[] = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
        setYears(list);
        const active = list.find((year) => year.isCurrent) ?? list[0];
        if (active) setForm((previous) => ({ ...previous, academicYearId: active.id }));
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Could not load academic years.');
      })
      .finally(() => {
        if (!cancelled) setYearsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const yearOptions = useMemo(
    () =>
      years.map((year) => ({
        value: year.id,
        label: year.name,
        description: year.code || undefined,
      })),
    [years],
  );

  function updateName(value: string) {
    setForm((previous) => ({
      ...previous,
      name: value,
      slug: slugTouched ? previous.slug : slugify(value),
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!form.academicYearId) {
      setError('Select the academic year this intake belongs to.');
      return;
    }
    if (!form.name.trim() || !form.slug.trim()) {
      setError('Enter a campaign name and URL slug.');
      return;
    }
    if (!form.startDate || !form.endDate || !form.applicationOpenDate || !form.applicationCloseDate) {
      setError('All campaign and application dates are required.');
      return;
    }
    setLoading(true);

    try {
      const created = await apiFetch('/admissions/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: form.academicYearId,
          name: form.name.trim(),
          slug: slugify(form.slug),
          description: form.description.trim() || undefined,
          startDate: startOfDay(form.startDate),
          endDate: endOfDay(form.endDate),
          applicationOpenDate: startOfDay(form.applicationOpenDate),
          applicationCloseDate: endOfDay(form.applicationCloseDate),
          applicationFee: form.applicationFee.trim() === '' ? undefined : Number(form.applicationFee),
          instructions: form.instructions.trim() || undefined,
        }),
      });

      if (openImmediately && created?.id) {
        try {
          await apiFetch(`/admissions/campaigns/${created.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'OPEN' }),
          });
        } catch (publishError: any) {
          setError(
            `Campaign was saved as a draft, but could not be opened yet: ${
              publishError?.message || 'check its dates and try again from the campaigns list.'
            }`,
          );
          setLoading(false);
          return;
        }
      }

      router.push('/dashboard/admissions/campaigns');
    } catch (err: any) {
      setError(err?.message || 'Failed to create campaign.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/admissions/campaigns"
          className="rounded-xl border border-warm-200 bg-card p-2.5 text-warm-600 transition-colors hover:text-charcoal-900"
          aria-label="Back to campaigns"
        >
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-2.5">
            <Megaphone className="text-forest-700" /> Create Admission Campaign
          </h1>
          <p className="mt-0.5 text-xs font-medium text-warm-500 sm:text-sm">
            Set up an intake window so prospective families can apply online or through the front desk.
          </p>
        </div>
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
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Campaign details</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Academic year *"
              value={form.academicYearId}
              onChange={(event) => setForm({ ...form, academicYearId: event.target.value })}
              options={yearOptions}
              placeholder={yearsLoading ? 'Loading academic years…' : 'Select academic year'}
              loading={yearsLoading}
              helperText={years.length === 0 && !yearsLoading ? 'Create an academic year in Academics first.' : undefined}
            />
            <Input
              label="URL slug *"
              required
              placeholder="e.g. 2026-2027-intake"
              value={form.slug}
              onChange={(event) => {
                setSlugTouched(true);
                setForm({ ...form, slug: event.target.value });
              }}
              helperText="Used in the public application link. Lowercase letters, numbers and hyphens."
            />
            <div className="sm:col-span-2">
              <Input
                label="Campaign name *"
                required
                placeholder="e.g. 2026/2027 Academic Year Intake"
                value={form.name}
                onChange={(event) => updateName(event.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Input
                label="Description"
                as="textarea"
                rows={3}
                placeholder="Short summary shown to applicants on the public portal."
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
            </div>
          </div>
        </div>

        <div className="space-y-4 border-t border-warm-100 pt-6">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Schedule</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Campaign starts *"
              type="date"
              required
              value={form.startDate}
              onChange={(event) => setForm({ ...form, startDate: event.target.value })}
            />
            <Input
              label="Campaign ends *"
              type="date"
              required
              value={form.endDate}
              onChange={(event) => setForm({ ...form, endDate: event.target.value })}
            />
            <Input
              label="Applications open *"
              type="date"
              required
              value={form.applicationOpenDate}
              onChange={(event) => setForm({ ...form, applicationOpenDate: event.target.value })}
            />
            <Input
              label="Applications close *"
              type="date"
              required
              value={form.applicationCloseDate}
              onChange={(event) => setForm({ ...form, applicationCloseDate: event.target.value })}
              helperText="The public link stops accepting submissions after this day."
            />
          </div>
        </div>

        <div className="space-y-4 border-t border-warm-100 pt-6">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Fees & guidance</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Application fee"
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={form.applicationFee}
              onChange={(event) => setForm({ ...form, applicationFee: event.target.value })}
              helperText="Optional. Charged in the school's configured currency."
            />
            <div className="sm:col-span-2">
              <Input
                label="Application instructions"
                as="textarea"
                rows={4}
                placeholder="Documents to bring, assessment dates, or other guidance for families."
                value={form.instructions}
                onChange={(event) => setForm({ ...form, instructions: event.target.value })}
              />
            </div>
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-warm-200 bg-ivory-50 p-4">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-forest-700"
            checked={openImmediately}
            onChange={(event) => setOpenImmediately(event.target.checked)}
          />
          <span>
            <span className="block text-xs font-bold text-charcoal-900">Open for applications immediately</span>
            <span className="mt-0.5 block text-[11px] font-medium text-warm-500">
              Leave unchecked to keep the campaign as a draft until you are ready to publish it.
            </span>
          </span>
        </label>

        <div className="flex flex-col justify-end gap-3 border-t border-warm-100 pt-4 sm:flex-row">
          <Link
            href="/dashboard/admissions/campaigns"
            className="rounded-xl border border-warm-200 px-5 py-2.5 text-center text-xs font-bold text-warm-600 transition-colors hover:bg-warm-50"
          >
            Cancel
          </Link>
          <Button
            type="submit"
            isLoading={loading}
            disabled={yearsLoading || years.length === 0}
            leftIcon={loading ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          >
            Create Campaign
          </Button>
        </div>
      </form>
    </div>
  );
}
