'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { API_URL } from '@/lib/api/client';
import {
  AlertTriangle,
  CheckCircle2,
  GraduationCap,
  Loader2,
  MapPin,
  Phone,
  Mail,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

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

function safeHex(value: unknown, fallback: string) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function contrastText(hex: string) {
  const value = hex.slice(1);
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#1B201C' : '#FFFFFF';
}

function initialsOf(name: string) {
  return (
    String(name || '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'ST'
  );
}

const STATUS_COPY: Record<string, { label: string; className: string; icon: React.ReactNode }> = {
  ACTIVE: {
    label: 'Valid student ID card',
    className: 'border-success-200 bg-success-50 text-success-800',
    icon: <CheckCircle2 className="h-6 w-6 shrink-0 text-success-600" />,
  },
  EXPIRED: {
    label: 'Card expired',
    className: 'border-warning-200 bg-warning-50 text-warning-900',
    icon: <AlertTriangle className="h-6 w-6 shrink-0 text-warning-600" />,
  },
  REVOKED: {
    label: 'Card revoked',
    className: 'border-danger-200 bg-danger-50 text-danger-800',
    icon: <XCircle className="h-6 w-6 shrink-0 text-danger-600" />,
  },
};

function StudentPhoto({
  src,
  name,
  primary,
}: {
  src?: string | null;
  name: string;
  primary: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={`${name || 'Student'} photograph`}
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    );
  }

  return (
    <div
      className="flex h-full w-full items-center justify-center text-2xl font-black"
      style={{ color: primary, background: `${primary}14` }}
    >
      {initialsOf(name)}
    </div>
  );
}

function Detail({
  label,
  value,
  wide = false,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  wide?: boolean;
  mono?: boolean;
}) {
  return (
    <div
      className={`min-w-0 rounded-xl border border-warm-200/80 bg-white px-3 py-2.5 ${
        wide ? 'col-span-2' : ''
      }`}
    >
      <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-warm-500 sm:text-[10px]">
        {label}
      </p>
      <p
        className={`mt-0.5 break-words text-[13px] font-bold leading-snug text-charcoal-900 sm:text-sm ${
          mono ? 'font-mono text-[12px] sm:text-[13px]' : ''
        }`}
      >
        {value || '-'}
      </p>
    </div>
  );
}

export default function StudentCardVerifyPage() {
  const params = useParams();
  const token = String(params?.token || '');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function verify() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`${API_URL}/public/id-cards/verify/${encodeURIComponent(token)}`, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          const message = Array.isArray(body.message) ? body.message.join('. ') : body.message;
          throw new Error(message || 'This student ID card could not be verified.');
        }
        const body = await response.json();
        if (active) setData(body);
      } catch (err: any) {
        if (active) setError(err?.message || 'This student ID card could not be verified.');
      } finally {
        if (active) setLoading(false);
      }
    }
    if (token) verify();
    else {
      setLoading(false);
      setError('No verification code was provided.');
    }
    return () => {
      active = false;
    };
  }, [token]);

  const school = data?.school || {};
  const card = data?.card || {};
  const student = data?.student || {};
  const palette = THEME_PALETTE[String(card.theme || 'FOREST').toUpperCase()] || THEME_PALETTE.FOREST;
  const primary = safeHex(card.primaryColor, palette.primary);
  const accent = safeHex(card.secondaryColor, palette.accent);
  const onPrimary = contrastText(primary);
  const fullName = student.fullName || 'Student';
  const classProgramme =
    [student.className, student.sectionName].filter(Boolean).join(' · ') || 'Class not recorded';
  const gender = student.gender
    ? String(student.gender)
        .toLowerCase()
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (character: string) => character.toUpperCase())
    : '';
  const rawAcademicYear = student.academicYear || card.academicYear || '';
  const academicYear = String(rawAcademicYear)
    .replace(/^\s*academic\s+year\s*:?\s*/i, '')
    .replace(/\s*academic\s+year\s*$/i, '')
    .trim();
  const statusInfo = STATUS_COPY[card.status || ''] || {
    label: data?.verified ? 'Valid student ID card' : 'Card not valid',
    className: 'border-warm-200 bg-warm-50 text-warm-800',
    icon: <AlertTriangle className="h-6 w-6 shrink-0 text-warm-500" />,
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-ivory-50">
      <header className="border-b border-warm-200 bg-card">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {school.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={school.logo}
                alt=""
                className="h-9 w-9 shrink-0 rounded-lg border border-warm-200 bg-white object-contain p-1"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-forest-800 text-xs font-black text-white">
                {(school.name || 'S')[0]}
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-charcoal-900">
                {school.name || 'SchooMA verification'}
              </p>
              <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">
                Student ID verification
              </p>
            </div>
          </div>
          <ShieldCheck className="h-5 w-5 shrink-0 text-forest-700" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-3 py-4 sm:px-6 sm:py-8">
        {loading && (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-warm-200 bg-card p-10 text-sm font-semibold text-warm-500 shadow-sm sm:p-12">
            <Loader2 className="h-6 w-6 animate-spin text-forest-700" />
            Verifying card…
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-danger-200 bg-card p-6 text-center shadow-sm sm:p-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-danger-50">
              <XCircle className="h-7 w-7 text-danger-600" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-charcoal-900">Card could not be verified</h1>
            <p className="mt-2 break-words text-sm text-warm-600">{error}</p>
            <p className="mt-4 text-xs leading-relaxed text-warm-500">
              The QR code may belong to an old card that was replaced, or the verification link is
              incomplete. Contact the school office if you believe this card is genuine.
            </p>
          </div>
        )}

        {!loading && !error && data && (
          <div className="space-y-4 sm:space-y-5">
            <div
              className={`flex items-start gap-3 rounded-2xl border p-4 shadow-sm sm:gap-4 sm:p-5 ${statusInfo.className}`}
            >
              <div className="mt-0.5 shrink-0">{statusInfo.icon}</div>
              <div className="min-w-0">
                <h1 className="text-base font-bold sm:text-lg">{statusInfo.label}</h1>
                <p className="mt-1 break-words text-xs leading-relaxed sm:text-sm">
                  {data.verified
                    ? 'This card is active and matches the student details below.'
                    : data.reason || 'This card is no longer valid.'}
                </p>
              </div>
            </div>

            <section
              className="overflow-hidden rounded-3xl border bg-white shadow-[0_18px_45px_-24px_rgba(23,32,26,0.45)]"
              style={{ borderColor: `${primary}33` }}
            >
              <div
                className="relative overflow-hidden px-4 pb-4 pt-4 sm:px-6 sm:pb-5 sm:pt-5"
                style={{ background: primary, color: onPrimary }}
              >
                <div
                  className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full"
                  style={{ background: accent, opacity: 0.22 }}
                />
                <div
                  className="pointer-events-none absolute -bottom-20 -left-10 h-40 w-40 rounded-full bg-white"
                  style={{ opacity: 0.08 }}
                />
                <div className="relative flex items-center gap-3">
                  {school.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={school.logo}
                      alt=""
                      className="h-11 w-11 shrink-0 rounded-xl border border-white/30 bg-white object-contain p-1.5 sm:h-12 sm:w-12"
                    />
                  ) : (
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-sm font-black sm:h-12 sm:w-12"
                      style={{ color: primary }}
                    >
                      {initialsOf(school.name || 'School').slice(0, 2)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-extrabold leading-tight sm:text-base">
                      {school.name || 'School'}
                    </p>
                    {school.motto ? (
                      <p className="mt-0.5 break-words text-[10px] italic opacity-80 sm:text-xs">
                        {school.motto}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-[10px] uppercase tracking-[0.16em] opacity-75 sm:text-[11px]">
                        Student identity card
                      </p>
                    )}
                  </div>
                  <span
                    className="hidden shrink-0 rounded-full border px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.14em] sm:inline-flex"
                    style={{ borderColor: `${onPrimary}55`, color: onPrimary }}
                  >
                    Digital ID
                  </span>
                </div>
              </div>
              <div className="h-1.5 w-full" style={{ background: accent }} />

              <div className="p-4 sm:p-6">
                <div className="flex items-start gap-3.5 sm:gap-5">
                  <div
                    className="h-[112px] w-[92px] shrink-0 overflow-hidden rounded-2xl border bg-ivory-50 p-1 shadow-sm sm:h-[132px] sm:w-[108px]"
                    style={{ borderColor: `${primary}44` }}
                  >
                    <div className="h-full w-full overflow-hidden rounded-[10px]">
                      <StudentPhoto
                        src={card.showPhoto === false ? null : student.photoUrl}
                        name={fullName}
                        primary={primary}
                      />
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-[9px] font-extrabold uppercase tracking-[0.16em] text-warm-500 sm:text-[10px]">
                      Card holder
                    </p>
                    <h2 className="mt-1 break-words text-lg font-black leading-tight text-charcoal-900 sm:text-2xl">
                      {fullName}
                    </h2>
                    <p className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-ivory-100 px-2.5 py-1 font-mono text-[10px] font-bold text-warm-700 sm:text-xs">
                      <GraduationCap size={12} className="shrink-0" />
                      <span className="break-all">{student.studentNumber || '-'}</span>
                    </p>
                    <p className="mt-2 break-words text-xs font-bold text-charcoal-800 sm:text-sm">
                      {classProgramme}
                    </p>
                    <span
                      className={`mt-2.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide ${
                        card.status === 'ACTIVE'
                          ? 'bg-success-50 text-success-700'
                          : card.status === 'REVOKED'
                            ? 'bg-danger-50 text-danger-700'
                            : 'bg-warning-50 text-warning-700'
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          background:
                            card.status === 'ACTIVE'
                              ? '#15803d'
                              : card.status === 'REVOKED'
                                ? '#b91c1c'
                                : '#b45309',
                        }}
                      />
                      {card.status || 'UNKNOWN'}
                    </span>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-2.5 rounded-2xl border border-warm-200/80 bg-ivory-50/70 p-2.5 sm:grid-cols-3 sm:gap-3 sm:p-3">
                  <Detail label="Student ID" value={student.studentNumber} mono />
                  <Detail label="Class / Programme" value={classProgramme} />
                  <Detail label="Academic year" value={academicYear} />
                  <Detail label="Gender" value={gender || '-'} />
                  <Detail label="Issued" value={formatDate(card.issueDate)} />
                  <Detail
                    label="Expires"
                    value={card.expiryDate ? formatDate(card.expiryDate) : 'No expiry'}
                  />
                  <Detail label="Card number" value={card.cardNumber} wide mono />
                  {card.signatoryName ? (
                    <Detail label="Head teacher" value={card.signatoryName} />
                  ) : null}
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-warm-200 bg-card p-4 shadow-sm sm:p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
                <ShieldCheck className="h-4 w-4 text-forest-700" /> Issuing school
              </div>
              <p className="mt-2 break-words text-sm font-semibold text-charcoal-900">
                {school.name || 'School'}
              </p>
              {school.motto && (
                <p className="mt-0.5 break-words text-xs italic text-warm-500">{school.motto}</p>
              )}
              <div className="mt-3 grid gap-2 text-xs text-warm-600 sm:grid-cols-2">
                {school.address && (
                  <p className="flex items-start gap-2 break-words">
                    <MapPin size={14} className="mt-0.5 shrink-0 text-forest-700" />
                    <span>{school.address}</span>
                  </p>
                )}
                {school.phone && (
                  <p className="flex items-center gap-2 break-words">
                    <Phone size={14} className="shrink-0 text-forest-700" />
                    <a href={`tel:${school.phone}`} className="font-semibold hover:underline">
                      {school.phone}
                    </a>
                  </p>
                )}
                {school.email && (
                  <p className="flex items-center gap-2 break-all sm:col-span-2">
                    <Mail size={14} className="shrink-0 text-forest-700" />
                    <a href={`mailto:${school.email}`} className="font-semibold hover:underline">
                      {school.email}
                    </a>
                  </p>
                )}
              </div>
            </section>

            <p className="px-2 text-center text-[11px] leading-relaxed text-warm-500">
              This page shows only the details printed on the student ID card. Guardian contact
              details, home address, academic records and financial information are not exposed.
            </p>
          </div>
        )}
      </main>

      <footer className="border-t border-warm-200 bg-card py-4 text-center text-[11px] text-warm-500">
        Verified by SchooMA ·{' '}
        <Link href="/" className="font-semibold text-forest-700 hover:underline">
          SchooMA
        </Link>
      </footer>
    </div>
  );
}
