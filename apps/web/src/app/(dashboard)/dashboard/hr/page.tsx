'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Building2,
  Calendar,
  ChevronRight,
  Clock,
  FileText,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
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

interface DashboardMetrics {
  totalEmployees?: number;
  activeTeachers?: number;
  activeStaff?: number;
  employeesOnLeave?: number;
  pendingLeaveRequests?: number;
  absentToday?: number;
  expiringCertifications?: number;
  pendingDocuments?: number;
}

interface DepartmentSummary {
  name: string;
  count: number;
}

interface LeaveSummary {
  id: string;
  employeeName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  totalDays: number;
}

interface DashboardResponse {
  metrics?: DashboardMetrics;
  departments?: DepartmentSummary[];
  recentLeaveRequests?: LeaveSummary[];
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function HRDashboardPage() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = (await apiFetch('/hr/dashboard')) as DashboardResponse;
      setData(response ?? null);
    } catch (err) {
      setData(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const metrics = data?.metrics ?? {};
  const departments = Array.isArray(data?.departments) ? data!.departments! : [];
  const recentLeaveRequests = Array.isArray(data?.recentLeaveRequests)
    ? data!.recentLeaveRequests!
    : [];
  const expiringCertifications = metrics.expiringCertifications ?? 0;
  const pendingDocuments = metrics.pendingDocuments ?? 0;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Human resources"
        title="Workforce overview"
        description="Headcount, leave and attendance signals for the teaching and administrative staff of this school."
        actions={
          <>
            <Button
              variant="outline"
              onClick={loadDashboard}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Link href="/dashboard/hr/staff/new">
              <Button leftIcon={<UserPlus className="h-4 w-4" />}>Register employee</Button>
            </Link>
          </>
        }
      />

      {loading ? (
        <Card>
          <CardContent className="p-0">
            <SkeletonTable rows={6} />
          </CardContent>
        </Card>
      ) : error || !data ? (
        <Card>
          <CardContent className="p-0">
            <ErrorState
              title="Could not load the HR dashboard"
              description={error || 'Workforce data is unavailable.'}
              action={
                <Button variant="outline" onClick={loadDashboard}>
                  Try again
                </Button>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              title="Total headcount"
              value={metrics.totalEmployees ?? 0}
              description={`${metrics.activeTeachers ?? 0} teachers · ${metrics.activeStaff ?? 0} staff`}
              icon={<Users className="h-5 w-5" />}
              href="/dashboard/hr/staff"
            />
            <MetricCard
              title="On leave today"
              value={metrics.employeesOnLeave ?? 0}
              description="Approved leave covering today"
              icon={<Calendar className="h-5 w-5" />}
              href="/dashboard/hr/leave"
            />
            <MetricCard
              title="Marked absent today"
              value={metrics.absentToday ?? 0}
              description="Attendance records with an absent status"
              icon={<Clock className="h-5 w-5" />}
              href="/dashboard/hr/attendance"
            />
            <MetricCard
              title="Pending leave requests"
              value={metrics.pendingLeaveRequests ?? 0}
              description="Awaiting HR approval"
              icon={<FileText className="h-5 w-5" />}
              href="/dashboard/hr/leave"
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle>Departmental distribution</CardTitle>
                  <CardDescription>
                    Active teachers and staff assigned to each department.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  <TableContainer className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Department</TableHead>
                          <TableHead align="right">Employees</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {departments.length === 0 ? (
                          <TableEmptyRow colSpan={2}>
                            <EmptyState
                              icon={<Building2 className="h-6 w-6" />}
                              title="No departments configured"
                              description="Create departments to group teachers, staff and subjects."
                              actionButton={
                                <Link href="/dashboard/hr/departments">
                                  <Button variant="outline">Manage departments</Button>
                                </Link>
                              }
                            />
                          </TableEmptyRow>
                        ) : (
                          departments.map((department) => (
                            <TableRow key={department.name}>
                              <TableCell className="font-medium text-foreground">
                                {department.name}
                              </TableCell>
                              <TableCell align="right" className="text-foreground">
                                {department.count}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Leave requests awaiting review</CardTitle>
                  <CardDescription>The five most recent pending applications.</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  <TableContainer className="rounded-none border-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Employee</TableHead>
                          <TableHead>Leave</TableHead>
                          <TableHead align="right">Days</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {recentLeaveRequests.length === 0 ? (
                          <TableEmptyRow colSpan={3}>
                            <EmptyState
                              title="All leave requests are clear"
                              description="No leave application is currently awaiting HR review."
                            />
                          </TableEmptyRow>
                        ) : (
                          recentLeaveRequests.map((request) => (
                            <TableRow key={request.id}>
                              <TableCell className="font-medium text-foreground">
                                {request.employeeName}
                              </TableCell>
                              <TableCell>
                                <p className="text-sm text-foreground">{request.leaveType}</p>
                                <p className="text-xs text-muted-foreground">
                                  {formatDate(request.startDate)} – {formatDate(request.endDate)}
                                </p>
                              </TableCell>
                              <TableCell align="right" className="text-foreground">
                                {request.totalDays}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  <div className="border-t border-border p-4">
                    <Link href="/dashboard/hr/leave">
                      <Button variant="outline" size="sm" rightIcon={<ArrowUpRight className="h-4 w-4" />}>
                        Review leave requests
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Workforce shortcuts</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <ShortcutLink label="Staff directory" href="/dashboard/hr/staff" />
                  <ShortcutLink label="Leave management" href="/dashboard/hr/leave" />
                  <ShortcutLink label="Staff attendance" href="/dashboard/hr/attendance" />
                  <ShortcutLink label="Departments" href="/dashboard/hr/departments" />
                  <ShortcutLink label="Positions" href="/dashboard/hr/positions" />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Compliance &amp; documentation</CardTitle>
                  <CardDescription>Certification and document checks across all employees.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {expiringCertifications > 0 || pendingDocuments > 0 ? (
                    <Alert type="warning" title="Action required">
                      {expiringCertifications} certification
                      {expiringCertifications === 1 ? '' : 's'} expire within 30 days and{' '}
                      {pendingDocuments} document{pendingDocuments === 1 ? '' : 's'} await
                      verification. Open each employee profile to review them.
                    </Alert>
                  ) : (
                    <Alert type="success" title="Nothing outstanding">
                      All staff certifications and employment documents are verified and current.
                    </Alert>
                  )}
                  <Link href="/dashboard/hr/staff">
                    <Button variant="outline" fullWidth leftIcon={<ShieldAlert className="h-4 w-4" />}>
                      Open staff directory
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function MetricCard({
  title,
  value,
  description,
  icon,
  href,
}: {
  title: string;
  value: number;
  description: string;
  icon: React.ReactNode;
  href: string;
}) {
  return (
    <Link href={href} className="block">
      <Card hoverable className="h-full">
        <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
          <span className="flex h-10 w-10 items-center justify-center rounded-surface bg-muted text-muted-foreground">
            {icon}
          </span>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {title}
            </p>
            <p className="mt-1 text-3xl font-semibold text-foreground">{value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

function ShortcutLink({ label, href }: { label: string; href: string }) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between rounded-control border border-border px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
    >
      <span>{label}</span>
      <ChevronRight className="h-4 w-4 text-muted-foreground" />
    </Link>
  );
}
