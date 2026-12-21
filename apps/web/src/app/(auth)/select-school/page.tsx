'use client';

import React from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/auth-context';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Loader2,
  LogOut,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';

function formatStatus(status?: string) {
  if (!status) return '';
  return status
    .split('_')
    .filter(Boolean)
    .map((word) => word[0] + word.slice(1).toLowerCase())
    .join(' ');
}

export default function SelectSchoolPage() {
  const { user, loading, selectSchool, logout, activeSchoolId } = useAuth();
  const memberships = user?.memberships || [];

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-warm-600">
        <Loader2 className="h-7 w-7 animate-spin text-forest-700" aria-hidden="true" />
        Loading your workspaces…
      </div>
    );
  }

  if (!user || memberships.length === 0) {
    return (
      <div className="w-full space-y-6 text-center animate-in fade-in duration-300">
        <div className="space-y-3">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-sage-200 bg-sage-50 text-forest-700">
            <Building2 className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
            Workspaces
          </p>
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
            No school workspace is linked to this account
          </h1>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-warm-600">
            Ask your school administrator for an invitation, or create a workspace
            if you are setting up a new school.
          </p>
        </div>
        <div className="grid gap-2.5">
          <Link
            href="/login"
            className={buttonVariants({ variant: 'primary', size: 'lg', fullWidth: true })}
          >
            Sign in with another account
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/register-school"
            className={buttonVariants({ variant: 'outline', size: 'lg', fullWidth: true })}
          >
            Create a school workspace
          </Link>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="mx-auto inline-flex items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold text-warm-600 transition-colors hover:text-danger-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div className="w-full space-y-5 animate-in fade-in duration-300">
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
          Choose a workspace
        </p>
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-charcoal-950">
          Which school are you working in?
        </h1>
        <p className="text-sm leading-relaxed text-warm-600">
          Your account belongs to more than one school. Choose where you want to
          work today - you can switch again later.
        </p>
      </div>

      <div className="grid gap-3">
        {memberships.map((m: any) => {
          const schoolId = m.school?.id || m.schoolId;
          const isSelected = schoolId === activeSchoolId;
          const status = formatStatus(m.status);
          return (
            <button
              key={schoolId || m.id}
              type="button"
              onClick={() => selectSchool(schoolId)}
              className={`group flex w-full items-center justify-between gap-4 rounded-surface border p-4 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                isSelected
                  ? 'border-forest-600 bg-sage-50'
                  : 'border-warm-200 bg-card hover:border-forest-400 hover:bg-ivory-50'
              }`}
            >
              <span className="flex min-w-0 items-center gap-3.5">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                    isSelected
                      ? 'bg-forest-800 text-ivory-50'
                      : 'bg-sage-50 text-forest-700 group-hover:bg-sage-100'
                  }`}
                >
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-charcoal-950">
                      {m.school?.name || 'School workspace'}
                    </span>
                    {isSelected && (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-forest-700"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-xs font-medium text-warm-600">
                    {[m.school?.code, status].filter(Boolean).join(' · ') ||
                      'School workspace'}
                  </span>
                </span>
              </span>
              <ArrowRight
                className={`h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 ${
                  isSelected
                    ? 'text-forest-700'
                    : 'text-warm-400 group-hover:text-forest-700'
                }`}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-2 border-t border-warm-200 pt-4">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void logout()}
          leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
          className="text-warm-600 hover:text-danger-700"
        >
          Sign out and use another account
        </Button>
      </div>
    </div>
  );
}
