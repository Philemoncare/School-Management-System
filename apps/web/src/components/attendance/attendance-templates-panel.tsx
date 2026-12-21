'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { showFeedback } from '@/components/layout/global-feedback';
import { Loader2, RotateCcw, Save } from 'lucide-react';

const EVENT_LABELS: Record<string, string> = {
  CLOCK_IN: 'Clock-in',
  LATE: 'Late arrival',
  ABSENT: 'Absence',
  EXCUSED: 'Excused absence',
  CLOCK_OUT: 'Clock-out',
  CORRECTED: 'Correction',
  REPEATED_ABSENCE: 'Repeated absence concern',
};

export default function AttendanceTemplatesPanel({ canManage }: { canManage: boolean }) {
  const [payload, setPayload] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [event, setEvent] = useState('CLOCK_IN');
  const [channel, setChannel] = useState('SMS');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');

  const current = useMemo(() => {
    return (payload?.templates || []).find(
      (row: any) => row.event === event && row.channel === channel,
    );
  }, [payload, event, channel]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setPayload(await apiFetch('/attendance/notifications/templates'));
    } catch (err: any) {
      setError(err?.message || 'Could not load notification templates.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (current) {
      setSubject(current.subject || '');
      setBody(current.body || '');
    }
  }, [current]);

  async function save() {
    if (!canManage) return;
    setSaving(true);
    try {
      await apiFetch(`/attendance/notifications/templates/${event}/${channel}`, {
        method: 'PUT',
        body: JSON.stringify({ subject: subject.trim(), body: body.trim() }),
      });
      showFeedback('SUCCESS', 'Notification template saved.');
      await load();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not save the template.');
    } finally {
      setSaving(false);
    }
  }

  async function resetTemplate() {
    if (!canManage) return;
    if (
      !(await confirmAction({
        title: 'Reset this template?',
        description: 'Reset this template to the built-in default?',
        confirmLabel: 'Reset template',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/attendance/notifications/templates/${event}/${channel}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Template reset to default.');
      await load();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not reset the template.');
    } finally {
      setSaving(false);
    }
  }

  function applyDefault() {
    if (!current?.defaults) return;
    const defaults = current.defaults[payload?.languages?.[0] || 'en'];
    if (defaults) {
      setSubject(defaults.subject);
      setBody(defaults.body);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-4 text-xs font-semibold text-warm-500">
        <Loader2 size={14} className="animate-spin" /> Loading templates…
      </div>
    );
  }
  if (error) {
    return <p className="p-4 text-xs font-semibold text-danger-700">{error}</p>;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Select label="Attendance event" value={event} onChange={(e) => setEvent(e.target.value)} disabled={!canManage}>
          {(payload?.events || []).map((value: string) => (
            <option key={value} value={value}>{EVENT_LABELS[value] || value}</option>
          ))}
        </Select>
        <Select label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)} disabled={!canManage}>
          {(payload?.channels || []).map((value: string) => (
            <option key={value} value={value}>{value === 'IN_APP' ? 'In-app' : value}</option>
          ))}
        </Select>
      </div>

      <Input
        label="Subject (email / in-app title)"
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        disabled={!canManage}
      />
      <div>
        <label className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
          Message template
        </label>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={!canManage}
          rows={4}
          className="mt-1.5 w-full rounded-2xl border border-warm-200 bg-card px-3 py-2 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500 disabled:opacity-60"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-warm-500">
        <span>Variables:</span>
        {(payload?.variables || []).map((variable: string) => (
          <button
            key={variable}
            type="button"
            disabled={!canManage}
            onClick={() => setBody((prev) => `${prev}{{${variable}}}`)}
            className="rounded-full border border-warm-200 bg-ivory-50 px-2 py-0.5 font-mono text-[10px] text-warm-700 hover:border-forest-300 disabled:opacity-60"
          >
            {`{{${variable}}}`}
          </button>
        ))}
      </div>

      {current && (
        <p className="text-[11px] font-medium text-warm-500">
          {current.isCustom ? `Custom template active (version ${current.version})` : 'Using the built-in default template.'}
        </p>
      )}

      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void save()} disabled={saving} leftIcon={saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}>
            Save template
          </Button>
          <Button size="sm" variant="outline" onClick={applyDefault} disabled={saving}>
            Load default text
          </Button>
          <Button size="sm" variant="outline" onClick={() => void resetTemplate()} disabled={saving || !current?.isCustom} leftIcon={<RotateCcw size={13} />}>
            Reset to default
          </Button>
        </div>
      )}
    </div>
  );
}
