'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { Input, Select } from '@/components/ui/input';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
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
import { Textarea } from '@/components/ui/textarea';
import { CheckCircle2, FileSpreadsheet, RefreshCw, Save, XCircle } from 'lucide-react';

const PAGE_SIZE = 10;
const RESULT_LIMIT = 100;

interface SubjectResultOption {
  id: string;
  percentage: number;
  grade: string;
  status: string;
  student?: { id: string; firstName?: string | null; lastName?: string | null; studentNumber?: string | null };
  subject?: { id: string; name?: string | null };
  class?: { id: string; name?: string | null } | null;
  term?: { id: string; name?: string | null } | null;
}

interface CorrectionRequest {
  id: string;
  reason: string;
  previousScore: number;
  newScore: number;
  status: string;
  createdAt: string;
  reviewedAt: string | null;
  student?: { firstName?: string | null; lastName?: string | null; studentNumber?: string | null };
  requestedBy?: { firstName?: string | null; lastName?: string | null } | null;
  reviewedBy?: { firstName?: string | null; lastName?: string | null } | null;
  subjectResult?: {
    subject?: { name?: string | null };
    class?: { name?: string | null } | null;
    term?: { name?: string | null } | null;
    academicYear?: { name?: string | null } | null;
  } | null;
}

function personName(person?: { firstName?: string | null; lastName?: string | null } | null) {
  if (!person) return 'Unknown';
  return [person.firstName, person.lastName].filter(Boolean).join(' ') || 'Unknown';
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function ResultCorrectionsPage() {
  const { activeSchoolId } = useAuth();
  const router = useRouter();

  const [requests, setRequests] = useState<CorrectionRequest[]>([]);
  const [results, setResults] = useState<SubjectResultOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [resultsError, setResultsError] = useState('');

  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [resultSearch, setResultSearch] = useState('');
  const [form, setForm] = useState({ subjectResultId: '', newScore: '', reason: '' });
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [decision, setDecision] = useState<{ request: CorrectionRequest; action: 'approve' | 'reject' } | null>(null);
  const [comments, setComments] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      const data = await apiFetch(`/results/corrections${params.toString() ? `?${params.toString()}` : ''}`);
      setRequests(Array.isArray(data) ? data : []);
    } catch (err) {
      setRequests([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  const loadResults = useCallback(async () => {
    setResultsError('');
    try {
      const params = new URLSearchParams();
      if (resultSearch.trim()) params.set('search', resultSearch.trim());
      const data = await apiFetch(`/results/subject-results${params.toString() ? `?${params.toString()}` : ''}`);
      setResults(Array.isArray(data) ? data.slice(0, RESULT_LIMIT) : []);
    } catch (err) {
      setResults([]);
      setResultsError(ApiError.getStandardErrorMessage(err));
    }
  }, [resultSearch]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadRequests();
  }, [activeSchoolId, loadRequests]);

  useEffect(() => {
    if (!activeSchoolId) return;
    void loadResults();
  }, [activeSchoolId, loadResults]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, search]);

  const visibleRequests = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return requests;
    return requests.filter((request) =>
      [
        personName(request.student),
        request.student?.studentNumber,
        request.subjectResult?.subject?.name,
        request.subjectResult?.class?.name,
        request.reason,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [requests, search]);

  const pagedRequests = useMemo(
    () => visibleRequests.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visibleRequests, page],
  );

  const selectedResult = useMemo(
    () => results.find((result) => result.id === form.subjectResultId) || null,
    [results, form.subjectResultId],
  );

  const resultOptions = useMemo(
    () =>
      results.map((result) => ({
        value: result.id,
        label: `${personName(result.student)} (${result.student?.studentNumber || 'no number'}) — ${
          result.subject?.name || 'Subject'
        } — ${Number(result.percentage ?? 0).toFixed(1)}%`,
        description: [result.class?.name, result.term?.name].filter(Boolean).join(' · ') || undefined,
      })),
    [results],
  );

  async function submitRequest(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    if (!form.subjectResultId) {
      setFormError('Select the result you want to correct.');
      return;
    }
    const score = Number(form.newScore);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      setFormError('Enter a corrected score between 0 and 100.');
      return;
    }
    if (form.reason.trim().length < 5) {
      setFormError('Provide a reason of at least 5 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/results/corrections', {
        method: 'POST',
        body: JSON.stringify({
          subjectResultId: form.subjectResultId,
          newScore: score,
          reason: form.reason.trim(),
        }),
      });
      showFeedback('SUCCESS', 'Correction request submitted and awaiting review.');
      setForm({ subjectResultId: '', newScore: '', reason: '' });
      await loadRequests();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setFormError(message);
      showFeedback('ERROR', message);
    } finally {
      setSubmitting(false);
    }
  }

  async function submitDecision() {
    if (!decision) return;
    if (decision.action === 'reject' && comments.trim().length < 5) {
      setDecisionError('Give the requester a reason of at least 5 characters.');
      return;
    }
    setDecisionError('');
    setProcessingId(decision.request.id);
    try {
      await apiFetch(`/results/corrections/${decision.request.id}/${decision.action}`, {
        method: 'PATCH',
        body: JSON.stringify({ comments: comments.trim() || undefined }),
      });
      showFeedback(
        'SUCCESS',
        decision.action === 'approve'
          ? 'Correction approved and applied to the result.'
          : 'Correction request rejected.',
      );
      setDecision(null);
      setComments('');
      await loadRequests();
      await loadResults();
    } catch (err) {
      const message = ApiError.getStandardErrorMessage(err);
      setDecisionError(message);
      showFeedback('ERROR', message);
    } finally {
      setProcessingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Academic"
        title="Result corrections"
        description="Request a change to a stored subject result. Every request, decision and reason is written to the audit trail."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadRequests()}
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

      <Card>
        <CardHeader>
          <CardTitle>New correction request</CardTitle>
          <CardDescription>
            Only a result that already exists can be corrected. The current score is stored with the request so the
            change stays auditable.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitRequest} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <SearchField
                value={resultSearch}
                onValueChange={setResultSearch}
                placeholder="Search student, number or subject"
              />
              <Select
                label="Result to correct"
                required
                searchable
                value={form.subjectResultId}
                onChange={(event) => setForm({ ...form, subjectResultId: event.target.value })}
                options={resultOptions}
                placeholder={results.length ? 'Select a result' : 'No results match this search'}
                emptyMessage="No results match this search"
              />
            </div>

            {resultsError ? (
              <Alert type="error" compact>
                {resultsError}
              </Alert>
            ) : null}

            {selectedResult ? (
              <div className="grid grid-cols-1 gap-3 rounded-md border border-border p-4 sm:grid-cols-3">
                <div>
                  <p className="text-overline">Student</p>
                  <p className="text-sm font-medium text-foreground">{personName(selectedResult.student)}</p>
                  <p className="text-xs text-muted-foreground">{selectedResult.student?.studentNumber || '—'}</p>
                </div>
                <div>
                  <p className="text-overline">Subject</p>
                  <p className="text-sm font-medium text-foreground">{selectedResult.subject?.name || '—'}</p>
                  <p className="text-xs text-muted-foreground">{selectedResult.class?.name || 'No class'}</p>
                </div>
                <div>
                  <p className="text-overline">Current score</p>
                  <p className="text-sm font-medium text-foreground">
                    {Number(selectedResult.percentage ?? 0).toFixed(1)}% · grade {selectedResult.grade}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Status: {selectedResult.status}
                  </p>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Input
                label="Corrected score (%)"
                type="number"
                min={0}
                max={100}
                step="0.1"
                required
                value={form.newScore}
                onChange={(event) => setForm({ ...form, newScore: event.target.value })}
                placeholder="e.g. 78"
              />
              <div className="lg:col-span-2">
                <Textarea
                  label="Reason for the correction"
                  required
                  value={form.reason}
                  onChange={(event) => setForm({ ...form, reason: event.target.value })}
                  placeholder="Explain what was mis-recorded and how the new score was verified."
                />
              </div>
            </div>

            {formError ? (
              <Alert type="error" compact>
                {formError}
              </Alert>
            ) : null}

            <div className="flex justify-end">
              <Button type="submit" isLoading={submitting} leftIcon={<Save className="h-4 w-4" />}>
                Submit request
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <h2 className="text-base font-semibold text-foreground">Correction requests</h2>
          <p className="text-xs text-muted-foreground">
            Approving a request rewrites the stored score, recalculates the overall result and re-ranks the class.
          </p>
        </div>
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <FilterBar
            activeCount={[statusFilter, search.trim()].filter(Boolean).length}
            onReset={() => {
              setStatusFilter('');
              setSearch('');
            }}
          >
            <div className="w-full sm:w-56">
              <Select
                label="Status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                options={[
                  { value: '', label: 'All statuses' },
                  { value: 'PENDING', label: 'Pending' },
                  { value: 'IMPLEMENTED', label: 'Implemented' },
                  { value: 'REJECTED', label: 'Rejected' },
                  { value: 'APPROVED', label: 'Approved' },
                ]}
              />
            </div>
            <div className="w-full sm:w-72">
              <SearchField value={search} onValueChange={setSearch} placeholder="Search requests" />
            </div>
          </FilterBar>
        </div>

        {loading ? (
          <div className="p-4 sm:p-6">
            <SkeletonTable rows={6} />
          </div>
        ) : error ? (
          <div className="p-4 sm:p-6">
            <ErrorState
              title="Correction requests could not be loaded"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={() => void loadRequests()}>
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
                    <TableHead>Student</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead align="right">Change</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Requested by</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedRequests.length === 0 ? (
                    <TableEmptyRow colSpan={7}>
                      <EmptyState
                        icon={<FileSpreadsheet className="h-6 w-6" />}
                        title="No correction requests"
                        description="Requests submitted by teachers and administrators appear here with their review state."
                      />
                    </TableEmptyRow>
                  ) : (
                    pagedRequests.map((request) => (
                      <TableRow key={request.id}>
                        <TableCell className="font-medium text-foreground">
                          {personName(request.student)}
                          {request.student?.studentNumber ? (
                            <span className="block text-xs text-muted-foreground">{request.student.studentNumber}</span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {request.subjectResult?.subject?.name || 'Unknown subject'}
                          <span className="block text-xs text-muted-foreground">
                            {[request.subjectResult?.class?.name, request.subjectResult?.term?.name, request.subjectResult?.academicYear?.name]
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </span>
                        </TableCell>
                        <TableCell align="right">
                          {Number(request.previousScore).toFixed(1)}% → {Number(request.newScore).toFixed(1)}%
                        </TableCell>
                        <TableCell className="max-w-xs">
                          <p className="text-sm text-foreground">{request.reason}</p>
                          <p className="text-xs text-muted-foreground">{formatDateTime(request.createdAt)}</p>
                        </TableCell>
                        <TableCell>{personName(request.requestedBy)}</TableCell>
                        <TableCell>
                          <StatusBadge status={request.status} />
                          {request.reviewedBy ? (
                            <span className="mt-1 block text-xs text-muted-foreground">
                              {personName(request.reviewedBy)} · {formatDateTime(request.reviewedAt)}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell align="right">
                          {request.status === 'PENDING' ? (
                            <div className="flex justify-end gap-2">
                              <Button
                                size="xs"
                                variant="success"
                                isLoading={processingId === request.id && decision?.action === 'approve'}
                                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                                onClick={() => {
                                  setComments('');
                                  setDecisionError('');
                                  setDecision({ request, action: 'approve' });
                                }}
                              >
                                Approve
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                leftIcon={<XCircle className="h-3.5 w-3.5" />}
                                onClick={() => {
                                  setComments('');
                                  setDecisionError('');
                                  setDecision({ request, action: 'reject' });
                                }}
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">Closed</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            {visibleRequests.length > 0 ? (
              <div className="border-t border-border px-4 py-3">
                <Pagination
                  page={page}
                  pageSize={PAGE_SIZE}
                  total={visibleRequests.length}
                  onPageChange={setPage}
                />
              </div>
            ) : null}
          </>
        )}
      </Card>

      <Modal
        isOpen={decision !== null}
        onClose={() => (processingId ? undefined : setDecision(null))}
        title={decision?.action === 'approve' ? 'Approve correction' : 'Reject correction'}
        description={
          decision
            ? `${personName(decision.request.student)} · ${decision.request.subjectResult?.subject?.name || 'Subject'} · ${Number(
                decision.request.previousScore,
              ).toFixed(1)}% → ${Number(decision.request.newScore).toFixed(1)}%`
            : undefined
        }
        footerActions={
          <>
            <Button variant="outline" size="sm" disabled={Boolean(processingId)} onClick={() => setDecision(null)}>
              Cancel
            </Button>
            <Button
              variant={decision?.action === 'approve' ? 'success' : 'danger'}
              size="sm"
              isLoading={Boolean(processingId)}
              onClick={() => void submitDecision()}
            >
              {decision?.action === 'approve' ? 'Approve and apply' : 'Reject request'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Textarea
            label={decision?.action === 'approve' ? 'Review note (optional)' : 'Reason for rejection'}
            required={decision?.action === 'reject'}
            value={comments}
            onChange={(event) => setComments(event.target.value)}
            helperText="The note is written to the school audit trail with your name and the time of the decision."
            placeholder={
              decision?.action === 'approve'
                ? 'e.g. Verified against the marked script.'
                : 'Explain why the requested score cannot be applied.'
            }
          />
          {decisionError ? (
            <Alert type="error" compact>
              {decisionError}
            </Alert>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
