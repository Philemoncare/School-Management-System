'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { Input } from '@/components/ui/input';
import { Button, buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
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

function AcceptInviteContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [loading, setLoading] = useState(true);
  const [invitation, setInvitation] = useState<any>(null);
  const [error, setError] = useState('');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let active = true;

    if (!token) {
      setError('This invitation link is missing its token. Ask your school administrator for a new invitation.');
      setLoading(false);
      return;
    }

    setLoading(true);
    apiFetch(`/auth/invite/details?token=${encodeURIComponent(token)}`)
      .then((data) => {
        if (active) setInvitation(data);
      })
      .catch((err) => {
        if (active) {
          setError(err?.message || 'This invitation was not found or has expired.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError('');

    if (!firstName.trim() || !lastName.trim()) {
      setFormError('Enter your first and last name.');
      return;
    }
    const problem = passwordProblem(password);
    if (problem) {
      setFormError(`Password does not meet all requirements. ${problem}`);
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/auth/invite/accept', {
        method: 'POST',
        body: JSON.stringify({
          token,
          password,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
        }),
      });
      setSuccess(true);
    } catch (err: any) {
      setFormError(err?.message || 'We could not accept this invitation. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-warm-600">
        <Loader2 className="h-7 w-7 animate-spin text-forest-700" aria-hidden="true" />
        Checking your invitation…
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full space-y-6 text-center animate-in fade-in duration-300">
        <div className="space-y-3">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-danger-200 bg-danger-50 text-danger-600">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-danger-700">
            Invitation unavailable
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
            This invitation cannot be used
          </h1>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-warm-600">{error}</p>
        </div>
        <Link
          href="/login"
          className={buttonVariants({ variant: 'primary', size: 'lg', fullWidth: true })}
        >
          Return to sign in
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <BackToSignIn />
      </div>
    );
  }

  if (success) {
    return (
      <div className="w-full space-y-6 text-center animate-in fade-in duration-300">
        <div className="space-y-3">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-sage-200 bg-sage-50 text-forest-700">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-success-700">
            Invitation accepted
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
            Welcome to {invitation?.school?.name || 'your school workspace'}
          </h1>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-warm-600">
            Your account is ready and linked to this school workspace. Sign in
            with your password and a fresh 5-digit code.
          </p>
        </div>
        <Link
          href="/login"
          className={buttonVariants({ variant: 'primary', size: 'lg', fullWidth: true })}
        >
          Sign in to workspace
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full space-y-5 animate-in fade-in duration-300">
      <div className="space-y-2">
        <span className="inline-flex items-center gap-2 rounded-full border border-sage-200 bg-sage-50 px-3 py-1 text-xs font-semibold text-forest-800">
          <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
          {invitation?.school?.name || 'School workspace'}
        </span>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
          School invitation
        </p>
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
          Join your school workspace
        </h1>
        <p className="text-sm leading-relaxed text-warm-600">
          You have been invited as{' '}
          <span className="font-semibold text-charcoal-900">
            {invitation?.role?.name || invitation?.role || 'a staff member'}
          </span>
          . Confirm your name and choose a password to activate your account.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        {formError && (
          <Alert type="error" title="Could not join workspace">
            {formError}
          </Alert>
        )}

        <Input
          label="Email address"
          type="email"
          value={invitation?.email || ''}
          disabled
          readOnly
          leftIcon={<Mail className="h-4 w-4" />}
          helperText="This is the address your invitation was sent to."
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="First name"
            required
            placeholder="e.g. Ama"
            value={firstName}
            onChange={(e) => {
              setFirstName(e.target.value);
              setFormError('');
            }}
            autoComplete="given-name"
          />
          <Input
            label="Last name"
            required
            placeholder="e.g. Mensah"
            value={lastName}
            onChange={(e) => {
              setLastName(e.target.value);
              setFormError('');
            }}
            autoComplete="family-name"
          />
        </div>

        <Input
          label="Create a password"
          type={showPassword ? 'text' : 'password'}
          required
          autoComplete="new-password"
          placeholder="At least 12 characters"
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
            setFormError('');
          }}
        />

        <Input
          label="Confirm password"
          type={showConfirmPassword ? 'text' : 'password'}
          required
          autoComplete="new-password"
          placeholder="Re-enter the password"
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
            setFormError('');
          }}
        />

        <PasswordChecklist value={password} />

        <Button
          type="submit"
          isLoading={submitting}
          variant="primary"
          size="lg"
          className="w-full"
          rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          disabled={submitting}
        >
          Join workspace
        </Button>
      </form>

      <p className="text-center text-xs leading-relaxed text-warm-500">
        By joining, you agree to SchooMA&apos;s{' '}
        <Link
          href="/terms"
          className="font-semibold text-forest-800 underline decoration-warm-300 underline-offset-2 hover:text-forest-950"
        >
          Terms of Service
        </Link>{' '}
        and{' '}
        <Link
          href="/privacy"
          className="font-semibold text-forest-800 underline decoration-warm-300 underline-offset-2 hover:text-forest-950"
        >
          Privacy Policy
        </Link>
        .
      </p>

      <BackToSignIn />
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-warm-600">
          <Loader2 className="h-7 w-7 animate-spin text-forest-700" aria-hidden="true" />
          Loading invitation…
        </div>
      }
    >
      <AcceptInviteContent />
    </Suspense>
  );
}
