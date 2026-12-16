'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DateField } from '@/components/ui/date-field';
import { SearchField } from '@/components/ui/search-field';
import { FilterBar } from '@/components/ui/filter-bar';
import { Pagination } from '@/components/ui/pagination';
import { Modal } from '@/components/ui/modal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner, SkeletonTable } from '@/components/ui/loading-state';
import { SearchableChecklist } from '@/components/ui/checklist';
import { Tabs, TabsContent } from '@/components/ui/tabs';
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
import {
  ArrowLeftRight,
  Bookmark,
  BookOpen,
  BookMarked,
  Building2,
  Layers,
  MapPin,
  PenTool,
  Plus,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';

/* ------------------------------------------------------------------ */
/* Shared types                                                        */
/* ------------------------------------------------------------------ */

interface UserRef {
  id?: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}

interface MembershipRef {
  id: string;
  membershipNumber: string;
  status?: string | null;
  user?: UserRef | null;
}

interface BookRef {
  id: string;
  title: string;
  subtitle?: string | null;
  isbn?: string | null;
  edition?: string | null;
  language?: string | null;
  publicationYear?: number | null;
  description?: string | null;
}

interface BookRow extends BookRef {
  category?: { id: string; name: string; code?: string | null } | null;
  authors?: { author: { id: string; name: string } }[];
  _count?: { copies: number };
  availableCopies?: number;
}

interface CopyRow {
  id: string;
  bookId: string;
  accessionNumber: string;
  barcode?: string | null;
  condition?: string | null;
  status?: string | null;
  shelf?: string | null;
  location?: { id: string; name: string } | null;
}

interface BookDetail extends BookRow {
  copies?: CopyRow[];
  publisher?: { id: string; name: string } | null;
}

interface LoanRow {
  id: string;
  membershipId: string;
  bookCopyId: string;
  loanDate: string;
  dueDate: string;
  returnDate?: string | null;
  renewalCount?: number | null;
  status: string;
  bookCopy?: (CopyRow & { book?: BookRef | null }) | null;
  membership?: MembershipRef | null;
}

interface ReservationRow {
  id: string;
  bookId: string;
  requestDate: string;
  expiryDate?: string | null;
  status: string;
  book?: BookRef | null;
  membership?: MembershipRef | null;
}

interface FineRow {
  id: string;
  amount: string | number;
  balance: string | number;
  reason: string;
  status: string;
  createdAt: string;
  currency?: string | null;
  membership?: MembershipRef | null;
  loan?: { bookCopy?: (CopyRow & { book?: BookRef | null }) | null } | null;
}

interface MemberRow {
  id: string;
  userId: string;
  membershipNumber: string;
  status: string;
  createdAt: string;
  user?: UserRef | null;
}

interface NamedRef {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
}

interface DashboardMetrics {
  totalBooks: number;
  totalCopies: number;
  availableCopies: number;
  borrowedCopies: number;
  overdueLoans: number;
  activeMembers: number;
}

/* ------------------------------------------------------------------ */
/* Shared constants and helpers                                        */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 10;

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'catalog', label: 'Catalogue' },
  { id: 'circulation', label: 'Circulation' },
  { id: 'reservations', label: 'Reservations' },
  { id: 'fines', label: 'Fines' },
  { id: 'members', label: 'Members' },
  { id: 'setup', label: 'Setup' },
];

const BOOK_CONDITIONS = [
  { value: 'NEW', label: 'New' },
  { value: 'GOOD', label: 'Good' },
  { value: 'FAIR', label: 'Fair' },
  { value: 'POOR', label: 'Poor' },
  { value: 'DAMAGED', label: 'Damaged' },
];

const LOAN_STATUSES = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'LOST', label: 'Lost' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const RESERVATION_STATUSES = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'READY_FOR_PICKUP', label: 'Ready for pickup' },
  { value: 'FULFILLED', label: 'Fulfilled' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'EXPIRED', label: 'Expired' },
];

const FINE_STATUSES = [
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'PARTIALLY_PAID', label: 'Partially paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'WAIVED', label: 'Waived' },
];

const MEMBERSHIP_STATUSES = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'INACTIVE', label: 'Inactive' },
];

/**
 * Money uses the record's own `currency` when it carries one, otherwise the
 * school's configured currency. If neither is known the amount is rendered
 * without a symbol instead of a guessed one.
 */
function formatMoney(value: unknown, currency?: string | null) {
  if (value === null || value === undefined || value === '') return '—';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';

  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (code) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(
        amount,
      );
    } catch {
      // Not a code Intl recognises — fall through to a plain amount.
    }
  }

  return amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function personName(user?: UserRef | null) {
  if (!user) return '';
  return [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
}

function memberLabel(membership?: MembershipRef | null) {
  if (!membership) return 'Unknown member';
  const name = personName(membership.user);
  return name || membership.membershipNumber;
}

/** The database never flips a loan to OVERDUE on its own, so derive it. */
function isLoanOverdue(loan: LoanRow) {
  if (loan.status !== 'ACTIVE') return false;
  const due = new Date(loan.dueDate).getTime();
  return Number.isFinite(due) && due < Date.now();
}

function displayLoanStatus(loan: LoanRow) {
  return isLoanOverdue(loan) ? 'OVERDUE' : loan.status;
}

/** `renewLoan` on the API only accepts loans whose stored status is ACTIVE. */
function canRenewLoan(loan: LoanRow) {
  return loan.status === 'ACTIVE';
}

/** `returnBook` accepts ACTIVE and OVERDUE loans. */
function canReturnLoan(loan: LoanRow) {
  return loan.status === 'ACTIVE' || loan.status === 'OVERDUE';
}

function buildQuery(params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') query.set(key, value);
  });
  const text = query.toString();
  return text ? `?${text}` : '';
}

function toArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

async function returnLoanRequest(
  loanId: string,
  payload: { notes?: string; condition?: string },
) {
  return apiFetch(`/library/loans/${loanId}/return`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

async function renewLoanRequest(loanId: string) {
  return apiFetch(`/library/loans/${loanId}/renew`, { method: 'POST' });
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function LibraryManagementPage() {
  const [activeTab, setActiveTab] = useState('overview');
  const [schoolCurrency, setSchoolCurrency] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/schools/me')
      .then((school: any) => {
        if (cancelled) return;
        const currency = school?.currency;
        setSchoolCurrency(typeof currency === 'string' && currency.trim() ? currency : null);
      })
      .catch(() => {
        if (!cancelled) setSchoolCurrency(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Library"
        title="Library management"
        description="Catalogue, copies, circulation, reservations and fines for this school."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRefreshToken((value) => value + 1)}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Refresh
          </Button>
        }
      />

      <Tabs tabs={TABS} activeTab={activeTab} onChange={setActiveTab}>
        <TabsContent value="overview">
          <OverviewSection refreshToken={refreshToken} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Shared modal: return a loan                                         */
/* ------------------------------------------------------------------ */

function ReturnLoanModal({
  loan,
  onClose,
  onReturned,
}: {
  loan: LoanRow;
  onClose: () => void;
  onReturned: () => void;
}) {
  const [condition, setCondition] = useState(String(loan.bookCopy?.condition ?? 'GOOD'));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const overdue = isLoanOverdue(loan);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await returnLoanRequest(loan.id, {
        condition: condition || undefined,
        notes: notes.trim() || undefined,
      });
      showFeedback(
        'SUCCESS',
        overdue
          ? 'Book returned. An overdue fine has been raised automatically.'
          : 'Book returned and the copy is available again.',
      );
      onReturned();
    } catch (err) {
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Accept return"
      description={`${loan.bookCopy?.book?.title ?? 'Book'} — ${memberLabel(loan.membership)}`}
      size="md"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="return-loan-form" isLoading={saving}>
            Confirm return
          </Button>
        </>
      }
    >
      <form id="return-loan-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert type="error">{error}</Alert> : null}
        {overdue ? (
          <Alert type="warning">
            This loan is past its due date ({formatDate(loan.dueDate)}). Returning it now raises an
            overdue fine under the school library policy.
          </Alert>
        ) : null}

        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Accession
            </dt>
            <dd className="mt-0.5 font-mono text-foreground">
              {loan.bookCopy?.accessionNumber ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Due date
            </dt>
            <dd className="mt-0.5 text-foreground">{formatDate(loan.dueDate)}</dd>
          </div>
        </dl>

        <Select
          label="Condition on return"
          value={condition}
          options={BOOK_CONDITIONS}
          onChange={(event) => setCondition(event.target.value)}
          helperText="The copy keeps this condition until it is next returned."
        />

        <Textarea
          label="Notes"
          rows={3}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Optional note recorded with the return."
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

function MetricTile({ label, value }: { label: string; value: number }) {
  return (
    <Card variant="plain">
      <CardContent className="p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold text-foreground">{value}</p>
      </CardContent>
    </Card>
  );
}

function OverviewSection({ refreshToken }: { refreshToken: number }) {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loans, setLoans] = useState<LoanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyLoanId, setBusyLoanId] = useState<string | null>(null);
  const [returnTarget, setReturnTarget] = useState<LoanRow | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const [dashboard, loanData] = await Promise.all([
          apiFetch('/library/dashboard'),
          apiFetch('/library/loans'),
        ]);
        setMetrics((dashboard as any)?.metrics ?? null);
        setLoans(toArray<LoanRow>(loanData));
      } catch (err) {
        setMetrics(null);
        setLoans([]);
        setError(ApiError.getStandardErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    void load(refreshToken > 0);
  }, [load, refreshToken]);

  const recentLoans = useMemo(() => loans.slice(0, PAGE_SIZE), [loans]);

  async function handleRenew(loan: LoanRow) {
    if (busyLoanId) return;
    setBusyLoanId(loan.id);
    try {
      await renewLoanRequest(loan.id);
      showFeedback('SUCCESS', 'Loan renewed.');
      await load(true);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setBusyLoanId(null);
    }
  }

  if (loading) {
    return <SkeletonTable rows={6} />;
  }

  if (error) {
    return (
      <Card>
        <ErrorState
          title="Library overview unavailable"
          description={error}
          action={
            <Button variant="outline" onClick={() => void load()}>
              Try again
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <MetricTile label="Titles" value={metrics?.totalBooks ?? 0} />
        <MetricTile label="Copies" value={metrics?.totalCopies ?? 0} />
        <MetricTile label="Available" value={metrics?.availableCopies ?? 0} />
        <MetricTile label="On loan" value={metrics?.borrowedCopies ?? 0} />
        <MetricTile label="Overdue" value={metrics?.overdueLoans ?? 0} />
        <MetricTile label="Active members" value={metrics?.activeMembers ?? 0} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent borrowing activity</CardTitle>
          <CardDescription>
            The {recentLoans.length} most recent loans in this school.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {recentLoans.length === 0 ? (
            <EmptyState
              icon={<ArrowLeftRight className="h-6 w-6" />}
              title="No loans recorded yet"
              description="Issue a book from the Circulation tab to start the borrowing history."
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Book</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead>Issued</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentLoans.map((loan) => (
                    <TableRow key={loan.id}>
                      <TableCell>
                        <p className="font-medium text-foreground">
                          {loan.bookCopy?.book?.title ?? 'Unknown title'}
                        </p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {loan.bookCopy?.accessionNumber ?? '—'}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="text-sm text-foreground">{memberLabel(loan.membership)}</p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {loan.membership?.membershipNumber ?? '—'}
                        </p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDate(loan.loanDate)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(loan.dueDate)}</TableCell>
                      <TableCell>
                        <StatusBadge status={displayLoanStatus(loan)} />
                      </TableCell>
                      <TableCell align="right">
                        <div className="flex justify-end gap-2">
                          {canRenewLoan(loan) ? (
                            <Button
                              size="xs"
                              variant="outline"
                              isLoading={busyLoanId === loan.id}
                              onClick={() => void handleRenew(loan)}
                            >
                              Renew
                            </Button>
                          ) : null}
                          {canReturnLoan(loan) ? (
                            <Button size="xs" onClick={() => setReturnTarget(loan)}>
                              Return
                            </Button>
                          ) : null}
                          {!canRenewLoan(loan) && !canReturnLoan(loan) ? (
                            <span className="text-xs text-muted-foreground">Closed</span>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          {refreshing ? (
            <p className="mt-3 text-xs text-muted-foreground">Refreshing…</p>
          ) : null}
        </CardContent>
      </Card>

      {returnTarget ? (
        <ReturnLoanModal
          loan={returnTarget}
          onClose={() => setReturnTarget(null)}
          onReturned={() => {
            setReturnTarget(null);
            void load(true);
          }}
        />
      ) : null}
    </div>
  );
}
