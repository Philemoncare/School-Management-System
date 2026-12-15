'use client';

import React from 'react';

const DEFAULT_PRIMARY = '#1F4D3A';
const DEFAULT_ACCENT = '#C97B4A';

function safeHex(value: any, fallback: string) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : fallback;
}

function mix(hex: string, target: string, amount: number) {
  const parse = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  const a = parse(safeHex(hex, DEFAULT_PRIMARY));
  const b = parse(safeHex(target, '#FFFFFF'));
  const out = a.map((v, i) => Math.round(v + (b[i] - v) * amount));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function alpha(hex: string, opacity: number) {
  const value = safeHex(hex, DEFAULT_PRIMARY).slice(1);
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

function contrastText(hex: string) {
  const value = safeHex(hex, DEFAULT_PRIMARY).slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16));
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#1B201C' : '#FFFFFF';
}

function normalizeLayout(layout: any) {
  const value = String(layout || 'EDITORIAL').toUpperCase();
  if (value === 'CLASSIC' || value === 'HERITAGE') return 'HERITAGE';
  if (value === 'MODERN' || value === 'MINIMAL') return value;
  return 'EDITORIAL';
}

function fontStack(family: any) {
  const value = String(family || 'MODERN').toUpperCase();
  if (value === 'CLASSIC' || value === 'SERIF' || value === 'HERITAGE') return "Georgia, 'Times New Roman', serif";
  if (value === 'TECH' || value === 'MONO') return "'Courier New', ui-monospace, monospace";
  return "'Helvetica Neue', Arial, Helvetica, sans-serif";
}

function fmtDate(value: any) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtScore(value: any) {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(1) : String(value);
}

function initials(text: string) {
  return String(text || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'S';
}

function titleCase(value: any) {
  return String(value || '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function gradeLevel(score: number | null, grade: string) {
  if (score !== null) {
    if (score >= 75) return 'high';
    if (score >= 50) return 'mid';
    return 'low';
  }
  const g = grade.trim().toUpperCase();
  if (['A', 'B', 'A1', 'B2', 'B3'].includes(g)) return 'high';
  if (['C', 'D', 'C4', 'C5', 'C6', 'D7'].includes(g)) return 'mid';
  return g ? 'low' : 'none';
}

export interface ReportCardLike {
  school?: any;
  template?: any;
  student?: any;
  subjectSnapshots?: any[];
  gradingKey?: any[];
  [key: string]: any;
}

export function ReportCardPreview({
  data,
  className = '',
  style,
}: {
  data: ReportCardLike;
  className?: string;
  style?: React.CSSProperties;
}) {
  const template = data.template || {};
  const school = data.school || {};
  const student = data.student || {};
  const subjects: any[] = Array.isArray(data.subjectSnapshots) ? data.subjectSnapshots : [];
  const gradingKey: any[] = Array.isArray(data.gradingKey) ? data.gradingKey : [];

  const layout = normalizeLayout(template.layout);
  const font = fontStack(template.fontFamily);
  const displayFont = font;
  const primary = safeHex(template.primaryColor, DEFAULT_PRIMARY);
  const accent = safeHex(template.accentColor, DEFAULT_ACCENT);
  const onPrimary = contrastText(primary);
  const ink = '#1F2621';
  const muted = '#737A73';
  const hairline = '#E5E1D8';
  const paper = '#FBF9F4';

  const showLogo = template.showLogo !== false;
  const showMotto = template.showMotto !== false;
  const showPhoto = template.showStudentPhoto !== false;
  const showAttendance = template.showAttendance !== false;
  const showPosition = template.showPosition !== false;
  const showPromotion = template.showPromotionStatus !== false;
  const showClassRemark = template.showClassTeacherRemark !== false;
  const showHeadRemark = template.showHeadTeacherRemark !== false;
  const showSubjectRemarks = template.showSubjectRemarks !== false;
  const showGradingKey = template.showGradingKey !== false;
  const showSignatures = template.showSignatures !== false;
  const showStamp = template.showStamp !== false;

  const fullName =
    [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ') ||
    student.fullName ||
    'Student';
  const studentId = student.studentNumber || student.studentId || '—';
  const classLabel = [data.className || data.class?.name, data.sectionName].filter(Boolean).join('  ·  ') || '—';
  const yearName = data.academicYear?.name || '—';
  const termName = data.term?.name || 'End of Term';
  const contactLine = [school.address, school.phone, school.email].filter(Boolean).join('  ·  ');
  const issued = fmtDate(data.issueDate) || fmtDate(new Date().toISOString());
  const footerText = template.footerNote || `Issued on ${issued} by ${school.name || 'the school'}.`;
  const classTeacherName = data.classTeacherName || '';
  const headTeacherName = data.headTeacherName || school.principalName || 'Head Teacher';
  const motto = school.motto || '';

  const subjectAverage = subjects.length
    ? subjects.reduce((sum, row) => sum + Number(row.totalScore ?? row.score ?? 0), 0) / subjects.length
    : null;
  const average = data.averagePercentage != null ? Number(data.averagePercentage) : subjectAverage;
  const overallScore = data.overallScore != null ? Number(data.overallScore) : subjects.reduce((sum, row) => sum + Number(row.totalScore ?? row.score ?? 0), 0);
  const gpa = data.gpa != null ? Number(data.gpa) : null;
  const rank = data.rank;
  const totalStudents = data.totalStudents;
  const attendanceDays = data.attendanceDays;
  const totalTeachingDays = data.totalTeachingDays;
  const promotionStatus = titleCase(data.promotionStatus || '—');

  const sortedBands = [...gradingKey].sort((a, b) => Number(b.minimumPercentage) - Number(a.minimumPercentage));
  const overallGrade =
    sortedBands.find((band) => average != null && average >= Number(band.minimumPercentage))?.grade ||
    (average == null ? '—' : average >= 80 ? 'A' : average >= 70 ? 'B' : average >= 60 ? 'C' : average >= 50 ? 'D' : 'F');

  const scoreCell = (row: any, key: string) => fmtScore(row[key]);
  const rowTotal = (row: any) => Number(row.totalScore ?? row.score ?? NaN);
  const levelColor = (level: string) => (level === 'high' ? primary : level === 'mid' ? mix(accent, '#000000', 0.08) : level === 'low' ? '#A23B2A' : muted);

  const photoBox = (width: number, height: number, opts: { rounded?: number; border?: string; bg?: string; frame?: 'accent' | 'double' | 'modern' | 'plain' } = {}) => {
    const image = showPhoto && student.photoUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={student.photoUrl} alt={`${fullName} photograph`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
    ) : (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: primary, fontWeight: 700, fontSize: Math.max(10, width * 0.24), background: alpha(primary, 0.08) }}>
        {initials(fullName)}
      </div>
    );
    if (opts.frame === 'double') {
      return (
        <div style={{ padding: 3, background: '#fff', border: `1px solid ${primary}`, flexShrink: 0 }}>
          <div style={{ padding: 2, border: `0.5px solid ${alpha(accent, 0.6)}` }}>
            <div style={{ width, height, overflow: 'hidden', background: alpha(primary, 0.06) }}>{image}</div>
          </div>
        </div>
      );
    }
    if (opts.frame === 'modern') {
      return (
        <div style={{ padding: 3, background: '#fff', borderRadius: 16, boxShadow: `0 4px 12px ${alpha(primary, 0.16)}`, flexShrink: 0 }}>
          <div style={{ width, height, overflow: 'hidden', borderRadius: 12, border: `1px solid ${alpha(primary, 0.25)}` }}>{image}</div>
        </div>
      );
    }
    if (opts.frame === 'accent') {
      return (
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <div style={{ position: 'absolute', right: -7, bottom: -7, width, height, background: accent }} />
          <div style={{ position: 'relative', padding: 3, background: '#fff', border: `1px solid ${hairline}`, width: width + 8, height: height + 8, boxSizing: 'border-box' }}>
            <div style={{ width, height, overflow: 'hidden', display: 'flex' }}>{image}</div>
          </div>
        </div>
      );
    }
    return (
      <div style={{ width, height, overflow: 'hidden', borderRadius: opts.rounded ?? 4, border: opts.border ?? `1px solid ${hairline}`, background: opts.bg ?? alpha(primary, 0.06), flexShrink: 0 }}>
        {image}
      </div>
    );
  };

  const subjectTable = (variant: 'editorial' | 'heritage' | 'modern' | 'minimal') => {
    const compact = showSubjectRemarks;
    const widths = compact
      ? { subject: '25%', classEx: '8.5%', assign: '8.5%', ca: '8.5%', exam: '8.5%', total: '9%', grade: '8.5%', remark: '23.5%' }
      : { subject: '34%', classEx: '11%', assign: '11%', ca: '11%', exam: '11%', total: '11%', grade: '11%' };
    const headerBg = variant === 'heritage' || variant === 'modern' ? primary : variant === 'editorial' ? '#F7F3EA' : 'transparent';
    const headerColor = variant === 'heritage' || variant === 'modern' ? onPrimary : '#4D534D';
    const headStyle: React.CSSProperties = {
      background: headerBg,
      color: headerColor,
      fontWeight: 700,
      fontSize: 8.5,
      letterSpacing: variant === 'minimal' ? '0.08em' : '0.04em',
      textTransform: 'uppercase',
      padding: variant === 'modern' ? '9px 8px' : '8px 7px',
      textAlign: 'left',
      borderBottom: variant === 'minimal' ? `1.5px solid ${ink}` : 'none',
      borderRadius: variant === 'modern' ? 6 : 0,
    };
    const numHead: React.CSSProperties = { ...headStyle, textAlign: 'center', borderRadius: 0 };
    const cellStyle: React.CSSProperties = {
      padding: variant === 'minimal' ? '8px 7px' : '7px 7px',
      borderBottom: variant === 'minimal' ? `1px solid ${hairline}` : `1px solid ${variant === 'modern' ? alpha(primary, 0.1) : hairline}`,
      verticalAlign: 'top',
      fontSize: 9.4,
      color: ink,
      lineHeight: 1.35,
    };
    return (
      <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed', fontFamily: font }}>
        <colgroup>
          <col style={{ width: widths.subject }} />
          <col style={{ width: widths.classEx }} />
          <col style={{ width: widths.assign }} />
          <col style={{ width: widths.ca }} />
          <col style={{ width: widths.exam }} />
          <col style={{ width: widths.total }} />
          <col style={{ width: widths.grade }} />
          {compact && <col style={{ width: widths.remark }} />}
        </colgroup>
        <thead>
          <tr>
            <th style={{ ...headStyle, paddingLeft: 10 }}>Subject</th>
            <th style={numHead}>Class Ex.</th>
            <th style={numHead}>Assign.</th>
            <th style={numHead}>C.A.</th>
            <th style={numHead}>Exam</th>
            <th style={{ ...numHead, fontWeight: 800 }}>Total</th>
            <th style={{ ...numHead, borderTopRightRadius: variant === 'modern' ? 6 : 0, borderBottomRightRadius: compact ? 0 : variant === 'modern' ? 6 : 0 }}>Grade</th>
            {compact && <th style={{ ...headStyle, paddingLeft: 9, borderTopRightRadius: variant === 'modern' ? 6 : 0, borderBottomRightRadius: variant === 'modern' ? 6 : 0 }}>Remark</th>}
          </tr>
        </thead>
        <tbody>
          {subjects.length === 0 ? (
            <tr>
              <td colSpan={compact ? 8 : 7} style={{ ...cellStyle, textAlign: 'center', fontStyle: 'italic', color: muted, padding: '18px 10px' }}>
                No published subject results available for this period.
              </td>
            </tr>
          ) : (
            subjects.map((row, index) => {
              const total = rowTotal(row);
              const level = gradeLevel(Number.isFinite(total) ? total : null, String(row.grade || ''));
              const color = levelColor(level);
              const subjectName = row.subject?.name || row.subjectName || 'Subject';
              const remark = row.teacherComment || row.remark || '';
              const zebra = index % 2 === 1;
              const rowBg = variant === 'editorial' ? (zebra ? '#FAF7F0' : '#FFFFFF') : variant === 'heritage' ? (zebra ? alpha(primary, 0.035) : '#FFFFFF') : variant === 'modern' ? (zebra ? alpha(primary, 0.035) : '#FFFFFF') : '#FFFFFF';
              return (
                <tr key={row.subjectId || subjectName || index} style={{ background: rowBg }}>
                  <td style={{ ...cellStyle, fontWeight: 700, paddingLeft: 10 }}>{subjectName}</td>
                  <td style={{ ...cellStyle, textAlign: 'center' }}>{scoreCell(row, 'classExerciseScore')}</td>
                  <td style={{ ...cellStyle, textAlign: 'center' }}>{scoreCell(row, 'assignmentScore')}</td>
                  <td style={{ ...cellStyle, textAlign: 'center' }}>{scoreCell(row, 'continuousScore')}</td>
                  <td style={{ ...cellStyle, textAlign: 'center' }}>{scoreCell(row, 'examScore')}</td>
                  <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700 }}>{scoreCell(row, 'totalScore') !== '—' ? scoreCell(row, 'totalScore') : scoreCell(row, 'score')}</td>
                  <td style={{ ...cellStyle, textAlign: 'center' }}>
                    {variant === 'minimal' ? (
                      <span style={{ fontWeight: 800, color }}>{row.grade || '—'}</span>
                    ) : (
                      <span
                        style={{
                          display: 'inline-block',
                          minWidth: 24,
                          padding: '2px 6px',
                          borderRadius: variant === 'modern' ? 999 : 4,
                          fontSize: 8.6,
                          fontWeight: 800,
                          color: variant === 'modern' && level === 'high' ? onPrimary : color,
                          background: variant === 'modern' && level === 'high' ? primary : level === 'none' ? 'transparent' : alpha(color, 0.12),
                        }}
                      >
                        {row.grade || '—'}
                      </span>
                    )}
                  </td>
                  {compact && (
                    <td style={{ ...cellStyle, color: '#5D645E', fontSize: 8.8, fontStyle: variant === 'heritage' ? 'italic' : 'normal', paddingLeft: 9 }}>
                      {remark || '—'}
                    </td>
                  )}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    );
  };

  const summaryItems: { label: string; value: string; sub?: string }[] = [
    { label: 'Total Marks', value: Number.isFinite(overallScore) ? overallScore.toFixed(1) : '—' },
    { label: 'Average Score', value: average != null ? `${average.toFixed(1)}%` : '—' },
    { label: 'Overall Grade', value: String(overallGrade || '—') },
  ];
  if (layout !== 'MINIMAL' || gpa != null) {
    if (gpa != null) summaryItems.push({ label: 'GPA', value: gpa.toFixed(2) });
  }
  if (showPosition) summaryItems.push({ label: 'Class Position', value: rank ? `${rank}${totalStudents ? ` of ${totalStudents}` : ''}` : '—' });
  if (showAttendance) {
    summaryItems.push({
      label: 'Attendance',
      value: attendanceDays != null ? `${attendanceDays}${totalTeachingDays ? ` / ${totalTeachingDays}` : ''}` : '—',
      sub: totalTeachingDays ? 'days present' : 'days',
    });
  }
  if (showPromotion) summaryItems.push({ label: 'Promotion Status', value: promotionStatus || '—' });

  const summaryGrid = (variant: 'editorial' | 'heritage' | 'modern' | 'minimal') => {
    if (variant === 'modern') {
      const tileColors = [primary, accent, '#2C6E63', '#7A5A3A', '#3D4E7A', '#6A4B7C'];
      return (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(summaryItems.length, 3)}, 1fr)`, gap: 8 }}>
          {summaryItems.map((item, i) => (
            <div key={item.label} style={{ background: i === 0 ? primary : i === 1 ? alpha(accent, 0.18) : alpha(primary, 0.07), color: i === 0 ? onPrimary : ink, borderRadius: 10, padding: '10px 12px', minHeight: 44 }}>
              <div style={{ fontSize: 7.4, fontWeight: 800, letterSpacing: '0.09em', textTransform: 'uppercase', opacity: i === 0 ? 0.78 : 0.62, color: i === 0 ? onPrimary : i === 1 ? mix(accent, '#000000', 0.3) : primary }}>{item.label}</div>
              <div style={{ fontSize: 14, fontWeight: 800, marginTop: 4, color: i === 0 ? onPrimary : i === 1 ? mix(accent, '#000000', 0.25) : ink }}>{item.value}</div>
              {item.sub && <div style={{ fontSize: 7.2, marginTop: 1, opacity: 0.7 }}>{item.sub}</div>}
            </div>
          ))}
        </div>
      );
    }
    if (variant === 'minimal') {
      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', borderTop: `1.5px solid ${ink}`, borderBottom: `1px solid ${hairline}`, padding: '12px 0', rowGap: 10 }}>
          {summaryItems.map((item) => (
            <div key={item.label} style={{ flex: '1 1 20%', minWidth: 92, paddingLeft: 12, borderLeft: `1px solid ${hairline}` }}>
              <div style={{ fontSize: 7.2, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: muted }}>{item.label}</div>
              <div style={{ fontSize: 16, fontWeight: 700, marginTop: 3, color: ink }}>{item.value}</div>
              {item.sub && <div style={{ fontSize: 7.2, color: muted }}>{item.sub}</div>}
            </div>
          ))}
        </div>
      );
    }
    if (variant === 'heritage') {
      return (
        <div style={{ border: `1px solid ${alpha(primary, 0.35)}`, background: paper, padding: 3 }}>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(summaryItems.length, 3)}, 1fr)`, border: `1px solid ${alpha(accent, 0.35)}` }}>
            {summaryItems.map((item, i) => (
              <div key={item.label} style={{ padding: '10px 12px', textAlign: 'center', borderRight: i === summaryItems.length - 1 ? 'none' : `1px solid ${hairline}`, borderBottom: i < summaryItems.length - (summaryItems.length % 3 || 3) ? `1px solid ${hairline}` : 'none' }}>
                <div style={{ fontSize: 7.1, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: mix(accent, '#000000', 0.25) }}>{item.label}</div>
                <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 3, color: primary }}>{item.value}</div>
                {item.sub && <div style={{ fontSize: 7, color: muted }}>{item.sub}</div>}
              </div>
            ))}
          </div>
        </div>
      );
    }
    return (
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(summaryItems.length, 3)}, 1fr)`, borderTop: `1px solid ${ink}`, borderLeft: `1px solid ${hairline}` }}>
        {summaryItems.map((item) => (
          <div key={item.label} style={{ padding: '11px 12px', borderRight: `1px solid ${hairline}`, borderBottom: `1px solid ${hairline}`, background: '#FFFFFF' }}>
            <div style={{ fontSize: 7.2, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: muted }}>{item.label}</div>
            <div style={{ fontSize: 15, fontWeight: 700, marginTop: 3, color: ink }}>{item.value}</div>
            {item.sub && <div style={{ fontSize: 7.2, color: muted }}>{item.sub}</div>}
          </div>
        ))}
      </div>
    );
  };

  const gradingChips = () => {
    if (!showGradingKey || gradingKey.length === 0) return null;
    if (layout === 'MINIMAL') {
      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 8.4, color: muted }}>
          <span style={{ fontWeight: 800, color: ink, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Grading key</span>
          {gradingKey.map((band, i) => (
            <span key={i}><strong style={{ color: ink }}>{band.grade}</strong> {band.minimumPercentage}–{band.maximumPercentage}%{band.remark ? ` · ${band.remark}` : ''}</span>
          ))}
        </div>
      );
    }
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 7.6, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: layout === 'MODERN' ? primary : muted, marginRight: 3 }}>Grading key</span>
        {gradingKey.map((band, i) => (
          <span
            key={i}
            style={{
              fontSize: 8,
              padding: '3px 8px',
              borderRadius: layout === 'HERITAGE' ? 3 : 999,
              border: layout === 'HERITAGE' ? `1px solid ${alpha(accent, 0.45)}` : `1px solid ${alpha(primary, 0.16)}`,
              background: layout === 'MODERN' ? alpha(primary, 0.06) : '#FFFFFF',
              color: '#404640',
            }}
          >
            <strong style={{ color: layout === 'HERITAGE' ? primary : ink }}>{band.grade}</strong> {band.minimumPercentage}–{band.maximumPercentage}%{band.remark ? ` · ${band.remark}` : ''}
          </span>
        ))}
      </div>
    );
  };

  const remarksBlock = (variant: 'editorial' | 'heritage' | 'modern' | 'minimal') => {
    const items: { title: string; name: string; text: string }[] = [];
    if (showClassRemark) items.push({ title: "Class Teacher's Remark", name: classTeacherName, text: data.teacherComment || 'No remark recorded.' });
    if (showHeadRemark) items.push({ title: "Head Teacher's Remark", name: headTeacherName, text: data.principalComment || 'No remark recorded.' });
    if (items.length === 0) return null;
    const cardStyle = (i: number): React.CSSProperties => {
      if (variant === 'modern') {
        return { flex: 1, minWidth: 0, background: i === 0 ? alpha(primary, 0.055) : alpha(accent, 0.11), borderRadius: 10, padding: '11px 13px', borderLeft: `3px solid ${i === 0 ? primary : accent}` };
      }
      if (variant === 'heritage') {
        return { flex: 1, minWidth: 0, background: paper, border: `1px solid ${alpha(primary, 0.25)}`, padding: '11px 13px' };
      }
      if (variant === 'minimal') {
        return { flex: 1, minWidth: 0, padding: '4px 0 0 12px', borderLeft: `1px solid ${hairline}` };
      }
      return { flex: 1, minWidth: 0, padding: '2px 0 2px 12px', borderLeft: `2px solid ${i === 0 ? primary : accent}` };
    };
    return (
      <div style={{ display: 'grid', gridTemplateColumns: items.length === 2 ? '1fr 1fr' : '1fr', gap: 14 }}>
        {items.map((item, i) => (
          <div key={item.title} style={cardStyle(i)}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 5 }}>
              <span style={{ fontSize: 7.6, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: variant === 'modern' ? (i === 0 ? primary : mix(accent, '#000000', 0.28)) : variant === 'heritage' ? mix(accent, '#000000', 0.25) : primary }}>{item.title}</span>
              {item.name && <span style={{ fontSize: 7.4, color: muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.name}</span>}
            </div>
            <div style={{ fontSize: 9.4, lineHeight: 1.55, color: '#353C37', fontStyle: variant === 'heritage' ? 'italic' : 'normal' }}>{item.text}</div>
          </div>
        ))}
      </div>
    );
  };

  const signatures = (variant: 'editorial' | 'heritage' | 'modern' | 'minimal') => {
    if (!showSignatures) return null;
    const lineColor = variant === 'heritage' ? '#9B8F79' : variant === 'modern' ? alpha(primary, 0.55) : '#8A908A';
    return (
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 42, alignItems: 'end' }}>
        <div>
          <div style={{ height: 34 }} />
          <div style={{ borderTop: `1px solid ${lineColor}`, paddingTop: 5 }}>
            <div style={{ fontSize: 9.2, fontWeight: 700, color: ink }}>{classTeacherName || 'Class Teacher'}</div>
            <div style={{ fontSize: 7.2, letterSpacing: '0.09em', textTransform: 'uppercase', color: muted, marginTop: 2 }}>Class Teacher</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
          <div style={{ flex: 1 }}>
            <div style={{ height: 34, position: 'relative' }}>
              {school.signatureUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={school.signatureUrl} alt="Head teacher signature" style={{ position: 'absolute', left: 0, bottom: -2, maxHeight: 32, maxWidth: 120, objectFit: 'contain' }} />
              ) : null}
            </div>
            <div style={{ borderTop: `1px solid ${lineColor}`, paddingTop: 5 }}>
              <div style={{ fontSize: 9.2, fontWeight: 700, color: ink }}>{headTeacherName}</div>
              <div style={{ fontSize: 7.2, letterSpacing: '0.09em', textTransform: 'uppercase', color: muted, marginTop: 2 }}>Head Teacher</div>
            </div>
          </div>
          {showStamp && school.stampUrl ? (
            <div style={{ textAlign: 'center', flexShrink: 0 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={school.stampUrl} alt="School stamp" style={{ width: 44, height: 44, objectFit: 'contain', opacity: 0.92 }} />
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const watermark = showLogo && school.logo ? (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
        userSelect: 'none',
        zIndex: 2,
        overflow: 'hidden',
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={school.logo}
        alt=""
        style={{ width: '70%', maxWidth: 560, maxHeight: '68%', objectFit: 'contain', opacity: 0.18, mixBlendMode: 'multiply' }}
      />
    </div>
  ) : null;

  const logoMark = (size: number, opts: { bg?: string; radius?: number; pad?: number; border?: string } = {}) => {
    if (!showLogo) return null;
    const bg = opts.bg ?? '#FFFFFF';
    if (school.logo) {
      return (
        <div style={{ width: size, height: size, borderRadius: opts.radius ?? 4, background: bg, border: opts.border, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: opts.pad ?? 3, boxSizing: 'border-box', flexShrink: 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={school.logo} alt={`${school.name || 'School'} logo`} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        </div>
      );
    }
    return (
      <div style={{ width: size, height: size, borderRadius: opts.radius ?? 4, background: bg, border: opts.border, display: 'flex', alignItems: 'center', justifyContent: 'center', color: primary, fontWeight: 800, fontSize: size * 0.32, flexShrink: 0, boxSizing: 'border-box' }}>
        {initials(school.name || 'School')}
      </div>
    );
  };

  const footer = (variant: 'editorial' | 'heritage' | 'modern' | 'minimal') => (
    <div style={{ marginTop: 18, paddingTop: 8, borderTop: `1px solid ${variant === 'heritage' ? alpha(accent, 0.35) : hairline}`, display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 7.2, color: muted }}>
      <span>{footerText}</span>
      <span style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{school.name || 'School'} · {yearName} · {termName}</span>
    </div>
  );

  let body: React.ReactNode = null;

  // ============================== EDITORIAL ==============================
  if (layout === 'EDITORIAL') {
    body = (
      <div style={{ background: '#FFFFFF', color: ink, fontFamily: font, minHeight: 1123, padding: '40px 46px 34px', boxSizing: 'border-box', position: 'relative', isolation: 'isolate', display: 'flex', flexDirection: 'column' }}>
        {watermark}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
          {logoMark(48, { radius: 3, border: `1px solid ${hairline}`, pad: 4 })}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 7.2, fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: accent }}>Academic Report</div>
            <div style={{ fontFamily: displayFont, fontSize: 24, fontWeight: 700, lineHeight: 1.12, letterSpacing: '-0.01em', marginTop: 3 }}>{school.name || 'School Name'}</div>
            <div style={{ fontSize: 8.2, color: muted, marginTop: 4 }}>{contactLine || 'School address · phone · email'}</div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0, maxWidth: 170 }}>
            <div style={{ fontSize: 7.2, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', color: muted }}>Academic Year</div>
            <div style={{ fontSize: 10.5, fontWeight: 700, marginTop: 1 }}>{yearName}</div>
            <div style={{ fontSize: 8.4, color: '#4D554F', marginTop: 2 }}>{termName}</div>
            <div style={{ fontSize: 7.4, color: muted, marginTop: 3 }}>Issued {issued}</div>
          </div>
        </div>
        <div style={{ height: 2, background: accent, marginTop: 16 }} />
        <div style={{ height: 1, background: hairline, marginTop: 2.5 }} />

        {showMotto && motto ? <div style={{ fontSize: 8.4, fontStyle: 'italic', color: muted, marginTop: 9 }}>“{motto}”</div> : null}

        <div style={{ display: 'flex', alignItems: 'center', gap: 26, marginTop: 22, paddingBottom: 18, borderBottom: `1px solid ${hairline}` }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 7.2, fontWeight: 800, letterSpacing: '0.16em', textTransform: 'uppercase', color: muted }}>Student Profile</div>
            <div style={{ fontFamily: displayFont, fontSize: 25, fontWeight: 700, lineHeight: 1.15, marginTop: 5 }}>{fullName}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 24px', marginTop: 14 }}>
              {[
                ['Student ID', studentId],
                ['Class & Programme', classLabel],
                ['Academic Year / Term', `${yearName} / ${termName}`],
                ['Gender', titleCase(student.gender) || '—'],
              ].map(([label, value]) => (
                <div key={label}>
                  <div style={{ fontSize: 6.8, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: muted }}>{label}</div>
                  <div style={{ fontSize: 10, fontWeight: 700, marginTop: 2 }}>{value}</div>
                </div>
              ))}
            </div>
          </div>
          {photoBox(98, 116, { frame: 'accent' })}
        </div>

        <div style={{ marginTop: 22 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 9 }}>
            <div>
              <div style={{ fontFamily: displayFont, fontSize: 14, fontWeight: 700 }}>Academic Record</div>
              <div style={{ fontSize: 7.4, color: muted, marginTop: 2 }}>Subject performance for {termName}</div>
            </div>
            <div style={{ fontSize: 7.2, color: muted }}>{subjects.length} subject{subjects.length === 1 ? '' : 's'}</div>
          </div>
          {subjectTable('editorial')}
        </div>

        <div style={{ marginTop: 20 }}>
          <div style={{ fontFamily: displayFont, fontSize: 14, fontWeight: 700, marginBottom: 9 }}>Performance Summary</div>
          {summaryGrid('editorial')}
        </div>

        <div style={{ marginTop: 14 }}>{gradingChips()}</div>
        <div style={{ marginTop: 20 }}>{remarksBlock('editorial')}</div>
        <div style={{ marginTop: 22 }}>{signatures('editorial')}</div>
        <div style={{ flex: 1 }} />
        {footer('editorial')}
      </div>
    );
  }

  // ============================== HERITAGE ==============================
  if (layout === 'HERITAGE') {
    body = (
      <div style={{ background: '#FFFFFF', color: ink, fontFamily: font, minHeight: 1123, padding: 22, boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>
        <div style={{ flex: 1, background: paper, border: `1px solid ${alpha(primary, 0.85)}`, padding: 4, display: 'flex', flexDirection: 'column' }}>
          <div style={{ flex: 1, border: `1px solid ${alpha(accent, 0.45)}`, padding: '24px 26px 20px', position: 'relative', isolation: 'isolate', display: 'flex', flexDirection: 'column' }}>
            {watermark}
            <div style={{ textAlign: 'center' }}>
              {logoMark(58, { bg: 'transparent', radius: 999 })}
              <div style={{ fontFamily: displayFont, fontSize: 21, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', marginTop: 8, color: primary }}>{school.name || 'School Name'}</div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 7 }}>
                <span style={{ height: 1, width: 58, background: alpha(accent, 0.6) }} />
                <span style={{ width: 5, height: 5, background: accent, transform: 'rotate(45deg)', display: 'inline-block' }} />
                <span style={{ height: 1, width: 58, background: alpha(accent, 0.6) }} />
              </div>
              <div style={{ fontSize: 8.2, color: muted, marginTop: 6 }}>{contactLine || 'School address · phone · email'}</div>
              {showMotto && motto ? <div style={{ fontSize: 8.8, fontStyle: 'italic', color: mix(accent, '#000000', 0.28), marginTop: 4 }}>{motto}</div> : null}
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 12, padding: '5px 20px', border: `1px solid ${alpha(primary, 0.75)}`, background: '#FFFFFF' }}>
                <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.2em', textTransform: 'uppercase', color: primary }}>Academic Report Card</span>
              </div>
              <div style={{ fontSize: 8.4, color: '#555C55', marginTop: 6, fontWeight: 600 }}>{yearName}  ·  {termName}</div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginTop: 18, padding: '14px 16px', background: '#FFFFFF', border: `1px solid ${alpha(primary, 0.22)}` }}>
              {photoBox(88, 104, { frame: 'double' })}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 7, fontWeight: 800, letterSpacing: '0.15em', textTransform: 'uppercase', color: mix(accent, '#000000', 0.28) }}>Student</div>
                <div style={{ fontFamily: displayFont, fontSize: 19, fontWeight: 700, marginTop: 3 }}>{fullName}</div>
                <div style={{ height: 1, background: hairline, margin: '9px 0' }} />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px 18px' }}>
                  {[
                    ['Student ID', studentId],
                    ['Class & Programme', classLabel],
                    ['Academic Year / Term', `${yearName} / ${termName}`],
                    ['Gender', titleCase(student.gender) || '—'],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <div style={{ fontSize: 6.6, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: muted }}>{label}</div>
                      <div style={{ fontSize: 9.4, fontWeight: 700, marginTop: 1 }}>{value}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ marginTop: 18 }}>
              {subjectTable('heritage')}
            </div>
            <div style={{ marginTop: 16 }}>
              {summaryGrid('heritage')}
            </div>
            <div style={{ marginTop: 13 }}>{gradingChips()}</div>
            <div style={{ marginTop: 18 }}>{remarksBlock('heritage')}</div>
            <div style={{ marginTop: 20 }}>{signatures('heritage')}</div>
            <div style={{ flex: 1 }} />
            {footer('heritage')}
          </div>
        </div>
      </div>
    );
  }

  // ============================== MODERN ==============================
  if (layout === 'MODERN') {
    body = (
      <div style={{ background: '#FFFFFF', color: ink, fontFamily: font, minHeight: 1123, padding: 0, boxSizing: 'border-box', position: 'relative', isolation: 'isolate', display: 'flex', flexDirection: 'column' }}>
        {watermark}
        <div style={{ margin: '26px 36px 0', borderRadius: 16, background: primary, color: onPrimary, padding: '22px 24px', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', right: -34, top: -46, width: 160, height: 160, borderRadius: 999, background: alpha(accent, 0.38) }} />
          <div style={{ position: 'absolute', right: 64, bottom: -66, width: 130, height: 130, borderRadius: 999, background: 'rgba(255,255,255,0.1)' }} />
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 14 }}>
            {logoMark(50, { bg: '#FFFFFF', radius: 12, pad: 5 })}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: displayFont, fontSize: 22, fontWeight: 800, lineHeight: 1.12, color: onPrimary }}>{school.name || 'School Name'}</div>
              <div style={{ fontSize: 8.2, marginTop: 4, color: 'rgba(255,255,255,0.78)' }}>{contactLine || 'School address · phone · email'}</div>
              {showMotto && motto ? <div style={{ fontSize: 8.4, fontStyle: 'italic', marginTop: 3, color: 'rgba(255,255,255,0.82)' }}>{motto}</div> : null}
            </div>
            <div style={{ background: 'rgba(255,255,255,0.16)', borderRadius: 10, padding: '9px 13px', textAlign: 'right', flexShrink: 0, border: '1px solid rgba(255,255,255,0.18)' }}>
              <div style={{ fontSize: 6.6, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', opacity: 0.78 }}>Academic Report</div>
              <div style={{ fontSize: 10, fontWeight: 800, marginTop: 2 }}>{yearName}</div>
              <div style={{ fontSize: 8, opacity: 0.86, marginTop: 1 }}>{termName}</div>
              <div style={{ fontSize: 6.8, opacity: 0.72, marginTop: 3 }}>Issued {issued}</div>
            </div>
          </div>
        </div>

        <div style={{ padding: '20px 36px 28px', flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, padding: '17px 20px', borderRadius: 14, border: `1px solid ${alpha(primary, 0.16)}`, background: '#FFFFFF', boxShadow: `0 8px 22px ${alpha(primary, 0.07)}` }}>
            {photoBox(86, 102, { frame: 'modern' })}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: displayFont, fontSize: 22, fontWeight: 800, lineHeight: 1.14 }}>{fullName}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                <span style={{ fontSize: 8, fontWeight: 800, color: primary, background: alpha(primary, 0.09), padding: '4px 9px', borderRadius: 999 }}>ID · {studentId}</span>
                <span style={{ fontSize: 8, fontWeight: 700, color: mix(accent, '#000000', 0.28), background: alpha(accent, 0.16), padding: '4px 9px', borderRadius: 999 }}>{classLabel}</span>
                <span style={{ fontSize: 8, fontWeight: 700, color: '#4A544E', background: '#F0F3F0', padding: '4px 9px', borderRadius: 999 }}>{yearName} · {termName}</span>
                {titleCase(student.gender) ? <span style={{ fontSize: 8, fontWeight: 700, color: '#4A544E', background: '#F0F3F0', padding: '4px 9px', borderRadius: 999 }}>{titleCase(student.gender)}</span> : null}
              </div>
            </div>
          </div>

          <div style={{ marginTop: 20 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ fontFamily: displayFont, fontSize: 13.5, fontWeight: 800 }}>Academic Performance</div>
              <div style={{ fontSize: 7.2, color: muted }}>{subjects.length} subject{subjects.length === 1 ? '' : 's'} recorded</div>
            </div>
            {subjectTable('modern')}
          </div>

          <div style={{ marginTop: 18 }}>
            <div style={{ fontFamily: displayFont, fontSize: 13.5, fontWeight: 800, marginBottom: 8 }}>Performance Summary</div>
            {summaryGrid('modern')}
          </div>
          <div style={{ marginTop: 13 }}>{gradingChips()}</div>
          <div style={{ marginTop: 18 }}>{remarksBlock('modern')}</div>
          <div style={{ marginTop: 20 }}>{signatures('modern')}</div>
          <div style={{ flex: 1 }} />
          {footer('modern')}
        </div>
      </div>
    );
  }

  // ============================== MINIMAL ==============================
  body = (
    <div style={{ background: '#FFFFFF', color: ink, fontFamily: font, minHeight: 1123, padding: '46px 58px 36px', boxSizing: 'border-box', position: 'relative', isolation: 'isolate', display: 'flex', flexDirection: 'column' }}>
      {watermark}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
          {logoMark(34, { bg: 'transparent', pad: 0 })}
          <div>
            <div style={{ fontSize: 8, fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase' }}>{school.name || 'School Name'}</div>
            <div style={{ fontSize: 7.4, color: muted, marginTop: 2 }}>{contactLine || 'Address · phone · email'}</div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: 7.4, color: muted }}>
          <div>{yearName}</div>
          <div>{termName}</div>
        </div>
      </div>
      <div style={{ height: 1, background: ink, marginTop: 18 }} />
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 22 }}>
        <div>
          <div style={{ fontSize: 7.4, fontWeight: 800, letterSpacing: '0.2em', textTransform: 'uppercase', color: accent }}>Student Progress</div>
          <div style={{ fontFamily: displayFont, fontSize: 34, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.05, marginTop: 5 }}>Academic Report</div>
          {showMotto && motto ? <div style={{ fontSize: 8.6, fontStyle: 'italic', color: muted, marginTop: 7 }}>{motto}</div> : null}
        </div>
        <div style={{ fontSize: 8, color: muted, textAlign: 'right' }}>Issued {issued}</div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 24, marginTop: 26, padding: '18px 0', borderTop: `1px solid ${hairline}`, borderBottom: `1px solid ${hairline}` }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: displayFont, fontSize: 23, fontWeight: 700, lineHeight: 1.15 }}>{fullName}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px 20px', marginTop: 13 }}>
            {[
              ['Student ID', studentId],
              ['Class & Programme', classLabel],
              ['Academic Year / Term', `${yearName} / ${termName}`],
              ['Gender', titleCase(student.gender) || '—'],
            ].map(([label, value]) => (
              <div key={label}>
                <div style={{ fontSize: 6.6, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: muted }}>{label}</div>
                <div style={{ fontSize: 9.6, fontWeight: 700, marginTop: 2 }}>{value}</div>
              </div>
            ))}
          </div>
        </div>
        {photoBox(84, 100, { rounded: 2, border: `1px solid ${hairline}` })}
      </div>

      <div style={{ marginTop: 24 }}>
        <div style={{ fontFamily: displayFont, fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Academic Record</div>
        {subjectTable('minimal')}
      </div>

      <div style={{ marginTop: 22 }}>{summaryGrid('minimal')}</div>
      <div style={{ marginTop: 14 }}>{gradingChips()}</div>
      <div style={{ marginTop: 22 }}>{remarksBlock('minimal')}</div>
      <div style={{ marginTop: 24 }}>{signatures('minimal')}</div>
      <div style={{ flex: 1 }} />
      {footer('minimal')}
    </div>
  );

  return (
    <div className={classLabel} style={{ width: 794, minHeight: 1123, background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', ...style }}>
      {body}
    </div>
  );
}

export function sampleReportCardData(school: any, template: any): ReportCardLike {
  return {
    school: school || { name: 'School Name', address: 'School address', phone: 'Phone', email: 'Email', motto: 'Knowledge and Integrity' },
    template: template || {},
    student: {
      firstName: 'Adwoa',
      middleName: 'Akosua',
      lastName: 'Mensah-Bonsu',
      studentNumber: 'SMS/2026/0184',
      gender: 'FEMALE',
    },
    className: 'Basic 7',
    sectionName: 'A',
    academicYear: { name: '2025 / 2026' },
    term: { name: 'Term 2' },
    overallScore: 611.5,
    averagePercentage: 76.4,
    gpa: 3.65,
    rank: 4,
    totalStudents: 42,
    attendanceDays: 59,
    totalTeachingDays: 62,
    promotionStatus: 'PROMOTED',
    issueDate: '2026-04-04T00:00:00.000Z',
    classTeacherName: 'Ms. E. Ofori',
    headTeacherName: 'Dr. K. Boateng',
    teacherComment: 'Adwoa is a diligent and considerate learner who contributes thoughtfully in class. She should keep strengthening her problem-solving speed in Mathematics.',
    principalComment: 'A commendable term of steady progress. Maintain this discipline and curiosity in the coming term.',
    subjectSnapshots: [
      { subjectId: '1', subjectName: 'English Language', classExerciseScore: 18, assignmentScore: 16, continuousScore: 34, examScore: 55, totalScore: 89, grade: 'A', teacherComment: 'Excellent expression and comprehension.' },
      { subjectId: '2', subjectName: 'Mathematics', classExerciseScore: 15, assignmentScore: 14, continuousScore: 29, examScore: 46, totalScore: 75, grade: 'B', teacherComment: 'Good accuracy; revise fractions.' },
      { subjectId: '3', subjectName: 'Integrated Science', classExerciseScore: 17, assignmentScore: 15, continuousScore: 32, examScore: 50, totalScore: 82, grade: 'A', teacherComment: 'Strong practical inquiry skills.' },
      { subjectId: '4', subjectName: 'Social Studies', classExerciseScore: 16, assignmentScore: 16, continuousScore: 31, examScore: 48, totalScore: 79, grade: 'B', teacherComment: 'Clearly explains civic concepts.' },
      { subjectId: '5', subjectName: 'Religious and Moral Education', classExerciseScore: 18, assignmentScore: 17, continuousScore: 33, examScore: 51, totalScore: 84, grade: 'A', teacherComment: 'Thoughtful and consistent.' },
      { subjectId: '6', subjectName: 'Computing', classExerciseScore: 19, assignmentScore: 17, continuousScore: 35, examScore: 52, totalScore: 87, grade: 'A', teacherComment: 'Confident problem solver.' },
    ],
    gradingKey: [
      { grade: 'A', minimumPercentage: 80, maximumPercentage: 100, remark: 'Excellent' },
      { grade: 'B', minimumPercentage: 70, maximumPercentage: 79, remark: 'Very Good' },
      { grade: 'C', minimumPercentage: 60, maximumPercentage: 69, remark: 'Good' },
      { grade: 'D', minimumPercentage: 50, maximumPercentage: 59, remark: 'Satisfactory' },
      { grade: 'F', minimumPercentage: 0, maximumPercentage: 49, remark: 'Needs Improvement' },
    ],
  };
}
