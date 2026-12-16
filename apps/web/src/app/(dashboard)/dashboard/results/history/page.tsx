'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, apiFetchBlob, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
import { StatusBadge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableEmptyRow,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Download, FileSpreadsheet, RefreshCw, UploadCloud } from 'lucide-react';

const PAGE_SIZE = 10;

interface HistoryGroup {
  id: string;
  academicYear: { id: string; name: string } | null;
  term: { id: string; name: string } | null;
  class: { id: string; name: string } | null;
  totalStudents: number;
  published: number;
  generated: number;
  draft: number;
  locked: number;
  lastPublishedAt: string | null;
}

function formatDateTime(value?: string | null) {
  if (!value) return 'Not published';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function groupStatus(group: HistoryGroup) {
  if (group.locked > 0 && group.published === 0 && group.generated === 0) return 'LOCKED';
  if (group.published > 0 || group.locked > 0) return 'PUBLISHED';
  if (group.generated > 0) return 'GENERATED';
  return 'DRAFT';
}

export default function ResultHistoryPage() {
  const { activeSchoolId } = useAuth();
  const router = useRouter();

  const [groups, setGroups] = useState<HistoryGroup[]>([]);
  const [years, setYears] = useState<{ id: string; name: string }[]>([]);
  const [academicYearId, setAcademicYearId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);

  const [publishTarget, setPublishTarget] = useState<HistoryGroup | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (academicYearId) params.set('academicYearId', academicYearId);
      const [historyData, yearData] = await Promise.all([
        apiFetch(`/results/history${params.toString() ? `?${params.toString()}` : ''}`),
        apiFetch('/academic-years').catch(() => []),
      ]);
      setGroups(Array.isArray(historyData) ? historyData : []);
      setYears(
        (Array.isArray(yearData) ? yearData : []).map((year: any) => ({ id: year.id, name: year.name })),
      );
    } catch (err) {
      setGroups([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [academicYearId]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void load();
  }, [activeSchoolId, load]);

  useEffect(() => {
    setPage(1);
  }, [academicYearId, search]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return groups;
    return groups.filter((group) =>
      [group.class?.name, group.term?.name, group.academicYear?.name]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [groups, search]);

  const paged = useMemo(
    () => visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visible, page],
  );

  async function publishBatch(group: HistoryGroup) {
    if (!group.class?.id || !group.academicYear?.id) {
      showFeedback('ERROR', 'This batch has no class or academic year, so it cannot be published.');
      return;
    }
    setPublishing(true);
    try {
      const result: any = await apiFetch('/results/report-cards/publish', {
        method: 'PATCH',
        body: JSON.stringify({
          classId: group.class.id,
          academicYearId: group.academicYear.id,
          termId: group.term?.id ?? null,
        }),
      });
      showFeedback('SUCCESS', result?.message || 'Report cards published.');
      setPublishTarget(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setPublishing(false);
    }
  }

  async function downloadBatch(group: HistoryGroup) {
    if (!group.class?.id || !group.academicYear?.id) {
      showFeedback('ERROR', 'This batch has no class or academic year, so it cannot be downloaded.');
      return;
    }
    setDownloadingId(group.id);
    try {
      const params = new URLSearchParams({
        classId: group.class.id,
        academicYearId: group.academicYear.id,
      });
      if (group.term?.id) params.set('termId', group.term.id);
      const { blob, filename } = await apiFetchBlob(`/results/report-cards/batch/pdf?${params.toString()}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || 'report-cards.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Results history"
        description="Every report card batch stored for your school, grouped by academic year, term and class, with the publication state recorded for each batch."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={() => router.push('/dashboard/results')}>
              Back to results
            </Button>
          </>
        }
      />

      <Card className="p-4 sm:p-5">
        <FilterBar
          activeCount={[academicYearId, search.trim()].filter(Boolean).length}
          onReset={() => {
            setAcademicYearId('');
            setSearch('');
          }}
        >
          <div className="w-full sm:w-64">
            <Select
              label="Academic year"
              value={academicYearId}
              onChange={(event) => setAcademicYearId(event.target.value)}
              options={[{ value: '', label: 'All academic years' }, ...years.map((year) => ({ value: year.id, label: year.name }))]}
            />
          </div>
          <div className="w-full sm:w-72">
            <SearchField value={search} onValueChange={setSearch} placeholder="Search class, term or year" />
          </div>
        </FilterBar>
      </Card>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-4 sm:p-6">
            <SkeletonTable rows={6} />
          </div>
        ) : error ? (
          <div className="p-4 sm:p-6">
            <ErrorState
              title="The results archive could not be loaded"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void load()}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Academic year</TableHead>
                    <TableHead>Term</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead align="right">Cards</TableHead>
                    <TableHead align="right">Published</TableHead>
                    <TableHead align="right">Generated</TableHead>
                    <TableHead align="right">Locked</TableHead>
                    <TableHead align="right">Draft</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Last published</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={11}>
                      <EmptyState
                        icon={<FileSpreadsheet className="h-6 w-6" />}
                        title="No report card batches"
                        description="Generate report cards for a class and every batch will be listed here with its publication state."
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((group) => {
                      const scoped = Boolean(group.class?.id && group.academicYear?.id);
                      return (
                        <TableRow key={group.id}>
                          <TableCell className="font-medium text-foreground">
                            {group.academicYear?.name || '—'}
                          </TableCell>
                          <TableCell>{group.term?.name || 'Annual'}</TableCell>
                          <TableCell>{group.class?.name || '—'}</TableCell>
                          <TableCell align="right">{group.totalStudents}</TableCell>
                          <TableCell align="right">{group.published}</TableCell>
                          <TableCell align="right">{group.generated}</TableCell>
                          <TableCell align="right">{group.locked}</TableCell>
                          <TableCell align="right">{group.draft}</TableCell>
                          <TableCell>
                            <StatusBadge status={groupStatus(group)} />
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatDateTime(group.lastPublishedAt)}
                          </TableCell>
                          <TableCell align="right">
                            <div className="flex justify-end gap-2">
                              <Button
                                variant="outline"
                                size="xs"
                                disabled={!scoped}
                                isLoading={downloadingId === group.id}
                                leftIcon={<Download className="h-3.5 w-3.5" />}
                                onClick={() => void downloadBatch(group)}
                              >
                                PDF
                              </Button>
                              <Button
                                variant="primary"
                                size="xs"
                                disabled={!scoped || group.generated === 0}
                                leftIcon={<UploadCloud className="h-3.5 w-3.5" />}
                                onClick={() => setPublishTarget(group)}
                              >
                                Publish
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            {visible.length > 0 ? (
              <div className="border-t border-border px-4 py-3">
                <Pagination page={page} pageSize={PAGE_SIZE} total={visible.length} onPageChange={setPage} />
              </div>
            ) : null}
          </>
        )}
      </Card>

      <ConfirmDialog
        isOpen={publishTarget !== null}
        onClose={() => (publishing ? undefined : setPublishTarget(null))}
        onConfirm={() => publishTarget && void publishBatch(publishTarget)}
        title="Publish report cards"
        description={
          publishTarget
            ? `This approves and publishes the ${publishTarget.generated} generated report card${
                publishTarget.generated === 1 ? '' : 's'
              } for ${publishTarget.class?.name || 'this class'}${
                publishTarget.term?.name ? ` · ${publishTarget.term.name}` : ' · annual'
              }. Students and guardians will be able to download them.`
            : undefined
        }
        confirmLabel="Publish report cards"
        isLoading={publishing}
      />
    </div>
  );
}
