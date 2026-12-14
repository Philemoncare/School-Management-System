"use client";

import React, { useState } from "react";
import { useAuth } from "@/context/auth-context";
import {
  User,
  Settings,
  Shield,
  Bell,
  HelpCircle,
  LogOut,
  ChevronDown,
} from "lucide-react";
import Link from "next/link";
import { Tooltip } from "@/components/ui/tooltip";
import { collectUserRoles, isPlatformSuperAdmin } from "@/lib/auth/roles";

export function UserMenu() {
  const { user, activeSchoolId, logout } = useAuth();
  const [isOpen, setIsOpen] = useState(false);

  if (!user) return null;

  const userRoles = collectUserRoles(user, activeSchoolId);
  const isSuperAdmin = isPlatformSuperAdmin(userRoles);

  const settingsHref = isSuperAdmin ? "/super-admin/settings" : "/settings";
  const securityHref = isSuperAdmin ? "/super-admin/security" : "/settings/security";
  const announcementsHref = isSuperAdmin ? "/super-admin/announcements" : "/dashboard/announcements";

  const fullName =
    user.name || `${user.firstName || ""} ${user.lastName || ""}`.trim() || "User";
  const role =
    userRoles[0]?.replace("_", " ") ||
    (user.userRoles?.[0]?.role?.name || user.userRoles?.[0]?.role)?.replace("_", " ") ||
    user.roles?.[0]?.replace("_", " ") ||
    "Member";
  const initials = fullName
    ? fullName
        .split(" ")
        .map((n: string) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "K";

  return (
    <div className="relative">
      <Tooltip
        content="User Account Menu"
        description="Access profile customization, workspace settings, active logins & sign out"
        position="bottom"
      >
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-2.5 rounded-xl p-1 transition-colors hover:bg-sage-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/30"
          aria-haspopup="menu"
          aria-expanded={isOpen}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-forest-900 text-[11px] font-bold text-ivory-100 ring-2 ring-ivory-50">
            {user.avatar ? (
              <img src={user.avatar} alt="" className="h-full w-full rounded-xl object-cover" />
            ) : (
              initials
            )}
          </div>
          <div className="hidden md:flex flex-col text-left">
            <span className="text-xs font-semibold leading-tight text-charcoal-900">{fullName}</span>
            <span className="text-[11px] font-bold uppercase tracking-wide text-warm-500">{role}</span>
          </div>
          <ChevronDown
            size={14}
            className={`hidden text-warm-400 transition-transform duration-200 sm:block ${isOpen ? "rotate-180" : ""}`}
          />
        </button>
      </Tooltip>

      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-panel animate-in fade-in zoom-in-95 duration-150">
            <div className="border-b border-warm-200/80 bg-ivory-100 p-4">
              <p className="truncate text-sm font-bold text-charcoal-900">{fullName}</p>
              <p className="mt-0.5 truncate text-xs font-medium text-warm-500">{user.email}</p>
              <div className="mt-2.5 inline-flex items-center rounded-full border border-sage-300 bg-sage-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-forest-800">
                {role}
              </div>
            </div>

            <div className="p-1.5 space-y-0.5">
              <MenuLink
                href="/profile"
                icon={User}
                label="My profile"
                hint="View and edit personal details, phone number & avatar"
                onClick={() => setIsOpen(false)}
              />
              <MenuLink
                href={settingsHref}
                icon={Settings}
                label={isSuperAdmin ? "Platform settings" : "School settings"}
                hint="Configure school rules, preferences & integrations"
                onClick={() => setIsOpen(false)}
              />
              <MenuLink
                href={securityHref}
                icon={Shield}
                label="Security & sessions"
                hint="Manage active login sessions, password & MFA settings"
                onClick={() => setIsOpen(false)}
              />
              <MenuLink
                href={announcementsHref}
                icon={Bell}
                label="Announcements"
                hint="View official circulars and system broadcast messages"
                onClick={() => setIsOpen(false)}
              />
            </div>

            <div className="border-t border-warm-200/80 bg-ivory-100/60 p-1.5">
              <Tooltip content="Sign Out of Session" description="Terminate current session safely and return to sign in page" position="left" className="w-full">
                <button
                  onClick={() => {
                    setIsOpen(false);
                    logout();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-danger-600 transition-colors hover:bg-danger-50"
                >
                  <LogOut size={15} />
                  Sign out
                </button>
              </Tooltip>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function MenuLink({ href, icon: Icon, label, hint, onClick }: any) {
  return (
    <Tooltip content={label} description={hint} position="left" className="w-full">
      <Link
        href={href}
        onClick={onClick}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-warm-700 transition-colors hover:bg-sage-100 hover:text-forest-900"
      >
        <Icon size={15} className="text-warm-400" />
        {label}
      </Link>
    </Tooltip>
  );
}
