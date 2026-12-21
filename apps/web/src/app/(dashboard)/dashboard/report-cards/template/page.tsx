'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  ArrowLeft,
  Check,
  ImagePlus,
  LayoutTemplate,
  Loader2,
  Palette,
  Save,
  Settings2,
  Sparkles,
  Type,
} from 'lucide-react';
import { ReportCardPreview, sampleReportCardData } from '@/components/report-cards/ReportCardPreview';

const LAYOUTS: { value: string; name: string; eyebrow: string; description: string }[] = [
  {
    value: 'EDITORIAL',
    name: 'Editorial',
    eyebrow: 'Serif-led · magazine',
    description: 'Warm editorial composition with an offset portrait, refined rules and generous reading rhythm.',
  },
  {
    value: 'HERITAGE',
    name: 'Heritage Crest',
    eyebrow: 'Formal · collegiate',
    description: 'A certificate-inspired frame, centered crest header and classic table architecture.',
  },
  {
    value: 'MODERN',
    name: 'Modern Scholar',
    eyebrow: 'Contemporary · card-based',
    description: 'Bold rounded brand header, pill details and soft bento tiles for a confident modern school.',
  },
  {
    value: 'MINIMAL',
    name: 'Minimalist',
    eyebrow: 'Quiet · typographic',
    description: 'Airy Swiss-inspired typography with hairline structure and restrained brand accents.',
  },
];

const FONTS: { value: string; name: string; sample: string; hint: string }[] = [
  { value: 'MODERN', name: 'Modern Sans', sample: 'Aa', hint: 'Helvetica · clean & legible' },
  { value: 'CLASSIC', name: 'Classic Serif', sample: 'Aa', hint: 'Times · timeless & formal' },
  { value: 'TECH', name: 'Technical Mono', sample: 'Aa', hint: 'Courier · structured & precise' },
];

const PALETTES: { name: string; primary: string; accent: string }[] = [
  { name: 'Forest & Copper', primary: '#1F4D3A', accent: '#C97B4A' },
  { name: 'Oxford & Gold', primary: '#162A4A', accent: '#C9A227' },
  { name: 'Burgundy & Sand', primary: '#6E1F2A', accent: '#C99A5B' },
  { name: 'Slate & Sage', primary: '#334155', accent: '#6B8F71' },
  { name: 'Ink & Amber', primary: '#1F2937', accent: '#D97706' },
  { name: 'Royal & Brass', primary: '#3A2D6B', accent: '#C9A227' },
];

const TOGGLES: { key: string; label: string; hint: string; group: string }[] = [
  { key: 'showLogo', label: 'School logo', hint: 'Logo in the header and page watermark', group: 'Identity' },
  { key: 'showMotto', label: 'School motto', hint: 'Motto beneath the school name', group: 'Identity' },
  { key: 'showStudentPhoto', label: 'Student photo', hint: 'Passport photo in the student profile', group: 'Identity' },
  { key: 'showAttendance', label: 'Attendance', hint: 'Days present in the performance summary', group: 'Academic' },
  { key: 'showPosition', label: 'Class position', hint: 'Overall rank where enabled', group: 'Academic' },
  { key: 'showPromotionStatus', label: 'Promotion status', hint: 'Promoted / not promoted status', group: 'Academic' },
  { key: 'showSubjectRemarks', label: 'Subject remarks', hint: 'Per-subject remark column', group: 'Academic' },
  { key: 'showGradingKey', label: 'Grading key', hint: 'Grade band reference chips', group: 'Academic' },
  { key: 'showClassTeacherRemark', label: 'Class teacher remark', hint: 'Class teacher comment block', group: 'Authorization' },
  { key: 'showHeadTeacherRemark', label: 'Head teacher remark', hint: 'Head teacher comment block', group: 'Authorization' },
  { key: 'showSignatures', label: 'Signature areas', hint: 'Class & head teacher signature lines', group: 'Authorization' },
  { key: 'showStamp', label: 'School stamp', hint: 'Official stamp beside the signature', group: 'Authorization' },
];

function safeColor(value: any, fallback: string) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : fallback;
}

function LayoutThumb({ layout, primary, accent, fontFamily }: { layout: string; primary: string; accent: string; fontFamily: string }) {
  const serif = fontFamily === 'CLASSIC';
  const mono = fontFamily === 'TECH';
  const font = serif ? "Georgia, 'Times New Roman', serif" : mono ? "'Courier New', monospace" : "'Helvetica Neue', Arial, sans-serif";
  const line = (width: string, color = '#D8D4CA', height = 3, marginTop = 4) => (
    <div style={{ width, height, background: color, borderRadius: 2, marginTop }} />
  );
  const rows = (headerColor: string, headerBg: string, zebra = true) => (
    <div style={{ marginTop: 6 }}>
      <div style={{ height: 9, background: headerBg, borderRadius: layout === 'MODERN' ? 3 : 0, display: 'flex', alignItems: 'center', padding: '0 4px', gap: 4 }}>
        <div style={{ width: 30, height: 2, background: headerColor, opacity: 0.8 }} />
        <div style={{ flex: 1 }} />
        <div style={{ width: 12, height: 2, background: headerColor, opacity: 0.65 }} />
        <div style={{ width: 10, height: 2, background: headerColor, opacity: 0.65 }} />
        <div style={{ width: 10, height: 2, background: headerColor, opacity: 0.65 }} />
      </div>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} style={{ height: 8, display: 'flex', alignItems: 'center', gap: 4, padding: '0 4px', background: zebra && i % 2 ? 'rgba(0,0,0,0.025)' : 'transparent', borderBottom: '1px solid rgba(0,0,0,0.05)' }}>
          <div style={{ width: 24 + (i % 2) * 6, height: 2, background: '#9AA098' }} />
          <div style={{ flex: 1 }} />
          <div style={{ width: 8, height: 2, background: '#C2C6BF' }} />
          <div style={{ width: 8, height: 2, background: '#C2C6BF' }} />
          <div style={{ width: 9, height: 5, background: `${accent}33`, borderRadius: 2 }} />
        </div>
      ))}
    </div>
  );

  if (layout === 'HERITAGE') {
    return (
      <div style={{ width: '100%', aspectRatio: '210 / 297', background: '#fff', padding: 5 }}>
        <div style={{ width: '100%', height: '100%', background: '#FBF9F4', border: `1px solid ${primary}`, padding: 3, boxSizing: 'border-box', display: 'flex', fontFamily: font }}>
          <div style={{ flex: 1, border: `1px solid ${accent}66`, padding: '7px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div style={{ width: 14, height: 14, borderRadius: 99, border: `1px solid ${accent}`, background: '#fff' }} />
            <div style={{ width: '68%', height: 4, background: primary, marginTop: 4 }} />
            <div style={{ width: '44%', height: 2, background: '#B8B2A5', marginTop: 3 }} />
            <div style={{ width: 26, height: 1, background: accent, marginTop: 5 }} />
            <div style={{ width: '100%', marginTop: 7, display: 'flex', gap: 5, alignItems: 'center', background: '#fff', border: '1px solid #E7E2D7', padding: 4 }}>
              <div style={{ width: 16, height: 19, background: `${primary}18`, border: `1px solid ${primary}55` }} />
              <div style={{ flex: 1 }}>
                {line('70%', primary, 3)}
                {line('90%', '#BEB9AD', 2, 3)}
                {line('54%', '#CEC9BD', 2, 3)}
              </div>
            </div>
            <div style={{ width: '100%', flex: 1 }}>
              {rows('#FFFFFF', primary, true)}
            </div>
            <div style={{ width: '100%', height: 17, border: `1px solid ${accent}66`, marginTop: 6, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr' }}>
              {[0, 1, 2].map((i) => <div key={i} style={{ borderRight: i < 2 ? '1px solid #E7E2D7' : 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2 }}><div style={{ width: 12, height: 2, background: '#BDB7AA' }} /><div style={{ width: 16, height: 3, background: primary }} /></div>)}
            </div>
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
              <div style={{ width: 26, height: 2, background: '#B8B2A5' }} />
              <div style={{ width: 26, height: 2, background: '#B8B2A5' }} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (layout === 'MODERN') {
    return (
      <div style={{ width: '100%', aspectRatio: '210 / 297', background: '#fff', padding: 4, boxSizing: 'border-box', fontFamily: font }}>
        <div style={{ borderRadius: 6, background: primary, padding: '7px 6px', display: 'flex', gap: 5, alignItems: 'center', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', right: -10, top: -12, width: 34, height: 34, borderRadius: 99, background: `${accent}66` }} />
          <div style={{ width: 13, height: 13, borderRadius: 3, background: '#fff', zIndex: 1 }} />
          <div style={{ flex: 1, zIndex: 1 }}>
            <div style={{ width: '72%', height: 4, background: '#fff', borderRadius: 2 }} />
            <div style={{ width: '50%', height: 2, background: '#FFFFFF99', borderRadius: 2, marginTop: 3 }} />
          </div>
          <div style={{ width: 20, height: 13, borderRadius: 3, background: '#FFFFFF26', zIndex: 1 }} />
        </div>
        <div style={{ marginTop: 5, border: '1px solid #E2EAE5', borderRadius: 6, padding: 5, display: 'flex', gap: 5, alignItems: 'center', boxShadow: '0 2px 5px rgba(0,0,0,0.05)' }}>
          <div style={{ width: 19, height: 23, borderRadius: 5, background: `${primary}16`, border: `1px solid ${primary}44` }} />
          <div style={{ flex: 1 }}>
            <div style={{ width: '74%', height: 4, background: '#28302B', borderRadius: 2 }} />
            <div style={{ display: 'flex', gap: 3, marginTop: 4 }}>
              <div style={{ width: 20, height: 6, borderRadius: 99, background: primary }} />
              <div style={{ width: 24, height: 6, borderRadius: 99, background: `${accent}44` }} />
            </div>
          </div>
        </div>
        {rows('#FFFFFF', primary, true)}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 3, marginTop: 6 }}>
          <div style={{ height: 14, background: primary, borderRadius: 4 }} />
          <div style={{ height: 14, background: `${accent}2E`, borderRadius: 4 }} />
          <div style={{ height: 14, background: `${primary}16`, borderRadius: 4 }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3, marginTop: 6 }}>
          <div style={{ height: 16, background: `${primary}12`, borderRadius: 4, borderLeft: `2px solid ${primary}` }} />
          <div style={{ height: 16, background: `${accent}22`, borderRadius: 4, borderLeft: `2px solid ${accent}` }} />
        </div>
      </div>
    );
  }

  if (layout === 'MINIMAL') {
    return (
      <div style={{ width: '100%', aspectRatio: '210 / 297', background: '#fff', padding: '8px 7px', boxSizing: 'border-box', fontFamily: font }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <div style={{ width: 7, height: 7, borderRadius: 99, border: `1px solid ${primary}` }} />
          <div style={{ width: 26, height: 3, background: '#333' }} />
          <div style={{ flex: 1 }} />
          <div style={{ width: 14, height: 2, background: '#C5C8C2' }} />
        </div>
        <div style={{ height: 1, background: '#2D332E', marginTop: 5 }} />
        <div style={{ marginTop: 8 }}>
          <div style={{ width: 24, height: 2, background: accent }} />
          <div style={{ width: '72%', height: 8, background: '#242B26', marginTop: 4 }} />
          <div style={{ width: '40%', height: 2, background: '#C2C6BF', marginTop: 4 }} />
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 9, padding: '5px 0', borderTop: '1px solid #E2E5DF', borderBottom: '1px solid #E2E5DF' }}>
          <div style={{ flex: 1 }}>
            {line('66%', '#2A312B', 4)}
            {line('46%', '#BFC4BD', 2, 3)}
          </div>
          <div style={{ width: 18, height: 22, background: `${primary}10`, border: '1px solid #E1E4DE' }} />
        </div>
        <div style={{ marginTop: 7 }}>
          <div style={{ height: 5, borderBottom: `1px solid #262C27`, width: '100%' }} />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} style={{ height: 9, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #ECEEEA', padding: '0 1px' }}>
              <div style={{ width: 32, height: 2, background: '#7F867F' }} />
              <div style={{ width: 7, height: 2, background: '#B6BBB4' }} />
              <div style={{ width: 7, height: 2, background: '#B6BBB4' }} />
              <div style={{ width: 8, height: 4, background: `${accent}44` }} />
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ flex: 1, paddingLeft: 4, borderLeft: '1px solid #E2E5DF' }}>
              <div style={{ width: '80%', height: 2, background: '#C1C5BE' }} />
              <div style={{ width: '64%', height: 5, background: '#2A312B', marginTop: 4 }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // EDITORIAL
  return (
    <div style={{ width: '100%', aspectRatio: '210 / 297', background: '#fff', padding: '7px 7px 6px', boxSizing: 'border-box', fontFamily: font }}>
      <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
        <div style={{ width: 11, height: 11, border: '1px solid #DDD8CE', borderRadius: 1 }} />
        <div style={{ flex: 1 }}>
          <div style={{ width: 20, height: 2, background: accent }} />
          <div style={{ width: '78%', height: 5, background: '#252B26', marginTop: 3 }} />
          <div style={{ width: '56%', height: 2, background: '#B8BDB6', marginTop: 3 }} />
        </div>
        <div style={{ width: 16 }}>
          <div style={{ width: '100%', height: 2, background: '#B8BDB6' }} />
          <div style={{ width: '80%', height: 2, background: '#B8BDB6', marginTop: 2, marginLeft: 'auto' }} />
        </div>
      </div>
      <div style={{ height: 1.6, background: accent, marginTop: 5 }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, paddingBottom: 6, borderBottom: '1px solid #E7E3DA' }}>
        <div style={{ flex: 1 }}>
          <div style={{ width: 22, height: 2, background: '#B8BDB6' }} />
          <div style={{ width: '76%', height: 6, background: '#252B26', marginTop: 3 }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginTop: 5 }}>
            {[0, 1, 2, 3].map((i) => <div key={i}><div style={{ width: '52%', height: 1.5, background: '#B8BDB6' }} /><div style={{ width: '74%', height: 3, background: '#555D57', marginTop: 2 }} /></div>)}
          </div>
        </div>
        <div style={{ position: 'relative', width: 24, height: 29, flexShrink: 0 }}>
          <div style={{ position: 'absolute', right: -2.5, bottom: -2.5, width: 24, height: 29, background: accent }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: 24, height: 29, background: `${primary}16`, border: '2px solid #fff', boxShadow: '0 0 0 1px #DDD8CE' }} />
        </div>
      </div>
      {rows('#4D534D', '#F7F3EA', true)}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', borderTop: '1px solid #252B26', borderLeft: '1px solid #E7E3DA', marginTop: 7 }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ height: 14, borderRight: '1px solid #E7E3DA', borderBottom: '1px solid #E7E3DA', padding: '2px 3px' }}>
            <div style={{ width: '62%', height: 1.5, background: '#B8BDB6' }} />
            <div style={{ width: '48%', height: 4, background: '#333A35', marginTop: 3 }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, marginTop: 7 }}>
        <div style={{ borderLeft: `2px solid ${primary}`, paddingLeft: 4 }}><div style={{ width: '48%', height: 2, background: primary }} /><div style={{ width: '92%', height: 1.5, background: '#C3C7C0', marginTop: 3 }} /><div style={{ width: '72%', height: 1.5, background: '#C3C7C0', marginTop: 2 }} /></div>
        <div style={{ borderLeft: `2px solid ${accent}`, paddingLeft: 4 }}><div style={{ width: '48%', height: 2, background: accent }} /><div style={{ width: '92%', height: 1.5, background: '#C3C7C0', marginTop: 3 }} /><div style={{ width: '72%', height: 1.5, background: '#C3C7C0', marginTop: 2 }} /></div>
      </div>
    </div>
  );
}

function ScaledPreview({ data }: { data: any }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.55);
  const [sheetHeight, setSheetHeight] = useState(1123);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      const width = container.clientWidth;
      const nextScale = Math.min(1, Math.max(0.32, width / 794));
      setScale(nextScale);
      if (sheetRef.current) {
        setSheetHeight(Math.max(1123, sheetRef.current.scrollHeight));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    if (sheetRef.current) observer.observe(sheetRef.current);
    return () => observer.disconnect();
  }, [data]);

  return (
    <div ref={containerRef} style={{ width: '100%', overflow: 'hidden' }}>
      <div style={{ height: sheetHeight * scale, position: 'relative', width: '100%' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, transform: `scale(${scale})`, transformOrigin: 'top left', width: 794 }}>
          <div ref={sheetRef}>
            <ReportCardPreview data={data} style={{ boxShadow: '0 14px 40px rgba(25, 35, 28, 0.16)' }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ReportCardTemplatePage() {
  const [template, setTemplate] = useState<any>(null);
  const [school, setSchool] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [tpl, me] = await Promise.all([
        apiFetch('/results/report-cards/template'),
        apiFetch('/schools/me').catch(() => null),
      ]);
      const normalizedLayout = String(tpl?.layout || 'EDITORIAL').toUpperCase() === 'CLASSIC' ? 'HERITAGE' : tpl?.layout || 'EDITORIAL';
      setTemplate({
        ...tpl,
        layout: normalizedLayout,
        fontFamily: tpl?.fontFamily || 'MODERN',
        primaryColor: tpl?.primaryColor || '#1F4D3A',
        accentColor: tpl?.accentColor || '#C97B4A',
        promotionThreshold:
          tpl?.config && typeof tpl.config === 'object' && tpl.config.promotionThreshold != null
            ? tpl.config.promotionThreshold
            : 50,
      });
      setSchool(me);
    } catch (err: any) {
      setError(err?.message || 'Could not load the report card template.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function update(key: string, value: any) {
    setTemplate((prev: any) => ({ ...prev, [key]: value }));
  }

  const previewData = useMemo(() => sampleReportCardData(school, template), [school, template]);

  const groupedToggles = useMemo(() => {
    const groups: { name: string; items: typeof TOGGLES }[] = [];
    TOGGLES.forEach((item) => {
      let group = groups.find((g) => g.name === item.group);
      if (!group) {
        group = { name: item.group, items: [] };
        groups.push(group);
      }
      group.items.push(item);
    });
    return groups;
  }, []);

  async function save() {
    if (!template) return;
    setSaving(true);
    try {
      const saved = await apiFetch('/results/report-cards/template', {
        method: 'PATCH',
        body: JSON.stringify({
          layout: template.layout,
          fontFamily: template.fontFamily,
          primaryColor: template.primaryColor,
          accentColor: template.accentColor,
          footerNote: template.footerNote || '',
          promotionThreshold: Number(template.promotionThreshold ?? 50),
          ...TOGGLES.reduce((acc, item) => ({ ...acc, [item.key]: Boolean(template[item.key]) }), {}),
        }),
      });
      setTemplate((prev: any) => ({ ...prev, ...saved, promotionThreshold: prev.promotionThreshold }));
      showFeedback('SUCCESS', 'Report card design published for new previews and cards.');
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not save the design.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 p-20 text-sm font-medium text-warm-500">
        <Loader2 className="h-5 w-5 animate-spin text-forest-700" /> Loading design studio…
      </div>
    );
  }

  if (error || !template) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <div className="rounded-2xl border border-danger-200 bg-danger-50 p-6 text-sm font-semibold text-danger-700">
          {error || 'Template not available'}
        </div>
        <Button className="mt-4" variant="outline" onClick={load}>Try again</Button>
      </div>
    );
  }

  const primary = safeColor(template.primaryColor, '#1F4D3A');
  const accent = safeColor(template.accentColor, '#C97B4A');
  const layoutInfo = LAYOUTS.find((l) => l.value === template.layout) || LAYOUTS[0];
  const fontInfo = FONTS.find((f) => f.value === template.fontFamily) || FONTS[0];

  return (
    <div className="mx-auto max-w-[1500px] space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-4">
          <Link
            href="/dashboard/report-cards"
            aria-label="Back to report cards"
            className="rounded-2xl border border-warm-200 bg-card p-2.5 text-warm-400 shadow-xs transition-all hover:text-forest-700"
          >
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-forest-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-forest-800">Design studio</span>
              <span className="text-[11px] font-semibold text-warm-500">A4 print-ready · school branded</span>
            </div>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl mt-1.5">
              Report card design
            </h1>
            <p className="mt-1 text-sm text-warm-500">
              Choose a professional layout, tune your school identity, and preview the real A4 composition before publishing.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={save} isLoading={saving} leftIcon={<Save size={16} />}>
            Publish design
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(420px,46%)]">
        <div className="space-y-5">
          {/* Layout concepts */}
          <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-charcoal-900">
                  <LayoutTemplate size={18} className="text-forest-700" /> Design concept
                </h2>
                <p className="mt-1 text-xs text-warm-500">Four genuinely different report card architectures - not the same page recoloured.</p>
              </div>
              <span className="hidden rounded-full bg-ivory-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-warm-600 sm:inline-flex">
                {layoutInfo.name}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {LAYOUTS.map((layout) => {
                const selected = template.layout === layout.value;
                return (
                  <button
                    key={layout.value}
                    type="button"
                    onClick={() => update('layout', layout.value)}
                    className={`group relative flex gap-4 rounded-2xl border p-3.5 text-left transition-all ${
                      selected
                        ? 'border-forest-600 bg-forest-50/60 shadow-[0_0_0_1px_rgba(31,77,58,0.35)]'
                        : 'border-warm-200 bg-ivory-50/40 hover:border-forest-200 hover:bg-ivory-50'
                    }`}
                  >
                    <div className="w-[92px] shrink-0 overflow-hidden rounded-lg border border-warm-200 bg-white shadow-xs">
                      <LayoutThumb layout={layout.value} primary={primary} accent={accent} fontFamily={template.fontFamily} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-charcoal-900">{layout.name}</span>
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-forest-700 bg-forest-700 text-white' : 'border-warm-300 bg-white text-transparent'}`}>
                          <Check size={12} />
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-forest-700/80">{layout.eyebrow}</div>
                      <p className="mt-2 text-[11.5px] leading-relaxed text-warm-600">{layout.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Typography */}
            <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
              <h2 className="mb-1 flex items-center gap-2 text-base font-semibold text-charcoal-900">
                <Type size={18} className="text-forest-700" /> Typography
              </h2>
              <p className="mb-4 text-xs text-warm-500">Print-safe type families for clear hierarchy from header to footnotes.</p>
              <div className="space-y-2.5">
                {FONTS.map((item) => {
                  const selected = template.fontFamily === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => update('fontFamily', item.value)}
                      className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition ${
                        selected ? 'border-forest-600 bg-forest-50/70' : 'border-warm-200 bg-ivory-50/50 hover:border-forest-200'
                      }`}
                    >
                      <span
                        className="flex h-10 w-11 items-center justify-center rounded-lg border border-warm-200 bg-white text-lg font-bold text-charcoal-900"
                        style={{
                          fontFamily:
                            item.value === 'CLASSIC'
                              ? "Georgia, 'Times New Roman', serif"
                              : item.value === 'TECH'
                              ? "'Courier New', monospace"
                              : "'Helvetica Neue', Arial, sans-serif",
                        }}
                      >
                        {item.sample}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-charcoal-900">{item.name}</span>
                        <span className="block text-[11px] text-warm-500">{item.hint}</span>
                      </span>
                      {selected ? <Check size={16} className="text-forest-700" /> : null}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Colours */}
            <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
              <h2 className="mb-1 flex items-center gap-2 text-base font-semibold text-charcoal-900">
                <Palette size={18} className="text-forest-700" /> Brand colours
              </h2>
              <p className="mb-4 text-xs text-warm-500">Your school&apos;s primary and accent colours are applied consistently across every section.</p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal-700">Primary colour</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={primary}
                      onChange={(e) => update('primaryColor', e.target.value)}
                      className="h-10 w-11 shrink-0 cursor-pointer rounded-lg border border-warm-200 bg-card p-1"
                      aria-label="Primary colour picker"
                    />
                    <Input
                      value={template.primaryColor || ''}
                      onChange={(e: any) => update('primaryColor', e.target.value)}
                      placeholder="#1F4D3A"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal-700">Accent colour</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={accent}
                      onChange={(e) => update('accentColor', e.target.value)}
                      className="h-10 w-11 shrink-0 cursor-pointer rounded-lg border border-warm-200 bg-card p-1"
                      aria-label="Accent colour picker"
                    />
                    <Input
                      value={template.accentColor || ''}
                      onChange={(e: any) => update('accentColor', e.target.value)}
                      placeholder="#C97B4A"
                    />
                  </div>
                </div>
              </div>
              <div className="mt-4">
                <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-warm-500">Curated palettes</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {PALETTES.map((palette) => {
                    const active = safeColor(template.primaryColor, '') === palette.primary && safeColor(template.accentColor, '') === palette.accent;
                    return (
                      <button
                        key={palette.name}
                        type="button"
                        onClick={() => setTemplate((prev: any) => ({ ...prev, primaryColor: palette.primary, accentColor: palette.accent }))}
                        className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition ${
                          active ? 'border-forest-600 bg-forest-50/70' : 'border-warm-200 bg-white hover:border-forest-200'
                        }`}
                        title={palette.name}
                      >
                        <span className="flex shrink-0 -space-x-1">
                          <span className="h-4 w-4 rounded-full border border-white shadow-xs" style={{ background: palette.primary }} />
                          <span className="h-4 w-4 rounded-full border border-white shadow-xs" style={{ background: palette.accent }} />
                        </span>
                        <span className="truncate text-[10.5px] font-semibold text-charcoal-800">{palette.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>

          {/* Sections */}
          <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
            <h2 className="mb-1 flex items-center gap-2 text-base font-semibold text-charcoal-900">
              <Settings2 size={18} className="text-forest-700" /> Sections &amp; content
            </h2>
            <p className="mb-4 text-xs text-warm-500">Control exactly what appears on the issued report card. Hidden sections reflow automatically.</p>
            <div className="space-y-4">
              {groupedToggles.map((group) => (
                <div key={group.name}>
                  <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-warm-500">{group.name}</div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {group.items.map((item) => (
                      <label
                        key={item.key}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border border-warm-200 bg-ivory-50/50 p-3 transition hover:border-forest-200"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(template[item.key])}
                          onChange={(e) => update(item.key, e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-warm-300 accent-forest-700"
                        />
                        <span>
                          <span className="block text-[13px] font-semibold text-charcoal-900">{item.label}</span>
                          <span className="block text-[11px] text-warm-500">{item.hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-5 grid grid-cols-1 gap-4 border-t border-warm-200 pt-5 sm:grid-cols-2">
              <Input
                label="Pass mark for promotion (%)"
                type="number"
                min={0}
                max={100}
                value={template.promotionThreshold ?? 50}
                onChange={(e: any) => update('promotionThreshold', e.target.value)}
              />
              <Input
                label="Footer note"
                value={template.footerNote || ''}
                onChange={(e: any) => update('footerNote', e.target.value)}
                placeholder="Leave blank to use the automatic issue note"
              />
            </div>
          </section>

          {/* Branding assets */}
          <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-base font-semibold text-charcoal-900">
                <ImagePlus size={18} className="text-forest-700" /> School branding assets
              </h2>
              <Link
                href="/settings/profile"
                className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 bg-card px-3 py-1.5 text-xs font-semibold text-forest-700 hover:bg-warm-50"
              >
                Manage in Settings
              </Link>
            </div>
            <p className="mb-4 text-xs text-warm-500">
              The school name, logo, motto, address, contact details, principal signature and stamp are pulled automatically
              from your school profile. Every school&apos;s cards only ever show that school&apos;s branding.
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'School logo', ok: Boolean(school?.logo), hint: 'Header crest' },
                { label: 'Signature', ok: Boolean(school?.signatureUrl), hint: 'Head teacher sign-off' },
                { label: 'School stamp', ok: Boolean(school?.stampUrl), hint: 'Official seal' },
                { label: 'School motto', ok: Boolean(school?.motto), hint: school?.motto || 'Not set' },
              ].map((asset) => (
                <div key={asset.label} className={`rounded-xl border p-3 ${asset.ok ? 'border-sage-200 bg-sage-50/70' : 'border-warm-200 bg-ivory-50/70'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-charcoal-900">{asset.label}</span>
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full ${asset.ok ? 'bg-forest-700 text-white' : 'bg-warm-200 text-warm-500'}`}>
                      {asset.ok ? <Check size={12} /> : <span className="text-[10px] font-bold">!</span>}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[10.5px] text-warm-500">{asset.hint}</div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Live preview */}
        <div className="xl:sticky xl:top-6 xl:self-start">
          <div className="rounded-2xl border border-warm-200 bg-card p-4 shadow-xs sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-charcoal-900">
                  <Sparkles size={15} className="text-forest-700" /> Live A4 preview
                </p>
                <p className="mt-0.5 text-[11px] text-warm-500">Reflects the exact layout, typography, colours and toggles used in the PDF.</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full bg-forest-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-forest-800">{layoutInfo.name}</span>
                <span className="rounded-full bg-ivory-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-warm-600">{fontInfo.name}</span>
              </div>
            </div>
            <div className="rounded-xl bg-ivory-100/80 p-3 sm:p-4">
              <ScaledPreview data={previewData} />
            </div>
            <p className="mt-3 text-[10.5px] leading-relaxed text-warm-500">
              Preview uses illustrative student data with your real school branding and assets. Open any student&apos;s report card
              from the report cards list to see the live preview with their published results.
            </p>
          </div>
          <div className="mt-4 rounded-2xl border border-sage-200 bg-sage-50 p-4 text-xs leading-relaxed text-forest-800">
            <p className="flex items-center gap-2 font-semibold">
              <Check size={14} /> Published cards stay immutable
            </p>
            <p className="mt-1 text-forest-700">
              Saving publishes this design for new previews and newly generated or regenerated draft cards. Cards that
              have already been approved and published keep the snapshot they were published with.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
