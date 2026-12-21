"use client";

import React, { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant =
  | "neutral"
  | "brand"
  | "secondary"
  | "info"
  | "success"
  | "warning"
  | "error"
  | "outline"
  /** @deprecated Use `brand`. */
  | "default"
  /** @deprecated Use `error`. */
  | "destructive";

interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
}

const variants: Record<BadgeVariant, string> = {
  neutral: "border-border bg-muted text-muted-foreground",
  brand: "border-transparent bg-primary text-primary-foreground",
  default: "border-transparent bg-primary text-primary-foreground",
  secondary: "border-transparent bg-secondary text-secondary-foreground",
  info: "border-info-200 bg-info-50 text-info-700",
  success: "border-success-200 bg-success-50 text-success-700",
  warning: "border-warning-200 bg-warning-50 text-warning-800",
  error: "border-danger-200 bg-danger-50 text-danger-700",
  destructive: "border-danger-200 bg-danger-50 text-danger-700",
  outline: "border-input bg-transparent text-foreground",
};

export function Badge({ children, variant = "neutral", className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex select-none items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium leading-tight",
        variants[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

const STATUS_VARIANTS: Record<string, BadgeVariant> = {
  ACTIVE: "success",
  APPROVED: "success",
  COMPLETED: "success",
  CONFIRMED: "success",
  DELIVERED: "success",
  PAID: "success",
  PRESENT: "success",
  PUBLISHED: "success",
  RESOLVED: "success",
  SENT: "success",
  SUCCESS: "success",
  VERIFIED: "success",

  DRAFT: "neutral",
  INACTIVE: "neutral",
  ARCHIVED: "neutral",
  CLOSED: "neutral",
  NOT_APPLICABLE: "neutral",

  PENDING: "warning",
  PENDING_APPROVAL: "warning",
  IN_PROGRESS: "warning",
  PROCESSING: "warning",
  PARTIAL: "warning",
  LATE: "warning",
  TRIALING: "warning",
  UNDER_REVIEW: "warning",

  CANCELLED: "error",
  EXPIRED: "error",
  FAILED: "error",
  OVERDUE: "error",
  REJECTED: "error",
  SUSPENDED: "error",
  ABSENT: "error",
  DEFAULTED: "error",
  ERROR: "error",
};

/**
 * Maps a domain status string to a badge colour, so the same status does not
 * appear green on one screen and grey on another. Unknown values fall back to
 * neutral and are humanised for display.
 */
export function statusVariant(status: string | null | undefined): BadgeVariant {
  if (!status) return "neutral";
  return STATUS_VARIANTS[status.trim().toUpperCase().replace(/[\s-]+/g, "_")] ?? "neutral";
}

export function humanizeStatus(status: string | null | undefined): string {
  if (!status) return "-";
  return status
    .trim()
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .replace(/^\w/, (char) => char.toUpperCase());
}

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string | null | undefined;
  label?: ReactNode;
  className?: string;
}) {
  return (
    <Badge variant={statusVariant(status)} className={className}>
      {label ?? humanizeStatus(status)}
    </Badge>
  );
}
