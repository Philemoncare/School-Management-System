'use client';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  Bell,
  Calendar,
  CheckCircle,
  Loader2,
  Mail,
  Megaphone,
  Plus,
  Send,
  Smartphone,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Inbox,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { SearchableChecklist } from '@/components/ui/checklist';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles, isPlatformOperator } from '@/lib/auth/roles';

const emptyForm = {
  title: '',
  content: '',
  priority: 'NORMAL',
  publishImmediately: false,
  expiresAt: '',
  allSchools: true,
  schoolIds: [] as string[],
  sendEmail: false,
  sendSms: false,
};

export default function AnnouncementsPage() {
  const { user, activeSchoolId } = useAuth();
  const canOperate = isPlatformOperator(collectUserRoles(user, activeSchoolId));
  const [items, setItems] = useState<any[]>([]);
  const [schools, setSchools] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createError, setCreateError] = useState('');
  const [publishError, setPublishError] = useState('');
  const [result, setResult] = useState<any>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<any>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState<any>(null);
  const [publishForm, setPublishForm] = useState({ allSchools: true, schoolIds: [] as string[], sendEmail: false, sendSms: false });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadAll();
  }, []);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [announcements, schoolData] = await Promise.all([
        apiFetch('/super-admin/announcements'),
        apiFetch('/super-admin/schools?all=true&take=500&sort=name&status=ACTIVE,TRIAL'),
      ]);
      setItems(announcements);
      setSchools(schoolData.items || []);
    } catch (err: any) {
      setError(err.message || 'Unable to load announcements');
    } finally {
      setLoading(false);
    }
  }

  function openCreate() {
    setForm({ ...emptyForm });
    setCreateError('');
    setCreateOpen(true);
  }

  async function createAnnouncement() {
    if (!form.title.trim() || !form.content.trim()) return setCreateError('Title and content are required.');
    if (!form.allSchools && form.schoolIds.length === 0) return setCreateError('Select at least one school or target all schools.');
    setSaving(true);
    setCreateError('');
    try {
      const created = await apiFetch('/super-admin/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title.trim(),
          content: form.content.trim(),
          priority: form.priority,
          publishImmediately: form.publishImmediately,
          expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : undefined,
          allSchools: form.allSchools,
          schoolIds: form.allSchools ? [] : form.schoolIds,
          sendEmail: form.sendEmail,
          sendSms: form.sendSms,
        }),
      });
      setCreateOpen(false);
      if (created.delivery) setResult({ ...created.delivery, title: created.title, action: 'published' });
      await loadAll();
    } catch (err: any) {
      setCreateError(err.message || 'Unable to create announcement');
    } finally {
      setSaving(false);
    }
  }

  function openPublish(item: any) {
    setPublishing(item);
    setPublishForm({ allSchools: true, schoolIds: [], sendEmail: false, sendSms: false });
    setPublishError('');
  }

  async function publish() {
    if (!publishing) return;
    if (!publishForm.allSchools && publishForm.schoolIds.length === 0) return setPublishError('Select at least one school or target all schools.');
    setBusy(true);
    setPublishError('');
    try {
      const published = await apiFetch(`/super-admin/announcements/${publishing.id}/publish`, {
        method: 'POST',
        body: JSON.stringify({
          allSchools: publishForm.allSchools,
          schoolIds: publishForm.allSchools ? [] : publishForm.schoolIds,
          sendEmail: publishForm.sendEmail,
          sendSms: publishForm.sendSms,
        }),
      });
      setPublishing(null);
      if (published.delivery) setResult({ ...published.delivery, title: published.title, action: published.delivery.alreadyDelivered ? 'already published' : 'published' });
      await loadAll();
    } catch (err: any) {
      setPublishError(err.message || 'Unable to publish announcement');
    } finally {
      setBusy(false);
    }
  }

  function toggleFormSchool(id: string) {
    setForm((current: any) => ({
      ...current,
      schoolIds: current.schoolIds.includes(id) ? current.schoolIds.filter((schoolId: string) => schoolId !== id) : [...current.schoolIds, id],
    }));
  }

  function togglePublishSchool(id: string) {
    setPublishForm((current) => ({
      ...current,
      schoolIds: current.schoolIds.includes(id) ? current.schoolIds.filter((schoolId) => schoolId !== id) : [...current.schoolIds, id],
    }));
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Megaphone className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Global Platform Broadcasts
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Platform System Announcements
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Broadcast platform-wide notices, maintenance updates, and critical alerts across onboarded schools.
          </p>
        </div>
        {canOperate && (
          <Button onClick={openCreate} className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs shrink-0">
            <Plus size={16} /> New Announcement
          </Button>
        )}
      </div>

      {error && (
        <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 shadow-2xs">{error}</div>
      )}

      {result && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3 shadow-2xs">
          <CheckCircle2 className="mt-0.5 text-emerald-600 shrink-0" size={20} />
          <div className="flex-1 text-xs">
            <p className="font-bold text-emerald-900">“{result.title}” {result.action}</p>
            {result.alreadyDelivered ? (
              <p className="mt-1 font-semibold text-emerald-800">
                Delivery was already processed for {result.recipients ?? 0} recipient(s) across {result.schools ?? 0} school(s). No duplicate messages were sent.
              </p>
            ) : (
              <p className="mt-1 font-semibold text-emerald-800">
                Recipients: {result.recipients ?? 0} &bull; Emails sent: {result.sent ?? 0} &bull; Email failures: {result.failed ?? 0} &bull; SMS sent: {result.smsSent ?? 0} &bull; SMS failures: {result.smsFailed ?? 0} &bull; Schools: {result.schools ?? 0}
              </p>
            )}
          </div>
          <button onClick={() => setResult(null)} className="text-emerald-800 text-xs font-black uppercase">Dismiss</button>
        </div>
      )}

      {loading ? (
        <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
          <Loader2 className="animate-spin text-forest-700" size={24} /> Loading announcements…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-3xl border border-warm-200/80 bg-card p-12 text-center space-y-3 shadow-xs">
          <Bell className="mx-auto text-muted-foreground/40" size={48} />
          <p className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">No Platform Announcements Published</p>
          {canOperate && (
            <Button onClick={openCreate} className="bg-forest-700 text-white font-bold gap-2">
              <Plus size={16} /> Create First Announcement
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {items.map((item) => (
            <div key={item.id} className="rounded-3xl border border-warm-200/80 bg-card p-6 shadow-xs hover:border-forest-500/30 transition-all space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={item.status} />
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase border ${
                      item.priority === 'CRITICAL' || item.priority === 'HIGH' ? 'bg-danger-50 text-danger-800 border-danger-200' : 'bg-muted text-muted-foreground border-warm-200'
                    }`}>{item.priority} Priority</span>
                    <span className="text-[10px] font-bold uppercase text-muted-foreground bg-muted px-2 py-0.5 rounded-full border border-warm-200/60">{item._count?.notifications || 0} notifications</span>
                  </div>
                  <h3 className="text-base sm:text-lg font-black tracking-tight text-foreground">{item.title}</h3>
                  <div className="rounded-2xl border border-warm-200/60 bg-muted/20 p-4 text-xs font-medium text-foreground leading-relaxed whitespace-pre-line">
                    {item.content}
                  </div>
                </div>
                {canOperate && item.status === 'DRAFT' && (
                  <Button onClick={() => openPublish(item)} className="bg-forest-700 text-white font-bold gap-2 rounded-xl shrink-0">
                    <Send size={15} /> Publish
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-warm-200/60 pt-3 text-[11px] font-bold text-muted-foreground">
                <div className="flex flex-wrap items-center gap-4">
                  <span>Author: {item.author ? `${item.author.firstName} ${item.author.lastName}` : 'System'}</span>
                  <span className="flex items-center gap-1.5"><Calendar size={12} /> Created {new Date(item.createdAt).toLocaleString()}</span>
                </div>
                {item.expiresAt && <span>Expires {new Date(item.expiresAt).toLocaleString()}</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Platform Announcement"
        size="lg"
        footerActions={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={createAnnouncement} isLoading={saving} className="bg-forest-700 text-white font-bold gap-2">
              {form.publishImmediately ? 'Publish Immediately' : 'Save as Draft'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {createError && (
            <div className="rounded-2xl border border-danger-200 bg-danger-50 p-3.5 text-xs font-bold text-danger-700">{createError}</div>
          )}
          <Input label="Title *" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Scheduled System Maintenance Notice" />
          <div>
            <label className="ml-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground block mb-1.5">Announcement Content *</label>
            <textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} rows={5} className="w-full rounded-2xl border border-warm-200/80 bg-card p-3.5 text-xs font-bold text-foreground placeholder:text-muted-foreground outline-hidden focus:border-forest-600 focus:ring-2 focus:ring-forest-600/20 shadow-2xs" />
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
            <Input label="Expiration Date (optional)" type="datetime-local" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
              <input type="checkbox" checked={form.publishImmediately} onChange={(e) => setForm({ ...form, publishImmediately: e.target.checked })} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
              <span className="text-xs font-bold text-foreground">Publish Immediately</span>
            </label>
            <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
              <input type="checkbox" checked={form.sendEmail} onChange={(e) => setForm({ ...form, sendEmail: e.target.checked })} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
              <span className="flex items-center gap-1 text-xs font-bold text-foreground"><Mail size={13} /> Email Broadcast</span>
            </label>
            <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
              <input type="checkbox" checked={form.sendSms} onChange={(e) => setForm({ ...form, sendSms: e.target.checked })} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
              <span className="flex items-center gap-1 text-xs font-bold text-foreground"><Smartphone size={13} /> SMS Broadcast</span>
            </label>
          </div>
          <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
            <input type="checkbox" checked={form.allSchools} onChange={(e) => setForm({ ...form, allSchools: e.target.checked })} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
            <span className="text-xs font-bold text-foreground">Target All Registered Schools</span>
          </label>
          {!form.allSchools && (
            <SearchableChecklist
              items={schools.map((school) => ({
                id: school.id,
                label: school.name,
                description: school.code,
              }))}
              selectedIds={form.schoolIds}
              onToggle={toggleFormSchool}
              searchPlaceholder="Search schools…"
              emptyMessage="No schools match this search."
              label="Target Specific Schools"
            />
          )}
        </div>
      </Modal>

      {/* Publish Modal */}
      <Modal
        isOpen={!!publishing}
        onClose={() => setPublishing(null)}
        title={`Publish “${publishing?.title || ''}”`}
        footerActions={
          <>
            <Button variant="outline" onClick={() => setPublishing(null)}>Cancel</Button>
            <Button onClick={publish} isLoading={busy} className="bg-forest-700 text-white font-bold gap-2" leftIcon={<Send size={15} />}>
              Publish Announcement
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {publishError && (
            <div className="rounded-2xl border border-danger-200 bg-danger-50 p-3.5 text-xs font-bold text-danger-700">{publishError}</div>
          )}
          <p className="text-xs font-medium text-muted-foreground">Publishing creates in-app notifications for every targeted school administrator.</p>
          <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
            <input type="checkbox" checked={publishForm.allSchools} onChange={(e) => setPublishForm({ ...publishForm, allSchools: e.target.checked })} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
            <span className="text-xs font-bold text-foreground">All Active Schools</span>
          </label>
          {!publishForm.allSchools && (
            <SearchableChecklist
              items={schools.map((school) => ({
                id: school.id,
                label: school.name,
                description: school.code,
              }))}
              selectedIds={publishForm.schoolIds}
              onToggle={togglePublishSchool}
              searchPlaceholder="Search schools…"
              emptyMessage="No schools match this search."
              label="Select Target Schools"
            />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
              <input type="checkbox" checked={publishForm.sendEmail} onChange={(e) => setPublishForm({ ...publishForm, sendEmail: e.target.checked })} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
              <span className="flex items-center gap-1 text-xs font-bold text-foreground"><Mail size={13} /> Send Email Broadcast</span>
            </label>
            <label className="flex items-center gap-2 rounded-2xl border border-warm-200/80 p-3 bg-muted/20">
              <input type="checkbox" checked={publishForm.sendSms} onChange={(e) => setPublishForm({ ...publishForm, sendSms: e.target.checked })} className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600" />
              <span className="flex items-center gap-1 text-xs font-bold text-foreground"><Smartphone size={13} /> Send SMS Broadcast</span>
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function StatusBadge({ status }: any) {
  const styles: any = {
    DRAFT: 'bg-muted text-muted-foreground border-warm-200',
    SCHEDULED: 'bg-amber-50 text-amber-800 border-amber-200',
    PUBLISHED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    CANCELLED: 'bg-danger-50 text-danger-800 border-danger-200',
    ARCHIVED: 'bg-muted text-muted-foreground border-warm-200',
  };
  return <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase border ${styles[status] || 'bg-muted text-muted-foreground'}`}>{status}</span>;
}
