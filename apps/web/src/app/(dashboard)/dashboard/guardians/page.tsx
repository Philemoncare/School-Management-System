'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, PencilLine, Phone, Plus, RefreshCw, UserCircle, Users } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FilterBar } from '@/components/ui/filter-bar';
import { SkeletonTable } from '@/components/ui/loading-state';
import { Pagination } from '@/components/ui/pagination';
import { SearchField } from '@/components/ui/search-field';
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

interface GuardianRow {
  id: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  _count?: { students?: number };
}

interface GuardianMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const DEFAULT_META: GuardianMeta = { total: 0, page: 1, limit: 20, totalPages: 1 };

export default function GuardiansPage() {
  const router = useRouter();
  const { user, activeSchoolId } = useAuth();
  const roles = React.useMemo(
    () => collectUserRoles(user, activeSchoolId),
    [user, activeSchoolId],
  );
  const canManage = roles.some((role) =>
    ['SCHOOL_ADMIN', 'PRINCIPAL', 'RECEPTIONIST'].includes(role),
  );

  const [items, setItems] = useState<GuardianRow[]>([]);
  const [meta, setMeta] = useState<GuardianMeta>(DEFAULT_META);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Debounce so a typed word does not fire one request per keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadGuardians = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
      });
      if (search) params.set('search', search);
      const result = await apiFetch(`/guardians?${params.toString()}`);
      setItems(Array.isArray(result?.items) ? (result.items as GuardianRow[]) : []);
      setMeta({ ...DEFAULT_META, ...(result?.meta ?? {}), page, limit: pageSize });
    } catch (err) {
      setItems([]);
      setMeta(DEFAULT_META);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search]);

  useEffect(() => {
    loadGuardians();
  }, [loadGuardians]);

  const activeFilters = search.trim() ? 1 : 0;

  return (
    <div className="mx-auto w-full max-w-content space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        badge="Students & families"
        title="Parents & guardians"
        description="Guardians linked to students in this school. They receive attendance alerts and can be given parent portal access."
        actions={
          <>
            <Button
              variant="outline"
              onClick={loadGuardians}
              isLoading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {canManage && (
              <Button
                onClick={() => router.push('/dashboard/guardians/new')}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                Add guardian
              </Button>
            )}
          </>
        }
      />

      <FilterBar
        activeCount={activeFilters}
        onReset={() => {
          setSearchInput('');
          setSearch('');
          setPage(1);
        }}
      >
        <SearchField
          value={searchInput}
          onValueChange={setSearchInput}
          placeholder="Search by name, email or phone"
          aria-label="Search guardians"
          containerClassName="sm:w-80"
        />
      </FilterBar>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <SkeletonTable rows={6} />
          ) : error ? (
            <ErrorState
              title="Could not load guardians"
              description={error}
              action={
                <Button variant="outline" onClick={loadGuardians}>
                  Try again
                </Button>
              }
            />
          ) : (
            <TableContainer className="rounded-none border-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Guardian</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Students</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.length === 0 ? (
                    <TableEmptyRow colSpan={5}>
                      {search ? (
                        <EmptyState
                          icon={<Users className="h-6 w-6" />}
                          title="No guardians match this search"
                          description={`Nothing matched "${search}". Try another name, email address or phone number.`}
                          actionButton={
                            <Button
                              variant="outline"
                              onClick={() => {
                                setSearchInput('');
                                setSearch('');
                                setPage(1);
                              }}
                            >
                              Clear search
                            </Button>
                          }
                        />
                      ) : (
                        <EmptyState
                          icon={<UserCircle className="h-6 w-6" />}
                          title="No guardians linked yet"
                          description="A guardian appears here once they are linked to a student in this school. Add a guardian and link them to a student to get started."
                          actionButton={
                            canManage ? (
                              <Button
                                onClick={() => router.push('/dashboard/guardians/new')}
                                leftIcon={<Plus className="h-4 w-4" />}
                              >
                                Add guardian
                              </Button>
                            ) : undefined
                          }
                        />
                      )}
                    </TableEmptyRow>
                  ) : (
                    items.map((guardian) => (
                      <TableRow key={guardian.id}>
                        <TableCell className="font-medium text-foreground">
                          {guardian.firstName} {guardian.lastName}
                        </TableCell>
                        <TableCell>
                          {guardian.email ? (
                            <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                              <Mail className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                              {guardian.email}
                            </span>
                          ) : (
                            <span className="text-sm text-muted-foreground">No email</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {guardian.phone ? (
                            <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                              <Phone className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                              {guardian.phone}
                            </span>
                          ) : (
                            <span className="text-sm text-muted-foreground">No phone</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                            <Users className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            {guardian._count?.students ?? 0}
                          </span>
                        </TableCell>
                        <TableCell align="right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => router.push(`/dashboard/guardians/${guardian.id}`)}
                            >
                              View
                            </Button>
                            {canManage && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  router.push(`/dashboard/guardians/${guardian.id}?edit=1`)
                                }
                                leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                              >
                                Edit
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {!loading && !error && meta.total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={meta.total}
          isLoading={loading}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          pageSizeOptions={[10, 20, 50]}
        />
      )}
    </div>
  );
}
