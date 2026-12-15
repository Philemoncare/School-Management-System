'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertCircle,
  Check,
  Clock,
  History,
  Loader2,
  MinusCircle,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import { showFeedback } from '@/components/layout/global-feedback';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';

const STATUS_OPTIONS = [
  { value: 'PRESENT', label: 'Present' },
  { value: 'ABSENT', label: 'Absent' },
  { value: 'LATE', label: 'Late' },
  { value: 'EXCUSED', label: 'Excused' },
] as const;

function sourceLabel(source?: string | null) {
  if (source === 'BIOMETRIC') return 'Fingerprint';
  if (source === 'SYSTEM') return 'Automatic';
  return 'Manual';
}

export default function AttendanceSheetPage() {
  const { id } = useParams();
  const router = useRouter();
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const isManager = roles.some((role) =>
    ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'].includes(role),
  );

  const [session, setSession] = useState<any>(null);
  const [eligibleStudents, setEligibleStudents] = useState<any[]>([]);
  const [policy, setPolicy] = useState<any>(null);
  const [attendance, setAttendance] = useState<Record<string, string>>({});
  const [original, setOriginal] = useState<Record<string, string>>({});
  const [recordMeta, setRecordMeta] = useState<Record<string, any>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [historyStudentId, setHistoryStudentId] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyData, setHistoryData] = useState<any>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sessionData, students, settings] = await Promise.all([
        apiFetch(`/attendance/sessions/${id}`),
        apiFetch(`/attendance/sessions/${id}/eligible-students`),
        apiFetch('/attendance/settings').catch(() => null),
      ]);
      setSession(sessionData);
      setEligibleStudents(Array.isArray(students) ? students : []);
      setPolicy(settings);

      const initialMap: Record<string, string> = {};
      const metaMap: Record<string, any> = {};
      (sessionData.records || []).forEach((record: any) => {
        initialMap[record.studentId] = record.status;
        metaMap[record.studentId] = record;
      });
      setAttendance(initialMap);
      setOriginal(initialMap);
      setRecordMeta(metaMap);
      setReasons({});
    } catch (err: any) {
      setError(err?.message || 'Could not load this attendance session.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const isLocked =
    session?.status === 'LOCKED' || session?.status === 'CANCELLED';
  const teacherBlockedFromBiometric =
    !isManager && policy && policy.teacherCanCorrectBiometric === false;

  function canEditStudent(studentId: string) {
    if (isLocked) return false;
    const meta = recordMeta[studentId];
    if (meta?.source === 'BIOMETRIC' && teacherBlockedFromBiometric) return false;
    return true;
  }

  const markStatus = (studentId: string, status: string) => {
    if (!canEditStudent(studentId)) return;
    setAttendance((prev) => ({ ...prev, [studentId]: status }));
  };

  const markAll = (status: string) => {
    if (isLocked) return;
    const next: Record<string, string> = {};
    eligibleStudents.forEach((enrollment) => {
      const studentId = enrollment.student.id;
      if (canEditStudent(studentId)) next[studentId] = status;
      else if (attendance[studentId]) next[studentId] = attendance[studentId];
    });
    setAttendance((prev) => ({ ...prev, ...next }));
  };

  const needsReason = (studentId: string) => {
    const status = attendance[studentId];
    if (!status) return false;
    const existing = recordMeta[studentId];
    const changedExisting = Boolean(existing) && original[studentId] !== status;
    const isExcused = status === 'EXCUSED' && original[studentId] !== 'EXCUSED';
    return changedExisting || isExcused;
  };

  const changedCount = useMemo(() => {
    return eligibleStudents.filter((enrollment) => {
      const studentId = enrollment.student.id;
      return attendance[studentId] && attendance[studentId] !== original[studentId];
    }).length;
  }, [eligibleStudents, attendance, original]);

  async function handleSave() {
    const records = Object.entries(attendance)
      .filter(([studentId, status]) => {
        if (!status) return false;
        const existing = recordMeta[studentId];
        return !existing || original[studentId] !== status;
      })
      .map(([studentId, status]) => {
        const existing = recordMeta[studentId];
        const changed = existing && original[studentId] !== status;
        const reason = reasons[studentId]?.trim();
        return {
          studentId,
          status,
          ...(changed || (status === 'EXCUSED' && original[studentId] !== 'EXCUSED')
            ? { correctionReason: reason }
            : {}),
        };
      });

    const missingReason = records.find(
      (record) =>
        record.correctionReason !== undefined && !record.correctionReason,
    );
    if (missingReason) {
      const enrollment = eligibleStudents.find(
        (item) => item.student.id === missingReason.studentId,
      );
      showFeedback(
        'ERROR',
        `Add a reason for correcting ${enrollment?.student?.firstName || 'this student'}'s record${
          missingReason.status === 'EXCUSED' ? ' (excused absences need a reason)' : ''
        }.`,
      );
      return;
    }

    if (records.length === 0) {
      showFeedback('ERROR', 'No attendance changes to save.');
      return;
    }

    const newCount = records.filter((record) => !recordMeta[record.studentId]).length;
    const correctedCount = records.filter(
      (record) =>
        recordMeta[record.studentId] &&
        original[record.studentId] !== record.status,
    ).length;
    if (
      !window.confirm(
        `Save attendance for ${records.length} student${records.length === 1 ? '' : 's'}? ` +
          `${newCount} new, ${correctedCount} correction${correctedCount === 1 ? '' : 's'}.`,
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      await apiFetch(`/attendance/sessions/${id}/bulk-mark`, {
        method: 'POST',
        body: JSON.stringify({ records }),
      });
      showFeedback('SUCCESS', 'Attendance saved.');
      await loadData();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Failed to save attendance.');
    } finally {
      setSaving(false);
    }
  }

  async function openHistory(studentId: string) {
    const meta = recordMeta[studentId];
    if (!meta?.id) return;
    setHistoryStudentId(studentId);
    setHistoryData(null);
    setHistoryLoading(true);
    try {
      const data = await apiFetch(`/attendance/records/${meta.id}/history`);
      setHistoryData(data);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not load record history.');
      setHistoryStudentId(null);
    } finally {
      setHistoryLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 p-10 text-sm font-semibold text-warm-500">
        <Loader2 className="animate-spin text-forest-700" size={20} /> Loading roll call…
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="p-4 sm:p-8">
        <div className="flex items-start gap-3 rounded-2xl border border-danger-200 bg-danger-50 p-4 text-danger-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-bold">{error || 'Attendance session not found.'}</p>
            <button
              type="button"
              onClick={() => router.back()}
              className="mt-2 text-xs font-bold underline"
            >
              Go back
            </button>
          </div>
        </div>
      </div>
    );
  }

  const historyStudent = historyStudentId
    ? eligibleStudents.find((item) => item.student.id === historyStudentId)?.student
    : null;

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-charcoal-900">
            Attendance Sheet: {session.class?.name} {session.section?.name}
          </h1>
          <p className="mt-1 text-sm font-medium text-warm-500">
            {new Date(session.date).toLocaleDateString()} · {session.sessionType}
            {session.subject?.name ? ` · ${session.subject.name}` : ''}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-warm-500">
            {policy && (
              <span className="rounded-full border border-warm-200 bg-ivory-50 px-2.5 py-1">
                Start {policy.startTime} · late after {policy.lateGraceMinutes} min · deadline{' '}
                {policy.deadlineTime}
              </span>
            )}
            {policy && !policy.teacherCanCorrectBiometric && !isManager && (
              <span className="rounded-full border border-warning-200 bg-warning-50 px-2.5 py-1 text-warning-700">
                Teachers cannot correct fingerprint records
              </span>
            )}
            {policy?.requireBiometricClockOut && (
              <span className="rounded-full border border-forest-200 bg-forest-50 px-2.5 py-1 text-forest-700">
                Fingerprint clock-out required
              </span>
            )}
          </div>
          {isLocked && (
            <div className="mt-2 inline-flex items-center text-xs font-bold uppercase text-danger-600">
              <AlertCircle size={14} className="mr-1" /> This session is {session.status.toLowerCase()}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => router.back()}>
            Back
          </Button>
          {!isLocked && (
            <Button
              onClick={handleSave}
              disabled={saving}
              leftIcon={
                saving ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Save size={16} />
                )
              }
            >
              {saving ? 'Saving…' : `Save Attendance${changedCount ? ` (${changedCount} changed)` : ''}`}
            </Button>
          )}
        </div>
      </div>

      {!isLocked && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => markAll('PRESENT')}>
            Mark All Present
          </Button>
          <Button size="sm" variant="outline" onClick={() => markAll('ABSENT')}>
            Mark All Absent
          </Button>
          <span className="self-center text-[11px] font-medium text-warm-500">
            Manual roll call works independently; fingerprint scans reconcile into the same register.
          </span>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-warm-200">
            <thead className="bg-ivory-50">
              <tr>
                {['Student', 'ID', 'Method / Clock', 'Status', 'Correction reason'].map((heading) => (
                  <th
                    key={heading}
                    className="px-4 py-3 text-left text-[10px] font-extrabold uppercase tracking-wider text-warm-500"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-warm-100">
              {eligibleStudents.map((enrollment: any) => {
                const student = enrollment.student;
                const status = attendance[student.id];
                const meta = recordMeta[student.id];
                const source = meta?.source || (status ? 'MANUAL' : '');
                const clockIn = meta?.checkInTime
                  ? new Date(meta.checkInTime).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : null;
                const clockOut = meta?.checkOutTime
                  ? new Date(meta.checkOutTime).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : null;
                const changed = Boolean(meta) && original[student.id] !== status;
                const editable = canEditStudent(student.id);
                const requireReason = needsReason(student.id);

                return (
                  <tr key={student.id} className="hover:bg-ivory-50/70">
                    <td className="px-4 py-3 text-sm font-semibold text-charcoal-900">
                      {student.firstName} {student.lastName}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-warm-500">
                      {student.studentNumber}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {status ? (
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                              source === 'BIOMETRIC'
                                ? 'border-forest-200 bg-forest-50 text-forest-700'
                                : source === 'SYSTEM'
                                  ? 'border-warm-200 bg-warm-100 text-warm-600'
                                  : 'border-sky-200 bg-sky-50 text-sky-700'
                            }`}
                          >
                            {sourceLabel(source)}
                            {meta?.manualOverride ? ' · corrected' : ''}
                          </span>
                          <span className="text-[11px] font-medium text-warm-500">
                            {clockIn ? `In ${clockIn}` : 'No clock-in'}
                            {clockOut ? ` · Out ${clockOut}` : ''}
                          </span>
                          {meta?.correctionReason && (
                            <span className="max-w-[220px] text-[10px] font-medium text-warm-500">
                              Prev. reason: {meta.correctionReason}
                            </span>
                          )}
                          {meta?.id && (
                            <button
                              type="button"
                              onClick={() => openHistory(student.id)}
                              className="inline-flex w-fit items-center gap-1 text-[10px] font-bold text-forest-700 hover:underline"
                            >
                              <History size={11} /> History
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="font-medium text-warm-300">Not marked</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <StatusButton
                          icon={<Check size={14} />}
                          label="Present"
                          active={status === 'PRESENT'}
                          tone="green"
                          disabled={!editable}
                          onClick={() => markStatus(student.id, 'PRESENT')}
                        />
                        <StatusButton
                          icon={<X size={14} />}
                          label="Absent"
                          active={status === 'ABSENT'}
                          tone="red"
                          disabled={!editable}
                          onClick={() => markStatus(student.id, 'ABSENT')}
                        />
                        <StatusButton
                          icon={<Clock size={14} />}
                          label="Late"
                          active={status === 'LATE'}
                          tone="orange"
                          disabled={!editable}
                          onClick={() => markStatus(student.id, 'LATE')}
                        />
                        <StatusButton
                          icon={<MinusCircle size={14} />}
                          label="Excused"
                          active={status === 'EXCUSED'}
                          tone="forest"
                          disabled={!editable}
                          onClick={() => markStatus(student.id, 'EXCUSED')}
                        />
                      </div>
                      {!editable && !isLocked && meta?.source === 'BIOMETRIC' && teacherBlockedFromBiometric && (
                        <p className="mt-1 text-[10px] font-medium text-warning-700">
                          Ask an administrator or principal to correct a fingerprint record.
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {requireReason ? (
                        <input
                          type="text"
                          value={reasons[student.id] || ''}
                          onChange={(event) =>
                            setReasons((prev) => ({
                              ...prev,
                              [student.id]: event.target.value,
                            }))
                          }
                          placeholder={
                            status === 'EXCUSED'
                              ? 'Required: reason for excusal'
                              : 'Required: reason for correction'
                          }
                          className="w-full min-w-[180px] rounded-lg border border-warning-300 bg-warning-50/40 px-2.5 py-1.5 text-xs font-medium outline-none focus:border-forest-500"
                        />
                      ) : (
                        <span className="text-[11px] font-medium text-warm-300">
                          {changed ? 'Select a reason above' : '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {eligibleStudents.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm font-semibold text-warm-500">
                    No eligible students are enrolled in this class and section.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-warm-200 bg-ivory-50/60 px-3 py-2 text-[11px] font-medium text-warm-500">
        <ShieldCheck size={14} className="shrink-0 text-forest-700" />
        Every correction stores who changed the record, when, and why. Fingerprint device events are
        preserved in the audit history and cannot overwrite an authorised correction.
      </div>

      <Modal
        isOpen={Boolean(historyStudentId)}
        onClose={() => setHistoryStudentId(null)}
        title={
          historyStudent
            ? `History · ${historyStudent.firstName} ${historyStudent.lastName}`
            : 'Record history'
        }
        size="lg"
      >
        {historyLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm font-semibold text-warm-500">
            <Loader2 className="animate-spin" size={18} /> Loading history…
          </div>
        ) : (
          <div className="space-y-3">
            {historyData?.record && (
              <div className="rounded-xl border border-warm-200 bg-ivory-50 p-3 text-xs font-medium text-warm-600">
                Current: <strong>{historyData.record.status}</strong> · {sourceLabel(historyData.record.source)}
                {historyData.record.correctionReason
                  ? ` · Reason: ${historyData.record.correctionReason}`
                  : ''}
              </div>
            )}
            {(historyData?.history || []).map((entry: any) => (
              <div key={entry.id} className="rounded-xl border border-warm-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-black text-charcoal-900">{entry.action}</p>
                  <p className="text-[10px] font-semibold text-warm-500">
                    {new Date(entry.createdAt).toLocaleString()}
                  </p>
                </div>
                <p className="mt-1 text-[11px] font-medium text-warm-500">
                  Source {entry.source}
                  {entry.actorRole ? ` · by ${entry.actorRole}` : ''}
                  {entry.reason ? ` · ${entry.reason}` : ''}
                </p>
                {(entry.before || entry.after) && (
                  <div className="mt-2 grid grid-cols-1 gap-2 text-[10px] font-medium text-warm-600 sm:grid-cols-2">
                    <pre className="overflow-x-auto rounded-lg bg-ivory-50 p-2">
                      {entry.before ? JSON.stringify(entry.before, null, 2) : '—'}
                    </pre>
                    <pre className="overflow-x-auto rounded-lg bg-ivory-50 p-2">
                      {entry.after ? JSON.stringify(entry.after, null, 2) : '—'}
                    </pre>
                  </div>
                )}
              </div>
            ))}
            {historyData && (historyData.history || []).length === 0 && (
              <p className="py-6 text-center text-xs font-semibold text-warm-500">
                No history entries were recorded for this record.
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function StatusButton({
  icon,
  label,
  active,
  tone,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  tone: 'green' | 'red' | 'orange' | 'forest';
  onClick: () => void;
  disabled?: boolean;
}) {
  const styles: Record<string, string> = {
    green: active
      ? 'bg-success-600 text-white border-success-600'
      : 'bg-card text-success-700 border-success-200 hover:bg-success-50',
    red: active
      ? 'bg-danger-600 text-white border-danger-600'
      : 'bg-card text-danger-700 border-danger-200 hover:bg-danger-50',
    orange: active
      ? 'bg-terracotta-600 text-white border-terracotta-600'
      : 'bg-card text-terracotta-600 border-terracotta-200 hover:bg-terracotta-50',
    forest: active
      ? 'bg-forest-700 text-white border-forest-700'
      : 'bg-card text-forest-700 border-forest-200 hover:bg-forest-50',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-all ${
        styles[tone]
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
      title={label}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
