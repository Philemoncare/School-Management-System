'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell, Plus, Search, Megaphone, AlertCircle, RefreshCw, Send, Trash2, XCircle,
  CalendarClock, CheckCircle2, Users, Inbox, Clock, Sparkles, Filter, RotateCcw,
} from 'lucide-react';
import { Select, Input } from '@/components/ui/input';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { EmptyState } from '@/components/ui/empty-state';
import { MessageTemplateGallery } from '@/components/communications/template-gallery';

const AUDIENCE_OPTIONS = [
  { value: 'ALL', label: 'Everyone' },
  { value: 'TEACHERS', label: 'Teachers' },
  { value: 'STUDENTS', label: 'Students' },
  { value: 'PARENTS', label: 'Parents' },
  { value: 'STAFF', label: 'Staff' },
];

const STATUS_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'DRAFT', label: 'Drafts' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const STATUS_STYLES: Record<string, string> = {
  PUBLISHED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  DRAFT: 'bg-muted text-muted-foreground border-warm-200',
  SCHEDULED: 'bg-amber-50 text-amber-800 border-amber-200',
  CANCELLED: 'bg-danger-50 text-danger-800 border-danger-200',
  EXPIRED: 'bg-muted text-muted-foreground border-warm-200',
};

const DEFAULT_FORM = {
  title: '',
  content: '',
  priority: 'NORMAL',
  audienceTypes: ['ALL'] as string[],
  mode: 'PUBLISH' as 'DRAFT' | 'PUBLISH' | 'SCHEDULE',
  publishAt: '',
};

export default function AnnouncementsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = collectUserRoles(user, activeSchoolId);
  const canManage = roles.includes('SCHOOL_ADMIN') || roles.includes('PRINCIPAL') || roles.includes('ADMIN');

  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [audienceFilter, setAudienceFilter] = useState('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<any>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/announcements');
      setAnnouncements(Array.isArray(data) ? data : []);
    } catch (err) {
      setAnnouncements([]);
      setError(err instanceof ApiError ? err.message : 'Could not load announcements.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!activeSchoolId) return;
    load();
  }, [activeSchoolId]);

  const stats = useMemo(() => {
    const counts = { total: announcements.length, published: 0, scheduled: 0, drafts: 0 };
    for (const item of announcements) {
      if (item.status === 'PUBLISHED') counts.published += 1;
      else if (item.status === 'SCHEDULED') counts.scheduled += 1;
      else if (item.status === 'DRAFT') counts.drafts += 1;
    }
    return counts;
  }, [announcements]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return announcements.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (audienceFilter !== 'ALL') {
        const types = (item.audiences || []).map((audience: any) => audience.audienceType);
        if (!types.includes(audienceFilter)) return false;
      }
      if (term) {
        const haystack = `${item.title || ''} ${item.content || ''}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [announcements, search, statusFilter, audienceFilter]);

  function resetForm() {
    setForm(DEFAULT_FORM);
    setActiveTemplateId(null);
  }

  async function createAnnouncement(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      if (!form.title.trim()) throw new Error('Enter an announcement title.');
      if (!form.content.trim()) throw new Error('Write the announcement content.');
      if (form.audienceTypes.length === 0) throw new Error('Select at least one audience.');
      if (form.mode === 'SCHEDULE') {
        if (!form.publishAt) throw new Error('Choose the date and time to publish.');
        if (new Date(form.publishAt) <= new Date()) throw new Error('The scheduled time must be in the future.');
      }

      await apiFetch('/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title.trim(),
          content: form.content.trim(),
          priority: form.priority,
          status: form.mode === 'DRAFT' ? 'DRAFT' : 'PUBLISHED',
          publishAt: form.mode === 'SCHEDULE' ? new Date(form.publishAt).toISOString() : null,
          audienceTypes: form.audienceTypes,
        }),
      });

      setSuccess(
        form.mode === 'DRAFT'
          ? 'Draft saved. Publish it when you are ready.'
          : form.mode === 'SCHEDULE'
            ? 'Announcement scheduled. Notifications will be sent at the chosen time.'
            : 'Announcement published and sent via In-App, Email, and SMS to recipients.',
      );
      setCreateOpen(false);
      resetForm();
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not save the announcement.');
    } finally {
      setSaving(false);
    }
  }

  async function act(id: string, action: 'publish' | 'cancel' | 'resend') {
    setBusyId(id);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/announcements/${id}/${action}`, { method: 'PATCH' });
      setSuccess(
        action === 'publish'
          ? 'Announcement published and notifications sent.'
          : action === 'resend'
            ? 'Announcement notifications resent via In-App, Email, and SMS.'
            : 'Announcement cancelled.',
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Could not ${action} this announcement.`);
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: string) {
    setBusyId(id);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/announcements/${id}`, { method: 'DELETE' });
      setSuccess('Announcement deleted.');
      setPendingDelete(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete this announcement.');
    } finally {
      setBusyId(null);
    }
  }

  function toggleAudience(value: string) {
    setForm((current) => {
      const exists = current.audienceTypes.includes(value);
      const next = exists
        ? current.audienceTypes.filter((item) => item !== value)
        : [...current.audienceTypes, value];
      return { ...current, audienceTypes: next };
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Megaphone className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              School Communication Hub
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            School Announcements
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            {canManage
              ? 'Broadcast official news, emergency alerts, and events across your school community.'
              : 'Official school announcements, notices, and updates.'}
          </p>
        </div>
        {canManage && (
          <Button
            onClick={() => { resetForm(); setCreateOpen(true); }}
            className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-sm shrink-0"
          >
            <Plus size={16} /> New Announcement
          </Button>
        )}
      </div>

      {(error || success) && (
        <div
          role="status"
          className={`flex items-start gap-3 rounded-2xl border p-4 text-xs font-bold shadow-2xs ${
            error
              ? 'border-danger-200 bg-danger-50 text-danger-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          {error ? <AlertCircle size={18} className="mt-0.5 shrink-0 text-danger-600" /> : <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />}
          <span className="flex-1">{error || success}</span>
          <button
            type="button"
            onClick={() => { setError(null); setSuccess(null); }}
            className="shrink-0 p-1 rounded-lg text-muted-foreground hover:bg-black/5"
            aria-label="Dismiss message"
          >
            <XCircle size={16} />
          </button>
        </div>
      )}

      {/* Stat Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Total', value: stats.total, icon: Bell },
          { label: 'Published', value: stats.published, icon: CheckCircle2 },
          { label: 'Scheduled', value: stats.scheduled, icon: CalendarClock },
          { label: 'Drafts', value: stats.drafts, icon: Clock },
        ].map((stat) => (
          <div key={stat.label} className="rounded-3xl border border-warm-200/80 bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">{stat.label}</p>
              <div className="p-2 rounded-xl bg-forest-50 text-forest-700 border border-forest-200/60 shadow-2xs">
                <stat.icon size={15} />
              </div>
            </div>
            <p className="mt-2 text-2xl sm:text-3xl font-black text-foreground">{stat.value}</p>
          </div>
        ))}
      </div>

      {/* Unified Search & Control Bar */}
      <div className="bg-card border border-warm-200/80 rounded-3xl p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <Input
            leftIcon={<Search size={16} />}
            placeholder="Search announcements by title or content..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="flex-1"
          />
          <div className="w-full sm:w-48">
            <Select
              value={statusFilter}
              options={STATUS_FILTER_OPTIONS}
              onChange={(event) => setStatusFilter(event.target.value)}
            />
          </div>
          <div className="w-full sm:w-48">
            <Select
              value={audienceFilter}
              options={AUDIENCE_OPTIONS}
              onChange={(event) => setAudienceFilter(event.target.value)}
            />
          </div>
          <Button
            variant="outline"
            onClick={load}
            isLoading={loading}
            className="h-11 font-bold gap-2 rounded-2xl shadow-2xs shrink-0"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
          <RefreshCw size={18} className="animate-spin text-forest-700" /> Loading announcements…
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={announcements.length === 0 ? 'No Announcements Published Yet' : 'No Announcements Match Search'}
          description={
            announcements.length === 0
              ? canManage
                ? 'Create your first announcement to reach teachers, students, parents, or staff.'
                : 'Your school office has not published any announcements yet.'
              : 'Try searching with a different keyword or adjusting your filters.'
          }
          icon={<Inbox className="h-8 w-8 text-forest-700" />}
          actionButton={
            canManage && announcements.length === 0 ? (
              <Button onClick={() => { resetForm(); setCreateOpen(true); }} className="bg-forest-700 text-white font-bold gap-2 shadow-sm">
                <Plus size={16} /> New Announcement
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => (
            <article key={item.id} className="rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs hover:border-forest-500/30 transition-all space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="min-w-0 space-y-2 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase border ${STATUS_STYLES[item.status] || STATUS_STYLES.DRAFT}`}>
                      {item.status}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase border ${
                      item.priority === 'CRITICAL' || item.priority === 'HIGH' ? 'bg-danger-50 text-danger-800 border-danger-200' : 'bg-muted text-muted-foreground border-warm-200'
                    }`}>
                      {item.priority} Priority
                    </span>
                  </div>
                  <h2 className="text-base sm:text-lg font-black tracking-tight text-foreground">{item.title}</h2>
                  <div className="rounded-2xl border border-warm-200/60 bg-muted/20 p-4 text-xs font-medium text-foreground leading-relaxed whitespace-pre-line">
                    {item.content}
                  </div>
                </div>

                {canManage && (
                  <div className="flex shrink-0 items-center gap-2 self-start sm:self-auto">
                    {(item.status === 'DRAFT' || item.status === 'SCHEDULED') && (
                      <Button
                        size="sm"
                        onClick={() => act(item.id, 'publish')}
                        isLoading={busyId === item.id}
                        className="bg-forest-700 text-white font-bold gap-1.5 rounded-xl shadow-2xs"
                      >
                        <Send size={13} /> Publish
                      </Button>
                    )}
                    {item.status === 'PUBLISHED' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => act(item.id, 'resend')}
                        isLoading={busyId === item.id}
                        className="font-bold gap-1.5 rounded-xl text-forest-700 border-forest-200 hover:bg-forest-50"
                        title="Resend email, SMS and in-app notifications to audience"
                      >
                        <RotateCcw size={13} /> Resend
                      </Button>
                    )}
                    {item.status !== 'CANCELLED' && item.status !== 'EXPIRED' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => act(item.id, 'cancel')}
                        disabled={busyId === item.id}
                        className="font-bold gap-1.5 rounded-xl text-muted-foreground hover:text-danger-700"
                      >
                        <XCircle size={13} /> Cancel
                      </Button>
                    )}
                    {item.status !== 'PUBLISHED' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setPendingDelete(item)}
                        disabled={busyId === item.id}
                        className="p-2 rounded-xl text-danger-600 hover:bg-danger-50"
                        title="Delete announcement"
                      >
                        <Trash2 size={15} />
                      </Button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-warm-200/60 pt-3 text-[11px] font-bold text-muted-foreground">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="flex items-center gap-1.5 bg-muted/40 px-2.5 py-1 rounded-full border border-warm-200/60">
                    <Users size={13} className="text-forest-700" />
                    Audience: {(item.audiences || []).map((audience: any) => audience.audienceType).join(', ') || 'Everyone'}
                  </span>
                  <span>Author: {item.author ? `${item.author.firstName} ${item.author.lastName}` : 'School Office'}</span>
                </div>
                <span>
                  {item.status === 'SCHEDULED' && item.publishAt
                    ? `Scheduled for ${new Date(item.publishAt).toLocaleString()}`
                    : item.publishAt
                      ? `Published ${new Date(item.publishAt).toLocaleDateString()}`
                      : `Created ${new Date(item.createdAt).toLocaleDateString()}`}
                </span>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => { if (!saving) setCreateOpen(false); }}
        title="New Announcement"
        size="lg"
        footerActions={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={saving}>Cancel</Button>
            <Button onClick={createAnnouncement} isLoading={saving} className="bg-forest-700 text-white font-bold gap-2">
              <Send size={15} /> {form.mode === 'DRAFT' ? 'Save Draft' : form.mode === 'SCHEDULE' ? 'Schedule' : 'Publish'}
            </Button>
          </>
        }
      >
        <form onSubmit={createAnnouncement} className="space-y-4">
          <MessageTemplateGallery
            activeId={activeTemplateId}
            maxHeightClass="max-h-56"
            onSelect={(template) => {
              setForm((previous) => ({
                ...previous,
                title: previous.title.trim() ? previous.title : template.name,
                content: template.renderedContent,
              }));
              setActiveTemplateId(template.id);
            }}
          />

          <Input
            label="Title *"
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            placeholder="e.g. Mid-Term Break Notice"
            maxLength={160}
            required
          />

          <div>
            <label htmlFor="announcement-content" className="ml-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground block mb-1.5">
              Content *
            </label>
            <textarea
              id="announcement-content"
              value={form.content}
              onChange={(event) => setForm({ ...form, content: event.target.value })}
              rows={5}
              required
              placeholder="Write the message your school community will receive…"
              className="w-full rounded-2xl border border-warm-200/80 bg-card p-3.5 text-xs font-bold text-foreground placeholder:text-muted-foreground outline-none focus:border-forest-600 focus:ring-2 focus:ring-forest-600/20 shadow-2xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Priority *"
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              options={[
                { value: "LOW", label: "Low Priority" },
                { value: "NORMAL", label: "Normal Priority" },
                { value: "HIGH", label: "High Priority" },
                { value: "CRITICAL", label: "Critical Alert" },
              ]}
            />
            <Select
              label="Delivery Mode *"
              value={form.mode}
              onChange={(e) => setForm({ ...form, mode: e.target.value as any })}
              options={[
                { value: "PUBLISH", label: "Publish Immediately" },
                { value: "SCHEDULE", label: "Schedule for Later Date" },
                { value: "DRAFT", label: "Save as Draft" },
              ]}
            />
          </div>

          {form.mode === 'SCHEDULE' && (
            <Input
              label="Publish Date & Time *"
              type="datetime-local"
              value={form.publishAt}
              onChange={(event) => setForm({ ...form, publishAt: event.target.value })}
              required
            />
          )}

          <div>
            <label className="ml-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground block mb-1.5">Target Audience *</label>
            <div className="flex flex-wrap gap-2">
              {AUDIENCE_OPTIONS.map((option) => {
                const selected = form.audienceTypes.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => toggleAudience(option.value)}
                    className={`rounded-2xl border px-3.5 py-2 text-xs font-bold transition-all shadow-2xs ${
                      selected
                        ? 'border-forest-700 bg-forest-700 text-white'
                        : 'border-warm-200/80 bg-card text-foreground hover:bg-muted'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        title="Delete Announcement"
        size="sm"
        footerActions={
          <>
            <Button variant="outline" size="sm" onClick={() => setPendingDelete(null)}>Keep Announcement</Button>
            <Button
              size="sm"
              onClick={() => pendingDelete && remove(pendingDelete.id)}
              isLoading={!!pendingDelete && busyId === pendingDelete.id}
              className="bg-danger-600 hover:bg-danger-700 text-white font-bold gap-1.5"
            >
              <Trash2 size={15} /> Delete
            </Button>
          </>
        }
      >
        <p className="text-xs font-medium text-muted-foreground">
          Are you sure you want to delete &ldquo;{pendingDelete?.title}&rdquo;? This action cannot be undone.
        </p>
      </Modal>
    </div>
  );
}
