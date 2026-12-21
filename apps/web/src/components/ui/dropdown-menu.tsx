"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

type Align = "left" | "right";

export interface DropdownMenuProps {
  /** Element that opens the menu. Receives the props it must spread. */
  trigger: (props: {
    ref: React.RefObject<HTMLButtonElement>;
    onClick: () => void;
    onKeyDown: (event: React.KeyboardEvent) => void;
    "aria-expanded": boolean;
    "aria-haspopup": "menu";
    "aria-controls": string;
  }) => React.ReactNode;
  children: React.ReactNode;
  align?: Align;
  /** Accessible name for the menu itself. */
  label: string;
  className?: string;
}

const ITEM_SELECTOR = '[role="menuitem"]:not([aria-disabled="true"])';

export function DropdownMenu({
  trigger,
  children,
  align = "right",
  label,
  className,
}: DropdownMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((returnFocus = true) => {
    setIsOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (containerRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, close]);

  // Focus the first item so keyboard users land inside the menu.
  useEffect(() => {
    if (!isOpen) return;
    const first = menuRef.current?.querySelector<HTMLElement>(ITEM_SELECTOR);
    first?.focus();
  }, [isOpen]);

  const handleTriggerKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      {trigger({
        ref: triggerRef,
        onClick: () => setIsOpen((previous) => !previous),
        onKeyDown: handleTriggerKeyDown,
        "aria-expanded": isOpen,
        "aria-haspopup": "menu",
        "aria-controls": menuId,
      })}

      {isOpen && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label={label}
          onKeyDown={handleMenuKeyDown}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('[role="menuitem"]')) {
              setIsOpen(false);
            }
          }}
          className={cn(
            "absolute top-full z-popover mt-2 min-w-[14rem] overflow-hidden rounded-surface border border-border bg-popover p-1 text-popover-foreground shadow-popover animate-in fade-in",
            align === "right" ? "right-0" : "left-0",
            className
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export interface DropdownMenuItemProps {
  children: React.ReactNode;
  onSelect?: () => void;
  href?: string;
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
  destructive?: boolean;
  className?: string;
}

export function DropdownMenuItem({
  children,
  onSelect,
  href,
  icon: Icon,
  disabled,
  destructive,
  className,
}: DropdownMenuItemProps) {
  const shared = cn(
    "flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:bg-muted",
    destructive
      ? "text-destructive hover:bg-danger-50"
      : "text-foreground hover:bg-muted",
    disabled && "pointer-events-none opacity-50",
    className
  );

  if (href) {
    return (
      <Link
        href={href}
        role="menuitem"
        aria-disabled={disabled || undefined}
        tabIndex={-1}
        onClick={onSelect}
        className={shared}
      >
        {Icon && <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />}
        <span className="truncate">{children}</span>
      </Link>
    );
  }

  return (
    <button
      type="button"
      role="menuitem"
      aria-disabled={disabled || undefined}
      tabIndex={-1}
      disabled={disabled}
      onClick={onSelect}
      className={shared}
    >
      {Icon && <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="truncate">{children}</span>
    </button>
  );
}

export function DropdownMenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-border" />;
}

export function DropdownMenuLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-3 py-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </p>
  );
}
