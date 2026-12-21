"use client";

import React, { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Shared field chrome for every form control.
 *
 * Input, Select and Textarea previously each rendered their own label, error
 * and helper markup with three different type styles. They now delegate to
 * this component so a field looks and behaves identically everywhere, and so
 * the label/control/message relationship is wired up for assistive tech in one
 * place.
 */

export interface FieldProps {
  /** Visible label. Omit only when the control has its own aria-label. */
  label?: React.ReactNode;
  /** Renders the required marker and sets aria-required on the control. */
  required?: boolean;
  error?: string;
  helperText?: React.ReactNode;
  /** Extra content rendered under the label, e.g. a "forgot password" link. */
  labelAction?: React.ReactNode;
  className?: string;
  /** Id of the control this field wraps. Generated when not supplied. */
  htmlFor?: string;
  /** Id of the message element, so the control can reference it. */
  describedBy?: string;
  children: (ids: {
    id: string;
    describedBy?: string;
    invalid: boolean;
    required: boolean;
  }) => React.ReactNode;
}

export function Field({
  label,
  required,
  error,
  helperText,
  labelAction,
  className,
  htmlFor,
  describedBy,
  children,
}: FieldProps) {
  const generatedId = useId();
  const controlId = htmlFor || `field-${generatedId.replace(/:/g, "")}`;
  const messageId = error ? `${controlId}-error` : helperText ? `${controlId}-hint` : undefined;
  const resolvedDescribedBy = [describedBy, messageId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("flex w-full flex-col gap-1.5", className)}>
      {(label || labelAction) && (
        <div className="flex items-baseline justify-between gap-3">
          {label ? (
            <label
              htmlFor={controlId}
              className="text-sm font-medium leading-none text-foreground"
            >
              {label}
              {required && (
                <span className="ml-0.5 text-destructive" aria-hidden="true">
                  *
                </span>
              )}
            </label>
          ) : (
            <span />
          )}
          {labelAction && <div className="shrink-0 text-xs">{labelAction}</div>}
        </div>
      )}

      {children({
        id: controlId,
        describedBy: resolvedDescribedBy,
        invalid: Boolean(error),
        required: Boolean(required),
      })}

      {error ? (
        <p id={messageId} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : helperText ? (
        <p id={messageId} className="text-xs text-muted-foreground">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Shared control surface for text inputs, selects and textareas.
 * Exported so bespoke controls (date, file, combobox) stay visually identical.
 */
export const controlClassName = cn(
  "w-full rounded-control border border-input bg-card text-sm text-foreground",
  "placeholder:text-muted-foreground",
  "transition-colors duration-150",
  "focus-visible:border-ring focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/25",
  "disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground",
  "read-only:bg-muted/60",
);

/** Height shared by every single-line control. */
export const controlHeightClassName = "h-10";

/** Error styling layered on top of `controlClassName`. */
export const controlErrorClassName =
  "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/25";
