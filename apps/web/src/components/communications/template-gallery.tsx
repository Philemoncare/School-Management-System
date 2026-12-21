'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, LayoutTemplate, RefreshCw, Search, Sparkles } from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import {
  MESSAGE_TEMPLATE_CATEGORY_LABELS,
  renderSchoolTemplate,
  SchoolMessageTemplate,
  RenderedSchoolTemplate,
} from '@/lib/message-templates';

interface MessageTemplateGalleryProps {
  activeId?: string | null;
  onSelect: (template: RenderedSchoolTemplate) => void;
  className?: string;
  title?: string;
  description?: string;
  maxHeightClass?: string;
}

/**
 * Ready-to-use message gallery shared by announcements and broadcasts. It loads
 * the built-in templates plus the school's saved ones in a single request and
 * keeps them usable even if the request fails once.
 */
export function MessageTemplateGallery({
  activeId,
  onSelect,
  className = '',
  title = 'Message templates',
  description = 'Pick a proven message, then make it yours.',
  maxHeightClass = 'max-h-72',
}: MessageTemplateGalleryProps) {
  const [templates, setTemplates] = useState<SchoolMessageTemplate[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; label: string }>>([]);
  const [schoolName, setSchoolName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/communications/templates');
      setSchoolName(data?.schoolName ?? '');
      setCategories(Array.isArray(data?.categories) ? data.categories : []);
      setTemplates([
        ...(Array.isArray(data?.custom) ? data.custom : []),
        ...(Array.isArray(data?.system) ? data.system : []),
      ]);
    } catch (err: any) {
      setError(err?.message || 'Templates could not be loaded.');
      setTemplates([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visibleTemplates = useMemo(() => {
    const term = search.trim().toLowerCase();
    return templates.filter((template) => {
      if (filter !== 'ALL' && template.category !== filter) return false;
      if (!term) return true;
      return `${template.name} ${template.description || ''} ${template.content}`
        .toLowerCase()
        .includes(term);
    });
  }, [templates, filter, search]);

  function apply(template: SchoolMessageTemplate) {
    onSelect(renderSchoolTemplate(template, { schoolName }));
  }

  return (
    <div className={`rounded-3xl border border-sage-100 bg-sage-50/40 p-4 sm:p-5 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-700 text-white">
            <LayoutTemplate size={17} />
          </div>
          <div>
            <p className="text-sm font-semibold text-forest-950">{title}</p>
            <p className="text-[11px] font-bold text-forest-800/60">
              {loading
                ? 'Loading your template library…'
                : `${templates.length} ready-to-use message${templates.length === 1 ? '' : 's'}`}
            </p>
          </div>
        </div>
        {error && (
          <button
            type="button"
            onClick={load}
            className="flex items-center gap-1.5 rounded-xl border border-warm-200 bg-card px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-warm-600 transition-colors hover:border-sage-300"
          >
            <RefreshCw size={13} /> Retry
          </button>
        )}
      </div>

      {loading ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="h-[82px] animate-pulse rounded-2xl border border-warm-100 bg-card/70"
            />
          ))}
        </div>
      ) : error ? (
        <p className="mt-4 rounded-xl border border-danger-200 bg-danger-50 px-3 py-3 text-xs font-semibold text-danger-700">
          {error}
        </p>
      ) : (
        <>
          <div className="relative mt-4">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-warm-400"
            />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search templates by name or message…"
              className="w-full rounded-xl border border-warm-200 bg-card py-2 pl-9 pr-3 text-xs font-medium text-charcoal-900 placeholder:text-warm-400 outline-hidden focus:border-forest-600 focus:ring-2 focus:ring-forest-600/20"
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {['ALL', ...categories.map((category) => category.id)].map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => setFilter(category)}
                className={`rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide transition-colors ${
                  filter === category
                    ? 'bg-forest-700 text-white'
                    : 'border border-warm-200 bg-card text-warm-500 hover:border-sage-300'
                }`}
              >
                {category === 'ALL'
                  ? 'All'
                  : MESSAGE_TEMPLATE_CATEGORY_LABELS[category] ?? category}
              </button>
            ))}
          </div>

          <div className={`mt-3 grid gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3 ${maxHeightClass}`}>
            {visibleTemplates.map((template) => {
              const active = activeId === template.id;
              return (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => apply(template)}
                  className={`rounded-2xl border p-3 text-left transition-all ${
                    active
                      ? 'border-forest-600 bg-card shadow-xs ring-1 ring-forest-200'
                      : 'border-warm-100 bg-card/70 hover:border-sage-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-forest-700">
                      {MESSAGE_TEMPLATE_CATEGORY_LABELS[template.category || ''] ??
                        template.category ??
                        'General'}
                    </span>
                    {active ? (
                      <Check size={13} className="text-forest-700" />
                    ) : template.system ? (
                      <Sparkles size={12} className="text-warm-300" />
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs font-bold leading-snug text-charcoal-900">
                    {template.name}
                  </p>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-warm-500">
                    {template.description || template.content}
                  </p>
                </button>
              );
            })}
            {visibleTemplates.length === 0 && (
              <p className="col-span-full rounded-xl bg-card/70 p-4 text-center text-xs font-medium text-warm-500">
                {search.trim()
                  ? 'No template matches that search.'
                  : 'No templates in this category yet. Pick another category or write your own message.'}
              </p>
            )}
          </div>

          <p className="mt-3 text-[10px] font-semibold text-warm-400">
            Templates are a starting point. Edit every detail before sending.
          </p>
        </>
      )}
    </div>
  );
}
