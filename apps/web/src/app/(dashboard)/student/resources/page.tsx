'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Badge, humanizeStatus } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import {
  BookOpen,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Link as LinkIcon,
  Video,
} from 'lucide-react';

interface ResourceItem {
  id: string;
  title: string;
  description: string | null;
  type: string;
  url: string;
  available: boolean;
  previewType: 'pdf' | 'image' | null;
  subjectId: string | null;
  subjectName: string | null;
  subjectCode: string | null;
  teacherName: string | null;
  academicYearId: string | null;
  academicYearName: string | null;
  termId: string | null;
  termName: string | null;
  createdAt: string;
}

interface ResourceOptions {
  subjects: { id: string; name: string; code: string }[];
  academicYears: { id: string; name: string }[];
  terms: { id: string; name: string }[];
  types: string[];
}

const TYPE_LABELS: Record<string, string> = {
  NOTE: 'Notes',
  SLIDES: 'Slides',
  WORKSHEET: 'Worksheet',
  PAST_QUESTION: 'Past questions',
  VIDEO: 'Video',
  LINK: 'Link',
  BOOK: 'Book',
  OTHER: 'Other',
};

const PAGE_SIZE = 12;

function typeLabel(type: string) {
  return TYPE_LABELS[type] ?? humanizeStatus(type);
}

function TypeIcon({ type }: { type: string }) {
  if (type === 'VIDEO') return <Video className="h-4 w-4" aria-hidden="true" />;
  if (type === 'LINK') return <LinkIcon className="h-4 w-4" aria-hidden="true" />;
  if (type === 'PAST_QUESTION' || type === 'NOTE' || type === 'WORKSHEET' || type === 'SLIDES') {
    return <FileText className="h-4 w-4" aria-hidden="true" />;
  }
  return <BookOpen className="h-4 w-4" aria-hidden="true" />;
}

export default function StudentResourcesPage() {
  const [items, setItems] = useState<ResourceItem[]>([]);
  const [options, setOptions] = useState<ResourceOptions>({
    subjects: [],
    academicYears: [],
    terms: [],
    types: [],
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [academicYearId, setAcademicYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [type, setType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<ResourceItem | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (search.trim()) params.set('search', search.trim());
      if (subjectId) params.set('subjectId', subjectId);
      if (academicYearId) params.set('academicYearId', academicYearId);
      if (termId) params.set('termId', termId);
      if (type) params.set('type', type);

      const data = await apiFetch(`/student/resources?${params.toString()}`);
      setItems(Array.isArray(data?.items) ? data.items : []);
      setTotal(Number(data?.total ?? 0));
      if (data?.options) {
        setOptions({
          subjects: data.options.subjects ?? [],
          academicYears: data.options.academicYears ?? [],
          terms: data.options.terms ?? [],
          types: data.options.types ?? [],
        });
      }
    } catch (err) {
      setItems([]);
      setTotal(0);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, search, subjectId, academicYearId, termId, type]);

  useEffect(() => {
    load();
  }, [load]);

  const activeFilterCount = [subjectId, academicYearId, termId, type].filter(Boolean).length;
  const hasFilters = activeFilterCount > 0 || search.trim().length > 0;

  function resetFilters() {
    setSearch('');
    setSubjectId('');
    setAcademicYearId('');
    setTermId('');
    setType('');
    setPage(1);
  }

  async function handleDownload(resource: ResourceItem) {
    setDownloadingId(resource.id);
    try {
      const result = await apiFetch(`/student/resources/${resource.id}/download`);
      if (!result?.url) {
        showFeedback('ERROR', 'This resource does not have a downloadable file.');
        return;
      }
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Learning"
        title="Learning resources & past questions"
        description="Notes, slides, worksheets and past questions published for your class by your teachers."
      />

      <Card className="p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          <div className="xl:col-span-2">
            <SearchField
              value={search}
              onValueChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              debounceMs={300}
              placeholder="Search by title, description or subject…"
              aria-label="Search learning resources"
            />
          </div>
          <Select
            label="Subject"
            value={subjectId}
            onChange={(event) => {
              setSubjectId(event.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All subjects' },
              ...options.subjects.map((subject) => ({
                value: subject.id,
                label: subject.code ? `${subject.name} (${subject.code})` : subject.name,
              })),
            ]}
          />
          <Select
            label="Academic year"
            value={academicYearId}
            onChange={(event) => {
              setAcademicYearId(event.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All years' },
              ...options.academicYears.map((year) => ({ value: year.id, label: year.name })),
            ]}
          />
          <Select
            label="Term"
            value={termId}
            onChange={(event) => {
              setTermId(event.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All terms' },
              ...options.terms.map((term) => ({ value: term.id, label: term.name })),
            ]}
          />
        </div>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="sm:w-64">
            <Select
              label="Resource type"
              value={type}
              onChange={(event) => {
                setType(event.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All types' },
                ...options.types.map((item) => ({ value: item, label: typeLabel(item) })),
              ]}
            />
          </div>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              Clear search and filters
            </Button>
          )}
        </div>
      </Card>

      {loading ? (
        <Card className="p-4 sm:p-6">
          <SkeletonTable rows={6} />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Resources could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={load}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : items.length === 0 ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title={hasFilters ? 'No resources match your search' : 'No resources published yet'}
            description={
              hasFilters
                ? 'Try a different subject, academic year, term or resource type.'
                : 'Your teachers have not published any learning resources or past questions for your class yet.'
            }
            actionButton={
              hasFilters ? (
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  Clear search and filters
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {items.map((resource) => (
              <Card key={resource.id} className="flex flex-col gap-4 p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground">
                    <TypeIcon type={resource.type} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold leading-snug text-foreground">
                      {resource.title}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{typeLabel(resource.type)}</Badge>
                      {resource.subjectName && (
                        <Badge variant="outline">
                          {resource.subjectCode
                            ? `${resource.subjectName} (${resource.subjectCode})`
                            : resource.subjectName}
                        </Badge>
                      )}
                      {resource.available ? (
                        <Badge variant="success">Available</Badge>
                      ) : (
                        <Badge variant="error">Unavailable</Badge>
                      )}
                    </div>
                  </div>
                </div>

                {resource.description && (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {resource.description}
                  </p>
                )}

                <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
                  {resource.academicYearName && (
                    <div className="flex gap-2">
                      <dt className="font-medium text-foreground">Academic year</dt>
                      <dd>{resource.academicYearName}</dd>
                    </div>
                  )}
                  {resource.termName && (
                    <div className="flex gap-2">
                      <dt className="font-medium text-foreground">Term</dt>
                      <dd>{resource.termName}</dd>
                    </div>
                  )}
                  {resource.teacherName && (
                    <div className="flex gap-2">
                      <dt className="font-medium text-foreground">Published by</dt>
                      <dd>{resource.teacherName}</dd>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <dt className="font-medium text-foreground">Added</dt>
                    <dd>{new Date(resource.createdAt).toLocaleDateString()}</dd>
                  </div>
                </dl>

                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  {resource.previewType && (
                    <Button variant="outline" size="sm" onClick={() => setPreview(resource)}>
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      Preview
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={downloadingId === resource.id}
                    onClick={() => handleDownload(resource)}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Download
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => window.open(resource.url, '_blank', 'noopener,noreferrer')}
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    Open link
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            onPageChange={setPage}
            isLoading={loading}
          />
        </>
      )}

      <Modal
        isOpen={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview?.title ?? 'Preview'}
        size="xl"
        description={
          preview?.previewType === 'pdf'
            ? 'PDF preview. If the file does not display, open it in a new tab.'
            : 'Image preview.'
        }
        footerActions={
          preview ? (
            <>
              <Button variant="outline" size="sm" onClick={() => setPreview(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => window.open(preview.url, '_blank', 'noopener,noreferrer')}
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                Open in new tab
              </Button>
            </>
          ) : undefined
        }
      >
        {preview?.previewType === 'pdf' ? (
          <iframe
            src={preview.url}
            title={preview.title}
            className="h-[70vh] w-full rounded-surface border border-border"
          />
        ) : preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview.url}
            alt={preview.title}
            className="mx-auto max-h-[70vh] w-auto rounded-surface border border-border"
          />
        ) : null}
      </Modal>
    </div>
  );
}
