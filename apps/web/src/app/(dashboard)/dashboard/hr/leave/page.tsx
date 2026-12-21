'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Plus, RefreshCw, XCircle } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Modal } from '@/components/ui/modal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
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
import { SkeletonTable } from '@/components/ui/loading-state';
import { ErrorState } from '@/components/ui/error-state';
import { EmptyState } from '@/components/ui/empty-state';

interface LeaveRequest {
  id: string;
  status: string;
  reason: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  comments?: string | null;
  leaveType?: { id: string; name: string } | null;
  staff?: { firstName: string; lastName: string; employeeId?: string | null } | null;
  teacher?: { firstName: string; lastName: string; employeeId?: string | null } | null;
}

interface LeaveType {
  id: string;
  name: string;
  code: string;
  allowanceDays: number;
  accrualMethod?: string | null;
  requiresDocuments?: boolean;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '-'
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function employeeOf(request: LeaveRequest) {
  return request.staff || request.teacher;
}

export default function LeaveManagementPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canDecide = roles.some((role) => ['HR_OFFICER', 'SCHOOL_ADMIN'].includes(role));

  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('PENDING_APPROVAL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [approving, setApproving] = useState<LeaveRequest | null>(null);
  const [rejecting, setRejecting] = useState<LeaveRequest | null>(null);
  const [rejectComment, setRejectComment] = useState('');
  const [typeModalOpen, setTypeModalOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [requestData, typeData] = await Promise.all([
        apiFetch('/hr/leave/requests'),
        apiFetch('/hr/leave/types'),
      ]);
      setRequests(Array.isArray(requestData) ? (requestData as LeaveRequest[]) : []);
      setLeaveTypes(Array.isArray(typeData) ? (typeData as LeaveType[]) : []);
    } catch (err) {
      setRequests([]);
      setLeaveTypes([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return requests.filter((request) => {
      if (statusFilter !== 'ALL' && request.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && request.leaveType?.id !== typeFilter) return false;
      if (!term) return true;
      const employee = employeeOf(request);
      return (
        `${employee?.firstName || ''} ${employee?.lastName || ''}`.toLowerCase().includes(term) ||
        (employee?.employeeId || '').toLowerCase().includes(term) ||
        (request.leaveType?.name || '').toLowerCase().includes(term) ||
        (request.reason || '').toLowerCase().includes(term)
      );
    });
  }, [requests, search, statusFilter, typeFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, typeFilter]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page, pageSize],
  );

  const summary = useMemo(() => {
    const today = new Date();
    return {
      pending: requests.filter((request) => request.status === 'PENDING_APPROVAL').length,
      approved: requests.filter((request) => request.status === 'APPROVED').length,
      activeAbsences: requests.filter(
        (request) =>
          request.status === 'APPROVED' &&
          new Date(request.startDate) <= today &&
          new Date(request.endDate) >= today,
      ).length,
    };
  }, [requests]);

  const activeFilters =
    (search.trim() ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0);

  async function approve() {
    if (!approving) return;
    const request = approving;
    setProcessing(request.id);
    try {
      await apiFetch(`/hr/leave/requests/${request.id}/approve`, { method: 'POST' });
      const employee = employeeOf(request);
      showFeedback(
        'SUCCESS',
        `Leave approved for ${employee ? `${employee.firstName} ${employee.lastName}` : 'the employee'}.`,
      );
      setApproving(null);
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setProcessing(null);
    }
  }

  async function reject() {
    if (!rejecting) return;
    const request = rejecting;
    setProcessing(request.id);
    try {
      await apiFetch(`/hr/leave/requests/${request.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ comments: rejectComment.trim() || undefined }),
      });
      showFeedback('SUCCESS', 'Leave request rejected and the reserved days released.');
      setRejecting(null);
      setRejectComment('');
      await load();
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setProcessing(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Human resources"
        title="Leave management"
        description="Review, approve or reject employee absence requests and maintain the leave types staff can apply for."
        actions={
          <>
            <Button
              variant="outline"
              onClick={load}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canDecide && (
              <Button onClick={() => setTypeModalOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                New leave type
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryTile label="Pending approval" value={summary.pending} tone="text-warning-700" />
        <SummaryTile label="Approved requests" value={summary.approved} tone="text-success-700" />
        <SummaryTile label="Absent today" value={summary.activeAbsences} tone="text-info-700" />
      </div>

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setStatusFilter('ALL');
          setTypeFilter('ALL');
        }}
      >
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search employee, leave type or reason"
          aria-label="Search leave requests"
          containerClassName="sm:w-72"
        />
        <Select
          label="Status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={[
            { value: 'PENDING_APPROVAL', label: 'Pending approval' },
            { value: 'APPROVED', label: 'Approved' },
            { value: 'REJECTED', label: 'Rejected' },
            { value: 'CANCELLED', label: 'Cancelled' },
            { value: 'WITHDRAWN', label: 'Withdrawn' },
            { value: 'ALL', label: 'All statuses' },
          ]}
          className="sm:w-52"
        />
        <Select
          label="Leave type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          options={[
            { value: 'ALL', label: 'All types' },
            ...leaveTypes.map((type) => ({ value: type.id, label: type.name })),
          ]}
          className="sm:w-52"
        />
      </FilterBar>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load leave requests"
              description={error}
              action={
                <Button variant="outline" onClick={load}>
                  Try again
                </Button>
              }
            />
          ) : (
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Leave</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Decision</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      <EmptyState
                        icon={<CalendarDays className="h-6 w-6" />}
                        title={
                          requests.length === 0
                            ? 'No leave requests yet'
                            : 'No requests match these filters'
                        }
                        description={
                          requests.length === 0
                            ? 'When employees submit leave requests they appear here for approval.'
                            : 'Adjust the search, status or leave type to see other requests.'
                        }
                      />
                    </TableEmptyRow>
                  ) : (
                    paged.map((request) => {
                      const employee = employeeOf(request);
                      const isProcessing = processing === request.id;
                      return (
                        <TableRow key={request.id}>
                          <TableCell>
                            <p className="font-medium text-foreground">
                              {employee
                                ? `${employee.firstName} ${employee.lastName}`
                                : 'Unknown employee'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {employee?.employeeId || 'No employee ID'}
                            </p>
                          </TableCell>
                          <TableCell>
                            <p className="text-sm text-foreground">
                              {request.leaveType?.name || 'Leave'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {formatDate(request.startDate)} - {formatDate(request.endDate)} ·{' '}
                              {request.totalDays} day{request.totalDays === 1 ? '' : 's'}
                            </p>
                          </TableCell>
                          <TableCell className="max-w-xs">
                            <p className="line-clamp-2 text-sm text-muted-foreground">
                              {request.reason}
                            </p>
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={request.status} />
                            {request.comments && request.status === 'REJECTED' && (
                              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                                {request.comments}
                              </p>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            {request.status === 'PENDING_APPROVAL' && canDecide ? (
                              <div className="flex flex-wrap justify-end gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={Boolean(processing)}
                                  isLoading={isProcessing}
                                  leftIcon={<XCircle className="h-3.5 w-3.5" />}
                                  onClick={() => {
                                    setRejecting(request);
                                    setRejectComment('');
                                  }}
                                >
                                  Reject
                                </Button>
                                <Button
                                  size="sm"
                                  variant="success"
                                  disabled={Boolean(processing)}
                                  isLoading={isProcessing}
                                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                                  onClick={() => setApproving(request)}
                                >
                                  Approve
                                </Button>
                              </div>
                            ) : (
                              <span className="text-sm text-muted-foreground">
                                {request.status === 'PENDING_APPROVAL'
                                  ? 'Awaiting HR'
                                  : 'Closed'}
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {!loading && !error && filtered.length > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={filtered.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Leave types</CardTitle>
          <CardDescription>
            The categories employees can apply for, with the annual allowance for each.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <TableContainer className="rounded-none border-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Code</TableHead>
                  <TableHead align="right">Allowance (days)</TableHead>
                  <TableHead>Documents</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leaveTypes.length === 0 ? (
                  <TableEmptyRow colSpan={4}>
                    <EmptyState
                      title="No leave types configured"
                      description="Create at least one leave type so employees can submit requests."
                    />
                  </TableEmptyRow>
                ) : (
                  leaveTypes.map((type) => (
                    <TableRow key={type.id}>
                      <TableCell className="font-medium text-foreground">{type.name}</TableCell>
                      <TableCell className="text-muted-foreground">{type.code}</TableCell>
                      <TableCell align="right" className="text-foreground">
                        {type.allowanceDays}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {type.requiresDocuments ? 'Required' : 'Not required'}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <ConfirmDialog
        isOpen={Boolean(approving)}
        onClose={() => (processing ? undefined : setApproving(null))}
        onConfirm={approve}
        title="Approve leave request"
        description={
          approving && employeeOf(approving)
            ? `Approve ${employeeOf(approving)?.firstName} ${employeeOf(approving)?.lastName}'s leave from ${formatDate(
                approving.startDate,
              )} to ${formatDate(approving.endDate)}? The days will be deducted from their balance.`
            : 'Approve this leave request? The days will be deducted from the employee balance.'
        }
        confirmLabel="Approve leave"
        isLoading={Boolean(processing)}
      />

      <Modal
        isOpen={Boolean(rejecting)}
        onClose={() => {
          if (processing) return;
          setRejecting(null);
          setRejectComment('');
        }}
        title="Reject leave request"
        description="The days reserved while the request was pending are released."
        size="sm"
        footerActions={
          <>
            <Button variant="outline" onClick={() => setRejecting(null)} disabled={Boolean(processing)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={reject} isLoading={Boolean(processing)}>
              Reject request
            </Button>
          </>
        }
      >
        {rejecting && employeeOf(rejecting) && (
          <p className="text-sm text-muted-foreground">
            {employeeOf(rejecting)?.firstName} {employeeOf(rejecting)?.lastName} ·{' '}
            {formatDate(rejecting.startDate)} - {formatDate(rejecting.endDate)}
          </p>
        )}
        <Textarea
          label="Reason (optional)"
          rows={3}
          value={rejectComment}
          onChange={(event) => setRejectComment(event.target.value)}
          placeholder="Explain why this request cannot be approved"
        />
      </Modal>

      {typeModalOpen && (
        <LeaveTypeModal
          onClose={() => setTypeModalOpen(false)}
          onSaved={() => {
            setTypeModalOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <Card variant="plain">
      <CardContent className="p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold ${tone}`}>{value}</p>
      </CardContent>
    </Card>
  );
}

function LeaveTypeModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [allowanceDays, setAllowanceDays] = useState('10');
  const [requiresDocuments, setRequiresDocuments] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const days = Number(allowanceDays);
    if (!name.trim() || !code.trim()) {
      setError('Enter both a name and a short code.');
      return;
    }
    if (!Number.isFinite(days) || days < 0) {
      setError('Allowance must be zero or more days.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch('/hr/leave/types', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          code: code.trim().toUpperCase(),
          allowanceDays: days,
          requiresDocuments,
        }),
      });
      showFeedback('SUCCESS', 'Leave type created.');
      onSaved();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={saving ? () => undefined : onClose}
      title="New leave type"
      size="sm"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="leave-type-form" isLoading={saving}>
            Create leave type
          </Button>
        </>
      }
    >
      <form id="leave-type-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-surface border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
            {error}
          </p>
        )}
        <Input
          label="Name"
          required
          placeholder="Annual leave"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          label="Code"
          required
          placeholder="ANNUAL"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <Input
          type="number"
          min={0}
          label="Annual allowance (days)"
          required
          value={allowanceDays}
          onChange={(event) => setAllowanceDays(event.target.value)}
        />
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-input"
            checked={requiresDocuments}
            onChange={(event) => setRequiresDocuments(event.target.checked)}
          />
          Supporting documents are required
        </label>
      </form>
    </Modal>
  );
}
