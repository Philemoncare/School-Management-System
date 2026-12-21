"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export interface AppShellProps {
  children: React.ReactNode;
  renderSidebar: (props: {
    isCollapsed: boolean;
    onClose?: () => void;
    onToggleCollapse?: () => void;
  }) => React.ReactNode;
  renderHeader: (props: {
    toggleMobileMenu: () => void;
    isMobileMenuOpen: boolean;
  }) => React.ReactNode;
  /** Rendered above the page content, e.g. breadcrumbs. */
  breadcrumbs?: React.ReactNode;
  /** Bottom tab bar, shown on small screens only. */
  mobileNav?: React.ReactNode;
  /** Portals-wide layers such as the command palette and toast host. */
  overlays?: React.ReactNode;
  rootAttributes?: Record<string, string>;
  rootStyle?: React.CSSProperties;
  /** Whether the desktop sidebar can be collapsed to icons. */
  collapsible?: boolean;
  drawerLabel?: string;
}

/**
 * Structural chrome shared by every portal: skip link, sidebar, header,
 * content column, footer and the mobile navigation drawer.
 *
 * The dashboard and platform portals previously each rolled their own copy of
 * this markup with different widths, padding and z-index values. They now
 * compose this shell so the geometry cannot drift apart again.
 */
export function AppShell({
  children,
  renderSidebar,
  renderHeader,
  breadcrumbs,
  mobileNav,
  overlays,
  rootAttributes,
  rootStyle,
  collapsible = false,
  drawerLabel = "Navigation menu",
}: AppShellProps) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const openMobileMenu = () => {
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    setIsMobileMenuOpen(true);
  };

  useEffect(() => {
    if (!isMobileMenuOpen) return;

    const drawer = mobileDrawerRef.current;
    const getFocusable = () =>
      Array.from(
        drawer?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.offsetParent !== null);

    const focusTimer = window.setTimeout(() => {
      getFocusable()[0]?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMobileMenuOpen(false);
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = getFocusable();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && (active === first || !drawer?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocusedRef.current?.focus?.();
    };
  }, [isMobileMenuOpen]);

  return (
    <div
      {...rootAttributes}
      style={rootStyle}
      className="flex h-screen overflow-hidden bg-background font-sans selection:bg-terracotta-200 selection:text-forest-900"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-overlay focus:rounded-control focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-raised"
      >
        Skip to content
      </a>

      <aside
        className={cn(
          "relative z-raised hidden shrink-0 flex-col border-r border-border bg-card transition-[width] duration-200 ease-out md:flex",
          isSidebarCollapsed ? "w-sidebar-collapsed" : "w-sidebar"
        )}
      >
        {renderSidebar({
          isCollapsed: isSidebarCollapsed,
          onToggleCollapse: collapsible ? () => setIsSidebarCollapsed((previous) => !previous) : undefined,
        })}
      </aside>

      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {renderHeader({
          toggleMobileMenu: openMobileMenu,
          isMobileMenuOpen,
        })}

        <main
          id="main-content"
          tabIndex={-1}
          className="relative flex-1 overflow-x-hidden overflow-y-auto bg-background focus:outline-hidden"
        >
          <div className="mx-auto w-full max-w-content p-4 sm:p-6 lg:p-8">
            {breadcrumbs && <div className="mb-4">{breadcrumbs}</div>}
            {children}
          </div>

          <footer className="mx-auto w-full max-w-content px-4 pb-6 text-2xs text-muted-foreground sm:px-6 lg:px-8">
            &copy; {new Date().getFullYear()} SchooMA
          </footer>
        </main>

        {mobileNav}
      </div>

      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-drawer md:hidden">
          <div
            className="fixed inset-0 bg-charcoal-950/50 animate-in fade-in"
            onClick={() => setIsMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={mobileDrawerRef}
            id="mobile-navigation-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={drawerLabel}
            className="fixed inset-y-0 left-0 w-[18rem] max-w-[86vw] border-r border-border bg-card shadow-raised animate-in slide-in-from-left"
          >
            {renderSidebar({ isCollapsed: false, onClose: () => setIsMobileMenuOpen(false) })}
          </div>
        </div>
      )}

      {overlays}
    </div>
  );
}
