'use client';

import AttendanceNotificationsCenter from '@/components/attendance/attendance-notifications-center';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { useMemo } from 'react';

export default function AttendanceNotificationsPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [user, activeSchoolId]);
  const canRetry = roles.some((role) => ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'].includes(role));
  return (
    <AttendanceNotificationsCenter
      canRetry={canRetry}
      settingsHref="/settings/attendance"
      reportsHref="/dashboard/attendance/reports"
    />
  );
}
