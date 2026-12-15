'use client';

import AttendanceNotificationsCenter from '@/components/attendance/attendance-notifications-center';

export default function TeacherAttendanceNotificationsPage() {
  return <AttendanceNotificationsCenter canRetry={false} reportsHref="/teacher/reports" />;
}
