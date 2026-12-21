"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings } from "lucide-react";
import { useSettingsAccess } from "@/components/settings/settings-ui";
import { visibleSettingsGroups } from "@/config/settings-nav";
import { cn } from "@/lib/utils";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { roles } = useSettingsAccess();
  const visibleGroups = visibleSettingsGroups(roles);
  const allItems = visibleGroups.flatMap((group) => group.items);

  const isActive = (href: string) =>
    pathname === href || (href !== "/settings" && pathname.startsWith(`${href}/`));

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4 lg:gap-8">
        <aside className="min-w-0 lg:col-span-1">
          <div className="lg:sticky lg:top-4 lg:space-y-5">
            <div className="hidden items-center gap-2 px-2 text-foreground lg:flex">
              <Settings size={16} className="text-primary" aria-hidden="true" />
              <span className="text-sm font-semibold">Settings</span>
            </div>

            <nav
              aria-label="Settings sections"
              className="no-scrollbar -mx-1 overflow-x-auto px-1 pb-1 lg:hidden"
            >
              <div className="flex gap-1.5">
                {allItems.map((item) => {
                  const active = isActive(item.href);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1.5 rounded-control border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40",
                        active
                          ? "border-primary/30 bg-accent text-accent-foreground"
                          : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      <Icon size={14} aria-hidden="true" />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </nav>

            <div className="hidden space-y-5 lg:block">
              {visibleGroups.map((group) => (
                <div key={group.group}>
                  <h3 className="mb-2 px-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {group.group}
                  </h3>
                  <nav aria-label={group.group} className="space-y-0.5">
                    {group.items.map((item) => {
                      const active = isActive(item.href);
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "sidebar-link w-full",
                            active
                              ? "bg-accent font-semibold text-accent-foreground"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          {active && (
                            <span
                              className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full bg-primary"
                              aria-hidden="true"
                            />
                          )}
                          <Icon
                            size={16}
                            className={active ? "text-primary" : "text-muted-foreground"}
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </nav>
                </div>
              ))}
            </div>
          </div>
        </aside>

        <div className="min-w-0 lg:col-span-3">{children}</div>
      </div>
    </div>
  );
}
