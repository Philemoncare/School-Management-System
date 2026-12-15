"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import { Sidebar } from "@/components/layout/sidebar";
import { UserMenu } from "@/components/layout/user-menu";
import { GlobalFeedback } from "@/components/layout/global-feedback";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { BrandMark } from "@/components/brand/schoolma-logo";
import { useRealtime, useRealtimeEvent } from "@/hooks/use-realtime";
import { showFeedback } from "@/components/layout/global-feedback";
import { collectUserRoles, getPortalForRoles } from "@/lib/auth/roles";
import { Menu } from "lucide-react";

interface PlatformLayoutProps {
  children: React.ReactNode;
}

export default function PlatformLayout({ children }: PlatformLayoutProps) {
  const { user, loading, isAuthenticated, logout } = useAuth();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const router = useRouter();
  const { socket } = useRealtime();

  useRealtimeEvent(socket, "security.session.revoked", () => {
    void logout();
  });

  useRealtimeEvent(socket, "platform.billing.updated", (data: any) => {
    window.dispatchEvent(
      new CustomEvent('schoolma:platform-billing-updated', { detail: data }),
    );
  });

  useRealtimeEvent(socket, "platform.subscription.updated", (data: any) => {
    window.dispatchEvent(
      new CustomEvent('schoolma:platform-billing-updated', { detail: data }),
    );
  });

  useRealtimeEvent(socket, "platform.payment.updated", (data: any) => {
    window.dispatchEvent(
      new CustomEvent('schoolma:platform-billing-updated', { detail: data }),
    );
    if (data?.paymentStatus === 'SUCCESS') {
      showFeedback(
        'SUCCESS',
        `Payment ${data.paymentReference || ''} confirmed for ${data.planName || 'a school'}.`,
        { title: 'Subscription payment verified' },
      );
    } else if (data?.paymentStatus === 'FAILED') {
      showFeedback(
        'WARNING',
        data?.failureReason || 'A school Mobile Money payment failed.',
        { title: 'Payment failed' },
      );
    }
  });

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.push("/login");
    }
  }, [loading, isAuthenticated, router]);

  // Frontend guard: only platform users may enter the platform portal.
  // Backend authorization is the authoritative enforcement; this prevents
  // school users from even rendering platform-only pages.
  useEffect(() => {
    if (!loading && isAuthenticated && user) {
      const roles = collectUserRoles(user, null);
      if (getPortalForRoles(roles) !== "PLATFORM") {
        router.push("/dashboard");
      }
    }
  }, [user, loading, isAuthenticated, router]);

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
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Initializing Platform
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) return null;

  return (
    <div
      data-platform-workspace="true"
      data-platform-portal="true"
      className="flex h-screen bg-background overflow-hidden font-sans selection:bg-terracotta-200 selection:text-forest-900"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[200] focus:rounded-xl focus:bg-forest-900 focus:px-4 focus:py-2.5 focus:text-xs focus:font-bold focus:text-ivory-100 focus:shadow-panel"
      >
        Skip to content
      </a>

      {/* Platform Sidebar - Desktop */}
      <aside
        className="group/sidebar relative z-40 hidden shrink-0 flex-col border-r border-warm-200/80 bg-ivory-50 transition-[width] duration-200 ease-out md:flex w-[272px] shadow-xs"
      >
        <Sidebar />
      </aside>

      {/* Main Layout Area */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden relative">
        {/* Top Desktop & Mobile Command Header */}
        <header className="sticky top-0 z-30 flex h-16 select-none items-center justify-between gap-4 border-b border-warm-200/80 bg-card/90 backdrop-blur-md px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              className="md:hidden p-2 text-warm-600 hover:text-forest-900 hover:bg-sage-100 rounded-xl transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="md:hidden flex items-center gap-2">
              <BrandMark size={28} />
            </div>

            <div className="hidden md:flex items-center gap-2.5">
              <span className="flex items-center gap-1.5 rounded-full border border-forest-200/80 bg-forest-50 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-forest-900 shadow-2xs">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Super Admin Console
              </span>
              <span className="text-warm-300 font-bold">&bull;</span>
              <span className="text-xs font-bold text-muted-foreground">
                Multi-Tenant Governance
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-2 rounded-full border border-emerald-200/80 bg-emerald-50/80 px-3 py-1 text-[11px] font-extrabold text-emerald-900 lg:flex shadow-2xs">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Platform Health: Operational</span>
            </div>
            <NotificationCenter viewAllHref={null} />
            <UserMenu />
          </div>
        </header>

        <main
          id="main-content"
          className="relative flex-1 overflow-y-auto overflow-x-hidden scroll-smooth bg-background"
        >
          <div className="mx-auto max-w-[1536px] p-4 sm:p-6 lg:p-8">
            <div className="animate-slide-up">{children}</div>
          </div>
        </main>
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
            aria-label="Platform navigation menu"
            className="fixed inset-y-0 left-0 w-[286px] max-w-[86vw] bg-ivory-50 border-r border-warm-200 shadow-xs animate-in slide-in-from-left duration-300 ease-out"
          >
            <Sidebar isCollapsed={false} onClose={() => setIsMobileMenuOpen(false)} />
          </div>
        </div>
      )}

      {/* Portal-wide toast host: every page can call showFeedback(). */}
      <GlobalFeedback />
    </div>
  );
}
