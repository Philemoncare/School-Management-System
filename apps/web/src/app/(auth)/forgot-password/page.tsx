'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Mail,
  Lock,
  ArrowRight,
  ArrowLeft,
  CheckCircle,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { OtpCodeInput } from '@/components/auth/otp-code-input';
import { useOtpTimer } from '@/components/auth/use-otp-timer';
import { showFeedback } from '@/components/layout/global-feedback';

type Step = 'email' | 'code' | 'password' | 'done';
type OtpDelivery = 'sent' | 'pending' | 'failed' | 'skipped';

function readDelivery(value: unknown): OtpDelivery {
  return value === 'sent' || value === 'pending' || value === 'failed' || value === 'skipped'
    ? value
    : 'pending';
}

/** Measures the four rules the API enforces, so the UI can warn before submit. */
function passwordStrengthOf(value: string): number {
  let strength = 0;
  if (value.length >= 12) strength += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) strength += 1;
  if (/\d/.test(value)) strength += 1;
  if (/[^a-zA-Z\d]/.test(value)) strength += 1;
  return strength;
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
  const [passwordStrength, setPasswordStrength] = useState(0);
  const otpTimer = useOtpTimer();

  useEffect(() => {
    setPasswordStrength(passwordStrengthOf(password));
  }, [password]);

  // An unknown address is a dead end here, so after a moment to read the
  // explanation the user is taken to registration instead of being left on a
  // form that can never succeed.
  useEffect(() => {
    if (!noAccount) return;
    const timer = window.setTimeout(() => {
      window.location.href = `/register-school?email=${encodeURIComponent(email)}`;
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [noAccount]);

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
      setError('Please enter your institutional email address.');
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
    if (password.length < 12) {
      setError('Password must be at least 12 characters long.');
      return;
    }
    if (passwordStrength < 4) {
      setError('Password must include uppercase, lowercase, numbers and special characters.');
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
    setPasswordStrength(0);
  }

  if (noAccount) {
    return (
      <div className="text-center space-y-6 animate-in fade-in duration-300 py-2">
        <div className="mx-auto w-16 h-16 bg-warning-50 text-warning-600 rounded-2xl flex items-center justify-center">
          <ShieldAlert size={32} />
        </div>
        <div className="space-y-2">
          <h2 className="font-sans text-xl font-semibold text-charcoal-900">
            No account with that email
          </h2>
          <p className="text-sm font-medium text-warm-500 leading-relaxed px-2">
            We could not find a SchooMA account for{' '}
            <span className="font-bold text-charcoal-900">{email}</span>. A password
            reset only works for an address that already has an account.
          </p>
        </div>

        <div className="space-y-3">
          <Button
            variant="primary"
            size="lg"
            className="w-full rounded-2xl uppercase tracking-wide text-xs font-semibold py-3.5 bg-forest-700 hover:bg-forest-800 text-white"
            onClick={() =>
              (window.location.href = `/register-school?email=${encodeURIComponent(email)}`)
            }
            rightIcon={<ArrowRight size={18} />}
          >
            Create a school account
          </Button>
          <button
            type="button"
            onClick={resetFlow}
            className="w-full py-2 text-[11px] font-bold uppercase tracking-wide text-warm-500 transition-colors hover:text-forest-800"
          >
            Use a different email
          </button>
        </div>

        <p className="text-[11px] font-medium text-warm-400">
          Taking you to sign up in a moment…
        </p>
      </div>
    );
  }

  if (step === 'done') {
    return (
      <div className="text-center space-y-8 animate-in zoom-in-95 duration-500 py-4">
        <div className="mx-auto w-20 h-20 bg-sage-50 text-forest-600 rounded-3xl flex items-center justify-center shadow-inner">
          <CheckCircle size={44} />
        </div>
        <div className="space-y-3">
          <h2 className="font-sans text-2xl font-semibold tracking-tight text-charcoal-900">
            Password updated
          </h2>
          <p className="text-sm font-medium text-warm-500 leading-relaxed px-2">
            Your password has been changed. Sign in with the new password you just
            chose.
          </p>
        </div>
        <div className="pt-2">
          <Button
            variant="primary"
            size="lg"
            className="w-full rounded-2xl uppercase tracking-wide text-xs font-semibold"
            onClick={() => (window.location.href = '/login')}
          >
            Sign in with new password
          </Button>
        </div>
      </div>
    );
  }

  if (step === 'code') {
    return (
      <div className="space-y-6 animate-in fade-in duration-300">
        <div className="text-center space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
            Email verification
          </p>
          <h2 className="font-sans text-2xl font-semibold tracking-tight text-charcoal-900">
            Enter your reset code
          </h2>
          <p className="text-xs sm:text-sm font-medium text-warm-500">
            We sent a {codeLength}-digit code to{' '}
            <span className="font-bold text-charcoal-900">{maskedEmail}</span>. It
            expires in 5 minutes.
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

        <form onSubmit={handleCodeSubmit} className="space-y-5">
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
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span
              className={`text-[11px] font-bold uppercase tracking-wide ${
                otpTimer.expired ? 'text-danger-600' : 'text-warm-500'
              }`}
            >
              {otpTimer.expired
                ? 'Code expired'
                : `Expires in ${otpTimer.formattedExpiry}`}
            </span>
            <button
              type="button"
              onClick={() => requestCode(email, true)}
              disabled={resending || !otpTimer.canResend}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-forest-800 transition-colors hover:text-terracotta-600 disabled:cursor-not-allowed disabled:text-warm-400"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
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
            className="w-full rounded-2xl uppercase tracking-wide text-xs font-semibold shadow-lg shadow-forest-700/20 py-3.5 bg-forest-700 hover:bg-forest-800 text-white"
            rightIcon={<ArrowRight size={18} />}
            disabled={otpTimer.expired}
          >
            Continue
          </Button>

          <button
            type="button"
            onClick={resetFlow}
            className="w-full py-2 text-[11px] font-bold uppercase tracking-wide text-warm-500 transition-colors hover:text-forest-800"
          >
            Use a different email
          </button>
        </form>
      </div>
    );
  }

  if (step === 'password') {
    return (
      <div className="space-y-6 animate-in fade-in duration-300">
        <div className="text-center space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
            New password
          </p>
          <h2 className="font-sans text-2xl font-semibold tracking-tight text-charcoal-900">
            Choose a new password
          </h2>
          <p className="text-xs sm:text-sm font-medium text-warm-500">
            Use at least 12 characters with uppercase, lowercase, a number and a
            symbol.
          </p>
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-5" noValidate>
          {error && (
            <Alert type="error" title="Reset Failed">
              {error}
            </Alert>
          )}

          <Input
            label="New Password *"
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete="new-password"
            placeholder="Enter a strong password"
            leftIcon={<Lock size={18} />}
            rightIcon={
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="text-warm-400 hover:text-warm-600"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            }
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          <Input
            label="Confirm New Password *"
            type={showConfirmPassword ? 'text' : 'password'}
            required
            autoComplete="new-password"
            placeholder="Re-enter the new password"
            leftIcon={<Lock size={18} />}
            rightIcon={
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="text-warm-400 hover:text-warm-600"
                aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
              >
                {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            }
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />

          <div className="bg-ivory-50 border border-warm-200/80 rounded-2xl p-4 space-y-2">
            <div className="flex justify-between items-center text-xs font-bold">
              <span className="text-warm-400 uppercase tracking-wider text-[11px]">
                Password Strength
              </span>
              <span
                className={`uppercase font-semibold ${
                  passwordStrength <= 1
                    ? 'text-danger-500'
                    : passwordStrength === 2
                      ? 'text-warning-500'
                      : passwordStrength === 3
                        ? 'text-terracotta-600'
                        : 'text-forest-600'
                }`}
              >
                {passwordStrength <= 1
                  ? 'Weak'
                  : passwordStrength === 2
                    ? 'Moderate'
                    : passwordStrength === 3
                      ? 'Strong'
                      : 'Exceptional'}
              </span>
            </div>
            <div className="flex gap-1.5 h-1.5">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className={`flex-1 rounded-full transition-all duration-300 ${
                    passwordStrength >= i
                      ? passwordStrength <= 1
                        ? 'bg-danger-500'
                        : passwordStrength === 2
                          ? 'bg-warning-500'
                          : passwordStrength === 3
                            ? 'bg-terracotta-600'
                            : 'bg-forest-500'
                      : 'bg-warm-200'
                  }`}
                />
              ))}
            </div>
          </div>

          <Button
            type="submit"
            isLoading={loading}
            variant="primary"
            size="lg"
            className="w-full rounded-2xl uppercase tracking-wide text-xs font-semibold shadow-lg shadow-forest-700/20 py-3.5 bg-forest-700 hover:bg-forest-800 text-white"
            rightIcon={<ArrowRight size={18} />}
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
            className="w-full py-2 text-[11px] font-bold uppercase tracking-wide text-warm-500 transition-colors hover:text-forest-800"
          >
            Back to the code
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="text-center space-y-2">
        <h2 className="font-sans text-2xl font-semibold tracking-tight text-charcoal-900">
          Reset your password
        </h2>
        <p className="text-xs sm:text-sm font-medium text-warm-500">
          Enter the email linked to your SchooMA school account. We&apos;ll send a
          5-digit verification code — not a link — then you choose a new password.
        </p>
      </div>

      <form onSubmit={handleEmailSubmit} className="space-y-5" noValidate>
        {error && (
          <Alert type="error" title="Recovery Request Failed">
            {error}
          </Alert>
        )}

        <Input
          label="Work email *"
          type="email"
          required
          autoComplete="email"
          placeholder="name@school.edu"
          leftIcon={<Mail size={18} />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        <Button
          type="submit"
          isLoading={loading}
          variant="primary"
          size="lg"
          className="w-full rounded-2xl uppercase tracking-wide text-xs font-semibold shadow-lg shadow-forest-700/20 py-3.5 bg-forest-700 hover:bg-forest-800 text-white"
          rightIcon={<ArrowRight size={18} />}
          disabled={loading}
        >
          Send verification code
        </Button>
      </form>

      <div className="rounded-lg border border-warm-200 bg-ivory-100 px-4 py-3">
        <p className="flex items-start gap-2 text-[11px] leading-relaxed text-warm-600">
          <ShieldAlert size={14} className="mt-0.5 shrink-0 text-forest-700" />
          For your security, the code expires in 5 minutes and can only be used
          once. Your password stays unchanged until you enter the code and choose a
          new one.
        </p>
      </div>

      <div className="pt-4 text-center border-t border-warm-100">
        <Link
          href="/login"
          className="text-xs font-semibold text-warm-400 hover:text-charcoal-900 transition-colors uppercase tracking-wide inline-flex items-center gap-2"
        >
          <ArrowLeft size={16} /> Back to Sign In
        </Link>
      </div>
    </div>
  );
}
