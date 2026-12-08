"use client";

import React from "react";

interface PageHeaderProps {
  title: string;
  description?: string;
  badge?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}

export function PageHeader({ title, description, badge, actions, children }: PageHeaderProps) {
  return (
    <div className="mb-4 space-y-1.5 border-b border-warm-200/80 pb-3.5 sm:mb-5">
      <div className="flex flex-col justify-between gap-2.5 md:flex-row md:items-center">
        <div className="space-y-1">
          {badge && (
            <p className="text-[10px] font-bold uppercase tracking-wider text-forest-700">
              {badge}
            </p>
          )}
          <h1 className="text-xl font-bold leading-tight tracking-tight text-charcoal-900 sm:text-2xl">
            {title}
          </h1>
          {description && (
            <p className="max-w-2xl text-xs leading-relaxed text-warm-600">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="pt-1">{children}</div>}
    </div>
  );
}
