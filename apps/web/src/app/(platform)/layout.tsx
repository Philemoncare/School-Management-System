"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import { Sidebar } from "@/components/layout/sidebar";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { AppShell } from "@/components/layout/app-shell";
import { UserMenu } from "@/components/layout/user-menu";
import { GlobalFeedback, showFeedback } from "@/components/layout/global-feedback";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { BrandMark } from "@/components/brand/schoolma-logo";
import { LoadingSpinner } from "@/components/ui/loading-state";
import { useRealtime, useRealtimeEvent } from "@/hooks/use-realtime";
import { collectUserRoles, getPortalForRoles } from "@/lib/auth/roles";
import { Menu } from "lucide-react";

interface PlatformLayoutProps {
  children: React.ReactNode;
}

export default function PlatformLayout({ children }: PlatformLayoutProps) {
  const { user, loading, isAuthenticated, logout } = useAuth();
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

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <LoadingSpinner label="Loading the platform console…" />
      </div>
    );
  }

  if (!isAuthenticated) return null;

  return (
    <AppShell
      collapsible
      drawerLabel="Platform navigation menu"
      rootAttributes={{
        "data-platform-workspace": "true",
        "data-platform-portal": "true",
      }}
      renderSidebar={(sidebarProps) => <Sidebar {...sidebarProps} />}
      renderHeader={({ toggleMobileMenu, isMobileMenuOpen }) => (
        <header className="sticky top-0 z-sticky flex h-topbar shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={toggleMobileMenu}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 md:hidden"
              aria-label="Open navigation menu"
              aria-expanded={isMobileMenuOpen}
              aria-controls="mobile-navigation-drawer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center md:hidden">
              <BrandMark size={28} />
            </div>
            <p className="hidden truncate text-sm font-medium text-foreground md:block">
              Super Admin Console
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <NotificationCenter viewAllHref={null} />
            <UserMenu />
          </div>
        </header>
      )}
      breadcrumbs={<Breadcrumbs />}
      overlays={<GlobalFeedback />}
    >
      {children}
    </AppShell>
  );
}
