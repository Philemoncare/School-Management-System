/**
 * Extra responsibilities a school can hand to a teacher's account. These are
 * stored as plain strings on `teacher_duties.duty` so a school can add duties
 * without a migration; the list below is the authoritative set the API and the
 * web workspace understand.
 */
export const TEACHER_DUTY_KEYS = [
  'CLASS_TEACHER',
  'ATTENDANCE_OFFICER',
  'EXAMS_OFFICER',
  'RESULTS_OFFICER',
  'DISCIPLINE_OFFICER',
  'LIBRARY_OFFICER',
  'ACTIVITIES_COORDINATOR',
  'REPORTS_OFFICER',
] as const;

export type TeacherDutyKey = (typeof TEACHER_DUTY_KEYS)[number];

export interface TeacherDutyDefinition {
  key: TeacherDutyKey;
  label: string;
  description: string;
  /** Teacher workspace page the duty unlocks. */
  href: string;
}

export const TEACHER_DUTY_DEFINITIONS: TeacherDutyDefinition[] = [
  {
    key: 'CLASS_TEACHER',
    label: 'Class teacher',
    description: 'Owns a class register, follows up absentees and signs off daily records.',
    href: '/teacher/attendance',
  },
  {
    key: 'ATTENDANCE_OFFICER',
    label: 'Attendance officer',
    description: 'Marks daily attendance and keeps the register complete for the school.',
    href: '/teacher/attendance',
  },
  {
    key: 'EXAMS_OFFICER',
    label: 'Exams officer',
    description: 'Creates assessments and keeps exam records ready for approval.',
    href: '/teacher/assessments',
  },
  {
    key: 'RESULTS_OFFICER',
    label: 'Results officer',
    description: 'Enters and reviews scores, then prepares results for publishing.',
    href: '/teacher/assessments',
  },
  {
    key: 'DISCIPLINE_OFFICER',
    label: 'Discipline officer',
    description: 'Logs behaviour incidents and follows up with class teachers.',
    href: '/teacher/tasks',
  },
  {
    key: 'LIBRARY_OFFICER',
    label: 'Library officer',
    description: 'Tracks issued books, returns and library notices.',
    href: '/teacher/resources',
  },
  {
    key: 'ACTIVITIES_COORDINATOR',
    label: 'Activities coordinator',
    description: 'Runs clubs, events and co-curricular schedules.',
    href: '/teacher/tasks',
  },
  {
    key: 'REPORTS_OFFICER',
    label: 'Reports officer',
    description: 'Prepares class and term reports for the school leadership.',
    href: '/teacher/reports',
  },
];

export const TEACHER_DUTY_LABELS: Record<string, string> = TEACHER_DUTY_DEFINITIONS.reduce(
  (acc, duty) => ({ ...acc, [duty.key]: duty.label }),
  {} as Record<string, string>,
);

export function isTeacherDutyKey(value: string): value is TeacherDutyKey {
  return (TEACHER_DUTY_KEYS as readonly string[]).includes(value);
}
