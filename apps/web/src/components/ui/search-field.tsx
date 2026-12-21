"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Field, controlClassName, controlHeightClassName } from "./field";

/**
 * Search input with a leading icon, a clear button and optional debouncing.
 *
 * Use this instead of a bare `<input type="search">` so the affordances
 * (icon, clear, placeholder rhythm, focus ring) match every other search box
 * in the product.
 */

export interface SearchFieldProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> {
  label?: React.ReactNode;
  value?: string;
  /** Called on every keystroke when `debounceMs` is 0, otherwise after the pause. */
  onValueChange?: (value: string) => void;
  /** Milliseconds to wait before emitting. 0 emits immediately. */
  debounceMs?: number;
  placeholder?: string;
  /** Keyboard hint rendered at the trailing edge, e.g. "Ctrl K". */
  shortcut?: string;
  /** Render the field at full width of its container. Defaults to true. */
  fullWidth?: boolean;
  containerClassName?: string;
}

export function SearchField({
  label,
  value,
  onValueChange,
  debounceMs = 0,
  placeholder = "Search…",
  shortcut,
  fullWidth = true,
  containerClassName,
  className,
  id,
  ...props
}: SearchFieldProps) {
  const generatedId = useId();
  const inputId = id || `search-${generatedId.replace(/:/g, "")}`;
  const [internal, setInternal] = useState(value ?? "");
  const isControlled = value !== undefined;
  const current = isControlled ? value : internal;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (isControlled) setInternal(value ?? "");
  }, [isControlled, value]);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function emit(next: string) {
    if (!isControlled) setInternal(next);
    if (!onValueChange) return;

    if (!debounceMs) {
      onValueChange(next);
      return;
    }

    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onValueChange(next), debounceMs);
  }

  const inputElement = (
    <div className={cn("relative", fullWidth ? "w-full" : "w-auto", !label && containerClassName)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        id={inputId}
        type="search"
        value={current}
        placeholder={placeholder}
        onChange={(event) => emit(event.target.value)}
        className={cn(
          controlClassName,
          controlHeightClassName,
          "pl-9 pr-9 w-full",
          // The native clear affordance duplicates our own button.
          "[&::-webkit-search-cancel-button]:appearance-none",
          className
        )}
        {...props}
      />
      {current ? (
        <button
          type="button"
          onClick={() => emit("")}
          className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
          aria-label="Clear search"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : shortcut ? (
        <span className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground sm:inline-block">
          {shortcut}
        </span>
      ) : null}
    </div>
  );

  if (label) {
    return (
      <Field label={label} htmlFor={inputId} className={containerClassName}>
        {() => inputElement}
      </Field>
    );
  }

  return inputElement;
}
