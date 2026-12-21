/**
 * Shared attendance summation rules.
 *
 * The same rules power admin reports and the student/guardian portals so a
 * portal summary can never disagree with the school report:
 * - Multiple registers for the same student on the same day are collapsed into
 *   one effective student-day record.
 * - EXCUSED, AUTHORIZED_ABSENCE and ABSENT never count as present.
 * - Unrecorded days are not part of the recorded-attendance denominator and are
 *   never counted as present.
 * - Attendance rate = (PRESENT + LATE + LEFT_EARLY) / recorded student-days.
 */

export const ATTENDANCE_STATUS_SCORE: Record<string, number> = {
  PRESENT: 6,
  LATE: 5,
  LEFT_EARLY: 4,
  EXCUSED: 3,
  AUTHORIZED_ABSENCE: 2,
  ABSENT: 1,
};

export function collapseDailyAttendance(records: any[]) {
  const rank = (record: any) =>
    (String(record.source) === 'SYSTEM' ? 0 : 100) +
    (ATTENDANCE_STATUS_SCORE[String(record.status)] ?? 0);
  const selected = new Map<string, any>();
  const dayKeyFor = (record: any) => {
    if (typeof record.__dayKey === 'string') return record.__dayKey;
    const date = new Date(record.session?.date ?? record.date);
    return Number.isNaN(date.getTime())
      ? String(record.session?.date ?? record.date).slice(0, 10)
      : date.toISOString().slice(0, 10);
  };

  for (const record of records) {
    const studentKey = record.studentId || record.student?.id || `record:${record.id}`;
    const key = `${studentKey}::${dayKeyFor(record)}`;
    const current = selected.get(key);
    if (!current || rank(record) > rank(current)) {
      selected.set(key, record);
    }
  }

  const effective = Array.from(selected.values());
  const effectiveIds = new Set(effective.map((record) => record.id));
  const superseded = records.filter((record) => !effectiveIds.has(record.id));
  const days = new Set(effective.map((record) => dayKeyFor(record)));
  const students = new Set(
    effective.map((record) => record.studentId || record.student?.id).filter(Boolean),
  );

  return {
    effective,
    dataQuality: {
      rawRecordCount: records.length,
      effectiveRecordCount: effective.length,
      supersededRecordCount: superseded.length,
      supersededSystemRecords: superseded.filter((record) => String(record.source) === 'SYSTEM')
        .length,
      daysCovered: days.size,
      uniqueStudents: students.size,
    },
  };
}

function percentage(count: number, total: number) {
  return total ? Number(((count / total) * 100).toFixed(1)) : 0;
}

export function summarizeAttendanceRecords(records: any[]) {
  const { effective, dataQuality } = collapseDailyAttendance(records);
  const summary = {
    totalRecords: effective.length,
    rawRecords: records.length,
    present: 0,
    absent: 0,
    late: 0,
    excused: 0,
    leftEarly: 0,
    authorizedAbsence: 0,
    other: 0,
  };

  for (const record of effective) {
    const status = String(record.status);
    if (status === 'PRESENT') summary.present += 1;
    else if (status === 'ABSENT') summary.absent += 1;
    else if (status === 'LATE') summary.late += 1;
    else if (status === 'EXCUSED') summary.excused += 1;
    else if (status === 'LEFT_EARLY') summary.leftEarly += 1;
    else if (status === 'AUTHORIZED_ABSENCE') summary.authorizedAbsence += 1;
    else summary.other += 1;
  }

  const total = summary.totalRecords;
  const countedAsAttended = summary.present + summary.late + summary.leftEarly;
  return {
    ...summary,
    countedAsAttended,
    attendanceRate: percentage(countedAsAttended, total),
    absenceRate: percentage(summary.absent + summary.authorizedAbsence + summary.other, total),
    rates: {
      present: percentage(summary.present, total),
      absent: percentage(summary.absent, total),
      late: percentage(summary.late, total),
      excused: percentage(summary.excused, total),
      leftEarly: percentage(summary.leftEarly, total),
      authorizedAbsence: percentage(summary.authorizedAbsence, total),
    },
    denominator: 'recorded_student_days',
    rateRule: 'present_plus_late_plus_left_early_over_recorded_student_days',
    dataQuality,
  };
}
