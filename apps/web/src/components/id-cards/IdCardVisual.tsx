'use client';

import React, { useEffect, useState } from 'react';
import { apiFetchBlob } from '@/lib/api/client';

const THEME_PALETTE: Record<string, { primary: string; accent: string }> = {
  FOREST: { primary: '#1F4D3A', accent: '#C97B4A' },
  OCEAN: { primary: '#0F4C75', accent: '#F2A65A' },
  ROYAL: { primary: '#3A2D6B', accent: '#C9A227' },
  SUNSET: { primary: '#9A3412', accent: '#F59E0B' },
  MONOCHROME: { primary: '#1F2937', accent: '#6B7280' },
};

function formatDate(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function QrImage({ value, size = 72 }: { value: string; size?: number }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    if (!value) {
      setSrc('');
      return () => {
        active = false;
      };
    }
    // QR generation is handled in real time by the Python QR service through
    // the API so live previews and printed ID cards share the same engine.
    apiFetchBlob(`/id-cards/qr?data=${encodeURIComponent(value)}&size=${Math.max(160, size * 3)}`)
      .then(({ blob }) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (active) setSrc('');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [value, size]);
  if (!src) {
    return (
      <div
        style={{ width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F1F3F1', color: '#9AA29C', fontWeight: 700, fontSize: Math.max(4, size * 0.2), borderRadius: 3 }}
      >
        QR
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="Verification QR code" style={{ width: size, height: size, display: 'block', background: '#FFFFFF' }} />;
}

function cardStudent(card: any) {
  const student = card?.student || {};
  const fullName =
    student.fullName ||
    [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ') ||
    'Student name';
  const rawAcademicYear = String(
    card?.academicYear?.name || card?.academicYear || 'Academic year',
  );
  const academicYear =
    rawAcademicYear
      .replace(/^\s*academic\s+year\s*:?\s*/i, '')
      .replace(/\s*academic\s+year\s*$/i, '')
      .trim() || rawAcademicYear;
  return {
    fullName,
    studentNumber: student.studentNumber || 'STU-0000',
    photoUrl: student.photoUrl || null,
    gender: student.gender || card?.gender || null,
    className: card?.enrollment?.className || card?.className || 'Class',
    sectionName: card?.enrollment?.sectionName || card?.sectionName || null,
    academicYear,
  };
}

function hexToRgb(hex: string) {
  const value = /^#[0-9a-fA-F]{6}$/.test(hex || '') ? hex.slice(1) : '1F4D3A';
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}
function rgba(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
function mixHex(hex: string, target: string, amount: number) {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  const out = a.map((v, i) => Math.round(v + (b[i] - v) * amount));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function contrastColor(hex: string) {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#1B201C' : '#FFFFFF';
}
function idFontCss(family: any) {
  const value = String(family || 'MODERN').toUpperCase();
  if (value === 'CLASSIC') return "Georgia, 'Times New Roman', serif";
  if (value === 'TECH') return "'Courier New', ui-monospace, monospace";
  return "'Helvetica Neue', Arial, Helvetica, sans-serif";
}

export function CardVisual({
  template,
  school,
  card,
  side,
}: {
  template: any;
  school: any;
  card: any;
  side: 'front' | 'back';
}) {
  const themePalette = THEME_PALETTE[String(template?.theme || 'FOREST').toUpperCase()] || THEME_PALETTE.FOREST;
  const primary = /^#[0-9a-fA-F]{6}$/.test(template?.primaryColor || '') ? template.primaryColor : themePalette.primary;
  const accent = /^#[0-9a-fA-F]{6}$/.test(template?.secondaryColor || '') ? template.secondaryColor : themePalette.accent;
  const onPrimary = contrastColor(primary);
  const font = idFontCss(template?.fontFamily);
  const layout = ['CREST', 'LUMEN', 'HERITAGE', 'PULSE'].includes(String(template?.layout || '').toUpperCase())
    ? String(template.layout).toUpperCase()
    : 'CREST';
  const landscape = String(template?.orientation || 'PORTRAIT').toUpperCase() === 'LANDSCAPE';
  const W = landscape ? 242.65 : 153;
  const H = landscape ? 153 : 242.65;
  const SCALE = 1.438;
  const student = cardStudent(card);
  const schoolName = school?.name || 'Your school';
  const motto = school?.motto || '';
  const address = school?.address || '';
  const phone = school?.phone || '';
  const email = school?.email || '';
  const signatory = template?.signatoryName || school?.principalName || 'Head Teacher';
  const verifyUrl = card?.verifyUrl || 'https://example.schoolma.app/verify/student-card/sample';
  const cardNumber = card?.cardNumber || 'ID-2026-0001';
  const issueDate = formatDate(card?.issueDate);
  const expiryDate = card?.expiryDate ? formatDate(card.expiryDate) : 'No expiry';
  const academicYear = student.academicYear || '-';
  const classProgramme = [student.className, student.sectionName].filter(Boolean).join(' · ') || '-';
  const gender = student.gender
    ? String(student.gender).toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())
    : '';
  const emergency = card?.emergencyContact;
  const emergencyText = emergency
    ? [emergency.name, emergency.relation ? `(${emergency.relation})` : '', emergency.phone].filter(Boolean).join('  ·  ')
    : '';
  const statement =
    template?.backNote ||
    `This card certifies that the bearer is a bona fide student of ${schoolName}. It remains the property of the school and must be presented on request.`;
  const showLogo = template?.showLogo !== false;
  const showQr = template?.showQr !== false;
  const showBarcode = template?.showBarcode !== false;
  const showSignature = template?.showSignature !== false;
  const showStamp = template?.showStamp !== false;
  const showMotto = template?.showMotto !== false;
  const showEmergency = template?.showEmergencyContact !== false;
  const initialsOf = (text: string) =>
    String(text || '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'S';

  const T = (
    content: React.ReactNode,
    x: number,
    y: number,
    width: number,
    opts: {
      size: number;
      weight?: number | string;
      color?: string;
      align?: 'left' | 'center' | 'right';
      italic?: boolean;
      mono?: boolean;
      spacing?: number;
      lineHeight?: number;
      lines?: number;
      single?: boolean;
      style?: React.CSSProperties;
    },
  ) => (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width,
        fontFamily: opts.mono ? "'Courier New', ui-monospace, monospace" : font,
        fontWeight: opts.weight ?? 400,
        fontSize: opts.size,
        color: opts.color || '#222722',
        textAlign: opts.align || 'left',
        fontStyle: opts.italic ? 'italic' : 'normal',
        letterSpacing: opts.spacing ? `${opts.spacing}px` : undefined,
        lineHeight: opts.lineHeight ?? 1.18,
        whiteSpace: opts.single ? 'nowrap' : 'normal',
        overflow: 'hidden',
        textOverflow: opts.single ? 'ellipsis' : undefined,
        ...(opts.lines
          ? ({ display: '-webkit-box', WebkitLineClamp: opts.lines, WebkitBoxOrient: 'vertical' } as React.CSSProperties)
          : null),
        ...opts.style,
      }}
    >
      {content}
    </div>
  );

  const Photo = ({ x, y, w, h, radius = 2, border, bg }: { x: number; y: number; w: number; h: number; radius?: number; border?: string; bg?: string }) => (
    <div style={{ position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: radius, overflow: 'hidden', background: bg || rgba(primary, 0.1), border: border || undefined, boxSizing: 'border-box' }}>
      {student.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={student.photoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : (
        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: primary, fontWeight: 800, fontSize: Math.min(14, Math.min(w, h) * 0.32) }}>
          {initialsOf(student.fullName)}
        </div>
      )}
    </div>
  );

  const Logo = ({ x, y, size, bg, radius, pad, color }: { x: number; y: number; size: number; bg: string; radius?: number; pad?: number; color?: string }) => (
    <div style={{ position: 'absolute', left: x, top: y, width: size, height: size, borderRadius: radius ?? Math.min(5, size * 0.2), background: bg, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: pad ?? Math.max(2.5, size * 0.15), overflow: 'hidden' }}>
      {showLogo && school?.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={school.logo} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
      ) : (
        <span style={{ color: color || primary, fontWeight: 800, fontSize: Math.max(4.5, size * 0.34), lineHeight: 1 }}>{initialsOf(schoolName).slice(0, 2)}</span>
      )}
    </div>
  );

  const QrTile = ({ x, y, size, radius = 5, pad = 2.6, border, borderWidth = 0.7 }: { x: number; y: number; size: number; radius?: number; pad?: number; border?: string; borderWidth?: number }) => (
    <div style={{ position: 'absolute', left: x, top: y, width: size, height: size, borderRadius: radius, background: '#FFFFFF', border: border ? `${borderWidth}px solid ${border}` : undefined, boxSizing: 'border-box', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: pad, top: pad }}>
        <QrImage value={verifyUrl} size={size - pad * 2} />
      </div>
    </div>
  );

  const Signature = ({ x, y, w, lineW, lineColor, labelColor }: { x: number; y: number; w: number; lineW: number; lineColor?: string; labelColor?: string }) =>
    !showSignature ? null : (
      <>
        {school?.signatureUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={school.signatureUrl} alt="" style={{ position: 'absolute', left: x, top: y, width: w, height: 13, objectFit: 'contain', objectPosition: 'left bottom' }} />
        ) : null}
        <div style={{ position: 'absolute', left: x, top: y + 14.5, width: lineW, borderTop: `0.6px solid ${lineColor || mixHex(primary, '#000000', 0.3)}` }} />
        {T(signatory, x, y + 17, lineW, { size: 4.6, weight: 700, color: labelColor || '#6B6F6A', single: true })}
      </>
    );

  const Stamp = ({ x, y, size }: { x: number; y: number; size: number }) =>
    showStamp && school?.stampUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={school.stampUrl} alt="" style={{ position: 'absolute', left: x, top: y, width: size, height: size, objectFit: 'contain', opacity: 0.94 }} />
    ) : null;

  const Barcode = ({ x, y, w, h, color = '#222722' }: { x: number; y: number; w: number; h: number; color?: string }) =>
    showBarcode ? (
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: x,
          top: y,
          width: w,
          height: h,
          backgroundImage: `repeating-linear-gradient(90deg, ${color} 0 1px, transparent 1px 2px, ${color} 2px 3.5px, transparent 3.5px 4.5px, ${color} 4.5px 5.5px, transparent 5.5px 7px)`,
        }}
      />
    ) : null;

  const frame = (
    <>
      <div style={{ position: 'absolute', inset: 0, background: '#FBF7EE' }} />
      <div style={{ position: 'absolute', left: 4.5, top: 4.5, width: W - 9, height: H - 9, borderRadius: 6, border: `0.9px solid ${primary}`, boxSizing: 'border-box' }} />
      <div style={{ position: 'absolute', left: 8.2, top: 8.2, width: W - 16.4, height: H - 16.4, borderRadius: 4, border: `0.45px solid ${rgba(accent, 0.6)}`, boxSizing: 'border-box' }} />
    </>
  );
  const ornament = (cx: number, y: number, half: number) => (
    <>
      <div style={{ position: 'absolute', left: cx - half, top: y, width: half - 5, borderTop: `0.55px solid ${rgba(accent, 0.55)}` }} />
      <div style={{ position: 'absolute', left: cx + 5, top: y, width: half - 5, borderTop: `0.55px solid ${rgba(accent, 0.55)}` }} />
      <div style={{ position: 'absolute', left: cx - 1.6, top: y - 1.6, width: 3.2, height: 3.2, background: accent, transform: 'rotate(45deg)' }} />
    </>
  );
  const crest = (x: number, y: number, size: number) =>
    showLogo && school?.logo ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={school.logo} alt="" style={{ position: 'absolute', left: x, top: y, width: size, height: size, objectFit: 'contain' }} />
    ) : (
      <>
        <div style={{ position: 'absolute', left: x, top: y, width: size, height: size, borderRadius: 99, border: `0.8px solid ${primary}`, boxSizing: 'border-box' }} />
        <div style={{ position: 'absolute', left: x + 2, top: y + 2, width: size - 4, height: size - 4, borderRadius: 99, border: `0.4px solid ${rgba(accent, 0.7)}`, boxSizing: 'border-box' }} />
        {T(initialsOf(schoolName), x, y + size * 0.27, size, { size: size * 0.33, weight: 700, color: primary, align: 'center', single: true })}
      </>
    );
  const cornerBrackets = (x: number, y: number, size: number) => (
    <>
      <div style={{ position: 'absolute', left: x - 1.5, top: y - 1.5, width: 10, height: 2, background: accent }} />
      <div style={{ position: 'absolute', left: x - 1.5, top: y - 1.5, width: 2, height: 10, background: accent }} />
      <div style={{ position: 'absolute', left: x + size - 6.5, top: y + size - 0.5, width: 8, height: 2, background: accent }} />
      <div style={{ position: 'absolute', left: x + size - 1.5, top: y + size - 8.5, width: 2, height: 8, background: accent }} />
    </>
  );
  const slantPanel = landscape ? (
    <>
      <div style={{ position: 'absolute', left: 0, top: 0, width: 90.5, height: H, background: primary, clipPath: 'polygon(0 0, 86px 0, 70px 100%, 0 100%)' }} />
      <div style={{ position: 'absolute', left: 0, top: 0, width: 90.5, height: H, background: accent, clipPath: 'polygon(86px 0, 90.5px 0, 74.5px 100%, 70px 100%)' }} />
      <div style={{ position: 'absolute', left: 0, top: H - 50, width: 70, height: 50, borderRadius: '50% 50% 0 0', background: 'rgba(255,255,255,0.1)' }} />
    </>
  ) : null;

  let content: React.ReactNode = null;

  if (layout === 'CREST') {
    if (!landscape && side === 'front') {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: 45, background: primary, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', right: -14, top: -24, width: 68, height: 68, borderRadius: 99, background: accent, opacity: 0.16 }} />
            <div style={{ position: 'absolute', left: -18, top: 34, width: 48, height: 48, borderRadius: 99, background: '#FFFFFF', opacity: 0.1 }} />
          </div>
          <div style={{ position: 'absolute', left: 0, top: 45, width: W, height: 2.5, background: accent }} />
          <Logo x={9} y={8} size={26} bg="#FFFFFF" radius={5} pad={3} />
          {T(schoolName, 42, 8, W - 51, { size: 7.3, weight: 700, color: onPrimary, lines: 2, lineHeight: 1.15 })}
          {showMotto && motto ? T(motto, 42, 28, W - 51, { size: 4.9, italic: true, color: rgba(onPrimary, 0.78), single: true }) : null}
          <div style={{ position: 'absolute', left: 47, top: 53.5, width: 59, height: 69, borderRadius: 3, background: '#FFFFFF', border: '0.5px solid #DDD9D0' }} />
          <Photo x={49.5} y={56} w={54} h={64} radius={1.5} border={`0.8px solid ${rgba(primary, 0.5)}`} />
          {T(student.fullName, 10, 126, 133, { size: 9.9, weight: 700, align: 'center', lines: 2, lineHeight: 1.17, color: '#1F2520' })}
          <div style={{ position: 'absolute', left: W / 2 - 20, top: 153, width: 15, borderTop: `0.8px solid ${accent}` }} />
          <div style={{ position: 'absolute', left: W / 2 - 2, top: 151, width: 3.4, height: 3.4, background: accent, transform: 'rotate(45deg)' }} />
          <div style={{ position: 'absolute', left: W / 2 + 5, top: 153, width: 15, borderTop: `0.8px solid ${accent}` }} />
          <div style={{ position: 'absolute', left: 10, top: 160, width: W - 20, height: 40, borderRadius: 5, background: '#F6F8F6', border: '0.55px solid #E0E7E3', boxSizing: 'border-box' }} />
          {[
            ['STUDENT ID', student.studentNumber],
            ['CLASS / PROGRAMME', classProgramme],
            ['ACADEMIC YEAR', academicYear],
            ['GENDER', gender || '-'],
          ].map(([label, value], index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const fx = 15 + col * 66.5;
            const fy = 164.5 + row * 16;
            return (
              <React.Fragment key={label}>
                {T(label, fx, fy, 58, { size: 4.1, weight: 700, color: '#7E857F', single: true, spacing: 0.4 })}
                {T(value, fx, fy + 5.4, 58, { size: 5.8, weight: 700, single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={10} y={203} w={36} lineW={44} />
          <Stamp x={55} y={197} size={22} />
          <Barcode x={10} y={228} w={90} h={5} />
          {showBarcode ? T(cardNumber, 10, 234.5, 90, { size: 4.1, mono: true, color: '#6D746E', single: true }) : null}
          {showQr ? <QrTile x={W - 47} y={201} size={37} radius={4} pad={2.6} border="#E0E7E3" /> : null}
        </>
      );
    } else if (landscape && side === 'front') {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: 39, background: primary, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', right: -18, top: -20, width: 80, height: 80, borderRadius: 99, background: accent, opacity: 0.16 }} />
          </div>
          <div style={{ position: 'absolute', left: 0, top: 39, width: W, height: 2.4, background: accent }} />
          <Logo x={10} y={7} size={24} bg="#FFFFFF" radius={4} pad={2.6} />
          {T(schoolName, 40, 7.5, 118, { size: 8.2, weight: 700, color: onPrimary, lines: 2, lineHeight: 1.1 })}
          {showMotto && motto ? T(motto, 40, 24.5, 118, { size: 4.9, italic: true, color: rgba(onPrimary, 0.78), single: true }) : null}
          {T('STUDENT IDENTITY CARD', W - 98, 15, 88, { size: 5.2, weight: 700, color: rgba(onPrimary, 0.75), align: 'right', single: true, spacing: 0.8 })}
          <div style={{ position: 'absolute', left: 9.5, top: 48.5, width: 53, height: 63, borderRadius: 3, background: '#FFFFFF', border: '0.5px solid #DDD9D0' }} />
          <Photo x={12} y={51} w={48} h={58} radius={1.5} border={`0.8px solid ${rgba(primary, 0.5)}`} />
          {T(student.fullName, 70, 48, W - 80, { size: 10.8, weight: 700, lines: 2, lineHeight: 1.14, color: '#1F2520' })}
          <div style={{ position: 'absolute', left: 70, top: 76, width: 28, borderTop: `1.1px solid ${accent}` }} />
          {[
            ['STUDENT ID', student.studentNumber],
            ['CLASS / PROGRAMME', classProgramme],
            ['ACADEMIC YEAR', academicYear],
            ['GENDER', gender || '-'],
          ].map(([label, value], index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const fx = 70 + col * 80;
            const fy = 83 + row * 14;
            return (
              <React.Fragment key={label}>
                {T(label, fx, fy, 74, { size: 4.1, weight: 700, color: '#7E857F', single: true, spacing: 0.4 })}
                {T(value, fx, fy + 5.3, 74, { size: 5.8, weight: 700, single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={12} y={112} w={38} lineW={48} />
          <Stamp x={67} y={108} size={23} />
          <Barcode x={95} y={132} w={94} h={5.5} />
          {showBarcode ? T(cardNumber, 95, 139, 94, { size: 4.2, mono: true, color: '#6D746E', single: true }) : null}
          {showQr ? <QrTile x={W - 46} y={106} size={36} radius={4} pad={2.5} border="#E0E7E3" /> : null}
        </>
      );
    } else if (!landscape && side === 'back') {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: 34, background: primary }} />
          <div style={{ position: 'absolute', left: 0, top: 34, width: W, height: 2.2, background: accent }} />
          <Logo x={8} y={8} size={19} bg="#FFFFFF" radius={4} pad={2} />
          {T(schoolName, 32, 8.5, W - 40, { size: 7, weight: 700, color: onPrimary, lines: 2, lineHeight: 1.1 })}
          {showMotto && motto ? T(motto, 32, 24, W - 40, { size: 4.7, italic: true, color: rgba(onPrimary, 0.78), single: true }) : null}
          {T(statement, 10, 45, W - 20, { size: 4.9, color: '#3E443F', lines: 4, lineHeight: 1.38 })}          {T('SCHOOL CONTACT', 10, 77, 86, { size: 4.4, weight: 700, color: primary, single: true, spacing: 0.8 })}
          {T('ADDRESS', 10, 85, 86, { size: 3.9, weight: 700, color: '#8A918B', single: true })}
          {T(address || '-', 10, 89.5, 86, { size: 5.1, color: '#2C322D', single: true })}
          {T('PHONE', 10, 101.5, 86, { size: 3.9, weight: 700, color: '#8A918B', single: true })}
          {T(phone || '-', 10, 106, 86, { size: 5.1, color: '#2C322D', single: true })}
          {T('EMAIL', 10, 118, 86, { size: 3.9, weight: 700, color: '#8A918B', single: true })}
          {T(email || '-', 10, 122.5, 86, { size: 5.1, color: '#2C322D', single: true })}
          {showEmergency && emergencyText ? (
            <>
              {T('EMERGENCY CONTACT', 10, 132, 86, { size: 4.2, weight: 700, color: mixHex(accent, '#000000', 0.2), single: true, spacing: 0.7 })}
              {T(emergencyText, 10, 137.5, 86, { size: 5, weight: 700, color: '#2C322D', lines: 2, lineHeight: 1.2 })}
            </>
          ) : null}
          {showQr ? (
            <>
              <QrTile x={W - 49} y={77} size={39} radius={4} pad={2.8} border="#E0E7E3" />
              {T('SCAN TO VERIFY', W - 51, 119, 41, { size: 4, weight: 700, color: primary, align: 'center', single: true, spacing: 0.5 })}
              {T('Scan to confirm student status online.', W - 51, 125, 41, { size: 4.1, color: '#7A817B', align: 'center', lines: 3, lineHeight: 1.35 })}
            </>
          ) : null}
          <div style={{ position: 'absolute', left: 10, top: 155, width: 88, height: 34, borderRadius: 4, background: '#F6F8F6', border: '0.5px solid #E0E7E3', boxSizing: 'border-box' }} />
          {[
            ['CARD NO.', cardNumber],
            ['ISSUED', issueDate],
            ['EXPIRES', expiryDate],
            ['ACADEMIC YEAR', academicYear],
          ].map(([label, value], index) => {
            const fy = 158.6 + index * 7.6;
            return (
              <React.Fragment key={label}>
                {T(label, 14, fy, 25, { size: 3.4, weight: 700, color: '#7E857F', single: true, spacing: 0.2 })}
                {T(value, 41, fy - 0.4, 53, { size: 4.5, weight: 700, single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={10} y={192} w={36} lineW={44} />
          <Stamp x={56} y={188} size={21} />
          <Barcode x={10} y={222} w={98} h={5} />
          {showBarcode ? T(cardNumber, 10, 228.5, 98, { size: 4.1, mono: true, color: '#6D746E', single: true }) : null}
        </>
      );
    } else {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: 30, background: primary }} />
          <div style={{ position: 'absolute', left: 0, top: 30, width: W, height: 2, background: accent }} />
          <Logo x={9} y={6.5} size={18} bg="#FFFFFF" radius={3.5} pad={2} />
          {T(schoolName, 33, 8, 150, { size: 8, weight: 700, color: onPrimary, lines: 2, lineHeight: 1.1 })}
          {showMotto && motto ? T(motto, 33, 21, 150, { size: 4.8, italic: true, color: rgba(onPrimary, 0.78), single: true }) : null}
          {T('IDENTITY CARD · REVERSE', W - 92, 14, 82, { size: 5, weight: 700, color: rgba(onPrimary, 0.72), align: 'right', single: true, spacing: 0.7 })}
          {T(statement, 11, 36, 138, { size: 4.8, color: '#3E443F', lines: 4, lineHeight: 1.3 })}
          {T('SCHOOL CONTACT', 11, 63, 138, { size: 4.1, weight: 700, color: primary, single: true, spacing: 0.7 })}
          {T([address, phone, email].filter(Boolean).join('  ·  ') || '-', 11, 69, 138, { size: 4.9, color: '#2C322D', lines: 2, lineHeight: 1.25 })}
          {showEmergency && emergencyText ? (
            <>
              {T('EMERGENCY CONTACT', 11, 87, 138, { size: 4.1, weight: 700, color: mixHex(accent, '#000000', 0.2), single: true, spacing: 0.7 })}
              {T(emergencyText, 11, 92.5, 138, { size: 4.9, weight: 700, color: '#2C322D', lines: 2, lineHeight: 1.2 })}
            </>
          ) : null}
          <Signature x={11} y={111} w={36} lineW={44} />
          <Stamp x={57} y={108} size={22} />
          <div style={{ position: 'absolute', left: 82, top: 110, width: 98, height: 29, borderRadius: 4, background: '#F6F8F6', border: '0.5px solid #E0E7E3', boxSizing: 'border-box' }} />
          {[
            ['CARD NO.', cardNumber],
            ['ISSUED', issueDate],
            ['EXPIRES', expiryDate],
            ['ACADEMIC YEAR', academicYear],
          ].map(([label, value], index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const fx = 87 + col * 49;
            const fy = 114 + row * 11.5;
            return (
              <React.Fragment key={label}>
                {T(label, fx, fy, 43, { size: 3.6, weight: 700, color: '#7E857F', single: true })}
                {T(value, fx, fy + 4.4, 43, { size: 4.7, weight: 700, single: true })}
              </React.Fragment>
            );
          })}
          {showQr ? (
            <>
              <QrTile x={W - 48} y={40} size={38} radius={4} pad={2.7} border="#E0E7E3" />
              {T('SCAN TO VERIFY', W - 50, 81, 40, { size: 3.9, weight: 700, color: primary, align: 'center', single: true, spacing: 0.4 })}
              {T('Verify student name, class and card status online.', W - 50, 87, 40, { size: 3.9, color: '#7A817B', align: 'center', lines: 4, lineHeight: 1.3 })}
            </>
          ) : null}
          <Barcode x={11} y={143} w={138} h={4.5} />
        </>
      );
    }
  } else if (layout === 'LUMEN') {
    if (!landscape && side === 'front') {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: -34, top: H - 62, width: 88, height: 88, borderRadius: 99, background: rgba(primary, 0.1) }} />
          <div style={{ position: 'absolute', right: -42, top: -32, width: 92, height: 92, borderRadius: 99, background: rgba(accent, 0.2) }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: 70, background: primary, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', right: -18, top: -16, width: 84, height: 84, borderRadius: 99, background: accent, opacity: 0.24 }} />
            <div style={{ position: 'absolute', left: 0, top: 51, width: W * 0.5, height: 38, borderRadius: 99, background: '#FFFFFF', opacity: 0.08 }} />
          </div>
          <div style={{ position: 'absolute', left: 0, top: 64, width: W, height: 8, background: accent, clipPath: 'ellipse(70% 100% at 50% 0%)' }} />
          <Logo x={10} y={10} size={23} bg="#FFFFFF" radius={7} pad={2.7} />
          {T(schoolName, 39, 9, W - 48, { size: 7.6, weight: 800, color: onPrimary, lines: 2, lineHeight: 1.12 })}
          {showMotto && motto ? T(motto, 39, 35, W - 48, { size: 4.9, italic: true, color: rgba(onPrimary, 0.78), single: true }) : null}
          <div style={{ position: 'absolute', left: 47, top: 38, width: 58, height: 68, borderRadius: 9, background: '#FFFFFF' }} />
          <Photo x={50.5} y={41} w={52} h={62} radius={7} border={`0.7px solid ${rgba(primary, 0.3)}`} />
          {T(student.fullName, 10, 113, W - 20, { size: 9.6, weight: 800, align: 'center', lines: 2, lineHeight: 1.17, color: '#1E2420' })}
          <div style={{ position: 'absolute', left: (W - Math.min(W - 36, 96)) / 2, top: 139, width: Math.min(W - 36, 96), height: 14, borderRadius: 7, background: primary }} />
          {T(`STUDENT ID  ${student.studentNumber}`, 10, 143.2, W - 20, { size: 5.5, weight: 700, color: onPrimary, align: 'center', single: true })}
          {T(classProgramme, 10, 158, W - 20, { size: 6.8, weight: 700, color: '#2B322C', align: 'center', single: true })}
          {T(`Academic Year  ${academicYear}${gender ? `   ·   ${gender}` : ''}`, 10, 167, W - 20, { size: 5.5, color: '#7A817B', align: 'center', single: true })}
          <Signature x={10} y={191} w={36} lineW={44} />
          <Stamp x={56} y={185} size={22} />
          <Barcode x={10} y={224} w={94} h={5} />
          {showBarcode ? T(cardNumber, 10, 230.5, 94, { size: 4.1, mono: true, color: '#6D746E', single: true }) : null}
          {showQr ? (
            <>
              <QrTile x={W - 48} y={190} size={38} radius={8} pad={2.7} border={rgba(primary, 0.5)} borderWidth={0.8} />
              {T('SCAN TO VERIFY', W - 52, 231, 42, { size: 3.8, weight: 700, color: primary, align: 'center', single: true, spacing: 0.5 })}
            </>
          ) : null}
        </>
      );
    } else if (landscape && side === 'front') {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: 68, height: H, background: primary, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', left: -34, top: H - 48, width: 84, height: 84, borderRadius: 99, background: accent, opacity: 0.22 }} />
            <div style={{ position: 'absolute', right: -20, top: -26, width: 68, height: 68, borderRadius: 99, background: '#FFFFFF', opacity: 0.1 }} />
          </div>
          <div style={{ position: 'absolute', left: 66, top: 0, width: 2.4, height: H, background: accent }} />
          <div style={{ position: 'absolute', right: -30, top: -30, width: 84, height: 84, borderRadius: 99, background: rgba(accent, 0.14) }} />
          <Logo x={22} y={12} size={24} bg="#FFFFFF" radius={7} pad={2.8} />
          {T(schoolName, 8, 42, 52, { size: 6.1, weight: 800, color: onPrimary, align: 'center', lines: 4, lineHeight: 1.18 })}
          {showMotto && motto ? T(motto, 8, 85, 52, { size: 4.5, italic: true, color: rgba(onPrimary, 0.78), align: 'center', lines: 3, lineHeight: 1.2 }) : null}
          {showQr ? <QrTile x={16} y={117} size={36} radius={6} pad={2.6} border="#FFFFFF" borderWidth={0.9} /> : null}
          <div style={{ position: 'absolute', left: 75.5, top: 10.5, width: 53, height: 63, borderRadius: 8, background: '#FFFFFF' }} />
          <Photo x={78} y={13} w={48} h={58} radius={6} border={`0.7px solid ${rgba(primary, 0.35)}`} />
          {T(student.fullName, 134, 12, W - 144, { size: 9.4, weight: 800, lines: 2, lineHeight: 1.16, color: '#1E2420' })}
          <div style={{ position: 'absolute', left: 134, top: 42, width: Math.min(W - 144, 86), height: 13, borderRadius: 6.5, background: primary }} />
          {T(`ID  ${student.studentNumber}`, 134, 45.6, Math.min(W - 144, 86), { size: 5.2, weight: 700, color: onPrimary, align: 'center', single: true })}
          {T('CLASS / PROGRAMME', 134, 59.5, W - 144, { size: 3.9, weight: 700, color: '#858C86', single: true, spacing: 0.5 })}
          {T(classProgramme, 134, 64.5, W - 144, { size: 6.2, weight: 700, color: '#2B322C', single: true })}
          {T('ACADEMIC YEAR', 134, 74.5, W - 144, { size: 3.9, weight: 700, color: '#858C86', single: true, spacing: 0.5 })}
          {T(academicYear, 134, 79.5, W - 144, { size: 6.2, weight: 700, color: '#2B322C', single: true })}
          <Signature x={78} y={98} w={38} lineW={46} />
          <Stamp x={126} y={94} size={23} />
          <Barcode x={78} y={137} w={106} h={5} />
          {showBarcode ? T(cardNumber, 78, 143.5, 106, { size: 4.1, mono: true, color: '#6D746E', single: true }) : null}
        </>
      );
    } else if (!landscape && side === 'back') {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: 38, background: primary, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', right: -18, top: -20, width: 70, height: 70, borderRadius: 99, background: accent, opacity: 0.22 }} />
          </div>
          <div style={{ position: 'absolute', left: 0, top: 38, width: W, height: 2.4, background: accent }} />
          <Logo x={9} y={9} size={19} bg="#FFFFFF" radius={6} pad={2.1} />
          {T(schoolName, 32, 9, W - 41, { size: 7.1, weight: 800, color: onPrimary, lines: 2, lineHeight: 1.1 })}
          {showMotto && motto ? T(motto, 32, 24.5, W - 41, { size: 4.6, italic: true, color: rgba(onPrimary, 0.78), single: true }) : null}
          {T('SCHOOL CONTACT', 10, 47, W - 20, { size: 4.3, weight: 700, color: mixHex(accent, '#000000', 0.08), single: true, spacing: 0.9 })}
          {T(`Address:  ${address || '-'}`, 10, 54, W - 20, { size: 5.1, color: '#333A34', single: true })}
          {T(`Phone:  ${phone || '-'}`, 10, 63.5, W - 20, { size: 5.1, color: '#333A34', single: true })}
          {T(`Email:  ${email || '-'}`, 10, 73, W - 20, { size: 5.1, color: '#333A34', single: true })}
          {T(statement, 10, 84, W - 20, { size: 5.2, color: '#4B524C', lines: 3, lineHeight: 1.4 })}
          {showEmergency && emergencyText ? (
            <>
              <div style={{ position: 'absolute', left: 10, top: 110, width: W - 20, height: 24, borderRadius: 6, background: rgba(accent, 0.14) }} />
              {T('EMERGENCY CONTACT', 16, 114.5, W - 32, { size: 4, weight: 700, color: mixHex(accent, '#000000', 0.35), single: true, spacing: 0.7 })}
              {T(emergencyText, 16, 120.5, W - 32, { size: 5.1, weight: 700, color: '#34302A', single: true })}
            </>
          ) : null}
          {[
            ['CARD NO.', cardNumber],
            ['ISSUED', issueDate],
            ['EXPIRES', expiryDate],
            ['ACADEMIC YEAR', academicYear],
          ].map(([label, value], index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const tx = 10 + col * 68.5;
            const ty = 139 + row * 25.5;
            return (
              <React.Fragment key={label}>
                <div style={{ position: 'absolute', left: tx, top: ty, width: 64.5, height: 22, borderRadius: 5, background: row === 0 ? rgba(primary, 0.09) : rgba(accent, 0.13) }} />
                {T(label, tx + 6, ty + 4.2, 53, { size: 3.8, weight: 700, color: row === 0 ? mixHex(primary, '#000000', 0.05) : mixHex(accent, '#000000', 0.35), single: true, spacing: 0.5 })}
                {T(value, tx + 6, ty + 10.3, 53, { size: 5.2, weight: 700, color: '#242A25', single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={10} y={195} w={36} lineW={44} />
          <Stamp x={55} y={190} size={22} />
          <Barcode x={10} y={226} w={94} h={5} />
          {showBarcode ? T(cardNumber, 10, 232.5, 94, { size: 4.1, mono: true, color: '#6D746E', single: true }) : null}
          {showQr ? <QrTile x={W - 49} y={191} size={39} radius={8} pad={2.8} border={rgba(primary, 0.5)} borderWidth={0.8} /> : null}
        </>
      );
    } else {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: 68, height: H, background: primary, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', left: -34, top: H - 48, width: 84, height: 84, borderRadius: 99, background: accent, opacity: 0.22 }} />
            <div style={{ position: 'absolute', right: -20, top: -26, width: 68, height: 68, borderRadius: 99, background: '#FFFFFF', opacity: 0.1 }} />
          </div>
          <div style={{ position: 'absolute', left: 66, top: 0, width: 2.4, height: H, background: accent }} />
          <Logo x={22} y={12} size={24} bg="#FFFFFF" radius={7} pad={2.8} />
          {T(schoolName, 8, 42, 52, { size: 6, weight: 800, color: onPrimary, align: 'center', lines: 4, lineHeight: 1.18 })}
          {showMotto && motto ? T(motto, 8, 85, 52, { size: 4.5, italic: true, color: rgba(onPrimary, 0.78), align: 'center', lines: 3, lineHeight: 1.2 }) : null}
          {showQr ? <QrTile x={16} y={117} size={36} radius={6} pad={2.6} border="#FFFFFF" borderWidth={0.9} /> : null}
          {T('CONTACT', 76, 12, 112, { size: 4.2, weight: 700, color: mixHex(accent, '#000000', 0.08), single: true, spacing: 0.9 })}
          {T([address, phone, email].filter(Boolean).join('  ·  ') || '-', 76, 18, 112, { size: 4.9, color: '#333A34', lines: 2, lineHeight: 1.3 })}
          {T(statement, 76, 40, 112, { size: 5, color: '#4B524C', lines: 3, lineHeight: 1.35 })}
          {showEmergency && emergencyText ? (
            <>
              <div style={{ position: 'absolute', left: 76, top: 62, width: 112, height: 20, borderRadius: 5, background: rgba(accent, 0.14) }} />
              {T('EMERGENCY CONTACT', 81, 65.5, 102, { size: 3.8, weight: 700, color: mixHex(accent, '#000000', 0.35), single: true })}
              {T(emergencyText, 81, 70.5, 102, { size: 4.7, weight: 700, color: '#34302A', single: true })}
            </>
          ) : null}
          {[
            ['CARD NO.', cardNumber],
            ['ISSUED', issueDate],
            ['EXPIRES', expiryDate],
            ['ACADEMIC YEAR', academicYear],
          ].map(([label, value], index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const tx = 76 + col * 58;
            const ty = (showEmergency && emergencyText ? 86 : 68) + row * 22;
            return (
              <React.Fragment key={label}>
                <div style={{ position: 'absolute', left: tx, top: ty, width: 54, height: 19, borderRadius: 4.5, background: row === 0 ? rgba(primary, 0.09) : rgba(accent, 0.13) }} />
                {T(label, tx + 5, ty + 3.3, 44, { size: 3.5, weight: 700, color: row === 0 ? mixHex(primary, '#000000', 0.05) : mixHex(accent, '#000000', 0.35), single: true })}
                {T(value, tx + 5, ty + 8.7, 44, { size: 4.8, weight: 700, color: '#242A25', single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={76} y={111} w={36} lineW={44} />
          <Stamp x={121} y={107} size={22} />
          <Barcode x={76} y={140} w={112} h={4.5} />
        </>
      );
    }
  } else if (layout === 'HERITAGE') {
    if (!landscape && side === 'front') {
      content = (
        <>
          {frame}
          {crest((W - 28) / 2, 14, 28)}
          {T(schoolName, 12, 46, W - 24, { size: 6.9, weight: 700, color: mixHex(primary, '#000000', 0.1), align: 'center', lines: 2, lineHeight: 1.15, spacing: 0.5 })}
          {ornament(W / 2, 69, 34)}
          {showMotto && motto ? T(motto, 14, 74, W - 28, { size: 5, italic: true, color: mixHex(accent, '#000000', 0.22), align: 'center', single: true }) : null}
          <div style={{ position: 'absolute', left: 47, top: 84, width: 59, height: 68, background: '#FFFFFF', border: `0.8px solid ${primary}`, boxSizing: 'border-box' }} />
          <div style={{ position: 'absolute', left: 48.8, top: 85.8, width: 55.4, height: 64.4, border: `0.4px solid ${rgba(accent, 0.55)}`, boxSizing: 'border-box' }} />
          <Photo x={50} y={87} w={53} h={62} radius={0.8} border={`0.6px solid ${rgba(primary, 0.55)}`} />
          {T(student.fullName, 12, 156, W - 24, { size: 9.4, weight: 700, align: 'center', lines: 2, lineHeight: 1.17, color: '#26241F', spacing: 0.2 })}
          {ornament(W / 2, 182, 30)}
          {[
            ['STUDENT ID', student.studentNumber],
            ['CLASS / PROGRAMME', classProgramme],
            ['ACADEMIC YEAR', academicYear],
            ['GENDER', gender || '-'],
          ].map(([label, value], index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const fx = 12 + col * 64.5 + (col === 0 ? 2 : 6);
            const fy = 187 + row * 13.5;
            return (
              <React.Fragment key={label}>
                {T(label, fx, fy, 56, { size: 3.8, weight: 700, color: mixHex(accent, '#000000', 0.18), single: true, spacing: 0.5 })}
                {T(value, fx, fy + 5, 56, { size: 5.5, weight: 700, color: '#292722', single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={14} y={210} w={34} lineW={44} lineColor="#9B8F79" labelColor="#6E675A" />
          <Stamp x={60} y={203} size={21} />
          <Barcode x={14} y={231} w={86} h={4.5} color="#2D2B26" />
          {showQr ? (
            <>
              <div style={{ position: 'absolute', left: W - 45, top: 201, width: 31, height: 31, background: '#FFFFFF', border: `0.7px solid ${primary}`, boxSizing: 'border-box' }} />
              <QrTile x={W - 43} y={203} size={27} radius={1} pad={2} />
            </>
          ) : null}
        </>
      );
    } else if (landscape && side === 'front') {
      content = (
        <>
          {frame}
          {crest(15, 13, 23)}
          {T(schoolName, 43, 13, W - 57, { size: 7.8, weight: 700, color: mixHex(primary, '#000000', 0.1), lines: 2, lineHeight: 1.12, spacing: 0.4 })}
          {showMotto && motto ? T(motto, 43, 31, W - 57, { size: 4.8, italic: true, color: mixHex(accent, '#000000', 0.22), single: true }) : null}
          {ornament(126, 45, 48)}
          <div style={{ position: 'absolute', left: 15, top: 48, width: 54, height: 64, background: '#FFFFFF', border: `0.8px solid ${primary}`, boxSizing: 'border-box' }} />
          <div style={{ position: 'absolute', left: 16.8, top: 49.8, width: 50.4, height: 60.4, border: `0.4px solid ${rgba(accent, 0.55)}`, boxSizing: 'border-box' }} />
          <Photo x={18} y={51} w={48} h={58} radius={0.8} border={`0.6px solid ${rgba(primary, 0.55)}`} />
          {T(student.fullName, 78, 50, W - 92, { size: 10.4, weight: 700, lines: 2, lineHeight: 1.15, color: '#26241F' })}
          {ornament(126, 79, 40)}
          {[
            ['STUDENT ID', student.studentNumber],
            ['CLASS / PROGRAMME', classProgramme],
            ['ACADEMIC YEAR', academicYear],
            ['GENDER', gender || '-'],
          ].map(([label, value], index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const fx = 78 + col * 65;
            const fy = 84 + row * 13;
            return (
              <React.Fragment key={label}>
                {T(label, fx, fy, 59, { size: 3.7, weight: 700, color: mixHex(accent, '#000000', 0.18), single: true, spacing: 0.5 })}
                {T(value, fx, fy + 4.9, 59, { size: 5.5, weight: 700, color: '#292722', single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={18} y={113} w={34} lineW={44} lineColor="#9B8F79" labelColor="#6E675A" />
          <Stamp x={64} y={110} size={21} />
          <Barcode x={18} y={139} w={70} h={4.2} color="#2D2B26" />
          {showQr ? (
            <>
              <div style={{ position: 'absolute', left: W - 48, top: 86, width: 34, height: 34, background: '#FFFFFF', border: `0.7px solid ${primary}`, boxSizing: 'border-box' }} />
              <QrTile x={W - 46} y={88} size={30} radius={1} pad={2} />
              {T('VERIFY', W - 50, 122, 36, { size: 3.7, weight: 700, color: mixHex(accent, '#000000', 0.25), align: 'center', single: true, spacing: 0.6 })}
            </>
          ) : null}
        </>
      );
    } else if (!landscape && side === 'back') {
      content = (
        <>
          {frame}
          {crest((W - 23) / 2, 13, 23)}
          {T(schoolName, 12, 40, W - 24, { size: 6.8, weight: 700, color: mixHex(primary, '#000000', 0.1), align: 'center', lines: 2, lineHeight: 1.12, spacing: 0.4 })}
          {ornament(W / 2, 60, 34)}
          {T(address || '-', 12, 66, W - 24, { size: 4.7, color: '#555147', align: 'center', single: true })}
          {T([phone, email].filter(Boolean).join('  ·  ') || '-', 12, 74, W - 24, { size: 4.7, color: '#555147', align: 'center', single: true })}
          <div style={{ position: 'absolute', left: 17, top: 94, width: W - 34, height: 30, border: `0.45px solid ${rgba(accent, 0.6)}`, boxSizing: 'border-box' }} />
          {T(statement, 22, 99, W - 44, { size: 4.9, italic: true, color: '#4B463D', align: 'center', lines: 3, lineHeight: 1.35 })}
          {showEmergency && emergencyText ? (
            <>
              {T('EMERGENCY CONTACT', 18, 130, W - 36, { size: 3.9, weight: 700, color: mixHex(accent, '#000000', 0.22), align: 'center', single: true, spacing: 0.8 })}
              {T(emergencyText, 18, 135.5, W - 36, { size: 4.9, color: '#38352F', align: 'center', lines: 2, lineHeight: 1.2 })}
            </>
          ) : null}
          {showQr ? (
            <>
              <div style={{ position: 'absolute', left: 17, top: 168, width: 38, height: 38, background: '#FFFFFF', border: `0.75px solid ${primary}`, boxSizing: 'border-box' }} />
              <div style={{ position: 'absolute', left: 19.4, top: 170.4, width: 33.2, height: 33.2, border: `0.35px solid ${rgba(accent, 0.7)}`, boxSizing: 'border-box' }} />
              <QrTile x={21} y={172} size={30} radius={0.5} pad={2} />
              {T('SCAN TO VERIFY', 15, 209.5, 42, { size: 3.9, weight: 700, color: primary, align: 'center', single: true, spacing: 0.5 })}
              {T('Scan the code to confirm student identity and card status online.', 14, 215.5, 44, { size: 3.9, color: '#777064', align: 'center', lines: 4, lineHeight: 1.3 })}
            </>
          ) : null}
          {[
            ['CARD NO.', cardNumber],
            ['ISSUED', issueDate],
            ['EXPIRES', expiryDate],
            ['ACADEMIC YEAR', academicYear],
          ].map(([label, value], index) => {
            const fy = 166 + index * 10.5;
            return (
              <React.Fragment key={label}>
                {T(label, 72, fy, 38, { size: 3.7, weight: 700, color: mixHex(accent, '#000000', 0.22), single: true, spacing: 0.5 })}
                {T(value, 106, fy - 0.6, W - 120, { size: 5, weight: 700, color: '#2B2924', single: true })}
                {index < 3 ? <div style={{ position: 'absolute', left: 72, top: fy + 8.4, width: W - 86, borderTop: `0.35px solid ${rgba(accent, 0.55)}` }} /> : null}
              </React.Fragment>
            );
          })}
          <Signature x={72} y={207} w={34} lineW={44} lineColor="#9B8F79" labelColor="#6E675A" />
          <Stamp x={116} y={198} size={20} />
          <Barcode x={72} y={231} w={W - 86} h={4.2} color="#2D2B26" />
        </>
      );
    } else {
      content = (
        <>
          {frame}
          {crest(16, 13, 22)}
          {T(schoolName, 43, 13, 102, { size: 7.4, weight: 700, color: mixHex(primary, '#000000', 0.1), lines: 2, lineHeight: 1.12, spacing: 0.4 })}
          {showMotto && motto ? T(motto, 43, 31.5, 102, { size: 4.8, italic: true, color: mixHex(accent, '#000000', 0.22), single: true }) : null}
          {T(address || '-', 43, 38, 102, { size: 4.4, color: '#555147', single: true })}
          {T([phone, email].filter(Boolean).join('  ·  ') || '-', 43, 45, 102, { size: 4.4, color: '#555147', single: true })}
          <div style={{ position: 'absolute', left: 16, top: 59, width: 124, height: 31, border: `0.45px solid ${rgba(accent, 0.6)}`, boxSizing: 'border-box' }} />
          {T(statement, 21, 63.5, 114, { size: 4.8, italic: true, color: '#4B463D', align: 'center', lines: 3, lineHeight: 1.35 })}
          {showEmergency && emergencyText ? (
            <>
              {T('EMERGENCY CONTACT', 16, 95, 124, { size: 3.7, weight: 700, color: mixHex(accent, '#000000', 0.22), single: true, spacing: 0.7 })}
              {T(emergencyText, 16, 100, 124, { size: 4.8, color: '#38352F', lines: 2, lineHeight: 1.2 })}
            </>
          ) : null}
          {showQr ? (
            <>
              <div style={{ position: 'absolute', left: 16, top: 112, width: 34, height: 34, background: '#FFFFFF', border: `0.7px solid ${primary}`, boxSizing: 'border-box' }} />
              <QrTile x={19} y={115} size={28} radius={0.5} pad={2} />
              {T('VERIFICATION', 55, 113, 82, { size: 3.9, weight: 700, color: primary, single: true, spacing: 0.6 })}
              {T('Scan the QR code to verify this card online. The page shows only the student name, ID, class and card status.', 55, 119, 82, { size: 4.4, color: '#5D574D', lines: 5, lineHeight: 1.35 })}
            </>
          ) : null}
          {[
            ['CARD NO.', cardNumber],
            ['ISSUED', issueDate],
            ['EXPIRES', expiryDate],
            ['ACADEMIC YEAR', academicYear],
          ].map(([label, value], index) => {
            const fy = 15 + index * 12.5;
            return (
              <React.Fragment key={label}>
                {T(label, 150, fy, W - 165, { size: 3.7, weight: 700, color: mixHex(accent, '#000000', 0.22), single: true, spacing: 0.5 })}
                {T(value, 150, fy + 4.8, W - 165, { size: 5.3, weight: 700, color: '#2B2924', single: true })}
                {index < 3 ? <div style={{ position: 'absolute', left: 150, top: fy + 10.7, width: W - 165, borderTop: `0.35px solid ${rgba(accent, 0.55)}` }} /> : null}
              </React.Fragment>
            );
          })}
          <Signature x={150} y={82} w={36} lineW={44} lineColor="#9B8F79" labelColor="#6E675A" />
          <Stamp x={198} y={76} size={21} />
          <Barcode x={150} y={124} w={W - 165} h={5} color="#2D2B26" />
        </>
      );
    }
  } else {
    if (!landscape && side === 'front') {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: 70, background: primary, clipPath: 'polygon(0 0, 100% 0, 100% 46px, 0 64px)' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: 72, background: accent, clipPath: 'polygon(0 64px, 100% 46px, 100% 50px, 0 68px)' }} />
          <div style={{ position: 'absolute', right: -22, top: -22, width: 72, height: 72, borderRadius: 99, background: 'rgba(255,255,255,0.16)' }} />
          <Logo x={10} y={10} size={24} bg="#FFFFFF" radius={6} pad={2.8} />
          {T(schoolName, 41, 9.5, W - 51, { size: 7.5, weight: 700, color: onPrimary, lines: 2, lineHeight: 1.12 })}
          {showMotto && motto ? T(motto, 41, 34.5, W - 51, { size: 4.8, italic: true, color: rgba(onPrimary, 0.78), single: true }) : null}
          <div style={{ position: 'absolute', left: 15, top: 81, width: 46, height: 56, borderRadius: 9, background: rgba(accent, 0.35) }} />
          <div style={{ position: 'absolute', left: 10, top: 76, width: 50, height: 60, borderRadius: 10, background: '#FFFFFF' }} />
          <Photo x={12} y={78} w={46} h={56} radius={8} border={`1.4px solid ${accent}`} />
          {T(student.fullName, 66, 75, W - 76, { size: 8.4, weight: 800, lines: 3, lineHeight: 1.14, color: '#1D231F' })}
          <div style={{ position: 'absolute', left: 66, top: 107, width: Math.min(W - 76, 64), height: 13, borderRadius: 6.5, background: primary }} />
          {T(`ID  ${student.studentNumber}`, 66, 110.6, Math.min(W - 76, 64), { size: 5.3, weight: 700, color: onPrimary, align: 'center', single: true })}
          {gender ? T(gender.toUpperCase(), 133, 111.5, 18, { size: 4.3, weight: 700, color: '#8A918B', single: true }) : null}
          {[
            ['CLASS / PROGRAMME', classProgramme],
            ['ACADEMIC YEAR', academicYear],
          ].map(([label, value], index) => {
            const tx = 10 + index * 68.5;
            return (
              <React.Fragment key={label}>
                <div style={{ position: 'absolute', left: tx, top: 143, width: 64.5, height: 25, borderRadius: 6, background: index === 0 ? rgba(primary, 0.1) : rgba(accent, 0.16) }} />
                {T(label, tx + 6, 147.4, 53, { size: 3.8, weight: 700, color: index === 0 ? mixHex(primary, '#000000', 0.06) : mixHex(accent, '#000000', 0.35), single: true, spacing: 0.5 })}
                {T(value, tx + 6, 153.8, 53, { size: 5.2, weight: 700, color: '#25302A', single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={10} y={180} w={35} lineW={43} />
          <Stamp x={56} y={175} size={22} />
          <Barcode x={10} y={224} w={94} h={5} />
          {showBarcode ? T(cardNumber, 10, 230.5, 94, { size: 4.1, mono: true, color: '#6D746E', single: true }) : null}
          {showQr ? (
            <>
              <QrTile x={W - 48} y={178} size={38} radius={7} pad={2.5} border={primary} borderWidth={0.8} />
              {cornerBrackets(W - 48, 178, 38)}
              {T('VERIFY', W - 51, 218, 41, { size: 3.8, weight: 700, color: primary, align: 'center', single: true, spacing: 0.6 })}
            </>
          ) : null}
        </>
      );
    } else if (landscape && side === 'front') {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          {slantPanel}
          <Logo x={11} y={11} size={23} bg="#FFFFFF" radius={6} pad={2.7} />
          {T(schoolName, 7, 41, 54, { size: 5.9, weight: 700, color: onPrimary, align: 'center', lines: 4, lineHeight: 1.18 })}
          {showMotto && motto ? T(motto, 7, 86, 54, { size: 4.5, italic: true, color: rgba(onPrimary, 0.78), align: 'center', lines: 4, lineHeight: 1.2 }) : null}
          {showQr ? <QrTile x={17} y={116} size={35} radius={5} pad={2.5} border="#FFFFFF" borderWidth={0.9} /> : null}
          <div style={{ position: 'absolute', left: 99, top: 15, width: 46, height: 55, borderRadius: 9, background: rgba(accent, 0.35) }} />
          <div style={{ position: 'absolute', left: 94, top: 10, width: 50, height: 59, borderRadius: 10, background: '#FFFFFF' }} />
          <Photo x={96} y={12} w={46} h={55} radius={8} border={`1.3px solid ${accent}`} />
          {T(student.fullName, 148, 10, W - 158, { size: 8.2, weight: 800, lines: 2, lineHeight: 1.14, color: '#1D231F' })}
          <div style={{ position: 'absolute', left: 148, top: 39, width: Math.min(W - 158, 62), height: 12, borderRadius: 6, background: primary }} />
          {T(`ID  ${student.studentNumber}`, 148, 42.1, Math.min(W - 158, 62), { size: 5, weight: 700, color: onPrimary, align: 'center', single: true })}
          {T('CLASS / PROGRAMME', 148, 55.5, W - 158, { size: 3.6, weight: 700, color: '#858C86', single: true })}
          {T(classProgramme, 148, 60.2, W - 158, { size: 5.6, weight: 700, color: '#28312B', single: true })}
          {T('ACADEMIC YEAR', 148, 69.5, W - 158, { size: 3.6, weight: 700, color: '#858C86', single: true })}
          {T(academicYear, 148, 74.2, W - 158, { size: 5.6, weight: 700, color: '#28312B', single: true })}
          <Signature x={96} y={98} w={34} lineW={44} />
          <Stamp x={143} y={94} size={22} />
          <Barcode x={96} y={139} w={104} h={4.8} />
          {showBarcode ? T(cardNumber, 96, 145, 104, { size: 3.9, mono: true, color: '#6D746E', single: true }) : null}
        </>
      );
    } else if (!landscape && side === 'back') {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: 37, background: primary, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', right: -18, top: -20, width: 70, height: 70, borderRadius: 99, background: '#FFFFFF', opacity: 0.16 }} />
          </div>
          <div style={{ position: 'absolute', left: 0, top: 37, width: W, height: 2.2, background: accent }} />
          <Logo x={9} y={8.5} size={19} bg="#FFFFFF" radius={5} pad={2.1} />
          {T(schoolName, 32, 8.5, W - 41, { size: 7.2, weight: 700, color: onPrimary, lines: 2, lineHeight: 1.1 })}
          {showMotto && motto ? T(motto, 32, 24, W - 41, { size: 4.6, italic: true, color: rgba(onPrimary, 0.78), single: true }) : null}
          {T('CONTACT', 10, 46, W - 20, { size: 4.1, weight: 700, color: mixHex(accent, '#000000', 0.1), single: true, spacing: 0.9 })}
          {T(address || '-', 10, 53, W - 20, { size: 5.1, color: '#323933', lines: 2, lineHeight: 1.25 })}
          {T([phone, email].filter(Boolean).join('  ·  ') || '-', 10, 67, W - 20, { size: 5.1, color: '#323933', single: true })}
          {T(statement, 10, 80, W - 20, { size: 5.1, color: '#4A514B', lines: 3, lineHeight: 1.4 })}
          {showEmergency && emergencyText ? (
            <>
              <div style={{ position: 'absolute', left: 10, top: 105, width: W - 20, height: 23, borderRadius: 6, background: rgba(accent, 0.15) }} />
              <div style={{ position: 'absolute', left: 10, top: 105, width: 2.4, height: 23, background: accent }} />
              {T('EMERGENCY CONTACT', 17, 109, W - 34, { size: 3.9, weight: 700, color: mixHex(accent, '#000000', 0.35), single: true, spacing: 0.7 })}
              {T(emergencyText, 17, 115, W - 34, { size: 5, weight: 700, color: '#34302A', single: true })}
            </>
          ) : null}
          {[
            ['CARD NO.', cardNumber],
            ['ISSUED', issueDate],
            ['EXPIRES', expiryDate],
            ['ACADEMIC YEAR', academicYear],
          ].map(([label, value], index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const tx = 10 + col * 68.5;
            const ty = 134 + row * 25.5;
            return (
              <React.Fragment key={label}>
                <div style={{ position: 'absolute', left: tx, top: ty, width: 64.5, height: 22, borderRadius: 5, background: '#FFFFFF', border: `0.6px solid ${rgba(primary, 0.62)}`, boxSizing: 'border-box' }} />
                <div style={{ position: 'absolute', left: tx + 6, top: ty, width: 10, height: 1.8, background: accent }} />
                {T(label, tx + 6, ty + 4.4, 53, { size: 3.7, weight: 700, color: '#7A827C', single: true, spacing: 0.5 })}
                {T(value, tx + 6, ty + 10.3, 53, { size: 5.1, weight: 700, color: '#242C27', single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={10} y={194} w={35} lineW={43} />
          <Stamp x={55} y={189} size={22} />
          <Barcode x={10} y={226} w={94} h={5} />
          {showBarcode ? T(cardNumber, 10, 232.5, 94, { size: 4.1, mono: true, color: '#6D746E', single: true }) : null}
          {showQr ? (
            <>
              <QrTile x={W - 49} y={191} size={39} radius={7} pad={2.5} border={primary} borderWidth={0.8} />
              {cornerBrackets(W - 49, 191, 39)}
            </>
          ) : null}
        </>
      );
    } else {
      content = (
        <>
          <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }} />
          {slantPanel}
          <Logo x={11} y={11} size={23} bg="#FFFFFF" radius={6} pad={2.7} />
          {T(schoolName, 7, 41, 54, { size: 5.8, weight: 700, color: onPrimary, align: 'center', lines: 4, lineHeight: 1.18 })}
          {showMotto && motto ? T(motto, 7, 85, 54, { size: 4.5, italic: true, color: rgba(onPrimary, 0.78), align: 'center', lines: 4, lineHeight: 1.2 }) : null}
          {showQr ? <QrTile x={17} y={116} size={35} radius={5} pad={2.5} border="#FFFFFF" borderWidth={0.9} /> : null}
          {T('CONTACT', 88, 11, 98, { size: 4, weight: 700, color: mixHex(accent, '#000000', 0.1), single: true, spacing: 0.8 })}
          {T(address || '-', 88, 17, 98, { size: 4.8, color: '#323933', lines: 2, lineHeight: 1.25 })}
          {T([phone, email].filter(Boolean).join('  ·  ') || '-', 88, 29, 98, { size: 4.8, color: '#323933', single: true })}
          {T(statement, 88, 40, 98, { size: 4.8, color: '#4A514B', lines: 3, lineHeight: 1.35 })}
          {showEmergency && emergencyText ? (
            <>
              <div style={{ position: 'absolute', left: 88, top: 62, width: 98, height: 20, borderRadius: 5, background: rgba(accent, 0.15) }} />
              <div style={{ position: 'absolute', left: 88, top: 62, width: 2, height: 20, background: accent }} />
              {T('EMERGENCY CONTACT', 93, 65.5, 90, { size: 3.7, weight: 700, color: mixHex(accent, '#000000', 0.35), single: true })}
              {T(emergencyText, 93, 70.5, 90, { size: 4.7, weight: 700, color: '#34302A', single: true })}
            </>
          ) : null}
          {[
            ['CARD NO.', cardNumber],
            ['ISSUED', issueDate],
            ['EXPIRES', expiryDate],
            ['ACADEMIC YEAR', academicYear],
          ].map(([label, value], index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const tx = 88 + col * 51;
            const ty = (showEmergency && emergencyText ? 86 : 68) + row * 21.5;
            return (
              <React.Fragment key={label}>
                <div style={{ position: 'absolute', left: tx, top: ty, width: 47, height: 19, borderRadius: 4.5, background: '#FFFFFF', border: `0.6px solid ${rgba(primary, 0.62)}`, boxSizing: 'border-box' }} />
                <div style={{ position: 'absolute', left: tx + 5, top: ty, width: 8, height: 1.6, background: accent }} />
                {T(label, tx + 5, ty + 3.3, 38, { size: 3.4, weight: 700, color: '#7A827C', single: true })}
                {T(value, tx + 5, ty + 8.6, 38, { size: 4.6, weight: 700, color: '#242C27', single: true })}
              </React.Fragment>
            );
          })}
          <Signature x={88} y={110} w={34} lineW={43} />
          <Stamp x={134} y={106} size={22} />
          <Barcode x={88} y={140} w={98} h={4.5} />
        </>
      );
    }
  }

  return (
    <div style={{ width: W * SCALE, height: H * SCALE, flexShrink: 0, filter: 'drop-shadow(0 8px 16px rgba(23, 32, 26, 0.18))' }}>
      <div
        style={{
          width: W,
          height: H,
          position: 'relative',
          overflow: 'hidden',
          borderRadius: 8.5,
          background: '#FFFFFF',
          color: '#222722',
          transform: `scale(${SCALE})`,
          transformOrigin: 'top left',
        }}
      >
        {content}
        <div style={{ position: 'absolute', inset: 0, borderRadius: 8.5, border: `0.75px solid ${layout === 'HERITAGE' ? rgba(accent, 0.35) : rgba(primary, 0.45)}`, pointerEvents: 'none' }} />
      </div>
    </div>
  );
}

export function IdLayoutThumb({
  layout,
  primary,
  accent,
  landscape = false,
  fontFamily = 'MODERN',
}: {
  layout: string;
  primary: string;
  accent: string;
  landscape?: boolean;
  fontFamily?: string;
}) {
  const font = idFontCss(fontFamily);
  const W = landscape ? 96 : 58;
  const H = landscape ? 60 : 82;
  const key = String(layout || 'CREST').toUpperCase();
  const line = (color: string, top: number, left: number, width: number, height = 3, radius = 1) => (
    <div style={{ position: 'absolute', top, left, width, height, borderRadius: radius, background: color }} />
  );
  return (
    <div style={{ width: W, height: H, position: 'relative', borderRadius: 5, overflow: 'hidden', background: key === 'HERITAGE' ? '#FBF7EE' : '#FFFFFF', boxShadow: '0 2px 6px rgba(20,28,23,0.14)', fontFamily: font, flexShrink: 0 }}>
      {key === 'CREST' && (
        <>
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H * 0.22, background: primary }} />
          <div style={{ position: 'absolute', left: 0, top: H * 0.22, width: W, height: 2, background: accent }} />
          <div style={{ position: 'absolute', left: 5, top: 4, width: 9, height: 9, borderRadius: 2, background: '#FFFFFF' }} />
          {line(primary, 6, landscape ? 18 : 16, landscape ? 34 : 24, 3)}
          {line('#FFFFFF', 32, W * 0.34, W * 0.32, 14, 2)}
          <div style={{ position: 'absolute', left: W * 0.34, top: 32, width: W * 0.32, height: 14, background: rgba(primary, 0.22), borderRadius: 2 }} />
          {line(accent, 51, W * 0.2, W * 0.6, 2)}
          <div style={{ position: 'absolute', left: 6, top: 57, width: W - 12, height: 13, borderRadius: 2, background: '#F2F5F2' }} />
          {line(accent, H - 8, W - 17, 11, 11, 2)}
        </>
      )}
      {key === 'LUMEN' && (
        <>
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H * 0.38, background: primary, borderRadius: landscape ? '0 0 0 0' : '0 0 18px 18px' }} />
          <div style={{ position: 'absolute', left: 0, top: H * 0.34, width: W * 0.45, height: 7, background: accent, borderRadius: 9, opacity: 0.9 }} />
          <div style={{ position: 'absolute', left: 5, top: 5, width: 9, height: 9, borderRadius: 3, background: '#FFFFFF' }} />
          {line('#FFFFFF', 7, 17, landscape ? 36 : 28, 3)}
          <div style={{ position: 'absolute', left: W * 0.36, top: 22, width: W * 0.28, height: 18, borderRadius: 5, background: '#FFFFFF', boxShadow: `0 0 0 1px ${rgba(primary, 0.25)}` }} />
          {line(primary, 43, W * 0.25, W * 0.5, 2)}
          <div style={{ position: 'absolute', left: W * 0.23, top: 49, width: W * 0.54, height: 7, borderRadius: 5, background: primary }} />
          <div style={{ position: 'absolute', left: W - 20, top: H - 22, width: 14, height: 14, borderRadius: 4, background: accent }} />
        </>
      )}
      {key === 'HERITAGE' && (
        <>
          <div style={{ position: 'absolute', inset: 3, border: `1px solid ${primary}`, borderRadius: 4 }} />
          <div style={{ position: 'absolute', inset: 5.5, border: `0.5px solid ${rgba(accent, 0.7)}`, borderRadius: 3 }} />
          <div style={{ position: 'absolute', left: W / 2 - 5, top: 9, width: 10, height: 10, borderRadius: 99, border: `1px solid ${primary}`, background: '#FFFFFF' }} />
          {line(mixHex(primary, '#000000', 0.1), 23, W * 0.2, W * 0.6, 3)}
          <div style={{ position: 'absolute', left: W * 0.35, top: 31, width: W * 0.3, height: 17, boxSizing: 'border-box', border: `1px solid ${primary}`, background: '#FFFFFF' }} />
          {line(accent, 52, W * 0.32, W * 0.36, 1)}
          {line('#8B7E68', 58, W * 0.28, W * 0.44, 2)}
          {line('#B9AE9B', 64, W * 0.22, W * 0.56, 2)}
        </>
      )}
      {key === 'PULSE' && (
        <>
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H * 0.36, background: primary, clipPath: landscape ? 'polygon(0 0, 52% 0, 44% 100%, 0 100%)' : 'polygon(0 0, 100% 0, 100% 58%, 0 88%)' }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H * 0.4, background: accent, clipPath: landscape ? 'polygon(52% 0, 57% 0, 49% 100%, 44% 100%)' : 'polygon(0 88%, 100% 58%, 100% 68%, 0 97%)' }} />
          <div style={{ position: 'absolute', left: 5, top: 5, width: 9, height: 9, borderRadius: 2, background: '#FFFFFF' }} />
          <div style={{ position: 'absolute', left: W * 0.18, top: H * 0.36, width: W * 0.26, height: 17, borderRadius: 4, background: '#FFFFFF', boxShadow: `0 0 0 1.5px ${accent}` }} />
          {line(primary, 47, W * 0.52, W * 0.36, 3)}
          <div style={{ position: 'absolute', left: W * 0.52, top: 54, width: W * 0.3, height: 6, borderRadius: 3, background: primary }} />
          {line(rgba(primary, 0.2), 66, 7, W * 0.34, 9, 2)}
          {line(rgba(accent, 0.35), 66, W * 0.54 - 7, W * 0.34, 9, 2)}
        </>
      )}
    </div>
  );
}
