"use client";

import React, { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Tooltip, TooltipPosition } from "./tooltip";
import { cn } from "@/lib/utils";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger"
  | "success"
  | "link"
  /** @deprecated Use `danger`. Kept so existing call sites keep working. */
  | "destructive";

export type ButtonSize = "xs" | "sm" | "md" | "lg" | "icon";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children?: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and blocks interaction, which also prevents double submits. */
  isLoading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  className?: string;
  /** Stretch to the width of the parent. */
  fullWidth?: boolean;
  tooltip?: string | ReactNode;
  tooltipPosition?: TooltipPosition;
  tooltipDescription?: string;
  tooltipShortcut?: string;
}

const baseStyles =
  "inline-flex touch-manipulation select-none items-center justify-center rounded-control font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50";

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground shadow-surface hover:bg-forest-800",
  secondary:
    "bg-secondary text-secondary-foreground hover:bg-sage-300/70",
  outline:
    "border border-input bg-card text-foreground shadow-surface hover:border-warm-400 hover:bg-muted",
  ghost: "text-foreground hover:bg-muted",
  danger: "bg-destructive text-destructive-foreground shadow-surface hover:bg-danger-700",
  destructive:
    "bg-destructive text-destructive-foreground shadow-surface hover:bg-danger-700",
  success: "bg-success-600 text-white shadow-surface hover:bg-success-700",
  link: "h-auto min-h-0 rounded-none p-0 text-primary underline-offset-4 hover:underline",
};

const sizeStyles: Record<ButtonSize, string> = {
  xs: "h-8 gap-1.5 px-2.5 text-xs",
  sm: "h-9 gap-2 px-3 text-sm",
  md: "h-10 gap-2 px-4 text-sm",
  lg: "h-11 gap-2 px-5 text-base",
  icon: "h-10 w-10",
};

/**
 * Shared button classes so links that navigate can look and focus like a
 * button without nesting a `<button>` inside an `<a>`.
 */
export function buttonVariants({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
} = {}) {
  return cn(
    baseStyles,
    variantStyles[variant],
    sizeStyles[size],
    fullWidth && "w-full",
    className
  );
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  disabled,
  isLoading,
  leftIcon,
  rightIcon,
  onClick,
  className = "",
  type = "button",
  fullWidth = false,
  tooltip,
  tooltipPosition = "top",
  tooltipDescription,
  tooltipShortcut,
  title,
  ...props
}: ButtonProps) {
  const tooltipText = tooltip || title;

  const buttonElement = (
    <button
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      onClick={onClick}
      className={buttonVariants({
        variant,
        size,
        fullWidth,
        className,
      })}
      {...props}
    >
      {isLoading ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span className="sr-only">Working…</span>
        </>
      ) : (
        <>
          {leftIcon && <span className="flex shrink-0">{leftIcon}</span>}
          {children}
          {rightIcon && <span className="flex shrink-0">{rightIcon}</span>}
        </>
      )}
    </button>
  );

  if (tooltipText) {
    return (
      <Tooltip
        content={tooltipText}
        position={tooltipPosition}
        description={tooltipDescription}
        shortcut={tooltipShortcut}
      >
        {buttonElement}
      </Tooltip>
    );
  }

  return buttonElement;
}
