'use client';

import React, { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, type AlertType } from '@/components/ui/alert';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner } from '@/components/ui/loading-state';
import { PageHeader } from '@/components/layout/page-header';

/**
 * Shared building blocks that define the SchooMA Settings standard.
 *
 * Every settings page must use:
 *  - useSettingsAccess() for role gating (never inline collectUserRoles copies)
 *  - <SettingsPageHeader> for the page title/description/actions row
 *  - <SettingsSection> for each grouped card (never hand-rolled section markup)
 *  - <SettingRow> for "opens another page" links (single owner of that row)
 *  - <SettingsLoading> / <SettingsError> for initial states
 *  - <SettingsNotice> for save success/error banners
 *
 * These are thin compositions of the shared design-system primitives
 * (PageHeader / Card / Alert / ErrorState / LoadingSpinner) so settings pages
 * look and behave exactly like every other page in the portal.
 */

/** Roles that may modify school settings unless a page narrows/widens them. */
export const DEFAULT_SETTINGS_ROLES = ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'];

/**
 * Standard access check for Settings pages, resolved against the active
 * school so memberships from other schools never grant access here.
 */
export function useSettingsAccess(allowedRoles: string[] = DEFAULT_SETTINGS_ROLES) {
  const { user, activeSchoolId } = useAuth();
  const roles = user ? collectUserRoles(user, activeSchoolId || undefined) : [];
  const canManage = roles.some((r) => allowedRoles.includes(r));
  return { roles, canManage };
}

export function SettingsPageHeader({
  title,
  description,
  badge,
  actions,
  children,
}: {
  title: string;
  description?: string;
  badge?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <PageHeader title={title} description={description} badge={badge} actions={actions}>
      {children}
    </PageHeader>
  );
}

export function SettingsSection({
  title,
  description,
  icon: Icon,
  actions,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="flex items-start gap-2">
          {Icon && <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />}
          <div className="min-w-0">
            <CardTitle>{title}</CardTitle>
            {description && (
              <p className="mt-1 text-sm text-muted-foreground">{description}</p>
            )}
          </div>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

/**
 * One navigable sub-setting inside a settings section. The single canonical
 * implementation (previously duplicated across four settings pages).
 */
export function SettingRow({
  label,
  description,
  icon: Icon,
  href,
  canManage,
}: {
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  href: string;
  canManage: boolean;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-surface border border-border p-3 transition-colors hover:bg-muted/60"
    >
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
      {!canManage && (
        <span className="text-overline shrink-0 text-muted-foreground">View only</span>
      )}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}

export function SettingsLoading({ label = 'Loading settings…' }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] w-full items-center justify-center">
      <LoadingSpinner label={label} />
    </div>
  );
}

/** Compact inline busy indicator for panels that refresh without a full page load. */
export function SettingsInlineLoading({ label = 'Refreshing…' }: { label?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      {label}
    </p>
  );
}

export function SettingsError({
  title = 'Unable to load settings',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <ErrorState
      title={title}
      description={message}
      action={
        onRetry ? (
          <Button variant="outline" onClick={onRetry}>
            Try again
          </Button>
        ) : undefined
      }
    />
  );
}

export function SettingsNotice({
  kind,
  message,
  title,
}: {
  kind: 'error' | 'success' | 'info' | 'warning';
  message: ReactNode;
  title?: string;
}) {
  const type: AlertType = kind;
  return (
    <Alert type={type} title={title}>
      {message}
    </Alert>
  );
}
