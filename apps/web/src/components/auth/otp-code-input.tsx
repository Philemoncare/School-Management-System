'use client';

import React, { useId, useRef } from 'react';
import { cn } from '@/lib/utils';

interface OtpCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  length?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
  error?: string;
  /** Helper copy under the boxes. Defaults to a generic length-aware hint. */
  hint?: React.ReactNode;
}

export function OtpCodeInput({
  value,
  onChange,
  onComplete,
  length = 5,
  disabled = false,
  autoFocus = false,
  label = 'Verification code',
  error,
  hint,
}: OtpCodeInputProps) {
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const generatedId = useId().replace(/:/g, '');
  const labelId = `otp-label-${generatedId}`;
  const hintId = `otp-hint-${generatedId}`;
  const digits = Array.from({ length }, (_, index) => value[index] || '');

  const setDigit = (index: number, digit: string) => {
    const next = digits.slice();
    next[index] = digit;
    onChange(next.join('').slice(0, length));
  };

  const focusInput = (index: number) => {
    const target = Math.max(0, Math.min(length - 1, index));
    inputs.current[target]?.focus();
    inputs.current[target]?.select();
  };

  const handleChange = (index: number, rawValue: string) => {
    const cleaned = rawValue.replace(/\D/g, '');
    if (!cleaned) {
      setDigit(index, '');
      return;
    }

    const next = digits.slice();
    for (let offset = 0; offset < cleaned.length && index + offset < length; offset += 1) {
      next[index + offset] = cleaned[offset];
    }
    const nextCode = next.join('').slice(0, length);
    onChange(nextCode);

    const nextIndex = Math.min(length - 1, index + cleaned.length);
    focusInput(nextIndex);

    // Auto-submit when all digits are filled
    if (onComplete && nextCode.length === length) {
      onComplete(nextCode);
    }
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      event.preventDefault();
      if (digits[index]) {
        setDigit(index, '');
        return;
      }
      if (index > 0) {
        const next = digits.slice();
        next[index - 1] = '';
        onChange(next.join('').slice(0, length));
        focusInput(index - 1);
      }
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusInput(index - 1);
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusInput(index + 1);
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
    if (!pasted) return;
    onChange(pasted);
    focusInput(pasted.length - 1);
    if (onComplete && pasted.length === length) {
      onComplete(pasted);
    }
  };

  return (
    <div className="space-y-2">
      <p
        id={labelId}
        className="text-sm font-medium leading-none text-foreground"
      >
        {label}
      </p>
      <div
        className="flex items-center justify-center gap-2 sm:gap-2.5"
        role="group"
        aria-labelledby={labelId}
      >
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(element) => {
              inputs.current[index] = element;
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={1}
            value={digit}
            disabled={disabled}
            autoFocus={autoFocus && index === 0}
            onChange={(event) => handleChange(index, event.target.value)}
            onKeyDown={(event) => handleKeyDown(index, event)}
            onPaste={handlePaste}
            onFocus={(event) => event.target.select()}
            aria-label={`Digit ${index + 1} of ${length}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? hintId : hint ? hintId : undefined}
            className={cn(
              'h-12 w-10 rounded-control border bg-card text-center font-sans text-xl font-semibold text-charcoal-950 shadow-xs outline-hidden transition-colors sm:h-14 sm:w-12 sm:text-2xl',
              'border-input focus:border-forest-600 focus:ring-2 focus:ring-forest-600/20',
              digit && 'border-forest-400 bg-sage-50',
              error && 'border-danger-500 focus:border-danger-500 focus:ring-danger-500/20',
              disabled && 'cursor-not-allowed opacity-60',
            )}
          />
        ))}
      </div>
      {error ? (
        <p
          id={hintId}
          role="alert"
          className="text-center text-xs font-medium text-danger-600"
        >
          {error}
        </p>
      ) : (
        <p id={hintId} className="text-center text-xs text-muted-foreground">
          {hint ?? `Enter the ${length}-digit code we sent you. It expires in 5 minutes.`}
        </p>
      )}
    </div>
  );
}
