'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SearchField } from '@/components/ui/search-field';
import { FilterBar } from '@/components/ui/filter-bar';
import { Modal } from '@/components/ui/modal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Pagination } from '@/components/ui/pagination';
import { StatusBadge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { SkeletonTable, LoadingSpinner } from '@/components/ui/loading-state';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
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
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  History,
  Lock,
  RefreshCw,
  Save,
  CheckCircle2,
  Users,
} from 'lucide-react';
import { formatDateOnly, formatDateTime, schoolTimeValue, wallClockToIso } from '../../_lib/school-time';

const STATUS_OPTIONS = [
  { value: 'PRESENT', label: 'Present' },
  { value: 'ABSENT', label: 'Absent' },
  { value: 'LATE', label: 'Late' },
  { value: 'EXCUSED', label: 'Excused' },
  { value: 'AUTHORIZED_ABSENCE', label: 'Authorized absence' },
  { value: 'LEFT_EARLY', label: 'Left early' },
];

const OTHER_REASON_CHOICE = '__OTHER__';
const PAGE_SIZE = 20;

type DraftField =
  | 'status'
  | 'reason'
  | 'minutesLate'
  | 'checkInTime'
  | 'checkOutTime'
  | 'remarks';

interface Draft {
  status?: string;
  reasonChoice: string;
  reasonText: string;
  correctionReason: string;
  minutesLate: string;
  checkInTime: string;
  checkOutTime: string;
  remarks: string;
  /** Only fields the operator actually edited are compared with the stored record. */
  touched: Partial<Record<DraftField, boolean>>;
}

function emptyDraft(): Draft {
  return {
    status: undefined,
    reasonChoice: '',
    reasonText: '',
    correctionReason: '',
    minutesLate: '',
    checkInTime: '',
    checkOutTime: '',
    remarks: '',
    touched: {},
  };
}

function sourceLabel(source?: string | null) {
  if (source === 'BIOMETRIC') return 'Fingerprint';
  if (source === 'SYSTEM') return 'Automatic';
  if (source === 'MANUAL') return 'Manual';
  return '-';
}

/**
 * The API rejects a bare "Other" reason, so the preset list is filtered and an
 * explicit free-text choice is offered instead.
 */
function reasonPresets(policy: any, status?: string): string[] {
  if (!status) return [];
  const options = policy?.reasonOptions?.[status];
  if (!Array.isArray(options)) return [];
  return options.filter((value: string) => String(value).trim().toLowerCase() !== 'other');
}

function sameInstant(a: string | null | undefined, b: string | null | undefined) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const left = new Date(a).getTime();
  const right = new Date(b).getTime();
  if (Number.isNaN(left) || Number.isNaN(right)) return a === b;
  return left === right;
}

function resolveReason(draft: Draft): string {
  if (draft.reasonChoice === OTHER_REASON_CHOICE) return draft.reasonText.trim();
  if (draft.reasonChoice) return draft.reasonChoice;
  return draft.reasonText.trim();
}

function hasChanges(record: any, draft: Draft, zone: string, dateKey: string) {
  const fields: string[] = [];
  const touched = draft.touched ?? {};

  if (draft.status && draft.status !== record.status) fields.push('status');

  if (touched.reason) {
    const reason = resolveReason(draft);
    if ((reason || null) !== (record.reason ?? null)) fields.push('reason');
  }

  if (touched.minutesLate) {
    const next = draft.minutesLate === '' ? null : Number(draft.minutesLate);
    if (next !== (record.minutesLate ?? null)) fields.push('minutesLate');
  }

  if (touched.checkInTime && draft.checkInTime) {
    const iso = wallClockToIso(dateKey, draft.checkInTime, zone);
    if (iso && !sameInstant(iso, record.checkInTime)) fields.push('checkInTime');
  }

  if (touched.checkOutTime && draft.checkOutTime) {
    const iso = wallClockToIso(dateKey, draft.checkOutTime, zone);
    if (iso && !sameInstant(iso, record.checkOutTime)) fields.push('checkOutTime');
  }

  if (touched.remarks) {
    if ((draft.remarks.trim() || null) !== (record.remarks ?? null)) fields.push('remarks');
  }

  return { changed: fields.length > 0, fields };
}

export default function AttendanceSheetPage() {
  const params = useParams();
  const sessionId = String((params as any)?.id ?? '');
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const isManager = roles.some((role) => ['SCHOOL_ADMIN', 'PRINCIPAL'].includes(role));

  const [session, setSession] = useState<any>(null);
  const [students, setStudents] = useState<any[]>([]);
  const [policy, setPolicy] = useState<any>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmSave, setConfirmSave] = useState<{ open: boolean; created: number; corrected: number }>({
    open: false,
    created: 0,
    corrected: 0,
  });
  const [statusAction, setStatusAction] = useState<'complete' | 'lock' | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [historyStudentId, setHistoryStudentId] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyData, setHistoryData] = useState<any>(null);
  const [historyError, setHistoryError] = useState('');

  const timezone = policy?.timezone || 'UTC';
  const sessionDateKey = useMemo(
    () => (session?.date ? new Date(session.date).toISOString().slice(0, 10) : ''),
    [session],
  );

  const buildDrafts = useCallback((records: any[], settings: any, zone: string) => {
    const next: Record<string, Draft> = {};
    for (const record of records) {
      const presets = reasonPresets(settings, record.status);
      const existingReason = record.reason ?? '';
      const isPreset = existingReason && presets.includes(existingReason);
      next[record.studentId] = {
        status: record.status,
        reasonChoice: !existingReason ? '' : isPreset ? existingReason : OTHER_REASON_CHOICE,
        reasonText: !existingReason || isPreset ? '' : existingReason,
        correctionReason: '',
        minutesLate:
          record.minutesLate === null || record.minutesLate === undefined
            ? ''
            : String(record.minutesLate),
        checkInTime: schoolTimeValue(record.checkInTime, zone),
        checkOutTime: schoolTimeValue(record.checkOutTime, zone),
        remarks: record.remarks ?? '',
        touched: {},
      };
    }
    return next;
  }, []);

  const load = useCallback(
    async (silent = false) => {
      if (!sessionId) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const [sessionData, eligible, settings] = await Promise.all([
          apiFetch(`/attendance/sessions/${sessionId}`),
          apiFetch(`/attendance/sessions/${sessionId}/eligible-students`),
          apiFetch('/attendance/settings').catch(() => null),
        ]);
        const zone = settings?.timezone || 'UTC';
        const enrollments = Array.isArray(eligible) ? eligible : [];
        enrollments.sort((left: any, right: any) =>
          `${left.student?.lastName ?? ''} ${left.student?.firstName ?? ''}`.localeCompare(
            `${right.student?.lastName ?? ''} ${right.student?.firstName ?? ''}`,
          ),
        );
        setSession(sessionData);
        setStudents(enrollments);
        setPolicy(settings);
        setDrafts(buildDrafts(sessionData?.records ?? [], settings, zone));
        setErrors({});
        setExpanded({});
      } catch (err) {
        setSession(null);
        setStudents([]);
        setError(ApiError.getStandardErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildDrafts, sessionId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const recordsByStudent = useMemo(() => {
    const map: Record<string, any> = {};
    for (const record of session?.records ?? []) map[record.studentId] = record;
    return map;
  }, [session]);

  const isLocked = session?.status === 'LOCKED' || session?.status === 'CANCELLED';
  const teacherBlockedFromBiometric = !isManager && policy?.teacherCanCorrectBiometric === false;

  function canEdit(studentId: string) {
    if (!session) return false;
    if (isLocked && !isManager) return false;
    const record = recordsByStudent[studentId];
    if (record?.source === 'BIOMETRIC' && teacherBlockedFromBiometric) return false;
    return true;
  }

  function updateDraft(studentId: string, patch: Partial<Draft>, touchedField?: DraftField) {
    setDrafts((previous) => {
      const current = previous[studentId] ?? emptyDraft();
      const touched = { ...current.touched };
      if (touchedField) touched[touchedField] = true;
      return { ...previous, [studentId]: { ...current, ...patch, touched } };
    });
    setErrors((previous) => {
      if (!previous[studentId]) return previous;
      const next = { ...previous };
      delete next[studentId];
      return next;
    });
  }

  function handleStatusChange(studentId: string, value: string) {
    const draft = drafts[studentId] ?? emptyDraft();
    const nextStatus = value || undefined;
    const presets = reasonPresets(policy, nextStatus);
    const keepChoice =
      draft.reasonChoice === OTHER_REASON_CHOICE ||
      (draft.reasonChoice && presets.includes(draft.reasonChoice));
    updateDraft(
      studentId,
      { status: nextStatus, reasonChoice: keepChoice ? draft.reasonChoice : '' },
      'status',
    );
  }

  function markUnmarked(status: string) {
    const next: Record<string, Draft> = {};
    let marked = 0;
    for (const enrollment of students) {
      const studentId = enrollment.student.id;
      if (recordsByStudent[studentId]) continue;
      if (!canEdit(studentId)) continue;
      next[studentId] = { ...(drafts[studentId] ?? emptyDraft()), status };
      marked += 1;
    }
    if (!marked) {
      showFeedback('INFO', 'Every student already has a record. Correct individual rows instead.');
      return;
    }
    setDrafts((previous) => ({ ...previous, ...next }));
    showFeedback(
      'INFO',
      `${marked} unmarked student${marked === 1 ? '' : 's'} set to ${status
        .toLowerCase()
        .replace(/_/g, ' ')}. Review, then save.`,
    );
  }

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return students
      .map((enrollment) => {
        const student = enrollment.student;
        const record = recordsByStudent[student.id];
        const draft = drafts[student.id] ?? emptyDraft();
        return { student, record, draft, status: draft.status };
      })
      .filter((row) => {
        if (statusFilter === 'UNMARKED') return !row.status;
        if (statusFilter && row.status !== statusFilter) return false;
        if (!term) return true;
        const haystack = `${row.student.firstName} ${row.student.lastName} ${row.student.studentNumber}`.toLowerCase();
        return haystack.includes(term);
      });
  }, [students, recordsByStudent, drafts, search, statusFilter]);

  const pageRows = useMemo(() => rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [rows, page]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const pending = useMemo(() => {
    let created = 0;
    let corrected = 0;
    for (const enrollment of students) {
      const studentId = enrollment.student.id;
      const record = recordsByStudent[studentId];
      const draft = drafts[studentId];
      if (!draft?.status) continue;
      if (!record) {
        created += 1;
        continue;
      }
      if (hasChanges(record, draft, timezone, sessionDateKey).changed) corrected += 1;
    }
    return { created, corrected };
  }, [students, recordsByStudent, drafts, timezone, sessionDateKey]);

  function collectRecords() {
    const payload: any[] = [];
    const nextErrors: Record<string, string> = {};

    for (const enrollment of students) {
      const studentId = enrollment.student.id;
      const record = recordsByStudent[studentId];
      const draft = drafts[studentId];
      if (!draft?.status) continue;

      const reason = resolveReason(draft);
      const rawMinutes = draft.minutesLate;
      const minutesLate = rawMinutes === '' ? null : Number(rawMinutes);
      if (minutesLate !== null && (!Number.isInteger(minutesLate) || minutesLate < 0)) {
        nextErrors[studentId] = 'Minutes late must be a whole number of minutes.';
        continue;
      }

      const checkInIso = draft.checkInTime
        ? wallClockToIso(sessionDateKey, draft.checkInTime, timezone)
        : null;
      const checkOutIso = draft.checkOutTime
        ? wallClockToIso(sessionDateKey, draft.checkOutTime, timezone)
        : null;
      if (draft.checkInTime && !checkInIso) {
        nextErrors[studentId] = 'Clock-in time must be a 24-hour value such as 07:42.';
        continue;
      }
      if (draft.checkOutTime && !checkOutIso) {
        nextErrors[studentId] = 'Clock-out time must be a 24-hour value such as 15:05.';
        continue;
      }

      if (!record) {
        const requiresReason = Boolean(policy?.requireReason) || draft.status === 'EXCUSED';
        if (requiresReason && !reason) {
          nextErrors[studentId] =
            draft.status === 'EXCUSED'
              ? 'Excused absences need a reason.'
              : 'School policy requires a reason for every status.';
          continue;
        }
        if (reason && reason.trim().toLowerCase() === 'other') {
          nextErrors[studentId] = 'Explain the reason instead of writing "Other".';
          continue;
        }
        payload.push({
          studentId,
          status: draft.status,
          ...(reason ? { reason } : {}),
          ...(minutesLate !== null ? { minutesLate } : {}),
          ...(checkInIso ? { checkInTime: checkInIso } : {}),
          ...(checkOutIso ? { checkOutTime: checkOutIso } : {}),
          ...(draft.remarks.trim() ? { remarks: draft.remarks.trim() } : {}),
        });
        continue;
      }

      const change = hasChanges(record, draft, timezone, sessionDateKey);
      if (!change.changed) continue;

      const correctionReason = draft.correctionReason.trim();
      if (!correctionReason) {
        nextErrors[studentId] = 'A correction reason is required whenever an existing record changes.';
        continue;
      }
      if (correctionReason.toLowerCase() === 'other') {
        nextErrors[studentId] = 'Explain the correction instead of writing "Other".';
        continue;
      }
      if (correctionReason.length > 200) {
        nextErrors[studentId] = 'Correction reason must be 200 characters or fewer.';
        continue;
      }

      payload.push({
        studentId,
        status: draft.status,
        correctionReason,
        ...(change.fields.includes('reason') ? { reason } : {}),
        ...(change.fields.includes('minutesLate') ? { minutesLate } : {}),
        ...(change.fields.includes('checkInTime') && checkInIso ? { checkInTime: checkInIso } : {}),
        ...(change.fields.includes('checkOutTime') && checkOutIso ? { checkOutTime: checkOutIso } : {}),
        ...(change.fields.includes('remarks') ? { remarks: draft.remarks.trim() } : {}),
      });
    }

    return { payload, nextErrors };
  }

  function requestSave() {
    const { payload, nextErrors } = collectRecords();
    setErrors(nextErrors);
    const firstId = Object.keys(nextErrors)[0];
    if (firstId) {
      const enrollment = students.find((item) => item.student.id === firstId);
      const name = enrollment
        ? `${enrollment.student.firstName} ${enrollment.student.lastName}`
        : 'a student';
      showFeedback('ERROR', `${nextErrors[firstId]} (${name})`);
      setExpanded((previous) => ({ ...previous, [firstId]: true }));
      return;
    }
    if (!payload.length) {
      showFeedback('INFO', 'There are no attendance changes to save.');
      return;
    }
    const created = payload.filter((item) => !recordsByStudent[item.studentId]).length;
    setConfirmSave({ open: true, created, corrected: payload.length - created });
  }

  async function save() {
    const { payload } = collectRecords();
    if (!payload.length) {
      setConfirmSave({ open: false, created: 0, corrected: 0 });
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/attendance/sessions/${sessionId}/bulk-mark`, {
        method: 'POST',
        body: JSON.stringify({ records: payload }),
      });
      showFeedback(
        'SUCCESS',
        `Attendance saved for ${payload.length} student${payload.length === 1 ? '' : 's'}.`,
      );
      setConfirmSave({ open: false, created: 0, corrected: 0 });
      await load(true);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(next: 'complete' | 'lock') {
    setStatusBusy(true);
    try {
      await apiFetch(`/attendance/sessions/${sessionId}/${next}`, { method: 'PATCH' });
      showFeedback(
        'SUCCESS',
        next === 'lock'
          ? 'Session locked. Teachers can no longer change this register.'
          : 'Session marked complete.',
      );
      setStatusAction(null);
      await load(true);
    } catch (err) {
      showFeedback('ERROR', ApiError.getStandardErrorMessage(err));
    } finally {
      setStatusBusy(false);
    }
  }

  async function openHistory(studentId: string) {
    const record = recordsByStudent[studentId];
    if (!record?.id) return;
    setHistoryStudentId(studentId);
    setHistoryData(null);
    setHistoryError('');
    setHistoryLoading(true);
    try {
      const data = await apiFetch(`/attendance/records/${record.id}/history`);
      setHistoryData(data);
    } catch (err) {
      setHistoryError(ApiError.getStandardErrorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <SkeletonTable rows={8} />
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <Card>
          <ErrorState
            title="Could not load this attendance session"
            description={error || 'The session was not found.'}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" onClick={() => void load()}>
                  Try again
                </Button>
                <Link href="/dashboard/attendance/sessions">
                  <Button variant="ghost">Back to sessions</Button>
                </Link>
              </div>
            }
          />
        </Card>
      </div>
    );
  }

  const historyStudent = historyStudentId
    ? students.find((item) => item.student.id === historyStudentId)?.student
    : null;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Attendance session"
        title={`${session.class?.name ?? 'Class'}${session.section?.name ? ` · ${session.section.name}` : ''}`}
        description={`${formatDateOnly(session.date)} · ${session.subject?.name ?? 'General roll call'} · ${session.sessionType}`}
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
            {session.status !== 'COMPLETED' && session.status !== 'LOCKED' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setStatusAction('complete')}
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
              >
                Mark complete
              </Button>
            ) : null}
            {isManager && session.status !== 'LOCKED' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setStatusAction('lock')}
                leftIcon={<Lock className="h-4 w-4" />}
              >
                Lock session
              </Button>
            ) : null}
            <Button
              size="sm"
              onClick={requestSave}
              disabled={isLocked && !isManager}
              leftIcon={<Save className="h-4 w-4" />}
            >
              Save attendance
              {pending.created + pending.corrected > 0 ? ` (${pending.created + pending.corrected})` : ''}
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <Link
            href="/dashboard/attendance/sessions"
            className="inline-flex items-center gap-1.5 font-medium hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> All sessions
          </Link>
          <span>
            Teacher:{' '}
            {session.teacher
              ? `${session.teacher.firstName} ${session.teacher.lastName}`
              : 'Not assigned'}
          </span>
          <span>
            Academic period: {session.academicYear?.name ?? '-'}
            {session.term?.name ? ` · ${session.term.name}` : ''}
          </span>
          <StatusBadge status={session.status} />
        </div>
      </PageHeader>

      {isLocked ? (
        <Alert
          type={isManager ? 'warning' : 'error'}
          title={`This session is ${String(session.status).toLowerCase()}`}
        >
          {isManager
            ? 'Only administrators and principals can still correct a locked register. Every change is written to the audit trail.'
            : 'Only an administrator can correct a locked register. Ask a school administrator or principal.'}
        </Alert>
      ) : null}

      {policy && !policy.teacherCanCorrectBiometric && !isManager ? (
        <Alert type="info">
          School policy does not allow teachers to correct fingerprint records. Ask an administrator.
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Roll call</CardTitle>
            <CardDescription>
              {students.length} eligible student{students.length === 1 ? '' : 's'} · school timezone{' '}
              {timezone}
              {policy ? ` · start ${policy.startTime}, late after ${policy.lateGraceMinutes} min` : ''}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="xs" variant="outline" onClick={() => markUnmarked('PRESENT')}>
              Fill unmarked as present
            </Button>
            <Button size="xs" variant="outline" onClick={() => markUnmarked('ABSENT')}>
              Fill unmarked as absent
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FilterBar
            activeCount={[search.trim(), statusFilter].filter(Boolean).length}
            onReset={() => {
              setSearch('');
              setStatusFilter('');
            }}
          >
            <div className="w-full sm:min-w-[220px] sm:flex-1">
              <label
                htmlFor="attendance-sheet-search"
                className="mb-1.5 block text-sm font-medium leading-none text-foreground"
              >
                Search students
              </label>
              <SearchField
                id="attendance-sheet-search"
                value={search}
                onValueChange={setSearch}
                placeholder="Name or student number"
              />
            </div>
            <div className="w-full sm:w-56">
              <Select
                label="Status"
                value={statusFilter}
                placeholder="All students"
                onChange={(event) => setStatusFilter(event.target.value)}
                options={[
                  { value: '', label: 'All students' },
                  { value: 'UNMARKED', label: 'Not marked yet' },
                  ...STATUS_OPTIONS,
                ]}
              />
            </div>
          </FilterBar>

          {students.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="No eligible students"
              description="No active enrolment matches this class, section and academic year."
            />
          ) : (
            <>
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Current record</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead align="right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map(({ student, record, draft, status }) => {
                      const editable = canEdit(student.id);
                      const isOpen = Boolean(expanded[student.id]);
                      const presets = reasonPresets(policy, status);
                      const rowError = errors[student.id];
                      return (
                        <React.Fragment key={student.id}>
                          <TableRow>
                            <TableCell>
                              <p className="font-medium text-foreground">
                                {student.firstName} {student.lastName}
                              </p>
                              <p className="text-xs text-muted-foreground">{student.studentNumber}</p>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {record ? (
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <StatusBadge status={record.status} />
                                    <span>{sourceLabel(record.source)}</span>
                                    {record.manualOverride ? (
                                      <span className="text-warning-700">· corrected</span>
                                    ) : null}
                                  </div>
                                  <p>
                                    In {schoolTimeValue(record.checkInTime, timezone) || '-'} · Out{' '}
                                    {schoolTimeValue(record.checkOutTime, timezone) || '-'}
                                    {record.minutesLate ? ` · ${record.minutesLate} min late` : ''}
                                  </p>
                                  {record.device?.name ? <p>Device {record.device.name}</p> : null}
                                  {record.correctionReason ? (
                                    <p>Last correction: {record.correctionReason}</p>
                                  ) : null}
                                </div>
                              ) : (
                                <span>Not marked</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <Select
                                aria-label={`Status for ${student.firstName} ${student.lastName}`}
                                className="w-44"
                                value={status ?? ''}
                                placeholder="Not marked"
                                disabled={!editable}
                                onChange={(event) => handleStatusChange(student.id, event.target.value)}
                                options={STATUS_OPTIONS}
                              />
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {resolveReason(draft) || '-'}
                            </TableCell>
                            <TableCell align="right">
                              <div className="flex justify-end gap-1">
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  onClick={() =>
                                    setExpanded((previous) => ({
                                      ...previous,
                                      [student.id]: !previous[student.id],
                                    }))
                                  }
                                  rightIcon={
                                    isOpen ? (
                                      <ChevronUp className="h-3.5 w-3.5" />
                                    ) : (
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    )
                                  }
                                >
                                  Details
                                </Button>
                                {record ? (
                                  <Button
                                    size="xs"
                                    variant="ghost"
                                    onClick={() => void openHistory(student.id)}
                                    leftIcon={<History className="h-3.5 w-3.5" />}
                                  >
                                    History
                                  </Button>
                                ) : null}
                              </div>
                            </TableCell>
                          </TableRow>
                          {isOpen ? (
                            <TableRow>
                              <TableCell colSpan={5} className="bg-muted/30">
                                <div className="grid grid-cols-1 gap-3 p-1 sm:grid-cols-2 lg:grid-cols-3">
                                  {presets.length ? (
                                    <Select
                                      label="Reason"
                                      value={draft.reasonChoice}
                                      placeholder="No reason"
                                      disabled={!editable}
                                      onChange={(event) =>
                                        updateDraft(
                                          student.id,
                                          { reasonChoice: event.target.value },
                                          'reason',
                                        )
                                      }
                                      options={[
                                        { value: '', label: 'No reason' },
                                        ...presets.map((value: string) => ({ value, label: value })),
                                        { value: OTHER_REASON_CHOICE, label: 'Other (explain)' },
                                      ]}
                                    />
                                  ) : null}
                                  <Input
                                    label={presets.length ? 'Reason details' : 'Reason'}
                                    value={draft.reasonText}
                                    disabled={!editable}
                                    placeholder={
                                      presets.length && draft.reasonChoice !== OTHER_REASON_CHOICE
                                        ? 'Optional note'
                                        : 'Short explanation'
                                    }
                                    onChange={(event) =>
                                      updateDraft(
                                        student.id,
                                        { reasonText: event.target.value },
                                        'reason',
                                      )
                                    }
                                  />
                                  {record ? (
                                    <Input
                                      label="Correction reason"
                                      value={draft.correctionReason}
                                      disabled={!editable}
                                      required
                                      placeholder="Why is this record being changed?"
                                      onChange={(event) =>
                                        updateDraft(student.id, {
                                          correctionReason: event.target.value,
                                        })
                                      }
                                    />
                                  ) : null}
                                  <Input
                                    label="Minutes late"
                                    type="number"
                                    min={0}
                                    value={draft.minutesLate}
                                    disabled={!editable}
                                    onChange={(event) =>
                                      updateDraft(
                                        student.id,
                                        { minutesLate: event.target.value },
                                        'minutesLate',
                                      )
                                    }
                                  />
                                  <Input
                                    label="Clock in"
                                    type="time"
                                    value={draft.checkInTime}
                                    disabled={!editable}
                                    onChange={(event) =>
                                      updateDraft(
                                        student.id,
                                        { checkInTime: event.target.value },
                                        'checkInTime',
                                      )
                                    }
                                  />
                                  <Input
                                    label="Clock out"
                                    type="time"
                                    value={draft.checkOutTime}
                                    disabled={!editable}
                                    onChange={(event) =>
                                      updateDraft(
                                        student.id,
                                        { checkOutTime: event.target.value },
                                        'checkOutTime',
                                      )
                                    }
                                  />
                                  <div className="sm:col-span-2 lg:col-span-3">
                                    <Textarea
                                      label="Remarks"
                                      value={draft.remarks}
                                      disabled={!editable}
                                      onChange={(event) =>
                                        updateDraft(student.id, { remarks: event.target.value }, 'remarks')
                                      }
                                    />
                                  </div>
                                  {rowError ? (
                                    <p
                                      role="alert"
                                      className="text-xs font-medium text-destructive sm:col-span-2 lg:col-span-3"
                                    >
                                      {rowError}
                                    </p>
                                  ) : null}
                                  {!editable ? (
                                    <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">
                                      {isLocked
                                        ? 'This register is locked.'
                                        : 'Fingerprint records can only be corrected by an administrator.'}
                                    </p>
                                  ) : null}
                                </div>
                              </TableCell>
                            </TableRow>
                          ) : null}
                        </React.Fragment>
                      );
                    })}
                    {pageRows.length === 0 ? (
                      <TableEmptyRow colSpan={5}>No students match these filters.</TableEmptyRow>
                    ) : null}
                  </TableBody>
                </Table>
              </TableContainer>

              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={rows.length}
                onPageChange={setPage}
                isLoading={refreshing}
              />
            </>
          )}
        </CardContent>
      </Card>

      <Alert type="info">
        Every correction stores who changed the record, when and why. Fingerprint device events stay in the
        audit history and never silently overwrite an authorised correction.
      </Alert>

      <ConfirmDialog
        isOpen={confirmSave.open}
        onClose={() => setConfirmSave({ open: false, created: 0, corrected: 0 })}
        onConfirm={() => void save()}
        title="Save attendance"
        description={`${confirmSave.created} new record${confirmSave.created === 1 ? '' : 's'} and ${confirmSave.corrected} correction${confirmSave.corrected === 1 ? '' : 's'} will be written. Corrections are permanent and are recorded in the audit trail.`}
        confirmLabel="Save attendance"
        isLoading={saving}
      />

      <ConfirmDialog
        isOpen={statusAction !== null}
        onClose={() => setStatusAction(null)}
        onConfirm={() => void changeStatus(statusAction === 'lock' ? 'lock' : 'complete')}
        title={statusAction === 'lock' ? 'Lock this session' : 'Mark session complete'}
        description={
          statusAction === 'lock'
            ? 'Teachers will no longer be able to change this register. Administrators can still correct it, and every correction is audited.'
            : 'The register is marked complete. Records can still be corrected until the session is locked.'
        }
        confirmLabel={statusAction === 'lock' ? 'Lock session' : 'Mark complete'}
        variant={statusAction === 'lock' ? 'danger' : 'primary'}
        isLoading={statusBusy}
      />

      <Modal
        isOpen={Boolean(historyStudentId)}
        onClose={() => setHistoryStudentId(null)}
        title={
          historyStudent
            ? `Audit history · ${historyStudent.firstName} ${historyStudent.lastName}`
            : 'Audit history'
        }
        size="xl"
      >
        {historyLoading ? (
          <LoadingSpinner label="Loading audit history…" />
        ) : historyError ? (
          <ErrorState
            title="Could not load the audit history"
            description={historyError}
            action={
              <Button
                variant="outline"
                onClick={() => historyStudentId && void openHistory(historyStudentId)}
              >
                Try again
              </Button>
            }
          />
        ) : (
          <div className="space-y-4">
            {historyData?.record ? (
              <Alert type="info" title="Current record">
                {historyData.record.status} · {sourceLabel(historyData.record.source)}
                {historyData.record.correctionReason
                  ? ` · correction reason: ${historyData.record.correctionReason}`
                  : ''}
              </Alert>
            ) : null}
            {(historyData?.history ?? []).length === 0 ? (
              <EmptyState
                title="No audit entries"
                description="Nothing has been recorded against this attendance record yet."
              />
            ) : (
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>When</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Actor role</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>Changes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(historyData?.history ?? []).map((entry: any) => (
                      <TableRow key={entry.id}>
                        <TableCell className="whitespace-nowrap text-xs">
                          {formatDateTime(entry.createdAt)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={entry.action} />
                        </TableCell>
                        <TableCell className="text-xs">{sourceLabel(entry.source)}</TableCell>
                        <TableCell className="text-xs">{entry.actorRole || '-'}</TableCell>
                        <TableCell className="text-xs">{entry.reason || '-'}</TableCell>
                        <TableCell className="text-xs">
                          <HistoryDiff before={entry.before} after={entry.after} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function HistoryDiff({ before, after }: { before: any; after: any }) {
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])).filter(
    (key) => key !== 'biometricDeviceId' && key !== 'biometricUserId',
  );

  const changed = keys.filter((key) => {
    const left = before?.[key] ?? null;
    const right = after?.[key] ?? null;
    return String(left) !== String(right);
  });

  if (!changed.length) return <span className="text-muted-foreground">No field changes</span>;

  return (
    <ul className="space-y-1">
      {changed.map((key) => (
        <li key={key}>
          <span className="font-medium text-foreground">{key}:</span>{' '}
          <span className="text-muted-foreground">{String(before?.[key] ?? '-')}</span> →{' '}
          <span className="text-foreground">{String(after?.[key] ?? '-')}</span>
        </li>
      ))}
    </ul>
  );
}
