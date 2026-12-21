'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Mail,
  Lock,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { OtpCodeInput } from '@/components/auth/otp-code-input';
import { useOtpTimer } from '@/components/auth/use-otp-timer';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  PasswordChecklist,
  passwordProblem,
} from '@/components/auth/password-checklist';

type Step = 'email' | 'code' | 'password' | 'done';
type OtpDelivery = 'sent' | 'pending' | 'failed' | 'skipped';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RECOVERY_STEPS: Array<{ id: Exclude<Step, 'done'>; label: string }> = [
  { id: 'email', label: 'Email' },
  { id: 'code', label: 'Code' },
  { id: 'password', label: 'New password' },
];

function readDelivery(value: unknown): OtpDelivery {
  return value === 'sent' || value === 'pending' || value === 'failed' || value === 'skipped'
    ? value
    : 'pending';
}

function RecoveryProgress({ step }: { step: Exclude<Step, 'done'> }) {
  const currentIndex = RECOVERY_STEPS.findIndex((item) => item.id === step);
  return (
    <ol
      className="grid grid-cols-3 gap-2 border-b border-warm-200 pb-5"
      aria-label="Password recovery progress"
    >
      {RECOVERY_STEPS.map((item, index) => {
        const active = index === currentIndex;
        const complete = index < currentIndex;
        return (
          <li
            key={item.id}
            aria-current={active ? 'step' : undefined}
            className={`flex items-center gap-2 text-[11px] font-semibold ${
              active ? 'text-forest-800' : complete ? 'text-success-700' : 'text-warm-500'
            }`}
          >
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] ${
                complete
                  ? 'border-success-300 bg-success-50 text-success-700'
                  : active
                    ? 'border-forest-300 bg-sage-100 text-forest-800'
                    : 'border-warm-200 bg-warm-50 text-warm-500'
              }`}
            >
              {complete ? (
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              ) : (
                index + 1
              )}
            </span>
            <span className="truncate">{item.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function BackToSignIn() {
  return (
    <div className="border-t border-warm-200 pt-4 text-center">
      <Link
        href="/login"
        className="inline-flex items-center gap-1.5 rounded-md text-xs font-semibold text-warm-600 transition-colors hover:text-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to sign in
      </Link>
    </div>
  );
}

/**
 * School-account password reset.
 *
 * The mailbox receives a 5-digit code, never a link, so nothing in an inbox can
 * be clicked to take over an account. The password is only changed once the
 * code has been entered and a new password chosen, which is what the final
 * `/auth/reset-password/otp` call verifies in one step.
 */
export default function ForgotPasswordPage() {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [otpToken, setOtpToken] = useState('');
  const [codeLength, setCodeLength] = useState(5);
  const [maskedEmail, setMaskedEmail] = useState('');
  const [delivery, setDelivery] = useState<OtpDelivery>('pending');
  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState('');
  const [resending, setResending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [noAccount, setNoAccount] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const otpTimer = useOtpTimer();

  // An unknown address is a dead end here, so after a moment to read the
  // explanation the user is taken to registration instead of being left on a
  // form that can never succeed.
  useEffect(() => {
    if (!noAccount) return;
    const timer = window.setTimeout(() => {
      window.location.href = `/register-school?email=${encodeURIComponent(email)}`;
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [noAccount, email]);

  /** Requests a fresh code; used for the first send and for every resend. */
  async function requestCode(targetEmail: string, resend = false) {
    if (resend) setResending(true);
    else setLoading(true);
    setError('');
    setOtpError('');

    try {
      const data = await apiFetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail }),
      });

      if (data?.accountFound === false) {
        setEmail(targetEmail);
        setNoAccount(true);
        showFeedback('ERROR', 'No SchooMA account uses that email');
        return;
      }

      setEmail(targetEmail);
      setOtpToken(data?.otp_token || '');
      setCodeLength(data?.codeLength || 5);
      setMaskedEmail(data?.maskedEmail || targetEmail);
      setDelivery(readDelivery(data?.emailDelivery));
      setOtpCode('');
      otpTimer.reset();
      setStep('code');

      const deliveryState = readDelivery(data?.emailDelivery);
      if (deliveryState === 'failed') {
        showFeedback('WARNING', 'We could not confirm the code reached your inbox.');
      } else if (deliveryState === 'pending') {
        showFeedback('SUCCESS', 'Your reset code is on its way.');
      } else {
        showFeedback('SUCCESS', 'Reset code sent');
      }
    } catch (err: any) {
      const message =
        err?.message || 'Unable to send the reset code. Please try again.';
      if (resend) setOtpError(message);
      else setError(message);
    } finally {
      setLoading(false);
      setResending(false);
    }
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setError('Enter the email address linked to your account.');
      return;
    }
    if (!EMAIL_PATTERN.test(trimmed)) {
      setError('Enter a valid email address, such as name@school.edu.gh.');
      return;
    }
    await requestCode(trimmed);
  }

  function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (otpCode.length !== codeLength) {
      setOtpError(`Enter the ${codeLength}-digit code sent to your email.`);
      return;
    }
    setOtpError('');
    setError('');
    setStep('password');
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!otpToken) {
      setStep('email');
      setError('Your reset session has ended. Request a new code.');
      return;
    }
    const problem = passwordProblem(password);
    if (problem) {
      setError(`Password must meet all requirements. ${problem}`);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await apiFetch('/auth/reset-password/otp', {
        method: 'POST',
        body: JSON.stringify({ otpToken, code: otpCode, password }),
      });
      setStep('done');
      showFeedback('SUCCESS', 'Password updated');
    } catch (err: any) {
      const message =
        err?.message || 'We could not update your password. Request a new code and try again.';
      // A rejected code has to be re-entered, so send the user back to that step
      // with the reason instead of leaving them on a password form that will
      // never succeed.
      if (/code|expired|attempts/i.test(message)) {
        setOtpError(message);
        setOtpCode('');
        setStep('code');
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  }

  function resetFlow() {
    setStep('email');
    setEmail('');
    setOtpToken('');
    setOtpCode('');
    setOtpError('');
    setError('');
    setNoAccount(false);
    setPassword('');
    setConfirmPassword('');
  }

  if (noAccount) {
    return (
      <div className="w-full space-y-6 animate-in fade-in duration-300">
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
            Password recovery
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
            No account with that email
          </h1>
        </div>

        <div className="flex items-start gap-3 rounded-lg border border-warning-200 bg-warning-50 p-4">
          <ShieldAlert
            className="mt-0.5 h-5 w-5 shrink-0 text-warning-700"
            aria-hidden="true"
          />
          <p className="text-sm leading-relaxed text-warning-900">
            We could not find a SchooMA account for{' '}
            <span className="font-semibold break-all">{email}</span>. Password
            recovery only works for an address that already has an account.
          </p>
        </div>

        <div className="space-y-3">
          <Link
            href={`/register-school?email=${encodeURIComponent(email)}`}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-control bg-primary px-5 text-base font-medium text-primary-foreground shadow-surface transition-colors hover:bg-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            Create a school account
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={resetFlow}
            className="w-full py-2 text-xs font-semibold text-forest-800 transition-colors hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
          >
            Use a different email
          </button>
        </div>

        <p className="text-center text-xs text-warm-500" aria-live="polite">
          Taking you to school registration in a moment…
        </p>
      </div>
    );
  }

  if (step === 'done') {
    return (
      <div className="w-full space-y-6 text-center animate-in fade-in duration-300">
        <div className="space-y-3">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-sage-200 bg-sage-50 text-forest-700">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-success-700">
            Password updated
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
            Your password has been changed
          </h1>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-warm-600">
            Sign in with the new password you just chose. We will send a fresh
            5-digit code to confirm the sign-in.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-control bg-primary px-5 text-base font-medium text-primary-foreground shadow-surface transition-colors hover:bg-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Sign in with new password
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  if (step === 'code') {
    return (
      <div className="w-full space-y-5 animate-in fade-in duration-300">
        <RecoveryProgress step="code" />

        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
            Step 2 of 3 · Verify your email
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
            Enter your reset code
          </h1>
          <p className="text-sm leading-relaxed text-warm-600">
            We sent a {codeLength}-digit code to{' '}
            <span className="font-semibold break-all text-charcoal-900">{maskedEmail}</span>.
            It expires in 5 minutes.
          </p>
        </div>

        {delivery === 'failed' && (
          <Alert type="warning" title="Code delivery not confirmed">
            The message could not be confirmed as delivered. Request a new code
            below, and check your spam folder if it still does not arrive.
          </Alert>
        )}
        {delivery === 'pending' && (
          <Alert type="info" title="Your code is on the way">
            Give it a moment. If it does not arrive, request a new code below.
          </Alert>
        )}

        <form onSubmit={handleCodeSubmit} className="space-y-5" noValidate>
          <OtpCodeInput
            value={otpCode}
            onChange={(value) => {
              setOtpCode(value);
              setOtpError('');
            }}
            length={codeLength}
            autoFocus
            disabled={loading}
            error={otpError}
            hint={`Enter the ${codeLength}-digit code from your email. It expires in 5 minutes.`}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span
              className={`text-xs font-medium ${
                otpTimer.expired ? 'text-danger-600' : 'text-warm-600'
              }`}
              aria-live="polite"
            >
              {otpTimer.expired
                ? 'Code expired'
                : `Expires in ${otpTimer.formattedExpiry}`}
            </span>
            <button
              type="button"
              onClick={() => requestCode(email, true)}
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
            isLoading={loading}
            variant="primary"
            size="lg"
            className="w-full"
            rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            disabled={otpTimer.expired}
          >
            Continue
          </Button>

          <button
            type="button"
            onClick={resetFlow}
            className="w-full py-2 text-xs font-semibold text-warm-600 transition-colors hover:text-forest-800"
          >
            Use a different email
          </button>
        </form>

        <BackToSignIn />
      </div>
    );
  }

  if (step === 'password') {
    return (
      <div className="w-full space-y-5 animate-in fade-in duration-300">
        <RecoveryProgress step="password" />

        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
            Step 3 of 3 · New password
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
            Choose a new password
          </h1>
          <p className="text-sm leading-relaxed text-warm-600">
            Pick a password you have not used before. You will use it with a
            5-digit sign-in code from now on.
          </p>
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-5" noValidate>
          {error && (
            <Alert type="error" title="Could not update password">
              {error}
            </Alert>
          )}

          <Input
            label="New password"
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete="new-password"
            placeholder="Enter a strong password"
            leftIcon={<Lock className="h-4 w-4" />}
            rightIcon={
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-warm-600 transition-colors hover:bg-ivory-100 hover:text-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            }
            className="pr-10"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          <Input
            label="Confirm new password"
            type={showConfirmPassword ? 'text' : 'password'}
            required
            autoComplete="new-password"
            placeholder="Re-enter the new password"
            leftIcon={<Lock className="h-4 w-4" />}
            rightIcon={
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-warm-600 transition-colors hover:bg-ivory-100 hover:text-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
                aria-label={
                  showConfirmPassword
                    ? 'Hide password confirmation'
                    : 'Show password confirmation'
                }
              >
                {showConfirmPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            }
            className="pr-10"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />

          <PasswordChecklist value={password} />

          <Button
            type="submit"
            isLoading={loading}
            variant="primary"
            size="lg"
            className="w-full"
            rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            disabled={loading}
          >
            Update password
          </Button>

          <button
            type="button"
            onClick={() => {
              setError('');
              setStep('code');
            }}
            className="w-full py-2 text-xs font-semibold text-warm-600 transition-colors hover:text-forest-800"
          >
            Back to the code
          </button>
        </form>

        <BackToSignIn />
      </div>
    );
  }

  return (
    <div className="w-full space-y-5 animate-in fade-in duration-300">
      <RecoveryProgress step="email" />

      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
          Step 1 of 3 · Password recovery
        </p>
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
          Reset your password
        </h1>
        <p className="text-sm leading-relaxed text-warm-600">
          Enter the email linked to your SchooMA account. We&apos;ll send a
          5-digit verification code, not a link, then you choose a
          new password.
        </p>
      </div>

      <form onSubmit={handleEmailSubmit} className="space-y-5" noValidate>
        {error && (
          <Alert type="error" title="Could not send the code">
            {error}
          </Alert>
        )}

        <Input
          label="Email address"
          type="email"
          required
          autoComplete="email"
          placeholder="name@school.edu.gh"
          leftIcon={<Mail className="h-4 w-4" />}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError('');
          }}
        />

        <Button
          type="submit"
          isLoading={loading}
          variant="primary"
          size="lg"
          className="w-full"
          rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          disabled={loading}
        >
          Send verification code
        </Button>
      </form>

      <div className="rounded-lg border border-warm-200 bg-ivory-100 px-4 py-3">
        <p className="flex items-start gap-2 text-xs leading-relaxed text-warm-600">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-forest-700"
            aria-hidden="true"
          />
          The code expires in 5 minutes and can only be used once. Your password
          stays unchanged until you enter the code and choose a new one.
        </p>
      </div>

      <BackToSignIn />
    </div>
  );
}
