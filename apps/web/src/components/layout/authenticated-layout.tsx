"use client";

import React, { useState, useEffect } from "react";
import { Sidebar } from "./sidebar";
import { TopBar } from "./topbar";
import { Breadcrumbs } from "./breadcrumbs";
import { MobileNavigation } from "./mobile-nav";
import { CommandPalette } from "../search/command-palette";
import { GlobalFeedback } from "./global-feedback";
import { useAuth } from "@/context/auth-context";
import { useRouter } from "next/navigation";
import { useRealtime, useRealtimeEvent } from "@/hooks/use-realtime";
import { useSchoolAppearance } from "@/hooks/use-school-appearance";
import { showFeedback } from "@/components/layout/global-feedback";
import { cn } from "@/lib/utils";

export function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading, isAuthenticated, logout } = useAuth();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const router = useRouter();
  const { socket } = useRealtime();
  const { appearance } = useSchoolAppearance();

  useRealtimeEvent(socket, "security.session.revoked", () => {
    void logout();
  });

  useRealtimeEvent(socket, "subscription.notification", (data: any) => {
    const type =
      data?.type === 'success'
        ? 'SUCCESS'
        : data?.type === 'error'
          ? 'ERROR'
          : data?.type === 'warning'
            ? 'WARNING'
            : 'INFO';
    if (data?.message) {
      showFeedback(type, data.message, { title: data.title });
    }
    window.dispatchEvent(
      new CustomEvent('schoolma:billing-updated', { detail: data?.payload || data }),
    );
  });

  useRealtimeEvent(socket, "billing.updated", (data: any) => {
    window.dispatchEvent(new CustomEvent('schoolma:billing-updated', { detail: data }));
  });

  useRealtimeEvent(socket, "subscription.updated", (data: any) => {
    window.dispatchEvent(new CustomEvent('schoolma:billing-updated', { detail: data }));
  });

  useRealtimeEvent(socket, "payment.updated", (data: any) => {
    window.dispatchEvent(new CustomEvent('schoolma:billing-updated', { detail: data }));
  });

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.push("/login");
    }
  }, [loading, isAuthenticated, router]);

  // Lock body scroll and add key listener when mobile menu is active
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isMobileMenuOpen) {
        setIsMobileMenuOpen(false);
      }
    };

    if (isMobileMenuOpen) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", handleKeyDown);
    } else {
      document.body.style.overflow = "unset";
    }
    return () => {
      document.body.style.overflow = "unset";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMobileMenuOpen]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4 animate-in fade-in duration-500">
          <div className="h-12 w-12 rounded-2xl border-2 border-primary border-t-transparent animate-spin" />
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Initializing Workspace</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) return null;

  const primaryColor = appearance?.primaryColor || '#174d3c';
  const secondaryColor = appearance?.secondaryColor || '#c66a4a';
  const overlay = Math.min(100, Math.max(0, Number(appearance?.backgroundOverlay ?? 78)));
  const hasBackground = Boolean(appearance?.backgroundImage);

  return (
    <div
      data-school-workspace="true"
      data-school-id={appearance?.id || 'default'}
      className="flex h-screen bg-background overflow-hidden font-sans selection:bg-terracotta-200 selection:text-forest-900"
      style={{
        ['--school-primary' as any]: primaryColor,
        ['--school-secondary' as any]: secondaryColor,
      }}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[200] focus:rounded-xl focus:bg-forest-900 focus:px-4 focus:py-2.5 focus:text-xs focus:font-bold focus:text-ivory-100 focus:shadow-panel"
      >
        Skip to content
      </a>

      {/* Sidebar - Desktop */}
      <aside
        className={cn(
          "group/sidebar relative z-40 hidden shrink-0 flex-col border-r border-warm-200 bg-ivory-50 transition-[width] duration-200 ease-out md:flex",
          isSidebarCollapsed ? "w-[72px]" : "w-[256px] lg:w-[272px]"
        )}
      >
        <Sidebar isCollapsed={isSidebarCollapsed} />

        {/* Desktop Toggle Button */}
        <button
          onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          className="absolute -right-3 top-9 w-6 h-6 bg-card border border-warm-200 rounded-full flex items-center justify-center opacity-0 group-hover/sidebar:opacity-100 transition-opacity z-50 hover:bg-sage-100 shadow-sm"
          aria-label="Toggle sidebar"
        >
          <div className={cn("w-1.5 h-1.5 border-t-2 border-l-2 border-forest-700 transition-transform", isSidebarCollapsed ? "rotate-[135deg]" : "-rotate-45")} />
        </button>
      </aside>

      {/* Main Layout Area */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden relative">
        <TopBar
          toggleMobileMenu={() => setIsMobileMenuOpen(true)}
        />

        {/* Content Viewport */}
        <main
          id="main-content"
          className="relative flex-1 overflow-y-auto overflow-x-hidden scroll-smooth bg-background"
        >
          {hasBackground && appearance?.backgroundImage && (
            <div
              className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
              aria-hidden="true"
              data-school-background={appearance.id}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={appearance.backgroundImage}
                alt=""
                className="h-full w-full scale-[1.02] object-cover blur-[2px]"
                style={{ objectPosition: appearance.backgroundPosition || 'center' }}
              />
              <div
                className="absolute inset-0"
                style={{
                  backgroundColor: `rgba(248, 246, 240, ${(overlay / 100).toFixed(2)})`,
                }}
              />
            </div>
          )}
          <div className="relative z-10 mx-auto max-w-[1440px] p-3 sm:p-5 lg:p-6">
            <div className="mb-2.5 sm:mb-4">
              <Breadcrumbs />
            </div>

            <div className="animate-slide-up">
              {children}
            </div>
          </div>
        </main>

        <MobileNavigation />
      </div>

      {/* Mobile Drawer Navigation */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-[60] md:hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-charcoal-950/50 animate-in fade-in duration-200"
            onClick={() => setIsMobileMenuOpen(false)}
            aria-hidden="true"
          />
          {/* Drawer Container */}
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="fixed inset-y-0 left-0 w-[286px] max-w-[86vw] bg-ivory-50 border-r border-warm-200 shadow-xs animate-in slide-in-from-left duration-300 ease-out"
          >
            <Sidebar isCollapsed={false} onClose={() => setIsMobileMenuOpen(false)} />
          </div>
        </div>
      )}

      <CommandPalette />
      <GlobalFeedback />
    </div>
  );
}
