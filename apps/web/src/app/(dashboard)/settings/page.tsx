'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { Settings as SettingsIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  SettingsError,
  SettingsLoading,
  SettingsPageHeader,
  useSettingsAccess,
} from '@/components/settings/settings-ui';
import { visibleSettingsGroups } from '@/config/settings-nav';

export default function SettingsCenter() {
  const { roles, canManage: canManageSettings } = useSettingsAccess();
  const [school, setSchool] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    apiFetch('/schools/me')
      .then(setSchool)
      .catch((err) => setError(err.message || 'Unable to load school profile'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <SettingsLoading label="Loading settings center" />;
  if (error) {
    return <SettingsError title="Unable to load settings" message={error} onRetry={load} />;
  }

  const greeting = school?.name ? `for ${school.name}` : 'for your school';
  const groups = visibleSettingsGroups(roles).filter((group) =>
    group.items.some((item) => item.href !== '/settings'),
  );

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <SettingsPageHeader
        title="School Settings"
        description={`Manage configuration ${greeting}. Changes are saved to your school workspace and take effect immediately.`}
        actions={
          canManageSettings && (
            <Link href="/settings/profile">
              <Button leftIcon={<SettingsIcon className="w-4 h-4" />}>School Profile</Button>
            </Link>
          )
        }
      />

      {groups.map((group) => (
        <section key={group.group} className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-warm-500">
            {group.group}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {group.items
              .filter((item) => item.href !== '/settings')
              .map((item) => (
                <Link key={item.id} href={item.href} className="group">
                  <Card className="h-full transition-all group-hover:border-forest-300 group-hover:shadow-md">
                    <CardHeader className="pb-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-50 text-forest-700">
                          <item.icon className="h-4 w-4" />
                        </span>
                        <CardTitle className="text-sm">{item.label}</CardTitle>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <CardDescription className="text-xs leading-relaxed">
                        {item.description}
                      </CardDescription>
                    </CardContent>
                  </Card>
                </Link>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
