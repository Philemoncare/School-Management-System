'use client';

import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Input } from '@/components/ui/input';
import { Button, buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  PasswordChecklist,
  passwordProblem,
} from '@/components/auth/password-checklist';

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

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      setError('This reset link is missing its token. Request a new reset code.');
      return;
    }
    const problem = passwordProblem(password);
    if (problem) {
      setError(`Password does not meet all requirements. ${problem}`);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      setSuccess(true);
      showFeedback('SUCCESS', 'Password updated');
    } catch (err: any) {
      setError(
        err?.message ||
          'We could not update your password. The reset link may have expired.',
      );
    } finally {
      setLoading(false);
    }
  }

  if (success) {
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
            Sign in with your new password. We will send a fresh 5-digit code to
            confirm the sign-in.
          </p>
        </div>
        <Link
          href="/login"
          className={buttonVariants({ variant: 'primary', size: 'lg', fullWidth: true })}
        >
          Sign in with new password
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="w-full space-y-6 text-center animate-in fade-in duration-300">
        <div className="space-y-3">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-danger-200 bg-danger-50 text-danger-600">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-danger-700">
            Reset link unavailable
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
            This reset link cannot be used
          </h1>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-warm-600">
            The link is missing its reset token or it was copied incompletely.
            Request a new reset code by email to continue.
          </p>
        </div>
        <Link
          href="/forgot-password"
          className={buttonVariants({ variant: 'primary', size: 'lg', fullWidth: true })}
        >
          Request a new reset code
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <BackToSignIn />
      </div>
    );
  }

  return (
    <div className="w-full space-y-5 animate-in fade-in duration-300">
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
          Password reset
        </p>
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
          Choose a new password
        </h1>
        <p className="text-sm leading-relaxed text-warm-600">
          Use at least 12 characters with uppercase, lowercase, a number and a
          special character. You will sign in with a fresh 5-digit code afterwards.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error && (
          <Alert type="error" title="Could not reset password">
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
              onClick={() => setShowPassword((current) => !current)}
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
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError('');
          }}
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
              onClick={() => setShowConfirmPassword((current) => !current)}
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
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            setError('');
          }}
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
      </form>

      <BackToSignIn />
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-warm-600">
          <div
            className="h-8 w-8 animate-spin rounded-full border-4 border-forest-600 border-t-transparent"
            aria-hidden="true"
          />
          Loading password reset…
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
