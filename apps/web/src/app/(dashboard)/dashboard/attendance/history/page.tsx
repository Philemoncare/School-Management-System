'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { SearchField } from '@/components/ui/search-field';
import { FilterBar } from '@/components/ui/filter-bar';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { SkeletonTable, LoadingSpinner } from '@/components/ui/loading-state';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Alert } from '@/components/ui/alert';
import {
  TableContainer,
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
  TableEmptyRow,
} from '@/components/ui/table';
import { ArrowLeft, Download, History, RefreshCw } from 'lucide-react';
import { formatDateOnly, schoolTimeValue } from '../_lib/school-time';

interface AttendanceRecord {
  id: string;
  status: string;
  source: string;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  minutesLate?: number | null;
  reason?: string | null;
  remarks?: string | null;
  manualOverride?: boolean;
  correctionReason?: string | null;
  correctedAt?: string | null;
  correctedBy?: string | null;
  student: { id: string; firstName: string; lastName: string; studentNumber: string };
  device?: { id: string; name: string; location?: string | null; serialNumber?: string } | null;
  session: {
    id: string;
    date: string;
    class?: { id: string; name: string } | null;
    section?: { id: string; name: string } | null;
    subject?: { id: string; name: string; code?: string } | null;
  };
}

interface HistoryEntry {
  id: string;
  action: string;
  source: string;
  actorId?: string | null;
  actorRole?: string | null;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
  createdAt: string;
}

const STATUS_OPTIONS = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'AUTHORIZED_ABSENCE', 'LEFT_EARLY'];
const SOURCE_OPTIONS = ['MANUAL', 'BIOMETRIC', 'SYSTEM'];
const SOURCE_LABELS: Record<string, string> = {
  MANUAL: 'Manual roll call',
  BIOMETRIC: 'Fingerprint',
  SYSTEM: 'Automatic',
};
const PAGE_SIZE = 25;
/** `GET /attendance/records` has no offset parameter and caps every response at 1,000 rows. */
const SERVER_ROW_CAP = 1000;

function fullName(student: AttendanceRecord['student']) {
  return `${student.firstName} ${student.lastName}`.trim() || 'Student';
}

export default function AttendanceHistoryPage() {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [timezone, setTimezone] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [classId, setClassId] = useState('');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  const [historyRecord, setHistoryRecord] = useState<AttendanceRecord | null>(null);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  const requestSeq = useRef(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch('/classes').catch(() => []),
      // The school timezone decides how clock-in / clock-out instants are read.
      apiFetch('/attendance/settings').catch(() => null),
    ]).then(([classData, policy]) => {
      if (cancelled) return;
      setClasses(Array.isArray(classData) ? classData : []);
      setTimezone(policy?.timezone || '');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounce the typed search so a keystroke does not trigger a full table query.
  useEffect(() => {
    const timeout = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timeout);
  }, [searchInput]);

  const rangeInvalid = Boolean(startDate && endDate && startDate > endDate);

  const load = useCallback(
    async (silent = false) => {
      if (rangeInvalid) {
        setRecords([]);
        setError('The start date must be on or before the end date.');
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const seq = ++requestSeq.current;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');

      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (classId) params.set('classId', classId);
      if (status) params.set('status', status);
      if (source) params.set('source', source);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);

      try {
        const data = await apiFetch(
          `/attendance/records${params.toString() ? `?${params.toString()}` : ''}`,
        );
        if (seq !== requestSeq.current) return;
        setRecords(Array.isArray(data) ? data : []);
      } catch (err) {
        if (seq !== requestSeq.current) return;
        setRecords([]);
        setError(ApiError.getStandardErrorMessage(err));
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [search, classId, status, source, startDate, endDate, rangeInvalid],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [search, classId, status, source, startDate, endDate, pageSize]);

  const summary = useMemo(
    () => ({
      present: records.filter((item) => item.status === 'PRESENT').length,
      absent: records.filter((item) => item.status === 'ABSENT').length,
      late: records.filter((item) => item.status === 'LATE').length,
      excused: records.filter((item) => item.status === 'EXCUSED').length,
      manual: records.filter((item) => item.source === 'MANUAL').length,
      biometric: records.filter((item) => item.source === 'BIOMETRIC').length,
      system: records.filter((item) => item.source === 'SYSTEM').length,
    }),
    [records],
  );

  const pageRows = useMemo(
    () => records.slice((page - 1) * pageSize, page * pageSize),
    [records, page, pageSize],
  );

  const activeFilterCount = [search, classId, status, source, startDate, endDate].filter(Boolean)
    .length;

  function resetFilters() {
    setSearchInput('');
    setSearch('');
    setClassId('');
    setStatus('');
    setSource('');
    setStartDate('');
    setEndDate('');
  }

  async function openHistory(record: AttendanceRecord) {
    setHistoryRecord(record);
    setHistoryEntries([]);
    setHistoryError('');
    setHistoryLoading(true);
    try {
      const data = await apiFetch(`/attendance/records/${record.id}/history`);
      setHistoryEntries(Array.isArray(data?.history) ? data.history : []);
    } catch (err) {
      setHistoryError(ApiError.getStandardErrorMessage(err));
      showFeedback('ERROR', 'Could not load the audit history for this record.');
    } finally {
      setHistoryLoading(false);
    }
  }

  function exportCsv() {
    if (records.length === 0) return;
    const rows: string[][] = [
      [
        'Student',
        'Student Number',
        'Class',
        'Section',
        'Subject',
        'Date',
        'Status',
        'Method',
        'Device',
        'Clock In',
        'Clock Out',
        'Minutes Late',
        'Remarks',
        'Manual Override',
        'Correction Reason',
        'Corrected At',
      ],
      ...records.map((record) => [
        fullName(record.student),
        record.student.studentNumber,
        record.session.class?.name || '',
        record.session.section?.name || '',
        record.session.subject?.name || '',
        formatDateOnly(record.session.date),
        record.status,
        record.source || 'MANUAL',
        record.device?.name || '',
        record.checkInTime ? schoolTimeValue(record.checkInTime, timezone) : '',
        record.checkOutTime ? schoolTimeValue(record.checkOutTime, timezone) : '',
        record.minutesLate === null || record.minutesLate === undefined ? '' : String(record.minutesLate),
        record.remarks || '',
        record.manualOverride ? 'YES' : '',
        record.correctionReason || '',
        record.correctedAt ? new Date(record.correctedAt).toISOString() : '',
      ]),
    ];

    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `attendance-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showFeedback('SUCCESS', `Exported ${records.length} attendance record${records.length === 1 ? '' : 's'}.`);
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Attendance"
        title="Attendance audit log"
        description="Every recorded student-day entry, how it was captured and who corrected it."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load(true)}
              isLoading={refreshing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              disabled={records.length === 0}
              leftIcon={<Download className="h-4 w-4" />}
            >
              Export loaded records
            </Button>
          </>
        }
      >
        <Link
          href="/dashboard/attendance"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to attendance
        </Link>
      </PageHeader>

      <FilterBar activeCount={activeFilterCount} onReset={resetFilters}>
        <div className="w-full sm:w-44">
          <DateField label="From" value={startDate} onChange={setStartDate} max={endDate || undefined} />
        </div>
        <div className="w-full sm:w-44">
          <DateField label="To" value={endDate} onChange={setEndDate} min={startDate || undefined} />
        </div>
        <div className="w-full sm:w-52">
          <Select
            label="Class"
            value={classId}
            placeholder="All classes"
            onChange={(event) => setClassId(event.target.value)}
            options={[
              { value: '', label: 'All classes' },
              ...classes.map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            label="Status"
            value={status}
            placeholder="All statuses"
            onChange={(event) => setStatus(event.target.value)}
            options={[
              { value: '', label: 'All statuses' },
              ...STATUS_OPTIONS.map((value) => ({ value, label: humanizeStatus(value) })),
            ]}
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            label="Method"
            value={source}
            placeholder="All methods"
            onChange={(event) => setSource(event.target.value)}
            options={[
              { value: '', label: 'All methods' },
              ...SOURCE_OPTIONS.map((value) => ({ value, label: SOURCE_LABELS[value] ?? value })),
            ]}
          />
        </div>
        <div className="w-full sm:min-w-[220px] sm:flex-1">
          <label className="mb-1.5 block text-sm font-medium leading-none text-foreground">
            Search students
          </label>
          <SearchField
            value={searchInput}
            onValueChange={setSearchInput}
            placeholder="Name or student number"
          />
        </div>
      </FilterBar>

      {error ? (
        <Card>
          <ErrorState
            title="Could not load attendance records"
            description={error}
            action={
              <Button variant="outline" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryTile label="Present" value={summary.present} />
        <SummaryTile label="Absent" value={summary.absent} />
        <SummaryTile label="Late" value={summary.late} />
        <SummaryTile label="Excused" value={summary.excused} />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Recorded entries</CardTitle>
            <CardDescription>
              {loading
                ? 'Loading the attendance register…'
                : `${records.length} record${records.length === 1 ? '' : 's'} loaded from the server.`}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="info">Manual {summary.manual}</Badge>
            <Badge variant="brand">Fingerprint {summary.biometric}</Badge>
            <Badge variant="neutral">Automatic {summary.system}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : records.length === 0 ? (
            <EmptyState
              icon={<History className="h-6 w-6" />}
              title={activeFilterCount ? 'No records match these filters' : 'No attendance recorded yet'}
              description={
                activeFilterCount
                  ? 'Adjust or reset the filters to see other records.'
                  : 'Once a register is marked, every entry and correction appears here.'
              }
              actionButton={
                activeFilterCount ? (
                  <Button variant="outline" onClick={resetFilters}>
                    Reset filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Subject</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Clock in / out</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Correction</TableHead>
                      <TableHead align="right">Audit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map((record) => (
                      <TableRow key={record.id}>
                        <TableCell>
                          <p className="font-medium text-foreground">{fullName(record.student)}</p>
                          <p className="text-xs text-muted-foreground">{record.student.studentNumber}</p>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {record.session.class?.name ?? '-'}
                          {record.session.section?.name ? ` · ${record.session.section.name}` : ''}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {record.session.subject?.name ?? 'General'}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {formatDateOnly(record.session.date)}
                        </TableCell>
                        <TableCell>
                          <p className="text-sm">{SOURCE_LABELS[record.source] ?? record.source}</p>
                          {record.device?.name ? (
                            <p className="text-xs text-muted-foreground">{record.device.name}</p>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                          {record.checkInTime ? schoolTimeValue(record.checkInTime, timezone) : '-'}
                          {record.checkOutTime
                            ? ` / ${schoolTimeValue(record.checkOutTime, timezone)}`
                            : ''}
                          {typeof record.minutesLate === 'number' && record.minutesLate > 0 ? (
                            <span className="block text-xs text-muted-foreground">
                              {record.minutesLate} min late
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={record.status} />
                        </TableCell>
                        <TableCell>
                          {record.correctionReason ? (
                            <p className="max-w-[220px] text-xs text-muted-foreground">
                              {record.correctionReason}
                            </p>
                          ) : (
                            <span className="text-sm text-muted-foreground">-</span>
                          )}
                          {record.manualOverride ? (
                            <Badge variant="warning" className="mt-1">
                              Manual override
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell align="right">
                          <Button size="xs" variant="outline" onClick={() => void openHistory(record)}>
                            View history
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {pageRows.length === 0 ? (
                      <TableEmptyRow colSpan={9}>No records on this page.</TableEmptyRow>
                    ) : null}
                  </TableBody>
                </Table>
              </TableContainer>

              <Pagination
                page={page}
                pageSize={pageSize}
                total={records.length}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                isLoading={refreshing}
              />
              <p className="text-xs text-muted-foreground">
                The audit endpoint returns at most {SERVER_ROW_CAP.toLocaleString()} records per request.
                {records.length >= SERVER_ROW_CAP
                  ? ' This result set hit that cap - narrow the date range or class to see everything.'
                  : ' Use the date or class filter to narrow the result set.'}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Modal
        isOpen={Boolean(historyRecord)}
        onClose={() => setHistoryRecord(null)}
        title={historyRecord ? `Audit history · ${fullName(historyRecord.student)}` : 'Audit history'}
        description={
          historyRecord
            ? `${formatDateOnly(historyRecord.session.date)} · ${humanizeStatus(historyRecord.status)} · ${
                SOURCE_LABELS[historyRecord.source] ?? historyRecord.source
              }`
            : undefined
        }
        size="lg"
        footerActions={
          <Button variant="outline" onClick={() => setHistoryRecord(null)}>
            Close
          </Button>
        }
      >
        {historyLoading ? (
          <LoadingSpinner label="Loading audit history…" />
        ) : historyError ? (
          <Alert type="error" title="Could not load the audit history">
            {historyError}
          </Alert>
        ) : historyEntries.length === 0 ? (
          <EmptyState
            icon={<History className="h-6 w-6" />}
            title="No audit entries"
            description="This record has not been created, corrected or overridden since it was first written."
          />
        ) : (
          <div className="space-y-3">
            {historyEntries.map((entry) => (
              <div key={entry.id} className="rounded-surface border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">{humanizeStatus(entry.action)}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(entry.createdAt).toLocaleString()}
                  </p>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {SOURCE_LABELS[entry.source] ?? entry.source}
                  {entry.actorRole ? ` · ${humanizeStatus(entry.actorRole)}` : ''}
                  {entry.actorId ? ` · actor ${entry.actorId}` : ''}
                  {entry.reason ? ` · ${entry.reason}` : ''}
                </p>
                {entry.before || entry.after ? (
                  <div className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">Before</p>
                      <pre className="overflow-x-auto rounded-control bg-muted p-2">
                        {entry.before ? JSON.stringify(entry.before, null, 2) : '-'}
                      </pre>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">After</p>
                      <pre className="overflow-x-auto rounded-control bg-muted p-2">
                        {entry.after ? JSON.stringify(entry.after, null, 2) : '-'}
                      </pre>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}

function SummaryTile({ label, value }: { label: string; value: number }) {
  return (
    <Card variant="plain" className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
    </Card>
  );
}
