"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export interface FilterBarProps {
  /** Filter controls: selects, search fields, date fields. */
  children: React.ReactNode;
  /** Number of filters currently applied, shown next to the reset action. */
  activeCount?: number;
  /** Omit to hide the reset action. */
  onReset?: () => void;
  resetLabel?: string;
  className?: string;
}

/**
 * Container for the filter controls above a table or list.
 *
 * It keeps the controls on one recessed surface with a consistent gap and puts
 * the reset action in a predictable place, so a page does not hand-roll its own
 * filter row.
 */
export function FilterBar({
  children,
  activeCount = 0,
  onReset,
  resetLabel = "Reset filters",
  className,
}: FilterBarProps) {
  return (
    <div
      role="group"
      aria-label="Filters"
      className={cn(
        "flex flex-col gap-3 rounded-surface border border-border bg-muted/40 p-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between",
        className
      )}
    >
      <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end min-w-0">
        {children}
      </div>

      {onReset && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onReset}
          disabled={activeCount === 0}
          className="shrink-0 self-start sm:self-end mb-0.5"
        >
          {resetLabel}
          {activeCount > 0 && (
            <span className="ml-1 text-muted-foreground">({activeCount})</span>
          )}
        </Button>
      )}
    </div>
  );
}
