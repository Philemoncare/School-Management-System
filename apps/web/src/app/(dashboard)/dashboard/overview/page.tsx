import { redirect } from 'next/navigation';

// `/dashboard/overview` duplicated the main dashboard: both read
// `/schools/dashboard/metrics` and rendered the same enrolment, staff and
// activity figures. The main dashboard now carries every one of those metrics
// plus attendance, examinations, performance and finance, so this route is
// kept only as a compatibility redirect. Subscription details that used to
// live in the banner here are available at `/dashboard/billing`.
export default function DashboardOverviewRedirect() {
  redirect('/dashboard');
}
