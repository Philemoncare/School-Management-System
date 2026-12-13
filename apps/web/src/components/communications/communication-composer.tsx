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
  CLASS: 'Class or classes',
  DEPARTMENT: 'Department',
  ROLE: 'Role',
};

export interface ComposerOptions {
  classes?: Array<{
    id: string;
    name: string;
    code?: string | null;
    sections?: Array<{ id: string; name: string }>;
  }>;
  departments?: Array<{ id: string; name: string }>;
  roles?: Array<{ id: string; name: string }>;
  /** Internal audience names, e.g. GUARDIANS, CLASS, DEPARTMENT. */
  audienceKinds?: string[];
  canSchedule?: boolean;
  canManageTemplates?: boolean;
  teacherScoped?: boolean;
  heading?: string;
  initialAudience?: string;
}

interface AudienceState {
  type: string;
  classIds: string[];
  sectionId?: string;
  departmentId?: string;
  roleId?: string;
}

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

function audiencePayload(config: AudienceState): {
  type: string;
  classId?: string;
  classIds?: string[];
  sectionId?: string;
  departmentId?: string;
  roleId?: string;
} {
  const classIds = config.classIds ?? [];
  const classes = classIds.length
    ? { classId: classIds[0], classIds }
    : {};
  if (config.type === 'PARENTS') {
    return classIds.length
      ? { type: 'CLASS', ...classes, sectionId: config.sectionId }
      : { type: 'ALL' };
  }
  if (config.type === 'STUDENTS') {
    return classIds.length
      ? { type: 'CLASS', ...classes, sectionId: config.sectionId }
      : { type: 'STUDENTS' };
  }
  if (config.type === 'CLASS') {
    return { type: 'CLASS', ...classes, sectionId: config.sectionId };
  }
  if (config.type === 'DEPARTMENT') {
    return { type: 'DEPARTMENT', departmentId: config.departmentId };
  }
  if (config.type === 'ROLE') {
    return { type: 'ROLE', roleId: config.roleId };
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
  options,
}: {
  onCancel: () => void;
  onSuccess: () => void;
  options?: ComposerOptions;
}) {
  const [step, setStep] = useState(1);
  const [savingDraft, setSavingDraft] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [classes, setClasses] = useState<any[]>(options?.classes ?? []);
  const [remoteOptions, setRemoteOptions] = useState<ComposerOptions | null>(null);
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
    scheduledFor: '',
    channels: ['IN_APP'] as string[],
    audienceConfig: {
      type: options?.initialAudience ?? 'PARENTS',
      classIds: [],
    } as AudienceState,
  });

  const effectiveOptions = options ?? remoteOptions;
  const departments = effectiveOptions?.departments ?? [];
  const roles = effectiveOptions?.roles ?? [];
  const teacherScoped = Boolean(effectiveOptions?.teacherScoped);
  const canSchedule = effectiveOptions?.canSchedule ?? true;
  const canManageTemplates = effectiveOptions?.canManageTemplates ?? true;
  const audienceKinds = useMemo(
    () =>
      new Set(
        (effectiveOptions?.audienceKinds ?? [
          'CLASS',
          'GUARDIANS',
          'STUDENTS',
          'TEACHERS',
          'STAFF',
          'DEPARTMENT',
          'ROLE',
          'ALL',
        ]).map((kind) => (kind === 'PARENTS' ? 'GUARDIANS' : kind)),
      ),
    [effectiveOptions?.audienceKinds],
  );

  const channels = [
    { id: 'IN_APP', label: 'In-App', icon: MessageSquare },
    { id: 'EMAIL', label: 'Email', icon: Mail },
    { id: 'SMS', label: 'SMS', icon: Smartphone },
    { id: 'WEBSOCKET', label: 'Realtime (Push)', icon: Send },
  ];

  useEffect(() => {
    if (options) return;
    let cancelled = false;
    apiFetch('/messages/group-options')
      .then((data) => {
        if (!cancelled) setRemoteOptions(data ?? null);
      })
      .catch(() => {
        // Fall back to the plain class list and default audience options.
      });
    return () => {
      cancelled = true;
    };
  }, [options]);

  useEffect(() => {
    if (options?.classes) {
      setClasses(options.classes);
      return;
    }
    if (remoteOptions?.classes) {
      setClasses(remoteOptions.classes);
      return;
    }
    apiFetch('/classes')
      .then((data) => setClasses(Array.isArray(data) ? data : []))
      .catch(() => setClasses([]));
  }, [options?.classes, remoteOptions?.classes]);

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

  const selectedClassId =
    formData.audienceConfig.classIds.length === 1
      ? formData.audienceConfig.classIds[0]
      : '';

  useEffect(() => {
    if (!selectedClassId) {
      setSections([]);
      return;
    }
    const selectedClass = classes.find((clazz) => clazz.id === selectedClassId);
    if (Array.isArray(selectedClass?.sections) && selectedClass.sections.length > 0) {
      setSections(selectedClass.sections);
      return;
    }
    apiFetch(`/sections/by-class/${selectedClassId}`)
      .then((data) => setSections(Array.isArray(data) ? data : []))
      .catch(() => setSections([]));
  }, [selectedClassId, classes]);

  useEffect(() => {
    let cancelled = false;
    const timeout = setTimeout(async () => {
      const audience = audiencePayload(formData.audienceConfig);
      // Skip the round-trip when the chosen audience still needs a selection;
      // otherwise the preview endpoint just returns a validation error.
      const needsClass =
        ['CLASS'].includes(formData.audienceConfig.type) &&
        audience.classIds.length === 0 &&
        !audience.classId;
      const needsDepartment =
        formData.audienceConfig.type === 'DEPARTMENT' &&
        !formData.audienceConfig.departmentId;
      const needsRole =
        formData.audienceConfig.type === 'ROLE' && !formData.audienceConfig.roleId;
      const teacherNeedsClass =
        teacherScoped &&
        ['PARENTS', 'STUDENTS'].includes(formData.audienceConfig.type) &&
        audience.classIds.length === 0;
      if (needsClass || needsDepartment || needsRole || teacherNeedsClass) {
        setAudienceCount(null);
        setGuardianPreview(null);
        setAudienceLoading(false);
        return;
      }
      setAudienceLoading(true);
      try {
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
          if (audience.classIds?.length) params.set('classIds', audience.classIds.join(','));
          else if (audience.classId) params.set('classId', audience.classId);
          if (audience.sectionId) params.set('sectionId', audience.sectionId);
          const result = await apiFetch(`/communications/guardians/audience?${params.toString()}`);
          if (!cancelled) {
            setGuardianPreview(result ?? null);
            setAudienceCount(typeof result?.guardians === 'number' ? result.guardians : null);
          }
          return;
        }
        const params = new URLSearchParams({ type: audience.type });
        if (audience.classIds?.length) params.set('classIds', audience.classIds.join(','));
        else if (audience.classId) params.set('classId', audience.classId);
        if (audience.sectionId) params.set('sectionId', audience.sectionId);
        if (audience.departmentId) params.set('departmentId', audience.departmentId);
        if (audience.roleId) params.set('roleId', audience.roleId);
        const result = await apiFetch(`/communications/audience-preview?${params.toString()}`);
        if (!cancelled) {
          setGuardianPreview(null);
          setAudienceCount(typeof result?.count === 'number' ? result.count : null);
        }
      } catch {
        if (!cancelled) {
          setAudienceCount(null);
          setGuardianPreview(null);
        }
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
    formData.audienceConfig.classIds,
    formData.audienceConfig.sectionId,
    formData.audienceConfig.departmentId,
    formData.audienceConfig.roleId,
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
    const audience = formData.audienceConfig;
    if (audience.type === 'CLASS' && audience.classIds.length === 0) {
      return 'Select at least one class to receive this message.';
    }
    if (
      teacherScoped &&
      ['CLASS', 'PARENTS', 'STUDENTS'].includes(audience.type) &&
      audience.classIds.length === 0
    ) {
      return 'Select one of the classes you teach.';
    }
    if (audience.type === 'DEPARTMENT' && !audience.departmentId) {
      return 'Select the staff department that should receive this message.';
    }
    if (audience.type === 'ROLE' && !audience.roleId) {
      return 'Select the role that should receive this message.';
    }
    if (formData.scheduledFor) {
      if (isGuardianAudience) {
        return 'Guardian messages are delivered immediately. Clear the schedule to send it now.';
      }
      const when = new Date(formData.scheduledFor);
      if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
        return 'Choose a future date and time for the scheduled message.';
      }
    }
    return '';
  }

  function toggleClass(classId: string) {
    setFormData((previous) => {
      const selected = previous.audienceConfig.classIds.includes(classId)
        ? previous.audienceConfig.classIds.filter((id) => id !== classId)
        : [...previous.audienceConfig.classIds, classId];
      return {
        ...previous,
        audienceConfig: {
          ...previous.audienceConfig,
          classIds: selected,
          // A section only makes sense for a single class.
          sectionId: selected.length === 1 ? previous.audienceConfig.sectionId : '',
        },
      };
    });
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
      scheduledFor: formData.scheduledFor
        ? new Date(formData.scheduledFor).toISOString()
        : undefined,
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
      showFeedback(
        'SUCCESS',
        formData.scheduledFor
          ? 'Broadcast scheduled. It will be sent automatically at the chosen time.'
          : 'Broadcast saved as a draft.',
      );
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
      if (formData.scheduledFor) {
        await apiFetch('/communications', {
          method: 'POST',
          body: JSON.stringify(buildPayload()),
        });
        showFeedback(
          'SUCCESS',
          `Broadcast scheduled for ${new Date(formData.scheduledFor).toLocaleString()}. It will send automatically.`,
        );
        onSuccess();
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
        setError(err?.message || 'You do not have permission to send messages.');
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
  const heading = effectiveOptions?.heading ?? 'New broadcast';

  return (
    <div className="mx-auto flex h-[85vh] max-w-5xl flex-col overflow-hidden rounded-3xl border border-warm-100 bg-card shadow-sm">
      <div className="flex items-center justify-between border-b border-warm-100 bg-ivory-50/50 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest-700 text-white shadow-lg shadow-sage-200">
            <Plus size={24} />
          </div>
          <div>
            <h2 className="text-xl font-semibold leading-tight text-charcoal-900">{heading}</h2>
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
                    const unsupportedForTeachers =
                      teacherScoped && ['SMS'].includes(channel.id);
                    const unsupported =
                      unsupportedForGuardians || unsupportedForTeachers;
                    return (
                      <button
                        key={channel.id}
                        type="button"
                        disabled={unsupported}
                        title={
                          unsupportedForGuardians
                            ? 'Guardians receive SMS, Email, or In-App messages.'
                            : unsupportedForTeachers
                              ? 'Class announcements use in-app or email. Use Guardian Messages to reach parents by SMS.'
                              : undefined
                        }
                        aria-pressed={formData.channels.includes(channel.id)}
                        onClick={() => handleChannelToggle(channel.id)}
                        className={`flex items-center gap-3 rounded-2xl border p-4 transition-all ${
                          unsupported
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

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="broadcast-priority"
                  className="mb-2 ml-1 block text-[11px] font-semibold uppercase tracking-wide text-warm-400"
                >
                  Priority
                </label>
                <Select
                  id="broadcast-priority"
                  value={formData.priority}
                  onChange={(event) =>
                    setFormData({ ...formData, priority: event.target.value })
                  }
                  options={[
                    { value: 'NORMAL', label: 'Normal' },
                    { value: 'HIGH', label: 'Important' },
                    { value: 'URGENT', label: 'Urgent / emergency' },
                  ]}
                />
              </div>
              <div>
                <label
                  htmlFor="broadcast-schedule"
                  className="mb-2 ml-1 block text-[11px] font-semibold uppercase tracking-wide text-warm-400"
                >
                  Schedule for later {canSchedule ? '(optional)' : ''}
                </label>
                <input
                  id="broadcast-schedule"
                  type="datetime-local"
                  disabled={!canSchedule || isGuardianAudience}
                  value={formData.scheduledFor}
                  onChange={(event) =>
                    setFormData({ ...formData, scheduledFor: event.target.value })
                  }
                  className="w-full rounded-2xl border border-warm-100 bg-ivory-50 px-5 py-3 text-sm font-semibold text-charcoal-900 outline-none transition-all focus:border-forest-500 focus:ring-4 focus:ring-sage-50 disabled:cursor-not-allowed disabled:opacity-50"
                />
                {isGuardianAudience && (
                  <p className="mt-1.5 text-[10px] font-medium text-warm-400">
                    Guardian messages are sent immediately so parents receive them through the
                    channels they actually have.
                  </p>
                )}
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
                  {canManageTemplates && (
                    <button
                      type="button"
                      onClick={() => setShowSaveTemplate((previous) => !previous)}
                      className="flex items-center gap-1.5 rounded-xl border border-forest-200 bg-card px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-forest-800 transition-colors hover:bg-sage-50"
                    >
                      <BookmarkPlus size={14} />
                      Save current
                    </button>
                  )}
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
                  {teacherScoped &&
                    ' You can reach the classes and guardians you are assigned to teach.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  kind: 'CLASS',
                  type: 'CLASS',
                  title: 'A class or several classes',
                  description: 'Students enrolled in the classes you choose',
                },
                {
                  kind: 'GUARDIANS',
                  type: 'PARENTS',
                  title: 'Guardians',
                  description:
                    'Parents and guardians, including those without a portal account',
                },
                {
                  kind: 'STUDENTS',
                  type: 'STUDENTS',
                  title: 'Students',
                  description: 'Students with a portal account',
                },
                {
                  kind: 'TEACHERS',
                  type: 'TEACHERS',
                  title: 'Teachers',
                  description: 'Active faculty members',
                },
                {
                  kind: 'STAFF',
                  type: 'STAFF',
                  title: 'Staff',
                  description: 'Non-teaching staff members',
                },
                {
                  kind: 'DEPARTMENT',
                  type: 'DEPARTMENT',
                  title: 'Department',
                  description: 'Everyone assigned to one staff department',
                },
                {
                  kind: 'ROLE',
                  type: 'ROLE',
                  title: 'Role',
                  description: 'Everyone holding a particular role',
                },
                {
                  kind: 'ALL',
                  type: 'ALL',
                  title: 'All community',
                  description: 'Everyone with an active membership',
                },
              ]
                .filter(
                  (card) =>
                    audienceKinds.has(card.kind) &&
                    (card.kind !== 'DEPARTMENT' || departments.length > 0) &&
                    (card.kind !== 'ROLE' || roles.length > 0),
                )
                .map((card) => (
                  <AudienceCard
                    key={card.kind}
                    title={card.title}
                    description={card.description}
                    active={formData.audienceConfig.type === card.type}
                    onClick={() =>
                      setFormData({
                        ...formData,
                        audienceConfig: {
                          type: card.type,
                          classIds: formData.audienceConfig.classIds,
                          sectionId: formData.audienceConfig.sectionId,
                          departmentId: formData.audienceConfig.departmentId,
                          roleId: formData.audienceConfig.roleId,
                        },
                      })
                    }
                  />
                ))}
            </div>

            {['CLASS', 'PARENTS', 'STUDENTS'].includes(
              formData.audienceConfig.type,
            ) && (
              <div className="space-y-4 rounded-3xl border border-warm-100 bg-ivory-50 p-5 sm:p-6">
                <div className="flex flex-wrap items-center gap-2">
                  <Target size={15} className="text-forest-700" />
                  <p className="text-xs font-bold uppercase tracking-wide text-warm-600">
                    {formData.audienceConfig.type === 'PARENTS'
                      ? 'Guardians of which classes?'
                      : 'Which classes?'}
                  </p>
                  <span className="text-[11px] font-medium text-warm-400">
                    {formData.audienceConfig.type === 'CLASS' || teacherScoped
                      ? 'required'
                      : 'optional — leave blank for the whole school'}
                  </span>
                </div>

                {classes.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-warm-200 bg-card p-4 text-center text-xs font-semibold text-warm-400">
                    No classes are available for your account yet.
                  </p>
                ) : (
                  <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto">
                    {classes.map((clazz) => {
                      const selected = formData.audienceConfig.classIds.includes(
                        clazz.id,
                      );
                      return (
                        <button
                          key={clazz.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => toggleClass(clazz.id)}
                          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all ${
                            selected
                              ? 'border-forest-700 bg-forest-700 text-white'
                              : 'border-warm-200 bg-card text-charcoal-800 hover:border-sage-300'
                          }`}
                        >
                          {selected && <Check size={13} />}
                          {clazz.name}
                          {clazz.code ? (
                            <span
                              className={
                                selected ? 'text-white/60' : 'text-warm-400'
                              }
                            >
                              {clazz.code}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}

                {formData.audienceConfig.classIds.length === 1 && (
                  <div className="max-w-xs">
                    <Select
                      label="Section (optional)"
                      value={formData.audienceConfig.sectionId ?? ''}
                      disabled={sections.length === 0}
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
                        ...sections.map((section) => ({
                          value: section.id,
                          label: section.name,
                        })),
                      ]}
                    />
                  </div>
                )}
                {formData.audienceConfig.classIds.length > 1 && (
                  <p className="text-[11px] font-medium text-warm-500">
                    {formData.audienceConfig.classIds.length} classes selected. Choose one class
                    to narrow the audience to a single section.
                  </p>
                )}
              </div>
            )}

            {formData.audienceConfig.type === 'DEPARTMENT' && (
              <div className="max-w-md rounded-3xl border border-warm-100 bg-ivory-50 p-5">
                <Select
                  label="Staff department"
                  value={formData.audienceConfig.departmentId ?? ''}
                  onChange={(event) =>
                    setFormData({
                      ...formData,
                      audienceConfig: {
                        ...formData.audienceConfig,
                        departmentId: event.target.value,
                      },
                    })
                  }
                  options={[
                    { value: '', label: 'Select a department' },
                    ...departments.map((department) => ({
                      value: department.id,
                      label: department.name,
                    })),
                  ]}
                />
              </div>
            )}

            {formData.audienceConfig.type === 'ROLE' && (
              <div className="max-w-md rounded-3xl border border-warm-100 bg-ivory-50 p-5">
                <Select
                  label="Role"
                  value={formData.audienceConfig.roleId ?? ''}
                  onChange={(event) =>
                    setFormData({
                      ...formData,
                      audienceConfig: {
                        ...formData.audienceConfig,
                        roleId: event.target.value,
                      },
                    })
                  }
                  options={[
                    { value: '', label: 'Select a role' },
                    ...roles.map((role) => ({
                      value: role.id,
                      label: role.name
                        .split('_')
                        .map(
                          (part) =>
                            part.charAt(0) + part.slice(1).toLowerCase(),
                        )
                        .join(' '),
                    })),
                  ]}
                />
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
                {['CLASS', 'PARENTS', 'STUDENTS'].includes(
                  formData.audienceConfig.type,
                ) &&
                  formData.audienceConfig.classIds.length > 0 && (
                  <SummaryItem
                    label={
                      formData.audienceConfig.classIds.length === 1 ? 'Class' : 'Classes'
                    }
                    value={formData.audienceConfig.classIds
                      .map(
                        (id) =>
                          classes.find((clazz) => clazz.id === id)?.name ?? 'Class',
                      )
                      .join(', ')}
                  />
                )}
                {['CLASS', 'PARENTS', 'STUDENTS'].includes(
                  formData.audienceConfig.type,
                ) &&
                  formData.audienceConfig.sectionId && (
                  <SummaryItem
                    label="Section"
                    value={
                      sections.find(
                        (section) =>
                          section.id === formData.audienceConfig.sectionId,
                      )?.name ?? 'Selected section'
                    }
                  />
                )}
                {formData.audienceConfig.type === 'DEPARTMENT' && (
                  <SummaryItem
                    label="Department"
                    value={
                      departments.find(
                        (department) =>
                          department.id === formData.audienceConfig.departmentId,
                      )?.name ?? 'Not selected'
                    }
                  />
                )}
                {formData.audienceConfig.type === 'ROLE' && (
                  <SummaryItem
                    label="Role"
                    value={
                      roles.find(
                        (role) => role.id === formData.audienceConfig.roleId,
                      )?.name ?? 'Not selected'
                    }
                  />
                )}
                <SummaryItem
                  label="Priority"
                  value={
                    formData.priority === 'URGENT'
                      ? 'Urgent'
                      : formData.priority === 'HIGH'
                        ? 'Important'
                        : 'Normal'
                  }
                />
                <SummaryItem
                  label="Delivery"
                  value={
                    formData.scheduledFor
                      ? `Scheduled for ${new Date(formData.scheduledFor).toLocaleString()}`
                      : 'Send immediately after review'
                  }
                />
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
                <Send size={18} />{' '}
                {formData.scheduledFor ? 'Schedule broadcast' : 'Send broadcast now'}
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
