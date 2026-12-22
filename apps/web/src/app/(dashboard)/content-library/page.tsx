'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { uploadFileToStorage } from '@/lib/storage';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { confirmAction } from '@/components/ui/confirm-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Archive,
  ArchiveRestore,
  BookMarked,
  Eye,
  FileText,
  FolderOpen,
  Layers,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';

interface Topic {
  id: string;
  name: string;
  subjectId: string;
  parentId: string | null;
  documentCount?: number;
}

interface DocItem {
  id: string;
  title: string;
  description: string | null;
  sourceKind: 'UPLOAD' | 'TEXT';
  status: 'ACTIVE' | 'ARCHIVED';
  subjectId: string | null;
  subjectName: string | null;
  classId: string | null;
  academicYearId: string | null;
  termId: string | null;
  extractionState: string;
  charCount: number | null;
  wordCount: number | null;
  pageCount: number | null;
  aiSummary: string | null;
  topics: Array<{ id: string; name: string }>;
  createdAt: string;
  hasContent: boolean;
}

interface DocDetail extends DocItem {
  chunkCount: number;
  aiMeta?: any;
}

const EXTRACTION_BADGE: Record<string, { variant: 'neutral' | 'info' | 'success' | 'warning' | 'error'; label: string }> = {
  NONE: { variant: 'neutral', label: 'Not extracted' },
  PENDING: { variant: 'info', label: 'Queued' },
  RUNNING: { variant: 'info', label: 'Extracting…' },
  DONE: { variant: 'success', label: 'Indexed' },
  FAILED: { variant: 'error', label: 'Extraction failed' },
  SKIPPED: { variant: 'warning', label: 'Skipped' },
};

const emptyForm = {
  title: '',
  description: '',
  sourceKind: 'TEXT' as 'TEXT' | 'UPLOAD',
  text: '',
  fileAssetId: '',
  subjectId: '',
  classId: '',
  academicYearId: '',
  termId: '',
  topicIds: [] as string[],
  enrichWithAi: true,
};

export default function ContentLibraryPage() {
  const { activeSchoolId, user } = useAuth();
  const isAdmin = user?.roles?.some((r: string) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'].includes(r),
  );

  const [docs, setDocs] = useState<DocItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const limit = 20;

  const [search, setSearch] = useState('');
  const [filterSubjectId, setFilterSubjectId] = useState('');
  const [filterTopicId, setFilterTopicId] = useState('');
  const [filterStatus, setFilterStatus] = useState('ACTIVE');

  const [subjects, setSubjects] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [terms, setTerms] = useState<any[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [viewing, setViewing] = useState<DocDetail | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  const [showTopics, setShowTopics] = useState(false);
  const [topicSubjectId, setTopicSubjectId] = useState('');
  const [newTopicName, setNewTopicName] = useState('');
  const [newTopicParent, setNewTopicParent] = useState('');

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) params.set('search', search.trim());
      if (filterSubjectId) params.set('subjectId', filterSubjectId);
      if (filterTopicId) params.set('topicId', filterTopicId);
      if (filterStatus) params.set('status', filterStatus);
      const data: any = await apiFetch(`/teaching-content/documents?${params}`);
      setDocs(data?.items || []);
      setTotal(data?.total || 0);
    } catch {
      setDocs([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [page, search, filterSubjectId, filterTopicId, filterStatus]);

  useEffect(() => {
    if (activeSchoolId) void loadDocs();
  }, [activeSchoolId, loadDocs]);

  const loadTopics = useCallback(async (subjectId?: string) => {
    try {
      const qs = subjectId ? `?subjectId=${encodeURIComponent(subjectId)}` : '';
      const data: any = await apiFetch(`/teaching-content/topics${qs}`);
      setTopics(Array.isArray(data) ? data : []);
    } catch {
      setTopics([]);
    }
  }, []);

  useEffect(() => {
    if (!activeSchoolId) return;
    Promise.all([
      apiFetch('/subjects').then((d: any) => (Array.isArray(d) ? d : d?.items || [])),
      apiFetch('/classes').then((d: any) => (Array.isArray(d) ? d : d?.items || [])),
      apiFetch('/academic-years').then((d: any) => (Array.isArray(d) ? d : d?.items || [])),
    ])
      .then(([s, c, y]) => {
        setSubjects(s);
        setClasses(c);
        setAcademicYears(y);
        const current = y.find((yr: any) => yr.isCurrent);
        if (current) setForm((f) => ({ ...f, academicYearId: current.id }));
      })
      .catch(() => {});
    void loadTopics();
  }, [activeSchoolId, loadTopics]);

  useEffect(() => {
    if (!form.academicYearId) {
      setTerms([]);
      return;
    }
    apiFetch(`/academic-years/${form.academicYearId}/terms`)
      .then((d: any) => setTerms(Array.isArray(d) ? d : d?.items || []))
      .catch(() => setTerms([]));
  }, [form.academicYearId]);

  const subjectOptions = useMemo(
    () => subjects.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
    [subjects],
  );
  const classOptions = useMemo(() => classes.map((c) => ({ value: c.id, label: c.name })), [classes]);
  const yearOptions = useMemo(() => academicYears.map((y) => ({ value: y.id, label: y.name })), [academicYears]);
  const termOptions = useMemo(
    () => [{ value: '', label: 'None' }, ...terms.map((t) => ({ value: t.id, label: t.name }))],
    [terms],
  );
  const formTopics = useMemo(
    () => topics.filter((t) => !form.subjectId || t.subjectId === form.subjectId),
    [topics, form.subjectId],
  );
  const topicFilterOptions = useMemo(
    () => [
      { value: '', label: 'All topics' },
      ...topics.map((t) => ({ value: t.id, label: t.parentId ? `— ${t.name}` : t.name })),
    ],
    [topics],
  );

  async function handleFilePick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const result = await uploadFileToStorage(file, { purpose: 'TEACHING_CONTENT' });
      setForm((f) => ({ ...f, fileAssetId: result.assetId }));
      showFeedback('SUCCESS', `${file.name} uploaded. It will be parsed when you save.`);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleCreate() {
    if (!form.title.trim()) {
      showFeedback('ERROR', 'Give the material a title.');
      return;
    }
    if (form.sourceKind === 'TEXT' && !form.text.trim()) {
      showFeedback('ERROR', 'Paste the text of the material, or switch to file upload.');
      return;
    }
    if (form.sourceKind === 'UPLOAD' && !form.fileAssetId) {
      showFeedback('ERROR', 'Attach a file first.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/teaching-content/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim() || undefined,
          sourceKind: form.sourceKind,
          text: form.sourceKind === 'TEXT' ? form.text : undefined,
          fileAssetId: form.sourceKind === 'UPLOAD' ? form.fileAssetId : undefined,
          subjectId: form.subjectId || undefined,
          classId: form.classId || undefined,
          academicYearId: form.academicYearId || undefined,
          termId: form.termId || undefined,
          topicIds: form.topicIds.length ? form.topicIds : undefined,
          enrichWithAi: form.enrichWithAi,
        }),
      });
      showFeedback('SUCCESS', 'Content saved and indexed.');
      setShowForm(false);
      setForm({ ...emptyForm });
      void loadDocs();
      void loadTopics();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function openView(doc: DocItem) {
    setViewLoading(true);
    setViewing({ ...doc, chunkCount: 0 } as DocDetail);
    try {
      const detail: any = await apiFetch(`/teaching-content/documents/${doc.id}`);
      const content: any = await apiFetch(`/teaching-content/documents/${doc.id}/content`);
      setViewing({ ...detail, rawText: content?.rawText ?? null });
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
      setViewing(null);
    } finally {
      setViewLoading(false);
    }
  }

  async function handleReExtract(doc: DocItem, enrich: boolean) {
    try {
      await apiFetch(
        `/teaching-content/documents/${doc.id}/re-extract${enrich ? '?enrich=true' : ''}`,
        { method: 'POST' },
      );
      showFeedback('SUCCESS', enrich ? 'Re-indexed and refreshed the AI summary.' : 'Re-indexed.');
      void loadDocs();
      setViewing(null);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    }
  }

  async function handleArchive(doc: DocItem, archive: boolean) {
    try {
      await apiFetch(`/teaching-content/documents/${doc.id}/${archive ? 'archive' : 'restore'}`, {
        method: 'POST',
      });
      showFeedback('SUCCESS', archive ? 'Moved to archive.' : 'Restored to the library.');
      void loadDocs();
      void loadTopics();
      setViewing(null);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    }
  }

  async function handleDelete(doc: DocItem) {
    const ok = await confirmAction({
      title: 'Delete this material?',
      description: `"${doc.title}" and its index will be removed from the library. Files no longer referenced elsewhere are retired too.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiFetch(`/teaching-content/documents/${doc.id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Material deleted.');
      void loadDocs();
      void loadTopics();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    }
  }

  async function handleCreateTopic() {
    if (!newTopicName.trim() || !topicSubjectId) {
      showFeedback('ERROR', 'Pick a subject and type a topic name.');
      return;
    }
    try {
      await apiFetch('/teaching-content/topics', {
        method: 'POST',
        body: JSON.stringify({
          name: newTopicName.trim(),
          subjectId: topicSubjectId,
          parentId: newTopicParent || undefined,
        }),
      });
      setNewTopicName('');
      setNewTopicParent('');
      void loadTopics();
      showFeedback('SUCCESS', 'Topic added.');
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    }
  }

  async function handleDeleteTopic(topic: Topic) {
    const ok = await confirmAction({
      title: 'Delete topic?',
      description: `"${topic.name}" will be removed from all linked materials.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiFetch(`/teaching-content/topics/${topic.id}`, { method: 'DELETE' });
      void loadTopics();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / limit));
  const roots = topics.filter((t) => !t.parentId && (!topicSubjectId || t.subjectId === topicSubjectId));
  const viewText = (viewing as any)?.rawText || '';

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Content Library"
        description="Keep your teaching materials, notes and past resources organised by subject and topic."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowTopics(true)} leftIcon={<Layers className="h-4 w-4" />}>
              Topics
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setForm({ ...emptyForm, academicYearId: form.academicYearId });
                setShowForm(true);
              }}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Add material
            </Button>
          </div>
        }
      />

      <Card>
        <CardContent className="p-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              label="Search"
              value={search}
              placeholder="Title or description"
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            <Select
              label="Subject"
              value={filterSubjectId}
              onChange={(e) => {
                setFilterSubjectId(e.target.value);
                setPage(1);
              }}
              options={[{ value: '', label: 'All subjects' }, ...subjectOptions]}
            />
            <Select
              label="Topic"
              value={filterTopicId}
              onChange={(e) => {
                setFilterTopicId(e.target.value);
                setPage(1);
              }}
              options={topicFilterOptions}
            />
            <Select
              label="Status"
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value);
                setPage(1);
              }}
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'ARCHIVED', label: 'Archived' },
                { value: 'ALL', label: 'All' },
              ]}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-5"><SkeletonTable rows={5} /></div>
          ) : docs.length === 0 ? (
            <EmptyState
              icon={<FolderOpen className="h-6 w-6" />}
              title="No materials yet"
              description="Upload a PDF/Word document or paste notes to build your teaching content library."
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Topics</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Index</TableHead>
                    <TableHead>Added</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {docs.map((doc) => {
                    const badge = EXTRACTION_BADGE[doc.extractionState] || EXTRACTION_BADGE.NONE;
                    return (
                      <TableRow key={doc.id}>
                        <TableCell className="max-w-[260px]">
                          <div className="truncate font-medium">{doc.title}</div>
                          {doc.status === 'ARCHIVED' && <Badge variant="neutral">Archived</Badge>}
                        </TableCell>
                        <TableCell>{doc.subjectName || '—'}</TableCell>
                        <TableCell className="max-w-[180px] truncate">
                          {doc.topics.length ? doc.topics.map((t) => t.name).join(', ') : '—'}
                        </TableCell>
                        <TableCell>
                          {doc.sourceKind === 'UPLOAD' ? <FileText className="h-4 w-4" /> : <BookMarked className="h-4 w-4" />}
                        </TableCell>
                        <TableCell>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                          {doc.charCount ? (
                            <div className="mt-0.5 text-2xs text-muted-foreground">
                              {(doc.wordCount || 0).toLocaleString()} words
                              {doc.pageCount ? ` · ${doc.pageCount} pages` : ''}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>{new Date(doc.createdAt).toLocaleDateString()}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="sm" onClick={() => openView(doc)} title="View">
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleReExtract(doc, false)}
                              title="Re-index text"
                            >
                              <RefreshCw className="h-4 w-4" />
                            </Button>
                            {doc.status === 'ACTIVE' ? (
                              <Button variant="ghost" size="sm" onClick={() => handleArchive(doc, true)} title="Archive">
                                <Archive className="h-4 w-4" />
                              </Button>
                            ) : (
                              <Button variant="ghost" size="sm" onClick={() => handleArchive(doc, false)} title="Restore">
                                <ArchiveRestore className="h-4 w-4" />
                              </Button>
                            )}
                            {isAdmin && (
                              <Button variant="ghost" size="sm" onClick={() => handleDelete(doc)} title="Delete">
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          {!loading && pageCount > 1 && (
            <div className="flex items-center justify-between border-t border-border px-5 py-3 text-sm">
              <span className="text-muted-foreground">{total} material(s)</span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <span>
                  {page} / {pageCount}
                </span>
                <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ------------------------------------------------ add material modal */}
      <Modal isOpen={showForm} onClose={() => setShowForm(false)} title="Add teaching material" size="lg">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Input
              label="Description (optional)"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant={form.sourceKind === 'TEXT' ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setForm({ ...form, sourceKind: 'TEXT' })}
            >
              Paste text
            </Button>
            <Button
              variant={form.sourceKind === 'UPLOAD' ? 'primary' : 'outline'}
              size="sm"
              leftIcon={<Upload className="h-4 w-4" />}
              onClick={() => setForm({ ...form, sourceKind: 'UPLOAD' })}
            >
              Upload file
            </Button>
          </div>

          {form.sourceKind === 'TEXT' ? (
            <Textarea
              label="Material text"
              rows={9}
              value={form.text}
              placeholder="Paste notes, textbook passages, or any teaching material here…"
              onChange={(e) => setForm({ ...form, text: e.target.value })}
            />
          ) : (
            <div className="space-y-2">
              <input ref={fileInputRef} type="file" accept=".pdf,.docx,.txt,.md,.csv" className="hidden" onChange={handleFilePick} />
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  leftIcon={<Upload className="h-4 w-4" />}
                >
                  {uploading ? 'Uploading…' : 'Choose file'}
                </Button>
                <span className="text-sm text-muted-foreground">
                  {form.fileAssetId ? 'File attached — parsed on save' : 'PDF, DOCX, TXT, MD or CSV'}
                </span>
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Subject"
              value={form.subjectId}
              onChange={(e) => setForm({ ...form, subjectId: e.target.value, topicIds: [] })}
              options={[{ value: '', label: 'No subject' }, ...subjectOptions]}
            />
            <Select
              label="Class (optional)"
              value={form.classId}
              onChange={(e) => setForm({ ...form, classId: e.target.value })}
              options={[{ value: '', label: 'Any class' }, ...classOptions]}
            />
            <Select
              label="Academic year"
              value={form.academicYearId}
              onChange={(e) => setForm({ ...form, academicYearId: e.target.value, termId: '' })}
              options={[{ value: '', label: 'None' }, ...yearOptions]}
            />
            <Select
              label="Term"
              value={form.termId}
              onChange={(e) => setForm({ ...form, termId: e.target.value })}
              options={termOptions}
            />
          </div>

          {form.subjectId && (
            <div>
              <div className="mb-1 text-sm font-medium">Topics covered</div>
              <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto rounded-surface border border-border p-2">
                {formTopics.length === 0 ? (
                  <span className="text-sm text-muted-foreground">No topics for this subject yet — add some via Topics.</span>
                ) : (
                  formTopics.map((t) => (
                    <label
                      key={t.id}
                      className={`flex cursor-pointer items-center gap-1.5 rounded-control border px-2 py-1 text-xs ${
                        t.parentId ? 'ml-1' : ''
                      } ${
                        form.topicIds.includes(t.id)
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border text-muted-foreground'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={form.topicIds.includes(t.id)}
                        onChange={() =>
                          setForm((f) => ({
                            ...f,
                            topicIds: f.topicIds.includes(t.id)
                              ? f.topicIds.filter((id) => id !== t.id)
                              : [...f.topicIds, t.id],
                          }))
                        }
                      />
                      {t.name}
                    </label>
                  ))
                )}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.enrichWithAi}
              onChange={(e) => setForm({ ...form, enrichWithAi: e.target.checked })}
              className="h-4 w-4 rounded border-border"
            />
            <Sparkles className="h-4 w-4 text-primary" />
            Generate an AI summary and key points (uses your school&apos;s AI plan; skipped automatically if AI is off)
          </label>

          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={saving || uploading} onClick={handleCreate}>
              {saving ? 'Saving & indexing…' : 'Save material'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* ------------------------------------------------------ view modal */}
      <Modal isOpen={!!viewing} onClose={() => setViewing(null)} title={viewing?.title || 'Material'} size="xl">
        {viewLoading ? (
          <div className="p-5"><SkeletonTable rows={4} /></div>
        ) : viewing ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge variant={(EXTRACTION_BADGE[viewing.extractionState] || EXTRACTION_BADGE.NONE).variant}>
                {(EXTRACTION_BADGE[viewing.extractionState] || EXTRACTION_BADGE.NONE).label}
              </Badge>
              <span className="text-muted-foreground">
                {viewing.sourceKind === 'UPLOAD' ? 'Uploaded file' : 'Pasted text'}
                {viewing.wordCount ? ` · ${viewing.wordCount.toLocaleString()} words` : ''}
                {viewing.pageCount ? ` · ${viewing.pageCount} pages` : ''}
                {viewing.chunkCount ? ` · ${viewing.chunkCount} indexed chunks` : ''}
              </span>
              {viewing.subjectName && <Badge variant="info">{viewing.subjectName}</Badge>}
              {viewing.topics?.map((t) => (
                <Badge key={t.id} variant="neutral">{t.name}</Badge>
              ))}
            </div>

            {viewing.extractionState === 'FAILED' && (
              <Alert type="warning" title="Text extraction failed">
                {(viewing as any).extractionError || 'The file could not be read. Try re-indexing, or paste the text instead.'}
              </Alert>
            )}

            {viewing.aiSummary && (
              <div className="rounded-surface border border-border bg-muted/30 p-3">
                <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
                  <Sparkles className="h-4 w-4 text-primary" /> AI summary
                </div>
                <p className="whitespace-pre-wrap text-sm">{viewing.aiSummary}</p>
                {viewing.aiMeta?.analysis?.keyPoints?.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {viewing.aiMeta.analysis.keyPoints.slice(0, 6).map((k: string, i: number) => (
                      <li key={i}>{k}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {viewing.aiMeta?.enrichment === 'SKIPPED' && (
              <p className="text-xs text-muted-foreground">AI summary skipped: {viewing.aiMeta.reason}</p>
            )}

            <div>
              <div className="mb-1 text-sm font-semibold">Content</div>
              <div className="max-h-[40vh] overflow-y-auto whitespace-pre-wrap rounded-surface border border-border p-3 text-sm">
                {viewText ? viewText.slice(0, 20000) : 'No stored text yet.'}
                {viewText.length > 20000 ? '\n… preview truncated; the full text remains indexed.' : ''}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => handleReExtract(viewing, false)} leftIcon={<RefreshCw className="h-4 w-4" />}>
                Re-index
              </Button>
              <Button variant="outline" size="sm" onClick={() => handleReExtract(viewing, true)} leftIcon={<Sparkles className="h-4 w-4" />}>
                Refresh AI summary
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleArchive(viewing, viewing.status === 'ACTIVE')}
                leftIcon={viewing.status === 'ACTIVE' ? <Archive className="h-4 w-4" /> : <ArchiveRestore className="h-4 w-4" />}
              >
                {viewing.status === 'ACTIVE' ? 'Archive' : 'Restore'}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* ---------------------------------------------------- topics modal */}
      <Modal isOpen={showTopics} onClose={() => setShowTopics(false)} title="Curriculum topics" size="lg">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <Select
              label="Subject"
              value={topicSubjectId}
              onChange={(e) => {
                setTopicSubjectId(e.target.value);
                setNewTopicParent('');
              }}
              options={[{ value: '', label: 'Select subject' }, ...subjectOptions]}
            />
            <div className="flex items-end">
              <span className="text-xs text-muted-foreground">Topics organise materials and power AI lesson tools.</span>
            </div>
          </div>

          {topicSubjectId && (
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Input label="New topic / subtopic name" value={newTopicName} onChange={(e) => setNewTopicName(e.target.value)} />
              <Select
                label="Parent topic (optional)"
                value={newTopicParent}
                onChange={(e) => setNewTopicParent(e.target.value)}
                options={[{ value: '', label: '— Root topic —' }, ...roots.map((t) => ({ value: t.id, label: t.name }))]}
              />
              <div className="flex items-end">
                <Button variant="primary" size="sm" onClick={handleCreateTopic} leftIcon={<Plus className="h-4 w-4" />}>
                  Add
                </Button>
              </div>
            </div>
          )}

          <div className="max-h-[45vh] space-y-1 overflow-y-auto">
            {roots.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                {topicSubjectId ? 'No topics for this subject yet.' : 'Choose a subject to manage its topics.'}
              </p>
            ) : (
              roots.map((root) => (
                <div key={root.id}>
                  <div className="flex items-center justify-between rounded-control px-2 py-1.5 hover:bg-muted/50">
                    <span className="text-sm font-medium">{root.name}</span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      {root.documentCount ?? 0} material(s)
                      <Button variant="ghost" size="sm" onClick={() => handleDeleteTopic(root)} title="Delete topic">
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </span>
                  </div>
                  {topics
                    .filter((t) => t.parentId === root.id)
                    .map((child) => (
                      <div key={child.id} className="ml-5 flex items-center justify-between rounded-control px-2 py-1 hover:bg-muted/50">
                        <span className="text-sm text-muted-foreground">{child.name}</span>
                        <span className="flex items-center gap-2 text-xs text-muted-foreground">
                          {child.documentCount ?? 0} material(s)
                          <Button variant="ghost" size="sm" onClick={() => handleDeleteTopic(child)} title="Delete subtopic">
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </span>
                      </div>
                    ))}
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
