"use client";

import React, { ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footerActions?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}

export function Modal({
  isOpen,
  onClose,
  title,
  children,
  footerActions,
  size = "md",
}: ModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
    }
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [isOpen]);

  if (!isOpen || !mounted) return null;

  const sizeClasses = {
    sm: "max-w-md",
    md: "max-w-lg",
    lg: "max-w-2xl",
    xl: "max-w-4xl",
  }[size];

  const modalContent = (
    <div className="fixed inset-0 z-[99999] grid place-items-center p-2 sm:p-4 md:p-6 overflow-hidden bg-charcoal-950/60 backdrop-blur-md animate-in fade-in duration-200">
      {/* Backdrop click target */}
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Centered Modal Container */}
      <div
        className={`relative z-10 flex flex-col w-full ${sizeClasses} max-h-[90vh] sm:max-h-[88vh] min-h-0 overflow-hidden rounded-3xl border border-warm-200/80 bg-card text-card-foreground shadow-2xl animate-in fade-in zoom-in-95 duration-200`}
        role="dialog"
        aria-modal="true"
      >
        {/* Fixed Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-warm-200/80 bg-card px-6 py-4 select-none">
          <h3 className="text-sm sm:text-base font-black text-foreground tracking-tight truncate pr-2">{title}</h3>
          <button
            onClick={onClose}
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground shrink-0"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 text-xs font-medium text-foreground space-y-4 scrollbar-thin">
          {children}
        </div>

        {/* Fixed Footer */}
        {footerActions && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 px-6 py-4 bg-muted/20 border-t border-warm-200/80">
            {footerActions}
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
