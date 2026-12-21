"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Home } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { collectUserRoles, defaultLandingForRoles } from "@/lib/auth/roles";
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
  type NavigationSection,
} from "@/config/navigation";

const ALL_SECTIONS: NavigationSection[][] = [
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
];

/**
 * Routes the navigation actually exposes. A breadcrumb segment is only turned
 * into a link when it resolves to one of these; otherwise it renders as plain
 * text, so intermediate segments such as a module root that has no page of its
 * own can no longer produce a 404.
 */
const NAVIGABLE_PATHS = new Set(
  ALL_SECTIONS.flatMap((sections) =>
    sections.flatMap((section) =>
      section.items.flatMap((item) => [
        item.href.split("?")[0],
        ...(item.children?.map((child) => child.href.split("?")[0]) ?? []),
      ]),
    ),
  ),
);

export function Breadcrumbs() {
  const pathname = usePathname();
  const { user, activeSchoolId } = useAuth();
  const homeHref = defaultLandingForRoles(collectUserRoles(user, activeSchoolId));
  const pathSegments = pathname.split("/").filter((segment) => segment !== "");

  // Nothing to navigate back to on the landing page itself.
  if (pathSegments.length <= 1) return null;

  return (
    <nav
      className="no-scrollbar flex items-center gap-1 overflow-x-auto py-1 text-xs text-muted-foreground"
      aria-label="Breadcrumb"
    >
      <Link
        href={homeHref}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-control px-2 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <Home size={13} aria-hidden="true" />
        <span className="hidden sm:inline">Home</span>
      </Link>

      {pathSegments.map((segment, index) => {
        const href = `/${pathSegments.slice(0, index + 1).join("/")}`;
        const isLast = index === pathSegments.length - 1;
        const label = formatLabel(segment);
        const linkable = !isLast && NAVIGABLE_PATHS.has(href);

        return (
          <React.Fragment key={href}>
            <ChevronRight size={12} className="shrink-0 text-muted-foreground/60" aria-hidden="true" />
            {isLast ? (
              <span aria-current="page" className="max-w-[180px] truncate px-2 font-medium text-foreground">
                {label}
              </span>
            ) : linkable ? (
              <Link
                href={href}
                className="max-w-[140px] truncate rounded-control px-2 py-1 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                {label}
              </Link>
            ) : (
              <span className="max-w-[140px] truncate px-2 py-1">{label}</span>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
}

function formatLabel(segment: string): string {
  const acronyms: Record<string, string> = {
    hr: "HR",
    sms: "SMS",
    id: "ID",
    api: "API",
    kpi: "KPI",
  };
  if (acronyms[segment.toLowerCase()]) return acronyms[segment.toLowerCase()];

  // Route parameters (cuid, uuid, numeric or long identifiers) are not
  // human-readable, so they render as a neutral "Details" crumb.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) {
    return "Details";
  }
  if (/^[A-Za-z0-9_-]{16,}$/.test(segment) && /\d/.test(segment)) {
    return "Details";
  }
  if (segment.length > 20 && segment.includes("-")) {
    return "Details";
  }
  if (/^\d+$/.test(segment)) return "Details";

  return segment
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
