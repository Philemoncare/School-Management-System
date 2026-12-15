'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { API_URL } from '@/lib/api/client';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  GraduationCap,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

const STATUS_COPY: Record<string, { label: string; className: string; icon: React.ReactNode }> = {
  ACTIVE: {
    label: 'Valid student ID card',
    className: 'border-success-200 bg-success-50 text-success-800',
    icon: <CheckCircle2 className="h-6 w-6 text-success-600" />,
  },
  EXPIRED: {
    label: 'Card expired',
    className: 'border-warning-200 bg-warning-50 text-warning-900',
    icon: <AlertTriangle className="h-6 w-6 text-warning-600" />,
  },
  REVOKED: {
    label: 'Card revoked',
    className: 'border-danger-200 bg-danger-50 text-danger-800',
    icon: <XCircle className="h-6 w-6 text-danger-600" />,
  },
};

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
  const statusInfo = STATUS_COPY[card.status || ''] || {
    label: data?.verified ? 'Valid student ID card' : 'Card not valid',
    className: 'border-warm-200 bg-warm-50 text-warm-800',
    icon: <ShieldAlert className="h-6 w-6 text-warm-500" />,
  };

  return (
    <div className="flex min-h-screen flex-col bg-ivory-50">
      <header className="border-b border-warm-200 bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {school.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={school.logo} alt="" className="h-10 w-10 rounded-lg border border-warm-200 bg-white object-contain p-1" />
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-forest-800 text-sm font-black text-white">
                {(school.name || 'S')[0]}
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-charcoal-900">{school.name || 'SchooMA verification'}</p>
              <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">
                Student ID card verification
              </p>
            </div>
          </div>
          <ShieldCheck className="h-5 w-5 shrink-0 text-forest-700" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        {loading && (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-warm-200 bg-card p-12 text-sm font-semibold text-warm-500 shadow-sm">
            <Loader2 className="h-6 w-6 animate-spin text-forest-700" />
            Verifying card…
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-danger-200 bg-card p-8 text-center shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-danger-50">
              <XCircle className="h-7 w-7 text-danger-600" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-charcoal-900">Card could not be verified</h1>
            <p className="mt-2 text-sm text-warm-600">{error}</p>
            <p className="mt-4 text-xs leading-relaxed text-warm-500">
              The QR code may belong to an old card that was replaced, or the verification link is
              incomplete. Contact the school office if you believe this card is genuine.
            </p>
          </div>
        )}

        {!loading && !error && data && (
          <div className="space-y-5">
            <div className={`flex items-start gap-4 rounded-2xl border p-5 shadow-sm ${statusInfo.className}`}>
              <div className="mt-0.5 shrink-0">{statusInfo.icon}</div>
              <div>
                <h1 className="text-lg font-bold">{statusInfo.label}</h1>
                <p className="mt-1 text-sm">
                  {data.verified
                    ? 'This card is active and belongs to the student shown below.'
                    : data.reason || 'This card is no longer valid.'}
                </p>
              </div>
            </div>

            <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
              <div className="border-b border-warm-100 bg-ivory-50 px-5 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">Card holder</p>
              </div>
              <div className="space-y-4 p-5">
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sage-100 text-forest-800">
                    <GraduationCap className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-base font-bold text-charcoal-900">{student.fullName || 'Student'}</p>
                    <p className="font-mono text-xs text-warm-600">{student.studentNumber}</p>
                    <p className="mt-1 text-xs font-semibold text-warm-700">
                      {[student.className, student.sectionName].filter(Boolean).join(' · ') || 'Class not recorded'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-xl border border-warm-200 bg-ivory-50/60 p-3 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">Card number</p>
                    <p className="mt-0.5 break-all font-mono font-semibold text-charcoal-900">
                      {card.cardNumber || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">Status</p>
                    <p className="mt-0.5 font-semibold text-charcoal-900">{card.status || '—'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">Issued</p>
                    <p className="mt-0.5 font-semibold text-charcoal-900">{formatDate(card.issueDate)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-warm-500">Expires</p>
                    <p className="mt-0.5 font-semibold text-charcoal-900">
                      {card.expiryDate ? formatDate(card.expiryDate) : 'No expiry'}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
                <CreditCard className="h-4 w-4 text-forest-700" /> Issuing school
              </div>
              <p className="mt-2 text-sm font-semibold text-charcoal-900">{school.name || 'School'}</p>
              {school.motto && <p className="mt-0.5 text-xs italic text-warm-500">{school.motto}</p>}
              <div className="mt-2 space-y-0.5 text-xs text-warm-600">
                {card.academicYear && <p>Academic year: {card.academicYear}</p>}
                {school.address && <p>{school.address}</p>}
                {(school.phone || school.email) && (
                  <p>{[school.phone, school.email].filter(Boolean).join(' · ')}</p>
                )}
              </div>
            </section>

            <p className="px-1 text-center text-[11px] leading-relaxed text-warm-500">
              For privacy, this page only confirms the student&apos;s name, student number, class and card
              status. No guardian details, contact information, academic records or financial data are exposed.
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
