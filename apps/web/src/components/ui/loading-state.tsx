"use client";

import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function SkeletonLine({ className }: { className?: string }) {
  return <div className={cn("h-4 w-full animate-pulse rounded-control bg-muted", className)} />;
}

export function SkeletonCircle({ className }: { className?: string }) {
  return (
    <div className={cn("h-10 w-10 shrink-0 animate-pulse rounded-full bg-muted", className)} />
  );
}

/** Inline spinner for buttons and toolbars. */
export function Spinner({ className }: { className?: string }) {
  return (
    <Loader2
      className={cn("h-4 w-4 animate-spin text-muted-foreground", className)}
      aria-hidden="true"
    />
  );
}

export function LoadingSpinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center"
    >
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

/** Placeholder matching the standard table geometry. */
export function SkeletonTable({ rows = 5 }: { rows?: number }) {
  return (
    <div
      aria-hidden="true"
      className="w-full overflow-hidden rounded-surface border border-border bg-card"
    >
      <div className="flex h-10 items-center gap-6 border-b border-border bg-muted/60 px-4">
        <SkeletonLine className="h-3 w-28" />
        <SkeletonLine className="h-3 w-24" />
        <SkeletonLine className="h-3 w-20" />
        <SkeletonLine className="ml-auto h-3 w-12" />
      </div>
      <div className="divide-y divide-border">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-6 px-4 py-3">
            <SkeletonLine className="h-3.5 w-1/3" />
            <SkeletonLine className="h-3.5 w-1/4" />
            <SkeletonLine className="h-3.5 w-1/6" />
            <SkeletonLine className="ml-auto h-3.5 w-12" />
          </div>
        ))}
      </div>
    </div>
  );
}
