"use client";

import React from "react";
import { Menu, Search, Command, Settings } from "lucide-react";
import Link from "next/link";
import { SchoolSwitcher } from "./school-switcher";
import { ChildSwitcher } from "./child-switcher";
import { UserMenu } from "./user-menu";
import { NotificationCenter } from "../notifications/notification-center";
import { BrandMark } from "@/components/brand/schoolma-logo";
import { Tooltip } from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth-context";
import {
  collectUserRoles,
  defaultLandingForRoles,
  getPortalForRoles,
} from "@/lib/auth/roles";

interface TopBarProps {
  toggleMobileMenu: () => void;
  isMobileMenuOpen?: boolean;
}

export function TopBar({ toggleMobileMenu, isMobileMenuOpen = false }: TopBarProps) {
  const { user, activeSchoolId } = useAuth();
  const roles = collectUserRoles(user, activeSchoolId);
  const portal = getPortalForRoles(roles);
  const homeHref = defaultLandingForRoles(roles);
  const settingsHref =
    portal === "SCHOOL"
      ? "/settings"
      : portal === "TEACHER"
        ? "/teacher/settings"
        : null;

  const openCommandPalette = () => {
    window.dispatchEvent(new Event("schoolma:command"));
  };

  const iconButtonClass =
    "flex h-10 w-10 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40";

  return (
    <header className="sticky top-0 z-sticky flex h-topbar shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        <Tooltip content="Open navigation" position="bottom" triggerClassName="md:hidden">
          <button
            type="button"
            onClick={toggleMobileMenu}
            className={`${iconButtonClass} md:hidden`}
            aria-label="Open navigation menu"
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </Tooltip>

        <Link
          href={homeHref}
          className="flex shrink-0 items-center rounded-control focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 md:hidden"
          aria-label="SchooMA home"
        >
          <BrandMark size={30} />
        </Link>

        <div className="min-w-0 max-w-[140px] shrink-0 sm:max-w-none">
          <SchoolSwitcher />
        </div>

        <div className="hidden h-6 w-px bg-border lg:block" />

        <button
          type="button"
          onClick={openCommandPalette}
          className="hidden h-10 w-full max-w-[280px] items-center rounded-control border border-input bg-card px-3 text-left text-sm text-muted-foreground transition-colors hover:border-warm-400 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 lg:flex lg:max-w-[360px]"
          aria-label="Search the workspace"
        >
          <Search className="mr-2.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate">Search students, fees, classes…</span>
          <span className="inline-flex items-center gap-1 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
            <Command className="h-2.5 w-2.5" aria-hidden="true" /> K
          </span>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <ChildSwitcher />

        <Tooltip content="Search" shortcut="Ctrl + K" position="bottom" triggerClassName="md:hidden">
          <button
            onClick={openCommandPalette}
            className={`${iconButtonClass} md:hidden`}
            aria-label="Search"
          >
            <Search className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>

        <div className="flex items-center gap-0.5">
          <NotificationCenter />
          {settingsHref && (
            <Tooltip content="Settings" position="bottom">
              <Link href={settingsHref} className={`${iconButtonClass} hidden sm:flex`} aria-label="Settings">
                <Settings className="h-[18px] w-[18px]" />
              </Link>
            </Tooltip>
          )}
        </div>

        <div className="mx-0.5 hidden h-6 w-px bg-border sm:block" />

        <UserMenu />
      </div>
    </header>
  );
}

export default TopBar;
