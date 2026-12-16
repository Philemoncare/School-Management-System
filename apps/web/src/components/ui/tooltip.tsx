"use client";

import React, { useState, useRef, useEffect, useId, ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export type TooltipPosition = "top" | "bottom" | "left" | "right";

export interface TooltipProps {
  content?: string | ReactNode;
  description?: string;
  badge?: string;
  shortcut?: string;
  position?: TooltipPosition;
  delay?: number;
  disabled?: boolean;
  /** Extra classes for the floating tooltip panel. */
  className?: string;
  /** Extra classes for the wrapper around `children`. */
  triggerClassName?: string;
  children: ReactNode;
}

export function Tooltip({
  content,
  description,
  badge,
  shortcut,
  position = "top",
  delay = 100,
  disabled = false,
  className = "",
  triggerClassName,
  children,
}: TooltipProps) {
  const [isVisible, setIsVisible] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const tooltipId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsVisible(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isVisible]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  if (!content || disabled) {
    return <>{children}</>;
  }

  const updateCoords = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const offset = 8;
    const padding = 12;
    const tooltipWidth = 220;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;

    let top = 0;
    let left = 0;

    if (position === "right") {
      top = rect.top + rect.height / 2;
      left = rect.right + offset;
    } else if (position === "left") {
      top = rect.top + rect.height / 2;
      left = rect.left - offset;
    } else if (position === "bottom") {
      top = rect.bottom + offset;
      left = rect.left + rect.width / 2;
    } else {
      top = rect.top - offset;
      left = rect.left + rect.width / 2;
    }

    if (position === "top" || position === "bottom") {
      const halfWidth = tooltipWidth / 2;
      left = Math.max(halfWidth + padding, Math.min(vw - halfWidth - padding, left));
    } else if (position === "right") {
      left = Math.min(vw - tooltipWidth - padding, left);
    } else if (position === "left") {
      left = Math.max(padding, left);
    }

    top = Math.max(padding, Math.min(vh - padding, top));

    setCoords({ top, left });
  };

  const handleMouseEnter = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    updateCoords();
    timeoutRef.current = setTimeout(() => {
      updateCoords();
      setIsVisible(true);
    }, delay);
  };

  const handleMouseLeave = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setIsVisible(false);
  };

  const translateClasses: Record<TooltipPosition, string> = {
    top: "-translate-x-1/2 -translate-y-full origin-bottom",
    bottom: "-translate-x-1/2 origin-top",
    left: "-translate-x-full -translate-y-1/2 origin-right",
    right: "-translate-y-1/2 origin-left",
  };

  const arrowClasses: Record<TooltipPosition, string> = {
    top: "top-full left-1/2 -translate-x-1/2 -mt-[5px] border-t-foreground border-x-transparent border-b-transparent",
    bottom: "bottom-full left-1/2 -translate-x-1/2 -mb-[5px] border-b-foreground border-x-transparent border-t-transparent",
    left: "left-full top-1/2 -translate-y-1/2 -ml-[5px] border-l-foreground border-y-transparent border-r-transparent",
    right: "right-full top-1/2 -translate-y-1/2 -mr-[5px] border-r-foreground border-y-transparent border-l-transparent",
  };

  const tooltipElement = isVisible && mounted ? (
    createPortal(
      <div
        id={tooltipId}
        role="tooltip"
        style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
        className={cn(
          "fixed z-tooltip pointer-events-none flex flex-col gap-0.5 max-w-[240px] px-3 py-2 text-left rounded-control bg-foreground text-background shadow-popover transition-opacity duration-150 animate-in fade-in",
          translateClasses[position],
          className
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold leading-snug">
            {content}
            {badge && (
              <span className="ml-1.5 rounded bg-background/10 px-1 py-0.5 text-3xs font-bold uppercase tracking-wide">
                {badge}
              </span>
            )}
          </span>
          {shortcut && (
            <span className="shrink-0 font-mono text-3xs font-medium text-background/70 border border-background/20 px-1.5 py-0.5 rounded">
              {shortcut}
            </span>
          )}
        </div>

        {description && (
          <p className="text-2xs font-normal leading-snug text-background/75 mt-0.5">
            {description}
          </p>
        )}

        <span className={cn("absolute border-[5px]", arrowClasses[position])} />
      </div>,
      document.body
    )
  ) : null;

  return (
    <div
      ref={triggerRef}
      className={cn("relative inline-flex items-center", triggerClassName)}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleMouseEnter}
      onBlur={handleMouseLeave}
      aria-describedby={isVisible ? tooltipId : undefined}
    >
      {children}
      {tooltipElement}
    </div>
  );
}

export default Tooltip;
