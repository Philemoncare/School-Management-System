"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import {
  collectUserRoles,
  defaultLandingForRoles,
  getPortalForRoles,
} from "@/lib/auth/roles";
import { Home, Search, Bell, MessageSquare, User } from "lucide-react";
import { cn } from "@/lib/utils";

type NavEntry =
  | { label: string; href: string; icon: React.ComponentType<{ className?: string }> }
  | { label: string; action: () => void; icon: React.ComponentType<{ className?: string }> };

export function MobileNavigation() {
  const pathname = usePathname();
  const { user, activeSchoolId } = useAuth();
  const userRoles = collectUserRoles(user, activeSchoolId);
  const portal = getPortalForRoles(userRoles);

  const homeHref = defaultLandingForRoles(userRoles);
  const alertsHref =
    portal === "TEACHER"
      ? "/teacher/announcements"
      : portal === "STUDENT"
        ? "/student/announcements"
        : "/dashboard/announcements";
  const messagesHref =
    portal === "TEACHER"
      ? "/teacher/messages"
      : portal === "STUDENT"
        ? "/student/messages"
        : "/dashboard/messages";
  const profileHref =
    portal === "TEACHER"
      ? "/teacher/profile"
      : portal === "STUDENT"
        ? "/student/profile"
        : "/profile";

  const entries: NavEntry[] = [
    { label: "Home", href: homeHref, icon: Home },
    {
      label: "Search",
      action: () => window.dispatchEvent(new Event("schoolma:command")),
      icon: Search,
    },
    { label: "Alerts", href: alertsHref, icon: Bell },
    ...(portal === "PARENT"
      ? []
      : [{ label: "Messages", href: messagesHref, icon: MessageSquare } as NavEntry]),
    { label: "Profile", href: profileHref, icon: User },
  ];

  const itemClass =
    "relative flex h-full w-full flex-col items-center justify-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40";

  return (
    <nav
      className="safe-bottom z-sticky flex h-14 shrink-0 items-center justify-around border-t border-border bg-card px-1 md:hidden"
      aria-label="Primary"
    >
      {entries.map((entry) => {
        const Icon = entry.icon;

        if ("action" in entry) {
          return (
            <button
              key={entry.label}
              type="button"
              onClick={entry.action}
              className={itemClass}
              aria-label="Search workspace"
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              <span className="text-2xs font-medium">{entry.label}</span>
            </button>
          );
        }

        const isActive =
          pathname === entry.href ||
          (entry.href !== homeHref && pathname.startsWith(`${entry.href}/`));

        return (
          <Link
            key={entry.label}
            href={entry.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(itemClass, isActive && "font-semibold text-foreground")}
          >
            <Icon
              className={cn("h-[18px] w-[18px]", isActive && "text-primary")}
              aria-hidden="true"
            />
            <span className="text-2xs font-medium">{entry.label}</span>
            {isActive && (
              <span
                className="absolute bottom-0 h-0.5 w-6 rounded-t-full bg-primary"
                aria-hidden="true"
              />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
