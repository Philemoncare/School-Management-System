"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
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
import { ChevronDown, LogOut, X } from "lucide-react";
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
}

function getNavDescription(label: string): string {
  const descriptions: Record<string, string> = {
    "Dashboard": "Real-time command center, key performance indicators & audit logs",
    "Platform Overview": "Platform-wide metrics, revenue and school activity overview",
    "Teachers": "Manage teaching staff profiles, assignments and department links",
    "Departments": "Academic and administrative departments, heads, members and performance",
    "Subjects": "Subject catalogue and department ownership",
    "Academic Management": "Academic years, terms, calendar, classes and curriculum",
    "Attendance": "Daily attendance sessions and records",
    "Examinations": "Examination schedules, grading and result publishing",
    "Results": "Published results, corrections and promotion history",
    "Assessments & Grading": "Continuous assessment, grading scales and score entry",
    "SMS Overview": "Platform SMS control plane and provider status",
    "API & Integrations": "Provider credentials, webhooks and developer diagnostics",
    "School Departments": "Cross-tenant view of academic and administrative departments",
    "School Feature Configurations": "Platform feature flags and school configuration defaults",
    "Subscription & Billing": "Active plan, expiry date, features, invoices and renewal payments",
    "Students": "Manage student enrollments, profiles, academic records & status",
    "Parents & Guardians": "Manage guardian profiles, contact details & child linkages",
    "Teachers & Staff": "Directory of teaching & staff personnel, roles & assignments",
    "Messages & Announcements": "Internal school communications, circulars & announcements",
    "Classes & Subjects": "Configure class streams, subject allocations & curriculum",
    "Timetable & Attendance": "Lesson timetables, daily roll calls & attendance tracking",
    "Exams & Reports": "Grading schemes, exam scores, and report card generation",
    "Academic Terms": "Define academic years, term start/end dates & calendars",
    "Fees & Finance": "Tuition fee structures, payment collection & financial reports",
    "Fee Structures": "Set up fee templates, grade level billing & payment rules",
    "Invoices & Payments": "Student invoice issuance, payment recording & receipts",
    "SMS & Email Hub": "Broadcast SMS messages, email circulars & delivery logs",
    "SMS Credits & Balance": "Check remaining SMS units, top up credits & view usage",
    "Delivery History": "Track delivery status of sent SMS & email communications",
    "Admissions": "Process online applications, enquiries & applicant pipelines",
    "HR & Tasks": "Staff leave management, task assignments & HR performance",
    "Library": "Book cataloging, borrower loans, returns & overdue fines",
    "Transport": "Bus routes, vehicle fleet management & student transport pickup",
    "Health & Clinic": "Clinic triage queue, student visit records & medical logs",
    "Inventory & Assets": "School property tracking, stock movements & store assets",
    "School Settings": "Configure school branding, academic rules & integrations",
    "Users & Permissions": "User accounts, role assignments & system permissions",
    "Audit Activity": "Real-time security audit trails & administrative action logs",
    "System Health": "Infrastructure status, database latency & job queue health",
    "Registered Schools": "Manage and provision multi-tenant school workspaces",
    "Registration Requests": "Review and approve pending school onboarding requests",
    "User Directory": "Global platform user directory across all school tenants",
    "School Subscriptions": "Manage tenant subscription plans, pricing & entitlements",
    "Subscription Plans": "Configure commercial plan tiers and feature allocations",
    "Payment Transactions": "Track revenue transactions, billing ledgers & payout history",
    "SMS Packages": "Manage SMS credit packages and pricing bundles",
    "SMS Credit Ledger": "Global platform SMS balance tracking and allocations",
    "Platform Settings": "Platform-wide system configuration & global feature flags",
    "Maintenance": "System maintenance mode, database migrations & diagnostics",
    "Developer Mode": "API keys, developer tooling & webhook integrations",
    "Operational Alerts": "System health alerts, queue bottlenecks & error monitors",
    "Launch Readiness": "Pre-flight checks, configuration audit & readiness scores",
    "Privileged Access": "Super-admin support access sessions & security elevations",
    "Security Events": "Security incident logs, failed logins & threat alerts",
    "Audit Logs": "Platform-wide immutable audit trail of administrative actions",
    "Support Tickets": "Customer support ticket desk, issues & inquiries",
    "My Duties": "View assigned teaching duties and weekly responsibilities",
    "My Tasks": "Track pending tasks, assignments & class deadlines",
    "My Classes": "View assigned classes, rosters & subject curriculum",
    "My Students": "Access student profiles for assigned class groups",
    "Timetable": "Weekly class schedule, periods & room locations",
    "Assessments": "Record test scores, quizzes & mid-term assessments",
    "Assignments": "Create and grade student homework and assignments",
    "Reports": "Generate student academic performance and report cards",
    "Resources": "Access and upload teaching materials & study guides",
    "Children": "View linked children, academic progress & school reports",
    "Visitors Desk": "Log visitor entries, passes & front desk arrivals",
    "Appointments": "Schedule and manage visitor & parent appointments",
    "Enquiries Log": "Track prospective student and general school enquiries",
    "Student Checkout": "Process early student checkout & guardian release logs",
    "Late Arrivals": "Log late student arrivals & tardiness records",
    "Deliveries Log": "Track incoming packages, parcels & school deliveries",
    "Lost & Found": "Log lost items, claims & unclaimed student property",
    "Clinic Queue": "Live clinic waiting room queue & triage management",
    "New Visit": "Log a new student clinic visit, symptoms & treatment",
    "Incidents": "Record campus health & safety incident reports",
  };
  return descriptions[label] || `Access and manage ${label.toLowerCase()} in workspace`;
}

export function Sidebar({ isCollapsed = false, onClose }: SidebarProps) {
  const pathname = usePathname();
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
  const visiblePaths = navSections
    .flatMap((section) => section.items)
    .filter((item) => {
      if (!isPlatformUser && item.href.startsWith('/super-admin')) return false;
      if (!item.roles || item.roles.length === 0) return true;
      return isPlatformUser || userRoles.some((r) => item.roles?.includes(r));
    })
    .map((item) => item.href.split('?')[0]);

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
    <div className="h-full flex flex-col bg-ivory-50 text-charcoal-900 select-none">
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-warm-200",
          isCollapsed ? "justify-center px-2" : "justify-between px-5"
        )}
      >
        <Link
          href={homeHref}
          onClick={onClose}
          className="flex min-w-0 items-center gap-2.5 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/30"
          aria-label={showSchoolBrand ? activeSchool?.name || "School home" : "SchooMA home"}
        >
          {showSchoolBrand ? (
            <>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-warm-200 bg-card text-xs font-bold text-forest-800">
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
                  <span className="block truncate text-sm font-bold leading-tight text-charcoal-900">
                    {activeSchool?.name || "Your school"}
                  </span>
                  <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-warm-400">
                    School Workspace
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
        {onClose && (
          <button
            onClick={onClose}
            className="md:hidden p-2 text-warm-500 hover:text-forest-800 hover:bg-sage-100 rounded-xl transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {!isCollapsed && (
        <div className="flex items-center justify-between px-5 pb-1 pt-3">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-400">
            Navigation Menu
          </span>
          <span className="rounded-md bg-forest-50 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-forest-700 border border-forest-200">
            {isPlatformUser ? "Platform Console" : "School Workspace"}
          </span>
        </div>
      )}

      <div className={cn("flex-1 overflow-y-auto py-4 space-y-4 scrollbar-thin", isCollapsed ? "px-2" : "px-3")}>
        {navSections.map((section, sIdx) => {
          const filteredItems = section.items.filter((item) => {
            // Never expose super-admin-only routes to non-platform users,
            // even if they somehow appear in school-scoped nav sections
            if (!isPlatformUser && typeof item.href === "string" && item.href.startsWith("/super-admin")) {
              return false;
            }
            if (!item.roles || item.roles.length === 0) return true;
            if (isPlatformUser) return true;
            return userRoles.some((r) => item.roles?.includes(r));
          });

          if (filteredItems.length === 0) return null;

          const sectionKey = `${portal}-${sIdx}-${section.title}`;
          const sectionHasActive = filteredItems.some((item) => {
            const itemPath = item.href.split("?")[0];
            const isRoot = itemPath === "/dashboard" || itemPath === "/super-admin";
            return (
              pathname === itemPath ||
              (!isRoot && pathname.startsWith(`${itemPath}/`))
            );
          });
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
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[11px] font-bold uppercase tracking-wide text-warm-500 transition-colors hover:bg-warm-100/70 hover:text-forest-800"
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
                    const itemPath = item.href.split("?")[0];
                    const isRoot = itemPath === "/dashboard" || itemPath === "/super-admin";
                    const matches =
                      pathname === itemPath ||
                      (!isRoot && pathname.startsWith(`${itemPath}/`));
                    const moreSpecific = visiblePaths.some(
                      (candidate) =>
                        candidate.length > itemPath.length &&
                        candidate.startsWith(`${itemPath}/`) &&
                        (pathname === candidate || pathname.startsWith(`${candidate}/`)),
                    );
                    const active = matches && !moreSpecific;

                    return (
                      <Tooltip
                        key={item.label}
                        content={item.label}
                        description={getNavDescription(item.label)}
                        position="right"
                      >
                        <Link
                          href={item.href}
                          onClick={onClose}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "sidebar-link group min-h-[40px] w-full",
                            isCollapsed && "justify-center px-0",
                            active
                              ? "border border-forest-200 bg-forest-50 font-semibold text-forest-900"
                              : "border border-transparent text-warm-600 hover:bg-warm-100 hover:text-forest-900"
                          )}
                        >
                          {active && (
                            <span
                              className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full"
                              style={{ background: "var(--school-primary, #174d3c)" }}
                            />
                          )}
                          <Icon
                            className={cn(
                              "w-[17px] h-[17px] shrink-0 transition-colors",
                              active
                                ? "text-forest-700"
                                : "text-warm-400 group-hover:text-forest-600"
                            )}
                          />
                          {!isCollapsed && (
                            <>
                              <span className="flex-1 truncate">{item.label}</span>
                              {item.badge && (
                                <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide bg-terracotta-100 text-terracotta-800">
                                  {item.badge}
                                </span>
                              )}
                            </>
                          )}
                        </Link>
                      </Tooltip>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className={cn("border-t border-warm-200/80 shrink-0", isCollapsed ? "p-2" : "p-3")}>
        <div
          className={cn(
            "flex items-center gap-2.5 rounded-lg border border-warm-200 bg-card p-2",
            isCollapsed && "flex-col justify-center gap-2 border-transparent bg-transparent p-0"
          )}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-forest-800 text-[11px] font-semibold text-ivory-50">
            {initials}
          </div>
          {!isCollapsed && (
            <div className="min-w-0 flex-1 px-0.5">
              <p className="truncate text-xs font-semibold text-charcoal-900">{fullName}</p>
              <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-warm-500">
                {roleDisplay}
              </p>
            </div>
          )}
          <Tooltip content="Sign out of account" description="End session and return to login screen" position="right">
            <button
              onClick={() => logout()}
              className={cn(
                "flex min-h-[34px] min-w-[34px] items-center justify-center rounded-md text-warm-500 transition-colors hover:bg-warm-100 hover:text-danger-600",
                isCollapsed && "border border-warm-200 bg-card"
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
