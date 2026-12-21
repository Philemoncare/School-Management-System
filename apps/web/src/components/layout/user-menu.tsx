"use client";

import React from "react";
import { useAuth } from "@/context/auth-context";
import {
  User,
  Settings,
  Shield,
  Bell,
  LogOut,
  ChevronDown,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { collectUserRoles, isPlatformSuperAdmin } from "@/lib/auth/roles";

export function UserMenu() {
  const { user, activeSchoolId, logout } = useAuth();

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
    <DropdownMenu
      label="Account menu"
      align="right"
      className="w-64"
      trigger={(triggerProps) => (
        <button
          {...triggerProps}
          className="flex items-center gap-2.5 rounded-control p-1 transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40"
          aria-label={`Account menu for ${fullName}`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-control bg-primary text-2xs font-semibold text-primary-foreground">
            {user.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              initials
            )}
          </span>
          <span className="hidden flex-col text-left md:flex">
            <span className="text-sm font-medium leading-tight text-foreground">{fullName}</span>
            <span className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
              {role}
            </span>
          </span>
          <ChevronDown
            size={14}
            className="hidden text-muted-foreground sm:block"
            aria-hidden="true"
          />
        </button>
      )}
    >
      <div className="px-3 py-2">
        <p className="truncate text-sm font-semibold text-foreground">{fullName}</p>
        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>Account</DropdownMenuLabel>
      <DropdownMenuItem href="/profile" icon={User}>
        My profile
      </DropdownMenuItem>
      <DropdownMenuItem href={settingsHref} icon={Settings}>
        {isSuperAdmin ? "Platform settings" : "School settings"}
      </DropdownMenuItem>
      <DropdownMenuItem href={securityHref} icon={Shield}>
        Security &amp; sessions
      </DropdownMenuItem>
      <DropdownMenuItem href={announcementsHref} icon={Bell}>
        Announcements
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        icon={LogOut}
        destructive
        onSelect={() => {
          logout();
        }}
      >
        Sign out
      </DropdownMenuItem>
    </DropdownMenu>
  );
}
