'use client';

import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { OtpCodeInput } from '@/components/auth/otp-code-input';
import { useOtpTimer } from '@/components/auth/use-otp-timer';

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(searchParams.get('email') || '');
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [notice, setNotice] = useState('');
  const otpTimer = useOtpTimer();

  async function submitCode(targetCode: string) {
    if (verifying) return;
    if (!email.trim()) {
      setError('Enter the email address you registered with.');
      return;
    }
    if (targetCode.length !== 5) {
      setError('Enter the 5-digit code from your email.');
      return;
    }

    setVerifying(true);
    setError('');
    setNotice('');
    try {
      await apiFetch('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim().toLowerCase(), code: targetCode }),
      });
      setSuccess(true);
    } catch (err: any) {
      setError(err?.message || 'That code is invalid or has expired.');
    } finally {
      setVerifying(false);
    }
  }

  async function handleVerify(event: React.FormEvent) {
    event.preventDefault();
    await submitCode(code);
  }

  async function handleResend() {
    if (!email.trim() || resending) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address first.');
      return;
    }
    setResending(true);
    setError('');
    setNotice('');
    try {
      await apiFetch('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      setCode('');
      otpTimer.reset();
      setNotice('A new 5-digit code is on its way. It expires in 5 minutes.');
    } catch (err: any) {
      setError(err?.message || 'We could not resend the code. Please try again.');
    } finally {
      setResending(false);
    }
  }

  const codeError = error && /code/i.test(error) ? error : undefined;

  if (success) {
    return (
      <div className="w-full space-y-6 text-center animate-in fade-in duration-300">
        <div className="space-y-3">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-sage-200 bg-sage-50 text-forest-700">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-success-700">
            Verified
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
            Your email is verified
          </h1>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-warm-600">
            Sign in with your password and a fresh 5-digit email code. School
            activation is reviewed separately by the SchooMA team.
          </p>
        </div>

        <Link
          href="/login"
          className={buttonVariants({ variant: 'primary', size: 'lg', fullWidth: true })}
        >
          Continue to sign in
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>

        <div className="border-t border-warm-200 pt-4 text-center">
          <Link
            href="/"
            className="rounded-md text-xs font-semibold text-warm-600 transition-colors hover:text-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
          >
            Back to website
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-5 animate-in fade-in duration-300">
      <div className="space-y-1.5 text-center">
        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-sage-200 bg-sage-50 text-forest-700">
          <KeyRound className="h-6 w-6" aria-hidden="true" />
        </span>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
          Email verification
        </p>
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
          Enter your 5-digit code
        </h1>
        <p className="mx-auto max-w-sm text-sm leading-relaxed text-warm-600">
          Use the single-use code from your SchooMA email. It expires in 5 minutes.
        </p>
      </div>

      {error && !codeError && (
        <Alert type="error" title="Could not verify your email">
          {error}
        </Alert>
      )}
      {notice && (
        <Alert type="success" title="New code requested">
          {notice}
        </Alert>
      )}

      <form onSubmit={handleVerify} className="space-y-5" noValidate>
        <Input
          label="Email address"
          type="email"
          required
          placeholder="admin@school.edu.gh"
          leftIcon={<Mail className="h-4 w-4" />}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setError('');
          }}
          autoComplete="email"
        />

        <OtpCodeInput
          value={code}
          onChange={(value) => {
            setCode(value);
            setError('');
          }}
          onComplete={(value) => {
            setCode(value);
            setError('');
            void submitCode(value);
          }}
          length={5}
          disabled={verifying}
          autoFocus={Boolean(email)}
          error={codeError}
          hint="Enter the 5-digit code from your SchooMA email. It expires in 5 minutes."
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span
            className={`text-xs font-medium ${
              otpTimer.expired ? 'text-danger-600' : 'text-warm-600'
            }`}
            aria-live="polite"
          >
            {otpTimer.expired ? 'Code expired' : `Expires in ${otpTimer.formattedExpiry}`}
          </span>
          <button
            type="button"
            onClick={handleResend}
            disabled={resending || !otpTimer.canResend}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-800 transition-colors hover:text-terracotta-600 disabled:cursor-not-allowed disabled:text-warm-400"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {resending
              ? 'Sending'
              : otpTimer.canResend
                ? 'Send a new code'
                : `Resend in ${otpTimer.resendIn}s`}
          </button>
        </div>

        <Button
          type="submit"
          isLoading={verifying}
          variant="primary"
          size="lg"
          className="w-full"
          disabled={otpTimer.expired}
          rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          Verify email
        </Button>
      </form>

      <div className="flex items-center justify-center gap-1.5 text-xs text-warm-500">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-forest-600" aria-hidden="true" />
        <span>Single-use code · expires in 5 minutes</span>
      </div>

      <div className="border-t border-warm-200 pt-4 text-center">
        <Link
          href="/login"
          className="rounded-md text-xs font-semibold text-warm-600 transition-colors hover:text-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
        >
          Already verified? Sign in
        </Link>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-warm-600">
          <div
            className="h-8 w-8 animate-spin rounded-full border-4 border-forest-600 border-t-transparent"
            aria-hidden="true"
          />
          Loading email verification…
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
