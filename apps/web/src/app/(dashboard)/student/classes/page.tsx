'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingSpinner } from '@/components/ui/loading-state';
import {
  ArrowRight,
  BookMarked,
  Calendar,
  GraduationCap,
  Mail,
  Phone,
  RefreshCw,
  User,
} from 'lucide-react';

interface NamedRecord {
  name?: string | null;
  code?: string | null;
}

interface EnrollmentRecord {
  id?: string;
  status?: string | null;
  class?: (NamedRecord & { level?: number | null; description?: string | null }) | null;
  section?: (NamedRecord & { capacity?: number | null }) | null;
  academicYear?: (NamedRecord & { startDate?: string | null; endDate?: string | null }) | null;
  term?: (NamedRecord & { startDate?: string | null; endDate?: string | null }) | null;
}

interface ClassTeacher {
  id?: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  photoUrl?: string | null;
  specialization?: string | null;
  designation?: string | null;
}

interface StudentProfile {
  enrollments?: EnrollmentRecord[] | null;
  classTeacher?: ClassTeacher | null;
}

const DESIGNATION_LABELS: Record<string, string> = {
  SUBJECT_TEACHER: 'Subject teacher',
  CLASS_TEACHER: 'Class teacher',
  FORM_MASTER: 'Form master',
  FORM_MISTRESS: 'Form mistress',
  HEAD_OF_DEPARTMENT: 'Head of department',
};

const NOT_PROVIDED = 'Not provided';

function designationLabel(designation?: string | null) {
  if (!designation) return 'Class teacher';
  return DESIGNATION_LABELS[designation] ?? humanizeStatus(designation);
}

function valueOrFallback(value?: string | null) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || NOT_PROVIDED;
}

function formatDate(value?: string | null) {
  if (!value) return NOT_PROVIDED;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return NOT_PROVIDED;
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

function dateRange(start?: string | null, end?: string | null) {
  const from = formatDate(start);
  const to = formatDate(end);
  if (from === NOT_PROVIDED && to === NOT_PROVIDED) return NOT_PROVIDED;
  return `${from} – ${to}`;
}

export default function StudentClasses() {
  const { activeSchoolId } = useAuth();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!activeSchoolId) {
      setProfile(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/student/profile');
      setProfile(data ?? null);
    } catch (err) {
      setProfile(null);
      setError(ApiError.getStandardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const enrollment = profile?.enrollments?.[0] ?? null;
  const classTeacher = profile?.classTeacher ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        badge="Learning"
        title="My class"
        description="Your current class placement, the academic year and term it belongs to, and your class teacher."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            isLoading={loading}
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
        }
      />

      {loading ? (
        <Card className="p-4 sm:p-6">
          <LoadingSpinner label="Loading your class placement…" />
        </Card>
      ) : error ? (
        <Card className="p-4 sm:p-6">
          <ErrorState
            title="Class placement could not be loaded"
            description={error}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : !enrollment ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            icon={<BookMarked className="h-6 w-6" />}
            title="No active class placement"
            description="You are not enrolled in a class for the current academic year yet. Your school office can confirm your placement."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card className="p-4 sm:p-6 lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-surface bg-muted text-muted-foreground">
                  <GraduationCap className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-foreground">
                    {valueOrFallback(enrollment.class?.name)}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Section: {valueOrFallback(enrollment.section?.name)}
                  </p>
                </div>
              </div>
              {enrollment.status && <StatusBadge status={enrollment.status} />}
            </div>

            <dl className="divide-y divide-border">
              <DetailRow label="Class code" value={valueOrFallback(enrollment.class?.code)} />
              <DetailRow label="Section code" value={valueOrFallback(enrollment.section?.code)} />
              <DetailRow
                label="Section capacity"
                value={
                  enrollment.section?.capacity !== null && enrollment.section?.capacity !== undefined
                    ? String(enrollment.section.capacity)
                    : NOT_PROVIDED
                }
              />
              <DetailRow label="Academic year" value={valueOrFallback(enrollment.academicYear?.name)} />
              <DetailRow
                label="Academic year dates"
                value={dateRange(enrollment.academicYear?.startDate, enrollment.academicYear?.endDate)}
              />
              <DetailRow label="Term" value={valueOrFallback(enrollment.term?.name)} />
              <DetailRow
                label="Term dates"
                value={dateRange(enrollment.term?.startDate, enrollment.term?.endDate)}
              />
            </dl>

            {enrollment.class?.description && (
              <p className="mt-4 border-t border-border pt-4 text-sm leading-relaxed text-muted-foreground">
                {enrollment.class.description}
              </p>
            )}
          </Card>

          <div className="space-y-4">
            <Card className="p-4 sm:p-5">
              <h2 className="text-base font-semibold text-foreground">Class teacher</h2>
              {classTeacher ? (
                <div className="mt-3 space-y-3">
                  <div className="flex items-center gap-3">
                    {classTeacher.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={classTeacher.photoUrl}
                        alt=""
                        className="h-10 w-10 shrink-0 rounded-full border border-border object-cover"
                      />
                    ) : (
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                        <User className="h-4 w-4" aria-hidden="true" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{valueOrFallback(classTeacher.name)}</p>
                      <Badge variant="secondary" className="mt-1">
                        {designationLabel(classTeacher.designation)}
                      </Badge>
                    </div>
                  </div>
                  {classTeacher.specialization && (
                    <p className="text-sm text-muted-foreground">{classTeacher.specialization}</p>
                  )}
                  <div className="space-y-1 text-sm text-muted-foreground">
                    {classTeacher.email && (
                      <a
                        href={`mailto:${classTeacher.email}`}
                        className="flex items-center gap-2 break-all hover:text-foreground hover:underline"
                      >
                        <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {classTeacher.email}
                      </a>
                    )}
                    {classTeacher.phone && (
                      <a
                        href={`tel:${classTeacher.phone}`}
                        className="flex items-center gap-2 hover:text-foreground hover:underline"
                      >
                        <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {classTeacher.phone}
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  No class teacher has been assigned to your section yet.
                </p>
              )}
            </Card>

            <Card className="p-4 sm:p-5">
              <h2 className="text-base font-semibold text-foreground">Related pages</h2>
              <ul className="mt-3 space-y-2 text-sm">
                <li>
                  <Link
                    href="/student/subjects"
                    className="flex items-center justify-between gap-2 rounded-control px-2 py-1.5 text-foreground hover:bg-muted"
                  >
                    <span className="flex items-center gap-2">
                      <BookMarked className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      Subjects in this class
                    </span>
                    <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
                <li>
                  <Link
                    href="/student/timetable"
                    className="flex items-center justify-between gap-2 rounded-control px-2 py-1.5 text-foreground hover:bg-muted"
                  >
                    <span className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      Weekly timetable
                    </span>
                    <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              </ul>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-6">
      <dt className="text-sm text-muted-foreground sm:w-48 sm:shrink-0">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-foreground">{value}</dd>
    </div>
  );
}
