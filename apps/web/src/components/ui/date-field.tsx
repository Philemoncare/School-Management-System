"use client";

import React from "react";
import { Calendar, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Field,
  controlClassName,
  controlErrorClassName,
  controlHeightClassName,
} from "./field";

export interface DateFieldProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "onChange" | "value"> {
  label?: React.ReactNode;
  /** ISO date string (`yyyy-mm-dd`), as produced by the native control. */
  value?: string;
  onChange?: (value: string) => void;
  error?: string;
  helperText?: React.ReactNode;
  /** Lowest selectable date, `yyyy-mm-dd`. */
  min?: string;
  /** Highest selectable date, `yyyy-mm-dd`. */
  max?: string;
}

/**
 * Date input with the shared field chrome.
 *
 * The native date control is used deliberately: it is keyboard accessible,
 * localised by the browser, and works on touch devices without a second
 * implementation to keep in sync.
 */
export function DateField({
  label,
  value = "",
  onChange,
  error,
  helperText,
  min,
  max,
  required,
  disabled,
  id,
  className,
  ...props
}: DateFieldProps) {
  return (
    <Field
      label={label}
      required={required}
      error={error}
      helperText={helperText}
      htmlFor={id}
    >
      {({ id: fieldId, describedBy, invalid, required: isRequired }) => (
        <div className="relative">
          <Calendar
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            {...props}
            id={fieldId}
            type="date"
            value={value}
            min={min}
            max={max}
            disabled={disabled}
            required={isRequired}
            aria-required={isRequired || undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(event) => onChange?.(event.target.value)}
            className={cn(
              controlClassName,
              controlHeightClassName,
              "pl-9 pr-9",
              "[&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60",
              error && controlErrorClassName,
              className
            )}
          />
          {value && !disabled && (
            <button
              type="button"
              onClick={() => onChange?.("")}
              className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
              aria-label="Clear date"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </Field>
  );
}
