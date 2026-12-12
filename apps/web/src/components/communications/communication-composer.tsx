'use client';

import { Select } from '@/components/ui/input';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Send,
  Users,
  MessageSquare,
  Mail,
  Smartphone,
  Save,
  Eye,
  X,
  Plus,
  Target,
  AlertCircle,
  Loader2,
  LayoutTemplate,
  BookmarkPlus,
  Sparkles,
  Check,
  Search,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import { renderTemplateText } from '@/lib/message-templates';

const AUDIENCE_LABELS: Record<string, string> = {
  ALL: 'All community',
  STUDENTS: 'Students',
  PARENTS: 'Guardians',
  TEACHERS: 'Teachers',
  STAFF: 'Staff',
};

const CATEGORY_LABELS: Record<string, string> = {
  ALL: 'All',
  GENERAL: 'General',
  WELCOME: 'Welcome',
  FEES: 'Fees',
  ATTENDANCE: 'Attendance',
  EXAMS: 'Exams',
  EVENTS: 'Events',
  HEALTH: 'Health',
  TRANSPORT: 'Transport',
  DISCIPLINE: 'Discipline',
  HOLIDAYS: 'Holidays',
  REMINDERS: 'Reminders',
  EMERGENCY: 'Emergency',
};

function audiencePayload(config: {
  type: string;
  classId?: string;
  sectionId?: string;
}): { type: string; classId?: string; sectionId?: string } {
  if (config.type === 'PARENTS') {
    return config.classId
      ? { type: 'CLASS', classId: config.classId, sectionId: config.sectionId }
      : { type: 'ALL' };
  }
  if (config.type === 'STUDENTS') {
    return config.classId
      ? { type: 'CLASS', classId: config.classId, sectionId: config.sectionId }
      : { type: 'STUDENTS' };
  }
  return { type: config.type };
}

function estimateSegments(content: string): number {
  const text = content.trim();
  if (!text) return 0;
  // A pragmatic GSM-7 estimate. The API returns the exact count in preview.
  return Math.max(1, Math.ceil(text.length / 160));
}

export function CommunicationComposer({
  onCancel,
  onSuccess,
}: {
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const [step, setStep] = useState(1);
  const [savingDraft, setSavingDraft] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [classes, setClasses] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [audienceCount, setAudienceCount] = useState<number | null>(null);
  const [guardianPreview, setGuardianPreview] = useState<any>(null);
  const [audienceLoading, setAudienceLoading] = useState(false);
  const [templates, setTemplates] = useState<any[]>([]);
  const [templateCategories, setTemplateCategories] = useState<Array<{ id: string; label: string }>>([]);
  const [schoolName, setSchoolName] = useState('');
  const [templateFilter, setTemplateFilter] = useState('ALL');
  const [templateSearch, setTemplateSearch] = useState('');
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [templatesError, setTemplatesError] = useState('');
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateSaving, setTemplateSaving] = useState(false);
  const [formData, setFormData] = useState({
    title: '',
    subject: '',
    content: '',
    priority: 'NORMAL',
    channels: ['IN_APP'] as string[],
    audienceConfig: { type: 'PARENTS' } as { type: string; classId?: string; sectionId?: string },
  });

  const channels = [
    { id: 'IN_APP', label: 'In-App', icon: MessageSquare },
    { id: 'EMAIL', label: 'Email', icon: Mail },
    { id: 'SMS', label: 'SMS', icon: Smartphone },
    { id: 'WEBSOCKET', label: 'Realtime (Push)', icon: Send },
  ];

  useEffect(() => {
    apiFetch('/classes')
      .then((data) => setClasses(Array.isArray(data) ? data : []))
      .catch(() => setClasses([]));
  }, []);

  const loadTemplates = useCallback(async () => {
    setTemplatesLoading(true);
    setTemplatesError('');
    try {
      const data = await apiFetch('/communications/templates');
      setSchoolName(data?.schoolName ?? '');
      setTemplateCategories(
        Array.isArray(data?.categories) ? data.categories : [],
      );
      setTemplates([
        ...(Array.isArray(data?.custom) ? data.custom : []),
        ...(Array.isArray(data?.system) ? data.system : []),
      ]);
    } catch (err: any) {
      setTemplates([]);
      setTemplatesError(err?.message || 'Templates could not be loaded.');
    } finally {
      setTemplatesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    if (!formData.audienceConfig.classId) {
      setSections([]);
      return;
    }
    apiFetch(`/sections/by-class/${formData.audienceConfig.classId}`)
      .then((data) => setSections(Array.isArray(data) ? data : []))
      .catch(() => setSections([]));
  }, [formData.audienceConfig.classId]);

  useEffect(() => {
    let cancelled = false;
    const timeout = setTimeout(async () => {
      setAudienceLoading(true);
      try {
        const audience = audiencePayload(formData.audienceConfig);
        if (formData.audienceConfig.type === 'PARENTS') {
          // Guardians are addressed through their stored contact details, not
          // through User accounts, so this counts the real reachable people.
          const activeChannels = formData.channels.filter((channel) =>
            ['SMS', 'EMAIL', 'IN_APP'].includes(channel),
          );
          const params = new URLSearchParams({
            type: audience.type,
            channels: activeChannels.join(','),
          });
          if (audience.classId) params.set('classId', audience.classId);
          if (audience.sectionId) params.set('sectionId', audience.sectionId);
          const result = await apiFetch(`/communications/guardians/audience?${params.toString()}`);
          if (!cancelled) {
            setGuardianPreview(result ?? null);
            setAudienceCount(typeof result?.guardians === 'number' ? result.guardians : null);
          }
          return;
        }
        const params = new URLSearchParams({ type: audience.type });
        if (audience.classId) params.set('classId', audience.classId);
        if (audience.sectionId) params.set('sectionId', audience.sectionId);
        const result = await apiFetch(`/communications/audience-preview?${params.toString()}`);
        if (!cancelled) {
          setGuardianPreview(null);
          setAudienceCount(typeof result?.count === 'number' ? result.count : null);
        }
      } catch {
        if (!cancelled) setAudienceCount(null);
      } finally {
        if (!cancelled) setAudienceLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [
    formData.audienceConfig.type,
    formData.audienceConfig.classId,
    formData.audienceConfig.sectionId,
    formData.channels,
  ]);

  const visibleTemplates = useMemo(() => {
    const term = templateSearch.trim().toLowerCase();
    return templates.filter((template) => {
      if (templateFilter !== 'ALL' && template.category !== templateFilter) return false;
      if (!term) return true;
      return `${template.name} ${template.description || ''} ${template.content}`
        .toLowerCase()
        .includes(term);
    });
  }, [templates, templateFilter, templateSearch]);

  const smsSegments = useMemo(() => estimateSegments(formData.content), [formData.content]);

  function applyTemplate(template: any) {
    const rendered = renderTemplateText(template?.content, { schoolName });
    const renderedSubject = renderTemplateText(template?.subject, { schoolName });
    setFormData((previous) => ({
      ...previous,
      title: previous.title || template.name,
      subject: renderedSubject || previous.subject,
      content: rendered,
      channels:
        Array.isArray(template.channels) && template.channels.length > 0
          ? template.channels.filter((channel: string) =>
              ['SMS', 'EMAIL', 'IN_APP'].includes(channel),
            )
          : previous.channels,
    }));
    setActiveTemplateId(template.id);
    setError('');
  }

  async function saveAsTemplate() {
    if (templateSaving) return;
    if (!formData.content.trim()) {
      setError('Write or choose a message before saving it as a template.');
      return;
    }
    if (!templateName.trim()) {
      setError('Give the template a name.');
      return;
    }
    setTemplateSaving(true);
    setError('');
    try {
      const created = await apiFetch('/communications/templates', {
        method: 'POST',
        body: JSON.stringify({
          name: templateName.trim(),
          content: formData.content.trim(),
          subject: formData.subject.trim() || undefined,
          channels: (() => {
            const selected = formData.channels.filter((channel) =>
              ['SMS', 'EMAIL', 'IN_APP'].includes(channel),
            );
            return selected.length > 0 ? selected : ['IN_APP'];
          })(),
        }),
      });
      setTemplates((previous) => [created, ...previous]);
      setShowSaveTemplate(false);
      setTemplateName('');
      showFeedback('SUCCESS', 'Template saved to your school library.');
    } catch (err: any) {
      setError(err?.message || 'The template could not be saved.');
    } finally {
      setTemplateSaving(false);
    }
  }

  function handleChannelToggle(channelId: string) {
    setFormData((prev) => ({
      ...prev,
      channels: prev.channels.includes(channelId)
        ? prev.channels.filter((c) => c !== channelId)
        : [...prev.channels, channelId],
    }));
  }

  const guardianChannels = formData.channels.filter((channel) =>
    ['SMS', 'EMAIL', 'IN_APP'].includes(channel),
  );
  const isGuardianAudience = formData.audienceConfig.type === 'PARENTS';

  function validate(): string {
    if (!formData.title.trim() && !isGuardianAudience) return 'Enter an internal reference title.';
    if (!formData.content.trim()) return 'Enter the message content.';
    if (formData.channels.length === 0) return 'Select at least one delivery channel.';
    if (isGuardianAudience && guardianChannels.length === 0) {
      return 'Guardians can receive SMS, Email, or In-App messages. Select at least one of those channels.';
    }
    return '';
  }

  async function sendGuardianMessage() {
    if (audienceCount === 0) {
      throw new Error(
        'No guardian in this audience has a phone number, email address, or portal account for the channels you picked.',
      );
    }
    const result = await apiFetch('/communications/guardians', {
      method: 'POST',
      body: JSON.stringify({
        subject: formData.subject.trim() || undefined,
        content: formData.content.trim(),
        channels: guardianChannels,
        audience: audiencePayload(formData.audienceConfig),
      }),
    });
    const skipped = (result?.skipped?.sms ?? 0) + (result?.skipped?.email ?? 0) + (result?.skipped?.inApp ?? 0);
    showFeedback(
      'SUCCESS',
      `Message queued for ${result?.recipients ?? 0} guardian contact${
        result?.recipients === 1 ? '' : 's'
      }.${skipped > 0 ? ` ${skipped} guardian/channel pair(s) were skipped because the contact detail is missing.` : ''}`,
    );
    onSuccess();
  }

  function buildPayload() {
    return {
      title: formData.title.trim(),
      subject: formData.subject.trim() || undefined,
      content: formData.content.trim(),
      priority: formData.priority,
      channels: formData.channels,
      audienceConfig: audiencePayload(formData.audienceConfig),
    };
  }

  async function handleSaveDraft() {
    if (savingDraft || sending) return;
    if (formData.audienceConfig.type === 'PARENTS') {
      setError('Guardian messages are delivered immediately. Use "Send broadcast now" instead of saving a draft.');
      return;
    }
    const message = validate();
    if (message) {
      setError(message);
      return;
    }
    setSavingDraft(true);
    setError('');
    try {
      await apiFetch('/communications', { method: 'POST', body: JSON.stringify(buildPayload()) });
      showFeedback('SUCCESS', 'Broadcast saved as a draft.');
      onSuccess();
    } catch (err: any) {
      setError(err?.message || 'The draft could not be saved.');
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleSend() {
    if (sending || savingDraft) return;
    const message = validate();
    if (message) {
      setError(message);
      return;
    }
    setSending(true);
    setError('');
    try {
      if (formData.audienceConfig.type === 'PARENTS') {
        await sendGuardianMessage();
        return;
      }
      const comm = await apiFetch('/communications', {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      await apiFetch(`/communications/${comm.id}/send`, { method: 'POST' });
      showFeedback('SUCCESS', 'Broadcast queued for delivery. Delivery status will be updated in Message History as messages are sent, delivered, or fail.');
      onSuccess();
    } catch (err: any) {
      if (err?.isServiceUnconfigured?.()) {
        setError('Messaging service is not configured. Please ask your administrator to set up SMS or Email provider credentials.');
      } else if (err?.isPermissionDenied?.()) {
        setError('You do not have permission to send messages.');
      } else if (err?.isServiceUnavailable?.()) {
        setError('Messaging service is temporarily unavailable. Please try again later.');
      } else {
        setError(err?.message || 'The communication could not be sent.');
      }
    } finally {
      setSending(false);
    }
  }

  const busy = sending || savingDraft;

  return (
    <div className="mx-auto flex h-[85vh] max-w-5xl flex-col overflow-hidden rounded-3xl border border-warm-100 bg-card shadow-sm">
      <div className="flex items-center justify-between border-b border-warm-100 bg-ivory-50/50 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest-700 text-white shadow-lg shadow-sage-200">
            <Plus size={24} />
          </div>
          <div>
            <h2 className="text-xl font-semibold leading-tight text-charcoal-900">New broadcast</h2>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">
              Step {step} of 3
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close composer"
          className="rounded-full p-2 transition-colors hover:bg-warm-200"
        >
          <X size={20} className="text-warm-400" />
        </button>
      </div>

      <div className="custom-scrollbar flex-1 overflow-y-auto p-5 sm:p-8">
        {error && (
          <p
            role="alert"
            className="mb-6 flex items-center gap-2 rounded-xl bg-danger-50 p-3 text-xs font-semibold text-danger-700"
          >
            <AlertCircle size={15} /> {error}
          </p>
        )}

        {step === 1 && (
          <div className="space-y-8">
            <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
              <div className="space-y-6">
                <div>
                  <label
                    htmlFor="broadcast-title"
                    className="mb-2 ml-1 block text-[11px] font-semibold uppercase tracking-wide text-warm-400"
                  >
                    Internal reference title {isGuardianAudience ? '(optional)' : '*'}
                  </label>
                  <input
                    id="broadcast-title"
                    type="text"
                    placeholder="e.g. June fee reminder"
                    className="w-full rounded-2xl border border-warm-100 bg-ivory-50 px-5 py-3 font-bold text-charcoal-900 outline-none transition-all focus:border-forest-500 focus:ring-4 focus:ring-sage-50"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  />
                </div>
                <div>
                  <label
                    htmlFor="broadcast-subject"
                    className="mb-2 ml-1 block text-[11px] font-semibold uppercase tracking-wide text-warm-400"
                  >
                    Email subject (optional)
                  </label>
                  <input
                    id="broadcast-subject"
                    type="text"
                    placeholder="e.g. Important notice: Term 2 fees"
                    className="w-full rounded-2xl border border-warm-100 bg-ivory-50 px-5 py-3 font-bold text-charcoal-900 outline-none transition-all focus:border-forest-500 focus:ring-4 focus:ring-sage-50"
                    value={formData.subject}
                    onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-4">
                <span className="block text-[11px] font-semibold uppercase tracking-wide text-warm-400">
                  Delivery channels
                </span>
                <div className="grid grid-cols-2 gap-3">
                  {channels.map((channel) => {
                    const unsupportedForGuardians =
                      isGuardianAudience && !['SMS', 'EMAIL', 'IN_APP'].includes(channel.id);
                    return (
                      <button
                        key={channel.id}
                        type="button"
                        disabled={unsupportedForGuardians}
                        title={
                          unsupportedForGuardians
                            ? 'Guardians receive SMS, Email, or In-App messages.'
                            : undefined
                        }
                        aria-pressed={formData.channels.includes(channel.id)}
                        onClick={() => handleChannelToggle(channel.id)}
                        className={`flex items-center gap-3 rounded-2xl border p-4 transition-all ${
                          unsupportedForGuardians
                            ? 'cursor-not-allowed border-warm-100 bg-warm-50 text-warm-300 opacity-50'
                            : formData.channels.includes(channel.id)
                              ? 'border-forest-700 bg-forest-700 text-white shadow-lg shadow-sage-100'
                              : 'border-warm-100 bg-card text-warm-500 hover:border-sage-200'
                        }`}
                      >
                        <channel.icon size={20} />
                        <span className="text-[11px] font-semibold uppercase tracking-wider">
                          {channel.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-3 rounded-3xl border border-sage-100 bg-sage-50/40 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-700 text-white">
                    <LayoutTemplate size={17} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-forest-950">School message templates</p>
                    <p className="text-[11px] font-bold text-forest-800/60">
                      {templatesLoading
                        ? 'Loading your template library…'
                        : `${templates.length} ready-to-use message${templates.length === 1 ? '' : 's'}`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {templatesError && (
                    <button
                      type="button"
                      onClick={loadTemplates}
                      className="flex items-center gap-1.5 rounded-xl border border-warm-200 bg-card px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-warm-600 transition-colors hover:border-sage-300"
                    >
                      <RefreshCw size={13} /> Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowSaveTemplate((previous) => !previous)}
                    className="flex items-center gap-1.5 rounded-xl border border-forest-200 bg-card px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-forest-800 transition-colors hover:bg-sage-50"
                  >
                    <BookmarkPlus size={14} />
                    Save current
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-warm-400"
                />
                <input
                  value={templateSearch}
                  onChange={(event) => setTemplateSearch(event.target.value)}
                  placeholder="Search templates by name or message…"
                  className="w-full rounded-xl border border-warm-200 bg-card py-2 pl-9 pr-3 text-xs font-medium text-charcoal-900 placeholder:text-warm-400 outline-none focus:border-forest-600 focus:ring-2 focus:ring-forest-600/20"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['ALL', ...templateCategories.map((category) => category.id)].map((category) => (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setTemplateFilter(category)}
                    className={`rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide transition-colors ${
                      templateFilter === category
                        ? 'bg-forest-700 text-white'
                        : 'border border-warm-200 bg-card text-warm-500 hover:border-sage-300'
                    }`}
                  >
                    {CATEGORY_LABELS[category] ?? category}
                  </button>
                ))}
              </div>

              {templatesLoading ? (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <div
                      key={index}
                      className="h-[82px] animate-pulse rounded-2xl border border-warm-100 bg-card/70"
                    />
                  ))}
                </div>
              ) : templatesError ? (
                <p className="rounded-xl border border-danger-200 bg-danger-50 px-3 py-3 text-xs font-semibold text-danger-700">
                  {templatesError}
                </p>
              ) : (
                <div className="grid max-h-64 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleTemplates.map((template) => {
                    const active = activeTemplateId === template.id;
                    return (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() => applyTemplate(template)}
                        className={`rounded-2xl border p-3 text-left transition-all ${
                          active
                            ? 'border-forest-600 bg-card shadow-sm ring-1 ring-forest-200'
                            : 'border-warm-100 bg-card/70 hover:border-sage-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-forest-700">
                            {CATEGORY_LABELS[template.category] ?? template.category}
                          </span>
                          {active ? (
                            <Check size={13} className="text-forest-700" />
                          ) : template.system ? (
                            <Sparkles size={12} className="text-warm-300" />
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs font-bold leading-snug text-charcoal-900">
                          {template.name}
                        </p>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-warm-500">
                          {template.description || template.content}
                        </p>
                      </button>
                    );
                  })}
                  {visibleTemplates.length === 0 && (
                    <p className="col-span-full rounded-xl bg-card/70 p-4 text-center text-xs text-warm-500">
                      {templateSearch.trim()
                        ? 'No template matches that search.'
                        : 'No templates in this category yet. Write a message and use “Save current”.'}
                    </p>
                  )}
                </div>
              )}

              {showSaveTemplate && (
                <div className="flex flex-wrap items-end gap-2 rounded-xl border border-warm-200 bg-card p-3">
                  <div className="min-w-[220px] flex-1">
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-warm-400">
                      Template name
                    </label>
                    <input
                      value={templateName}
                      onChange={(event) => setTemplateName(event.target.value)}
                      placeholder="e.g. Our fee reminder"
                      className="w-full rounded-lg border border-warm-200 bg-ivory-50 px-3 py-2 text-xs font-semibold text-charcoal-900 outline-none focus:border-forest-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={saveAsTemplate}
                    disabled={templateSaving}
                    className="flex items-center gap-1.5 rounded-lg bg-forest-700 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-white transition-colors hover:bg-forest-800 disabled:opacity-50"
                  >
                    {templateSaving ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Sparkles size={13} />
                    )}
                    Save to library
                  </button>
                </div>
              )}

              <p className="text-[10px] font-medium text-warm-400">
                Placeholders are filled where possible; anything like [amount] or [due date] is
                left as an editing prompt for this send.
              </p>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor="broadcast-content"
                  className="ml-1 block text-[11px] font-semibold uppercase tracking-wide text-warm-400"
                >
                  Message content *
                </label>
                <span className="text-[11px] font-semibold text-warm-400">
                  {formData.content.length} chars
                  {formData.channels.includes('SMS') && smsSegments > 0
                    ? ` · ~${smsSegments} SMS segment${smsSegments === 1 ? '' : 's'}`
                    : ''}
                </span>
              </div>
              <textarea
                id="broadcast-content"
                rows={10}
                placeholder="Type your message here…"
                className="w-full resize-none rounded-xl border border-warm-100 bg-ivory-50 px-6 py-5 font-medium leading-relaxed text-charcoal-900 outline-none transition-all focus:border-forest-500 focus:ring-4 focus:ring-sage-50"
                value={formData.content}
                onChange={(e) => setFormData({ ...formData, content: e.target.value })}
              />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-8">
            <div className="flex items-start gap-6 rounded-3xl border border-sage-100 bg-sage-50 p-6 sm:p-8">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-forest-700 text-white shadow-lg shadow-sage-200">
                <Target size={24} />
              </div>
              <div>
                <h3 className="text-lg font-semibold leading-tight text-forest-950">Audience targeting</h3>
                <p className="mt-1 text-sm font-bold text-forest-800/60">
                  Select precisely who should receive this communication.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <AudienceCard
                title="Guardians"
                description="Parents and guardians, including those without a portal account"
                active={formData.audienceConfig.type === 'PARENTS'}
                onClick={() =>
                  setFormData({ ...formData, audienceConfig: { type: 'PARENTS' } })
                }
              />
              <AudienceCard
                title="Students"
                description="Students with a portal account"
                active={formData.audienceConfig.type === 'STUDENTS'}
                onClick={() =>
                  setFormData({ ...formData, audienceConfig: { type: 'STUDENTS' } })
                }
              />
              <AudienceCard
                title="Teachers"
                description="Active faculty members"
                active={formData.audienceConfig.type === 'TEACHERS'}
                onClick={() =>
                  setFormData({ ...formData, audienceConfig: { type: 'TEACHERS' } })
                }
              />
              <AudienceCard
                title="Staff"
                description="Non-teaching staff members"
                active={formData.audienceConfig.type === 'STAFF'}
                onClick={() => setFormData({ ...formData, audienceConfig: { type: 'STAFF' } })}
              />
              <AudienceCard
                title="All community"
                description="Everyone with an active membership"
                active={formData.audienceConfig.type === 'ALL'}
                onClick={() => setFormData({ ...formData, audienceConfig: { type: 'ALL' } })}
              />
            </div>

            {(formData.audienceConfig.type === 'PARENTS' ||
              formData.audienceConfig.type === 'STUDENTS') && (
              <div className="space-y-4 rounded-3xl border border-warm-100 bg-ivory-50 p-5 sm:p-6">
                <div className="flex items-center gap-2">
                  <Target size={15} className="text-forest-700" />
                  <p className="text-xs font-bold uppercase tracking-wide text-warm-600">
                    Limit to one class
                  </p>
                  <span className="text-[11px] font-medium text-warm-400">optional</span>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Select
                      label="Class"
                      value={formData.audienceConfig.classId ?? ''}
                      onChange={(event) =>
                        setFormData({
                          ...formData,
                          audienceConfig: {
                            type: formData.audienceConfig.type,
                            classId: event.target.value,
                            sectionId: '',
                          },
                        })
                      }
                      options={[
                        { value: '', label: 'All classes' },
                        ...classes.map((clazz) => ({
                          value: clazz.id,
                          label: clazz.code ? `${clazz.name} (${clazz.code})` : clazz.name,
                        })),
                      ]}
                    />
                  </div>
                  <Select
                    label="Section"
                    value={formData.audienceConfig.sectionId ?? ''}
                    disabled={!formData.audienceConfig.classId || sections.length === 0}
                    onChange={(event) =>
                      setFormData({
                        ...formData,
                        audienceConfig: {
                          ...formData.audienceConfig,
                          sectionId: event.target.value,
                        },
                      })
                    }
                    options={[
                      { value: '', label: sections.length ? 'Whole class' : 'No sections' },
                      ...sections.map((section) => ({ value: section.id, label: section.name })),
                    ]}
                  />
                </div>
                <p className="text-[11px] text-warm-500">
                  Leave the class blank to reach every{' '}
                  {formData.audienceConfig.type === 'PARENTS' ? 'guardian' : 'student'} in the
                  school.
                </p>
              </div>
            )}

            <div className="space-y-2 rounded-xl bg-ivory-50 p-4 text-xs font-semibold text-warm-600">
              <div className="flex items-center gap-2">
                {audienceLoading ? (
                  <>
                    <Loader2 size={14} className="animate-spin" /> Resolving recipients…
                  </>
                ) : audienceCount === null ? (
                  'Recipient count will be resolved when you send.'
                ) : (
                  <>
                    <Users size={14} /> {audienceCount}{' '}
                    {formData.audienceConfig.type === 'PARENTS'
                      ? `guardian${audienceCount === 1 ? '' : 's'}`
                      : `recipient${audienceCount === 1 ? '' : 's'}`}{' '}
                    will receive this broadcast.
                  </>
                )}
              </div>
              {formData.audienceConfig.type === 'PARENTS' && guardianPreview && !audienceLoading && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 pl-6 text-[11px] font-bold text-warm-500">
                  <span>{guardianPreview.withPhone ?? 0} with phone</span>
                  <span>{guardianPreview.withEmail ?? 0} with email</span>
                  <span>{guardianPreview.withPortalAccount ?? 0} with portal account</span>
                  {(guardianPreview.smsCreditsRequired ?? 0) > 0 && (
                    <span className="text-forest-700">
                      {guardianPreview.smsCreditsRequired} SMS credit
                      {guardianPreview.smsCreditsRequired === 1 ? '' : 's'} required
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-8">
            <div className="flex items-start gap-6 rounded-3xl border border-sage-100 bg-sage-50 p-6 sm:p-8">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-forest-600 text-white shadow-lg shadow-sage-200">
                <Eye size={24} />
              </div>
              <div>
                <h3 className="text-lg font-semibold leading-tight text-forest-900">Review & dispatch</h3>
                <p className="mt-1 text-sm font-bold text-forest-700/60">
                  Verify all details before finalising this broadcast.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
              <div className="space-y-6">
                <SummaryItem label="Campaign title" value={formData.title || '—'} />
                <SummaryItem
                  label="Target audience"
                  value={
                    AUDIENCE_LABELS[formData.audienceConfig.type] ?? formData.audienceConfig.type
                  }
                />
                {formData.audienceConfig.classId && (
                  <SummaryItem
                    label="Class"
                    value={
                      classes.find((clazz) => clazz.id === formData.audienceConfig.classId)?.name ??
                      'Not selected'
                    }
                  />
                )}
                {formData.channels.includes('SMS') && (
                  <SummaryItem
                    label="SMS size"
                    value={`~${smsSegments} segment${smsSegments === 1 ? '' : 's'} per SMS`}
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  {formData.channels.map((channel) => (
                    <span
                      key={channel}
                      className="rounded-lg border border-warm-200 bg-warm-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-warm-500"
                    >
                      {channel}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-warm-100 bg-ivory-50 p-6 sm:p-8">
                <p className="mb-4 text-[11px] font-semibold uppercase tracking-wide text-warm-400">
                  Live preview
                </p>
                <div className="space-y-4">
                  <h4 className="text-xl font-semibold text-charcoal-900">
                    {formData.subject || formData.title || 'Untitled broadcast'}
                  </h4>
                  <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-warm-600">
                    {formData.content || 'No content yet.'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-warm-100 bg-ivory-50/50 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setStep((prev) => Math.max(1, prev - 1))}
            disabled={step === 1 || busy}
            className="rounded-2xl border border-warm-200 bg-card px-5 py-3 text-[11px] font-semibold uppercase tracking-wide text-warm-400 transition-all hover:bg-ivory-50 disabled:opacity-30"
          >
            Back
          </button>
          {formData.audienceConfig.type !== 'PARENTS' && (
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={busy}
              className="flex items-center gap-2 rounded-2xl border border-warm-200 bg-card px-5 py-3 text-[11px] font-semibold uppercase tracking-wide text-warm-600 transition-all hover:bg-ivory-50 disabled:opacity-50"
            >
              {savingDraft ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {savingDraft ? 'Saving…' : 'Save draft'}
            </button>
          )}
        </div>

        {step < 3 ? (
          <button
            type="button"
            onClick={() => {
              const message = step === 1 ? validate() : '';
              if (message) {
                setError(message);
                return;
              }
              setError('');
              setStep((prev) => prev + 1);
            }}
            className="rounded-2xl bg-charcoal-900 px-8 py-3 text-[11px] font-semibold uppercase tracking-wide text-white shadow-sm transition-all hover:bg-charcoal-950"
          >
            Continue
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSend}
            disabled={busy}
            className="flex items-center justify-center gap-3 rounded-2xl bg-forest-700 px-8 py-4 text-[11px] font-semibold uppercase tracking-wide text-white shadow-sm transition-all hover:bg-forest-800 disabled:opacity-50"
          >
            {sending ? (
              <>
                <Loader2 size={18} className="animate-spin" /> Sending…
              </>
            ) : (
              <>
                <Send size={18} /> Send broadcast now
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

function AudienceCard({ title, description, active, onClick }: any) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-3xl border p-5 text-left transition-all ${
        active
          ? 'border-forest-700 bg-sage-50 shadow-sm'
          : 'border-warm-100 bg-card hover:border-sage-200'
      }`}
    >
      <div
        className={`mb-4 flex h-8 w-8 items-center justify-center rounded-lg ${
          active ? 'bg-forest-700 text-white' : 'bg-warm-100 text-warm-400'
        }`}
      >
        <Users size={16} />
      </div>
      <h4
        className={`mb-1 text-sm font-semibold uppercase tracking-wider ${
          active ? 'text-forest-950' : 'text-charcoal-900'
        }`}
      >
        {title}
      </h4>
      <p className={`text-[11px] font-bold leading-tight ${active ? 'text-forest-800/60' : 'text-warm-400'}`}>
        {description}
      </p>
    </button>
  );
}

function SummaryItem({ label, value }: any) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-warm-400">{label}</p>
      <p className="text-base font-semibold text-charcoal-900">{value}</p>
    </div>
  );
}
