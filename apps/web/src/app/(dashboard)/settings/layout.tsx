'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Settings } from 'lucide-react';
import { useSettingsAccess } from '@/components/settings/settings-ui';
import { visibleSettingsGroups } from '@/config/settings-nav';

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { roles } = useSettingsAccess();
  const visibleGroups = visibleSettingsGroups(roles);

  return (
    <div className="max-w-7xl mx-auto">
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        <aside className="lg:col-span-1 space-y-6 lg:sticky lg:top-8 self-start">
          <div className="flex items-center gap-2 px-1 text-charcoal-900">
            <Settings size={18} className="text-warm-400" />
            <span className="text-sm font-bold uppercase tracking-wide">Settings</span>
          </div>
          {visibleGroups.map((group) => (
            <div key={group.group}>
              <h3 className="text-[11px] font-semibold text-warm-400 uppercase tracking-wide mb-2 px-4">
                {group.group}
              </h3>
              <nav className="space-y-1" aria-label={group.group}>
                {group.items.map((item) => {
                  const active =
                    pathname === item.href ||
                    (item.href !== '/settings' && pathname.startsWith(`${item.href}/`));
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
                        active
                          ? 'bg-forest-700 text-white shadow-lg shadow-sage-100'
                          : 'text-warm-600 hover:bg-warm-100'
                      }`}
                    >
                      <item.icon size={16} />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          ))}
        </aside>
        <div className="lg:col-span-3 min-w-0">{children}</div>
      </div>
    </div>
  );
}
