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
      : "/dashboard/messages";

  const navItems = [
    { label: "Home", href: homeHref, icon: Home },
    { label: "Search", href: "/search/advanced", icon: Search },
    { label: "Alerts", href: alertsHref, icon: Bell },
    ...(portal === "STUDENT" || portal === "PARENT"
      ? []
      : [{ label: "Messages", href: messagesHref, icon: MessageSquare }]),
    { label: "Profile", href: "/profile", icon: User },
  ];

  const openSearch = (e: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      window.dispatchEvent(new Event("schoolma:command"));
    }
  };

  return (
    <nav className="md:hidden bg-card border-t border-warm-200 h-14 flex items-center justify-around px-1 shrink-0 z-30 safe-bottom">
      {navItems.map((item) => {
        const isSearch = item.label === "Search";
        const isActive =
          !isSearch &&
          (pathname === item.href ||
            (item.href !== homeHref && pathname.startsWith(`${item.href}/`)));

        return isSearch ? (
          <button
            key={item.label}
            type="button"
            onClick={openSearch}
            className="flex flex-col items-center justify-center gap-0.5 w-full h-full text-warm-500 hover:text-forest-800 transition-colors"
            aria-label="Search workspace"
          >
            <item.icon size={18} />
            <span className="text-[10px] font-bold uppercase tracking-tight">
              {item.label}
            </span>
          </button>
        ) : (
          <Link
            key={item.label}
            href={item.href}
            className={`relative flex flex-col items-center justify-center gap-0.5 w-full h-full transition-colors ${
              isActive ? "text-forest-800 font-bold" : "text-warm-500 hover:text-charcoal-900"
            }`}
          >
            <item.icon size={18} className={isActive ? "text-forest-700" : ""} />
            <span className="text-[10px] uppercase tracking-tight">
              {item.label}
            </span>
            {isActive && <div className="absolute bottom-0 w-6 h-0.5 bg-forest-700 rounded-t-full" />}
          </Link>
        );
      })}
    </nav>
  );
}

