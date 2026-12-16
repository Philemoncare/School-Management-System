'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { ArrowLeft, Save } from 'lucide-react';

export default function NewSupplierPage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    code: '',
    contactName: '',
    email: '',
    phone: '',
    address: '',
    categories: '',
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');

    if (!form.name.trim() || !form.code.trim()) {
      setError('Supplier name and code are required.');
      return;
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError('Enter a valid email address or leave the field empty.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/procurement/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          contactName: form.contactName.trim() || undefined,
          email: form.email.trim() || undefined,
          phone: form.phone.trim() || undefined,
          address: form.address.trim() || undefined,
          categories: form.categories
            .split(',')
            .map((entry) => entry.trim())
            .filter(Boolean),
        }),
      });
      showFeedback('SUCCESS', 'Supplier registered.');
      router.push('/procurement/suppliers');
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        badge="Procurement"
        title="Add supplier"
        description="Register a vendor or service provider the school can order from."
        actions={
          <Link href="/procurement/suppliers">
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft size={14} />}>
              Back to suppliers
            </Button>
          </Link>
        }
      />

      <form onSubmit={submit}>
        <Card variant="plain">
          <CardHeader>
            <CardTitle>Supplier details</CardTitle>
            <CardDescription>
              The code must be unique within your school.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert type="error">{error}</Alert>}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Company name *"
                required
                placeholder="e.g. Modern Office Supplies Ltd"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
              <Input
                label="Supplier code *"
                required
                placeholder="e.g. SUP-001"
                value={form.code}
                onChange={(event) => setForm({ ...form, code: event.target.value })}
              />
              <Input
                label="Contact person"
                placeholder="e.g. Ama Mensah"
                value={form.contactName}
                onChange={(event) => setForm({ ...form, contactName: event.target.value })}
              />
              <Input
                label="Email"
                type="email"
                placeholder="sales@company.com"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
              />
              <Input
                label="Phone"
                type="tel"
                placeholder="+233 …"
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
              />
              <Input
                label="Categories"
                placeholder="Stationery, ICT, Furniture"
                helperText="Comma separated."
                value={form.categories}
                onChange={(event) => setForm({ ...form, categories: event.target.value })}
              />
            </div>

            <Input
              as="textarea"
              rows={3}
              label="Address"
              placeholder="Full business address"
              value={form.address}
              onChange={(event) => setForm({ ...form, address: event.target.value })}
            />
          </CardContent>
        </Card>

        <div className="mt-6 flex justify-end gap-2">
          <Link href="/procurement/suppliers">
            <Button variant="outline" disabled={saving}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" isLoading={saving} leftIcon={<Save size={16} />}>
            Save supplier
          </Button>
        </div>
      </form>
    </div>
  );
}
