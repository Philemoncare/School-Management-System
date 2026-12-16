'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Plus, RefreshCw, UserCircle } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { FilterBar } from '@/components/ui/filter-bar';
import { SearchField } from '@/components/ui/search-field';
import { Pagination } from '@/components/ui/pagination';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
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

interface DirectoryMember {
  id: string;
  type: 'STAFF' | 'TEACHER';
  firstName: string;
  middleName?: string | null;
  lastName: string;
  employeeId?: string | null;
  designation?: string | null;
  specialization?: string | null;
  status: string;
  email?: string | null;
  phone?: string | null;
  department?: { id: string; name: string } | null;
  position?: { id: string; name: string } | null;
  user?: { email?: string | null; isActive?: boolean } | null;
}

interface Department {
  id: string;
  name: string;
}

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PROBATION', label: 'On probation' },
  { value: 'ON_LEAVE', label: 'On leave' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'RESIGNED', label: 'Resigned' },
  { value: 'RETIRED', label: 'Retired' },
  { value: 'TERMINATED', label: 'Terminated' },
];

const EMPLOYEE_STATUS_VARIANTS: Record<string, 'success' | 'warning' | 'error' | 'info' | 'neutral'> =
  {
    ACTIVE: 'success',
    PROBATION: 'warning',
    ON_LEAVE: 'info',
    SUSPENDED: 'error',
    TERMINATED: 'error',
    RESIGNED: 'neutral',
    RETIRED: 'neutral',
    INACTIVE: 'neutral',
  };

export default function StaffDirectoryPage() {
  const [members, setMembers] = useState<DirectoryMember[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timeout);
  }, [search]);

  // Honour a deep-linked employee type filter (e.g. /dashboard/hr/staff?type=TEACHER).
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('type');
    if (requested === 'TEACHER' || requested === 'STAFF') setType(requested);
  }, []);

  useEffect(() => {
    apiFetch('/hr/departments')
      .then((data) => setDepartments(Array.isArray(data) ? (data as Department[]) : []))
      .catch(() => setDepartments([]));
  }, []);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (status) params.set('status', status);
      if (type) params.set('type', type);
      if (departmentId) params.set('departmentId', departmentId);
      const query = params.toString();
      const data = await apiFetch(`/hr/staff${query ? `?${query}` : ''}`);
      setMembers(Array.isArray(data) ? (data as DirectoryMember[]) : []);
    } catch (err) {
      setMembers([]);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, status, type, departmentId]);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, status, type, departmentId]);

  const paged = useMemo(
    () => members.slice((page - 1) * pageSize, page * pageSize),
    [members, page, pageSize],
  );

  const activeFilters =
    (debouncedSearch ? 1 : 0) + (status ? 1 : 0) + (type ? 1 : 0) + (departmentId ? 1 : 0);

  function resetFilters() {
    setSearch('');
    setDebouncedSearch('');
    setStatus('');
    setType('');
    setDepartmentId('');
  }

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Human resources"
        title="Staff directory"
        description="Every teaching and non-teaching employee record for this school, with department, position and portal access."
        actions={
          <>
            <Button
              variant="outline"
              onClick={loadStaff}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Link href="/dashboard/hr/staff/new">
              <Button leftIcon={<Plus className="h-4 w-4" />}>Register employee</Button>
            </Link>
          </>
        }
      />

      <FilterBar activeCount={activeFilters} onReset={resetFilters}>
        <SearchField
          value={search}
          onValueChange={setSearch}
          placeholder="Name, employee ID, email or phone"
          aria-label="Search staff"
          containerClassName="sm:w-72"
        />
        <Select
          label="Employee type"
          value={type}
          onChange={(event) => setType(event.target.value)}
          options={[
            { value: '', label: 'All types' },
            { value: 'TEACHER', label: 'Teachers' },
            { value: 'STAFF', label: 'Non-teaching staff' },
          ]}
          className="sm:w-48"
        />
        <Select
          label="Department"
          value={departmentId}
          onChange={(event) => setDepartmentId(event.target.value)}
          searchable={departments.length > 10}
          options={[
            { value: '', label: 'All departments' },
            ...departments.map((department) => ({
              value: department.id,
              label: department.name,
            })),
          ]}
          className="sm:w-56"
        />
        <Select
          label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          options={STATUS_OPTIONS}
          className="sm:w-48"
        />
      </FilterBar>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={8} />
          ) : error ? (
            <ErrorState
              title="Could not load the staff directory"
              description={error}
              action={
                <Button variant="outline" onClick={loadStaff}>
                  Try again
                </Button>
              }
            />
          ) : (
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Department &amp; position</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Portal access</TableHead>
                    <TableHead align="right">Profile</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.length === 0 ? (
                    <TableEmptyRow colSpan={6}>
                      {activeFilters > 0 ? (
                        <EmptyState
                          title="No staff match your filters"
                          description="Clear the search or filters to see the full directory."
                          actionButton={
                            <Button variant="outline" onClick={resetFilters}>
                              Clear filters
                            </Button>
                          }
                        />
                      ) : (
                        <EmptyState
                          icon={<UserCircle className="h-6 w-6" />}
                          title="No workforce records yet"
                          description="Register the first employee to start building the staff directory."
                          actionButton={
                            <Link href="/dashboard/hr/staff/new">
                              <Button leftIcon={<Plus className="h-4 w-4" />}>
                                Register employee
                              </Button>
                            </Link>
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    paged.map((member) => {
                      const email = member.user?.email || member.email || null;
                      const role = member.position?.name || member.designation || member.specialization;
                      return (
                        <TableRow key={`${member.type}-${member.id}`}>
                          <TableCell>
                            <p className="font-medium text-foreground">
                              {member.firstName} {member.lastName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {member.employeeId || 'No employee ID'}
                              {email ? ` · ${email}` : ''}
                            </p>
                          </TableCell>
                          <TableCell>
                            <p className="text-sm text-foreground">{role || 'Unassigned'}</p>
                            <p className="text-xs text-muted-foreground">
                              {member.department?.name || 'No department'}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge variant={member.type === 'TEACHER' ? 'info' : 'neutral'}>
                              {member.type === 'TEACHER' ? 'Teacher' : 'Staff'}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={EMPLOYEE_STATUS_VARIANTS[member.status] ?? 'neutral'}>
                              {humanizeStatus(member.status)}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {member.user ? (
                              <StatusBadge
                                status={member.user.isActive === false ? 'SUSPENDED' : 'ACTIVE'}
                                label={member.user.isActive === false ? 'Suspended' : 'Active'}
                              />
                            ) : (
                              <StatusBadge status="DRAFT" label="No account" />
                            )}
                          </TableCell>
                          <TableCell align="right">
                            <Link
                              href={`/dashboard/hr/staff/${member.id}?type=${member.type}`}
                              aria-label={`Open ${member.firstName} ${member.lastName}`}
                            >
                              <Button variant="ghost" size="sm" rightIcon={<ChevronRight className="h-4 w-4" />}>
                                Open
                              </Button>
                            </Link>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {!loading && !error && members.length > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={members.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}
