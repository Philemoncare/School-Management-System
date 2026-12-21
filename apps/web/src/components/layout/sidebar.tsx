"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import {
  SUPER_ADMIN_NAV,
  SCHOOL_NAV,
  TEACHER_NAV,
  STUDENT_NAV,
  PARENT_NAV,
  ACCOUNTANT_NAV,
  LIBRARIAN_NAV,
  HR_NAV,
  RECEPTIONIST_NAV,
  TRANSPORT_NAV,
  HEALTH_NAV,
  NavigationSection,
} from "@/config/navigation";
import { ChevronDown, ChevronLeft, LogOut, PanelLeftClose, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandLockup, BrandMark } from "@/components/brand/schoolma-logo";
import { initialsOf } from "@/lib/image";
import { Tooltip } from "@/components/ui/tooltip";
import {
  collectUserRoles,
  defaultLandingForRoles,
  getPortalForRoles,
} from "@/lib/auth/roles";

interface SidebarProps {
  isCollapsed?: boolean;
  onClose?: () => void;
  onToggleCollapse?: () => void;
}

export function Sidebar({ isCollapsed = false, onClose, onToggleCollapse }: SidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, activeSchoolId, logout } = useAuth();
  const [sectionOverrides, setSectionOverrides] = useState<Record<string, boolean>>({});

  const userRoles = collectUserRoles(user, activeSchoolId);
  const portal = getPortalForRoles(userRoles);
  const isPlatformUser = portal === "PLATFORM";
  const homeHref = defaultLandingForRoles(userRoles);
  const activeMembership =
    user?.memberships?.find((membership: any) => membership.schoolId === activeSchoolId) ||
    user?.memberships?.[0];
  const activeSchool = activeMembership?.school;
  const showSchoolBrand = !isPlatformUser && Boolean(activeSchool);

  useEffect(() => {
    setSectionOverrides({});
  }, [activeSchoolId, user?.id]);

  const getNavSections = (): NavigationSection[] => {
    // Platform users see only the platform console, never school navigation.
    if (portal === "PLATFORM") return SUPER_ADMIN_NAV;
    if (portal === "TEACHER") return TEACHER_NAV;
    if (portal === "STUDENT") return STUDENT_NAV;
    if (portal === "PARENT") return PARENT_NAV;
    if (portal === "ACCOUNTANT") return ACCOUNTANT_NAV;
    if (portal === "LIBRARIAN") return LIBRARIAN_NAV;
    if (portal === "HR") return HR_NAV;
    if (portal === "RECEPTIONIST") return RECEPTIONIST_NAV;
    if (portal === "TRANSPORT") return TRANSPORT_NAV;
    if (portal === "HEALTH") return HEALTH_NAV;

    // Default: school-scoped admin nav (SCHOOL_ADMIN, PRINCIPAL, etc.)
    return SCHOOL_NAV;
  };

  const navSections = getNavSections();
  const visibleSections = navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        // Never expose super-admin-only routes to non-platform users,
        // even if they somehow appear in school-scoped nav sections.
        if (!isPlatformUser && item.href.startsWith("/super-admin")) return false;
        if (!item.roles || item.roles.length === 0) return true;
        if (isPlatformUser) return true;
        return userRoles.some((r) => item.roles?.includes(r));
      }),
    }))
    .filter((section) => section.items.length > 0);
  const visibleItems = visibleSections.flatMap((section) => section.items);
  const queryString = searchParams?.toString() ?? "";

  const pathMatches = (itemPath: string) => {
    const isRoot = itemPath === "/dashboard" || itemPath === "/super-admin";
    return pathname === itemPath || (!isRoot && pathname.startsWith(`${itemPath}/`));
  };

  const queryMatches = (itemQuery: string) => {
    if (!itemQuery) return true;
    const required = new URLSearchParams(itemQuery);
    const current = new URLSearchParams(queryString);
    for (const [key, value] of required.entries()) {
      if (current.get(key) !== value) return false;
    }
    return true;
  };

  const isItemActive = (item: (typeof visibleItems)[number]) => {
    const [itemPath, itemQuery = ""] = item.href.split("?");
    if (!pathMatches(itemPath)) return false;
    if (itemQuery) return queryMatches(itemQuery);

    // Items that differ only by query string (e.g. all schools vs pending
    // registrations) must never be highlighted together.
    const hasMatchingQuerySibling = visibleItems.some((other) => {
      const [otherPath, otherQuery = ""] = other.href.split("?");
      return otherPath === itemPath && Boolean(otherQuery) && queryMatches(otherQuery);
    });
    const moreSpecific = visibleItems.some((other) => {
      const [otherPath] = other.href.split("?");
      return (
        otherPath.length > itemPath.length &&
        otherPath.startsWith(`${itemPath}/`) &&
        pathMatches(otherPath)
      );
    });
    return !hasMatchingQuerySibling && !moreSpecific;
  };

  const fullName =
    user?.name || `${user?.firstName || ""} ${user?.lastName || ""}`.trim() || "User";
  const roleDisplay = userRoles[0]?.replace("_", " ") || "Member";
  const initials = fullName
    ? fullName
        .split(" ")
        .map((n: string) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "S";

  return (
    <div className="flex h-full flex-col bg-card text-foreground">
      <div
        className={cn(
          "flex h-topbar shrink-0 items-center border-b border-border",
          isCollapsed ? "justify-center px-2" : "justify-between gap-2 px-4"
        )}
      >
        <Link
          href={homeHref}
          onClick={onClose}
          className="flex min-w-0 items-center gap-2.5 rounded-control focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
          aria-label={showSchoolBrand ? activeSchool?.name || "School home" : "SchooMA home"}
        >
          {showSchoolBrand ? (
            <>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-control border border-border bg-muted text-xs font-semibold text-forest-800">
                {activeSchool?.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeSchool.logo}
                    alt=""
                    className="h-full w-full object-contain p-0.5"
                  />
                ) : (
                  initialsOf(activeSchool?.name)
                )}
              </span>
              {!isCollapsed && (
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold leading-tight text-foreground">
                    {activeSchool?.name || "Your school"}
                  </span>
                  <span className="block truncate text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                    School workspace
                  </span>
                </span>
              )}
            </>
          ) : isCollapsed ? (
            <BrandMark size={36} />
          ) : (
            <BrandLockup markSize={36} subtitle="School Operations" />
          )}
        </Link>

        <div className="flex shrink-0 items-center gap-1">
          {onToggleCollapse && (
            <Tooltip
              content={isCollapsed ? "Expand navigation" : "Collapse navigation"}
              position="right"
            >
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label={isCollapsed ? "Expand navigation" : "Collapse navigation"}
                className="hidden h-8 w-8 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 md:flex"
              >
                {isCollapsed ? (
                  <ChevronLeft className="h-4 w-4 rotate-180" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </Tooltip>
          )}

          {onClose && (
            <button
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40 md:hidden"
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      <nav
        aria-label={isPlatformUser ? "Platform navigation" : "Workspace navigation"}
        className={cn(
          "flex-1 space-y-4 overflow-y-auto py-4 scrollbar-thin",
          isCollapsed ? "px-2" : "px-3"
        )}
      >
        {visibleSections.map((section, sIdx) => {
          const filteredItems = section.items;
          const sectionKey = `${portal}-${sIdx}-${section.title}`;
          const sectionHasActive = filteredItems.some(isItemActive);
          const isOpen =
            isCollapsed ||
            (sectionKey in sectionOverrides
              ? sectionOverrides[sectionKey]
              : sectionHasActive || sIdx === 0);
          const sectionBodyId = `sidebar-section-${sIdx}`;

          return (
            <div key={sectionKey} className="space-y-1">
              {!isCollapsed && (
                <button
                  type="button"
                  onClick={() =>
                    setSectionOverrides((previous) => ({
                      ...previous,
                      [sectionKey]: !isOpen,
                    }))
                  }
                  aria-expanded={isOpen}
                  aria-controls={sectionBodyId}
                  className="flex w-full items-center justify-between gap-2 rounded-control px-3 py-1.5 text-left text-2xs font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <span className="truncate">{section.title}</span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 shrink-0 transition-transform duration-150",
                      !isOpen && "-rotate-90",
                    )}
                    aria-hidden="true"
                  />
                </button>
              )}
              {isOpen && (
                <div id={sectionBodyId} className="space-y-0.5">
                  {filteredItems.map((item) => {
                    const Icon = item.icon;
                    const active = isItemActive(item);

                    const link = (
                      <Link
                        key={item.label}
                        href={item.href}
                        onClick={onClose}
                        aria-current={active ? "page" : undefined}
                        aria-label={isCollapsed ? item.label : undefined}
                        className={cn(
                          "sidebar-link group w-full",
                          isCollapsed && "justify-center px-0",
                          active
                            ? "bg-accent font-semibold text-accent-foreground"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        )}
                      >
                        {active && (
                          <span
                            className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full"
                            style={{ background: "var(--school-primary, #174d3c)" }}
                            aria-hidden="true"
                          />
                        )}
                        <Icon
                          className={cn(
                            "h-[17px] w-[17px] shrink-0 transition-colors",
                            active
                              ? "text-primary"
                              : "text-muted-foreground group-hover:text-foreground"
                          )}
                          aria-hidden="true"
                        />
                        {!isCollapsed && (
                          <>
                            <span className="flex-1 truncate">{item.label}</span>
                            {item.badge && (
                              <span className="rounded-full bg-terracotta-100 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-terracotta-800">
                                {item.badge}
                              </span>
                            )}
                          </>
                        )}
                      </Link>
                    );

                    // The label is visible when expanded, so a tooltip would only
                    // repeat it. Icons alone need one.
                    return isCollapsed ? (
                      <Tooltip
                        key={item.label}
                        content={item.label}
                        position="right"
                        triggerClassName="w-full"
                      >
                        {link}
                      </Tooltip>
                    ) : (
                      link
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className={cn("shrink-0 border-t border-border", isCollapsed ? "p-2" : "p-3")}>
        <div
          className={cn(
            "flex items-center gap-2.5 rounded-control border border-border bg-muted p-2",
            isCollapsed && "flex-col justify-center gap-2 border-transparent bg-transparent p-0"
          )}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-primary text-2xs font-semibold text-primary-foreground">
            {initials}
          </div>
          {!isCollapsed && (
            <div className="min-w-0 flex-1 px-0.5">
              <p className="truncate text-sm font-medium text-foreground">{fullName}</p>
              <p className="truncate text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                {roleDisplay}
              </p>
            </div>
          )}
          <Tooltip
            content="Sign out"
            position="right"
            triggerClassName={cn(isCollapsed && "w-full justify-center")}
          >
            <button
              onClick={() => logout()}
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-card hover:text-destructive focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40",
                isCollapsed && "border border-border bg-card"
              )}
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}
