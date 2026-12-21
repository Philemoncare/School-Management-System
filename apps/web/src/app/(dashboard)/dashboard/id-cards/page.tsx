'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch, apiFetchBlob } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { showFeedback } from '@/components/layout/global-feedback';
import { CardVisual, IdLayoutThumb } from '@/components/id-cards/IdCardVisual';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Check,
  Copy,
  CreditCard,
  Download,
  Eye,
  Image as ImageIcon,
  Loader2,
  Palette,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Users,
} from 'lucide-react';

const THEME_PALETTE: Record<string, { primary: string; accent: string; label: string }> = {
  FOREST: { primary: '#1F4D3A', accent: '#C97B4A', label: 'Forest' },
  OCEAN: { primary: '#0F4C75', accent: '#F2A65A', label: 'Ocean' },
  ROYAL: { primary: '#3A2D6B', accent: '#C9A227', label: 'Royal' },
  SUNSET: { primary: '#9A3412', accent: '#F59E0B', label: 'Sunset' },
  MONOCHROME: { primary: '#1F2937', accent: '#6B7280', label: 'Monochrome' },
};

const ID_LAYOUTS: { value: string; name: string; eyebrow: string; description: string }[] = [
  { value: 'CREST', name: 'Crest', eyebrow: 'Institutional · formal', description: 'Balanced crest header with a framed portrait and crisp information panel.' },
  { value: 'LUMEN', name: 'Lumen', eyebrow: 'Modern · card-based', description: 'Flowing brand header, offset portrait and pill-led hierarchy.' },
  { value: 'HERITAGE', name: 'Heritage', eyebrow: 'Collegiate · classic', description: 'Ivory certificate canvas, double border and ceremonial typography.' },
  { value: 'PULSE', name: 'Pulse', eyebrow: 'Bold · geometric', description: 'Slanted brand panel, accent framing and energetic tiles.' },
];

const ID_FONTS: { value: string; name: string; hint: string }[] = [
  { value: 'MODERN', name: 'Modern Sans', hint: 'Helvetica · clean & legible' },
  { value: 'CLASSIC', name: 'Classic Serif', hint: 'Times · timeless & formal' },
  { value: 'TECH', name: 'Technical Mono', hint: 'Courier · structured & precise' },
];

const ID_PALETTES: { name: string; primary: string; accent: string }[] = [
  { name: 'Forest & Copper', primary: '#1F4D3A', accent: '#C97B4A' },
  { name: 'Oxford & Gold', primary: '#162A4A', accent: '#C9A227' },
  { name: 'Burgundy & Sand', primary: '#6E1F2A', accent: '#C99A5B' },
  { name: 'Slate & Sage', primary: '#334155', accent: '#6B8F71' },
  { name: 'Ink & Amber', primary: '#1F2937', accent: '#D97706' },
  { name: 'Royal & Brass', primary: '#3A2D6B', accent: '#C9A227' },
];

const TOGGLES: { key: string; label: string; hint: string }[] = [
  { key: 'showLogo', label: 'School logo', hint: 'Show the school logo on the card' },
  { key: 'showMotto', label: 'School motto', hint: 'Show the school motto beneath the school name' },
  { key: 'showPhoto', label: 'Student photo', hint: 'Show the student passport photo' },
  { key: 'showQr', label: 'QR code', hint: 'Link to the secure public verification page' },
  { key: 'showBarcode', label: 'Barcode', hint: 'Show the Code 39 barcode for the card number' },
  { key: 'showSignature', label: 'Signature', hint: 'Show the uploaded authorised signature' },
  { key: 'showStamp', label: 'School stamp', hint: 'Show the uploaded school stamp' },
  { key: 'showEmergencyContact', label: 'Emergency contact', hint: 'Print the primary guardian contact on the back (authorised school data only)' },
  { key: 'expiryEnabled', label: 'Expiry date', hint: 'Print an expiry date and mark cards expired automatically' },
];

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: 'bg-success-50 text-success-700',
  EXPIRED: 'bg-warning-50 text-warning-800',
  REVOKED: 'bg-danger-50 text-danger-700',
};

function formatDate(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function cardStudent(card: any) {
  const student = card?.student || {};
  const fullName =
    student.fullName ||
    [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ') ||
    'Student name';
  return {
    fullName,
    studentNumber: student.studentNumber || 'STU-0000',
    photoUrl: student.photoUrl || null,
    className: card?.enrollment?.className || card?.className || 'Class',
    sectionName: card?.enrollment?.sectionName || card?.sectionName || null,
    academicYear: card?.academicYear?.name || card?.academicYear || 'Academic year',
  };
}

const SAMPLE_CARD = {
  id: 'preview',
  cardNumber: 'ID-2026-0184',
  verifyUrl: 'https://example.schoolma.app/verify/student-card/sample',
  issueDate: new Date().toISOString(),
  expiryDate: new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toISOString(),
  academicYear: { name: '2025/2026' },
  student: {
    firstName: 'Adwoa',
    middleName: 'Akosua',
    lastName: 'Mensah-Bonsu',
    fullName: 'Adwoa Akosua Mensah-Bonsu',
    studentNumber: 'SMS/2026/0184',
    gender: 'FEMALE',
    photoUrl: null,
  },
  enrollment: { className: 'Basic 7', sectionName: 'A' },
  emergencyContact: {
    name: 'Kwame Mensah-Bonsu',
    relation: 'Father',
    phone: '+233 20 555 0184',
  },
};

export default function StudentIdCardsPage() {
  const [activeTab, setActiveTab] = useState<'cards' | 'design'>('cards');
  const [template, setTemplate] = useState<any>(null);
  const [school, setSchool] = useState<any>(null);
  const [cards, setCards] = useState<any[]>([]);
  const [totals, setTotals] = useState({ total: 0, active: 0, expired: 0, revoked: 0 });
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState({
    academicYearId: '',
    classId: '',
    sectionId: '',
    status: '',
    search: '',
  });
  const [searchInput, setSearchInput] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [previewCard, setPreviewCard] = useState<any>(null);
  const [reprintCard, setReprintCard] = useState<any>(null);
  const [reprintReason, setReprintReason] = useState('');
  const [revokeCard, setRevokeCard] = useState<any>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generateScope, setGenerateScope] = useState<'STUDENT' | 'CLASS' | 'SCHOOL'>('STUDENT');
  const [issueDate, setIssueDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [selectedAcademicYearId, setSelectedAcademicYearId] = useState('');
  const initialised = useRef(false);

  const loadList = useCallback(
    async (nextFilters = filters, { silent = false } = {}) => {
      if (!silent) setListLoading(true);
      try {
        const query = new URLSearchParams();
        Object.entries(nextFilters).forEach(([key, value]) => {
          if (value) query.set(key, value);
        });
        const data = await apiFetch(`/id-cards/cards${query.toString() ? `?${query.toString()}` : ''}`);
        setTemplate({
          layout: 'CREST',
          primaryColor: null,
          secondaryColor: null,
          fontFamily: 'MODERN',
          showEmergencyContact: true,
          ...(data.template || {}),
        });
        setCards(Array.isArray(data.cards) ? data.cards : []);
        setTotals(data.totals || { total: 0, active: 0, expired: 0, revoked: 0 });
        setAcademicYears(Array.isArray(data.academicYears) ? data.academicYears : []);
        if (data.academicYear?.id) {
          setSelectedAcademicYearId(data.academicYear.id);
        }
        setError('');
      } catch (err: any) {
        setError(err?.message || 'Could not load student ID cards.');
      } finally {
        setLoading(false);
        setListLoading(false);
      }
    },
    [filters],
  );

  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;
    Promise.all([apiFetch('/schools/me').catch(() => null), apiFetch('/classes').catch(() => [])]).then(
      ([schoolData, classesData]) => {
        setSchool(schoolData);
        setClasses(Array.isArray(classesData) ? classesData : []);
        loadList({ academicYearId: '', classId: '', sectionId: '', status: '', search: '' });
      },
    );
  }, [loadList]);

  useEffect(() => {
    if (!initialised.current) return;
    const timer = setTimeout(() => {
      setFilters((prev) => ({ ...prev, search: searchInput }));
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setFilters((prev) => ({ ...prev, sectionId: '' }));
    if (!filters.classId) {
      setSections([]);
      return () => {
        cancelled = true;
      };
    }
    apiFetch(`/sections/by-class/${filters.classId}`)
      .then((data) => {
        if (!cancelled) setSections(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [filters.classId]);

  const filterKey = useMemo(
    () => `${filters.academicYearId}|${filters.classId}|${filters.sectionId}|${filters.status}|${filters.search}`,
    [filters],
  );

  useEffect(() => {
    if (!initialised.current) return;
    loadList(filters, { silent: true });
    setSelected(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  const previewSample = cards[0] || SAMPLE_CARD;
  const themeFallback = THEME_PALETTE[String(template?.theme || 'FOREST').toUpperCase()] || THEME_PALETTE.FOREST;
  const effectivePrimary = /^#[0-9a-fA-F]{6}$/.test(template?.primaryColor || '') ? template.primaryColor : themeFallback.primary;
  const effectiveAccent = /^#[0-9a-fA-F]{6}$/.test(template?.secondaryColor || '') ? template.secondaryColor : themeFallback.accent;

  function updateTemplate(key: string, value: any) {
    setTemplate((prev: any) => ({ ...prev, [key]: value }));
  }

  async function saveTemplate() {
    if (!template) return;
    setSavingTemplate(true);
    try {
      const saved = await apiFetch('/id-cards/template', {
        method: 'PATCH',
        body: JSON.stringify({
          orientation: template.orientation,
          layout: template.layout || 'CREST',
          theme: template.theme,
          primaryColor: template.primaryColor || null,
          secondaryColor: template.secondaryColor || null,
          fontFamily: template.fontFamily || 'MODERN',
          expiryMonths: Number(template.expiryMonths ?? 12),
          signatoryName: template.signatoryName || '',
          backNote: template.backNote || '',
          ...TOGGLES.reduce((acc, item) => ({ ...acc, [item.key]: Boolean(template[item.key]) }), {}),
        }),
      });
      setTemplate((prev: any) => ({ ...prev, ...saved }));
      showFeedback('SUCCESS', 'Student ID card design saved for your school.');
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not save the ID card design.');
    } finally {
      setSavingTemplate(false);
    }
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => {
      if (prev.size === cards.length && cards.length > 0) return new Set();
      return new Set(cards.map((card) => card.id));
    });
  }

  async function generateCards(scope: 'STUDENT' | 'CLASS' | 'SCHOOL') {
    setGenerateScope(scope);
    if (scope === 'STUDENT' && selected.size === 0) {
      showFeedback('ERROR', 'Select at least one student first.');
      return;
    }
    if (scope === 'CLASS' && !filters.classId) {
      showFeedback('ERROR', 'Choose a class filter first, then generate for that class.');
      return;
    }
    setBusyAction(`generate-${scope}`);
    try {
      const payload: any = {
        scope,
        academicYearId: filters.academicYearId || undefined,
        issueDate: issueDate || undefined,
        expiryDate: expiryDate || undefined,
      };
      if (scope === 'STUDENT') payload.studentIds = Array.from(selected);
      if (scope === 'CLASS') {
        payload.classId = filters.classId;
        if (filters.sectionId) payload.sectionId = filters.sectionId;
      }
      const result = await apiFetch('/id-cards/cards/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showFeedback('SUCCESS', result?.message || 'Student ID cards generated.');
      setGenerateOpen(false);
      setSelected(new Set());
      await loadList(filters, { silent: true });
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not generate student ID cards.');
    } finally {
      setBusyAction(null);
    }
  }

  function pdfQueryParams(side: 'front' | 'back' | 'both') {
    const query = new URLSearchParams();
    if (selected.size > 0) {
      query.set('cardIds', Array.from(selected).join(','));
    } else {
      if (filters.academicYearId) query.set('academicYearId', filters.academicYearId);
      if (filters.classId) {
        query.set('classId', filters.classId);
        query.set('scope', 'CLASS');
      }
      if (filters.sectionId) query.set('sectionId', filters.sectionId);
    }
    query.set('side', side);
    query.set('layout', 'sheet');
    return query.toString();
  }

  async function downloadCardsPdf(side: 'front' | 'back' | 'both', cardId?: string) {
    const key = `pdf-${cardId || side}`;
    setBusyAction(key);
    try {
      const endpoint = cardId
        ? `/id-cards/cards/${cardId}/pdf?side=${side}&layout=${selected.size > 1 ? 'sheet' : 'single'}`
        : `/id-cards/cards/pdf?${pdfQueryParams(side)}`;
      const { blob, filename } = await apiFetchBlob(endpoint);
      downloadBlob(blob, filename || `student-id-cards-${side}.pdf`);
      showFeedback('SUCCESS', 'Student ID card PDF downloaded.');
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not download the ID card PDF.');
    } finally {
      setBusyAction(null);
    }
  }

  async function submitReprint() {
    if (!reprintCard) return;
    if (reprintReason.trim().length < 3) {
      showFeedback('ERROR', 'Please enter a reason for the reprint (minimum 3 characters).');
      return;
    }
    setBusyAction('reprint');
    try {
      const updated = await apiFetch(`/id-cards/cards/${reprintCard.id}/reprint`, {
        method: 'POST',
        body: JSON.stringify({ reason: reprintReason.trim() }),
      });
      showFeedback('SUCCESS', 'ID card reprinted. The previous QR code has been invalidated.');
      setReprintCard(null);
      setReprintReason('');
      await loadList(filters, { silent: true });
      if (previewCard?.id === updated?.id) setPreviewCard(updated);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not reprint the ID card.');
    } finally {
      setBusyAction(null);
    }
  }

  async function submitRevoke() {
    if (!revokeCard) return;
    setBusyAction('revoke');
    try {
      await apiFetch(`/id-cards/cards/${revokeCard.id}/revoke`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: revokeReason.trim() || undefined }),
      });
      showFeedback('SUCCESS', 'ID card revoked. Verification now reports the card as invalid.');
      setRevokeCard(null);
      setRevokeReason('');
      await loadList(filters, { silent: true });
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not revoke the ID card.');
    } finally {
      setBusyAction(null);
    }
  }

  async function copyVerifyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      showFeedback('SUCCESS', 'Verification link copied.');
    } catch {
      showFeedback('ERROR', 'Could not copy the verification link.');
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 p-20 text-sm font-medium text-warm-500">
        <Loader2 className="h-5 w-5 animate-spin text-forest-700" /> Loading student ID cards…
      </div>
    );
  }

  if (error && !template) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <div className="rounded-2xl border border-danger-200 bg-danger-50 p-6 text-sm font-semibold text-danger-700">
          {error}
        </div>
        <Button className="mt-4" variant="outline" onClick={() => loadList()}>
          Try again
        </Button>
      </div>
    );
  }

  const allSelected = cards.length > 0 && selected.size === cards.length;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-4">
          <Link
            href="/dashboard/overview"
            aria-label="Back to dashboard"
            className="rounded-2xl border border-warm-200 bg-card p-2.5 text-warm-400 shadow-xs transition-all hover:text-forest-700"
          >
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
              Student ID Cards
            </h1>
            <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-warm-500">
              {school?.name || 'Your school'} · unique ID cards, QR verification, print sheets and reprints
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadList(filters)}
            isLoading={listLoading}
            leftIcon={<RefreshCw size={14} />}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setGenerateOpen(true)}
            leftIcon={<CreditCard size={15} />}
          >
            Generate cards
          </Button>
        </div>
      </div>

      <div className="flex gap-1 rounded-xl border border-warm-200 bg-card p-1">
        <button
          type="button"
          onClick={() => setActiveTab('cards')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
            activeTab === 'cards' ? 'bg-forest-800 text-white shadow-xs' : 'text-warm-600 hover:bg-warm-50'
          }`}
        >
          <Users size={15} /> ID Cards
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('design')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
            activeTab === 'design' ? 'bg-forest-800 text-white shadow-xs' : 'text-warm-600 hover:bg-warm-50'
          }`}
        >
          <Palette size={15} /> Card Design
        </button>
      </div>

      {activeTab === 'cards' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Total cards', value: totals.total },
              { label: 'Active', value: totals.active },
              { label: 'Expired', value: totals.expired },
              { label: 'Revoked', value: totals.revoked },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-warm-200 bg-card p-4 shadow-xs">
                <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">{item.label}</p>
                <p className="mt-1 text-2xl font-semibold text-charcoal-900">{item.value}</p>
              </div>
            ))}
          </div>

          <section className="rounded-xl border border-warm-200 bg-card p-4 shadow-xs sm:p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Select
                label="Academic year"
                value={filters.academicYearId}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    academicYearId: e.target.value,
                  }))
                }
                options={[
                  { value: '', label: 'Current year' },
                  ...academicYears.map((year: any) => ({ value: year.id, label: year.name })),
                ]}
              />
              <Select
                label="Class"
                value={filters.classId}
                onChange={(e) => setFilters((prev) => ({ ...prev, classId: e.target.value }))}
                options={[
                  { value: '', label: 'All classes' },
                  ...classes.map((clazz: any) => ({ value: clazz.id, label: clazz.name })),
                ]}
              />
              <Select
                label="Section"
                value={filters.sectionId}
                onChange={(e) => setFilters((prev) => ({ ...prev, sectionId: e.target.value }))}
                options={[
                  { value: '', label: 'All sections' },
                  ...sections.map((section: any) => ({ value: section.id, label: section.name })),
                ]}
                disabled={!filters.classId}
              />
              <Select
                label="Status"
                value={filters.status}
                onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value }))}
                options={[
                  { value: '', label: 'All statuses' },
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'EXPIRED', label: 'Expired' },
                  { value: 'REVOKED', label: 'Revoked' },
                ]}
              />
              <Input
                label="Search"
                placeholder="Name or student number"
                value={searchInput}
                onChange={(e: any) => setSearchInput(e.target.value)}
                leftIcon={<Search size={15} />}
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-warm-100 pt-4">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wide text-warm-500">
                Print / PDF
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadCardsPdf('both')}
                isLoading={busyAction === 'pdf-both'}
                leftIcon={<Printer size={14} />}
              >
                Both sides{selected.size > 0 ? ` (${selected.size})` : ''}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadCardsPdf('front')}
                isLoading={busyAction === 'pdf-front'}
                leftIcon={<Download size={14} />}
              >
                Front sheets
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadCardsPdf('back')}
                isLoading={busyAction === 'pdf-back'}
                leftIcon={<Download size={14} />}
              >
                Back sheets
              </Button>
              {selected.size > 0 && (
                <span className="text-[11px] font-semibold text-forest-700">
                  {selected.size} selected card{selected.size === 1 ? '' : 's'} will be printed
                </span>
              )}
            </div>
          </section>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-danger-200 bg-danger-50 p-3 text-xs font-semibold text-danger-700">
              <AlertCircle size={15} /> {error}
            </div>
          )}

          <section className="overflow-hidden rounded-xl border border-warm-200 bg-card shadow-xs">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-warm-100 text-left">
                <thead className="bg-ivory-50 text-[10px] font-bold uppercase tracking-wide text-warm-500">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label="Select all cards"
                        className="h-4 w-4 rounded border-warm-300 accent-forest-700"
                      />
                    </th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Class</th>
                    <th className="px-4 py-3">Card number</th>
                    <th className="px-4 py-3">Issued / Expires</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm-100 text-sm">
                  {listLoading && cards.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center text-xs font-semibold text-warm-500">
                        <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-forest-700" />
                        Loading cards…
                      </td>
                    </tr>
                  ) : cards.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center">
                        <p className="text-sm font-semibold text-charcoal-900">No student ID cards found</p>
                        <p className="mt-1 text-xs text-warm-500">
                          Adjust the filters or generate cards for registered students.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    cards.map((card: any) => {
                      const student = cardStudent(card);
                      return (
                        <tr key={card.id} className="hover:bg-ivory-50/60">
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={selected.has(card.id)}
                              onChange={() => toggleSelected(card.id)}
                              aria-label={`Select ${student.fullName}`}
                              className="h-4 w-4 rounded border-warm-300 accent-forest-700"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              {student.photoUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={student.photoUrl}
                                  alt=""
                                  className="h-10 w-10 rounded-lg border border-warm-200 object-cover"
                                />
                              ) : (
                                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sage-100 text-xs font-bold text-forest-800">
                                  {student.fullName
                                    .split(' ')
                                    .slice(0, 2)
                                    .map((part: string) => part[0])
                                    .join('')}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-charcoal-900">{student.fullName}</p>
                                <p className="font-mono text-[11px] text-warm-500">{student.studentNumber}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-warm-700">
                            <p className="font-semibold">{student.className}</p>
                            {student.sectionName && <p className="text-warm-500">{student.sectionName}</p>}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-mono text-xs font-semibold text-charcoal-900">{card.cardNumber}</p>
                            {card.reprintCount > 0 && (
                              <p className="text-[10px] font-semibold text-warning-700">
                                Reprinted {card.reprintCount}×
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-warm-700">
                            <p>{formatDate(card.issueDate)}</p>
                            <p className="text-warm-500">
                              {card.expiryDate ? `Expires ${formatDate(card.expiryDate)}` : 'No expiry'}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                STATUS_STYLES[card.status] || 'bg-warm-100 text-warm-700'
                              }`}
                            >
                              {card.status}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewCard(card)}
                                title="Preview card"
                                className="rounded-lg border border-warm-200 p-2 text-warm-600 transition hover:border-forest-300 hover:text-forest-700"
                              >
                                <Eye size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => copyVerifyLink(card.verifyUrl)}
                                title="Copy verification link"
                                className="rounded-lg border border-warm-200 p-2 text-warm-600 transition hover:border-forest-300 hover:text-forest-700"
                              >
                                <Copy size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => downloadCardsPdf('both', card.id)}
                                disabled={busyAction === 'pdf-' + card.id}
                                title="Download PDF"
                                className="rounded-lg border border-warm-200 p-2 text-warm-600 transition hover:border-forest-300 hover:text-forest-700 disabled:opacity-50"
                              >
                                {busyAction === 'pdf-' + card.id ? (
                                  <Loader2 size={14} className="animate-spin" />
                                ) : (
                                  <Download size={14} />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReprintCard(card);
                                  setReprintReason('');
                                }}
                                title="Reprint (lost / damaged)"
                                className="rounded-lg border border-warm-200 p-2 text-warm-600 transition hover:border-forest-300 hover:text-forest-700"
                              >
                                <RotateCcw size={14} />
                              </button>
                              {card.status !== 'REVOKED' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRevokeCard(card);
                                    setRevokeReason('');
                                  }}
                                  title="Revoke card"
                                  className="rounded-lg border border-warm-200 p-2 text-danger-600 transition hover:border-danger-200 hover:bg-danger-50"
                                >
                                  <Ban size={14} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'design' && template && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <section className="rounded-xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-semibold text-charcoal-900">
                  <Palette size={18} className="text-forest-700" /> Identity card design studio
                </h2>
                <span className="rounded-full bg-forest-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-forest-700">
                  CR80 · 85.60 × 53.98 mm
                </span>
              </div>

              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-warm-500">Design concept</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {ID_LAYOUTS.map((item) => {
                    const active = (template.layout || 'CREST') === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => updateTemplate('layout', item.value)}
                        className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                          active
                            ? 'border-forest-600 bg-forest-50/60 shadow-xs'
                            : 'border-warm-200 bg-ivory-50/50 hover:border-forest-200'
                        }`}
                      >
                        <IdLayoutThumb
                          layout={item.value}
                          primary={effectivePrimary}
                          accent={effectiveAccent}
                          landscape={(template.orientation || 'PORTRAIT') === 'LANDSCAPE'}
                          fontFamily={template.fontFamily || 'MODERN'}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-charcoal-900">{item.name}</span>
                            {active ? (
                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-forest-700 text-white">
                                <Check size={11} />
                              </span>
                            ) : null}
                          </span>
                          <span className="block text-[10px] font-bold uppercase tracking-wide text-forest-700">{item.eyebrow}</span>
                          <span className="mt-1 block text-[11px] leading-snug text-warm-600">{item.description}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wide text-warm-500">Orientation</p>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: 'PORTRAIT', label: 'Portrait', dims: '53.98 × 85.60 mm' },
                      { value: 'LANDSCAPE', label: 'Landscape', dims: '85.60 × 53.98 mm' },
                    ].map((option) => {
                      const active = (template.orientation || 'PORTRAIT') === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => updateTemplate('orientation', option.value)}
                          className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                            active ? 'border-forest-600 bg-forest-50/60' : 'border-warm-200 bg-ivory-50/50 hover:border-forest-200'
                          }`}
                        >
                          <span
                            className={`block shrink-0 rounded-[3px] border-[1.5px] ${
                              active ? 'border-forest-700 bg-forest-700/10' : 'border-warm-400 bg-card'
                            } ${option.value === 'PORTRAIT' ? 'h-7 w-[18px]' : 'h-[18px] w-7'}`}
                          />
                          <span>
                            <span className="block text-xs font-semibold text-charcoal-900">{option.label}</span>
                            <span className="block text-[10px] text-warm-500">{option.dims}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wide text-warm-500">Typography</p>
                  <div className="grid grid-cols-3 gap-2">
                    {ID_FONTS.map((option) => {
                      const active = (template.fontFamily || 'MODERN') === option.value;
                      const sampleFont =
                        option.value === 'CLASSIC'
                          ? "Georgia, 'Times New Roman', serif"
                          : option.value === 'TECH'
                            ? "'Courier New', ui-monospace, monospace"
                            : "'Helvetica Neue', Arial, sans-serif";
                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => updateTemplate('fontFamily', option.value)}
                          title={option.hint}
                          className={`rounded-xl border px-2 py-2 text-center transition ${
                            active ? 'border-forest-600 bg-forest-50/60' : 'border-warm-200 bg-ivory-50/50 hover:border-forest-200'
                          }`}
                        >
                          <span className="block text-lg font-semibold text-charcoal-900" style={{ fontFamily: sampleFont }}>
                            Aa
                          </span>
                          <span className="mt-0.5 block text-[10px] font-semibold text-warm-600">{option.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-6 rounded-xl border border-warm-200 bg-ivory-50/60 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-warm-500">Brand colours</p>
                  <button
                    type="button"
                    onClick={() => setTemplate((prev: any) => ({ ...prev, primaryColor: null, secondaryColor: null }))}
                    className="text-[11px] font-semibold text-forest-700 hover:underline"
                  >
                    Use theme colours
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {[
                    { key: 'primaryColor', label: 'Primary colour', value: effectivePrimary },
                    { key: 'secondaryColor', label: 'Secondary / accent colour', value: effectiveAccent },
                  ].map((field) => (
                    <div key={field.key}>
                      <label className="mb-1 block text-[11px] font-semibold text-warm-600">{field.label}</label>
                      <div className="flex items-center gap-2 rounded-lg border border-warm-200 bg-card p-1.5">
                        <input
                          type="color"
                          value={field.value}
                          onChange={(e) => updateTemplate(field.key, e.target.value.toUpperCase())}
                          className="h-8 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
                          aria-label={field.label}
                        />
                        <input
                          value={field.value}
                          onChange={(e) => {
                            const value = e.target.value.trim();
                            if (value === '' || /^#[0-9a-fA-F]{0,6}$/.test(value)) {
                              updateTemplate(field.key, value.toUpperCase());
                            }
                          }}
                          className="min-w-0 flex-1 border-0 bg-transparent font-mono text-xs font-semibold uppercase text-charcoal-900 outline-hidden"
                          maxLength={7}
                        />
                        <span
                          className="h-8 w-8 shrink-0 rounded-md border border-black/10"
                          style={{ background: field.value }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mb-2 mt-4 text-[11px] font-semibold text-warm-500">Curated palettes</p>
                <div className="flex flex-wrap gap-2">
                  {ID_PALETTES.map((palette) => (
                    <button
                      key={palette.name}
                      type="button"
                      onClick={() =>
                        setTemplate((prev: any) => ({
                          ...prev,
                          primaryColor: palette.primary,
                          secondaryColor: palette.accent,
                        }))
                      }
                      className="inline-flex items-center gap-2 rounded-full border border-warm-200 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-charcoal-800 transition hover:border-forest-300"
                    >
                      <span className="flex -space-x-1">
                        <span className="h-3.5 w-3.5 rounded-full border border-white" style={{ background: palette.primary }} />
                        <span className="h-3.5 w-3.5 rounded-full border border-white" style={{ background: palette.accent }} />
                      </span>
                      {palette.name}
                    </button>
                  ))}
                </div>
                <div className="mt-4">
                  <Select
                    label="Theme palette fallback"
                    value={template.theme || 'FOREST'}
                    onChange={(e) =>
                      setTemplate((prev: any) => ({
                        ...prev,
                        theme: e.target.value,
                        primaryColor: null,
                        secondaryColor: null,
                      }))
                    }
                    options={Object.entries(THEME_PALETTE).map(([value, meta]) => ({
                      value,
                      label: meta.label,
                      description: `${meta.primary} · ${meta.accent}`,
                    }))}
                  />
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Signatory title / name"
                  value={template.signatoryName || ''}
                  onChange={(e: any) => updateTemplate('signatoryName', e.target.value)}
                  placeholder="e.g. Head Teacher"
                  helperText="Printed under the signature on the card"
                />
                <Input
                  label="Expiry period (months)"
                  type="number"
                  min={1}
                  max={120}
                  value={template.expiryMonths ?? 12}
                  onChange={(e: any) => updateTemplate('expiryMonths', e.target.value)}
                  disabled={!template.expiryEnabled}
                />
              </div>
              <div className="mt-4">
                <Input
                  as="textarea"
                  rows={3}
                  label="Back note / identification statement"
                  value={template.backNote || ''}
                  onChange={(e: any) => updateTemplate('backNote', e.target.value)}
                  placeholder="e.g. This card remains the property of the school."
                />
              </div>
            </section>

            <section className="rounded-xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
              <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-charcoal-900">
                <Settings2 size={18} className="text-forest-700" /> Elements to display
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {TOGGLES.map((item) => (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-start gap-3 rounded-xl border border-warm-200 bg-ivory-50/60 p-3 transition hover:border-forest-200"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(template[item.key])}
                      onChange={(e) => updateTemplate(item.key, e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-warm-300 accent-forest-700"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-charcoal-900">{item.label}</span>
                      <span className="block text-[11px] text-warm-500">{item.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
              <h2 className="mb-2 flex items-center gap-2 text-base font-semibold text-charcoal-900">
                <ImageIcon size={18} className="text-forest-700" /> School branding assets
              </h2>
              <p className="mb-4 text-xs text-warm-500">
                The school name, logo, motto, address, contact details, signature and stamp come from your
                school profile. Each school&apos;s ID cards only show that school&apos;s own branding.
              </p>
              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                <span
                  className={`rounded-full px-3 py-1 ${
                    school?.logo ? 'bg-success-50 text-success-700' : 'bg-warm-100 text-warm-600'
                  }`}
                >
                  Logo {school?.logo ? 'uploaded' : 'missing'}
                </span>
                <span
                  className={`rounded-full px-3 py-1 ${
                    school?.signatureUrl ? 'bg-success-50 text-success-700' : 'bg-warm-100 text-warm-600'
                  }`}
                >
                  Signature {school?.signatureUrl ? 'uploaded' : 'missing'}
                </span>
                <span
                  className={`rounded-full px-3 py-1 ${
                    school?.stampUrl ? 'bg-success-50 text-success-700' : 'bg-warm-100 text-warm-600'
                  }`}
                >
                  Stamp {school?.stampUrl ? 'uploaded' : 'missing'}
                </span>
                <span
                  className={`rounded-full px-3 py-1 ${
                    school?.motto ? 'bg-success-50 text-success-700' : 'bg-warm-100 text-warm-600'
                  }`}
                >
                  Motto {school?.motto ? 'set' : 'missing'}
                </span>
              </div>
              <Link
                href="/settings/profile"
                className="mt-4 inline-flex items-center gap-2 rounded-lg border border-warm-200 bg-card px-3 py-2 text-xs font-semibold text-forest-700 hover:bg-warm-50"
              >
                Manage school branding in Settings
              </Link>
            </section>
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border border-warm-200 bg-card p-4 shadow-xs lg:sticky lg:top-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
                  Live card preview
                </p>
                <span className="text-[10px] font-semibold text-forest-700">
                  {(template.layout || 'CREST')} · {(template.orientation || 'PORTRAIT') === 'PORTRAIT' ? 'Portrait' : 'Landscape'}
                </span>
              </div>
              <div className="flex flex-col items-center gap-4 overflow-x-auto rounded-lg border border-warm-200 bg-ivory-50 p-4">
                <div className="flex flex-col items-center gap-1.5">
                  <div
                    className="flex origin-top flex-col items-center"
                    style={{
                      transform: (template.orientation || 'PORTRAIT') === 'LANDSCAPE' ? 'scale(0.84)' : undefined,
                      marginBottom: (template.orientation || 'PORTRAIT') === 'LANDSCAPE' ? '-12px' : undefined,
                    }}
                  >
                    <CardVisual template={template} school={school} card={previewSample} side="front" />
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wide text-warm-400">Front</span>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <div
                    className="flex origin-top flex-col items-center"
                    style={{
                      transform: (template.orientation || 'PORTRAIT') === 'LANDSCAPE' ? 'scale(0.84)' : undefined,
                      marginBottom: (template.orientation || 'PORTRAIT') === 'LANDSCAPE' ? '-12px' : undefined,
                    }}
                  >
                    <CardVisual template={template} school={school} card={previewSample} side="back" />
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wide text-warm-400">Back</span>
                </div>
              </div>
              <p className="mt-3 text-[10px] leading-relaxed text-warm-500">
                Preview uses {cards[0] ? 'a real student card' : 'illustrative student data'} and the school&apos;s
                current logo, motto, signature and stamp. PDF output is CR80 print-ready at exact physical size.
              </p>
            </div>
            <Button
              className="w-full"
              onClick={saveTemplate}
              isLoading={savingTemplate}
              leftIcon={<Save size={16} />}
            >
              Save card design
            </Button>
            <div className="rounded-xl border border-sage-200 bg-sage-50 p-4 text-xs leading-relaxed text-forest-800">
              <p className="flex items-center gap-2 font-semibold">
                <ShieldCheck size={14} /> Secure QR verification
              </p>
              <p className="mt-1 text-forest-700">
                Every card&apos;s QR code points to a public verification page that displays the
                student&apos;s ID card details - photo, name, student number, class, academic year,
                gender, card number, issue/expiry dates and card status - never contact details,
                guardian information or academic records.
              </p>
            </div>
          </div>
        </div>
      )}

      {template && (
        <>
          <Modal
            isOpen={!!previewCard}
            onClose={() => setPreviewCard(null)}
            title={previewCard ? `ID Card · ${cardStudent(previewCard).fullName}` : 'ID Card'}
            size="xl"
            footerActions={
              previewCard && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copyVerifyLink(previewCard.verifyUrl)}
                    leftIcon={<Copy size={14} />}
                  >
                    Copy verify link
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => downloadCardsPdf('both', previewCard.id)}
                    isLoading={busyAction === 'pdf-' + previewCard.id}
                    leftIcon={<Download size={14} />}
                  >
                    Download PDF
                  </Button>
                </>
              )
            }
          >
            {previewCard && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-mono font-semibold text-charcoal-900">{previewCard.cardNumber}</p>
                    <p className="text-warm-500">
                      Issued {formatDate(previewCard.issueDate)}
                      {previewCard.expiryDate ? ` · Expires ${formatDate(previewCard.expiryDate)}` : ''}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      STATUS_STYLES[previewCard.status] || 'bg-warm-100 text-warm-700'
                    }`}
                  >
                    {previewCard.status}
                  </span>
                </div>
                <div className="flex flex-wrap justify-center gap-5 rounded-xl border border-warm-200 bg-ivory-50 p-5">
                  <div className="text-center">
                    <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-warm-500">Front</p>
                    <CardVisual template={template} school={school} card={previewCard} side="front" />
                  </div>
                  <div className="text-center">
                    <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-warm-500">Back</p>
                    <CardVisual template={template} school={school} card={previewCard} side="back" />
                  </div>
                </div>
                <div className="rounded-lg border border-warm-200 bg-card p-3">
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-warm-500">
                    Verification link
                  </p>
                  <p className="break-all font-mono text-[11px] text-forest-800">{previewCard.verifyUrl}</p>
                </div>
              </div>
            )}
          </Modal>

          <Modal
            isOpen={generateOpen}
            onClose={() => setGenerateOpen(false)}
            title="Generate student ID cards"
            size="lg"
            footerActions={
              <>
                <Button variant="ghost" size="sm" onClick={() => setGenerateOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => generateCards(generateScope)}
                  isLoading={busyAction?.startsWith('generate-')}
                  leftIcon={<CreditCard size={14} />}
                >
                  Generate
                </Button>
              </>
            }
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(
                  [
                    { key: 'STUDENT', label: 'Selected students', hint: `${selected.size} selected` },
                    {
                      key: 'CLASS',
                      label: 'Whole class',
                      hint: filters.classId
                        ? classes.find((c: any) => c.id === filters.classId)?.name || 'Current class filter'
                        : 'Choose a class filter first',
                    },
                    { key: 'SCHOOL', label: 'Whole school', hint: 'All active students' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setGenerateScope(option.key)}
                    disabled={option.key === 'STUDENT' && selected.size === 0}
                    className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      generateScope === option.key
                        ? 'border-forest-600 bg-sage-50 ring-1 ring-forest-600/20'
                        : 'border-warm-200 bg-card hover:border-forest-300'
                    }`}
                  >
                    <p className="text-sm font-semibold text-charcoal-900">{option.label}</p>
                    <p className="mt-0.5 text-[11px] text-warm-500">{option.hint}</p>
                  </button>
                ))}
              </div>
              <p className="text-xs text-warm-500">
                Cards already issued for the selected academic year are kept; only students without a card
                receive a new one. Card numbers are unique per school.
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Issue date (optional)"
                  type="date"
                  value={issueDate}
                  onChange={(e: any) => setIssueDate(e.target.value)}
                  helperText="Defaults to today"
                />
                <Input
                  label="Expiry date (optional)"
                  type="date"
                  value={expiryDate}
                  onChange={(e: any) => setExpiryDate(e.target.value)}
                  helperText={
                    template?.expiryEnabled
                      ? `Defaults to ${template.expiryMonths || 12} months from issue`
                      : 'Leave blank unless expiry is enabled in the design'
                  }
                />
              </div>
            </div>
          </Modal>

          <Modal
            isOpen={!!reprintCard}
            onClose={() => setReprintCard(null)}
            title="Reprint student ID card"
            size="md"
            footerActions={
              <>
                <Button variant="ghost" size="sm" onClick={() => setReprintCard(null)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={submitReprint}
                  isLoading={busyAction === 'reprint'}
                  leftIcon={<RotateCcw size={14} />}
                >
                  Reprint card
                </Button>
              </>
            }
          >
            {reprintCard && (
              <div className="space-y-4">
                <div className="rounded-lg border border-warning-200 bg-warning-50 p-3 text-xs text-warning-900">
                  <p className="font-semibold">{cardStudent(reprintCard).fullName} · {reprintCard.cardNumber}</p>
                  <p className="mt-1">
                    Reprinting issues the card with a fresh issue date and a new QR verification code. The
                    previous printed QR code will no longer verify.
                  </p>
                </div>
                <Input
                  as="textarea"
                  rows={3}
                  label="Reason for reprint"
                  value={reprintReason}
                  onChange={(e: any) => setReprintReason(e.target.value)}
                  placeholder="e.g. Card lost, damaged or details changed"
                />
              </div>
            )}
          </Modal>

          <Modal
            isOpen={!!revokeCard}
            onClose={() => setRevokeCard(null)}
            title="Revoke student ID card"
            size="md"
            footerActions={
              <>
                <Button variant="ghost" size="sm" onClick={() => setRevokeCard(null)}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={submitRevoke}
                  isLoading={busyAction === 'revoke'}
                  leftIcon={<Ban size={14} />}
                >
                  Revoke card
                </Button>
              </>
            }
          >
            {revokeCard && (
              <div className="space-y-4">
                <div className="rounded-lg border border-danger-200 bg-danger-50 p-3 text-xs text-danger-800">
                  <p className="font-semibold">{cardStudent(revokeCard).fullName} · {revokeCard.cardNumber}</p>
                  <p className="mt-1">
                    A revoked card can no longer be verified. The student record is not deleted and a new card
                    can be generated later if needed.
                  </p>
                </div>
                <Input
                  as="textarea"
                  rows={2}
                  label="Reason (optional)"
                  value={revokeReason}
                  onChange={(e: any) => setRevokeReason(e.target.value)}
                  placeholder="e.g. Reported lost or replaced"
                />
              </div>
            )}
          </Modal>
        </>
      )}
    </div>
  );
}
