'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface PasswordRule {
  id: string;
  label: string;
  met: boolean;
}

/** Mirrors the password policy enforced by the API DTOs. */
export function getPasswordRules(value: string): PasswordRule[] {
  return [
    {
      id: 'length',
      label: 'At least 12 characters',
      met: value.length >= 12,
    },
    {
      id: 'case',
      label: 'Uppercase and lowercase letters',
      met: /[a-z]/.test(value) && /[A-Z]/.test(value),
    },
    {
      id: 'number',
      label: 'At least one number',
      met: /[0-9]/.test(value),
    },
    {
      id: 'symbol',
      label: 'At least one special character',
      met: /[^a-zA-Z0-9]/.test(value),
    },
  ];
}

export function isPasswordValid(value: string): boolean {
  return getPasswordRules(value).every((rule) => rule.met);
}

/** First unmet requirement, phrased as a corrective message. */
export function passwordProblem(value: string): string {
  if (value.length < 12) return 'Use at least 12 characters.';
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value)) {
    return 'Include both uppercase and lowercase letters.';
  }
  if (!/[0-9]/.test(value)) return 'Include at least one number.';
  if (!/[^a-zA-Z0-9]/.test(value)) return 'Include at least one special character.';
  return '';
}

/**
 * Shared password requirements panel used by registration, password reset and
 * invitation acceptance so every form communicates the same four rules.
 */
export function PasswordChecklist({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const rules = getPasswordRules(value);
  const metCount = rules.filter((rule) => rule.met).length;
  const allMet = metCount === rules.length;

  return (
    <div
      className={cn(
        'rounded-lg border border-warm-200 bg-ivory-50 p-3.5',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-charcoal-800">
          Password requirements
        </p>
        <p
          className={cn(
            'text-[11px] font-semibold',
            allMet ? 'text-success-700' : 'text-warm-600',
          )}
          aria-live="polite"
        >
          {value
            ? allMet
              ? 'All requirements met'
              : `${metCount} of ${rules.length} met`
            : `${rules.length} requirements`}
        </p>
      </div>

      <div className="mt-2 flex h-1.5 gap-1.5" aria-hidden="true">
        {rules.map((rule) => (
          <span
            key={rule.id}
            className={cn(
              'flex-1 rounded-full transition-colors',
              rule.met ? 'bg-forest-600' : 'bg-warm-200',
            )}
          />
        ))}
      </div>

      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {rules.map((rule) => (
          <li
            key={rule.id}
            className={cn(
              'flex items-start gap-1.5 text-[11px] leading-snug',
              rule.met ? 'font-medium text-forest-800' : 'text-warm-600',
            )}
          >
            <span
              className={cn(
                'mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border',
                rule.met
                  ? 'border-forest-600 bg-forest-600 text-ivory-50'
                  : 'border-warm-300 bg-card',
              )}
              aria-hidden="true"
            >
              {rule.met && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
            </span>
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
