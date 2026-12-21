"use client";

import React, { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface CardProps {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  hoverable?: boolean;
  /**
   * `default` is the standard raised surface. `plain` drops the shadow for
   * dense layouts - use it for tables and lists that should not read as cards.
   */
  variant?: "default" | "plain";
}

export function Card({
  children,
  className,
  onClick,
  hoverable = false,
  variant = "default",
}: CardProps) {
  const interactive = Boolean(onClick) || hoverable;

  return (
    <div
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cn(
        "overflow-hidden rounded-surface border border-border bg-card text-card-foreground transition-colors duration-150",
        variant === "default" ? "shadow-surface" : "shadow-none",
        interactive && "cursor-pointer hover:border-warm-300",
        onClick &&
          "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        className
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-1 p-4 sm:p-5", className)}>{children}</div>;
}

export function CardTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h3 className={cn("text-base font-semibold leading-snug tracking-tight text-foreground", className)}>
      {children}
    </h3>
  );
}

export function CardDescription({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-sm leading-relaxed text-muted-foreground", className)}>{children}</p>;
}

export function CardContent({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("p-4 pt-0 sm:p-5 sm:pt-0", className)}>{children}</div>;
}

export function CardFooter({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 p-4 pt-0 sm:p-5 sm:pt-0", className)}>{children}</div>
  );
}
