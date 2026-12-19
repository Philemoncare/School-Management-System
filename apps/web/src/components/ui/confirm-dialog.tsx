"use client";

import React, { ReactNode, useEffect, useRef, useState } from "react";
import { Modal } from "./modal";
import { Button } from "./button";
import { Field, controlClassName, controlHeightClassName } from "./field";

export interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` for destructive actions such as delete, revoke or suspend. */
  variant?: "primary" | "danger";
  /** Disables the actions and shows a spinner on the confirm button. */
  isLoading?: boolean;
}

/**
 * Confirmation for actions that cannot be undone. Prefer this (or
 * `confirmAction`) over `window.confirm`, which blocks the main thread and
 * cannot be styled or translated consistently.
 */
export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "primary",
  isLoading = false,
}: ConfirmDialogProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={isLoading ? () => undefined : onClose}
      title={title}
      size="sm"
      hideCloseButton={isLoading}
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={isLoading}>
            {cancelLabel}
          </Button>
          <Button
            variant={variant === "danger" ? "danger" : "primary"}
            onClick={onConfirm}
            isLoading={isLoading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
    </Modal>
  );
}

export interface ConfirmActionOptions {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "primary" | "danger";
}

export interface PromptActionOptions {
  title: string;
  description?: ReactNode;
  label: string;
  placeholder?: string;
  defaultValue?: string;
  helperText?: ReactNode;
  required?: boolean;
  minLength?: number;
  minLengthMessage?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "primary" | "danger";
}

const CONFIRM_EVENT = "schoolma:confirm";
const PROMPT_EVENT = "schoolma:prompt";

/**
 * Promise-based confirmation backed by the app's Modal. Resolves `true` only
 * when the person explicitly confirms. `GlobalFeedback` mounts the single host
 * so any page can await a confirmation without duplicating dialog state.
 */
export function confirmAction(options: ConfirmActionOptions): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    window.dispatchEvent(
      new CustomEvent(CONFIRM_EVENT, { detail: { ...options, resolve } }),
    );
  });
}

/**
 * Promise-based text prompt for actions that require a reason. Resolves the
 * trimmed value, or `null` when cancelled.
 */
export function promptAction(options: PromptActionOptions): Promise<string | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  return new Promise<string | null>((resolve) => {
    window.dispatchEvent(
      new CustomEvent(PROMPT_EVENT, { detail: { ...options, resolve } }),
    );
  });
}

type PendingConfirm = ConfirmActionOptions & { resolve: (value: boolean) => void };
type PendingPrompt = PromptActionOptions & { resolve: (value: string | null) => void };

/** Host for `confirmAction`. Rendered once by the portal feedback layer. */
export function ConfirmHost() {
  const [request, setRequest] = useState<PendingConfirm | null>(null);
  const pendingRef = useRef<PendingConfirm | null>(null);

  useEffect(() => {
    const handleConfirm = (event: Event) => {
      const detail = (event as CustomEvent<PendingConfirm>).detail;
      if (!detail?.resolve) return;
      pendingRef.current?.resolve(false);
      pendingRef.current = detail;
      setRequest(detail);
    };
    window.addEventListener(CONFIRM_EVENT, handleConfirm);
    return () => {
      window.removeEventListener(CONFIRM_EVENT, handleConfirm);
      pendingRef.current?.resolve(false);
      pendingRef.current = null;
    };
  }, []);

  const finish = (result: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setRequest(null);
    current?.resolve(result);
  };

  return (
    <ConfirmDialog
      isOpen={Boolean(request)}
      title={request?.title ?? ""}
      description={request?.description}
      confirmLabel={request?.confirmLabel}
      cancelLabel={request?.cancelLabel}
      variant={request?.variant}
      onClose={() => finish(false)}
      onConfirm={() => finish(true)}
    />
  );
}

/** Host for `promptAction`. Rendered once by the portal feedback layer. */
export function PromptHost() {
  const [request, setRequest] = useState<PendingPrompt | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const pendingRef = useRef<PendingPrompt | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handlePrompt = (event: Event) => {
      const detail = (event as CustomEvent<PendingPrompt>).detail;
      if (!detail?.resolve) return;
      pendingRef.current?.resolve(null);
      pendingRef.current = detail;
      setRequest(detail);
      setValue(detail.defaultValue ?? "");
      setError(undefined);
    };
    window.addEventListener(PROMPT_EVENT, handlePrompt);
    return () => {
      window.removeEventListener(PROMPT_EVENT, handlePrompt);
      pendingRef.current?.resolve(null);
      pendingRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!request) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [request]);

  const finish = (result: string | null) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setRequest(null);
    setError(undefined);
    current?.resolve(result);
  };

  const submit = () => {
    if (!request) return;
    const trimmed = value.trim();
    if (request.required && !trimmed) {
      setError("This field is required.");
      inputRef.current?.focus();
      return;
    }
    const minLength = request.minLength ?? 0;
    if (minLength > 0 && trimmed.length < minLength) {
      setError(
        request.minLengthMessage ?? `Enter at least ${minLength} characters.`,
      );
      inputRef.current?.focus();
      return;
    }
    finish(trimmed);
  };

  return (
    <Modal
      isOpen={Boolean(request)}
      onClose={() => finish(null)}
      title={request?.title ?? ""}
      description={request?.description}
      size="sm"
      footerActions={
        <>
          <Button variant="outline" onClick={() => finish(null)}>
            {request?.cancelLabel ?? "Cancel"}
          </Button>
          <Button
            variant={request?.variant === "danger" ? "danger" : "primary"}
            onClick={submit}
          >
            {request?.confirmLabel ?? "Continue"}
          </Button>
        </>
      }
    >
      {request && (
        <Field
          label={request.label}
          required={request.required}
          error={error}
          helperText={request.helperText}
        >
          {({ id, describedBy, invalid, required }) => (
            <input
              ref={inputRef}
              id={id}
              type="text"
              value={value}
              placeholder={request.placeholder}
              onChange={(event) => {
                setValue(event.target.value);
                if (error) setError(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  submit();
                }
              }}
              aria-required={required || undefined}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              className={`${controlClassName} ${controlHeightClassName} px-3`}
            />
          )}
        </Field>
      )}
    </Modal>
  );
}
