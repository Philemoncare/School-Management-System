"use client";

import React, { ReactNode } from "react";
import { AlertCircle, CheckCircle, Info, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

export type AlertType = "info" | "success" | "warning" | "error";

interface AlertProps {
  type?: AlertType;
  title?: string;
  children: ReactNode;
  className?: string;
  /** Render as a compact single-line notice without a leading icon. */
  compact?: boolean;
}

const styles: Record<AlertType, { wrapper: string; icon: ReactNode }> = {
  info: {
    wrapper: "border-info-200 bg-info-50 text-info-900",
    icon: <Info className="h-5 w-5 shrink-0 text-info-600" aria-hidden="true" />,
  },
  success: {
    wrapper: "border-success-200 bg-success-50 text-success-900",
    icon: <CheckCircle className="h-5 w-5 shrink-0 text-success-600" aria-hidden="true" />,
  },
  warning: {
    wrapper: "border-warning-200 bg-warning-50 text-warning-900",
    icon: <AlertTriangle className="h-5 w-5 shrink-0 text-warning-600" aria-hidden="true" />,
  },
  error: {
    wrapper: "border-danger-200 bg-danger-50 text-danger-900",
    icon: <AlertCircle className="h-5 w-5 shrink-0 text-danger-600" aria-hidden="true" />,
  },
};

export function Alert({
  type = "info",
  title,
  children,
  className,
  compact = false,
}: AlertProps) {
  const style = styles[type];

  return (
    <div
      role={type === "error" || type === "warning" ? "alert" : "status"}
      className={cn(
        "flex gap-3 rounded-surface border text-sm leading-relaxed",
        compact ? "px-3 py-2" : "p-4",
        style.wrapper,
        className
      )}
    >
      {!compact && style.icon}
      <div className="flex min-w-0 flex-col gap-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className="text-sm leading-relaxed opacity-90">{children}</div>
      </div>
    </div>
  );
}
