'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api/client';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import {
  Users,
  CheckCircle,
  XCircle,
  Clock,
  ChevronLeft,
  Save,
  Loader2,
  MinusCircle,
  History,
  AlertCircle,
  Lock,
  RotateCcw,
  Info,
  CheckCircle2,
} from 'lucide-react';
import Link from 'next/link';

type Selection = { classId: string; sectionId: string; label: string };
type StatusKey = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

const STATUSES: Array<{
  key: StatusKey;
  label: string;
  color: string;
  icon: React.ReactNode;
}> = [
  { key: 'PRESENT', label: 'Present', color: 'bg-success-600', icon: <CheckCircle size={14} /> },
  { key: 'ABSENT', label: 'Absent', color: 'bg-danger-600', icon: <XCircle size={14} /> },
  { key: 'LATE', label: 'Late', color: 'bg-terracotta-600', icon: <Clock size={14} /> },
  { key: 'EXCUSED', label: 'Excused', color: 'bg-forest-700', icon: <MinusCircle size={14} /> },
];

const FALLBACK_REASON_OPTIONS: Record<StatusKey, string[]> = {
  PRESENT: [
    'Regular attendance',
    'Arrived before class',
    'Arrived after permission',
    'Returned from an authorized activity',
    'Other',
  ],
  ABSENT: [
    'Sick',
    'Medical appointment',
    'Family matter',
    'Permission granted',
    'School-approved activity',
    'No explanation provided',
    'Other',
  ],
  LATE: ['Transport delay', 'Medical reason', 'Family-related delay', 'Other'],
  EXCUSED: ['Medical reasons', 'Official school activity', 'Approved personal reason', 'Other'],
};

const DEFAULT_PRESENT_REASON = 'Regular attendance';
const OTHER_REASON = 'Other';

function AttendanceContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClassId = searchParams.get('classId') || '';
  const querySectionId = searchParams.get('sectionId') || '';

  const [assignments, setAssignments] = useState<any[]>([]);
  const [selection, setSelection] = useState<Selection>({
    classId: queryClassId,
    sectionId: querySectionId,
    label: '',
  });
  const [students, setStudents] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<Record<string, StatusKey>>({});
  const [original, setOriginal] = useState<Record<string, StatusKey>>({});
  const [recordMeta, setRecordMeta] = useState<Record<string, any>>({});
  const [reasonChoice, setReasonChoice] = useState<Record<string, string>>({});
  const [reasonOther, setReasonOther] = useState<Record<string, string>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [sessionId, setSessionId] = useState('');
  const [sessionLocked, setSessionLocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [academicYearId, setAcademicYearId] = useState('');
  const [policy, setPolicy] = useState<any>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingRecords, setPendingRecords] = useState<any[]>([]);
  const submittingRef = useRef(false);

  useEffect(() => {
    apiFetch('/academic-years/current')
      .then((year: any) => setAcademicYearId(year?.id || ''))
      .catch(() => setAcademicYearId(''));
    apiFetch('/teacher-portal/assignments')
      .then((data) => setAssignments(Array.isArray(data) ? data : []))
      .catch(() => setAssignments([]));
    apiFetch('/attendance/settings')
      .then(setPolicy)
      .catch(() => setPolicy(null));
  }, []);

  useEffect(() => {
    if (queryClassId) {
      setSelection((prev) =>
        prev.classId === queryClassId && prev.sectionId === querySectionId
          ? prev
          : { classId: queryClassId, sectionId: querySectionId, label: '' },
      );
    }
  }, [queryClassId, querySectionId]);

  const options = useMemo(() => {
    const seen = new Set<string>();
    const list: Selection[] = [];
    for (const assignment of assignments) {
      const classId = assignment.section?.classId || assignment.section?.class?.id;
      const sectionId = assignment.sectionId || assignment.section?.id || '';
      if (!classId) continue;
      const key = `${classId}::${sectionId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({
        classId,
        sectionId,
        label: `${assignment.section?.class?.name || 'Class'}${
          assignment.section?.name ? ` / ${assignment.section.name}` : ''
        }`,
      });
    }
    return list;
  }, [assignments]);

  const reasonOptions: Record<StatusKey, string[]> = useMemo(() => {
    const backend = policy?.reasonOptions;
    return {
      PRESENT: backend?.PRESENT || FALLBACK_REASON_OPTIONS.PRESENT,
      ABSENT: backend?.ABSENT || FALLBACK_REASON_OPTIONS.ABSENT,
      LATE: backend?.LATE || FALLBACK_REASON_OPTIONS.LATE,
      EXCUSED: backend?.EXCUSED || FALLBACK_REASON_OPTIONS.EXCUSED,
    };
  }, [policy]);

  const loadStudents = useCallback(async () => {
    if (!selection.classId) return;
    setLoading(true);
    setMessage(null);
    setConfirmOpen(false);
    setPendingRecords([]);
    setRowErrors({});
    try {
      const query = new URLSearchParams({ classId: selection.classId });
      if (selection.sectionId) query.set('sectionId', selection.sectionId);
      if (academicYearId) query.set('academicYearId', academicYearId);

      const [eligible, sessionList] = await Promise.all([
        apiFetch(`/attendance/eligible-students?${query.toString()}`),
        apiFetch(
          `/attendance/sessions?date=${encodeURIComponent(date)}&classId=${encodeURIComponent(
            selection.classId,
          )}${selection.sectionId ? `&sectionId=${encodeURIComponent(selection.sectionId)}` : ''}`,
        ).catch(() => []),
      ]);

      // De-duplicate in case a student is returned more than once.
      const seenStudents = new Set<string>();
      const list = (Array.isArray(eligible) ? eligible : []).filter((row: any) => {
        const id = row?.student?.id;
        if (!id || seenStudents.has(id)) return false;
        seenStudents.add(id);
        return true;
      });
      setStudents(list);

      const dailySessions = Array.isArray(sessionList) ? sessionList : [];
      let session: any =
        dailySessions.find(
          (item) =>
            item.sessionType === 'DAILY' &&
            (!selection.sectionId ||
              (item.sectionId || item.section?.id) === selection.sectionId),
        ) || null;

      const initial: Record<string, StatusKey> = {};
      const metaMap: Record<string, any> = {};
      if (session?.id) {
        const detail = await apiFetch(`/attendance/sessions/${session.id}`).catch(() => null);
        session = detail || session;
        (session?.records || []).forEach((record: any) => {
          initial[record.studentId] = record.status;
          metaMap[record.studentId] = record;
        });
        setSessionId(session.id);
        setSessionLocked(session?.status === 'LOCKED');
      } else {
        setSessionId('');
        setSessionLocked(false);
      }

      // New roll call starts with everyone present and a default reason, ready to adjust.
      const initialReasons: Record<string, string> = {};
      list.forEach((row: any) => {
        const studentId = row.student.id;
        if (!initial[studentId]) {
          initial[studentId] = 'PRESENT';
        }
        if (!metaMap[studentId] && initial[studentId] === 'PRESENT') {
          initialReasons[studentId] = DEFAULT_PRESENT_REASON;
        }
      });
      setAttendance(initial);
      setOriginal({ ...initial });
      setRecordMeta(metaMap);
      setReasonChoice(initialReasons);
      setReasonOther({});
      if (session?.status === 'LOCKED') {
        setMessage({ type: 'error', text: 'This attendance day is locked and cannot be edited. Ask an administrator to unlock or correct it.' });
      }
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Could not load students for this class.',
      });
      setStudents([]);
      setAttendance({});
      setOriginal({});
      setRecordMeta({});
      setReasonChoice({});
      setReasonOther({});
      setSessionId('');
      setSessionLocked(false);
    } finally {
      setLoading(false);
    }
  }, [selection.classId, selection.sectionId, academicYearId, date]);

  useEffect(() => {
    if (selection.classId) void loadStudents();
  }, [selection.classId, selection.sectionId, academicYearId, date, loadStudents]);

  const isRowBlocked = useCallback(
    (studentId: string) => {
      const meta = recordMeta[studentId];
      return Boolean(
        meta?.source === 'BIOMETRIC' && policy && policy.teacherCanCorrectBiometric === false,
      );
    },
    [recordMeta, policy],
  );

  const isRowEditable = useCallback(
    (studentId: string) => !sessionLocked && !isRowBlocked(studentId),
    [sessionLocked, isRowBlocked],
  );

  const changedIds = useMemo(
    () =>
      students
        .map((row) => row.student.id as string)
        .filter((id) => attendance[id] !== original[id]),
    [students, attendance, original],
  );

  const openRows = useMemo(
    () => students.filter((row) => !recordMeta[row.student.id]),
    [students, recordMeta],
  );

  const counts = useMemo(() => {
    const result: Record<StatusKey, number> = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
    students.forEach((row) => {
      const status = attendance[row.student.id];
      if (status && status in result) result[status] += 1;
    });
    return result;
  }, [students, attendance]);

  const needsReason = useCallback(
    (studentId: string) => {
      const status = attendance[studentId];
      if (!status) return false;
      if (!recordMeta[studentId]) return true; // new records always carry a reason
      return original[studentId] !== status; // every correction to an existing record
    },
    [attendance, original, recordMeta],
  );

  function setStatus(studentId: string, status: StatusKey) {
    if (!isRowEditable(studentId)) return;
    setAttendance((prev) => ({ ...prev, [studentId]: status }));
    setReasonChoice((prev) => ({
      ...prev,
      [studentId]: status === 'PRESENT' ? DEFAULT_PRESENT_REASON : '',
    }));
    setReasonOther((prev) => ({ ...prev, [studentId]: '' }));
    setRowErrors((prev) => {
      if (!prev[studentId]) return prev;
      const next = { ...prev };
      delete next[studentId];
      return next;
    });
  }

  function markAll(status: StatusKey) {
    if (sessionLocked || saving) return;
    setAttendance((prev) => {
      const next = { ...prev };
      students.forEach((row) => {
        const id = row.student.id;
        if (isRowEditable(id)) next[id] = status;
      });
      return next;
    });
    setReasonChoice((prev) => {
      const next = { ...prev };
      students.forEach((row) => {
        const id = row.student.id;
        if (isRowEditable(id)) next[id] = status === 'PRESENT' ? DEFAULT_PRESENT_REASON : '';
      });
      return next;
    });
    setReasonOther((prev) => {
      const next = { ...prev };
      students.forEach((row) => {
        const id = row.student.id;
        if (isRowEditable(id)) next[id] = '';
      });
      return next;
    });
    setRowErrors({});
  }

  function resetChanges() {
    if (sessionLocked || saving) return;
    setAttendance({ ...original });
    setReasonChoice(() => {
      const next: Record<string, string> = {};
      students.forEach((row) => {
        const id = row.student.id;
        const status = original[id];
        if (!recordMeta[id] && status === 'PRESENT') next[id] = DEFAULT_PRESENT_REASON;
      });
      return next;
    });
    setReasonOther({});
    setRowErrors({});
    setMessage(null);
  }

  function finalReasonFor(studentId: string) {
    const choice = reasonChoice[studentId] || '';
    if (choice === OTHER_REASON) return (reasonOther[studentId] || '').trim();
    return choice.trim();
  }

  function buildPending() {
    const errors: Record<string, string> = {};
    const records: any[] = [];
    students.forEach((row) => {
      const studentId = row.student.id;
      const status = attendance[studentId];
      if (!status) return;
      const existing = recordMeta[studentId];
      const changedExisting = Boolean(existing) && original[studentId] !== status;
      const isNew = !existing;
      if (!isNew && !changedExisting) return;

      if (needsReason(studentId)) {
        const choice = reasonChoice[studentId] || '';
        if (!choice) {
          errors[studentId] = 'Select a reason';
        } else if (choice === OTHER_REASON && !(reasonOther[studentId] || '').trim()) {
          errors[studentId] = 'Add a short explanation for “Other”';
        } else if (finalReasonFor(studentId).length > 200) {
          errors[studentId] = 'Reason must be 200 characters or fewer';
        }
      }
      const reasonText = finalReasonFor(studentId);
      const payload: any = { studentId, status };
      if (existing) {
        payload.correctionReason = reasonText;
        if (reasonText) payload.reason = reasonText;
      } else if (reasonText) {
        payload.reason = reasonText;
      }
      records.push(payload);
    });
    return { errors, records };
  }

  function requestSave() {
    if (saving || loading || sessionLocked) return;
    if (!selection.classId) {
      setMessage({ type: 'error', text: 'Select a class first.' });
      return;
    }
    if (students.length === 0) {
      setMessage({ type: 'error', text: 'There are no enrolled students to mark.' });
      return;
    }
    if (!academicYearId) {
      setMessage({ type: 'error', text: 'No active academic year. Activate one under Academics first.' });
      return;
    }
    const { errors, records } = buildPending();
    if (Object.keys(errors).length > 0) {
      setRowErrors(errors);
      const firstName = students.find((row) => errors[row.student.id])?.student;
      setMessage({
        type: 'error',
        text: `Complete the reason for ${firstName ? `${firstName.firstName} ${firstName.lastName}` : `${Object.keys(errors).length} student(s)`} before continuing.`,
      });
      return;
    }
    if (records.length === 0) {
      setMessage({ type: 'error', text: 'No attendance changes to save.' });
      return;
    }
    setRowErrors({});
    setMessage(null);
    setPendingRecords(records);
    setConfirmOpen(true);
  }

  async function executeSave() {
    if (submittingRef.current || saving) return;
    const records = pendingRecords;
    if (records.length === 0) return;
    submittingRef.current = true;
    setSaving(true);
    setMessage(null);
    try {
      let targetSessionId = sessionId;
      if (!targetSessionId) {
        const created = await apiFetch('/attendance/sessions', {
          method: 'POST',
          body: JSON.stringify({
            date,
            classId: selection.classId,
            sectionId: selection.sectionId || undefined,
            sessionType: 'DAILY',
            academicYearId,
          }),
        }).catch(async () => {
          const res = await apiFetch(
            `/attendance/sessions?date=${encodeURIComponent(date)}&classId=${encodeURIComponent(
              selection.classId,
            )}${selection.sectionId ? `&sectionId=${encodeURIComponent(selection.sectionId)}` : ''}`,
          );
          return Array.isArray(res) ? res[0] : res;
        });
        targetSessionId = created?.id;
      }
      if (!targetSessionId) throw new Error('Could not open an attendance session for this date.');

      await apiFetch(`/attendance/sessions/${targetSessionId}/bulk-mark`, {
        method: 'POST',
        body: JSON.stringify({ records }),
      });
      setSessionId(targetSessionId);
      setConfirmOpen(false);
      setPendingRecords([]);
      showFeedback('SUCCESS', `Attendance saved for ${records.length} student${records.length === 1 ? '' : 's'}.`);
      setMessage({
        type: 'success',
        text: `Attendance saved for ${records.length} student${records.length === 1 ? '' : 's'}. Verified guardians will be notified according to school notification settings.`,
      });
      await loadStudents();
    } catch (err: any) {
      const text = err?.message || 'Failed to save attendance.';
      setConfirmOpen(false);
      showFeedback('ERROR', text);
      setMessage({ type: 'error', text });
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  }

  const pendingCounts = useMemo(() => {
    const result: Record<StatusKey, number> = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
    pendingRecords.forEach((record) => {
      if (record.status in result) result[record.status as StatusKey] += 1;
    });
    const corrected = pendingRecords.filter((record) => Boolean(recordMeta[record.studentId])).length;
    return { ...result, corrected, fresh: pendingRecords.length - corrected };
  }, [pendingRecords, recordMeta]);

  const existingCount = students.length - openRows.length;

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => router.back()}
            className="mt-1 rounded-xl border border-warm-200 bg-card p-2 text-warm-500 shadow-xs transition hover:bg-ivory-50"
            aria-label="Go back"
          >
            <ChevronLeft size={18} />
          </button>
          <div>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
              Daily Roll Call
            </h1>
            <p className="mt-1 text-xs font-bold uppercase tracking-wide text-warm-500">
              Mark student presence for {date}
            </p>
            {policy && (
              <p className="mt-1 text-[11px] font-semibold text-warm-500">
                Start {policy.startTime} · late after {policy.lateGraceMinutes} min · deadline {policy.deadlineTime}
                {policy.notifyGuardians
                  ? ` · Guardian ${policy.notifySms ? 'SMS' : ''}${policy.notifySms && policy.notifyInApp ? ' + ' : ''}${policy.notifyInApp ? 'in-app' : ''} notifications on`
                  : ' · Guardian notifications off'}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="ml-0.5 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
              Class / Section
            </label>
            <select
              value={`${selection.classId}::${selection.sectionId}`}
              onChange={(event) => {
                const [classId, sectionId] = event.target.value.split('::');
                setSelection({ classId: classId || '', sectionId: sectionId || '', label: '' });
                if (!sessionId) router.replace(`/teacher/attendance?classId=${classId}${sectionId ? `&sectionId=${sectionId}` : ''}`);
              }}
              className="mt-1 h-11 rounded-2xl border border-warm-200 bg-card px-3 text-xs font-bold text-charcoal-900 shadow-xs outline-hidden"
            >
              <option value="::">Select class…</option>
              {queryClassId && !options.some((opt) => opt.classId === queryClassId && opt.sectionId === querySectionId) && (
                <option value={`${queryClassId}::${querySectionId}`}>Assigned class</option>
              )}
              {options.map((option) => (
                <option key={`${option.classId}::${option.sectionId}`} value={`${option.classId}::${option.sectionId}`}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="ml-0.5 text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
              Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="mt-1 h-11 rounded-2xl border border-warm-200 bg-card px-3 text-xs font-bold text-warm-700 shadow-xs outline-hidden"
            />
          </div>
          <Button
            onClick={requestSave}
            disabled={saving || loading || sessionLocked || !selection.classId}
            leftIcon={
              saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />
            }
          >
            {saving ? 'Saving…' : `Save Attendance${changedIds.length || openRows.length ? ` (${changedIds.length + openRows.length})` : ''}`}
          </Button>
        </div>
      </div>

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm font-semibold ${
            message.type === 'success'
              ? 'border-success-200 bg-success-50 text-success-800'
              : 'border-danger-200 bg-danger-50 text-danger-800'
          }`}
        >
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          {message.text}
        </div>
      )}

      {!selection.classId ? (
        <div className="rounded-2xl border border-warm-200 bg-card p-10 text-center shadow-xs">
          <Users className="mx-auto mb-3 text-warm-300" size={44} />
          <h2 className="text-lg font-black text-charcoal-900">Select a class to start roll call</h2>
          <p className="mx-auto mt-1 max-w-md text-xs font-medium text-warm-500">
            Manual attendance works without any fingerprint device. Choose one of your assigned
            classes above, or open{' '}
            <Link href="/teacher/classes" className="font-bold text-forest-700 underline">
              My Classes
            </Link>
            .
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
          {/* Summary bar */}
          <div className="space-y-3 border-b border-warm-100 bg-ivory-50/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 text-sm font-bold text-charcoal-900">
                  <Users size={18} className="text-forest-700" />
                  {students.length} student{students.length === 1 ? '' : 's'}
                </span>
                {sessionId && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-forest-200 bg-forest-50 px-2 py-0.5 text-[10px] font-bold uppercase text-forest-700">
                    <History size={11} /> Existing register
                  </span>
                )}
                {changedIds.length > 0 && (
                  <span className="rounded-full border border-warning-200 bg-warning-50 px-2 py-0.5 text-[10px] font-bold uppercase text-warning-800">
                    {changedIds.length} unsaved change{changedIds.length === 1 ? '' : 's'}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={sessionLocked || saving || loading}
                  onClick={() => markAll('PRESENT')}
                  className="rounded-lg border border-forest-200 bg-forest-50 px-2.5 py-1.5 text-[11px] font-bold text-forest-800 hover:bg-forest-100 disabled:opacity-50"
                >
                  Mark all present
                </button>
                <button
                  type="button"
                  disabled={sessionLocked || saving || loading}
                  onClick={() => markAll('ABSENT')}
                  className="rounded-lg border border-danger-200 bg-danger-50 px-2.5 py-1.5 text-[11px] font-bold text-danger-700 hover:bg-danger-100 disabled:opacity-50"
                >
                  Mark all absent
                </button>
                <button
                  type="button"
                  disabled={sessionLocked || saving || loading || (changedIds.length === 0 && openRows.length === 0)}
                  onClick={resetChanges}
                  className="inline-flex items-center gap-1 rounded-lg border border-warm-200 bg-card px-2.5 py-1.5 text-[11px] font-bold text-warm-600 hover:bg-warm-100 disabled:opacity-50"
                >
                  <RotateCcw size={12} /> Reset changes
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {STATUSES.map((status) => (
                <div
                  key={status.key}
                  className="flex items-center justify-between rounded-xl border border-warm-200 bg-card px-3 py-2"
                >
                  <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-warm-500">
                    {status.icon} {status.label}
                  </span>
                  <span className="text-sm font-black tabular-nums text-charcoal-900">{counts[status.key]}</span>
                </div>
              ))}
            </div>

            {sessionLocked && (
              <div className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-[11px] font-semibold text-danger-800">
                <Lock size={14} className="mt-0.5 shrink-0" />
                This register is locked. Ask an administrator to unlock or correct it.
              </div>
            )}
            {!sessionLocked && (
              <p className="flex items-start gap-1.5 text-[11px] font-medium leading-relaxed text-warm-500">
                <Info size={13} className="mt-0.5 shrink-0" />
                New roll calls start with all students Present and “{DEFAULT_PRESENT_REASON}” selected. Change any student who is absent, late or excused, then pick the reason that applies. Choosing “Other” asks for a short explanation.
              </p>
            )}
          </div>

          {/* Student list */}
          <div className="relative">
            {loading && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-card/70 py-20">
                <Loader2 className="animate-spin text-forest-700" size={30} />
              </div>
            )}

            {!loading && students.length === 0 ? (
              <div className="px-4 py-16 text-center">
                <Users className="mx-auto mb-3 text-warm-300" size={40} />
                <p className="text-sm font-semibold text-charcoal-900">No students enrolled in this class</p>
                <p className="mt-1 text-xs font-medium text-warm-500">
                  Enroll students for the active academic year, then return to mark attendance.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-warm-100">
                {students.map((record) => {
                  const student = record.student;
                  const studentId = student.id;
                  const status = attendance[studentId];
                  const meta = recordMeta[studentId];
                  const changed = Boolean(meta) && original[studentId] !== status;
                  const isNew = !meta;
                  const blockedBiometric = isRowBlocked(studentId);
                  const rowLocked = sessionLocked || blockedBiometric;
                  const showReason = needsReason(studentId);
                  const choice = reasonChoice[studentId] || '';
                  const options = reasonOptions[status || 'PRESENT'];
                  const error = rowErrors[studentId];
                  return (
                    <li
                      key={studentId}
                      className={`p-4 transition-colors ${changed ? 'bg-warning-50/30' : 'bg-card'}`}
                    >
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.25fr)_minmax(0,1.25fr)] lg:items-start">
                        {/* Student identity */}
                        <div className="flex items-start gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warm-100 text-sm font-bold text-warm-600">
                            {student.firstName?.[0]}{student.lastName?.[0]}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-charcoal-900">
                              {student.firstName} {student.lastName}
                            </p>
                            <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-warm-400">
                              {student.studentNumber}
                              {meta?.source
                                ? ` · ${meta.source === 'BIOMETRIC' ? 'Fingerprint' : meta.source === 'SYSTEM' ? 'Automatic' : 'Manual'}`
                                : ' · New'}
                              {meta?.manualOverride ? ' · corrected' : ''}
                            </p>
                            {meta?.checkInTime && (
                              <p className="mt-0.5 text-[10px] font-medium text-warm-500">
                                In {new Date(meta.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                {meta.checkOutTime
                                  ? ` · Out ${new Date(meta.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }`
                                  : ''}
                              </p>
                            )}
                            {changed && (
                              <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-warning-200 bg-warning-50 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-warning-800">
                                <AlertCircle size={10} /> Unsaved correction
                              </p>
                            )}
                            {blockedBiometric && (
                              <p className="mt-1 text-[10px] font-semibold text-warning-700">
                                Fingerprint record cannot be changed by teachers under school policy.
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Status segmented control */}
                        <div>
                          <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Attendance status for ${student.firstName} ${student.lastName}`}>
                            {STATUSES.map((option) => {
                              const active = status === option.key;
                              return (
                                <button
                                  key={option.key}
                                  type="button"
                                  aria-pressed={active}
                                  disabled={rowLocked || saving}
                                  onClick={() => setStatus(studentId, option.key)}
                                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-bold uppercase tracking-wide transition ${
                                    active
                                      ? `${option.color} text-white shadow-xs`
                                      : 'border border-warm-200 bg-ivory-50 text-warm-500 hover:border-warm-300 hover:bg-warm-100'
                                  } disabled:cursor-not-allowed disabled:opacity-50`}
                                >
                                  {option.icon}
                                  {option.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Reason */}
                        <div>
                          {showReason && status ? (
                            <div className="space-y-1.5">
                              <label className="block">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">
                                  Reason {isNew ? 'for ' : 'for correcting to '}
                                  <span className="text-charcoal-900">{STATUSES.find((item) => item.key === status)?.label}</span>
                                  <span className="text-danger-600"> *</span>
                                </span>
                                <select
                                  value={choice}
                                  disabled={rowLocked || saving}
                                  onChange={(event) => {
                                    const nextChoice = event.target.value;
                                    setReasonChoice({ ...reasonChoice, [studentId]: nextChoice });
                                    if (nextChoice !== OTHER_REASON) {
                                      setReasonOther({ ...reasonOther, [studentId]: '' });
                                    }
                                    setRowErrors((prev) => {
                                      if (!prev[studentId]) return prev;
                                      const next = { ...prev };
                                      delete next[studentId];
                                      return next;
                                    });
                                  }}
                                  className={`mt-1 w-full rounded-xl border bg-card px-2.5 py-2 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500 ${
                                    error ? 'border-danger-400' : 'border-warm-200'
                                  }`}
                                >
                                  <option value="">Select reason…</option>
                                  {options.map((option) => (
                                    <option key={option} value={option}>
                                      {option}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              {choice === OTHER_REASON && (
                                <input
                                  type="text"
                                  value={reasonOther[studentId] || ''}
                                  disabled={rowLocked || saving}
                                  maxLength={180}
                                  placeholder="Short explanation (required)"
                                  aria-label={`Explanation for Other reason for ${student.firstName} ${student.lastName}`}
                                  onChange={(event) => {
                                    setReasonOther({ ...reasonOther, [studentId]: event.target.value });
                                    setRowErrors((prev) => {
                                      if (!prev[studentId]) return prev;
                                      const next = { ...prev };
                                      delete next[studentId];
                                      return next;
                                    });
                                  }}
                                  className={`w-full rounded-xl border bg-card px-2.5 py-2 text-xs font-medium text-charcoal-900 outline-hidden focus:border-forest-500 ${
                                    error ? 'border-danger-400' : 'border-warm-200'
                                  }`}
                                />
                              )}
                              {error && (
                                <p role="alert" className="flex items-center gap-1 text-[10px] font-bold text-danger-700">
                                  <AlertCircle size={11} /> {error}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="rounded-xl border border-warm-100 bg-ivory-50/50 px-3 py-2 text-[11px] font-medium text-warm-500">
                              {meta?.correctionReason || meta?.reason ? (
                                <span className="flex items-start gap-1.5">
                                  <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-forest-600" />
                                  <span>
                                    Saved reason: <strong className="text-charcoal-800">{meta.correctionReason || meta.reason}</strong>
                                  </span>
                                </span>
                              ) : meta ? (
                                <span>No reason recorded{meta?.source === 'BIOMETRIC' || meta?.source === 'SYSTEM' ? ' (device record)' : ''}.</span>
                              ) : (
                                <span className="text-warm-400">-</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {existingCount > 0 && !loading && (
            <div className="border-t border-warm-100 bg-ivory-50/40 px-4 py-2.5 text-[10px] font-semibold text-warm-500">
              {existingCount} existing record{existingCount === 1 ? '' : 's'} loaded. Unchanged records are not resubmitted.
            </div>
          )}
        </div>
      )}

      {/* Confirmation modal */}
      <Modal
        isOpen={confirmOpen}
        onClose={() => !saving && setConfirmOpen(false)}
        title="Confirm attendance submission"
        size="md"
        footerActions={
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmOpen(false)}
              className="rounded-xl border border-warm-200 bg-card px-4 py-2 text-xs font-bold text-warm-600 hover:bg-warm-100 disabled:opacity-50"
            >
              Go back
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void executeSave()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white hover:bg-forest-800 disabled:opacity-60"
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={14} />}
              {saving ? 'Saving…' : 'Confirm & save attendance'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs font-medium leading-relaxed text-warm-600">
            You are saving attendance for <strong className="text-charcoal-900">{pendingRecords.length}</strong> student
            {pendingRecords.length === 1 ? '' : 's'} on <strong className="text-charcoal-900">{date}</strong>
            {selection.label ? ` (${selection.label})` : ''}. Verified guardians may receive notifications based on school settings.
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {STATUSES.map((status) => (
              <div key={status.key} className="rounded-xl border border-warm-200 bg-ivory-50/50 p-3">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">{status.label}</p>
                <p className="mt-1 text-xl font-black tabular-nums text-charcoal-900">{pendingCounts[status.key]}</p>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-warm-100 bg-ivory-50/60 px-3 py-2 text-[11px] font-medium text-warm-600">
            {pendingCounts.fresh} new record{pendingCounts.fresh === 1 ? '' : 's'} · {pendingCounts.corrected} correction
            {pendingCounts.corrected === 1 ? '' : 's'} to existing records
          </div>
          <ul className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
            {pendingRecords.map((record) => {
              const student = students.find((row) => row.student.id === record.studentId)?.student;
              return (
                <li
                  key={record.studentId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-warm-100 bg-card px-3 py-2 text-[11px]"
                >
                  <span className="truncate font-bold text-charcoal-900">
                    {student ? `${student.firstName} ${student.lastName}` : record.studentId}
                  </span>
                  <span className="shrink-0 font-bold uppercase tracking-wide text-forest-700">
                    {record.status}
                    {recordMeta[record.studentId] ? ' · corrected' : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </Modal>
    </div>
  );
}

export default function AttendancePage() {
  return (
    <Suspense
      fallback={
        <div className="p-20 text-center font-semibold text-warm-400 animate-pulse">
          Loading workspace...
        </div>
      }
    >
      <AttendanceContent />
    </Suspense>
  );
}
