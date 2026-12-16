"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import {
  Field,
  controlClassName,
  controlErrorClassName,
} from "./field";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, error, helperText, id, required, ...props }, ref) => {
    return (
      <Field
        label={label}
        required={required}
        error={error}
        helperText={helperText}
        htmlFor={id}
      >
        {({ id: fieldId, describedBy, invalid, required: isRequired }) => (
          <textarea
            id={fieldId}
            ref={ref}
            required={isRequired}
            aria-required={isRequired || undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={cn(
              controlClassName,
              "min-h-[88px] px-3 py-2",
              error && controlErrorClassName,
              className
            )}
            {...props}
          />
        )}
      </Field>
    );
  }
);
Textarea.displayName = "Textarea";

export { Textarea };
