"use client";

import React, { useEffect } from "react";
import { Sidebar } from "./sidebar";
import { TopBar } from "./topbar";
import { Breadcrumbs } from "./breadcrumbs";
import { MobileNavigation } from "./mobile-nav";
import { AppShell } from "./app-shell";
import { CommandPalette } from "../search/command-palette";
import { GlobalFeedback, showFeedback } from "./global-feedback";
import { useAuth } from "@/context/auth-context";
import { useRouter } from "next/navigation";
import { useRealtime, useRealtimeEvent } from "@/hooks/use-realtime";
import { useSchoolAppearance } from "@/hooks/use-school-appearance";
import { LoadingSpinner } from "@/components/ui/loading-state";

export function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { loading, isAuthenticated, logout } = useAuth();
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

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <LoadingSpinner label="Loading your workspace…" />
      </div>
    );
  }

  if (!isAuthenticated) return null;

  const primaryColor = appearance?.primaryColor || '#174d3c';
  const secondaryColor = appearance?.secondaryColor || '#c66a4a';

  return (
    <AppShell
      collapsible
      rootAttributes={{
        "data-school-workspace": "true",
        "data-school-id": appearance?.id || "default",
      }}
      rootStyle={{
        ['--school-primary' as any]: primaryColor,
        ['--school-secondary' as any]: secondaryColor,
      }}
      renderSidebar={(sidebarProps) => <Sidebar {...sidebarProps} />}
      renderHeader={({ toggleMobileMenu, isMobileMenuOpen }) => (
        <TopBar
          toggleMobileMenu={toggleMobileMenu}
          isMobileMenuOpen={isMobileMenuOpen}
        />
      )}
      breadcrumbs={<Breadcrumbs />}
      mobileNav={<MobileNavigation />}
      overlays={
        <>
          <CommandPalette />
          <GlobalFeedback />
        </>
      }
    >
      {children}
    </AppShell>
  );
}
