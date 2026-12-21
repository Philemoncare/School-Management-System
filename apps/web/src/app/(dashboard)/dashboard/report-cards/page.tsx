'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch, apiFetchBlob } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { showFeedback } from '@/components/layout/global-feedback';
import { confirmAction } from '@/components/ui/confirm-dialog';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle,
  Download,
  Edit3,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Lock,
  Palette,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';

function cardIncomplete(card: any): boolean {
  if (card?.isIncomplete) return true;
  return Array.isArray(card?.subjectSnapshots) && card.subjectSnapshots.some((s: any) => s?.isIncomplete);
}

function triggerDownload(blob: Blob, filename: string | null, fallback: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || fallback;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const STATUS_STYLES: Record<string, string> = {
  DRAFT: 'bg-warm-100 text-warm-700',
  GENERATED: 'bg-sage-100 text-forest-800',
  PUBLISHED: 'bg-success-50 text-success-700',
  LOCKED: 'bg-warning-50 text-warning-700',
};

export default function ReportCardsArchivePage() {
  const [cards, setCards] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [years, setYears] = useState<any[]>([]);
  const [terms, setTerms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [filters, setFilters] = useState({
    academicYearId: '',
    termId: '',
    classId: '',
    status: '',
    search: '',
  });
  const [editing, setEditing] = useState<any | null>(null);

  useEffect(() => {
    Promise.all([apiFetch('/classes'), apiFetch('/academic-years')])
      .then(([classesData, yearsData]) => {
        const yearList = Array.isArray(yearsData) ? yearsData : [];
        const classList = Array.isArray(classesData) ? classesData : [];
        setYears(yearList);
        setClasses(classList);
        const current = yearList.find((y: any) => y.isCurrent) || yearList[0];
        if (current) setFilters((prev) => ({ ...prev, academicYearId: current.id }));
      })
      .catch((err) => setError(err?.message || 'Could not load options.'));
  }, []);

  useEffect(() => {
    if (!filters.academicYearId) {
      setTerms([]);
      return;
    }
    apiFetch(`/academic-terms/by-year/${filters.academicYearId}`)
      .then((data) => setTerms(Array.isArray(data) ? data : []))
      .catch(() => setTerms([]));
  }, [filters.academicYearId]);

  const loadCards = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filters.academicYearId) params.set('academicYearId', filters.academicYearId);
      if (filters.termId) params.set('termId', filters.termId);
      if (filters.classId) params.set('classId', filters.classId);
      if (filters.status) params.set('status', filters.status);
      if (filters.search.trim()) params.set('search', filters.search.trim());
      const data = await apiFetch(`/results/report-cards?${params.toString()}`);
      setCards(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message || 'Could not load report cards.');
      setCards([]);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    const timer = setTimeout(() => loadCards(), 250);
    return () => clearTimeout(timer);
  }, [loadCards]);

  const counts = useMemo(() => {
    const result: Record<string, number> = { PUBLISHED: 0, GENERATED: 0, LOCKED: 0, DRAFT: 0 };
    for (const card of cards) result[card.status] = (result[card.status] || 0) + 1;
    return result;
  }, [cards]);

  const incompleteCount = useMemo(
    () => cards.filter((card) => cardIncomplete(card)).length,
    [cards],
  );

  async function downloadCardPdf(card: any) {
    setBusyId(`${card.id}:pdf`);
    try {
      const { blob, filename } = await apiFetchBlob(`/results/report-cards/${card.id}/pdf`);
      triggerDownload(blob, filename, `report-card-${card.student?.studentNumber || card.id}.pdf`);
      showFeedback('SUCCESS', 'Report card PDF downloaded.');
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not download the PDF.');
    } finally {
      setBusyId(null);
    }
  }

  async function downloadBatchPdf() {
    if (!filters.academicYearId || !filters.classId) {
      showFeedback('ERROR', 'Select an academic year and class to download a batch PDF.');
      return;
    }
    setBatchBusy(true);
    try {
      const params = new URLSearchParams({ academicYearId: filters.academicYearId, classId: filters.classId });
      if (filters.termId) params.set('termId', filters.termId);
      if (filters.status) params.set('status', filters.status);
      const { blob, filename } = await apiFetchBlob(`/results/report-cards/batch/pdf?${params.toString()}`);
      triggerDownload(blob, filename, 'report-cards-batch.pdf');
      showFeedback('SUCCESS', 'Batch PDF downloaded.');
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not download the batch PDF.');
    } finally {
      setBatchBusy(false);
    }
  }

  async function publishCard(card: any) {
    const confirmed = await confirmAction({
      title: 'Approve and publish this report card?',
      description: 'The report card will be published and visible to parents and students. Published cards can still be locked later to prevent further changes.',
      confirmLabel: 'Publish',
    });
    if (!confirmed) return;
    setBusyId(`${card.id}:publish`);
    try {
      const res: any = await apiFetch(`/results/report-cards/${card.id}/publish`, { method: 'PATCH' });
      const published = Number(res?.published ?? 0);
      showFeedback(
        published > 0 ? 'SUCCESS' : 'WARNING',
        res?.message ||
          (published > 0
            ? 'Report card approved and published.'
            : 'This report card is incomplete and was not published. Resolve missing marks first.'),
      );
      loadCards();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not publish the report card.');
    } finally {
      setBusyId(null);
    }
  }

  async function lockCard(card: any) {
    if (
      !(await confirmAction({
        title: 'Lock this report card?',
        description: 'Locked cards cannot be modified.',
        confirmLabel: 'Lock report card',
      }))
    ) {
      return;
    }
    setBusyId(`${card.id}:lock`);
    try {
      await apiFetch(`/results/report-cards/${card.id}/lock`, { method: 'PATCH' });
      showFeedback('SUCCESS', 'Report card locked.');
      loadCards();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not lock the report card.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex items-start gap-4">
          <Link
            href="/dashboard/results"
            aria-label="Back to results"
            className="rounded-2xl border border-warm-200 bg-card p-2.5 text-warm-400 shadow-xs transition-all hover:text-forest-700"
          >
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-3">
              <FileSpreadsheet className="text-forest-700" /> Report cards
            </h1>
            <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-warm-500">
              Review, approve, lock and print official school-branded report cards
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/report-cards/template">
            <Button variant="outline" leftIcon={<Palette size={16} />}>Design template</Button>
          </Link>
          <Link href="/dashboard/report-cards/generate">
            <Button leftIcon={<Plus size={16} />}>Generate report cards</Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(['PUBLISHED', 'GENERATED', 'LOCKED', 'DRAFT'] as const).map((status) => (
          <div key={status} className="rounded-xl border border-warm-200 bg-card p-4 shadow-xs">
            <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">{status}</p>
            <p className="mt-1 text-2xl font-semibold text-charcoal-900">{counts[status] || 0}</p>
          </div>
        ))}
        <div className="rounded-xl border border-warning-200 bg-warning-50 p-4 shadow-xs">
          <p className="text-[10px] font-bold uppercase tracking-wide text-warning-700">Incomplete</p>
          <p className="mt-1 text-2xl font-semibold text-warning-900">{incompleteCount}</p>
        </div>
      </div>

      {incompleteCount > 0 && (
        <Alert type="warning" title={`${incompleteCount} report card${incompleteCount === 1 ? ' is' : 's are'} incomplete`}>
          Cards flagged incomplete have at least one subject result with missing marks. They cannot be
          approved and published until the missing marks are resolved. Already-published cards keep their
          stored snapshots and are not changed.
        </Alert>
      )}

      <div className="rounded-xl border border-warm-200 bg-card shadow-xs">
        <div className="grid grid-cols-1 gap-3 border-b border-warm-100 p-4 sm:grid-cols-2 lg:grid-cols-6">
          <Select
            label="Academic year"
            value={filters.academicYearId}
            onChange={(e) => setFilters({ ...filters, academicYearId: e.target.value, termId: '' })}
            options={[{ value: '', label: 'All years' }, ...years.map((y) => ({ value: y.id, label: y.name }))]}
          />
          <Select
            label="Term"
            value={filters.termId}
            onChange={(e) => setFilters({ ...filters, termId: e.target.value })}
            options={[{ value: '', label: 'All terms' }, ...terms.map((t) => ({ value: t.id, label: t.name }))]}
          />
          <Select
            label="Class"
            value={filters.classId}
            onChange={(e) => setFilters({ ...filters, classId: e.target.value })}
            options={[{ value: '', label: 'All classes' }, ...classes.map((c) => ({ value: c.id, label: c.name }))]}
          />
          <Select
            label="Status"
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            options={[
              { value: '', label: 'All statuses' },
              { value: 'DRAFT', label: 'Draft' },
              { value: 'GENERATED', label: 'Generated' },
              { value: 'PUBLISHED', label: 'Published' },
              { value: 'LOCKED', label: 'Locked' },
            ]}
          />
          <div className="lg:col-span-2">
            <label className="mb-1.5 block text-xs font-semibold text-charcoal-700">Search student</label>
            <div className="flex items-center rounded-lg border border-warm-200 bg-card px-3 py-2">
              <Search size={16} className="mr-2 text-warm-400" />
              <input
                type="search"
                value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                placeholder="Name or student number…"
                className="w-full border-none bg-transparent text-sm text-charcoal-900 placeholder:text-warm-400 focus:outline-hidden"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-warm-100 bg-ivory-50/60 px-4 py-3">
          <p className="text-xs font-semibold text-warm-500">
            {loading ? 'Loading…' : `${cards.length} report card${cards.length === 1 ? '' : 's'} found`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={loadCards} disabled={loading} leftIcon={<RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />}>
              Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={downloadBatchPdf} isLoading={batchBusy} leftIcon={<FileDown size={14} />}>
              Batch PDF
            </Button>
          </div>
        </div>

        {error && (
          <div role="alert" className="flex items-center gap-2 border-b border-danger-100 bg-danger-50 p-4 text-xs font-semibold text-danger-700">
            <AlertCircle size={16} /> {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-3 py-20 text-sm font-medium text-warm-500">
            <Loader2 className="h-5 w-5 animate-spin text-forest-700" /> Loading report cards…
          </div>
        ) : cards.length === 0 ? (
          <div className="p-10 text-center">
            <FileText className="mx-auto h-10 w-10 text-warm-300" />
            <p className="mt-3 text-sm font-semibold text-charcoal-900">No report cards match these filters</p>
            <p className="mt-1 text-xs text-warm-500">
              Publish class results, then generate report cards for that class and term.
            </p>
            <Link href="/dashboard/report-cards/generate" className="mt-4 inline-block">
              <Button size="sm" leftIcon={<Plus size={14} />}>Generate report cards</Button>
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-warm-200 text-sm">
              <thead className="bg-ivory-50/50">
                <tr>
                  {['Student', 'Class / Period', 'Performance', 'Status', 'Issued', 'Actions'].map((heading) => (
                    <th key={heading} className="px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-warm-400">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-warm-100 bg-card">
                {cards.map((card) => {
                  const studentName = [card.student?.firstName, card.student?.lastName].filter(Boolean).join(' ');
                  const lockedOrPublished = ['PUBLISHED', 'LOCKED'].includes(card.status);
                  const incomplete = cardIncomplete(card);
                  const incompleteSubjects = (card.subjectSnapshots || []).filter((s: any) => s.isIncomplete).length;
                  const previewHref = `/dashboard/report-cards/preview?studentId=${card.studentId}&academicYearId=${card.academicYearId}${card.termId ? `&termId=${card.termId}` : ''}`;
                  return (
                    <tr key={card.id} className="hover:bg-sage-50/30">
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          {card.student?.photoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={card.student.photoUrl} alt="" className="h-9 w-9 rounded-lg border border-warm-200 object-cover" />
                          ) : (
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sage-100 text-xs font-bold text-forest-800">
                              {(card.student?.firstName?.[0] || '') + (card.student?.lastName?.[0] || '')}
                            </div>
                          )}
                          <div>
                            <p className="font-semibold text-charcoal-900">{studentName || 'Student'}</p>
                            <p className="font-mono text-[11px] text-warm-500">{card.student?.studentNumber}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-semibold text-charcoal-800">{card.class?.name || '-'}</p>
                        <p className="text-[11px] text-warm-500">
                          {card.academicYear?.name || '-'} · {card.term?.name || '-'}
                        </p>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-semibold text-charcoal-900">
                          {card.averagePercentage != null ? `${Number(card.averagePercentage).toFixed(1)}%` : '-'}
                        </p>
                        <p className="text-[11px] text-warm-500">
                          {card.gpa != null ? `GPA ${Number(card.gpa).toFixed(2)} · ` : ''}
                          {card.classification ? `${card.classification} · ` : ''}
                          {card.rank ? `Rank ${card.rank}` : 'No rank'} · {card.subjectSnapshots?.length || 0} subjects
                        </p>
                        {incomplete && (
                          <span className="mt-1 inline-flex rounded-full bg-warning-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-warning-800">
                            Incomplete{incompleteSubjects ? ` · ${incompleteSubjects} subject${incompleteSubjects === 1 ? '' : 's'}` : ''}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${STATUS_STYLES[card.status] || 'bg-warm-100 text-warm-700'}`}>
                          {card.status}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-xs text-warm-600">
                        {card.issueDate ? new Date(card.issueDate).toLocaleDateString() : '-'}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap gap-1.5">
                          <Link
                            href={previewHref}
                            className="inline-flex items-center gap-1 rounded-lg border border-warm-200 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-forest-700 hover:bg-sage-50"
                          >
                            <Eye size={13} /> Preview
                          </Link>
                          <a
                            href={`${previewHref}&print=1`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-warm-200 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-forest-700 hover:bg-sage-50"
                          >
                            <Printer size={13} /> Print
                          </a>
                          <button
                            type="button"
                            onClick={() => downloadCardPdf(card)}
                            disabled={busyId === `${card.id}:pdf`}
                            className="inline-flex items-center gap-1 rounded-lg border border-warm-200 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-forest-700 hover:bg-sage-50 disabled:opacity-50"
                          >
                            {busyId === `${card.id}:pdf` ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} PDF
                          </button>
                          {!lockedOrPublished && (
                            <button
                              type="button"
                              onClick={() => setEditing(card)}
                              className="inline-flex items-center gap-1 rounded-lg border border-warm-200 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-charcoal-700 hover:bg-warm-50"
                            >
                              <Edit3 size={13} /> Remarks
                            </button>
                          )}
                          {card.status === 'GENERATED' && !incomplete && (
                            <button
                              type="button"
                              onClick={() => publishCard(card)}
                              disabled={busyId === `${card.id}:publish`}
                              className="inline-flex items-center gap-1 rounded-lg bg-forest-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-forest-800 disabled:opacity-50"
                            >
                              {busyId === `${card.id}:publish` ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Approve
                            </button>
                          )}
                          {card.status === 'GENERATED' && incomplete && (
                            <span
                              className="inline-flex items-center rounded-lg border border-warning-200 bg-warning-50 px-2.5 py-1.5 text-[11px] font-semibold text-warning-800"
                              title="Resolve missing subject marks before approving this report card."
                            >
                              Cannot publish - incomplete
                            </span>
                          )}
                          {card.status === 'PUBLISHED' && (
                            <button
                              type="button"
                              onClick={() => lockCard(card)}
                              disabled={busyId === `${card.id}:lock`}
                              className="inline-flex items-center gap-1 rounded-lg border border-warning-200 bg-warning-50 px-2.5 py-1.5 text-[11px] font-semibold text-warning-800 hover:bg-warning-100 disabled:opacity-50"
                            >
                              {busyId === `${card.id}:lock` ? <Loader2 size={13} className="animate-spin" /> : <Lock size={13} />} Lock
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <EditRemarksModal
          card={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            showFeedback('SUCCESS', 'Report card remarks saved.');
            loadCards();
          }}
        />
      )}
    </div>
  );
}

function EditRemarksModal({ card, onClose, onSaved }: { card: any; onClose: () => void; onSaved: () => void }) {
  const [teacherComment, setTeacherComment] = useState(card.teacherComment || '');
  const [principalComment, setPrincipalComment] = useState(card.principalComment || '');
  const [promotionStatus, setPromotionStatus] = useState(card.promotionStatus || '');
  const [nextClass, setNextClass] = useState(card.nextClass || '');
  const [subjectRemarks, setSubjectRemarks] = useState<{ subjectId: string; subjectName: string; teacherComment: string }[]>(
    (card.subjectSnapshots || []).map((snapshot: any) => ({
      subjectId: snapshot.subjectId,
      subjectName: snapshot.subject?.name || 'Subject',
      teacherComment: snapshot.teacherComment || '',
    })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/results/report-cards/${card.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          teacherComment,
          principalComment,
          promotionStatus,
          nextClass,
          subjectRemarks: subjectRemarks.map((item) => ({
            subjectId: item.subjectId,
            teacherComment: item.teacherComment,
          })),
        }),
      });
      onSaved();
    } catch (err: any) {
      setError(err?.message || 'Could not save remarks.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen onClose={onClose} title="Edit report card remarks" size="lg">
      <div className="space-y-4">
        <p className="text-xs text-warm-500">
          {card.student?.firstName} {card.student?.lastName} · {card.class?.name} · {card.term?.name || card.academicYear?.name}
        </p>
        {error && <p className="rounded-lg bg-danger-50 p-2 text-xs font-semibold text-danger-600">{error}</p>}
        <div>
          <label className="mb-1 block text-xs font-semibold text-charcoal-700">Class teacher remark</label>
          <textarea
            rows={2}
            value={teacherComment}
            onChange={(e) => setTeacherComment(e.target.value)}
            className="w-full rounded-lg border border-warm-200 bg-card px-3 py-2 text-sm focus:border-forest-500 focus:outline-hidden"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-charcoal-700">Head teacher remark</label>
          <textarea
            rows={2}
            value={principalComment}
            onChange={(e) => setPrincipalComment(e.target.value)}
            className="w-full rounded-lg border border-warm-200 bg-card px-3 py-2 text-sm focus:border-forest-500 focus:outline-hidden"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label="Promotion status" value={promotionStatus} onChange={(e: any) => setPromotionStatus(e.target.value)} placeholder="PROMOTED" />
          <Input label="Next class" value={nextClass} onChange={(e: any) => setNextClass(e.target.value)} placeholder="Optional" />
        </div>
        {subjectRemarks.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-charcoal-700">Subject remarks</p>
            <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-warm-200 p-2">
              {subjectRemarks.map((item, index) => (
                <div key={item.subjectId} className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:items-center">
                  <span className="text-xs font-semibold text-charcoal-800">{item.subjectName}</span>
                  <input
                    value={item.teacherComment}
                    onChange={(e) =>
                      setSubjectRemarks((prev) =>
                        prev.map((row, i) => (i === index ? { ...row, teacherComment: e.target.value } : row)),
                      )
                    }
                    className="sm:col-span-2 rounded-lg border border-warm-200 bg-card px-2.5 py-1.5 text-xs focus:border-forest-500 focus:outline-hidden"
                    placeholder="Remark"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2 border-t border-warm-100 pt-4">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} isLoading={saving} leftIcon={<CheckCircle size={15} />}>Save remarks</Button>
        </div>
      </div>
    </Modal>
  );
}
