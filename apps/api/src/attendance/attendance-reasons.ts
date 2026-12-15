export const ATTENDANCE_REASON_OPTIONS = {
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
  EXCUSED: [
    'Medical reasons',
    'Official school activity',
    'Approved personal reason',
    'Other',
  ],
} as const;

export type AttendanceReasonStatus = keyof typeof ATTENDANCE_REASON_OPTIONS;

export const DEFAULT_ATTENDANCE_REASONS: Record<AttendanceReasonStatus, string> = {
  PRESENT: 'Regular attendance',
  ABSENT: '',
  LATE: '',
  EXCUSED: '',
};

export const OTHER_REASON = 'Other';
