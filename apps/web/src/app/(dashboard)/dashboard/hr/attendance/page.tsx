'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck, RefreshCw, UserCheck } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { Textarea } from '@/components/ui/textarea';
import { Modal } from '@/components/ui/modal';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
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

const STATUS_OPTIONS = [
  { value: 'PRESENT', label: 'Present' },
  { value: 'LATE', label: 'Late' },
  { value: 'ABSENT', label: 'Absent' },
  { value: 'EXCUSED', label: 'Excused' },
  { value: 'ON_LEAVE', label: 'On leave' },
  { value: 'REMOTE', label: 'Remote' },
  { value: 'HALF_DAY', label: 'Half day' },
];

const ATTENDANCE_VARIANTS: Record<string, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  PRESENT: 'success',
  LATE: 'warning',
  ABSENT: 'error',
  EXCUSED: 'info',
  ON_LEAVE: 'info',
  REMOTE: 'info',
  HALF_DAY: 'warning',
};

interface DirectoryMember {
  id: string;
  type: 'STAFF' | 'TEACHER';
  firstName: string;
  lastName: string;
  employeeId?: string | null;
  status: string;
  department?: { id: string; name: string } | null;
  position?: { id: string; name: string } | null;
}

interface AttendanceRecord {
  id: string;
  date: string;
  status: string;
  checkIn?: string | null;
  checkOut?: string | null;
  notes?: string | null;
  staffId?: string | null;
  teacherId?: string | null;
  staff?: { id: string; firstName: string; lastName: string; employeeId?: string | null } | null;
  teacher?: { id: string; firstName: string; lastName: string; employeeId?: string | null } | null;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function toTimeInput(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function memberKey(member: DirectoryMember) {
  return `${member.type}:${member.id}`;
}

export default function StaffAttendancePage() {
  const [date, setDate] = useState(todayIso());
  const [roster, setRoster] = useState<DirectoryMember[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [recordFilter, setRecordFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formMember, setFormMember] = useState('');
  const [formStatus, setFormStatus] = useState('PRESENT');
  const [formCheckIn, setFormCheckIn] = useState('');
  const [formCheckOut, setFormCheckOut] = useState('');
  const [formNotes, setFormNotes] = useState('');

  const load = useCallback(async (targetDate: string) => {
    setLoading(true);
    setError(null);
    try {
      const [directory, attendance] = await Promise.all([
        apiFetch('/hr/staff'),
        apiFetch(`/hr/attendance?date=${encodeURIComponent(targetDate)}`),
      ]);
      setRoster(Array.isArray(directory) ? (directory as DirectoryMember[]) : []);
      setRecords(Array.isArray(attendance) ? (attendance as AttendanceRecord[]) : []);
    } catch (err) {
      setRoster([]);
      setRecords([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(date);
  }, [date, load]);

  const recordByMember = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    records.forEach((record) => {
      if (record.staffId) map.set(`STAFF:${record.staffId}`, record);
      else if (record.teacherId) map.set(`TEACHER:${record.teacherId}`, record);
    });
    return map;
  }, [records]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return roster.filter((member) => {
      if (typeFilter !== 'ALL' && member.type !== typeFilter) return false;
      const recorded = recordByMember.has(memberKey(member));
      if (recordFilter === 'RECORDED' && !recorded) return false;
      if (recordFilter === 'MISSING' && recorded) return false;
      if (!term) return true;
      return (
        `${member.firstName} ${member.lastName}`.toLowerCase().includes(term) ||
        (member.employeeId || '').toLowerCase().includes(term) ||
        (member.department?.name || '').toLowerCase().includes(term)
      );
    });
  }, [roster, search, typeFilter, recordFilter, recordByMember]);

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, recordFilter, date]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page, pageSize],
  );

  const summary = useMemo(() => {
    const counts = { present: 0, late: 0, absent: 0, other: 0, missing: 0 };
    roster.forEach((member) => {
      const record = recordByMember.get(memberKey(member));
      if (!record) {
        counts.missing += 1;
        return;
      }
      if (record.status === 'PRESENT') counts.present += 1;
      else if (record.status === 'LATE') counts.late += 1;
      else if (record.status === 'ABSENT') counts.absent += 1;
      else counts.other += 1;
    });
    return counts;
  }, [roster, recordByMember]);

  const activeFilters =
    (search.trim() ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0) + (recordFilter !== 'ALL' ? 1 : 0);

  function openModal(member?: DirectoryMember) {
    const target = member ?? roster[0];
    setFormMember(target ? memberKey(target) : '');
    const existing = target ? recordByMember.get(memberKey(target)) : undefined;
    setFormStatus(existing?.status ?? 'PRESENT');
    setFormCheckIn(toTimeInput(existing?.checkIn));
    setFormCheckOut(toTimeInput(existing?.checkOut));
    setFormNotes(existing?.notes ?? '');
    setModalOpen(true);
  }

  async function saveAttendance() {
    const member = roster.find((item) => memberKey(item) === formMember);
    if (!member) {
      showFeedback('ERROR', 'Select the employee this record belongs to.');
      return;
    }
    if (formCheckIn && formCheckOut && formCheckOut < formCheckIn) {
      showFeedback('ERROR', 'Check-out time must be after the check-in time.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/hr/attendance', {
        method: 'POST',
        body: JSON.stringify({
          date,
          status: formStatus,
          ...(member.type === 'TEACHER' ? { teacherId: member.id } : { staffId: member.id }),
          ...(formCheckIn ? { checkIn: new Date(`${date}T${formCheckIn}:00`).toISOString() } : {}),
          ...(formCheckOut ? { checkOut: new Date(`${date}T${formCheckOut}:00`).toISOString() } : {}),
          notes: formNotes.trim() || undefined,
        }),
      });
      showFeedback('SUCCESS', `Attendance saved for ${member.firstName} ${member.lastName}.`);
      setModalOpen(false);
      await load(date);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const selectedMember = roster.find((item) => memberKey(item) === formMember);

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Human resources"
        title="Staff attendance"
        description="Record and review the daily register for teachers and support staff."
        actions={
          <>
            <DateField
              label="Attendance date"
              value={date}
              max={todayIso()}
              onChange={(value) => setDate(value || todayIso())}
              className="w-full sm:w-52"
            />
            <Button
              variant="outline"
              onClick={() => load(date)}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              onClick={() => openModal()}
              disabled={loading || roster.length === 0}
              leftIcon={<CalendarCheck className="h-4 w-4" />}
            >
              Record attendance
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <SummaryTile label="Present" value={summary.present} tone="success" />
        <SummaryTile label="Late" value={summary.late} tone="warning" />
        <SummaryTile label="Absent" value={summary.absent} tone="danger" />
        <SummaryTile label="Other" value={summary.other} tone="info" />
        <SummaryTile label="Not recorded" value={summary.missing} tone="neutral" />
      </div>

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearch('');
          setTypeFilter('ALL');
          setRecordFilter('ALL');
        }}
      >
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Search by name, employee ID or department"
          aria-label="Search employees"
          containerClassName="sm:w-72"
        />
        <Select
          label="Employee type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          options={[
            { value: 'ALL', label: 'All employees' },
            { value: 'TEACHER', label: 'Teachers' },
            { value: 'STAFF', label: 'Support staff' },
          ]}
          className="sm:w-48"
        />
        <Select
          label="Register status"
          value={recordFilter}
          onChange={(event) => setRecordFilter(event.target.value)}
          options={[
            { value: 'ALL', label: 'Everyone' },
            { value: 'RECORDED', label: 'Recorded' },
            { value: 'MISSING', label: 'Not recorded' },
          ]}
          className="sm:w-48"
        />
      </FilterBar>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load the attendance register"
              description={error}
              action={
                <Button variant="outline" onClick={() => load(date)}>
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
                    <TableHead>Department</TableHead>
                    <TableHead>Check in</TableHead>
                    <TableHead>Check out</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      {roster.length === 0 ? (
                        <EmptyState
                          title="No employees yet"
                          description="Add teachers or staff from the staff directory before recording attendance."
                          icon={<UserCheck className="h-6 w-6" />}
                        />
                      ) : (
                        <EmptyState
                          title="No matching employees"
                          description="No employee matches the current filters for this date."
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    paged.map((member) => {
                      const record = recordByMember.get(memberKey(member));
                      return (
                        <TableRow key={memberKey(member)}>
                          <TableCell>
                            <p className="font-medium text-foreground">
                              {member.firstName} {member.lastName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {member.employeeId || 'No employee ID'} ·{' '}
                              {member.type === 'TEACHER' ? 'Teacher' : 'Staff'}
                            </p>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {member.department?.name || '—'}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatTime(record?.checkIn)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatTime(record?.checkOut)}
                          </TableCell>
                          <TableCell>
                            {record ? (
                              <Badge variant={ATTENDANCE_VARIANTS[record.status] ?? 'neutral'}>
                                {humanizeStatus(record.status)}
                              </Badge>
                            ) : (
                              <StatusBadge status="PENDING" label="Not recorded" />
                            )}
                          </TableCell>
                          <TableCell align="right">
                            <Button
                              size="sm"
                              variant={record ? 'outline' : 'primary'}
                              onClick={() => openModal(member)}
                            >
                              {record ? 'Update' : 'Record'}
                            </Button>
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

      <Modal
        isOpen={modalOpen}
        onClose={() => (saving ? undefined : setModalOpen(false))}
        title={recordByMember.has(formMember) ? 'Update attendance' : 'Record attendance'}
        description={`Register for ${formatDate(date)}`}
        size="md"
        footerActions={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={saveAttendance} isLoading={saving}>
              Save record
            </Button>
          </>
        }
      >
        <Select
          label="Employee"
          value={formMember}
          onChange={(event) => {
            const next = event.target.value;
            setFormMember(next);
            const existing = recordByMember.get(next);
            setFormStatus(existing?.status ?? 'PRESENT');
            setFormCheckIn(toTimeInput(existing?.checkIn));
            setFormCheckOut(toTimeInput(existing?.checkOut));
            setFormNotes(existing?.notes ?? '');
          }}
          searchable
          options={roster.map((member) => ({
            value: memberKey(member),
            label: `${member.firstName} ${member.lastName}`,
            description: `${member.employeeId || 'No employee ID'} · ${
              member.type === 'TEACHER' ? 'Teacher' : 'Staff'
            }`,
            keywords: member.department?.name,
          }))}
          placeholder="Select an employee"
        />

        <Select
          label="Status"
          value={formStatus}
          onChange={(event) => setFormStatus(event.target.value)}
          options={STATUS_OPTIONS}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            type="time"
            label="Check in"
            value={formCheckIn}
            onChange={(event) => setFormCheckIn(event.target.value)}
          />
          <Input
            type="time"
            label="Check out"
            value={formCheckOut}
            onChange={(event) => setFormCheckOut(event.target.value)}
          />
        </div>

        <Textarea
          label="Notes"
          rows={3}
          value={formNotes}
          onChange={(event) => setFormNotes(event.target.value)}
          placeholder="Optional context, e.g. reason for lateness"
        />

        {selectedMember && (
          <p className="text-xs text-muted-foreground">
            Saving replaces any record already stored for {selectedMember.firstName}{' '}
            {selectedMember.lastName} on {formatDate(date)}.
          </p>
        )}
      </Modal>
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
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}) {
  const toneClass: Record<typeof tone, string> = {
    success: 'text-success-700',
    warning: 'text-warning-700',
    danger: 'text-danger-700',
    info: 'text-info-700',
    neutral: 'text-muted-foreground',
  };

  return (
    <Card variant="plain">
      <CardContent className="p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold ${toneClass[tone]}`}>{value}</p>
      </CardContent>
    </Card>
  );
}
