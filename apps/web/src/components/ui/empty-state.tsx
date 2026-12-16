"use client";

import React, { ReactNode } from "react";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  title: string;
  description: string;
  icon?: ReactNode;
  actionButton?: ReactNode;
  className?: string;
}

/**
 * Empty state.
 *
 * Deliberately renders no container: a page that wants a bordered panel wraps
 * this in a `Card`. That keeps a list with no rows from looking like a large
 * empty card.
 */
export function EmptyState({
  title,
  description,
  icon,
  actionButton,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "mx-auto flex max-w-md flex-col items-center justify-center px-4 py-12 text-center",
        className
      )}
    >
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-surface bg-muted text-muted-foreground">
        {icon || <Inbox className="h-6 w-6" aria-hidden="true" />}
      </div>
      <h3 className="mb-1 text-base font-semibold tracking-tight text-foreground">{title}</h3>
      <p className="mb-6 text-sm leading-relaxed text-muted-foreground">{description}</p>
      {actionButton}
    </div>
  );
}
