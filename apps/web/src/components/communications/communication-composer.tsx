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
  ArrowRight,
  FileText,
  CheckCircle2,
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
    studentCount?: number;
    sections?: Array<{ id: string; name: string }>;
  }>;
  departments?: Array<{ id: string; name: string }>;
  roles?: Array<{ id: string; name: string }>;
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
  classIds: string[];
  sectionId?: string;
  departmentId?: string;
  roleId?: string;
} {
  const classIds = config.classIds ?? [];
  const classes = classIds.length ? { classId: classIds[0], classIds } : { classIds: [] };
  if (config.type === 'PARENTS') {
    return classIds.length
      ? { type: 'CLASS', ...classes, sectionId: config.sectionId }
      : { type: 'ALL', classIds: [] };
  }
  if (config.type === 'STUDENTS') {
    return classIds.length
      ? { type: 'CLASS', ...classes, sectionId: config.sectionId }
      : { type: 'STUDENTS', classIds: [] };
  }
  if (config.type === 'CLASS') {
    return { type: 'CLASS', ...classes, sectionId: config.sectionId };
  }
  if (config.type === 'DEPARTMENT') {
    return { type: 'DEPARTMENT', classIds: [], departmentId: config.departmentId };
  }
  if (config.type === 'ROLE') {
    return { type: 'ROLE', classIds: [], roleId: config.roleId };
  }
  return { type: config.type, classIds: [] };
}

function estimateSegments(content: string): number {
  const text = content.trim();
  if (!text) return 0;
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
  const [audiencePreview, setAudiencePreview] = useState<any>(null);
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
    { id: 'WEBSOCKET', label: 'Push', icon: Send },
  ];

  useEffect(() => {
    if (options) return;
    let cancelled = false;
    apiFetch('/messages/group-options')
      .then((data) => {
        if (!cancelled) setRemoteOptions(data ?? null);
      })
      .catch(() => {});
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
      setTemplateCategories(Array.isArray(data?.categories) ? data.categories : []);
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
      const hasClassIds = Array.isArray(audience.classIds) && audience.classIds.length > 0;
      const needsClass =
        ['CLASS'].includes(formData.audienceConfig.type) &&
        !hasClassIds &&
        !audience.classId;
      const needsDepartment =
        formData.audienceConfig.type === 'DEPARTMENT' &&
        !formData.audienceConfig.departmentId;
      const needsRole =
        formData.audienceConfig.type === 'ROLE' && !formData.audienceConfig.roleId;
      const teacherNeedsClass =
        teacherScoped &&
        ['PARENTS', 'STUDENTS', 'CLASS'].includes(formData.audienceConfig.type) &&
        !hasClassIds;

      if (needsClass || needsDepartment || needsRole || teacherNeedsClass) {
        setAudienceCount(null);
        setAudiencePreview(null);
        setGuardianPreview(null);
        setAudienceLoading(false);
        return;
      }
      setAudienceLoading(true);
      try {
        if (formData.audienceConfig.type === 'PARENTS') {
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
            setAudiencePreview(null);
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
        if (formData.channels.length > 0) {
          params.set('channels', formData.channels.join(','));
        }
        const result = await apiFetch(`/communications/audience-preview?${params.toString()}`);
        if (!cancelled) {
          setGuardianPreview(null);
          setAudiencePreview(result ?? null);
          setAudienceCount(typeof result?.count === 'number' ? result.count : null);
        }
      } catch {
        if (!cancelled) {
          setAudienceCount(null);
          setAudiencePreview(null);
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
    teacherScoped,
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
      showFeedback('SUCCESS', 'Template saved to library.');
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

  function validateStep(targetStep: number): string {
    const audience = formData.audienceConfig;

    if (targetStep === 1) {
      if (formData.channels.length === 0) return 'Select at least one delivery channel.';
      if (isGuardianAudience && guardianChannels.length === 0) {
        return 'Guardians require SMS, Email, or In-App. Select at least one.';
      }
      const hasClassIds = Array.isArray(audience.classIds) && audience.classIds.length > 0;
      if (audience.type === 'CLASS' && !hasClassIds) {
        return 'Select at least one class.';
      }
      if (
        teacherScoped &&
        ['CLASS', 'PARENTS', 'STUDENTS'].includes(audience.type) &&
        !hasClassIds
      ) {
        return 'Select at least one class you teach.';
      }
      if (audience.type === 'DEPARTMENT' && !audience.departmentId) {
        return 'Select a staff department.';
      }
      if (audience.type === 'ROLE' && !audience.roleId) {
        return 'Select a role.';
      }
      if (!isGuardianAudience && audienceCount === 0) {
        return 'No people match this audience yet. Add students, staff or guardians first.';
      }
      if (isGuardianAudience && guardianPreview) {
        if ((guardianPreview.guardians ?? 0) === 0) {
          return 'No guardians match this audience yet. Link guardians to students first.';
        }
        const reachable = guardianChannels.some((channel) =>
          channel === 'SMS'
            ? (guardianPreview.withPhone ?? 0) > 0
            : channel === 'EMAIL'
              ? (guardianPreview.withEmail ?? 0) > 0
              : (guardianPreview.withPortalAccount ?? 0) > 0,
        );
        if (!reachable) {
          return 'None of the selected guardians can be reached on the selected channels. Choose Email or SMS where contact details exist.';
        }
      }
      if (
        !isGuardianAudience &&
        audiencePreview?.deliverable === false &&
        formData.channels.length > 0
      ) {
        return 'No one in this audience can be reached on the selected channels. Choose Email or SMS, or add contact details.';
      }
      if (formData.scheduledFor) {
        if (isGuardianAudience) {
          return 'Guardian messages send immediately. Clear schedule.';
        }
        const when = new Date(formData.scheduledFor);
        if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
          return 'Choose a future date and time for schedule.';
        }
      }
      return '';
    }

    if (targetStep === 2) {
      if (!formData.title.trim() && !isGuardianAudience) {
        return 'Enter a reference title.';
      }
      if (!formData.content.trim()) {
        return 'Enter the message content.';
      }
      return '';
    }

    return '';
  }

  function validateAll(): string {
    return validateStep(1) || validateStep(2);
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
          sectionId: selected.length === 1 ? previous.audienceConfig.sectionId : '',
        },
      };
    });
  }

  async function sendGuardianMessage() {
    if (audienceCount === 0) {
      throw new Error('No reachable guardians for selected channels.');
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
    showFeedback(
      'SUCCESS',
      `Message queued for ${result?.recipients ?? 0} guardian contact(s).`,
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
      setError('Guardian messages send immediately. Drafts not supported for guardians.');
      return;
    }
    const message = validateAll();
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
        formData.scheduledFor ? 'Broadcast scheduled.' : 'Broadcast saved as draft.',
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
    const message = validateAll();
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
          `Broadcast scheduled for ${new Date(formData.scheduledFor).toLocaleString()}.`,
        );
        onSuccess();
        return;
      }
      const comm = await apiFetch('/communications', {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      await apiFetch(`/communications/${comm.id}/send`, { method: 'POST' });
      showFeedback('SUCCESS', 'Broadcast queued for delivery.');
      onSuccess();
    } catch (err: any) {
      if (err?.isServiceUnconfigured?.()) {
        setError('Messaging service not configured.');
      } else if (err?.isPermissionDenied?.()) {
        setError(err?.message || 'Permission denied.');
      } else {
        setError(err?.message || 'Failed to send message.');
      }
    } finally {
      setSending(false);
    }
  }

  const busy = sending || savingDraft;
  const heading = effectiveOptions?.heading ?? 'New Group Message';

  const stepItems = [
    { num: 1, title: '1. Audience & Channels', icon: Target },
    { num: 2, title: '2. Content & Templates', icon: FileText },
    { num: 3, title: '3. Review & Send', icon: Eye },
  ];

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-card text-foreground">
      {/* Sleek Compact Header */}
      <div className="shrink-0 border-b border-warm-200/80 bg-ivory-50/80 p-4 sm:px-6 sm:py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-700 text-white shadow-xs">
              <Plus size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight text-charcoal-900">{heading}</h2>
              <p className="text-[11px] font-medium text-warm-500">
                Step {step} of 3 -{' '}
                {step === 1 ? 'Audience & Channels' : step === 2 ? 'Message Content' : 'Review & Dispatch'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="rounded-full p-1.5 text-warm-400 transition-colors hover:bg-warm-100 hover:text-charcoal-800"
          >
            <X size={18} />
          </button>
        </div>

        {/* Compact Stepper Pills */}
        <div className="mt-3.5 grid grid-cols-3 gap-1.5">
          {stepItems.map((item) => {
            const isActive = step === item.num;
            const isCompleted = step > item.num;
            return (
              <button
                key={item.num}
                type="button"
                onClick={() => {
                  if (isCompleted) {
                    setError('');
                    setStep(item.num);
                  }
                }}
                disabled={!isCompleted && !isActive}
                className={`flex items-center justify-center gap-2 rounded-xl py-1.5 px-2.5 text-[11px] font-bold transition-all ${
                  isActive
                    ? 'bg-forest-700 text-white shadow-2xs'
                    : isCompleted
                      ? 'bg-sage-100 text-forest-800 hover:bg-sage-200'
                      : 'bg-warm-100/70 text-warm-400 opacity-60 cursor-not-allowed'
                }`}
              >
                <div
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-black ${
                    isActive
                      ? 'bg-white text-forest-800'
                      : isCompleted
                        ? 'bg-forest-700 text-white'
                        : 'bg-warm-200 text-warm-500'
                  }`}
                >
                  {isCompleted ? <Check size={10} /> : item.num}
                </div>
                <span className="truncate">{item.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Body */}
      <div className="custom-scrollbar flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
        {error && (
          <p
            role="alert"
            className="flex items-center gap-2 rounded-xl bg-danger-50 p-3 text-xs font-semibold text-danger-700 border border-danger-200"
          >
            <AlertCircle size={15} className="shrink-0" /> {error}
          </p>
        )}

        {/* STEP 1: AUDIENCE & CHANNELS */}
        {step === 1 && (
          <div className="space-y-5">
            {/* Audience Type Grid */}
            <div>
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-warm-500">
                1. Select audience type *
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { kind: 'CLASS', type: 'CLASS', title: 'Classes', description: 'Students in classes' },
                  { kind: 'GUARDIANS', type: 'PARENTS', title: 'Guardians', description: 'Parents & guardians' },
                  { kind: 'STUDENTS', type: 'STUDENTS', title: 'Students', description: 'Portal accounts' },
                  { kind: 'TEACHERS', type: 'TEACHERS', title: 'Teachers', description: 'Teaching faculty' },
                  { kind: 'STAFF', type: 'STAFF', title: 'Staff', description: 'Non-teaching staff' },
                  { kind: 'DEPARTMENT', type: 'DEPARTMENT', title: 'Department', description: 'Staff department' },
                  { kind: 'ROLE', type: 'ROLE', title: 'Role', description: 'Specific user role' },
                  { kind: 'ALL', type: 'ALL', title: 'Whole School', description: 'Entire community' },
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
                      onClick={() => {
                        setError('');
                        setFormData({
                          ...formData,
                          audienceConfig: {
                            ...formData.audienceConfig,
                            type: card.type,
                          },
                        });
                      }}
                    />
                  ))}
              </div>
            </div>

            {/* Sub-Selection for Classes */}
            {['CLASS', 'PARENTS', 'STUDENTS'].includes(formData.audienceConfig.type) && (
              <div className="space-y-3 rounded-2xl border border-warm-200/80 bg-ivory-50/60 p-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Target size={14} className="text-forest-700" />
                    <p className="text-xs font-bold text-charcoal-900">
                      {formData.audienceConfig.type === 'PARENTS'
                        ? 'Guardians of which classes?'
                        : 'Which classes?'}
                    </p>
                  </div>
                  <span className="text-[10px] font-semibold text-warm-400">
                    {formData.audienceConfig.type === 'CLASS' || teacherScoped
                      ? 'Required'
                      : 'Optional'}
                  </span>
                </div>

                {classes.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-warm-200 bg-card p-3 text-center text-xs font-medium text-warm-400">
                    No classes available.
                  </p>
                ) : (
                  <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">
                    {classes.map((clazz) => {
                      const selected = formData.audienceConfig.classIds.includes(clazz.id);
                      return (
                        <button
                          key={clazz.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => toggleClass(clazz.id)}
                          className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                            selected
                              ? 'border-forest-700 bg-forest-700 text-white shadow-2xs'
                              : 'border-warm-200 bg-card text-charcoal-800 hover:border-sage-300'
                          }`}
                        >
                          {selected && <Check size={12} />}
                          {clazz.name}
                          {clazz.code ? <span className={selected ? 'text-white/70' : 'text-warm-400'}>({clazz.code})</span> : null}
                          {typeof clazz.studentCount === 'number' ? (
                            <span
                              className={`ml-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                                selected ? 'bg-white/20 text-white' : 'bg-warm-100 text-warm-500'
                              }`}
                            >
                              {clazz.studentCount}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}

                {formData.audienceConfig.classIds.length === 1 && (
                  <div className="max-w-xs pt-1">
                    <Select
                      label="Section (optional)"
                      value={formData.audienceConfig.sectionId ?? ''}
                      disabled={sections.length === 0}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          audienceConfig: {
                            ...formData.audienceConfig,
                            sectionId: e.target.value,
                          },
                        })
                      }
                      options={[
                        { value: '', label: sections.length ? 'Whole class' : 'No sections' },
                        ...sections.map((sec) => ({ value: sec.id, label: sec.name })),
                      ]}
                    />
                  </div>
                )}
              </div>
            )}

            {formData.audienceConfig.type === 'DEPARTMENT' && (
              <div className="max-w-xs rounded-2xl border border-warm-200/80 bg-ivory-50/60 p-3.5">
                <Select
                  label="Select staff department *"
                  value={formData.audienceConfig.departmentId ?? ''}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      audienceConfig: {
                        ...formData.audienceConfig,
                        departmentId: e.target.value,
                      },
                    })
                  }
                  options={[
                    { value: '', label: 'Select a department' },
                    ...departments.map((dept) => ({ value: dept.id, label: dept.name })),
                  ]}
                />
              </div>
            )}

            {formData.audienceConfig.type === 'ROLE' && (
              <div className="max-w-xs rounded-2xl border border-warm-200/80 bg-ivory-50/60 p-3.5">
                <Select
                  label="Select role *"
                  value={formData.audienceConfig.roleId ?? ''}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      audienceConfig: {
                        ...formData.audienceConfig,
                        roleId: e.target.value,
                      },
                    })
                  }
                  options={[
                    { value: '', label: 'Select a role' },
                    ...roles.map((r) => ({
                      value: r.id,
                      label: r.name.split('_').map((p) => p.charAt(0) + p.slice(1).toLowerCase()).join(' '),
                    })),
                  ]}
                />
              </div>
            )}

            {/* Resolved Audience Info Banner */}
            {(() => {
              const unreachable =
                !isGuardianAudience &&
                !audienceLoading &&
                audiencePreview?.deliverable === false;
              return (
                <div
                  className={`rounded-xl p-3 text-xs font-semibold border flex flex-col gap-1.5 ${
                    unreachable
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'bg-sage-50/80 text-forest-900 border-sage-200/60'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {audienceLoading ? (
                      <>
                        <Loader2 size={13} className="animate-spin text-forest-700 shrink-0" /> Resolving recipients…
                      </>
                    ) : audienceCount === null ? (
                      <span className="text-warm-500 font-medium">Select options above to preview recipient count.</span>
                    ) : (
                      <>
                        <Users size={14} className="text-forest-700 shrink-0" />
                        <span>
                          {audienceCount}{' '}
                          {formData.audienceConfig.type === 'PARENTS'
                            ? `guardian${audienceCount === 1 ? '' : 's'}`
                            : `recipient${audienceCount === 1 ? '' : 's'}`}{' '}
                          match this audience.
                        </span>
                      </>
                    )}
                  </div>
                  {formData.audienceConfig.type === 'PARENTS' && guardianPreview && !audienceLoading && (
                    <div className="flex flex-wrap gap-x-3 text-[11px] font-bold text-forest-800/80 pl-5">
                      <span>{guardianPreview.withPhone ?? 0} phone</span>
                      <span>{guardianPreview.withEmail ?? 0} email</span>
                      <span>{guardianPreview.withPortalAccount ?? 0} portal</span>
                      {(guardianPreview.smsCreditsRequired ?? 0) > 0 && (
                        <span className="text-forest-700 font-extrabold">
                          {guardianPreview.smsCreditsRequired} SMS credit(s)
                        </span>
                      )}
                    </div>
                  )}
                  {!isGuardianAudience && audiencePreview && !audienceLoading && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-forest-800/80 pl-5">
                      <span>{audiencePreview.portalUsers ?? 0} portal account{(audiencePreview.portalUsers ?? 0) === 1 ? '' : 's'}</span>
                      <span>{audiencePreview.contactOnly ?? 0} contact-only</span>
                      <span>{audiencePreview.byChannel?.IN_APP ?? 0} in-app</span>
                      <span>{audiencePreview.byChannel?.EMAIL ?? 0} email</span>
                      <span>{audiencePreview.byChannel?.SMS ?? 0} SMS</span>
                    </div>
                  )}
                  {!isGuardianAudience &&
                    audiencePreview?.notes?.length > 0 &&
                    !audienceLoading && (
                      <ul className="space-y-0.5 pl-5 text-[11px] font-medium text-warm-600">
                        {audiencePreview.notes.map((note: string, index: number) => (
                          <li key={index}>{note}</li>
                        ))}
                      </ul>
                    )}
                </div>
              );
            })()}

            {/* Channels */}
            <div>
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-warm-500">
                2. Delivery channels *
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {channels.map((channel) => {
                  const unsupportedForGuardians =
                    isGuardianAudience && !['SMS', 'EMAIL', 'IN_APP'].includes(channel.id);
                  const unsupportedForTeachers =
                    teacherScoped && ['SMS'].includes(channel.id);
                  const unsupported = unsupportedForGuardians || unsupportedForTeachers;
                  const selected = formData.channels.includes(channel.id);
                  const Icon = channel.icon;

                  return (
                    <button
                      key={channel.id}
                      type="button"
                      disabled={unsupported}
                      aria-pressed={selected}
                      onClick={() => handleChannelToggle(channel.id)}
                      className={`flex items-center justify-between rounded-xl border p-2.5 transition-all ${
                        unsupported
                          ? 'cursor-not-allowed border-warm-100 bg-warm-50 text-warm-300 opacity-50'
                          : selected
                            ? 'border-forest-700 bg-forest-700 text-white shadow-2xs'
                            : 'border-warm-200 bg-card text-charcoal-800 hover:border-sage-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Icon size={16} />
                        <span className="text-xs font-bold">{channel.label}</span>
                      </div>
                      {selected && <CheckCircle2 size={14} className="text-white" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Priority & Schedule */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="broadcast-priority"
                  className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-warm-500"
                >
                  Priority
                </label>
                <Select
                  id="broadcast-priority"
                  value={formData.priority}
                  onChange={(e) => setFormData({ ...formData, priority: e.target.value })}
                  options={[
                    { value: 'NORMAL', label: 'Normal' },
                    { value: 'HIGH', label: 'Important' },
                    { value: 'URGENT', label: 'Urgent / Emergency' },
                  ]}
                />
              </div>
              <div>
                <label
                  htmlFor="broadcast-schedule"
                  className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-warm-500"
                >
                  Schedule for later {canSchedule ? '(optional)' : ''}
                </label>
                <input
                  id="broadcast-schedule"
                  type="datetime-local"
                  disabled={!canSchedule || isGuardianAudience}
                  value={formData.scheduledFor}
                  onChange={(e) => setFormData({ ...formData, scheduledFor: e.target.value })}
                  className="w-full rounded-xl border border-warm-200 bg-ivory-50 px-3 py-2 text-xs font-bold text-charcoal-900 outline-hidden transition-all focus:border-forest-500 disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: CONTENT & TEMPLATES */}
        {step === 2 && (
          <div className="space-y-5">
            {/* Title & Subject */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="broadcast-title"
                  className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-warm-500"
                >
                  Internal reference title {isGuardianAudience ? '(optional)' : '*'}
                </label>
                <input
                  id="broadcast-title"
                  type="text"
                  placeholder="e.g. Fee Reminder Notice"
                  className="w-full rounded-xl border border-warm-200 bg-ivory-50 px-3 py-2.5 text-xs font-bold text-charcoal-900 placeholder:text-warm-400 outline-hidden focus:border-forest-500"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                />
              </div>
              <div>
                <label
                  htmlFor="broadcast-subject"
                  className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-warm-500"
                >
                  Email subject line (optional)
                </label>
                <input
                  id="broadcast-subject"
                  type="text"
                  placeholder="e.g. Important notice from School Office"
                  className="w-full rounded-xl border border-warm-200 bg-ivory-50 px-3 py-2.5 text-xs font-bold text-charcoal-900 placeholder:text-warm-400 outline-hidden focus:border-forest-500"
                  value={formData.subject}
                  onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                />
              </div>
            </div>

            {/* Message Templates Box */}
            <div className="space-y-2.5 rounded-2xl border border-sage-200 bg-sage-50/40 p-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <LayoutTemplate size={15} className="text-forest-700" />
                  <span className="text-xs font-bold text-forest-950 uppercase tracking-wider">
                    School templates
                  </span>
                </div>
                {canManageTemplates && (
                  <button
                    type="button"
                    onClick={() => setShowSaveTemplate((prev) => !prev)}
                    className="flex items-center gap-1 rounded-lg border border-forest-200 bg-card px-2.5 py-1 text-[10px] font-bold uppercase text-forest-800 hover:bg-sage-50"
                  >
                    <BookmarkPlus size={12} /> Save current
                  </button>
                )}
              </div>

              {/* Template Search */}
              <div className="relative">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-warm-400"
                />
                <input
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  placeholder="Search templates..."
                  className="w-full rounded-xl border border-warm-200 bg-card py-1.5 pl-8 pr-3 text-xs font-semibold text-charcoal-900 placeholder:text-warm-400 outline-hidden focus:border-forest-600"
                />
              </div>

              {/* Categories */}
              <div className="flex flex-wrap gap-1">
                {['ALL', ...templateCategories.map((cat) => cat.id)].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setTemplateFilter(cat)}
                    className={`rounded-full px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wide transition-colors ${
                      templateFilter === cat
                        ? 'bg-forest-700 text-white'
                        : 'border border-warm-200 bg-card text-warm-600 hover:border-sage-300'
                    }`}
                  >
                    {CATEGORY_LABELS[cat] ?? cat}
                  </button>
                ))}
              </div>

              {/* Grid */}
              <div className="grid max-h-36 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {visibleTemplates.map((template) => {
                  const active = activeTemplateId === template.id;
                  return (
                    <button
                      key={template.id}
                      type="button"
                      onClick={() => applyTemplate(template)}
                      className={`rounded-xl border p-2 text-left transition-all ${
                        active
                          ? 'border-forest-700 bg-card ring-1 ring-forest-700/20'
                          : 'border-warm-200 bg-card/80 hover:border-sage-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-bold uppercase text-forest-700">
                          {CATEGORY_LABELS[template.category] ?? template.category}
                        </span>
                        {active && <Check size={12} className="text-forest-700" />}
                      </div>
                      <p className="mt-0.5 text-xs font-bold text-charcoal-900 truncate">{template.name}</p>
                    </button>
                  );
                })}
              </div>

              {showSaveTemplate && (
                <div className="flex items-end gap-2 rounded-xl border border-sage-200 bg-card p-2.5">
                  <div className="flex-1">
                    <label className="mb-0.5 block text-[9px] font-bold uppercase text-warm-500">
                      Template name
                    </label>
                    <input
                      value={templateName}
                      onChange={(e) => setTemplateName(e.target.value)}
                      placeholder="e.g. Fee Reminder"
                      className="w-full rounded-lg border border-warm-200 bg-ivory-50 px-2.5 py-1.5 text-xs font-semibold text-charcoal-900 outline-hidden"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={saveAsTemplate}
                    disabled={templateSaving}
                    className="flex items-center gap-1 rounded-lg bg-forest-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-forest-800 disabled:opacity-50"
                  >
                    {templateSaving ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    Save
                  </button>
                </div>
              )}
            </div>

            {/* Message Content Input */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="broadcast-content"
                  className="block text-[11px] font-bold uppercase tracking-wider text-warm-500"
                >
                  Message content *
                </label>
                <span className="text-[10px] font-bold text-warm-400">
                  {formData.content.length} chars
                  {formData.channels.includes('SMS') && smsSegments > 0
                    ? ` · ~${smsSegments} SMS seg`
                    : ''}
                </span>
              </div>
              <textarea
                id="broadcast-content"
                rows={6}
                placeholder="Type your message content here..."
                className="w-full resize-none rounded-xl border border-warm-200 bg-ivory-50 p-3.5 text-xs font-medium leading-relaxed text-charcoal-900 outline-hidden transition-all focus:border-forest-500"
                value={formData.content}
                onChange={(e) => setFormData({ ...formData, content: e.target.value })}
              />
            </div>
          </div>
        )}

        {/* STEP 3: REVIEW & SEND */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Summary */}
              <div className="space-y-2.5 rounded-2xl border border-warm-200 bg-card p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-warm-500">
                  Broadcast summary
                </h4>
                <div className="divide-y divide-warm-100 text-xs">
                  <SummaryItem label="Title" value={formData.title || (isGuardianAudience ? 'Guardian Message' : '-')} />
                  <SummaryItem
                    label="Audience"
                    value={AUDIENCE_LABELS[formData.audienceConfig.type] ?? formData.audienceConfig.type}
                  />
                  {['CLASS', 'PARENTS', 'STUDENTS'].includes(formData.audienceConfig.type) &&
                    formData.audienceConfig.classIds.length > 0 && (
                      <SummaryItem
                        label="Classes"
                        value={formData.audienceConfig.classIds
                          .map((id) => classes.find((c) => c.id === id)?.name ?? 'Class')
                          .join(', ')}
                      />
                    )}
                  <SummaryItem
                    label="Recipients"
                    value={audienceCount !== null ? `${audienceCount} total` : 'Resolved on send'}
                  />
                  <SummaryItem label="Priority" value={formData.priority} />
                  <SummaryItem
                    label="Schedule"
                    value={formData.scheduledFor ? new Date(formData.scheduledFor).toLocaleString() : 'Immediate'}
                  />
                </div>

                <div className="pt-1">
                  <p className="mb-1 text-[9px] font-bold uppercase tracking-wider text-warm-400">Channels</p>
                  <div className="flex flex-wrap gap-1.5">
                    {formData.channels.map((ch) => (
                      <span
                        key={ch}
                        className="rounded-lg border border-sage-200 bg-sage-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-forest-800"
                      >
                        {ch}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Preview */}
              <div className="flex flex-col rounded-2xl border border-warm-200 bg-ivory-50 p-4">
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-warm-500">
                  Message preview
                </p>
                <div className="flex-1 rounded-xl border border-warm-200 bg-card p-3.5 space-y-2 text-xs">
                  {formData.subject && (
                    <div className="border-b border-warm-100 pb-1.5">
                      <span className="text-[9px] font-bold uppercase text-warm-400">Subject: </span>
                      <span className="font-bold text-charcoal-900">{formData.subject}</span>
                    </div>
                  )}
                  <p className="whitespace-pre-wrap font-medium leading-relaxed text-charcoal-800">
                    {formData.content || 'No content written yet.'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Fixed Footer Bar */}
      <div className="flex items-center justify-between border-t border-warm-200/80 bg-ivory-50/80 p-3.5 sm:px-6 shrink-0">
        <div className="flex items-center gap-2">
          {step > 1 && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep((prev) => Math.max(1, prev - 1));
              }}
              disabled={busy}
              className="rounded-xl border border-warm-200 bg-card px-4 py-2 text-xs font-bold text-warm-700 transition-all hover:bg-ivory-50 disabled:opacity-40"
            >
              Back
            </button>
          )}
          {formData.audienceConfig.type !== 'PARENTS' && (
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-xl border border-warm-200 bg-card px-3.5 py-2 text-xs font-bold text-warm-700 transition-all hover:bg-ivory-50 disabled:opacity-50"
            >
              {savingDraft ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {savingDraft ? 'Saving…' : 'Save draft'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl px-3 py-2 text-xs font-bold text-warm-500 hover:text-charcoal-800 transition-colors"
          >
            Cancel
          </button>

          {step < 3 ? (
            <button
              type="button"
              onClick={() => {
                const err = validateStep(step);
                if (err) {
                  setError(err);
                  return;
                }
                setError('');
                setStep((prev) => prev + 1);
              }}
              className="flex items-center gap-1.5 rounded-xl bg-forest-700 px-5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-forest-800 transition-all"
            >
              <span>Continue</span>
              <ArrowRight size={14} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSend}
              disabled={busy}
              className="flex items-center justify-center gap-2 rounded-xl bg-forest-700 px-6 py-2.5 text-xs font-bold text-white shadow-2xs hover:bg-forest-800 transition-all disabled:opacity-50"
            >
              {sending ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Sending…
                </>
              ) : (
                <>
                  <Send size={15} />
                  {formData.scheduledFor ? 'Schedule Broadcast' : 'Send Broadcast Now'}
                </>
              )}
            </button>
          )}
        </div>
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
      className={`rounded-xl border p-2.5 text-left transition-all ${
        active
          ? 'border-forest-700 bg-sage-50 shadow-2xs ring-1 ring-forest-700/20'
          : 'border-warm-200 bg-card hover:border-sage-300'
      }`}
    >
      <div className="flex items-center gap-1.5 mb-1">
        <div
          className={`flex h-5 w-5 items-center justify-center rounded-lg ${
            active ? 'bg-forest-700 text-white' : 'bg-warm-100 text-warm-500'
          }`}
        >
          <Users size={12} />
        </div>
        <h4
          className={`text-xs font-bold ${
            active ? 'text-forest-950' : 'text-charcoal-900'
          }`}
        >
          {title}
        </h4>
      </div>
      <p className={`text-[10px] font-medium leading-tight truncate ${active ? 'text-forest-800/70' : 'text-warm-400'}`}>
        {description}
      </p>
    </button>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-1 text-[11px]">
      <span className="font-bold text-warm-400 uppercase text-[9px]">{label}</span>
      <span className="font-semibold text-charcoal-900 text-right max-w-[65%] truncate">{value}</span>
    </div>
  );
}
